import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findRoot, paths, ensureDirs, codeStamp, preferredPort, projects, remember, CHROME } from './project.ts';
import { Store } from './store.ts';
import { imageSize } from './images.ts';
import { IS_MAC, IS_WIN, DATA_DIR, openUrl } from './platform.ts';
import { hookLine } from './report.ts';

const HELP = `drawpad: shared visual board for a human and an agent

  board [--section S] [--since REV]       compact outline ("unchanged" if nothing moved)
  add image|html|text|link <path|text|url|-> --key K [--title T] [--section S]
      html: your .html/.svg file (any design); --width = CSS width (default 1280, then kept),
      height = full page unless --height (then kept). Edit the file, re-add same key = new version.
      Link project files (css, fonts, images) by relative path; don't embed base64.
      Result: problems (clipping, fonts, overlaps, cut text, <11px, contrast, data-tap <44) or "checks ok"; a re-add
      only lists new ones. data-drawpad-ignore on an element skips its checks (deliberate choices)
      add flags: [--below K | --right-of K | --in-row-with K | --at x,y] [--width W] [--height H] [--no-push]
      [--note N] [--commit C] [--launch L] [--files a,b]. Phone design: --width 393 (or the device's width).
      --note: a note card under it (why this option; kept until you pass a new one; moves and archives with it)
      Same file again = "unchanged", no new version. Images land at their real CSS size unless --width.
  add --many items.json                   [{kind,key,path|text|url,section,...}]
  capture url <url|file.html> --key K [--width 390] [--height H] [add flags]
      screenshot of a page (your running app, a site, a local file) at that CSS width -> image item
  capture sim --key K [--device NAME] [--bundle ID --launch "args"] [--wait S] [add flags]
      iOS Simulator screenshot -> image item; --bundle relaunches the app with --launch first
  outline <key> [--boxes]                 a design's visible text (x,y wxh size [b] text); --boxes adds
                                          images and visible boxes [selector bg]
  title <key> "Title"                     rename an item (no new version)
  drop <key> [--version N]                remove one version (default latest)
  feedback [--since REV] [--crops] [--json] [--section S]   sent human feedback, marks it delivered;
      --section: only feedback about that section (boards shared by several agents)
  look <key> | --section S [--width W]    small jpg: a design (at most 800px wide) or a whole section as laid out
                                          with arrows and drawings (at most 1000px); --width for more detail
  crop <comment>                          path of a comment's crop png
  reply <comment> "text" [--done]   done <comment|drawing> [--artifact K]   (--done: reply and mark done)
  arrow <from> <to> [--point x,y] [--label L]   pin a note to a spot: add text, then arrow it to an image --point 0..1
                             (the same two again updates that arrow)
  section "Title" [keys...]  move <key> --at x,y  archive|restore <key>
  hook                       Claude Code hook (UserPromptSubmit, PostToolUse, Stop): hands sent feedback to
                             the agent when the human messages it, or at Stop if sent while it worked
  wait [--timeout S] [--feedback] [--section S]   blocks until feedback waits and the human paused ~8s;
      --feedback prints it (= feedback). Not needed when the Stop hook is set (it hands feedback over)
  setup [--no-app | --app]   this machine: skill for every agent + the DrawPad window (optional; without it
                             boards open in the default browser). update: git pull DrawPad, then setup
  init                       once per project: add DrawPad's Claude Code hooks to .claude/settings.local.json
  open                       show the board (DrawPad window, or the default browser)
  app                        build ~/Applications/DrawPad.app (native board window, own Dock icon)
  serve [--port P]  url  stats  version
  tell-dev "..."             DrawPad got in your way or cost you time/tokens? Report it (one point, what you
                             tried, what happened, what would help). Saved locally; prints a GitHub issue link
                             for the human to review and post.`;

const BOOL = new Set(['no-push', 'no-app', 'app', 'done', 'crops', 'json', 'help', 'quiet', 'feedback', 'boxes']);
const KNOWN = new Set([...BOOL, 'height', 'port', 'since', 'timeout', 'version', 'wait', 'width', 'at', 'point', 'artifact', 'below', 'bundle', 'device',
  'color', 'commit', 'files', 'in-row-with', 'key', 'label', 'launch', 'many', 'note', 'right-of', 'section', 'title']);
const argv = process.argv.slice(2);
const pos: string[] = [];
const fl: Record<string, string | true> = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const [k, v] = a.slice(2).split(/=(.*)/s);
    fl[k] = v !== undefined ? v : BOOL.has(k) ? true : (argv[++i] ?? '');
  } else pos.push(a);
}
const str = (k: string) => (typeof fl[k] === 'string' ? (fl[k] as string) : undefined);
const num = (k: string) => (str(k) !== undefined ? Number(str(k)) : undefined);
const pair = (k: string) => { const s = str(k); if (!s) return undefined; const [a, b] = s.split(',').map(Number); return [a, b] as [number, number]; };

const verb = pos.shift() ?? 'help';
{ const bad = Object.keys(fl).filter(k => !KNOWN.has(k)); if (bad.length) { process.stderr.write(`unknown flag ${bad.map(b => '--' + b).join(', ')} (see drawpad help)\n`); process.exit(1); } }
const root = findRoot() ?? process.cwd();
const noBoard = !findRoot(); // a command here makes a new board: say so, it may be a stray folder

function out(text: string) {
  if (noBoard && text && !['help', 'hook', 'tell-dev', 'recent', 'app', 'serve', 'stats'].includes(verb) && fs.existsSync(paths(root).board)) text = `new board in ${root} (no board in this folder or above)\n` + text;
  if (text) process.stdout.write(text.endsWith('\n') ? text : text + '\n');
  // Only what lands in the agent's context (open/app/url are run by the launcher and the human too).
  if (!['open', 'app', 'url', 'serve', 'setup', 'update'].includes(verb)) try { fs.appendFileSync(paths(root).stats, JSON.stringify({ v: verb, c: text.length }) + '\n'); } catch { /* no .drawpad yet */ }
  // The agent is in a DrawPad round (the Stop hook only waits for the human then).
  if (!['open', 'app', 'url', 'serve', 'setup', 'update', 'hook', 'wait', 'help', 'stats', 'tell-dev', 'recent'].includes(verb)) try { fs.writeFileSync(path.join(paths(root).dir, 'agent-used'), String(Date.now())); } catch { /* no .drawpad yet */ }
}
function fail(msg: string): never { process.stderr.write(msg + '\n'); process.exit(1); }

async function ping(port: number, ms = 400): Promise<{ stamp?: number } | null> {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() : null; } catch { return null; }
}

// Returns the base URL of this project's server, starting it on demand
// (and restarting it when the drawpad code changed since it started).
async function server(): Promise<string> {
  const p = ensureDirs(root);
  if (fs.existsSync(p.server)) {
    const { port, pid } = JSON.parse(fs.readFileSync(p.server, 'utf8'));
    // A busy server (a render, a big board) can miss the quick ping; while its process lives, wait for it
    // (up to ~5s) instead of starting a second server that would write the same board.
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    let info = await ping(port);
    for (let i = 0; !info && i < 5 && alive(); i++) info = await ping(port, 1000);
    if (info && info.stamp === codeStamp()) return `http://127.0.0.1:${port}`;
    if (info) {
      // Wait until the old server is really gone: otherwise the new one misses the fixed port (the app window
      // keeps talking to the old one) and two servers write the same board.
      try { process.kill(pid); } catch { /* gone */ }
      for (let i = 0; i < 40 && await ping(port); i++) await new Promise(r => setTimeout(r, 100));
      if (await ping(port)) try { process.kill(pid, 'SIGKILL'); await new Promise(r => setTimeout(r, 300)); } catch { /* gone */ }
    }
    fs.rmSync(p.server, { force: true });
  }
  const log = fs.openSync(p.log, 'a');
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url), 'serve', '--quiet', '--port', String(preferredPort(root))], { cwd: root, detached: true, stdio: ['ignore', log, log], windowsHide: true });
  child.unref();
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (fs.existsSync(p.server)) {
      const { port } = JSON.parse(fs.readFileSync(p.server, 'utf8'));
      if (await ping(port)) return `http://127.0.0.1:${port}`;
    }
  }
  fail(`server did not start; see ${p.log}`);
}

async function api(route: string, payload?: unknown): Promise<string> {
  const base = await server();
  const r = await fetch(base + route, payload === undefined ? {} : { method: 'POST', body: JSON.stringify(payload) });
  const t = await r.text();
  if (!r.ok) fail(t);
  return t;
}
const op = (o: Record<string, unknown>) => api('/api/op', o);

function source() {
  if (!str('commit') && !str('launch') && !str('files')) return undefined;
  let commit = str('commit');
  if (!commit) try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a repo */ }
  return { commit, launch: str('launch'), files: str('files')?.split(',') };
}

function addArgs(kind: string, src?: string) {
  const a: Record<string, unknown> = {
    kind, key: str('key'), title: str('title'), section: str('section'), at: pair('at'),
    below: str('below'), rightOf: str('right-of'), inRowWith: str('in-row-with'),
    width: num('width'), height: num('height'), note: str('note'), color: str('color'), source: source(), by: 'agent', noPush: fl['no-push'] || undefined,
  };
  if (kind === 'image' || kind === 'html') { if (!src) fail(`add ${kind} needs a path`); a.path = path.resolve(src); }
  else if (kind === 'link') a.url = src;
  else if (kind === 'text') a.text = src === '-' ? fs.readFileSync(0, 'utf8') : src && fs.existsSync(src) ? fs.readFileSync(src, 'utf8') : src ?? '';
  else fail(`unknown kind ${kind} (image|html|text|link)`);
  return a;
}

// The DrawPad window when the app is built (macOS), otherwise a tab in the human's default browser (any browser).
function openWindow(url: string) {
  openUrl(url, IS_MAC && fs.existsSync(NATIVE) ? APP : undefined);
}


// ~/Applications/DrawPad.app: one launcher for all projects (Spotlight and the Dock).
// ~/Applications/DrawPad.app: a native window for boards (app/DrawPad.swift, WebKit), its own Dock icon.
// Optional, macOS only: without it (no swiftc, `setup --no-app` remembered in NO_APP, Windows/Linux) boards open in the default browser.
const APP = path.join(os.homedir(), 'Applications', 'DrawPad.app');
const NO_APP = path.join(DATA_DIR, 'no-app');
const NATIVE = path.join(APP, 'Contents', 'MacOS', 'DrawPad');
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="190" fill="#1d1f25"/>
<rect x="250" y="250" width="300" height="400" rx="28" fill="#fcc419"/><rect x="590" y="250" width="184" height="250" rx="28" fill="#3a3c42"/>
<circle cx="680" cy="660" r="56" fill="#f4c542"/><path d="M640 610 L560 540" stroke="#f4c542" stroke-width="22" stroke-linecap="round"/></svg>`;
async function makeApp(): Promise<string> {
  if (!IS_MAC) fail('the DrawPad window app is macOS only; boards open in your browser (drawpad open)');
  const c = path.join(APP, 'Contents');
  fs.rmSync(APP, { recursive: true, force: true });
  fs.mkdirSync(path.join(c, 'MacOS'), { recursive: true }); fs.mkdirSync(path.join(c, 'Resources'));
  const src = fileURLToPath(new URL('../app/DrawPad.swift', import.meta.url));
  try { execFileSync('swiftc', ['-O', '-o', NATIVE, src], { stdio: 'pipe' }); }
  catch (e) { fs.rmSync(APP, { recursive: true, force: true }); fail('could not build the app (needs Xcode command line tools: xcode-select --install)\n' + String((e as { stderr?: Buffer }).stderr ?? e).slice(0, 600)); }
  const x = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  fs.writeFileSync(path.join(c, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>DrawPad</string>
<key>CFBundleIdentifier</key><string>local.drawpad.app</string>
<key>CFBundleExecutable</key><string>DrawPad</string>
<key>CFBundleIconFile</key><string>DrawPad</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>DrawPadNode</key><string>${x(process.execPath)}</string>
<key>DrawPadCLI</key><string>${x(fileURLToPath(import.meta.url))}</string>
</dict></plist>
`);
  try { // icon: the SVG above through the design renderer, then iconutil
    const { renderHtml, closeRenderer } = await import('./images.ts');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawpad-icon-')), set = path.join(tmp, 'DrawPad.iconset');
    fs.writeFileSync(path.join(tmp, 'i.svg'), ICON); fs.mkdirSync(set);
    try { await renderHtml(path.join(tmp, 'i.svg'), path.join(tmp, 'i.png'), 512, 512); } finally { await closeRenderer(); }
    for (const n of [16, 32, 128, 256, 512]) for (const k of [1, 2])
      execFileSync('sips', ['-z', String(n * k), String(n * k), path.join(tmp, 'i.png'), '--out', path.join(set, `icon_${n}x${n}${k > 1 ? '@2x' : ''}.png`)], { stdio: 'ignore' });
    execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(c, 'Resources', 'DrawPad.icns')]);
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch { /* no icon is fine */ }
  if (findRoot()) remember(root);
  try { execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', APP], { stdio: 'ignore' }); } catch { /* registers on first open */ }
  try { execFileSync('mdimport', [APP], { stdio: 'ignore' }); } catch { /* Spotlight picks it up later */ }
  return `${APP}\nNative DrawPad window. Open from Spotlight "DrawPad" or the Dock; switch boards from the name at the top left.`;
}

// Adds the hooks that hand sent feedback to the agent. Keeps other hooks; updates old DrawPad ones (--wait).
function init(): string {
  const f = path.join(root, '.claude', 'settings.local.json');
  let s: { hooks?: Record<string, { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] }[]> } = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* new file */ }
  const want: [string, string, number?][] = [['UserPromptSubmit', 'drawpad hook'], ['PostToolUse', 'drawpad hook'], ['Stop', 'drawpad hook']];
  const added: string[] = [];
  let updated = 0;
  s.hooks ??= {};
  for (const [ev, command] of want) {
    const list = (s.hooks[ev] ??= []);
    const mine = list.flatMap(g => g.hooks).filter(h => h.command.startsWith('drawpad hook'));
    for (const h of mine) if (h.command !== command) { h.command = command; delete h.timeout; updated++; }
    if (mine.length) continue;
    list.push({ hooks: [{ type: 'command', command }] });
    added.push(ev);
  }
  if (added.length || updated) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(s, null, 2) + '\n'); }
  ensureDirs(root);
  return (added.length ? `hooks added (${added.join(', ')}) to ${path.relative(root, f)}; they apply from the next session`
    : updated ? `hooks updated in ${path.relative(root, f)}; they apply from the next session` : 'hooks already set') +
    '\nnext: drawpad open (shows the board to the human)';
}

// Per machine: link the skill (every agent learns DrawPad), build the native app, check what's missing.
async function setup(): Promise<string> {
  const lines: string[] = [], skills = path.join(os.homedir(), '.claude', 'skills'), link = path.join(skills, 'drawpad');
  const src = fileURLToPath(new URL('../skill', import.meta.url));
  fs.mkdirSync(skills, { recursive: true });
  try { fs.rmSync(link, { force: true }); fs.symlinkSync(src, link, IS_WIN ? 'junction' : undefined); lines.push(`skill: ${link}`); }
  catch (e) { lines.push(`skill: could not link ${link} (${(e as Error).message}); it's a folder? remove it and run setup again`); }
  if (!fs.existsSync(CHROME)) lines.push('missing: a Chromium browser (Chrome, Edge, Brave or Chromium) to render designs; it runs hidden, you keep your own browser. Or set DRAWPAD_CHROME');
  if (fl['no-app']) { fs.mkdirSync(path.dirname(NO_APP), { recursive: true }); fs.writeFileSync(NO_APP, ''); fs.rmSync(APP, { recursive: true, force: true }); }
  if (fl.app) fs.rmSync(NO_APP, { force: true });
  if (!IS_MAC) lines.push('app: boards open in your browser (the DrawPad window app is macOS only)');
  else if (fs.existsSync(NO_APP)) lines.push('app: off, boards open in your browser (drawpad setup --app to add the DrawPad window)');
  else try { execFileSync('which', ['swiftc'], { stdio: 'ignore' }); lines.push('app: ' + (await makeApp()).split('\n')[0] + ' (drawpad setup --no-app to use your browser instead)'); }
  catch { lines.push('app: skipped, boards open in your browser (for the DrawPad window: xcode-select --install, then drawpad setup)'); }
  lines.push('', 'per project: cd <project> && drawpad init   (hooks, so the agent hears your feedback)', 'then: drawpad open');
  return lines.join('\n');
}

async function main() {
  if (verb === 'version' || (verb === 'help' && fl.version !== undefined)) // drawpad version | drawpad --version
    return out(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  if (fl.help || verb === 'help') return out(HELP);
  switch (verb) {
    case 'serve': {
      const { serve } = await import('./server.ts');
      const port = await serve(root, num('port') ?? 0);
      remember(root);
      if (!fl.quiet) console.log(`DrawPad for ${root}\nhttp://127.0.0.1:${port}/`);
      return;
    }
    case 'url': return out(await server() + '/');
    case 'open': { const u = await server() + '/'; openWindow(u); return out(u); }
    case 'app': fs.rmSync(NO_APP, { force: true }); return out(await makeApp());
    case 'recent': { // the DrawPad app at launch: URL of the most recent board (starts its server)
      const r = projects()[0]; if (!r) fail('no boards yet');
      return out(execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url), 'url'], { cwd: r, encoding: 'utf8' }).trim());
    }
    case 'board': {
      const q = new URLSearchParams();
      if (str('since')) q.set('since', str('since')!);
      if (str('section')) q.set('section', str('section')!);
      return out(await api('/api/text/board?' + q));
    }
    case 'add': {
      if (str('many')) {
        const file = str('many')!; // paths inside resolve against the current folder
        const items = JSON.parse(fs.readFileSync(file, 'utf8')).map((x: Record<string, unknown>) =>
          ({ by: 'agent', ...x, path: x.path ? path.resolve(String(x.path)) : undefined }));
        return out(await op({ op: 'many', items }));
      }
      const kind = pos.shift();
      if (!kind) fail('add image|text|link <src> --key K');
      return out(await op({ op: 'add', ...addArgs(kind, pos.shift()) }));
    }
    case 'capture': {
      if (pos[0] === 'url') { // a page at a CSS width (phone widths work too); local files by path
        const u = pos[1] ?? fail('capture url <url|file.html> --key K [--width 390] [--height H]');
        const url = /^(https?|file):\/\//i.test(u) ? u : path.resolve(u);
        if (!/^https?:/i.test(url) && !fs.existsSync(url.replace(/^file:\/\//, ''))) fail(`no file ${u}`);
        const a = { ...addArgs('text'), kind: 'image' };
        return out(await op({ op: 'capture', ...a, url }));
      }
      if (pos[0] !== 'sim') fail('capture url <url|file> --key K [--width W] | capture sim --key K');
      if (!IS_MAC) fail('capture sim needs the iOS Simulator (macOS); save a screenshot and use: drawpad add image <file> --key K');
      // Several booted simulators: 'booted' would pick any of them, so ask for one by name or UDID.
      let dev = str('device') ?? 'booted';
      if (dev === 'booted') {
        const list = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8' }));
        const on = [...new Map((Object.values(list.devices).flat() as { name: string, udid: string }[]).map(d => [d.udid, d])).values()];
        if (!on.length) fail('no simulator is booted (xcrun simctl boot "<device>")');
        if (on.length > 1) fail(`${on.length} simulators are booted; add --device "<name or UDID>": ${on.map(d => d.name).join(', ')}`);
      } else if (!/^[0-9A-F-]{36}$/i.test(dev)) {
        const list = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8' }));
        const d = (Object.values(list.devices).flat() as { name: string, udid: string }[]).find(d => d.name === dev);
        dev = d?.udid ?? fail(`no booted simulator named "${dev}"`);
      }
      const bundle = str('bundle');
      if (bundle) {
        try { execFileSync('xcrun', ['simctl', 'terminate', dev, bundle], { stdio: 'ignore' }); } catch { /* not running */ }
        execFileSync('xcrun', ['simctl', 'launch', dev, bundle, ...(str('launch')?.split(/\s+/).filter(Boolean) ?? [])], { stdio: 'ignore' });
      }
      const wait = num('wait') ?? (bundle ? 2 : 0);
      if (wait) await new Promise(r => setTimeout(r, wait * 1000));
      const tmp = path.join(os.tmpdir(), `drawpad-sim-${Date.now()}.png`);
      execFileSync('xcrun', ['simctl', 'io', dev, 'screenshot', tmp], { stdio: 'ignore' });
      // Simulator shots are device pixels: iPhones 3x, iPads 2x, so they land at the size of a design of that screen.
      const px = imageSize(tmp)?.[0], sa = addArgs('image', tmp);
      if (px && !sa.width) sa.width = Math.round(px / (px > 1400 ? 2 : 3));
      const res = await op({ op: 'add', ...sa });
      fs.rmSync(tmp, { force: true });
      return out(res);
    }
    case 'init': return out(init());
    case 'setup': return out(await setup());
    case 'update': {
      const repo = fileURLToPath(new URL('..', import.meta.url));
      out(execFileSync('git', ['-C', repo, 'pull', '--ff-only'], { encoding: 'utf8' }).trim());
      return out(await setup());
    }
    case 'tell-dev': { // feedback about DrawPad itself, to DrawPad's own repo (read by agents working on DrawPad)
      const text = pos.join(' ').trim() || (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8').trim());
      if (!text) fail('tell-dev "what went wrong or what would help"');
      const inbox = fileURLToPath(new URL('../inbox.md', import.meta.url));
      fs.appendFileSync(inbox, `\n## ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${path.basename(root)}\n${text}\n`);
      // Nothing leaves the machine by itself: the human decides whether to post the prefilled issue.
      const issue = 'https://github.com/PabsDominguez/DrawPad/issues/new?' + new URLSearchParams({ title: text.split('\n')[0].slice(0, 80), body: text.slice(0, 4000) });
      return out(`thanks, saved to DrawPad's inbox. To share it with DrawPad's developers, give the human this link (they review and post it):\n${issue}`);
    }
    case 'title': return out(await op({ op: 'edit', id: pos[0], title: pos.slice(1).join(' '), by: 'agent' }));
    case 'outline': return out(await api('/api/outline?key=' + encodeURIComponent(pos[0] ?? '') + (fl.boxes ? '&boxes=1' : '')));
    case 'feedback': return out(await api('/api/feedback', { since: num('since'), crops: !!fl.crops, json: !!fl.json, section: str('section') }));
    case 'look': { // small JPG to judge work before showing it (the server renders with its warm Chrome)
      const q = str('section') ? 'section=' + encodeURIComponent(str('section')!) : 'key=' + encodeURIComponent(pos[0] ?? '');
      return out(path.relative(process.cwd(), await api('/api/look?' + q + (num('width') ? '&width=' + num('width') : ''))));
    }
    case 'crop': {
      const b = JSON.parse(await api('/api/board'));
      const it = b.items.find((i: { key: string; id: string }) => i.key === pos[0] || i.id === pos[0]);
      if (!it?.comment?.crop) fail(`no crop for ${pos[0]}`);
      return out(`.drawpad/assets/${it.comment.crop}`);
    }
    case 'drop': return out(await op({ op: 'drop', id: pos[0], version: num('version') }));
    case 'reply': { // --done: reply and mark it done in one call
      const r = await op({ op: 'reply', id: pos[0], text: pos.slice(1).join(' '), by: 'agent' });
      if (!fl.done) return out(r);
      await op({ op: 'done', id: pos[0], artifact: str('artifact') });
      return out(r + ', done');
    }
    case 'done': return out(await op({ op: 'done', id: pos[0], artifact: str('artifact') }));
    case 'arrow': return out(await op({ op: 'arrow', from: pos[0], to: pos[1], toPoint: pair('point'), label: str('label'), by: 'agent' }));
    case 'section': return out(await op({ op: 'section', title: pos[0], keys: pos.slice(1) }));
    case 'move': {
      const at = pair('at'); if (!at) fail('move <key> --at x,y');
      return out(await op({ op: 'move', id: pos[0], x: at[0], y: at[1], w: num('width'), h: num('height'), by: 'agent' }));
    }
    case 'archive': case 'restore': return out(await op({ op: verb, id: pos[0] }));
    case 'hook': {
      // Claude Code hook (reads the board file directly: fast, silent when nothing waits).
      // PostToolUse: a line of context, once per change (no repeats every call).
      // Stop: hands over feedback sent while the agent was working (so it carries on); never holds the turn open.
      // UserPromptSubmit: the human messaged the agent, so the waiting feedback itself goes in with the message.
      // (--wait is accepted for old settings and ignored: holding the stop looked like a busy session in the app.)
      if (!findRoot()) return;
      let ev: { hook_event_name?: string; stop_hook_active?: boolean } = {};
      if (!process.stdin.isTTY) try { ev = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* manual run */ }
      const line = () => hookLine(new Store(root).pending(false, str('section')));
      const act = (s: string) => { try { fs.writeFileSync(path.join(paths(root).dir, 'activity'), `${s} ${Date.now()}`); } catch { /* board view only */ } };
      // The feedback itself (through the server, the board's single writer; marks it delivered).
      const feedback = async (l: string) => { try { const fb = await api('/api/feedback', { section: str('section') }); return fb && fb !== 'no new feedback' ? 'DrawPad feedback (already marked read):\n' + fb : ''; } catch { return l; } };
      if (ev.hook_event_name === 'Stop') {
        // No stop_hook_active guard: this only continues the agent when there is real sent feedback, and handing it
        // over marks it delivered, so it can't loop; a back-and-forth (reply, reply…) keeps flowing.
        const l = line();
        if (!l) { act('idle'); return; }
        act('working');
        const fb = await feedback(l);
        if (fb) process.stdout.write(JSON.stringify({ decision: 'block', reason: fb }));
        return;
      }
      if (ev.hook_event_name) act('working'); // UserPromptSubmit / PostToolUse: the agent is busy
      const l = line();
      if (ev.hook_event_name === 'PostToolUse') {
        const mark = path.join(paths(root).dir, 'hook-last');
        let last = ''; try { last = fs.readFileSync(mark, 'utf8'); } catch { /* first */ }
        if (l === last) return;
        fs.writeFileSync(mark, l);
        if (l) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: l } }));
        return;
      }
      if (ev.hook_event_name === 'UserPromptSubmit' && l) return out(await feedback(l));
      return out(l);
    }
    case 'wait': { // in 4-minute slices: Node's fetch drops a response that stays silent for 5 minutes
      const until = num('timeout') ? Date.now() + num('timeout')! * 1000 : Infinity;
      const q = `${fl.feedback ? '&feedback=1' : ''}${str('section') ? '&section=' + encodeURIComponent(str('section')!) : ''}`;
      for (;;) {
        const slice = Math.max(1, Math.min(240, Math.ceil((until - Date.now()) / 1000)));
        const r = await api(`/api/wait?timeout=${slice}${q}`);
        if (r !== 'timeout' || Date.now() >= until) return out(r);
      }
    }
    case 'shot': return fail('shot needs the headless renderer (build step 2); use `drawpad board` for now');
    case 'stats': {
      const f = paths(root).stats;
      if (!fs.existsSync(f)) return out('no stats yet');
      const agg: Record<string, { n: number; sum: number; max: number }> = {};
      for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
        const { v, c } = JSON.parse(l); const t = Math.ceil(c / 4);
        const a = (agg[v] ??= { n: 0, sum: 0, max: 0 }); a.n++; a.sum += t; a.max = Math.max(a.max, t);
      }
      return process.stdout.write(Object.entries(agg).map(([v, a]) => `${v}: ${a.n} calls, ~${Math.round(a.sum / a.n)} tok avg, ${a.max} max`).join('\n') + '\n');
    }
    default: fail(`unknown command ${verb}\n\n${HELP}`);
  }
}

main().catch(e => fail(String(e?.message ?? e)));
