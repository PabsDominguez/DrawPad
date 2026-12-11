// The README demo: a throwaway "Trailmark" board with one full round (designs, the human's pins and a drawing,
// the agent's answer). Prints every text the agent reads with its size, so token cost can be checked after changes.
// Usage: node docs/demo/run.mjs            (sizes + texts)
//        node docs/demo/run.mjs --shots    (also writes docs/board-dark.png and docs/board-light.png; headless)
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME } from '../../src/project.ts';

const HERE = import.meta.dirname, ROOT = path.join(HERE, '..', '..'), BIN = path.join(ROOT, 'bin', 'drawpad.js');
const tmp = fs.mkdtempSync('/tmp/drawpad-demo-'), dir = path.join(tmp, 'trailmark'); // the folder names the board
fs.mkdirSync(path.join(dir, '.drawpad'), { recursive: true });
for (const f of ['a-night.html', 'b-field.html', 'c-ask.html']) fs.copyFileSync(path.join(HERE, f), path.join(dir, f));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dp = (args, input) => execFileSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8', input }).trim();
const URL_ = dp(['url']).split('\n').pop();
const post = async o => (await fetch(URL_ + 'api/op', { method: 'POST', body: JSON.stringify({ by: 'human', ...o }) })).text();
const board = async () => (await fetch(URL_ + 'api/board')).json();
const id = async key => (await board()).items.find(i => i.key === key).id;

const reads = []; // [what, text]: everything the agent gets back
const agent = (what, args, input) => { const t = dp(args, input); reads.push([what, t]); return t; };

try {
  // Round 1: three directions and a brief.
  const S = ['--section', 'Onboarding directions'];
  agent('add text (brief)', ['add', 'text', 'Three directions for the first screen. A sells the outcome, B shows a real route, C personalises before sign-up. All 390pt wide (iPhone 15).', '--key', 'brief', '--title', 'Brief', ...S]);
  agent('add html A', ['add', 'html', 'a-night.html', '--key', 'onboard-a', '--title', 'A · Night trail', '--width', '390', ...S]);
  agent('add html B', ['add', 'html', 'b-field.html', '--key', 'onboard-b', '--title', 'B · Field guide', '--width', '390', '--right-of', 'onboard-a', ...S]);
  agent('add html C', ['add', 'html', 'c-ask.html', '--key', 'onboard-c', '--title', 'C · Ask first', '--width', '390', '--right-of', 'onboard-b', ...S]);
  await post({ op: 'move', id: await id('brief'), x: 0, y: 0, by: 'agent' }); // placed by hand below, after layout
  agent('board', ['board']);

  // The human: pins, a drawing, Send.
  await post({ op: 'comment', target: 'onboard-b', text: 'Love this direction. Can the route card also show when to start?', point: [0.22, 0.36] });
  await post({ op: 'comment', target: 'onboard-a', text: 'Feels like night mode. Too dark for a daytime app?', point: [0.5, 0.3] });
  await post({ op: 'comment', target: 'onboard-a', text: 'Logo feels small next to the art', point: [0.2, 0.08] });
  await post({ op: 'mark', shape: 'ellipse', pts: [0.02, 0.16, 0.62, 0.24], on: 'onboard-b' });
  await post({ op: 'release' }); await sleep(500);
  const hook = ev => execFileSync(process.execPath, [BIN, 'hook'], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ hook_event_name: ev }) }).trim();
  reads.push(['hook (human messages the agent)', hook('UserPromptSubmit')]);

  // The agent answers: B v2 with the start time, a reply on A, the logo done.
  const cs = (await board()).items.filter(i => i.comment);
  const ck = t => cs.find(c => c.versions[0].text.startsWith(t)).key;
  fs.writeFileSync(path.join(dir, 'b-field.html'), fs.readFileSync(path.join(dir, 'b-field.html'), 'utf8').replace('<!--START-->', '<span class="start">Start by 8:40 to beat the rain</span>'));
  agent('add html B v2', ['add', 'html', 'b-field.html', '--key', 'onboard-b']);
  agent('done', ['done', ck('Love this')]);
  agent('reply', ['reply', ck('Feels like'), "Agreed. I'll try a light version of A next to it so you can compare."]);
  agent('done (logo)', ['done', ck('Logo')]);
  agent('board (after the round)', ['board']);
  agent('board --since (nothing changed)', ['board', '--since', String((await board()).revision)]);
  agent('feedback (nothing new)', ['feedback']);
  await post({ op: 'status', id: await id(ck('Logo')), status: 'resolved' });
  // One more comment, sent while the agent hasn't read it yet.
  await post({ op: 'comment', target: 'onboard-c', text: 'Ask this after sign-up, not before', point: [0.5, 0.93] });
  await post({ op: 'release' }); await sleep(300);
  reads.push(['hook PostToolUse (agent busy)', hook('PostToolUse')]);

  // Report.
  const tok = t => Math.round(t.length / 4);
  const fixed = [['skill (SKILL.md, per load)', fs.readFileSync(path.join(ROOT, 'skill', 'SKILL.md'), 'utf8')], ['drawpad help', dp(['help'])]];
  console.log('what the agent reads                 bytes  ~tokens');
  for (const [w, t] of [...fixed, ...reads]) console.log(`${w.padEnd(36)} ${String(t.length).padStart(5)}  ${String(tok(t)).padStart(6)}`);
  const round = reads.reduce((n, [, t]) => n + t.length, 0);
  console.log(`${'one round (all calls above)'.padEnd(36)} ${String(round).padStart(5)}  ${String(Math.round(round / 4)).padStart(6)}`);
  if (process.argv.includes('--texts') || !process.argv.includes('--shots')) for (const [w, t] of reads) console.log(`\n--- ${w}\n${t}`);

  if (process.argv.includes('--shots')) await shots();
} finally {
  try { process.kill(JSON.parse(fs.readFileSync(path.join(dir, '.drawpad', 'server.json'), 'utf8')).pid); } catch { /* gone */ }
  await sleep(300); fs.rmSync(tmp, { recursive: true, force: true });
}

async function shots() {
  const b = await board(), byKey = k => b.items.find(i => i.key === k);
  const A = byKey('onboard-a'), B = byKey('onboard-b'), C = byKey('onboard-c');
  // The brief right of C; the two open comments under the screens (cards keep their screen size, so space them wide).
  await post({ op: 'move', id: byKey('brief').id, x: C.x + C.w + 40, y: C.y, by: 'agent' });
  const card = t => b.items.find(i => i.comment && i.versions[0].text.startsWith(t));
  const open = [card('Feels like'), card('Love this')];
  await post({ op: 'move', id: open[0].id, x: A.x, y: A.y + A.h + 50 });
  await post({ op: 'move', id: open[1].id, x: A.x + 640, y: A.y + A.h + 50 });
  await post({ op: 'seen', ids: b.items.filter(i => !i.comment).map(i => i.id) }); // replies stay new: the badge shows
  const port = 9350, prof = fs.mkdtempSync('/tmp/drawpad-demo-chrome-');
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 40 && !ws; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); ws = new WebSocket(l.find(x => x.type === 'page').webSocketDebuggerUrl); } catch { await sleep(250); } }
  await new Promise(r => (ws.onopen = r));
  let n = 0; const pend = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) pend.get(d.id)?.(d); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++n; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async e => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async f => fs.writeFileSync(f, Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64'));
  // A view: zoom z with A's left edge `left` px into the canvas and the section title near the top.
  const view = (z, left) => JSON.stringify({ z, x: left - (A.x - 30) * z, y: 24 - (A.y - 60) * z });
  const load = async (W, H, store) => {
    await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
    await cmd('Page.navigate', { url: URL_ }); await sleep(800);
    await ev(`localStorage.clear(); ${Object.entries(store).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')}`);
    await cmd('Page.reload'); await sleep(2500);
  };
  const opened = JSON.stringify(open.map(c => c.id));
  try {
    await cmd('Runtime.enable');
    // Dark: both panels, the agent at work, Resolved expanded.
    await load(1100, 720, { cp: '1', theme: 'dark', ['open-' + b.id]: opened, ['view-' + b.id]: view(0.44, 14) });
    await ev(`document.querySelector('#cpanel [data-c="resolved"]')?.click()`); await sleep(400);
    await shot(path.join(ROOT, 'docs', 'board-dark.png'));
    // Light: panels hidden, closer in, the agent idle.
    fs.writeFileSync(path.join(dir, '.drawpad', 'activity'), `idle ${Date.now()}`);
    await load(1100, 900, { cp: '', nol: '1', theme: 'light', ['open-' + b.id]: opened, ['view-' + b.id]: view(0.64, 40) });
    await shot(path.join(ROOT, 'docs', 'board-light.png'));
    console.log('\nwrote docs/board-dark.png, docs/board-light.png');
  } finally { chrome.kill(); await sleep(300); fs.rmSync(prof, { recursive: true, force: true }); }
}
