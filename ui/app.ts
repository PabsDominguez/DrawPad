// DrawPad board UI: custom minimal canvas (transformed div + one SVG layer for arrows and pins).
import type { Board, Item, Intent, Section } from '../src/types.ts';

const PAD = 40, THUMB_W = 640;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const view$ = $('#view'), world = $('#world'), svg = document.querySelector('#arrows') as SVGSVGElement;

type Op = Record<string, unknown>;
type Rect = { x: number; y: number; w: number; h: number };

let board: Board | null = null;
let view = { x: 40, y: 40, z: 0.5 };
type Shape = 'line' | 'arrow' | 'rect' | 'ellipse';
let tool: 'select' | 'comment' | 'frame' | 'text' | Shape = 'select';
const SHAPES: string[] = ['line', 'arrow', 'rect', 'ellipse'];
let sel = new Set<string>();        // selected item / arrow ids
let selSec: string | null = null;   // or one selected section
let opened = new Set<string>();     // comments the human has expanded (default: collapsed to their pin)
let busy: string | null = null; // id being dragged: live updates skip it
let mouse: [number, number] = [0, 0];
let space = false;
let shift = false;              // live Shift state (snapping while drawing; pressing it mid-drag counts)
for (const t of ['pointermove', 'pointerdown', 'keydown', 'keyup'] as const)
  addEventListener(t, (e: PointerEvent | KeyboardEvent) => { shift = e.shiftKey; }, true);              // space held = hand tool
const els = new Map<string, HTMLElement>();
// Only touch the DOM when the markup changed: replacing an element mid-click swallows the click.
const setHTML = (el: HTMLElement, html: string) => { if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
const secEls = new Map<string, HTMLElement>();
let byId = new Map<string, Item>();

// ---------- data ----------
async function load() {
  const before = new Map([...byId].map(([id, i]) => [id, i.versions.length]));
  board = await (await fetch('/api/board')).json();
  byId = new Map(board!.items.map(i => [i.id, i]));
  render();
  // Agent work glows for a few seconds where it lands (new items and new versions), like a cursor on the board.
  if (before.size) for (const it of board!.items) if (it.createdBy === 'agent' && !it.comment && it.kind !== 'arrow' && before.get(it.id) !== it.versions.length) {
    const el = els.get(it.id); if (!el) continue;
    el.classList.remove('glow'); void el.offsetWidth; el.classList.add('glow');
    setTimeout(() => el.classList.remove('glow'), 6000);
  }
}
async function op(o: Op): Promise<string> {
  const r = await fetch('/api/op', { method: 'POST', body: JSON.stringify({ by: 'human', ...o }) });
  const t = await r.text();
  if (!r.ok) { hint(t, true); throw new Error(t); }
  return t;
}
async function upload(blob: Blob, ext: string, prefix = 'up'): Promise<string> {
  const r = await fetch(`/api/upload?ext=${ext}&prefix=${prefix}`, { method: 'POST', body: blob });
  return (await r.json()).asset;
}
const cur = (it: Item) => it.versions[it.versions.length - 1];
const active = () => board!.items.filter(i => i.state === 'active');
// Resolved comments leave the canvas (they stay in the comments panel); clicking one there shows it until deselected.
let shownId = '';
// The eye in the comments panel hides every comment from the canvas.
let hideComments = !!localStorage.getItem('hidecm');
// A comment whose screen was deleted lost its pin with it: it leaves the canvas too (else it floats open, unclosable).
const orphan = (i: Item) => !!i.comment?.target && byId.get(i.comment.target)?.state !== 'active';
const hidden = (i: Item) => !!i.comment && (i.comment.status === 'resolved' || hideComments || orphan(i)) && i.id !== shownId;
const solid = () => active().filter(i => i.kind !== 'arrow' && i.kind !== 'mark' && !hidden(i));
// A drawing's ends in world coords (null when the item it is drawn on is gone).
function markPts(m: Item): [number, number, number, number] | null {
  const k = m.mark!, p = k.pts;
  if (!k.on) return p;
  const t = byId.get(k.on);
  if (!t || t.state !== 'active') return null;
  return [t.x + p[0] * t.w, t.y + p[1] * t.h, t.x + p[2] * t.w, t.y + p[3] * t.h];
}
const markRect = (p: number[]): Rect => ({ x: Math.min(p[0], p[2]), y: Math.min(p[1], p[3]), w: Math.abs(p[2] - p[0]), h: Math.abs(p[3] - p[1]) });
function shapeSVG(shape: string, p: number[], k: number, cls = '', id = ''): string {
  const r = markRect(p), w = 2 * k, d = id ? ` data-id="${id}"` : '';
  const body = shape === 'arrow' ? arrowPath([p[0], p[1]], [p[2], p[3]])
    : shape === 'line' ? `<path class="ar" stroke-width="${w}" d="M${p[0]},${p[1]}L${p[2]},${p[3]}"/>`
    : shape === 'rect' ? `<rect class="ar" stroke-width="${w}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${3 * k}"/>`
    : `<ellipse class="ar" stroke-width="${w}" cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2}" rx="${r.w / 2}" ry="${r.h / 2}"/>`;
  const hit = !id ? '' : shape === 'line' || shape === 'arrow' ? `<path class="mhit"${d} stroke-width="${12 * k}" d="M${p[0]},${p[1]}L${p[2]},${p[3]}"/>`
    : shape === 'rect' ? `<rect class="mhit"${d} stroke-width="${12 * k}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`
    : `<ellipse class="mhit"${d} stroke-width="${12 * k}" cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2}" rx="${r.w / 2}" ry="${r.h / 2}"/>`;
  return `<g class="mark ${cls}">${body}${hit}</g>`;
}
// Shift: lines snap to 45° steps, boxes to squares / circles.
function snap(shape: string, a: [number, number], b: [number, number], on: boolean): [number, number] {
  if (!on) return b;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (shape === 'rect' || shape === 'ellipse') { const m = Math.max(Math.abs(dx), Math.abs(dy)); return [a[0] + Math.sign(dx || 1) * m, a[1] + Math.sign(dy || 1) * m]; }
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
  return [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len];
}

// ---------- undo / redo (the human's own actions) ----------
const undos: { undo: Op; redo: Op }[] = [], redos: { undo: Op; redo: Op }[] = [];
async function act(redo: Op, undo: Op) { await op(redo); undos.push({ undo, redo }); redos.length = 0; }
// For creations: the undo target is only known from the result line ("key v1 ...").
async function create(o: Op) {
  const key = (await op(o)).split(' ')[0];
  undos.push({ undo: { op: 'archive', id: key }, redo: { op: 'restore', id: key } }); redos.length = 0;
  return key;
}
async function undoLast() { const u = undos.pop(); if (!u) return hint('Nothing to undo'); await op(u.undo); redos.push(u); hint('Undone · ⇧⌘Z to redo'); }
async function redoLast() { const u = redos.pop(); if (!u) return hint('Nothing to redo'); await op(u.redo); undos.push(u); hint('Redone'); }

// Mirrors src/layout.ts: members (comments float) and at least the drawn frame.
function sectionRect(s: Section): Rect {
  const m: Rect[] = solid().filter(i => i.section === s.id && !i.comment).map(i => ({ x: i.x - PAD, y: i.y - PAD, w: i.w + 2 * PAD, h: i.h + 2 * PAD }));
  if (s.w && s.h) m.push({ x: s.x - PAD, y: s.y - PAD, w: s.w, h: s.h });
  return bbox(m) ?? { x: s.x - PAD, y: s.y - PAD, w: 400, h: 160 };
}
// A comment with a pin collapses to the pin unless the human opened it.
const pinArrow = (it: Item) => it.comment ? active().find(a => a.kind === 'arrow' && a.from === it.id && a.toPoint) : undefined;
const closed = (it: Item) => !!pinArrow(it) && !opened.has(it.id);
function toggleOpen(it: Item) {
  if (opened.has(it.id)) opened.delete(it.id); else {
    opened.add(it.id);
    // Open beside its pin (Figma-like), on top of the screen, so it is in view and clearly tied to its spot.
    const a = pinArrow(it), t = a && byId.get(a.to!);
    if (a && t) {
      const k = 1 / view.z, px = t.x + a.toPoint![0] * t.w, py = t.y + a.toPoint![1] * t.h;
      const [, top] = toWorld(8, 8), [r, b] = toWorld(innerWidth - 8, innerHeight - 8), W = 270 * k;
      it.x = px + 14 * k + W > r ? px - 14 * k - W : px + 14 * k;
      it.y = Math.min(Math.max(top, py - 14 * k), b - it.h * k);
      op({ op: 'move', id: it.id, x: it.x, y: it.y, by: 'agent' }).catch(() => {});
    }
  }
  localStorage.setItem('open-' + board!.id, JSON.stringify([...opened]));
  if (opened.has(it.id) && !it.seenByHuman) op({ op: 'seen', ids: [it.id] }).catch(() => {});
  render();
}
const visible = () => solid().filter(i => !closed(i));
// Where the conversation stands, from the human's side: sent, read by the agent, or answered.
function readState(it: Item): string {
  const last = it.comment!.thread.at(-1);
  if (last?.by === 'agent' || (!last && it.createdBy === 'agent')) return 'agent replied';
  const unread = last ? !last.delivered : !it.delivered;
  if (unread && !isSent(last ? last.sent : it.sent)) return 'not sent yet';
  if (unread) return 'sent · not read yet';
  // Read, and the screen it's on got a new version after the human's last message: the agent acted on it.
  const t = byId.get(it.comment!.target!), tv = t?.versions.at(-1), said = last ? last.at : it.createdAt;
  if (tv && t!.createdBy === 'agent' && tv.at > said && tv.v > (it.comment!.targetVersion ?? 0)) return `agent updated → v${tv.v} · check it`;
  return 'read by agent ✓';
}

// ---------- view ----------
function applyView() {
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  world.style.setProperty('--inv', String(1 / view.z));
  world.classList.toggle('far', view.z < 0.22);
  view$.style.backgroundSize = `${24 * view.z}px ${24 * view.z}px`;
  view$.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('#zpct').textContent = Math.round(view.z * 100) + '%';
  cull();
  drawArrows();
  saveView();
  markSeenSoon();
}
let saveT = 0;
function zoomTo(z: number) {
  const cx = view$.clientWidth / 2, cy = view$.clientHeight / 2, wx = (cx - view.x) / view.z, wy = (cy - view.y) / view.z;
  view = { z, x: cx - wx * z, y: cy - wy * z }; applyView();
}
function saveView() { clearTimeout(saveT); saveT = window.setTimeout(() => board && localStorage.setItem('view-' + board.id, JSON.stringify(view)), 300); }

function toWorld(cx: number, cy: number): [number, number] {
  const r = view$.getBoundingClientRect();
  return [(cx - r.left - view.x) / view.z, (cy - r.top - view.y) / view.z];
}
function fit(r: Rect | null) {
  if (!r) return;
  const vw = view$.clientWidth, vh = view$.clientHeight;
  const z = Math.min(vw / (r.w + 120), vh / (r.h + 160), 1.5);
  view = { z, x: (vw - r.w * z) / 2 - r.x * z, y: (vh - r.h * z) / 2 - r.y * z + 20 };
  applyView();
}
function bbox(items: Rect[]): Rect | null {
  if (!items.length) return null;
  const x0 = Math.min(...items.map(i => i.x)), y0 = Math.min(...items.map(i => i.y));
  return { x: x0, y: y0, w: Math.max(...items.map(i => i.x + i.w)) - x0, h: Math.max(...items.map(i => i.y + i.h)) - y0 };
}
const fitAll = () => board && fit(bbox(solid()));

function viewport() {
  const r = view$.getBoundingClientRect();
  const [x0, y0] = toWorld(r.left, r.top);
  return { x0, y0, x1: x0 + view$.clientWidth / view.z, y1: y0 + view$.clientHeight / view.z };
}
// Hide off-screen items; swap thumbnails for full images when zoomed in.
function cull() {
  if (!board) return;
  const v = viewport(), m = 200 / view.z;
  let live = 0;
  for (const it of solid()) {
    const el = els.get(it.id); if (!el) continue;
    const vis = it.x + it.w > v.x0 - m && it.x < v.x1 + m && it.y + it.h > v.y0 - m && it.y < v.y1 + m;
    el.style.display = vis ? '' : 'none';
    if (vis && it.kind === 'image') {
      const ver = cur(it), img = el.querySelector('img')!;
      const want = '/a/' + (ver.thumb && it.w * view.z * devicePixelRatio < THUMB_W * 1.1 ? ver.thumb : ver.asset);
      if (img.getAttribute('src') !== want) img.setAttribute('src', want);
    }
    if (it.kind === 'image') liveView(el, it, vis && live < MAX_LIVE && it.w * view.z >= 360 && !!cur(it).html) && live++;
  }
}
// Designs up close: the real page (fonts, animation, crisp text) over the PNG. Clicks still go to the board.
const MAX_LIVE = 6;
function liveView(el: HTMLElement, it: Item, on: boolean): boolean {
  const v = cur(it), want = on ? '/a/' + v.html : '';
  let f = el.querySelector('iframe');
  if (!on) { f?.remove(); return false; }
  if (!f || f.getAttribute('src') !== want) {
    f?.remove(); f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('scrolling', 'no'); f.tabIndex = -1; f.className = 'live';
    f.onload = () => f!.classList.add('ready');
    f.setAttribute('src', want); el.querySelector('img')!.after(f);
  }
  const k = it.w / v.cw!;
  Object.assign(f.style, { width: v.cw + 'px', height: it.h / k + 'px', transform: `scale(${k})` });
  return true;
}
// Agent items that stay on screen at a readable size for 1.5s count as seen (clears the blue dot).
let seenT = 0;
function markSeenSoon() {
  clearTimeout(seenT);
  seenT = window.setTimeout(() => {
    if (!board || document.hidden) return;
    const v = viewport();
    const ids = visible().filter(i => i.createdBy === 'agent' && !i.seenByHuman && i.w * view.z > 140 &&
      i.x >= v.x0 && i.x + i.w <= v.x1 + i.w / 2 && i.y >= v.y0 - i.h / 2 && i.y <= v.y1).map(i => i.id);
    if (ids.length) op({ op: 'seen', ids }).catch(() => {});
  }, 1500);
}

// ---------- render ----------
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function md(src: string): string {
  const inline = (s: string) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank">$2</a>');
  let html = '', list = false;
  for (const l of src.split('\n')) {
    const li = /^\s*[-*] (.*)/.exec(l);
    if (li) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    const h = /^#{1,3} (.*)/.exec(l);
    html += h ? `<h3>${inline(h[1])}</h3>` : l.trim() ? `<p>${inline(l)}</p>` : '';
  }
  return html + (list ? '</ul>' : '');
}

function content(it: Item): string {
  const v = cur(it);
  const label = (txt: string) => `<div class="label"><b>${esc(txt)}</b>${v.v > 1 ? ` v${v.v}` : ''}${it.createdBy === 'agent' && it.title ? ` · ${esc(it.key)}` : ''}</div>`;
  const dot = it.createdBy === 'agent' && !it.seenByHuman ? '<div class="dot"></div>' : '';
  const react = it.reaction ? `<div class="react ${it.reaction.kind}">${it.reaction.kind === 'approve' ? '✓ approved' : '✗ rejected'}${it.reaction.reason ? `: ${esc(it.reaction.reason)}` : ''}</div>` : '';
  if (it.kind === 'image') return `<img draggable="false">${label(it.title ?? it.key)}${dot}${react}`;
  if (it.kind === 'link') {
    let host = v.url!; try { host = new URL(v.url!).host; } catch { /* keep */ }
    return `<div class="card link" style="height:100%"><div class="t">${esc(it.title ?? host)}</div><a href="${esc(v.url!)}" target="_blank" class="host">${esc(v.url!)}</a></div>${dot}${react}`;
  }
  if (it.comment) {
    const c = it.comment;
    const thread = c.thread.map((t, i) => `<div class="reply" data-r="${i}"><div class="rh"><b>${t.by === 'agent' ? 'agent' : 'you'}</b>${t.edited ? '<span class="ed">edited</span>' : ''}` +
      (t.by === 'human' ? `<span class="icons"><span class="ic" data-act="editReply" title="Edit"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></span><span class="ic" data-act="deleteReply" title="Delete"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></span></span>` : '') + `</div>${md(t.text)}</div>`).join('');
    const mine = it.createdBy === 'human';
    const close = `<span class="icons">${mine ? `<span class="ic" data-act="edit" title="Edit"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></span>` : ''}<span class="ic" data-act="delete" title="Delete (⌘Z brings it back)"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></span>${pinArrow(it) ? `<span class="ic" data-act="close" title="Close"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span>` : ''}</span>`;
    const state = c.status === 'open' ? readState(it) : c.status === 'addressed' ? 'done by agent' : c.status;
    const st = `<span class="st s-${c.status}${state.startsWith('read') || state.startsWith('agent updated') ? ' read' : ''}">${state}${c.artifact ? ` → ${esc(c.artifact)}` : ''}</span>`;
    // The agent acted (marked done, or the screen got a new version): say it loudly; resolving is the next step.
    const acted = c.status === 'addressed' || state.startsWith('agent updated');
    const t = byId.get(c.target!);
    const donebar = acted ? `<div class="donebar">✓ ${c.status === 'addressed' ? 'Done by agent' : `Agent updated it (v${t ? cur(t).v : '?'})`} · check ${esc(c.artifact ?? t?.title ?? t?.key ?? 'it')}</div>` : '';
    const acts = c.status !== 'resolved'
      ? `${donebar}<div class="acts"><button data-act="reply">Reply</button>${mine ? `<button data-act="resolve"${acted ? ' class="primary"' : ''}>Resolve</button>` : ''}${acted ? '' : st}</div>`
      : `<div class="acts"><button data-act="reopen">Reopen</button>${st}</div>`;
    return `<div class="card comment${c.status === 'resolved' ? ' done' : ''}"><div class="head"><span></span>` +
      `${close}</div>${md(v.text ?? '')}${thread}${acts}</div>${dot}`;
  }
  return `<div class="card" style="height:100%">${md(v.text ?? '')}</div>${it.title ? label(it.title) : ''}${dot}${react}`;
}

function render() {
  if (!board) return;
  if (shownId && !sel.has(shownId)) shownId = '';
  const live = new Set<string>();
  for (const it of solid()) {
    live.add(it.id);
    let el = els.get(it.id);
    if (!el) { el = document.createElement('div'); el.dataset.id = it.id; world.appendChild(el); els.set(it.id, el); }
    const on = sel.has(it.id), one = on && sel.size === 1;
    const state = `${it.rev}${on}${one}${it.delivered}${it.comment ? `${it.comment.thread.map(t => +!!t.delivered).join('')}${board!.released}v${byId.get(it.comment.target!)?.versions.length}` : ''}`; // read/send marks don't bump rev
    if (el.dataset.state !== state) {
      el.innerHTML = content(it) + (one && !it.comment ? '<div class="handle"></div>' : '');
      el.dataset.state = state;
    }
    el.className = `item ${it.kind}${it.comment ? ' cm' : ''}${on ? ' sel' : ''}${closed(it) ? ' closed' : ''}${el.classList.contains('glow') ? ' glow' : ''}`; // glow outlives re-renders
    if (busy !== it.id) place(el, it);
  }
  for (const [id, el] of els) if (!live.has(id)) { el.remove(); els.delete(id); }

  const liveS = new Set<string>();
  for (const s of board.sections) {
    liveS.add(s.id);
    let el = secEls.get(s.id);
    if (!el) {
      el = document.createElement('div'); el.className = 'section'; el.dataset.sec = s.id;
      el.innerHTML = '<div class="sectitle" title="Drag to move with everything in it · double-click to rename"></div><div class="handle shandle" title="Drag to resize"></div>';
      world.prepend(el); secEls.set(s.id, el);
    }
    el.classList.toggle('sel', selSec === s.id);
    const t = el.firstChild as HTMLElement;
    if (!t.isContentEditable) t.textContent = s.title;
    place(el, sectionRect(s));
  }
  for (const [id, el] of secEls) if (!liveS.has(id)) { el.remove(); secEls.delete(id); }

  groupBox();
  outline(); status(); selbar(); cull(); drawArrows(); commentsPanel();
  requestAnimationFrame(fitCards);
}
// Text cards grow to their content; the real height goes back to the server so placement stays honest.
// Several items selected: one box around them with a corner handle that scales them all.
const gbox = document.createElement('div'); gbox.className = 'gbox'; gbox.innerHTML = '<div class="handle ghandle" title="Drag to resize the selection"></div>';
const groupItems = () => [...sel].map(id => byId.get(id)).filter(i => i && i.kind !== 'arrow' && i.kind !== 'mark' && i.state === 'active' && !closed(i)) as Item[];
function groupBox() {
  const g = groupItems(), r = g.length > 1 ? bbox(g) : null;
  if (!r) return gbox.remove();
  if (!gbox.parentNode) world.appendChild(gbox);
  place(gbox, r);
}
function fitCards() {
  for (const it of visible()) {
    if (it.kind !== 'text' || busy === it.id) continue;
    const card = els.get(it.id)?.querySelector('.card') as HTMLElement | null;
    if (!card || card.offsetParent === null) continue;
    // Comment cards are auto height (shrink and grow); other cards only grow.
    const need = it.comment ? card.offsetHeight : card.scrollHeight + 2;
    if (it.comment ? Math.abs(need - it.h) > 3 : need > it.h + 2) { it.h = need; op({ op: 'move', id: it.id, x: it.x, y: it.y, h: need, by: 'agent' }).catch(() => {}); }
  }
}
function place(el: HTMLElement, r: Rect) {
  el.style.left = r.x + 'px'; el.style.top = r.y + 'px'; el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
}
function refreshSections() {
  for (const s of board!.sections) { const el = secEls.get(s.id); if (el) place(el, sectionRect(s)); }
}

function edge(r: Rect, p: [number, number]): [number, number] {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = p[0] - cx, dy = p[1] - cy;
  if (!dx && !dy) return [cx, cy];
  const s = Math.min(1, Math.min(Math.abs((r.w / 2) / dx || Infinity), Math.abs((r.h / 2) / dy || Infinity)));
  return [cx + dx * s, cy + dy * s];
}
function arrowPath(a: [number, number], b: [number, number], cls = '') {
  const k = 1 / view.z, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, hs = 11 * k;
  const bx = b[0] - ux * hs, by = b[1] - uy * hs;
  const head = `${b[0]},${b[1]} ${bx - uy * hs * 0.5},${by + ux * hs * 0.5} ${bx + uy * hs * 0.5},${by - ux * hs * 0.5}`;
  return `<g class="${cls}"><path class="ar" stroke-width="${2 * k}" d="M${a[0]},${a[1]}L${bx},${by}"/><polygon class="head" points="${head}"/></g>`;
}
function drawArrows() {
  if (!board) return;
  const k = 1 / view.z;
  let html = '';
  for (const m of active()) {
    if (m.kind !== 'mark') continue;
    const p = markPts(m); if (!p) continue;
    html += shapeSVG(m.mark!.shape, p, k, sel.has(m.id) ? 'sel' : '', m.id);
    if (sel.has(m.id) && sel.size === 1) html += `<circle class="mend" data-id="${m.id}" data-end="0" cx="${p[0]}" cy="${p[1]}" r="${5 * k}" stroke-width="${1.5 * k}"/><circle class="mend" data-id="${m.id}" data-end="1" cx="${p[2]}" cy="${p[3]}" r="${5 * k}" stroke-width="${1.5 * k}"/>`;
  }
  for (const a of active()) {
    if (a.kind !== 'arrow') continue;
    const f = byId.get(a.from!), t = byId.get(a.to!);
    if (!f || !t || f.state !== 'active' || t.state !== 'active' || hidden(f)) continue;
    const end: [number, number] = a.toPoint ? [t.x + a.toPoint[0] * t.w, t.y + a.toPoint[1] * t.h] : edge(t, [f.x + f.w / 2, f.y + f.h / 2]);
    if (f.comment && a.toPoint) { html += commentLink(f, a, end, k); continue; }
    const start = edge(f, end);
    html += `<path class="hit" data-id="${a.id}" stroke-width="${14 * k}" d="M${start[0]},${start[1]}L${end[0]},${end[1]}"/>`;
    html += arrowPath(start, end, sel.has(a.id) ? 'sel' : '');
    if (a.label) html += `<text x="${(start[0] + end[0]) / 2}" y="${(start[1] + end[1]) / 2}" font-size="${12 * k}">${esc(a.label)}</text>`;
  }
  svg.innerHTML = html;
}

// Comment → pin: a dashed elbow line from the card's facing side; collapsed comments show only the pin.
function commentLink(c: Item, a: Item, p: [number, number], k: number): string {
  c = { ...c, w: c.w * k, h: c.h * k }; // comment cards keep their screen size at any zoom
  const shut = closed(c), cls = `clink${sel.has(c.id) ? ' sel' : ''}${c.comment!.status === 'resolved' ? ' done' : ''}`;
  let line = '';
  if (!shut) {
    const right = p[0] > c.x + c.w, left = p[0] < c.x;
    let d: string;
    if (right || left) {
      const sx = right ? c.x + c.w : c.x, sy = Math.min(c.y + c.h - 14, Math.max(c.y + 14, p[1])), mx = (sx + p[0]) / 2;
      d = `M${sx},${sy}H${mx}V${p[1]}H${p[0]}`;
    } else {
      const sy = p[1] > c.y + c.h ? c.y + c.h : c.y, my = (sy + p[1]) / 2;
      d = `M${p[0]},${sy}V${my}V${p[1]}`;
    }
    line = `<path class="halo" d="${d}" stroke-width="${4 * k}"/><path class="ln" d="${d}" stroke-width="${1.5 * k}" stroke-dasharray="${5 * k} ${4 * k}"/>`;
  }
  const r = (shut ? 9 : 5) * k, unread = !c.seenByHuman ? `<circle class="unread" cx="${p[0] + r}" cy="${p[1] - r}" r="${4 * k}"/>` : '';
  const tip = 'Click to close · drag to move';
  return `<g class="${cls}">${line}<circle class="pinh i-${c.comment!.intent}${shut ? ' shut' : ''}" data-c="${c.id}" data-a="${a.id}" cx="${p[0]}" cy="${p[1]}" r="${r}" stroke-width="${2 * k}">${shut ? '' : `<title>${tip}</title>`}</circle>${unread}</g>`;
}

function outline() {
  const b = board!, o = $('#outline');
  if (o.querySelector('[contenteditable]')) return;
  const comments = active().filter(i => i.comment && i.comment.status !== 'resolved');
  const row = (title: string, ids: Set<string>, key: string) => {
    const n = solid().filter(i => ids.has(i.id) && !i.comment).length;
    const c = comments.filter(i => ids.has(i.comment!.target!)).length;
    const u = solid().filter(i => ids.has(i.id) && i.createdBy === 'agent' && !i.seenByHuman).length;
    return `<div data-key="${key}"${key === selSec ? ' class="on"' : ''}><span class="name" title="${esc(title)}">${esc(title)}</span>${c ? `<span class="c" title="open comments">${c}</span>` : ''}${u ? `<span class="u" title="new from the agent">${u}</span>` : ''}<span class="n">${n}</span></div>`;
  };
  let html = `<div data-key="*"><b>All</b><span class="n">${solid().filter(i => !i.comment).length}</span></div>`;
  for (const s of b.sections) html += row(s.title, new Set(solid().filter(i => i.section === s.id).map(i => i.id)), s.id);
  const loose = solid().filter(i => !b.sections.some(s => s.id === i.section));
  if (loose.length) html += row('Inbox / loose', new Set(loose.map(i => i.id)), '~');
  // Latest from the agent: newest made or updated first; click to jump there.
  const ago = (t: string) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  const latest = solid().filter(i => i.createdBy === 'agent' && !i.comment).sort((p, q) => Date.parse(cur(q).at) - Date.parse(cur(p).at)).slice(0, 6);
  if (latest.length) html += `<h5>Latest from agent</h5>` + latest.map(i => `<div class="lt" data-item="${i.id}" title="${esc(i.key)}"><span class="name">${esc(i.title ?? i.key)}</span><span class="n">${i.versions.length > 1 ? `v${i.versions.length} · ` : ''}${ago(cur(i).at)}</span></div>`).join('');
  setHTML(o, html);
}
let lastWaiting = -1;
// Feedback is held until the human presses Send; then the agent can read it.
const isSent = (s?: number) => s !== undefined && s <= (board!.released ?? Infinity);
function unsent() {
  const r = board!.released ?? Infinity;
  return active().filter(i => i.createdBy === 'human' && !i.delivered && i.kind !== 'arrow' && (i.sent ?? 0) > r).length +
    active().reduce((n, i) => n + (i.comment?.thread.filter(t => t.by === 'human' && !t.delivered && (t.sent ?? 0) > r).length ?? 0), 0);
}
let lastHeld = -1;
function status() {
  const waiting = active().filter(i => i.createdBy === 'human' && !i.delivered && i.kind !== 'arrow' && isSent(i.sent)).length +
    active().reduce((n, i) => n + (i.comment?.thread.filter(t => t.by === 'human' && !t.delivered && isSent(t.sent)).length ?? 0), 0);
  if (lastWaiting > 0 && waiting < lastWaiting) hint('Agent read your feedback ✓');
  lastWaiting = waiting; pill();
  const held = unsent();
  setHTML($('#proj'), `${esc(board!.name)} ▾`);
  setHTML($('#send'), held ? `Send to agent · ${held} <span>⌘↩</span>` : 'Nothing new to send');
  ($('#send') as HTMLButtonElement).disabled = !held;
  setHTML($('#status'), waiting ? `${waiting} sent, not read yet` : '');
  // Something to send: open the panel once so the Send button is in sight.
  if (held && !lastHeld && !document.body.classList.contains('cp')) { document.body.classList.add('cp'); commentsPanel(); }
  lastHeld = held;
}
async function sendFeedback() {
  const n = unsent();
  if (!n) return hint('Nothing new to send');
  await op({ op: 'release' });
  hint(`Sent ${n} to the agent`);
}
function selbar() {
  const s = $('#selbar'), sec = board!.sections.find(x => x.id === selSec);
  if (sec) return setHTML(s, `<b>${esc(sec.title)}</b><button data-bar="unframe" title="Removes the frame; what's in it stays (⌫)">Remove frame</button>`);
  const its = [...sel].map(id => byId.get(id)).filter(Boolean) as Item[];
  if (!its.length) return setHTML(s, '');
  const one = its.length === 1 ? its[0] : undefined;
  setHTML(s, (one ? `<code title="Click to copy, then mention it in chat">${esc(one.key)}</code>` : `<span>${its.length} selected</span>`) +
    (its.some(i => i.kind !== 'arrow' && i.kind !== 'mark') ? '<button data-bar="frame" title="Put the selection in a new frame">Frame</button>' : '') +
    '<button data-bar="delete" title="⌫ · ⌘Z brings it back">Delete</button>');
}

// ---------- hints ----------
let hintT = 0;
function hint(text: string, err = false) {
  const h = $('#hint'); h.textContent = text; h.className = 'show' + (err ? ' err' : '');
  clearTimeout(hintT); hintT = window.setTimeout(() => (h.className = ''), err ? 5000 : 2500);
}
function setTool(t: typeof tool) {
  tool = t;
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  view$.classList.toggle('tool-comment', t === 'comment' || t === 'frame' || t === 'text');
  if (t === 'comment') hint('Comment: click a spot or drag a region on an item');
  if (t === 'text') hint('Text: click, or drag to set the width, then type · ⌘Enter or click away to save');
  if (t === 'frame') hint('Frame: drag out a box; what is inside joins it');
  if (SHAPES.includes(t)) hint('Drag to draw · Shift snaps · drawn on a screen, it moves with it and the agent sees it');
  view$.classList.toggle('tool-draw', SHAPES.includes(t));
}
function select(ids: string[] = [], sec: string | null = null) { sel = new Set(ids); selSec = sec; render(); }

// ---------- editor ----------
let editing = false;
interface EdOpts { x: number; y: number; w: number; init?: string; mode: 'text' | 'comment' | 'line'; placeholder?: string; allowEmpty?: boolean;
  fixedW?: boolean; onSave: (text: string, intent: Intent) => void; onCancel?: () => void }
function editor(o: EdOpts) {
  editing = true;
  let intent: Intent = 'change';
  const box = document.createElement('div');
  box.className = 'editor' + (o.mode === 'text' ? '' : ' fixed');
  Object.assign(box.style, { left: o.x + 'px', top: o.y + 'px', width: (o.fixedW ? o.w : Math.max(o.w, 240)) + 'px' });
  const tip = o.mode === 'text' ? '⌘Enter or click away to save' : 'Enter to save · Shift+Enter new line';
  box.innerHTML = `<textarea placeholder="${esc(o.placeholder ?? '')}" title="${tip} · Esc cancel"></textarea>`;
  world.appendChild(box);
  const ta = box.querySelector('textarea')!;
  if (o.mode === 'line') { ta.style.minHeight = '17px'; ta.rows = 1; }
  ta.value = o.init ?? ''; ta.focus({ preventScroll: true });
  const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  ta.addEventListener('input', grow); grow();
  box.addEventListener('pointerdown', e => e.stopPropagation());
  box.addEventListener('dblclick', e => e.stopPropagation());
  let closed = false;
  const close = () => { if (closed) return; closed = true; editing = false; box.remove(); };
  // Comments have no type to pick: the agent reads the text.
  const save = () => { const t = ta.value.trim(); close(); if (t || o.allowEmpty) o.onSave(t, intent); else o.onCancel?.(); };
  ta.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { close(); o.onCancel?.(); }
    else if (e.key === 'Enter' && (o.mode === 'text' ? e.metaKey || e.ctrlKey : !e.shiftKey)) { e.preventDefault(); save(); }
  };
  ta.onblur = () => setTimeout(() => { if (!closed && document.activeElement !== ta) save(); }, 100);
}

// Inline rename (section titles on the board and in the outline).
function renameInline(el: HTMLElement, s: Section) {
  el.contentEditable = 'true'; el.focus({ preventScroll: true });
  document.getSelection()?.selectAllChildren(el);
  editing = true;
  const done = (save: boolean) => {
    el.contentEditable = 'false'; editing = false;
    const t = (el.textContent ?? '').trim();
    if (save && t && t !== s.title) act({ op: 'renameSection', id: s.id, title: t }, { op: 'renameSection', id: s.id, title: s.title });
    else el.textContent = s.title;
    render();
  };
  el.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); el.onblur = null; done(true); } if (e.key === 'Escape') { el.onblur = null; done(false); } };
  el.onblur = () => done(true);
}

// ---------- crops ----------
async function makeCrop(it: Item, point?: [number, number], region?: [number, number, number, number], extra?: { shape: string; pts: number[] }): Promise<string | undefined> {
  const v = cur(it);
  if (it.kind !== 'image' || !v.asset) return;
  const img = new Image(); img.src = '/a/' + v.asset; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  let cx = 0, cy = 0, cw = W, ch = H; // a pin alone doesn't say what it points at: whole image, pin drawn on it
  if (region) {
    const mx = region[2] * W * 0.25 + 40, my = region[3] * H * 0.25 + 40;
    cx = region[0] * W - mx; cy = region[1] * H - my; cw = Math.min(W, region[2] * W + 2 * mx); ch = Math.min(H, region[3] * H + 2 * my);
    cx = Math.max(0, Math.min(cx, W - cw)); cy = Math.max(0, Math.min(cy, H - ch));
  } else if (H > W * 1.6) {
    // Tall pages (landing pages, long screens): the whole page shrinks to unreadable, so keep the full width but
    // only a band around the pin and the drawings on it.
    const ys = [...(point ? [point[1]] : []), ...[...active().filter(m => m.mark?.on === it.id).map(m => m.mark!), ...(extra ? [extra] : [])].flatMap(m => [m.pts[1], m.pts[3]])].map(f => f * H);
    if (ys.length) {
      const lo = Math.min(...ys), hi = Math.max(...ys);
      ch = Math.min(H, Math.max(W * 1.2, hi - lo + W * 0.5));
      cy = Math.max(0, Math.min(H - ch, (lo + hi) / 2 - ch / 2));
    }
  }
  const s = Math.min(1, 1000 / Math.max(cw, ch));
  const c = document.createElement('canvas'); c.width = Math.round(cw * s); c.height = Math.round(ch * s);
  const g = c.getContext('2d')!;
  g.drawImage(img, cx, cy, cw, ch, 0, 0, c.width, c.height);
  g.strokeStyle = '#ff2d20'; g.lineWidth = Math.max(3, c.width / 150);
  // The human's drawings on this image are part of what they're showing.
  const X = (f: number) => (f * W - cx) * s, Y = (f: number) => (f * H - cy) * s;
  const drawn = active().filter(m => m.mark?.on === it.id).map(m => m.mark!) as { shape: string; pts: number[] }[];
  for (const m of extra ? [...drawn, extra] : drawn) {
    const [x1, y1, x2, y2] = [X(m.pts[0]), Y(m.pts[1]), X(m.pts[2]), Y(m.pts[3])];
    g.beginPath();
    if (m.shape === 'rect') g.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else if (m.shape === 'ellipse') g.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
    else {
      g.moveTo(x1, y1); g.lineTo(x2, y2);
      if (m.shape === 'arrow') { const a = Math.atan2(y2 - y1, x2 - x1), h = g.lineWidth * 4; g.moveTo(x2, y2); g.lineTo(x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45)); g.moveTo(x2, y2); g.lineTo(x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45)); }
    }
    g.stroke();
  }
  if (region) g.strokeRect((region[0] * W - cx) * s, (region[1] * H - cy) * s, region[2] * W * s, region[3] * H * s);
  else if (point) {
    const px = point[0] * W * s, py = point[1] * H * s, r = Math.max(10, c.width / 28);
    g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(px - r * 1.8, py); g.lineTo(px - r * 0.5, py); g.moveTo(px + r * 0.5, py); g.lineTo(px + r * 1.8, py);
    g.moveTo(px, py - r * 1.8); g.lineTo(px, py - r * 0.5); g.moveTo(px, py + r * 0.5); g.lineTo(px, py + r * 1.8); g.stroke();
  }
  const blob = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
  return upload(blob, 'png', 'crop');
}

// ---------- pointer ----------
const itemAt = (e: { target: EventTarget | null }) => {
  const el = (e.target as HTMLElement).closest?.('.item') as HTMLElement | null;
  return el ? byId.get(el.dataset.id!) : undefined;
};
const local = (it: Item, p: [number, number]): [number, number] =>
  [Math.min(1, Math.max(0, (p[0] - it.x) / it.w)), Math.min(1, Math.max(0, (p[1] - it.y) / it.h))];

function pan(e: PointerEvent) {
  const v0 = { ...view }, c0 = [e.clientX, e.clientY];
  view$.classList.add('panning');
  const onMove = (ev: PointerEvent) => { view.x = v0.x + ev.clientX - c0[0]; view.y = v0.y + ev.clientY - c0[1]; applyView(); };
  const onUp = () => { view$.classList.remove('panning'); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); };
  addEventListener('pointermove', onMove); addEventListener('pointerup', onUp);
}

function drag(move: (p: [number, number]) => void, up: (p: [number, number]) => void) {
  const onMove = (ev: PointerEvent) => move(toWorld(ev.clientX, ev.clientY));
  const onUp = (ev: PointerEvent) => { removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); up(toWorld(ev.clientX, ev.clientY)); };
  addEventListener('pointermove', onMove); addEventListener('pointerup', onUp);
}
const norm = (a: [number, number], b: [number, number]): Rect => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) });
const inside = (i: Rect, r: Rect) => i.x >= r.x && i.y >= r.y && i.x + i.w <= r.x + r.w && i.y + i.h <= r.y + r.h;
const touches = (i: Rect, r: Rect) => i.x < r.x + r.w && r.x < i.x + i.w && i.y < r.y + r.h && r.y < i.y + i.h;

// Drags everything selected: items, and drawings that aren't stuck to an item (those follow their item).
function moveSelection(start: [number, number]) {
  const group = [...sel].map(id => byId.get(id)).filter(i => i && i.state === 'active' && i.kind !== 'arrow' && i.kind !== 'mark') as Item[];
  const free = [...sel].map(id => byId.get(id)).filter(i => i?.mark && !i.mark.on) as Item[];
  const o = new Map(group.map(i => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h, section: i.section ?? null }]));
  const om = new Map(free.map(m => [m.id, [...m.mark!.pts]]));
  const attached = [...sel].map(id => byId.get(id)).filter(i => i?.mark?.on && !sel.has(i.mark.on)) as Item[];
  const oa = new Map(attached.map(m => [m.id, [...m.mark!.pts]]));
  const busyIds = group.map(i => i.id); if (busyIds.length) busy = busyIds[0];
  let moved = false, d: [number, number] = [0, 0];
  drag(p => {
    d = [p[0] - start[0], p[1] - start[1]];
    moved = moved || Math.abs(d[0]) + Math.abs(d[1]) > 2 / view.z;
    if (!moved) return;
    for (const i of group) { const b = o.get(i.id)!; i.x = b.x + d[0]; i.y = b.y + d[1]; place(els.get(i.id)!, i); }
    for (const m of free) { const b = om.get(m.id)!; m.mark!.pts = [b[0] + d[0], b[1] + d[1], b[2] + d[0], b[3] + d[1]]; }
    for (const m of attached) { const b = oa.get(m.id)!, t = byId.get(m.mark!.on!)!, fx = d[0] / t.w, fy = d[1] / t.h; m.mark!.pts = [b[0] + fx, b[1] + fy, b[2] + fx, b[3] + fy]; }
    groupBox(); refreshSections(); drawArrows();
  }, async () => {
    busy = null;
    if (!moved) return;
    const crops = new Map<string, string | undefined>();
    for (const m of attached) if (!crops.has(m.mark!.on!)) crops.set(m.mark!.on!, await makeCrop(byId.get(m.mark!.on!)!).catch(() => undefined));
    act({ op: 'batch', ops: [...group.map(i => ({ op: 'move', id: i.id, x: i.x, y: i.y })), ...[...free, ...attached].map(m => ({ op: 'remark', id: m.id, pts: m.mark!.pts, crop: m.mark!.on ? crops.get(m.mark!.on) : undefined }))] },
      { op: 'batch', ops: [...group.map(i => ({ op: 'move', id: i.id, ...o.get(i.id)! })), ...free.map(m => ({ op: 'remark', id: m.id, pts: om.get(m.id) })), ...attached.map(m => ({ op: 'remark', id: m.id, pts: oa.get(m.id) }))] });
  });
}

// Draws a box in world space; calls done with it (null for a plain click).
function rubber(start: [number, number], cls: string, done: (r: Rect | null) => void, live?: (r: Rect) => void) {
  const box = document.createElement('div'); box.className = cls; world.appendChild(box);
  let r: Rect | null = null;
  drag(p => {
    const n = norm(start, p);
    if (!r && n.w * view.z < 4 && n.h * view.z < 4) return;
    r = n; place(box, r); live?.(r);
  }, () => { box.remove(); done(r); });
}

async function makeFrame(f: { title?: string; x: number; y: number; w?: number; h?: number; ids: string[] }) {
  const restore = Object.fromEntries(f.ids.map(id => [id, byId.get(id)?.section ?? null]));
  const id = (await op({ op: 'frame', ...f })).split(' ')[0];
  undos.push({ undo: { op: 'unframe', id, restore }, redo: { op: 'frame', id, ...f } }); redos.length = 0;
  select([], id);
  hint('Frame created · double-click its title to rename');
}
function frameSelection() {
  const its = [...sel].map(id => byId.get(id)).filter(i => i && i.kind !== 'arrow' && i.kind !== 'mark') as Item[];
  const r = bbox(its); if (!r) return;
  makeFrame({ x: r.x, y: r.y, w: r.w + 2 * PAD, h: r.h + 2 * PAD, ids: its.map(i => i.id) });
}
function removeFrame(id: string) {
  const s = board!.sections.find(x => x.id === id); if (!s) return;
  const ids = solid().filter(i => i.section === id).map(i => i.id);
  act({ op: 'unframe', id }, { op: 'frame', id, title: s.title, x: s.x, y: s.y, w: s.w, h: s.h, ids });
  select(); hint(`Removed frame "${s.title}"; its items stay · ⌘Z to undo`);
}

view$.addEventListener('pointerdown', e => {
  if (!board || e.button > 1) return;
  if (space || e.button === 1) { e.preventDefault(); return pan(e); }
  const t = e.target as HTMLElement;
  if (t.closest('.editor, #tools, #zoom, a, button, [data-act], [contenteditable="true"]')) return;
  const start = toWorld(e.clientX, e.clientY);
  const it = itemAt(e);
  const hitArrow = t.classList.contains('hit') ? t.dataset.id! : null;
  const pinOf = t.classList.contains('pinh') ? byId.get(t.dataset.c!) : undefined;
  const secEl = t.closest('.section') as HTMLElement | null;
  const sec = secEl ? board.sections.find(s => s.id === secEl.dataset.sec) : undefined;

  if (pinOf?.comment) {
    // Click a pin to open / close its comment; drag it to a new spot on its target.
    const c = pinOf.comment, target = byId.get(c.target!)!, arrow = byId.get(t.dataset.a!)!;
    const old = { point: c.point!, region: c.region, crop: c.crop };
    let point = c.point!, region = c.region, moved = false;
    return drag(p => {
      moved = moved || Math.hypot(p[0] - start[0], p[1] - start[1]) * view.z > 3;
      if (!moved) return;
      point = local(target, p);
      if (old.region) { const d = [point[0] - old.point[0], point[1] - old.point[1]]; region = [old.region[0] + d[0], old.region[1] + d[1], old.region[2], old.region[3]]; }
      arrow.toPoint = point; drawArrows();
    }, async () => {
      if (!moved) return toggleOpen(pinOf);
      const crop = await makeCrop(target, point, region).catch(() => undefined);
      act({ op: 'repin', id: pinOf.id, point, region, crop }, { op: 'repin', id: pinOf.id, point: old.point, region: old.region, crop: old.crop });
    });
  }

  const markHit = (t.classList.contains('mhit') || t.classList.contains('mend')) ? byId.get(t.dataset.id!) : undefined;
  if (tool === 'select' && markHit?.mark && t.classList.contains('mend')) {
    // Drag one end of the selected drawing.
    const m = markHit.mark, old = [...m.pts] as typeof m.pts, end = Number(t.dataset.end), tg = m.on ? byId.get(m.on)! : undefined;
    let moved = false;
    return drag(p => {
      moved = true;
      const w = markPts(markHit)!, other: [number, number] = end ? [w[0], w[1]] : [w[2], w[3]];
      const q = snap(m.shape, other, p, shift);
      const f = tg ? local(tg, q) : q;
      if (end) { m.pts[2] = f[0]; m.pts[3] = f[1]; } else { m.pts[0] = f[0]; m.pts[1] = f[1]; }
      drawArrows();
    }, async () => {
      if (!moved) return;
      const pts = [...m.pts], crop = tg ? await makeCrop(tg).catch(() => undefined) : undefined;
      act({ op: 'remark', id: markHit.id, pts, crop }, { op: 'remark', id: markHit.id, pts: old });
    });
  }
  if (tool === 'select' && markHit) {
    if (e.shiftKey) { const n = new Set(sel); if (n.has(markHit.id)) n.delete(markHit.id); else n.add(markHit.id); return select([...n]); }
    if (!sel.has(markHit.id)) select([markHit.id]);
    return moveSelection(start);
  }

  if (SHAPES.includes(tool)) {
    // Draw. Inside one image it sticks to that image (and shows in its crops); otherwise it sits on the canvas.
    const shape = tool as Shape, g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.appendChild(g);
    let end: [number, number] = start;
    return drag(p => {
      end = snap(shape, start, p, shift);
      g.innerHTML = shapeSVG(shape, [...start, ...end], 1 / view.z);
      if (!g.parentNode) svg.appendChild(g);
    }, async () => {
      g.remove(); setTool('select');
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) * view.z < 6) return hint('Drag to draw');
      const under = (q: [number, number]) => solid().find(i => i.kind === 'image' && q[0] >= i.x && q[0] <= i.x + i.w && q[1] >= i.y && q[1] <= i.y + i.h);
      const on = under(start) && under(start) === under(end) ? under(start) : undefined;
      const pts = on ? [...local(on, start), ...local(on, end)] : [...start, ...end];
      const crop = on ? await makeCrop(on, undefined, undefined, { shape, pts }).catch(() => undefined) : undefined;
      const res = await op({ op: 'mark', shape, pts, on: on?.id, crop });
      const key = res.split(' ')[0];
      undos.push({ undo: { op: 'archive', id: key }, redo: { op: 'restore', id: key } }); redos.length = 0;
    });
  }

  if (tool === 'text') {
    // Drag out the width of a text block (or just click); type markdown.
    return rubber(start, 'framebox', r => {
      setTool('select');
      const w = r && r.w > 60 ? r.w : 280, at: [number, number] = r ? [r.x, r.y] : start;
      editor({ x: at[0], y: at[1], w, mode: 'text', placeholder: 'Text (markdown: # heading, - list, **bold**)', fixedW: true,
        onSave: text => create({ op: 'add', kind: 'text', text, at, width: w }) });
    });
  }

  if (tool === 'frame') {
    return rubber(start, 'framebox', r => {
      setTool('select');
      if (!r || r.w < 80 || r.h < 60) r = { x: start[0], y: start[1], w: 640, h: 420 };
      const ids = solid().filter(i => !i.comment && inside(i, r!)).map(i => i.id);
      makeFrame({ x: r.x + PAD, y: r.y + PAD, w: r.w, h: r.h, ids });
    });
  }

  if (tool === 'select' && sec && t.classList.contains('shandle')) {
    // Resize a frame from its corner (the box still never gets smaller than what's in it).
    const r0 = sectionRect(sec), old = { x: sec.x, y: sec.y, w: sec.w, h: sec.h };
    let r = r0;
    return drag(p => {
      r = { x: r0.x, y: r0.y, w: Math.max(160, r0.w + p[0] - start[0]), h: Math.max(100, r0.h + p[1] - start[1]) };
      Object.assign(sec, { x: r.x + PAD, y: r.y + PAD, w: r.w, h: r.h }); refreshSections();
    }, () => {
      if (r === r0) return;
      act({ op: 'resizeSection', id: sec.id, x: r.x + PAD, y: r.y + PAD, w: r.w, h: r.h }, { op: 'resizeSection', id: sec.id, ...old });
    });
  }

  if (tool === 'select' && sec && t.classList.contains('sectitle')) {
    // Drag a section by its title: everything in it moves along.
    if (selSec !== sec.id) select([], sec.id);
    const members = solid().filter(i => i.section === sec.id).map(i => ({ i, x: i.x, y: i.y })), s0 = { x: sec.x, y: sec.y };
    let d: [number, number] = [0, 0];
    return drag(p => {
      d = [p[0] - start[0], p[1] - start[1]];
      sec.x = s0.x + d[0]; sec.y = s0.y + d[1];
      for (const m of members) { m.i.x = m.x + d[0]; m.i.y = m.y + d[1]; place(els.get(m.i.id)!, m.i); }
      refreshSections(); drawArrows();
    }, () => {
      sec.x = s0.x; sec.y = s0.y; // the server applies the move
      if (d[0] || d[1]) act({ op: 'moveSection', id: sec.id, dx: d[0], dy: d[1] }, { op: 'moveSection', id: sec.id, dx: -d[0], dy: -d[1] });
    });
  }

  if (tool === 'select' && t.classList.contains('ghandle')) {
    // Scale the selection from its top-left corner: sizes and gaps together.
    const g = groupItems(), r0 = bbox(g)!, o = new Map(g.map(i => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h, section: i.section ?? null }]));
    let k = 1;
    return drag(p => {
      k = Math.max(0.1, Math.max((p[0] - r0.x) / r0.w, (p[1] - r0.y) / r0.h));
      for (const i of g) { const b = o.get(i.id)!; Object.assign(i, { x: r0.x + (b.x - r0.x) * k, y: r0.y + (b.y - r0.y) * k, w: b.w * k, h: b.h * k }); place(els.get(i.id)!, i); }
      groupBox(); refreshSections(); drawArrows();
    }, () => {
      if (k === 1) return;
      act({ op: 'batch', ops: g.map(i => ({ op: 'move', id: i.id, x: i.x, y: i.y, w: i.w, h: i.h })) },
        { op: 'batch', ops: g.map(i => ({ op: 'move', id: i.id, ...o.get(i.id)! })) });
    });
  }

  if (tool === 'select' && hitArrow) return select(e.shiftKey ? [...sel, hitArrow] : [hitArrow]);

  if (tool === 'select' && it) {
    // Shift-click toggles; dragging moves the whole selection.
    if (e.shiftKey) { const n = new Set(sel); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return select([...n]); }
    if (!sel.has(it.id)) select([it.id]);
    if (!t.classList.contains('handle')) return moveSelection(start);
    const group = [...sel].map(id => byId.get(id)).filter(i => i && i.kind !== 'arrow' && i.kind !== 'mark' && i.state === 'active') as Item[];
    const o = new Map(group.map(i => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h, section: i.section ?? null }]));
    const resize = t.classList.contains('handle') && group.length === 1;
    const ar = it.kind === 'image' ? it.h / it.w : 0;
    busy = it.id;
    let moved = false;
    return drag(p => {
      const dx = p[0] - start[0], dy = p[1] - start[1];
      moved = moved || Math.abs(dx) + Math.abs(dy) > 2 / view.z;
      if (!moved) return;
      if (resize) { const b = o.get(it.id)!; it.w = Math.max(60, b.w + dx); it.h = ar ? it.w * ar : Math.max(40, b.h + dy); place(els.get(it.id)!, it); }
      else for (const i of group) { const b = o.get(i.id)!; i.x = b.x + dx; i.y = b.y + dy; place(els.get(i.id)!, i); }
      groupBox(); refreshSections(); drawArrows();
    }, () => {
      busy = null;
      if (!moved) return;
      const ids = resize ? [it.id] : group.map(i => i.id);
      act({ op: 'batch', ops: ids.map(id => { const i = byId.get(id)!; return { op: 'move', id, x: i.x, y: i.y, w: resize ? i.w : undefined, h: resize ? i.h : undefined }; }) },
        { op: 'batch', ops: ids.map(id => ({ op: 'move', id, ...o.get(id)! })) });
    });
  }

  if (tool === 'select') {
    // Empty canvas: drag a selection box (Shift adds to the selection).
    const base = e.shiftKey ? [...sel] : [];
    const pick = (r: Rect) => [...new Set([...base, ...visible().filter(i => touches(i, r)).map(i => i.id),
      ...active().filter(m => m.mark && markPts(m) && touches(markRect(markPts(m)!), r)).map(m => m.id)])];
    // A click on a frame's empty area selects the frame.
    const inFrame = () => board!.sections.map(x => ({ x, r: sectionRect(x) })).filter(({ r }) => touches({ x: start[0], y: start[1], w: 0.01, h: 0.01 }, r))
      .sort((p, q) => p.r.w * p.r.h - q.r.w * q.r.h)[0]?.x.id ?? null;
    return rubber(start, 'marquee', r => (r ? select(pick(r)) : e.shiftKey ? select(base) : select([], inFrame())), r => { sel = new Set(pick(r)); for (const [id, el] of els) el.classList.toggle('sel', sel.has(id)); });
  }

  if (tool === 'comment' && it && !it.comment) {
    const target = it;
    const mark = document.createElement('div'); world.appendChild(mark);
    const p0 = local(target, start);
    let region: [number, number, number, number] | undefined;
    const showPin = () => { mark.className = 'pin'; Object.assign(mark.style, { left: start[0] + 'px', top: start[1] + 'px', width: '', height: '' }); };
    showPin();
    drag(p => {
      const p1 = local(target, p);
      const r: [number, number, number, number] = [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1])];
      if (r[2] * target.w * view.z > 8 || r[3] * target.h * view.z > 8) {
        region = r; mark.className = 'region';
        place(mark, { x: target.x + r[0] * target.w, y: target.y + r[1] * target.h, w: r[2] * target.w, h: r[3] * target.h });
      } else { region = undefined; showPin(); }
    }, () => {
      const point: [number, number] = region ? [region[0] + region[2] / 2, region[1] + region[3] / 2] : p0;
      commentEditor(target, point, region, mark);
    });
  }
});
// Writes a new comment pinned at point (0..1 of target); mark is the pin/region shown while typing.
function commentEditor(target: Item, point: [number, number], region: [number, number, number, number] | undefined, mark: HTMLElement) {
  // Open beside the pin, on screen (flip left / clamp at the window edges) so it is never out of view.
  const k = 1 / view.z, px = target.x + point[0] * target.w, py = target.y + point[1] * target.h;
  const [l, t] = toWorld(8, 8), [r, b] = toWorld(innerWidth - 8, innerHeight - 8), W = 270 * k, H = 130 * k;
  const ex = px + 16 * k + W > r ? Math.max(l, px - 16 * k - W) : px + 16 * k;
  editor({ x: ex, y: Math.min(Math.max(t, py - 20 * k), b - H), w: 240, mode: 'comment', placeholder: 'What should change here?',
    onSave: async (text, intent) => {
      const crop = await makeCrop(target, point, region).catch(() => undefined);
      mark.remove();
      await create({ op: 'comment', target: target.id, text, intent, point, region, crop });
      hint('Saved · Send to agent (⌘↩) when you are done');
    }, onCancel: () => mark.remove() });
}

// ---------- right-click menu ----------
// Quick actions where you clicked: comment / text / frame / copy / paste / delete. Paste here uses the last
// DrawPad copy (reading the system clipboard from a menu would need a permission prompt).
let lastCopy = '';
const cmenu = document.createElement('div'); cmenu.id = 'cmenu'; cmenu.hidden = true; document.body.appendChild(cmenu);
view$.addEventListener('contextmenu', e => {
  if (!board || editing) return;
  const t = e.target as HTMLElement;
  if (t.closest('.editor, #tools, #zoom')) return;
  e.preventDefault();
  const at = toWorld(e.clientX, e.clientY), it = itemAt(e);
  mouse = at;
  if (it && !sel.has(it.id)) select([it.id]);
  if (!it && sel.size && !t.closest('.item')) { /* keep the selection: frame / delete apply to it */ }
  const target = it && !it.comment && it.kind !== 'mark' && it.kind !== 'arrow' ? it : undefined;
  const items: [string, string, () => void][] = [];
  if (target) items.push(['Comment here', 'C', () => {
    const mark = document.createElement('div'); mark.className = 'pin'; world.appendChild(mark);
    Object.assign(mark.style, { left: at[0] + 'px', top: at[1] + 'px' });
    commentEditor(target, local(target, at), undefined, mark);
  }]);
  if (!it) items.push(['Text here', 'T', () => editor({ x: at[0], y: at[1], w: 280, mode: 'text', placeholder: 'Text (markdown: # heading, - list, **bold**)', fixedW: true,
    onSave: text => create({ op: 'add', kind: 'text', text, at, width: 280 }) })]);
  if (sel.size && [...sel].some(id => { const i = byId.get(id); return i && !i.comment && i.kind !== 'mark'; })) items.push(['Frame selection', '', frameSelection]);
  else if (!it) items.push(['Draw a frame', 'F', () => { setTool('frame'); hint('Drag to draw a frame'); }]);
  if (sel.size) items.push(['Copy', '⌘C', () => document.execCommand('copy')]);
  if (lastCopy.startsWith(CLIP + board.id + ':')) items.push(['Paste here', '⌘V', () => pasteItems(lastCopy.slice(CLIP.length + board!.id.length + 1).split(','))]);
  if (sel.size) items.push(['Delete', '⌫', deleteSelection]);
  setHTML(cmenu, items.map(([l, k], i) => `<button data-i="${i}">${l}<span>${k}</span></button>`).join(''));
  cmenuActs = items.map(x => x[2]);
  cmenu.hidden = false;
  const r = cmenu.getBoundingClientRect();
  Object.assign(cmenu.style, { left: Math.min(e.clientX, innerWidth - r.width - 8) + 'px', top: Math.min(e.clientY, innerHeight - r.height - 8) + 'px' });
});
let cmenuActs: (() => void)[] = [];
cmenu.addEventListener('pointerdown', e => e.stopPropagation());
cmenu.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button') as HTMLElement | null;
  cmenu.hidden = true;
  if (b) cmenuActs[Number(b.dataset.i)]?.();
});
// Close on any press outside the menu (presses inside must reach its buttons).
for (const ev of ['pointerdown', 'wheel', 'blur'] as const) window.addEventListener(ev, e => { if (!(e.target instanceof Node && cmenu.contains(e.target))) cmenu.hidden = true; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') cmenu.hidden = true; });

// Hovering a collapsed pin peeks at its comment.
const peek = document.createElement('div'); peek.id = 'peek'; document.body.appendChild(peek);
svg.addEventListener('pointerover', e => {
  const t = e.target as SVGElement, c = t.classList.contains('shut') ? byId.get(t.dataset.c!) : undefined;
  if (!c?.comment) return;
  const v = cur(c), r = t.getBoundingClientRect();
  peek.innerHTML = `<div class="card comment">${md(v.text ?? '')}` +
    c.comment.thread.map(x => `<div class="reply"><b>${x.by === 'agent' ? 'agent' : 'you'}</b> ${md(x.text)}</div>`).join('') + '</div>';
  Object.assign(peek.style, { display: 'block', left: r.right + 10 + 'px', top: r.top - 6 + 'px' });
});
svg.addEventListener('pointerout', () => (peek.style.display = 'none'));
view$.addEventListener('pointerdown', () => (peek.style.display = 'none'), true);
view$.addEventListener('pointermove', e => { mouse = toWorld(e.clientX, e.clientY); });

view$.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    const z = Math.min(4, Math.max(0.03, view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))));
    const r = view$.getBoundingClientRect();
    view = { z, x: e.clientX - r.left - wx * z, y: e.clientY - r.top - wy * z };
  } else { view.x -= e.deltaX; view.y -= e.deltaY; }
  applyView();
}, { passive: false });

view$.addEventListener('dblclick', e => {
  if (!board || tool !== 'select') return;
  const t = e.target as HTMLElement;
  if (t.closest('.editor')) return;
  if (t.classList.contains('sectitle')) {
    const s = board.sections.find(x => x.id === (t.parentElement as HTMLElement).dataset.sec);
    if (s) renameInline(t, s);
    return;
  }
  const it = itemAt(e);
  if (it && it.kind === 'text' && it.createdBy === 'human') return editItem(it);
  if (it) return;
  const [x, y] = toWorld(e.clientX, e.clientY);
  editor({ x, y, w: 280, mode: 'text', placeholder: 'Note (markdown)', onSave: text => create({ op: 'add', kind: 'text', text, at: [x, y] }) });
});
function editItem(it: Item) {
  {
    els.get(it.id)!.style.visibility = 'hidden';
    const restore = () => { const el = els.get(it.id); if (el) el.style.visibility = ''; };
    const old = { text: cur(it).text ?? '', intent: it.comment?.intent };
    editor({ x: it.x, y: it.y, w: it.w, init: old.text, mode: it.comment ? 'comment' : 'text', onCancel: restore,
      onSave: (text, intent) => { restore(); act({ op: 'edit', id: it.id, text, intent: it.comment ? intent : undefined }, { op: 'edit', id: it.id, text: old.text, intent: old.intent }); } });
  }
}

// Buttons inside cards.
document.addEventListener('click', async e => {
  const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!b || !board) return;
  const it = b.closest('.item') ? byId.get((b.closest('.item') as HTMLElement).dataset.id!) : undefined;
  if (!it) return;
  const a = b.dataset.act;
  if (a === 'reply') {
    // Written in place: the editor covers the card's button row.
    inCard(it, b.closest('.acts') as HTMLElement, '', 'Reply…', text => act({ op: 'reply', id: it.id, text }, { op: 'unreply', id: it.id }));
  } else if (a === 'editReply' || a === 'deleteReply') {
    const row = b.closest('.reply') as HTMLElement, i = Number(row.dataset.r), r = it.comment!.thread[i];
    if (a === 'deleteReply') { act({ op: 'deleteReply', id: it.id, i }, { op: 'insertReply', id: it.id, i, reply: r }); hint('Reply deleted · ⌘Z to undo'); }
    else inCard(it, row, r.text, 'Reply…', text => act({ op: 'editReply', id: it.id, i, text }, { op: 'editReply', id: it.id, i, text: r.text }));
  } else if (a === 'resolve' || a === 'reopen') {
    act({ op: 'status', id: it.id, status: a === 'resolve' ? 'resolved' : 'open' }, { op: 'status', id: it.id, status: it.comment!.status });
  } else if (a === 'close') toggleOpen(it);
  else if (a === 'edit') editItem(it);
  else if (a === 'delete') { act({ op: 'archive', id: it.id }, { op: 'restore', id: it.id }); hint('Comment deleted · ⌘Z to undo'); }
});
$('#selbar').addEventListener('click', e => {
  const t = e.target as HTMLElement;
  if (t.tagName === 'CODE') { navigator.clipboard.writeText(t.textContent!); hint('Key copied'); }
  const a = t.dataset.bar;
  if (a === 'frame') frameSelection();
  else if (a === 'delete') deleteSelection();
  else if (a === 'unframe' && selSec) removeFrame(selSec);
});

// Archive is the delete: nothing is lost, ⌘Z (or the agent's restore) brings it back.
function deleteSelection() {
  if (selSec) return removeFrame(selSec);
  const ids = [...sel].filter(id => byId.has(id)); if (!ids.length) return;
  act({ op: 'batch', ops: ids.map(id => ({ op: 'archive', id })) }, { op: 'batch', ops: ids.map(id => ({ op: 'restore', id })) });
  select(); hint(`Deleted ${ids.length === 1 ? byId.get(ids[0])!.key : ids.length + ' items'} · ⌘Z to undo`);
}

// ---------- paste / drop ----------
async function addFiles(files: File[], at: [number, number]) {
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const asset = await upload(f, (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg'));
    await create({ op: 'add', kind: 'image', asset, at });
    at = [at[0] + 40, at[1] + 40];
  }
}
// An editor laid over part of a comment card (a reply row or the button row), same width, same scale.
function inCard(it: Item, part: HTMLElement, init: string, placeholder: string, save: (text: string) => void) {
  const k = 1 / view.z;
  part.style.visibility = 'hidden';
  const show = () => { part.style.visibility = ''; };
  editor({ x: it.x, y: it.y + (part.offsetTop - 6) * k, w: it.w, mode: 'line', init, placeholder, fixedW: true,
    onSave: text => { show(); if (text !== init) save(text); }, onCancel: show });
}

// Copy / paste of board items: the clipboard carries their ids; paste makes copies at the cursor.
const CLIP = 'drawpad-items:';
// One image or text card also goes out as a real image / text, so it pastes into other apps (chat, Figma).
document.addEventListener('copy', e => {
  if (editing || !board || !sel.size) return;
  const marker = CLIP + board.id + ':' + [...sel].join(',');
  lastCopy = marker;
  e.preventDefault(); e.clipboardData?.setData('text/plain', marker);
  const one = sel.size === 1 ? byId.get([...sel][0]) : undefined;
  if (one?.kind === 'text' && !one.comment) e.clipboardData?.setData('text/plain', cur(one).text ?? '');
  if (one?.kind === 'image') copyImage(one, marker).catch(() => {});
  hint(`Copied ${one?.kind === 'image' ? 'image' : sel.size === 1 ? one?.key : sel.size + ' items'} · ⌘V to paste`);
});
async function copyImage(it: Item, marker: string) {
  const img = new Image(); img.src = '/a/' + cur(it).asset; await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d')!.drawImage(img, 0, 0);
  const png = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png, 'text/plain': new Blob([marker], { type: 'text/plain' }) })]);
}
document.addEventListener('cut', e => {
  if (editing || !board || !sel.size) return;
  e.preventDefault(); e.clipboardData?.setData('text/plain', CLIP + board.id + ':' + [...sel].join(','));
  deleteSelection(); hint('Cut · ⌘V to paste');
});
async function pasteItems(ids: string[]) {
  const its = ids.map(id => byId.get(id)).filter(i => i && i.kind !== 'arrow' && i.kind !== 'mark' && !i.comment) as Item[];
  const r = bbox(its); if (!r) return;
  const res = await op({ op: 'duplicate', ids: its.map(i => i.id), dx: mouse[0] - r.x, dy: mouse[1] - r.y });
  const keys = res.split('\n').filter(l => /^\S+ v\d/.test(l)).map(l => l.split(' ')[0]);
  undos.push({ undo: { op: 'batch', ops: keys.map(id => ({ op: 'archive', id })) }, redo: { op: 'batch', ops: keys.map(id => ({ op: 'restore', id })) } }); redos.length = 0;
  await load(); select(board!.items.filter(i => keys.includes(i.key)).map(i => i.id));
}
document.addEventListener('paste', e => {
  if (editing || !board) return;
  const clip = e.clipboardData?.getData('text/plain') ?? '';
  if (clip.startsWith(CLIP + board.id + ':')) { e.preventDefault(); pasteItems(clip.slice(CLIP.length + board.id.length + 1).split(',')); return; }
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length) { e.preventDefault(); addFiles(files, mouse); return; }
  const text = e.clipboardData?.getData('text/plain')?.trim();
  if (!text) return;
  e.preventDefault();
  create(/^https?:\/\/\S+$/.test(text) ? { op: 'add', kind: 'link', url: text, at: mouse } : { op: 'add', kind: 'text', text, at: mouse });
});
view$.addEventListener('dragover', e => e.preventDefault());
view$.addEventListener('drop', e => { e.preventDefault(); addFiles([...(e.dataTransfer?.files ?? [])], toWorld(e.clientX, e.clientY)); });

// ---------- keys / toolbar ----------
const typing = (e: KeyboardEvent) => editing || ['TEXTAREA', 'INPUT'].includes((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable;
document.addEventListener('keydown', e => {
  if (typing(e)) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); if (!space) { space = true; view$.classList.add('hand'); } return; }
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redoLast() : undoLast()).catch(() => {}); return; }
  if ((e.metaKey || e.ctrlKey) && k === 'a') { e.preventDefault(); select(visible().map(i => i.id)); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); togglePanels(); return; }
  if (e.metaKey || e.ctrlKey) return;
  if (e.shiftKey && e.code === 'Digit1') fitAll();
  else if (e.shiftKey && e.code === 'Digit0') zoomTo(1);
  else if (k === 'v') setTool('select');
  else if (k === 'c') setTool('comment');
  else if (k === 'f') setTool('frame');
  else if (k === 't') setTool('text');
  else if (k === 'l') setTool('line');
  else if (k === 'a') setTool('arrow');
  else if (k === 'r') setTool('rect');
  else if (k === 'o') setTool('ellipse');
  else if (k === 'escape') { setTool('select'); select(); }
  else if (k === 'backspace' || k === 'delete') deleteSelection();
});
document.addEventListener('keyup', e => { if (e.key === ' ') { space = false; view$.classList.remove('hand'); } });
addEventListener('blur', () => { space = false; view$.classList.remove('hand'); });
document.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => (b.onclick = () => setTool(b.dataset.tool as typeof tool)));
$('#zpct').onclick = () => zoomTo(1);
$('#zin').onclick = () => zoomTo(Math.min(4, view.z * 1.25));
$('#zout').onclick = () => zoomTo(Math.max(0.03, view.z / 1.25));
// Settings: theme, and deleting for good what was deleted on the board (Delete only hides things so ⌘Z works).
document.addEventListener('click', async e => {
  const m = $('#setmenu'), t = e.target as HTMLElement;
  if (t.closest('#set')) {
    if (!m.hidden) { m.hidden = true; return; }
    const removed = board!.items.filter(i => i.state === 'archived' && !i.comment && i.kind !== 'arrow').length, light = document.body.classList.contains('light');
    setHTML(m, `<button data-s="theme">${light ? 'Dark' : 'Light'} theme</button><hr>` + (removed
      ? `<button data-s="purge" title="Deleting on the board only hides things (so ⌘Z works). This removes them, what's on them and their files from this project.">Clear deleted items (${removed})…</button>`
      : `<button disabled title="Things you delete on the board stay in the project (⌘Z can bring them back) until you remove them here.">No deleted items</button>`));
    m.hidden = false; return;
  }
  if (!m.contains(t)) { m.hidden = true; return; }
  const b = t.closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  m.hidden = true;
  if (b.dataset.s === 'theme') {
    const light = document.body.classList.toggle('light'); document.body.classList.toggle('dark', !light);
    localStorage.setItem('theme', light ? 'light' : 'dark');
  } else if (b.dataset.s === 'purge') {
    if (!confirm(`Clear ${b.textContent!.match(/\d+/)![0]} deleted items from this board for good, with their images and comments? This can't be undone.`)) return;
    const r = await op({ op: 'purge' }); hint(r[0].toUpperCase() + r.slice(1)); undos.length = 0; redos.length = 0;
  }
});
if (localStorage.getItem('theme') === 'light') { document.body.className = 'light'; }
$('#outline').addEventListener('click', e => {
  const li = (e.target as HTMLElement).closest('[data-item]') as HTMLElement | null, it = li && byId.get(li.dataset.item!);
  if (it) { fit(bbox([it])); return select([it.id]); }
  const d = (e.target as HTMLElement).closest('[data-key]') as HTMLElement | null;
  if (!d || !board || d.querySelector('[contenteditable="true"]')) return;
  const k = d.dataset.key!;
  if (k === '*') return fitAll();
  if (k === '~') return fit(bbox(solid().filter(i => !board!.sections.some(s => s.id === i.section))));
  const s = board.sections.find(x => x.id === k); if (s) { fit(sectionRect(s)); select([], s.id); }
});
$('#outline').addEventListener('dblclick', e => {
  const d = (e.target as HTMLElement).closest('[data-key]') as HTMLElement | null;
  const s = board?.sections.find(x => x.id === d?.dataset.key);
  if (s) renameInline(d!.querySelector('.name') as HTMLElement, s);
});
addEventListener('resize', applyView);
// The canvas container must never scroll (focus can scroll it to reveal an editor); panning is the view transform.
view$.addEventListener('scroll', () => { view$.scrollTop = 0; view$.scrollLeft = 0; });

// ---------- live ----------
let first = true;
const events = new EventSource('/api/events');
// Agent activity from the hooks: "working" fades after 90s without news (the agent may have been interrupted).
// Sent feedback reaches the agent with the human's next chat message (or when its current turn ends), so
// while it's idle with feedback waiting, the pill says to message it.
let actT = 0, agentWorking = false;
function pill() {
  const a = $('#agent'), show = (cls: string, text: string, title = '') => { a.className = cls; a.textContent = text; a.title = title; a.hidden = false; };
  if (agentWorking) show('working', 'Agent working');
  else if (lastWaiting > 0) show('waiting', 'Sent · message the agent', 'The agent gets your feedback with your next message in its chat (any message, e.g. "go")');
  else a.hidden = true;
}
events.addEventListener('activity', e => {
  const [state, ts] = String((e as MessageEvent).data).split(' '), age = Date.now() - Number(ts);
  clearTimeout(actT);
  agentWorking = state === 'working' && age < 90_000;
  if (agentWorking) actT = window.setTimeout(() => { agentWorking = false; pill(); }, 90_000 - age);
  pill();
});
events.onmessage = async e => {
  if (board && Number(e.data) === board.revision && !first) return;
  await load();
  if (first) {
    first = false;
    const saved = localStorage.getItem('view-' + board!.id);
    if (saved) { view = JSON.parse(saved); applyView(); } else fitAll();
    opened = new Set(JSON.parse(localStorage.getItem('open-' + board!.id) ?? '[]'));
    render();
    document.title = `DrawPad · ${board!.name}`;
    // One window per board: a newly opened window (it comes to the front) closes the older ones.
    const bc = new BroadcastChannel('drawpad-' + board!.id);
    bc.onmessage = m => { if (m.data === 'opened') window.close(); };
    bc.postMessage('opened');
  }
};

// Board switcher: the name in the top bar lists every project with a board; picking one loads it in this window.
document.addEventListener('click', async e => {
  const m = $('#projmenu'), t = e.target as HTMLElement;
  if (t.closest('#proj')) {
    if (!m.hidden) { m.hidden = true; return; }
    const { root, list } = await (await fetch('/api/projects')).json() as { root: string; list: { root: string; name: string }[] };
    setHTML(m, list.map(p => `<button data-root="${esc(p.root)}"${p.root === root ? ' class="cur"' : ''} title="${esc(p.root)}">${esc(p.name)}</button>`).join('') || '<i>no other boards</i>');
    m.hidden = false; return;
  }
  const b = t.closest('#projmenu button') as HTMLElement | null;
  m.hidden = true;
  if (!b || b.classList.contains('cur')) return;
  hint('Opening ' + b.textContent + '…');
  const r = await fetch('/api/switch', { method: 'POST', body: JSON.stringify({ root: b.dataset.root }) });
  if (r.ok) location.href = await r.text(); else hint('Could not open ' + b.textContent);
});

// ---------- comments panel ----------
// Every comment in one list, grouped by who has the ball. Click a row: zoom to its screen and open it.
let showResolved = false;
const lastBy = (it: Item) => it.comment!.thread.at(-1)?.by ?? it.createdBy;
function commentsPanel() {
  const cs = active().filter(i => i.comment);
  const needs = cs.filter(c => c.comment!.status !== 'resolved' && (c.comment!.status === 'addressed' || lastBy(c) === 'agent' || readState(c).startsWith('agent updated')));
  const open = cs.filter(c => c.comment!.status !== 'resolved' && !needs.includes(c));
  const held = open.filter(c => readState(c) === 'not sent yet'), waiting = open.filter(c => !held.includes(c));
  const done = cs.filter(c => c.comment!.status === 'resolved');
  const held2 = unsent();
  // The badge only counts replies not opened yet: a reply you've read needs nothing (resolving is optional tidying).
  const fresh = needs.filter(c => !c.seenByHuman).length;
  setHTML($('#cbtn'), `Comments${held2 ? `<b class="badge send">${held2} to send</b>` : fresh ? `<b class="badge">${fresh} new</b>` : ''}`);
  if (!document.body.classList.contains('cp')) return;
  const row = (c: Item) => {
    const k = c.comment!, t = byId.get(k.target!), n = k.thread.length;
    return `<div class="crow${sel.has(c.id) ? ' on' : ''}" data-c="${c.id}">` +
      `<span class="ct">${esc(cur(c).text ?? '')}</span><span class="cm2">${esc(t?.title ?? t?.key ?? '')}${orphan(c) ? ' (screen deleted)' : ''}${n ? ` · ${n} repl${n > 1 ? 'ies' : 'y'}` : ''}${c.createdBy === 'agent' ? ' · agent' : ''}${k.status === 'open' ? ` · ${readState(c)}` : ''}</span></div>`;
  };
  const group = (title: string, list: Item[], note: string) => list.length ? `<h4>${title} <span>${list.length}</span></h4><p class="cn">${note}</p>${list.map(row).join('')}` : '';
  setHTML($('#clist'), `<div class="ceye" data-c="eye" title="Show or hide comments on the canvas">Show on canvas<span class="sw${hideComments ? '' : ' on'}"></span></div>` + group('Not sent yet', held, 'press Send to agent (⌘↩) when you are done') + group('Agent replied', needs, 'reply, resolve, or just leave them') + group('With the agent', waiting, 'sent, not answered yet') +
    (done.length ? `<h4 class="tog" data-c="resolved">Resolved <span>${done.length}</span> ${showResolved ? '▾' : '▸'}<button class="clear" data-c="clear" title="Delete all resolved comments (⌘Z to undo)">Clear</button></h4>${showResolved ? done.map(row).join('') : ''}` : '') +
    (cs.length ? '' : '<p class="cn">No comments yet. Press C and click a screen.</p>'));
}
document.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  if (t.closest('#cbtn')) { setPanels(!document.body.classList.contains('nol'), !document.body.classList.contains('cp')); return; }
  if (t.closest('#lbtn')) { setPanels(document.body.classList.contains('nol'), document.body.classList.contains('cp')); return; }
  const r = t.closest('#cpanel [data-c]') as HTMLElement | null;
  if (!r) return;
  if (r.dataset.c === 'resolved') { showResolved = !showResolved; return commentsPanel(); }
  if (r.dataset.c === 'clear') return clearResolved();
  if (r.dataset.c === 'eye') { hideComments = !hideComments; localStorage.setItem('hidecm', hideComments ? '1' : ''); shownId = ''; render(); return commentsPanel(); }
  const c = byId.get(r.dataset.c!); if (!c) return;
  const tg = byId.get(c.comment!.target!);
  // The screen plus the card's corner (cards keep screen size, so leave ~its size around it).
  fit(bbox([...(tg?.state === 'active' ? [tg] : []), { x: c.x, y: c.y, w: 260, h: 160 }]));
  sel = new Set([c.id]); shownId = c.id;
  if (closed(c)) toggleOpen(c); else render();
});
// Resolved comments go away in one undoable step (archived, like Delete).
function clearResolved() {
  const ids = active().filter(i => i.comment?.status === 'resolved').map(i => i.id); if (!ids.length) return;
  act({ op: 'batch', ops: ids.map(id => ({ op: 'archive', id })) }, { op: 'batch', ops: ids.map(id => ({ op: 'restore', id })) });
  ids.forEach(id => sel.delete(id)); if (ids.includes(shownId)) shownId = '';
  hint(`Cleared ${ids.length} resolved comment${ids.length > 1 ? 's' : ''} · ⌘Z to undo`);
}
if (localStorage.getItem('cp')) document.body.classList.add('cp');
if (localStorage.getItem('nol')) document.body.classList.add('nol');

// ---------- panels ----------
// Left sidebar (outline) and right comments panel. ⌘\ hides both and brings back what was open (Figma's
// "hide UI"); the toolbar stays. Opening/closing the left one shifts the view so the canvas stays put on screen.
let panelStash: [boolean, boolean] | null = null;
// The left sidebar is resizable (long page names): drag its edge; double-click resets. The canvas stays put.
let lw = Number(localStorage.getItem('lw')) || 200;
const setLw = (w: number) => {
  w = Math.round(Math.min(480, Math.max(150, w)));
  view.x -= w - lw; lw = w; document.body.style.setProperty('--lw', w + 'px');
  if (board) applyView();
};
document.body.style.setProperty('--lw', lw + 'px');
$('#lgrip').addEventListener('pointerdown', e => {
  const g = e.currentTarget as HTMLElement; g.setPointerCapture(e.pointerId); g.classList.add('drag');
  const mv = (m: PointerEvent) => setLw(m.clientX);
  g.addEventListener('pointermove', mv);
  g.addEventListener('pointerup', () => { g.removeEventListener('pointermove', mv); g.classList.remove('drag'); localStorage.setItem('lw', String(lw)); }, { once: true });
});
$('#lgrip').addEventListener('dblclick', () => { setLw(200); localStorage.removeItem('lw'); });
function setPanels(left: boolean, right: boolean) {
  const b = document.body;
  if (left === b.classList.contains('nol')) { view.x += left ? -lw : lw; if (board) applyView(); }
  b.classList.toggle('nol', !left); b.classList.toggle('cp', right);
  localStorage.setItem('nol', left ? '' : '1'); localStorage.setItem('cp', right ? '1' : '');
  commentsPanel();
}
function togglePanels() {
  const l = !document.body.classList.contains('nol'), r = document.body.classList.contains('cp');
  if (l || r) { panelStash = [l, r]; setPanels(false, false); }
  else { const [a, c] = panelStash ?? [true, true]; panelStash = null; setPanels(a, c); }
}

$('#send').addEventListener('click', () => { sendFeedback(); });
// ⌘↩ sends (when not typing in an editor, where it saves).
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !(e.target as HTMLElement).closest('textarea,input,[contenteditable]')) { e.preventDefault(); sendFeedback(); }
});
