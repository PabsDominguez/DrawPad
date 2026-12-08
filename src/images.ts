import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { CHROME } from './project.ts';
import { IS_MAC, DATA_DIR, isTemp } from './platform.ts';

// Image size and thumbnails. macOS: `sips` (built in). Elsewhere: sizes from the file header (PNG, JPEG, GIF,
// WebP), thumbnails and JPGs through the hidden Chromium (async). No dependency either way.

export function imageSize(file: string): [number, number] | null {
  if (IS_MAC) try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
    const w = /pixelWidth:\s*(\d+)/.exec(out), h = /pixelHeight:\s*(\d+)/.exec(out);
    if (w && h) return [Number(w[1]), Number(h[1])];
  } catch { /* fall through to the header */ }
  try { return headerSize(file); } catch { return null; }
}

// Device pixels per CSS pixel of a PNG, from its pHYs chunk (macOS Retina screenshots say 144 dpi = 2). 1 if unknown.
export function pixelScale(file: string): number {
  try {
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(4096);
    const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
    if (b.readUInt32BE(0) !== 0x89504e47) return 1;
    for (let i = 8; i + 12 <= n;) {
      const len = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8);
      if (type === 'pHYs' && b[i + 16] === 1) return Math.min(4, Math.max(1, Math.round(b.readUInt32BE(i + 8) / 3779.53)));
      if (type === 'IDAT') break;
      i += 12 + len;
    }
  } catch { /* unreadable: 1 */ }
  return 1;
}

function headerSize(file: string): [number, number] | null {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(64 * 1024);
  const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)]; // PNG IHDR
  if (b.toString('ascii', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const k = b.toString('ascii', 12, 16);
    if (k === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
    if (k === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  if (b[0] === 0xff && b[1] === 0xd8) { // JPEG: walk segments to the first SOFn
    for (let i = 2; i + 9 < n;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

export const THUMB_W = 640;

// Writes a JPEG thumbnail next to the asset; returns its file name or undefined. macOS only (sync, sips);
// elsewhere see thumbLater.
export function makeThumb(file: string, pw: number): string | undefined {
  if (pw <= THUMB_W * 1.4 || !IS_MAC) return undefined;
  const out = file.replace(/\.[^.]+$/, '') + '.thumb.jpg';
  try {
    execFileSync('sips', ['--resampleWidth', String(THUMB_W), '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', file, '--out', out], { stdio: 'ignore' });
    return path.basename(out);
  } catch { return undefined; }
}
// Not macOS: the thumbnail comes a moment later from Chromium; done(name) when it is written.
export function thumbLater(file: string, pw: number, done: (name: string) => void) {
  if (pw <= THUMB_W * 1.4 || IS_MAC) return;
  const out = file.replace(/\.[^.]+$/, '') + '.thumb.jpg';
  toJpg(file, out, THUMB_W).then(() => done(path.basename(out)), () => { /* no thumb is fine */ });
}

// A JPG (quality 80) of an image at width w. macOS: sips; elsewhere the hidden Chromium.
export async function toJpg(src: string, dst: string, w: number): Promise<void> {
  if (IS_MAC) { execFileSync('sips', ['--resampleWidth', String(w), '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', src, '--out', dst], { stdio: 'ignore' }); return; }
  const size = imageSize(src);
  if (!size) throw new Error(`can't read the size of ${src}`);
  const h = Math.max(1, Math.round(w * size[1] / size[0]));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawpad-j-')), f = path.join(tmp, 'j.html');
  fs.writeFileSync(f, `<!doctype html><style>html,body{margin:0}img{display:block;width:${w}px;height:${h}px}</style><img src="${pathToFileURL(src).href}">`);
  try {
    await withPage(pathToFileURL(f).href, w, h, async S => {
      const shot = await S('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      fs.writeFileSync(dst, Buffer.from(shot.data, 'base64'));
    }, 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Agent designs (HTML or SVG) rendered to PNG at 2x by one hidden headless Chrome that stays running (driven over
// the DevTools protocol), so renders don't launch Chrome each time. Each render gets its own tab with the exact
// viewport size. Probes (src/probe.js) run in that tab: size, checks, element under a pin, outline.
const PROBE = fs.readFileSync(new URL('./probe.js', import.meta.url), 'utf8');
const IDLE_MS = 10 * 60_000, CMD_MS = 20_000;

interface Cdp { send(method: string, params?: object, session?: string): Promise<any>; once(session: string, method: string, ms: number): Promise<any>; close(): void }
let browser: Promise<Cdp> | null = null, idleT: NodeJS.Timeout | undefined;

function launch(fresh = false): Promise<Cdp> {
  if (!fs.existsSync(CHROME)) throw new Error('rendering designs needs a Chromium browser installed (Chrome, Edge, Brave or Chromium; it runs hidden), or set DRAWPAD_CHROME');
  // One profile per project server (a profile can't be shared by two running Chromes); kept, so later starts are fast.
  // Throwaway projects (tests in temp folders) get a throwaway profile, deleted on exit, so they don't pile up.
  const temp = fresh || isTemp(process.cwd());
  const profile = temp ? fs.mkdtempSync(path.join(os.tmpdir(), 'drawpad-chrome-'))
    : path.join(DATA_DIR, 'render', createHash('md5').update(process.cwd()).digest('hex').slice(0, 10));
  const proc = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--allow-file-access-from-files', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const kill = () => { try { proc.kill(); } catch { /* gone */ } };
  if (temp) proc.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still writing; tmp is cleaned anyway */ } });
  process.once('exit', kill);
  return new Promise((ok, bad) => {
    let err = '';
    let ready = false;
    const why = (s: string) => new Error(`the hidden Chrome did not start (${s}); try again` + (err.trim() ? `: ${err.trim().slice(-200)}` : ''));
    const t = setTimeout(() => { kill(); bad(why('no answer in 20s')); }, 20000);
    proc.on('exit', code => { browser = null; if (!ready) { clearTimeout(t); bad(why(`exited, code ${code}`)); } });
    proc.stderr!.on('data', d => {
      err += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (!m || err === '') return;
      err = ''; ready = true;
      clearTimeout(t);
      const ws = new WebSocket(m[1]);
      let n = 0;
      const pend = new Map<number, [(v: any) => void, (e: Error) => void]>(), waits: { s: string; m: string; f: (v: any) => void }[] = [];
      ws.onmessage = e => {
        const d = JSON.parse(String(e.data));
        if (d.id) { const p = pend.get(d.id); pend.delete(d.id); if (d.error) p?.[1](new Error(d.error.message)); else p?.[0](d.result); return; }
        for (const w of waits.filter(w => w.m === d.method && w.s === d.sessionId)) { waits.splice(waits.indexOf(w), 1); w.f(d.params); }
      };
      ws.onopen = () => ok({
        send: (method, params = {}, sessionId) => new Promise((r, j) => {
          const id = ++n, t = setTimeout(() => { pend.delete(id); j(new Error(`Chrome did not answer ${method}`)); }, CMD_MS);
          pend.set(id, [v => { clearTimeout(t); r(v); }, e => { clearTimeout(t); j(e); }]); ws.send(JSON.stringify({ id, method, params, sessionId }));
        }),
        once: (s, m2, ms) => new Promise((r, j) => {
          const w = { s, m: m2, f: (v: any) => { clearTimeout(t2); r(v); } }; waits.push(w);
          const t2 = setTimeout(() => { if (waits.includes(w)) { waits.splice(waits.indexOf(w), 1); j(new Error(`timeout waiting for ${m2}`)); } }, ms);
        }),
        close: () => { ws.close(); kill(); },
      });
      ws.onerror = () => bad(new Error('could not connect to Chrome'));
    });
  });
}

// For one-off use outside the server (the CLI): stop the hidden Chrome so the process can exit.
export async function closeRenderer() { if (browser) (await browser.catch(() => null))?.close(); browser = null; clearTimeout(idleT); }

// A fresh tab of exactly w x h CSS px at 2x, showing url; fn runs with that tab's session.
// A stuck or crashed Chrome (it happens after Chrome updates itself) fails a render instead of hanging it: every
// command times out, and the render is retried once with a fresh Chrome.
async function withPage<T>(url: string, w: number, h: number, fn: (S: (m: string, p?: object) => Promise<any>) => Promise<T>, dsf = 2): Promise<T> {
  try { return await pageOnce(url, w, h, fn, dsf); }
  catch (e) {
    if (!/Chrome|timeout waiting/.test((e as Error).message)) throw e;
    await closeRenderer();
    return await pageOnce(url, w, h, fn, dsf);
  }
}
async function pageOnce<T>(url: string, w: number, h: number, fn: (S: (m: string, p?: object) => Promise<any>) => Promise<T>, dsf: number): Promise<T> {
  // The kept profile can still be locked by a Chrome a killed server left behind: retry once with a fresh one.
  browser ??= launch().catch(() => launch(true)).catch(e => { browser = null; throw e; });
  const c = await browser;
  clearTimeout(idleT);
  const { targetId } = await c.send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
    const S = (m: string, p?: object) => c.send(m, p, sessionId);
    await S('Page.enable');
    await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dsf, mobile: false });
    const loaded = c.once(sessionId, 'Page.loadEventFired', 15000);
    await S('Page.navigate', { url });
    await loaded;
    return await fn(S);
  } finally {
    c.send('Target.closeTarget', { targetId }).catch(() => {});
    idleT = setTimeout(() => { c.close(); browser = null; }, IDLE_MS);
    idleT.unref();
  }
}
async function probe(S: (m: string, p?: object) => Promise<any>, call: string): Promise<any> {
  const r = await S('Runtime.evaluate', { expression: `(async()=>{${PROBE}\nconst d=document;await d.fonts.ready;await new Promise(r=>setTimeout(r,150));return ${call}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('probe: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
}

// Files plus what their CSS pulls in (@import, url(): fonts, images), followed through nested CSS.
function cssDeps(files: string[]): string[] {
  const seen = new Set<string>(), todo = [...files];
  while (todo.length && seen.size < 200) {
    const f = todo.pop()!;
    if (seen.has(f) || !fs.existsSync(f)) continue;
    seen.add(f);
    if (!f.toLowerCase().endsWith('.css')) continue;
    const css = fs.readFileSync(f, 'utf8');
    for (const m of css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)|url\(\s*["']?([^"')]+)/g)) {
      const ref = (m[1] ?? m[2]).split(/[?#]/)[0];
      if (!/^(data:|https?:|\/\/|#)/i.test(ref)) todo.push(path.resolve(path.dirname(f), ref));
    }
  }
  return [...seen];
}

export async function renderHtml(src: string, outPng: string, w: number, h?: number): Promise<{ w: number; h: number; warn: string[]; deps: string[] }> {
  let url = /^(https?|file):\/\//i.test(src) ? src : pathToFileURL(src).href, tmp: string | undefined;
  if (src.toLowerCase().endsWith('.svg')) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawpad-r-'));
    const f = path.join(tmp, 'svg.html');
    fs.writeFileSync(f, `<!doctype html><base href="${pathToFileURL(path.dirname(src)).href}/"><style>html,body{margin:0}svg{display:block;width:100vw;height:auto}</style>${fs.readFileSync(src, 'utf8')}`);
    url = pathToFileURL(f).href;
  }
  try {
    return await withPage(url, w, h ?? 800, async S => {
      // SVGs (icons, logos) keep their transparency; HTML pages get the browser's usual white.
      if (tmp) await S('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      const got: { m: { h: number; sw: number; fails: string[] }; c: string[]; r: string[] } =
        await probe(S, "{m:measure(d),c:checks(d),r:[...d.querySelectorAll('link[href],img[src],script[src],source[src],use[href]')].map(e=>e.href?.baseVal??e.href??e.src)}");
      // Local files the page uses (its links, images, scripts, and what their CSS imports): a later change to
      // one makes this render stale.
      const local = got.r.filter(u => typeof u === 'string' && u.startsWith('file:')).map(u => { try { return fileURLToPath(u.split(/[?#]/)[0]); } catch { return ''; } });
      const deps = cssDeps([...(/^(https?|file):/i.test(src) ? [] : [src]), ...local].filter(f => f && (!tmp || !f.startsWith(tmp))));
      const warn: string[] = [];
      if (h && got.m.h > h + 1) warn.push(`content is ${got.m.h}px tall, cut at --height ${h}`);
      if (got.m.sw > w + 1) warn.push(`content is ${got.m.sw}px wide, cut at ${w}`);
      if (got.m.fails.length) warn.push(`fonts failed to load: ${got.m.fails.join(', ')}`);
      warn.push(...got.c);
      const hh = h ?? Math.min(16000, Math.max(50, got.m.h));
      if (hh !== (h ?? 800)) { await S('Emulation.setDeviceMetricsOverride', { width: w, height: hh, deviceScaleFactor: 2, mobile: false }); await new Promise(r => setTimeout(r, 150)); }
      const shot = await S('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(outPng, Buffer.from(shot.data, 'base64'));
      const size = imageSize(outPng);
      if (size && (size[0] !== w * 2 || size[1] !== hh * 2)) warn.push(`snapshot is ${size[0] / 2}x${size[1] / 2}, asked ${w}x${hh}`);
      return { w, h: hh, warn, deps };
    });
  } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Runs a probe (src/probe.js expression over `d`) on a stored design (assets/*.html, whose <base> points at /p/).
export async function probeDesign(htmlAsset: string, root: string, w: number, h: number, call: string): Promise<unknown> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawpad-r-')), f = path.join(tmp, 'd.html');
  fs.writeFileSync(f, fs.readFileSync(htmlAsset, 'utf8').replace(/<base href="\/p\//, `<base href="${pathToFileURL(root).href}/`));
  try { return await withPage(pathToFileURL(f).href, w, h, S => probe(S, call)); }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Size an SVG asks for (width/height or viewBox), for its default board size.
export function svgSize(src: string): [number, number] | null {
  const head = fs.readFileSync(src, 'utf8').slice(0, 2000);
  const n = (a: string) => { const m = new RegExp(`<svg[^>]*\\s${a}="([\\d.]+)(px)?"`).exec(head); return m ? Number(m[1]) : 0; };
  if (n('width') && n('height')) return [n('width'), n('height')];
  const vb = /<svg[^>]*viewBox="[\d.\s-]*?([\d.]+)[\s,]+([\d.]+)"/.exec(head);
  return vb ? [Number(vb[1]), Number(vb[2])] : null;
}
