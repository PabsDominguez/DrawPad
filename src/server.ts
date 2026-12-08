import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';
import { codeStamp, projects } from './project.ts';
import { execFile } from 'node:child_process';
import { probeDesign } from './images.ts';
import { boardText, feedbackText, hookLine } from './report.ts';

// Single writer for one project's .drawpad/. Web UI, CLI and hook are thin clients of this API.

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.ts': 'text/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };

export function serve(root: string, port = 0): Promise<number> {
  const store = new Store(root);
  // Exit cleanly on kill (restart), so the hidden render Chrome goes with us ('exit' handler in images.ts).
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.once(sig, () => process.exit(0));
  const stamp = codeStamp();
  const clients = new Set<http.ServerResponse>();
  store.onChange.push(rev => { for (const c of clients) c.write(`data: ${rev}\n\n`); });
  // What the agent is doing ("working" / "waiting"), written by the Claude Code hooks; shown live on the board.
  const actFile = path.join(store.p.dir, 'activity');
  const activity = () => { try { return fs.readFileSync(actFile, 'utf8').trim(); } catch { return ''; } };
  let lastAct = activity();
  fs.watch(store.p.dir, (_e, f) => {
    if (f !== 'activity') return;
    const a = activity(); if (a === lastAct) return;
    lastAct = a; for (const c of clients) c.write(`event: activity\ndata: ${a}\n\n`);
  });

  const ops: Record<string, (a: any) => string | Promise<string>> = {
    add: a => a.kind === 'html' ? store.addDesign(a) : store.add(a),
    capture: a => store.capture(a),
    many: async a => {
      const out: string[] = [];
      for (const x of a.items as any[]) { try { out.push(await (x.kind === 'html' ? store.addDesign(x) : store.add(x))); } catch (e) { out.push(`${x.key ?? '?'} error: ${(e as Error).message}`); } }
      return out.join('\n');
    },
    move: a => store.move(a.id, a.x, a.y, a.w, a.h, a.by, a.section),
    moveSection: a => store.moveSection(a.id, a.dx, a.dy),
    renameSection: a => store.renameSection(a.id, a.title),
    section: a => store.section(a.title, a.keys ?? []),
    edit: a => store.edit(a.id, a, a.by ?? 'agent'),
    drop: a => store.drop(a.id, a.version),
    archive: a => store.setState(a.id, 'archived'),
    restore: a => store.setState(a.id, 'active'),
    purge: () => store.purge(),
    arrow: a => store.arrow(a.from, a.to, a.by ?? 'agent', a.toPoint, a.label, a.key),
    comment: a => store.comment(a),
    reply: a => store.reply(a.id, a.text, a.by ?? 'agent'),
    unreply: a => store.unreply(a.id),
    editReply: a => store.editReply(a.id, a.i, a.text),
    deleteReply: a => store.deleteReply(a.id, a.i),
    insertReply: a => store.insertReply(a.id, a.i, a.reply),
    done: a => store.setStatus(a.id, 'addressed', a.artifact),
    status: a => store.setStatus(a.id, a.status),
    react: a => store.react(a.id, a.kind, a.reason),
    repin: a => store.repin(a.id, a.point, a.region, a.crop),
    seen: a => store.seen(a.ids ?? []),
    release: () => store.release(),
    frame: a => store.frame(a),
    mark: a => store.mark(a),
    remark: a => store.remark(a.id, a.pts, a.crop),
    duplicate: a => store.duplicate(a.ids ?? [], a.dx ?? 40, a.dy ?? 40),
    unframe: a => store.unframe(a.id, a.restore),
    resizeSection: a => store.resizeSection(a.id, a.x, a.y, a.w, a.h),
    // Several ops as one human action (one undo step).
    batch: a => (a.ops as any[]).map(o => { const f = ops[o.op]; if (!f || o.op === 'batch') throw new Error(`unknown op ${o.op}`); return f({ by: a.by, ...o }) as string; }).join('\n'),
  };

  const tsCache = new Map<string, string>();
  const body = (req: http.IncomingMessage) => new Promise<Buffer>(r => { const c: Buffer[] = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
  const send = (res: http.ServerResponse, code: number, data: string | Buffer, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-cache' }); res.end(data); };
  const file = (res: http.ServerResponse, f: string, immutable = false) => {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, 'not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'cache-control': immutable ? 'max-age=31536000' : 'no-cache' });
    fs.createReadStream(f).pipe(res);
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    const p = u.pathname;
    // Only this machine's own pages: a website in the browser could otherwise reach the fixed port (CSRF: a
    // text/plain POST needs no CORS preflight) or rebind its DNS name to 127.0.0.1.
    const host = (req.headers.host ?? '').replace(/:\d+$/, ''), origin = req.headers.origin;
    if (!/^(127\.0\.0\.1|localhost)$/.test(host) || (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)))
      return send(res, 403, 'forbidden');
    try {
      if (p === '/') return file(res, path.join(UI, 'index.html'));
      if (p.startsWith('/ui/')) {
        const f = path.join(UI, path.basename(p));
        if (f.endsWith('.ts')) {
          if (!fs.existsSync(f)) return send(res, 404, 'not found');
          const st = fs.statSync(f).mtimeMs + f;
          if (!tsCache.has(st)) tsCache.set(st, stripTypeScriptTypes(fs.readFileSync(f, 'utf8')));
          return send(res, 200, tsCache.get(st)!, 'text/javascript');
        }
        return file(res, f);
      }
      if (p.startsWith('/p/')) { // project files, for designs' relative links (css, fonts, images)
        const f = path.resolve(root, '.' + decodeURIComponent(p.slice(2)));
        if (!f.startsWith(root + path.sep) || f.includes(`${path.sep}.drawpad${path.sep}`) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, 'not found');
        return file(res, f);
      }
      if (p.startsWith('/a/')) return file(res, path.join(store.p.assets, path.basename(decodeURIComponent(p))), true);
      if (p === '/api/ping') return send(res, 200, JSON.stringify({ ok: true, root, rev: store.board.revision, stamp, viewers: clients.size }), 'application/json');
      if (p === '/api/board') return send(res, 200, JSON.stringify(store.board), 'application/json');
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write(`data: ${store.board.revision}\n\n`);
        if (lastAct) res.write(`event: activity\ndata: ${lastAct}\n\n`);
        clients.add(res); req.on('close', () => clients.delete(res));
        return;
      }
      if (p === '/api/text/board') {
        const since = u.searchParams.get('since');
        return send(res, 200, boardText(store, since ? Number(since) : undefined, u.searchParams.get('section') ?? undefined));
      }
      if (p === '/api/projects') return send(res, 200, JSON.stringify({ root, list: projects().map(r => ({ root: r, name: path.basename(r) })) }), 'application/json');
      if (p === '/api/switch' && req.method === 'POST') { // another board: start its server, return its URL
        const to = JSON.parse((await body(req)).toString()).root;
        if (!projects().includes(to)) return send(res, 400, 'unknown project');
        const cli = fileURLToPath(new URL('./cli.ts', import.meta.url));
        return execFile(process.execPath, ['--disable-warning=ExperimentalWarning', cli, 'url'], { cwd: to, timeout: 15000 },
          (e, out) => e ? send(res, 500, String(e)) : send(res, 200, out.trim()));
      }
      if (p === '/api/look') return send(res, 200, await store.look(u.searchParams.get('key') ?? '', u.searchParams.get('section') ?? undefined, Number(u.searchParams.get('width')) || undefined));
      if (p === '/api/outline') { // a design's visible text with positions (x,y wxh size [b] text)
        const it = store.find(u.searchParams.get('key') ?? ''), v = it.versions.at(-1)!;
        if (!v.html || !v.cw || !v.ph) return send(res, 400, `${it.key} is not a design`);
        const lines = await probeDesign(path.join(store.p.assets, v.html), root, v.cw, v.ph / 2, `outline(d,${u.searchParams.get('boxes') ? 1 : 0})`) as string[];
        return send(res, 200, [`${it.key} v${v.v} ${v.cw}x${v.ph / 2}`, ...lines].join('\n'));
      }
      if (p === '/api/feedback') {
        const a = JSON.parse((await body(req)).toString() || '{}');
        return send(res, 200, feedbackText(store, a));
      }
      if (p === '/api/wait') {
        // Returns once feedback is waiting and the human has paused (no new feedback for QUIET ms).
        const QUIET = 8000, t = Number(u.searchParams.get('timeout') ?? 0), until = t ? Date.now() + t * 1000 : Infinity;
        const tick = setInterval(() => {
          if (res.writableEnded) return clearInterval(tick);
          const section = u.searchParams.get('section') ?? undefined;
          if (store.pending(false, section).total && Date.now() - store.lastHuman >= QUIET) { clearInterval(tick); send(res, 200, u.searchParams.get('feedback') ? feedbackText(store, { section }) : hookLine(store.pending(false, section))); }
          else if (Date.now() >= until) { clearInterval(tick); send(res, 200, 'timeout'); }
        }, 500);
        req.on('close', () => clearInterval(tick));
        return;
      }
      if (p === '/api/upload' && req.method === 'POST') {
        const ext = (u.searchParams.get('ext') ?? 'png').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'png';
        const name = `${u.searchParams.get('prefix') ?? 'up'}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext}`;
        fs.writeFileSync(path.join(store.p.assets, name), await body(req));
        return send(res, 200, JSON.stringify({ asset: name }), 'application/json');
      }
      if (p === '/api/op' && req.method === 'POST') {
        const a = JSON.parse((await body(req)).toString());
        const f = ops[a.op];
        if (!f) return send(res, 400, `unknown op ${a.op}`);
        return send(res, 200, await f(a));
      }
      send(res, 404, 'not found');
    } catch (e) {
      send(res, 400, `error: ${(e as Error).message}`);
    }
  });

  return new Promise(resolve => {
    const ready = () => {
      const actual = (server.address() as { port: number }).port;
      fs.writeFileSync(store.p.server, JSON.stringify({ port: actual, pid: process.pid }));
      resolve(actual);
    };
    // Preferred port taken (another project hashed to it): fall back to any free port.
    server.once('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EADDRINUSE' && port) server.listen(0, '127.0.0.1', ready); else throw e; });
    server.listen(port, '127.0.0.1', ready);
  });
}
