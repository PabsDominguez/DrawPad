import fs from 'node:fs';
import path from 'node:path';
import type { Board, By, Kind, Intent, Item, Mark, Reply, Section, Source, Version } from './types.ts';
import { ensureDirs, paths, writeAtomic } from './project.ts';
import { imageSize, pixelScale, makeThumb, thumbLater, toJpg, probeDesign, renderHtml, svgSize } from './images.ts';
import { GAP, PAD, SECTION_GAP, contentBottom, imageBox, kindOf, moveSection, overlapping, place, sectionRect, solid, textHeight } from './layout.ts';

export interface AddArgs {
  kind: 'image' | 'text' | 'link' | 'html';
  key?: string; title?: string; section?: string;
  path?: string; asset?: string; text?: string; url?: string;
  at?: [number, number]; below?: string; rightOf?: string; inRowWith?: string; noPush?: boolean;
  width?: number; height?: number; pw?: number; ph?: number;
  source?: Source; note?: string; by?: By; color?: string;
  rendered?: { png: string; w: number; h: number; warn: string[]; deps?: string[] }; // designs: made by addDesign
  checked?: string[]; // captures: the page's check warnings
}

// Known warnings (same as the previous version) are deliberate or already judged: one summary line instead.
function sortWarn(warn: string[], prev: string[] = []): string[] {
  const known = new Set(prev), fresh = warn.filter(w => !known.has(w)), same = warn.length - fresh.length;
  const knownList = warn.filter(w => known.has(w)).map(w => w.length > 50 ? w.slice(0, 49) + '…' : w);
  return [...fresh, ...(same ? [`(known, unchanged: ${knownList.slice(0, 2).join('; ')}${same > 2 ? `; +${same - 2}` : ''})`] : [])];
}

const now = () => new Date().toISOString();
const SCHEMA = 1;

export class Store {
  root: string;
  p: ReturnType<typeof paths>;
  board: Board;
  onChange: ((rev: number) => void)[] = [];

  constructor(root: string) {
    this.root = root;
    this.p = ensureDirs(root);
    if (fs.existsSync(this.p.board)) this.board = migrate(JSON.parse(fs.readFileSync(this.p.board, 'utf8')));
    else {
      this.board = { schemaVersion: SCHEMA, revision: 0, nextId: 1, id: `b${Date.now().toString(36)}`, name: path.basename(root),
        background: 'dark', round: 1, released: 0, items: [], sections: [], relations: [], groups: [], rounds: [] };
      this.save();
    }
  }

  save() {
    writeAtomic(this.p.board, JSON.stringify(this.board, null, 1));
    for (const f of this.onChange) f(this.board.revision);
  }
  bump() { return ++this.board.revision; }
  nid() { return this.board.nextId++; }

  find(ref: string): Item {
    const it = this.board.items.find(i => i.key === ref) ?? this.board.items.find(i => i.id === ref);
    if (!it) throw new Error(`no item "${ref}"`);
    return it;
  }
  sectionByTitle(title: string, create = true): Section | undefined {
    let s = this.board.sections.find(x => x.title.toLowerCase() === title.toLowerCase());
    if (!s && create) {
      const bottom = contentBottom(this.board);
      s = { id: `s${this.nid()}`, title, x: 0, y: bottom === null ? 0 : bottom + SECTION_GAP + PAD, rev: this.board.revision };
      this.board.sections.push(s);
    }
    return s;
  }
  // Section whose box contains the point, ignoring one item.
  sectionAt(x: number, y: number, ignore?: string): Section | undefined {
    return this.board.sections.find(s => {
      const r = sectionRect(this.board, s, ignore);
      return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    });
  }

  // Upsert by key: same key adds a version. Returns the one-line result (+ problems).
  add(a: AddArgs): string {
    const by = a.by ?? 'agent';
    for (const r of [a.below, a.rightOf, a.inRowWith]) if (r) this.find(r); // a wrong anchor fails before anything changes
    // A note card added on its own for an item is as wide as the item, like --note's.
    const parent = a.kind === 'text' && !a.width && a.key?.endsWith('-note') ? this.board.items.find(i => i.key === a.key!.slice(0, -5) && i.state === 'active') : undefined;
    if (parent && !this.board.items.some(i => i.key === a.key)) a.width = parent.w;
    const rev = this.bump();
    let it = a.key ? this.board.items.find(i => i.key === a.key) : undefined;
    const design = a.kind === 'html';
    let renderWarn: string[] = [];
    if (design) a.kind = 'image';
    if (it && it.kind !== a.kind) throw new Error(`key "${a.key}" is a ${it.kind}, not ${a.kind}`);
    const isNew = !it;
    const sec = a.section ? this.sectionByTitle(a.section)! : undefined; // before the item exists, so it doesn't count as content
    const n = this.nid();
    const key = a.key ?? `${a.kind === 'image' ? 'img' : a.kind}-${n}`;
    let ver: Version = { v: it ? it.versions[it.versions.length - 1].v + 1 : 1, at: now() };
    let unchanged = false;
    // Adding to an archived key brings it back (with its note card) instead of versioning it out of sight.
    const restored = !!it && it.state !== 'active';
    if (restored) this.setState(it!.key, 'active');
    if (a.note) ver.note = a.note;

    if (design) {
      if (!a.path || !fs.existsSync(a.path)) throw new Error(`no file ${a.path}`);
      const stem = `${key.replace(/[^\w.-]/g, '_')}-v${ver.v}`, prev = it?.versions.at(-1);
      if (!a.rendered) throw new Error('designs go through addDesign');
      const { w: cw, h: ch, warn } = a.rendered;
      // Same pixels at the same size as the current version: no new version.
      if (prev?.asset && prev.cw === cw && sameFile(a.rendered.png, path.join(this.p.assets, prev.asset))) unchanged = true;
      if (!unchanged) fs.renameSync(a.rendered.png, path.join(this.p.assets, stem + '.png'));
      // Source copy for the live view; <base> points at its folder (served under /p/) so relative files load.
      const rel = path.relative(this.root, path.dirname(a.path)).split(path.sep).join('/');
      let src = fs.readFileSync(a.path, 'utf8');
      if (!rel.startsWith('..') && !/^[a-z]:/i.test(rel)) { const base = `<base href="/p/${rel ? encodeURI(rel) + '/' : ''}">`; src = /<head[^>]*>/i.test(src) ? src.replace(/<head[^>]*>/i, m => m + base) : base + src; }
      if (!unchanged) fs.writeFileSync(path.join(this.p.assets, stem + '.html'), src);
      ver.warn = warn;
      renderWarn = sortWarn(warn, it?.versions.at(-1)?.warn);
      if (unchanged) { ver = prev!; ver.checked = now(); }
      else {
        Object.assign(ver, { asset: stem + '.png', html: stem + '.html', cw, pw: cw * 2, ph: ch * 2 });
        const deps = (a.rendered.deps ?? []).map(f => path.relative(this.root, f).split(path.sep).join('/')).filter(f => f && !f.startsWith('..') && !f.startsWith('.drawpad'));
        if (deps.length) ver.deps = deps;
        const askedH = a.height ?? prev?.ch; if (askedH) ver.ch = askedH;
        const v2 = ver;
        ver.thumb = makeThumb(path.join(this.p.assets, stem + '.png'), cw * 2);
        thumbLater(path.join(this.p.assets, stem + '.png'), cw * 2, t => this.thumbDone(v2, t));
      }
    } else if (a.kind === 'image') {
      let file: string;
      if (a.asset) file = path.join(this.p.assets, path.basename(a.asset));
      else if (a.path) {
        if (!fs.existsSync(a.path)) throw new Error(`no file ${a.path}`);
        const name = `${key.replace(/[^\w.-]/g, '_')}-v${ver.v}${path.extname(a.path).toLowerCase() || '.png'}`;
        file = path.join(this.p.assets, name);
        fs.copyFileSync(a.path, file);
      } else throw new Error('image needs a path');
      const last = it?.versions.at(-1);
      if (a.path && last?.asset && sameFile(file, path.join(this.p.assets, last.asset)) && file !== path.join(this.p.assets, last.asset)) {
        fs.rmSync(file, { force: true }); unchanged = true; ver = last;
      }
      if (a.checked) {
        renderWarn = sortWarn(a.checked, last?.warn);
        ver.warn = a.checked;
      }
      // A capture identical to another item's current image is usually a stale screenshot (wrong screen).
      if (by === 'agent' && !unchanged) {
        const bytes = fs.readFileSync(file);
        const twin = this.board.items.find(o => o.key !== key && o.kind === 'image' && o.state === 'active' && (() => {
          const f = o.versions.at(-1)?.asset; if (!f) return false;
          const p = path.join(this.p.assets, f);
          try { return fs.statSync(p).size === bytes.length && fs.readFileSync(p).equals(bytes); } catch { return false; }
        })());
        if (twin) renderWarn.push(`identical to ${twin.key} v${twin.versions.at(-1)!.v}: stale capture?`);
      }
      if (!unchanged) {
        const size = imageSize(file) ?? (a.pw && a.ph ? [a.pw, a.ph] : [800, 600]);
        // The agent's screenshots land at their real size (CSS px), comparable with designs; the human's pastes small.
        if (by === 'agent' && !a.width && !a.height) a.width = Math.min(2000, Math.round(size[0] / pixelScale(file)));
        ver.asset = path.basename(file); [ver.pw, ver.ph] = size;
        const v2 = ver;
        ver.thumb = makeThumb(file, size[0]);
        thumbLater(file, size[0], t => this.thumbDone(v2, t));
      }
    } else if (a.kind === 'text') ver.text = a.text ?? '';
    else if (a.kind === 'link') { if (!a.url) throw new Error('link needs a url'); ver.url = a.url; }

    if (!it) {
      it = { id: `i${n}`, key, kind: a.kind as Kind, x: 0, y: 0, w: 0, h: 0, z: n, state: 'active', versions: [],
        createdBy: by, round: this.board.round, createdAt: now(), rev, seenByHuman: by === 'human' };
      this.board.items.push(it);
    }
    if (!unchanged) it.versions.push(ver);
    it.rev = rev;
    if (a.title) it.title = a.title;
    if (a.color) it.color = a.color;
    if (a.source) it.source = a.source;
    if (by === 'agent') { if (!unchanged) it.seenByHuman = false; }
    else this.fromHuman(it, rev);

    // size
    const oldH = it.h;
    if (design) {
      // New, or a new width asked for: the box takes the design's own size (else keep the human's scale).
      const before = it.versions.at(unchanged ? -1 : -2);
      if (isNew || (a.width && before?.cw !== ver.cw)) [it.w, it.h] = [ver.cw!, Math.round(ver.ph! / 2)];
      else it.h = Math.round(it.w * ver.ph! / ver.pw!);
    } else if (a.kind === 'image') {
      if (isNew || a.width || a.height) [it.w, it.h] = imageBox(ver.pw!, ver.ph!, a.width, a.height);
      else it.h = Math.round(it.w * ver.ph! / ver.pw!);
    } else if (a.kind === 'text') {
      it.w = a.width ?? (it.w || 280);
      it.h = a.height ?? textHeight(ver.text!, it.w);
    } else if (isNew) { it.w = a.width ?? 280; it.h = a.height ?? 96; }

    // section + placement. A design's own note card (key-note) follows it below, so it never pushes it aside.
    const card = a.key?.endsWith('-note') ? undefined : this.board.items.find(i => i.key === `${key}-note` && i.state === 'active');
    let problems: string[] = [];
    const oldSection = it.section;
    if (by === 'human' && a.at) {
      it.x = Math.round(a.at[0]); it.y = Math.round(a.at[1]);
      it.section = sec ? sec.id : this.sectionAt(it.x, it.y, it.id)?.id;
    } else {
      if (sec) it.section = sec.id;
      const anchor = (r?: string) => (r ? this.find(r) : undefined);
      const o = { at: a.at, below: anchor(a.below), rightOf: anchor(a.rightOf), inRowWith: anchor(a.inRowWith), noPush: a.noPush, ignore: card?.id };
      if (!a.section && !isNew && !(o.at || o.below || o.rightOf || o.inRowWith)) {
        // Grew in place: what sits below it in its column (its note card too) moves down by as much.
        const grow = it.h - oldH;
        if (grow > 0) for (const o2 of this.board.items) {
          if (o2 === it || o2.state !== 'active' || o2.comment || o2.kind === 'mark' || o2.section !== it.section) continue;
          if (o2.y >= it.y + oldH && o2.x < it.x + it.w && it.x < o2.x + o2.w) { o2.y += grow; o2.rev = rev; }
        }
        problems = place(this.board, it, { at: [it.x, it.y], noPush: a.noPush, ignore: card?.id }).filter(p => !p.includes(' was in the way'));
      } else {
        if (!a.section && (o.below || o.rightOf || o.inRowWith)) it.section = (o.below ?? o.rightOf ?? o.inRowWith)!.section;
        if (isNew || o.at || o.below || o.rightOf || o.inRowWith || it.section !== oldSection) problems = place(this.board, it, o);
      }
    }
    if (a.kind === 'link' && by === 'human' && !a.title) this.fetchTitle(it, ver.url!);
    if (card && !(a.note && a.note !== card.versions.at(-1)?.text)) { card.w = it.w; card.rev = rev; place(this.board, card, { below: it, noPush: true }); }
    if (by === 'agent') { const ov = overlapping(this.board, it).map(([p, q]) => p === it!.key ? q : p); if (ov.length) problems.push(`overlaps ${ov.join(', ')}`); }
    this.save();
    // --note on a design or image: a note card under it, as wide as it (same key + "-note"; a re-add without
    // --note leaves the card as it was). Text items are notes already.
    if (a.note && a.kind !== 'text' && !a.key?.endsWith('-note')) {
      const nk = `${key}-note`, card = this.board.items.find(i => i.key === nk);
      if (card?.versions.at(-1)?.text !== a.note) this.add({ kind: 'text', key: nk, text: a.note, below: key, width: it.w, noPush: !!card, by });
    }
    return line(this, it) + (unchanged ? ' unchanged (same as v' + ver.v + ', no new version)' : '') + (restored ? ' (restored from archive)' : '') +
      [...renderWarn, ...problems].map(p => `\n  ! ${p}`).join('') + ((design || a.checked) && !renderWarn.length ? '\n  checks ok' : '');
  }

  // Designs render first (async, in the shared headless Chrome), then go in like any add.
  async addDesign(a: AddArgs): Promise<string> {
    if (!a.path || !fs.existsSync(a.path)) throw new Error(`no file ${a.path}`);
    const prev = a.key ? this.board.items.find(i => i.key === a.key)?.versions.at(-1) : undefined;
    const svg = a.path.toLowerCase().endsWith('.svg') ? svgSize(a.path) : null;
    const cw = Math.round(a.width ?? prev?.cw ?? svg?.[0] ?? 1280);
    const h = a.height ?? prev?.ch ?? (svg ? Math.round(svg[1] * cw / svg[0]) : undefined);
    const png = path.join(this.p.assets, `.render-${Date.now()}${Math.random().toString(36).slice(2, 6)}.png`);
    try {
      const r = await renderHtml(a.path, png, cw, h);
      return this.add({ ...a, kind: 'html', rendered: { png, ...r } });
    } finally { fs.rmSync(png, { force: true }); }
  }

  // Project files that changed after this design was rendered (the design needs a re-add to show them).
  stale(it: Item): string[] {
    const v = it.versions.at(-1);
    if (!v?.deps || it.state !== 'active') return [];
    const t = Date.parse(v.checked ?? v.at);
    return v.deps.filter(f => { try { return fs.statSync(path.join(this.root, f)).mtimeMs > t + 1000; } catch { return false; } });
  }

  // A screenshot of a web page (URL or local file) at a CSS width, rendered by the hidden Chromium (works below
  // the ~500px a headless window allows). Lands at its CSS size, like a design of the same width.
  async capture(a: AddArgs & { url: string }): Promise<string> {
    const png = path.join(this.p.assets, `.capture-${Date.now()}.png`), w = a.width ?? 1280;
    try {
      const r = await renderHtml(a.url, png, w, a.height);
      return this.add({ ...a, kind: 'image', path: png, width: r.w, height: undefined, url: undefined, source: a.source ?? { note: a.url }, checked: r.warn });
    } finally { fs.rmSync(png, { force: true }); }
  }

  // Not macOS: a thumbnail made after the add (images.ts thumbLater).
  private thumbDone(ver: Version, name: string) {
    ver.thumb = name;
    const it = this.board.items.find(i => i.versions.includes(ver));
    if (it) { it.rev = this.bump(); this.save(); }
  }

  // A small JPG to look at (path): one design at 1x, or a whole section laid out as on the board.
  async look(ref: string, section?: string, width?: number): Promise<string> {
    const jpg = toJpg;
    if (section) {
      const sec = this.sectionByTitle(section, false);
      if (!sec) throw new Error(`no section "${section}"`);
      const m = this.board.items.filter(i => i.section === sec.id && i.state === 'active' && !i.comment && (i.kind === 'image' || i.kind === 'text'));
      if (!m.length) throw new Error('section is empty');
      const x0 = Math.min(...m.map(i => i.x)) - 20, y0 = Math.min(...m.map(i => i.y)) - 20;
      const W = Math.max(...m.map(i => i.x + i.w)) - x0 + 20, H = Math.max(...m.map(i => i.y + i.h)) - y0 + 20;
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const body = m.map(i => {
        const v = i.versions.at(-1)!, pos = `left:${i.x - x0}px;top:${i.y - y0}px;width:${i.w}px;height:${i.h}px`;
        return i.kind === 'image' && v.asset ? `<img src="${encodeURI(v.asset)}" style="position:absolute;${pos}">`
          : `<div style="position:absolute;${pos};box-sizing:border-box;padding:10px;background:#fff;border:1px solid #ccc;font:13px/1.4 -apple-system,sans-serif;overflow:hidden">${esc(v.text ?? '')}</div>`;
      }).join('');
      // Arrows and drawings as the human sees them (agents check that an arrow points at the right spot).
      const by = new Map(m.map(i => [i.id, i]));
      const line = (x1: number, y1: number, x2: number, y2: number, c: string, head: boolean) =>
        `<line x1="${x1 - x0}" y1="${y1 - y0}" x2="${x2 - x0}" y2="${y2 - y0}" stroke="${c}" stroke-width="3"${head ? ' marker-end="url(#h)"' : ''}/>`;
      const svg: string[] = [];
      for (const a of this.board.items.filter(i => i.kind === 'arrow' && i.state === 'active' && by.has(i.from!) && by.has(i.to!))) {
        const f = by.get(a.from!)!, t = by.get(a.to!)!, [px, py] = a.toPoint ?? [0.5, 0.5];
        const tx = t.x + px * t.w, ty = t.y + py * t.h, fx = Math.max(f.x, Math.min(tx, f.x + f.w)), fy = Math.max(f.y, Math.min(ty, f.y + f.h));
        svg.push(line(fx, fy, tx, ty, '#e5484d', true));
        if (a.label) svg.push(`<text x="${(fx + tx) / 2 - x0}" y="${(fy + ty) / 2 - y0 - 6}" font-size="13" font-family="sans-serif" fill="#e5484d">${esc(a.label)}</text>`);
      }
      for (const k of this.board.items.filter(i => i.mark && i.state === 'active' && (!i.mark.on || by.has(i.mark.on)))) {
        const on = k.mark!.on ? by.get(k.mark!.on) : undefined, p = k.mark!.pts;
        const [x1, y1, x2, y2] = on ? [on.x + p[0] * on.w, on.y + p[1] * on.h, on.x + p[2] * on.w, on.y + p[3] * on.h] : p;
        if (!on && (Math.max(x1, x2) < x0 || Math.min(x1, x2) > x0 + W || Math.max(y1, y2) < y0 || Math.min(y1, y2) > y0 + H)) continue;
        const c = '#f76b15', sh = k.mark!.shape, L = Math.min(x1, x2) - x0, T = Math.min(y1, y2) - y0, w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        svg.push(sh === 'rect' ? `<rect x="${L}" y="${T}" width="${w}" height="${h}" fill="none" stroke="${c}" stroke-width="3"/>`
          : sh === 'ellipse' ? `<ellipse cx="${L + w / 2}" cy="${T + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="none" stroke="${c}" stroke-width="3"/>`
          : line(x1, y1, x2, y2, c, sh === 'arrow'));
      }
      const overlay = svg.length ? `<svg width="${W}" height="${H}" style="position:absolute;left:0;top:0"><defs><marker id="h" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>${svg.join('')}</svg>` : '';
      const slug = sec.title.replace(/\W+/g, '_'), html = path.join(this.p.assets, `.look-${slug}.html`), png = path.join(this.p.assets, `.look-${slug}.png`);
      const dst = path.join(this.p.assets, `section-${slug}.look.jpg`);
      fs.writeFileSync(html, `<!doctype html><body style="margin:0;background:#e8e8e8;position:relative;width:${W}px;height:${H}px">${body}${overlay}`);
      try { await renderHtml(html, png, W, H); await jpg(png, dst, Math.min(width ?? 1000, W)); } finally { fs.rmSync(html, { force: true }); fs.rmSync(png, { force: true }); }
      return dst;
    }
    const v = this.find(ref).versions.at(-1)!;
    if (!v.asset || !v.pw) throw new Error(`no image for ${ref}`);
    const cssW = v.cw ?? Math.round(v.pw / 2), w = Math.min(width ?? 800, cssW);
    const src = path.join(this.p.assets, v.asset), dst = src.replace(/\.[^.]+$/, '') + (w === Math.min(800, cssW) ? '' : `-${w}`) + '.look.jpg';
    if (!fs.existsSync(dst)) await jpg(src, dst, w);
    return dst;
  }

  private async fetchTitle(it: Item, url: string) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'drawpad' } });
      const m = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(await r.text());
      if (m) { it.title = m[1].trim().replace(/&amp;/g, '&'); it.rev = this.bump(); this.save(); }
    } catch { /* title stays empty */ }
  }

  // section: set explicitly (used by undo; null = loose) instead of inferring it from the drop point.
  move(ref: string, x: number, y: number, w?: number, h?: number, by: By = 'agent', section?: string | null): string {
    const it = this.find(ref);
    const rev = this.bump();
    const dx = x - it.x, dy = y - it.y;
    it.x = Math.round(x); it.y = Math.round(y);
    if (w) it.w = Math.round(w);
    if (h) it.h = Math.round(h);
    it.rev = rev;
    // A design's note card moves with it.
    const card = !it.key.endsWith('-note') && (dx || dy) ? this.board.items.find(i => i.key === `${it.key}-note` && i.state === 'active') : undefined;
    if (card) { card.x += Math.round(dx); card.y += Math.round(dy); card.rev = rev; if (section !== undefined) card.section = section ?? undefined; }
    // Dragging never takes an item out of its section (the box stretches to follow it).
    // Dropping it inside another section's box moves it into that section.
    if (section !== undefined) it.section = section ?? undefined;
    else if (by === 'human' && it.kind !== 'arrow' && (dx || dy)) {
      // A drawn frame is a real box: dropping an item outside it takes the item out.
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      const into = this.sectionAt(cx, cy, it.id);
      const own = this.board.sections.find(s => s.id === it.section);
      if (into && into.id !== it.section) it.section = into.id;
      else if (own?.w && !into) it.section = undefined;
      else if (own && !own.w && !solid(this.board).some(i => i.section === own.id && i.id !== it.id)) { own.x += dx; own.y += dy; own.rev = rev; }
    }
    this.save();
    const ov = by === 'agent' ? overlapping(this.board, it).map(([p, q]) => p === it.key ? q : p) : [];
    return line(this, it) + (ov.length ? `\n  ! overlaps ${ov.join(', ')}` : '');
  }

  // Removes one version (default: the latest). Numbers are never reused; a version with comments stays.
  drop(ref: string, v?: number): string {
    const it = this.find(ref);
    const target = v ?? it.versions[it.versions.length - 1].v;
    const idx = it.versions.findIndex(x => x.v === target);
    if (idx < 0) throw new Error(`${it.key} has no v${target}`);
    if (it.versions.length === 1) throw new Error(`v${target} is the only version of ${it.key}; use archive`);
    const refs = this.board.items.filter(c => c.comment?.target === it.id && c.comment.targetVersion === target && c.state === 'active');
    if (refs.length) throw new Error(`v${target} has comments (${refs.map(c => c.key).join(', ')}); archive them first`);
    const [gone] = it.versions.splice(idx, 1);
    for (const f of [gone.asset, gone.thumb]) if (f) fs.rmSync(path.join(this.p.assets, f), { force: true });
    const last = it.versions[it.versions.length - 1];
    if (it.kind === 'image' && last.pw && last.ph) it.h = Math.round(it.w * last.ph / last.pw);
    it.rev = this.bump();
    this.save();
    return `${it.key} dropped v${target}; now v${last.v} (${it.versions.length} versions)`;
  }

  moveSection(id: string, dx: number, dy: number) {
    const s = this.board.sections.find(x => x.id === id || x.title === id);
    if (!s) throw new Error(`no section ${id}`);
    this.bump(); moveSection(this.board, s, dx, dy); this.save();
    return `section "${s.title}" moved`;
  }

  renameSection(id: string, title: string) {
    const s = this.board.sections.find(x => x.id === id);
    if (!s) throw new Error(`no section ${id}`);
    s.title = title; s.rev = this.bump(); this.save();
    return `section "${title}"`;
  }

  // Copies of items (the human's copy / paste), offset by dx, dy. Images get their own asset file.
  duplicate(ids: string[], dx: number, dy: number): string {
    return ids.map(id => this.find(id)).filter(it => it.kind !== 'arrow' && !it.comment).map(it => {
      const v = it.versions[it.versions.length - 1];
      if (it.kind === 'mark') return '';
      return this.add({ kind: it.kind as 'image' | 'text' | 'link', by: 'human', at: [it.x + dx, it.y + dy], width: it.w, height: it.h, title: it.title,
        text: v.text, url: v.url, path: v.asset ? path.join(this.p.assets, v.asset) : undefined });
    }).join('\n');
  }

  // The human's drawings (lines, arrows, boxes, ellipses).
  mark(a: { shape: Mark['shape']; pts: Mark['pts']; on?: string; crop?: string; by?: By }): string {
    const rev = this.bump(), n = this.nid(), by = a.by ?? 'human';
    const it: Item = { id: `i${n}`, key: `m-${n}`, kind: 'mark', x: 0, y: 0, w: 0, h: 0, z: n, state: 'active', versions: [{ v: 1, at: now() }],
      createdBy: by, round: this.board.round, createdAt: now(), rev, seenByHuman: by === 'human', mark: { shape: a.shape, pts: a.pts } };
    if (a.on) it.mark!.on = this.find(a.on).id;
    if (a.crop) it.mark!.crop = path.basename(a.crop);
    if (by === 'human') this.fromHuman(it, rev);
    this.board.items.push(it); this.save();
    this.markElements(it);
    return `${it.key} ${a.shape}`;
  }
  remark(ref: string, pts: Mark['pts'], crop?: string): string {
    const it = this.find(ref);
    if (!it.mark) throw new Error(`${it.key} is not a drawing`);
    const rev = this.bump();
    it.mark.pts = pts; it.rev = rev;
    if (crop) it.mark.crop = path.basename(crop);
    if (it.createdBy === 'human') this.fromHuman(it, rev);
    delete it.mark.els;
    this.save();
    this.markElements(it);
    return `${it.key} moved`;
  }

  // Drawings on designs: the elements under a line's two ends (or a box's centre), like pinElement.
  private async markElements(m: Item) {
    const k = m.mark!, v = k.on ? this.board.items.find(i => i.id === k.on)?.versions.at(-1) : undefined;
    if (!v?.html || !v.cw || !v.ph) return;
    const w = v.cw, h = v.ph / 2, [x1, y1, x2, y2] = k.pts, before = JSON.stringify(k.pts);
    const at = (x: number, y: number) => `elAt(d,${x * w},${y * h})`;
    const call = k.shape === 'line' || k.shape === 'arrow' ? `[${at(x1, y1)},${at(x2, y2)}]` : `[${at((x1 + x2) / 2, (y1 + y2) / 2)}]`;
    try {
      const els = await probeDesign(path.join(this.p.assets, v.html), this.root, w, h, call);
      if (!Array.isArray(els) || JSON.stringify(k.pts) !== before) return;
      k.els = els.map(e => e ?? 'nothing'); m.rev = this.bump(); this.save();
    } catch { /* coordinates still work */ }
  }

  // A frame the human drew (or the undo of removing one): explicit box, adopts the given items in place.
  frame(f: { id?: string; title?: string; x: number; y: number; w?: number; h?: number; ids?: string[] }): string {
    const rev = this.bump();
    const id = f.id && !this.board.sections.some(s => s.id === f.id) ? f.id : `s${this.nid()}`;
    let n = this.board.sections.length + 1;
    while (this.board.sections.some(s => s.title === `Frame ${n}`)) n++;
    const s: Section = { id, title: f.title ?? `Frame ${n}`, x: Math.round(f.x), y: Math.round(f.y), rev };
    if (f.w && f.h) { s.w = Math.round(f.w); s.h = Math.round(f.h); }
    this.board.sections.push(s);
    for (const r of f.ids ?? []) { const it = this.find(r); it.section = id; it.rev = rev; }
    this.save();
    return `${id} section "${s.title}"`;
  }
  // Removes a section; its items stay where they are (loose, or back where `restore` says).
  unframe(id: string, restore: Record<string, string | null> = {}): string {
    const s = this.board.sections.find(x => x.id === id);
    if (!s) throw new Error(`no section ${id}`);
    const rev = this.bump();
    this.board.sections = this.board.sections.filter(x => x !== s);
    for (const it of this.board.items) {
      if (it.section === id) { it.section = undefined; it.rev = rev; }
      if (it.id in restore) { it.section = restore[it.id] ?? undefined; it.rev = rev; }
    }
    this.save();
    return `section "${s.title}" removed`;
  }
  resizeSection(id: string, x: number, y: number, w?: number, h?: number): string {
    const s = this.board.sections.find(q => q.id === id);
    if (!s) throw new Error(`no section ${id}`);
    s.x = Math.round(x); s.y = Math.round(y);
    if (w && h) { s.w = Math.round(w); s.h = Math.round(h); } else { delete s.w; delete s.h; }
    s.rev = this.bump(); this.save();
    return `section "${s.title}" resized`;
  }

  // Creates the section if needed and moves the given items into its row.
  section(title: string, keys: string[]): string {
    this.bump();
    // A new section made from items that are already on the board forms around them where they are (it used
    // to move them to the bottom of the board); an existing section takes them in as its next items.
    const isNew = !this.sectionByTitle(title, false), items = keys.map(k => this.find(k));
    const s = this.sectionByTitle(title)!;
    if (isNew && items.length) {
      s.x = Math.min(...items.map(i => i.x)); s.y = Math.min(...items.map(i => i.y));
      for (const it of items) { it.section = s.id; it.rev = this.board.revision; }
      this.save();
      return `section "${s.title}": ${items.map(i => i.key).join(', ')} kept in place`;
    }
    const out: string[] = [];
    for (const it of items) {
      it.section = s.id; it.rev = this.board.revision;
      const p = place(this.board, it, {});
      out.push(`${it.key}@${it.x},${it.y}` + p.map(x => ` (${x})`).join(''));
    }
    this.save();
    return `section "${s.title}"${out.length ? ': ' + out.join(', ') : ''}`;
  }

  // Human edits to their own text; agent edits go through add (versions).
  edit(ref: string, f: { text?: string; title?: string; intent?: Intent; h?: number; w?: number }, by: By): string {
    const it = this.find(ref);
    if (f.text !== undefined && it.createdBy !== by) throw new Error(`${it.key} belongs to the ${it.createdBy}`);
    const rev = this.bump();
    const cur = it.versions[it.versions.length - 1];
    if (f.text !== undefined) {
      // Rewrites in place until the agent has read it; after that an edit is a new version.
      if (!it.delivered) cur.text = f.text;
      else it.versions.push({ v: cur.v + 1, at: now(), text: f.text });
      it.h = f.h ?? textHeight(f.text, it.w);
    }
    if (f.w) it.w = f.w;
    if (f.title !== undefined) it.title = f.title;
    if (f.intent && it.comment) it.comment.intent = f.intent;
    if (by === 'human') this.fromHuman(it, rev);
    it.rev = rev;
    this.save();
    return line(this, it);
  }

  // Human feedback goes to the agent as soon as it is saved (no draft/send step).
  lastHuman = 0;
  private fromHuman(it: Item, rev: number) { it.sent = rev; it.delivered = false; this.lastHuman = Date.now(); }

  // Moves a comment's pin (and region); the comment is re-delivered with the new crop.
  repin(ref: string, point: [number, number], region?: [number, number, number, number], crop?: string): string {
    const it = this.find(ref);
    if (!it.comment) throw new Error(`${it.key} is not a comment`);
    const rev = this.bump();
    it.comment.point = point;
    if (region) it.comment.region = region; else delete it.comment.region;
    if (crop) it.comment.crop = path.basename(crop);
    for (const a of this.board.items) if (a.kind === 'arrow' && a.from === it.id && a.to === it.comment.target) { a.toPoint = point; a.rev = rev; }
    it.rev = rev;
    if (it.createdBy === 'human') this.fromHuman(it, rev);
    delete it.comment.el;
    this.save();
    this.pinElement(it);
    return `${it.key} pin @${point.map(v => v.toFixed(2))}`;
  }

  // The human has looked at these agent items.
  seen(ids: string[]): string {
    const its = this.board.items.filter(i => ids.includes(i.id) && !i.seenByHuman);
    if (!its.length) return 'seen 0';
    const rev = this.bump();
    for (const i of its) { i.seenByHuman = true; i.rev = rev; }
    this.save();
    return `seen ${its.length}`;
  }

  setState(ref: string, state: Item['state']): string {
    const it = this.find(ref);
    it.state = state; it.rev = this.bump();
    const card = it.key.endsWith('-note') ? undefined : this.board.items.find(i => i.key === `${it.key}-note`);
    const withCard = !!card && card.state !== state;
    if (withCard) { card!.state = state; card!.rev = it.rev; }
    // Arrows follow their ends: archived with either end, restored when both ends are back.
    for (const a of this.board.items) {
      if (a.kind !== 'arrow' || (a.from !== it.id && a.to !== it.id) || a.state === state) continue;
      const other = this.board.items.find(o => o.id === (a.from === it.id ? a.to : a.from));
      if (state === 'archived' || other?.state === 'active') { a.state = state; a.rev = it.rev; }
    }
    this.save();
    return `${it.key} ${state}${withCard ? ' (with its note)' : ''}`;
  }

  arrow(fromRef: string, toRef: string, by: By, toPoint?: [number, number], label?: string, key?: string): string {
    const from = this.find(fromRef), to = this.find(toRef);
    // The agent's arrow between the same two items again: update it (point, label) instead of adding a second.
    const same = by === 'agent' && !key ? this.board.items.find(i => i.kind === 'arrow' && i.state === 'active' && i.createdBy === 'agent' && i.from === from.id && i.to === to.id) : undefined;
    if (same) {
      if (toPoint) same.toPoint = toPoint;
      if (label !== undefined) { if (label) same.label = label; else delete same.label; }
      same.rev = this.bump(); this.save();
      return `${same.key} ${from.key} -> ${to.key} updated${same.toPoint ? ` @${same.toPoint.map(v => v.toFixed(2))}` : ''}${same.label ? ` "${same.label}"` : ''}`;
    }
    const rev = this.bump(), n = this.nid();
    const a: Item = { id: `i${n}`, key: key ?? `a-${n}`, kind: 'arrow', x: 0, y: 0, w: 0, h: 0, z: n, state: 'active', versions: [{ v: 1, at: now() }],
      createdBy: by, round: this.board.round, createdAt: now(), rev, seenByHuman: by === 'human', from: from.id, to: to.id };
    if (toPoint) a.toPoint = toPoint;
    if (label) a.label = label;
    if (by === 'human') this.fromHuman(a, rev);
    this.board.items.push(a);
    this.save();
    return `${a.key} ${from.key} -> ${to.key}${toPoint ? ` @${toPoint.map(v => v.toFixed(2))}` : ''}`;
  }

  comment(c: { target: string; text: string; intent?: Intent; point?: [number, number]; region?: [number, number, number, number]; crop?: string; by: By; at?: [number, number] }): string {
    const t = this.find(c.target);
    const rev = this.bump(), n = this.nid();
    const ver = t.versions[t.versions.length - 1].v;
    const w = 240, h = textHeight(c.text, w) + 24;
    const it: Item = { id: `i${n}`, key: `c-${n}`, kind: 'text', x: 0, y: 0, w, h, z: n, state: 'active',
      versions: [{ v: 1, at: now(), text: c.text }], createdBy: c.by, round: this.board.round, createdAt: now(), rev,
      seenByHuman: c.by === 'human', section: t.section,
      comment: { intent: c.intent ?? 'change', status: 'open', thread: [], target: t.id, targetVersion: ver } };
    if (c.point) it.comment!.point = c.point;
    if (c.region) it.comment!.region = c.region;
    if (c.crop) it.comment!.crop = path.basename(c.crop);
    if (c.by === 'human') this.fromHuman(it, rev);
    // Beside the target at the point's height; under the target when a neighbour is in the way.
    const right = { x: t.x + t.w + GAP, y: Math.round(t.y + (c.point ? c.point[1] * t.h : 0) - 20), w, h };
    const blocked = solid(this.board).some(o => !o.comment && o.id !== t.id &&
      o.x < right.x + w + GAP && right.x < o.x + o.w && o.y < right.y + h && right.y < o.y + o.h);
    this.board.items.push(it);
    place(this.board, it, { at: c.at ?? (blocked ? [t.x, t.y + t.h + GAP] : [right.x, right.y]), flow: 'down' });
    this.arrowNoSave(it, t, c.by, c.point);
    this.save();
    this.pinElement(it);
    return line(this, it);
  }

  // Designs: finds the element under a comment's pin (headless Chrome, ~1s, in the background) so the agent
  // reads "on .row:nth-child(3) .zone 96x52 bg #d63a53" instead of guessing from a crop.
  private async pinElement(c: Item) {
    const k = c.comment!, t = this.board.items.find(i => i.id === k.target);
    const v = t?.versions.find(x => x.v === k.targetVersion);
    if (!v?.html || !v.cw || !v.ph) return;
    const p = k.region ? [k.region[0] + k.region[2] / 2, k.region[1] + k.region[3] / 2] : k.point;
    if (!p) return;
    const w = v.cw, h = v.ph / 2, before = JSON.stringify([k.point, k.region]);
    try {
      const el = await probeDesign(path.join(this.p.assets, v.html), this.root, w, h, `elAt(d,${p[0] * w},${p[1] * h})`);
      if (typeof el !== 'string' || JSON.stringify([k.point, k.region]) !== before) return; // moved meanwhile
      k.el = el; c.rev = this.bump(); this.save();
    } catch { /* the crop still works */ }
  }
  private arrowNoSave(from: Item, to: Item, by: By, toPoint?: [number, number]) {
    const n = this.nid();
    const a: Item = { id: `i${n}`, key: `a-${from.key}`, kind: 'arrow', x: 0, y: 0, w: 0, h: 0, z: n, state: 'active', versions: [{ v: 1, at: now() }],
      createdBy: by, round: this.board.round, createdAt: now(), rev: this.board.revision, seenByHuman: by === 'human', from: from.id, to: to.id };
    if (toPoint) a.toPoint = toPoint;
    if (by === 'human') a.sent = a.rev;
    this.board.items.push(a);
  }

  reply(ref: string, text: string, by: By): string {
    const it = this.find(ref);
    if (it.mark) throw new Error(`${it.key} is a drawing: drawings take no replies. drawpad done ${it.key} when handled; to ask about it, add a text note and arrow it to the spot`);
    if (!it.comment) throw new Error(`${it.key} is not a comment`);
    const rev = this.bump();
    it.comment.thread.push({ by, text, at: now(), ...(by === 'human' ? { sent: rev } : {}) });
    it.rev = rev;
    if (by === 'agent') it.seenByHuman = false; else this.lastHuman = Date.now();
    this.save();
    return `${it.key} replied (${it.comment.thread.length})`;
  }

  // The human edits or deletes their own reply (i = index in the thread); insertReply is delete's undo.
  editReply(ref: string, i: number, text: string): string {
    const it = this.find(ref), r = it.comment?.thread[i];
    if (!r || r.by !== 'human') throw new Error(`${it.key} has no reply ${i} of yours`);
    const rev = this.bump();
    Object.assign(r, { text, sent: rev, delivered: false, edited: true }); it.rev = rev; this.lastHuman = Date.now();
    this.save();
    return `${it.key} reply ${i} edited`;
  }
  deleteReply(ref: string, i: number): string {
    const it = this.find(ref), r = it.comment?.thread[i];
    if (!r || r.by !== 'human') throw new Error(`${it.key} has no reply ${i} of yours`);
    it.comment!.thread.splice(i, 1); it.rev = this.bump(); this.save();
    return `${it.key} reply ${i} deleted`;
  }
  insertReply(ref: string, i: number, r: Reply): string {
    const it = this.find(ref);
    if (!it.comment) throw new Error(`${it.key} is not a comment`);
    it.comment.thread.splice(i, 0, r); it.rev = this.bump(); this.save();
    return `${it.key} reply restored`;
  }

  // Undo for the human's last reply.
  unreply(ref: string): string {
    const it = this.find(ref);
    const th = it.comment?.thread ?? [];
    const i = th.map(t => t.by).lastIndexOf('human');
    if (i < 0) throw new Error(`no human reply on ${it.key}`);
    th.splice(i, 1);
    it.rev = this.bump(); this.save();
    return `${it.key} reply removed`;
  }

  setStatus(ref: string, status: 'open' | 'addressed' | 'resolved', artifact?: string): string {
    const it = this.find(ref);
    if (it.mark) { // a drawing: handled or not (it stays on the board for the human)
      if (status === 'open') delete it.mark.done; else it.mark.done = true;
      it.rev = this.bump(); this.save();
      return `${it.key} ${status === 'open' ? 'open' : 'done'}`;
    }
    if (!it.comment) throw new Error(`${it.key} is not a comment or drawing`);
    it.comment.status = status;
    if (artifact) it.comment.artifact = this.find(artifact).key;
    it.rev = this.bump();
    if (status === 'addressed') it.seenByHuman = false;
    this.save();
    return `${it.key} ${status}${artifact ? ` in ${artifact}` : ''}`;
  }

  // kind undefined = withdraw (undo). Every pick is logged to decisions.md straight away.
  react(ref: string, kind?: 'approve' | 'reject', reason?: string): string {
    const it = this.find(ref);
    const rev = this.bump();
    const v = it.versions[it.versions.length - 1].v;
    const day = now().slice(0, 10);
    if (kind) {
      it.reaction = { kind, reason, version: v, sent: rev, delivered: false };
      fs.appendFileSync(this.p.decisions, `- ${day} ${kind} ${it.key} v${v}${reason ? `: ${reason}` : ''}\n`);
    } else if (it.reaction) {
      fs.appendFileSync(this.p.decisions, `- ${day} withdrew ${it.reaction.kind} ${it.key} v${it.reaction.version}\n`);
      delete it.reaction;
    }
    it.rev = rev;
    this.lastHuman = Date.now();
    this.save();
    return `${it.key} ${kind ?? 'unmarked'}`;
  }

  // The human's "delete for good": drops what was deleted (archived) with everything on it, the files only they used,
  // files nothing uses any more (older than a minute: a paste may be on its way), and the round snapshots (they hold copies).
  purge(): string {
    const b = this.board, gone = new Set(b.items.filter(i => i.state === 'archived').map(i => i.id));
    for (let more = true; more;) {
      more = false;
      for (const i of b.items) if (!gone.has(i.id) && [i.comment?.target, i.mark?.on, i.from, i.to].some(t => t && gone.has(t))) { gone.add(i.id); more = true; }
    }
    const files = (its: Item[]) => new Set(its.flatMap(i => [...i.versions.flatMap(v => [v.asset, v.thumb, v.html]), i.comment?.crop, i.mark?.crop]).filter(Boolean) as string[]);
    const theirs = files(b.items.filter(i => gone.has(i.id)));
    b.items = b.items.filter(i => !gone.has(i.id));
    const keep = files(b.items), stems = new Set([...keep].map(f => f.replace(/\.[^.]+$/, ''))), old = Date.now() - 60_000;
    let n = 0, bytes = 0;
    for (const f of fs.readdirSync(this.p.assets)) {
      if (keep.has(f) || stems.has(f.replace(/(-\d+)?\.look\.jpg$/, ''))) continue;
      const p = path.join(this.p.assets, f), st = fs.statSync(p);
      if (!st.isFile() || (!theirs.has(f) && st.mtimeMs > old)) continue;
      fs.rmSync(p, { force: true }); n++; bytes += st.size;
    }
    for (const f of fs.readdirSync(this.p.history)) fs.rmSync(path.join(this.p.history, f), { force: true });
    if (gone.size) { this.bump(); this.save(); }
    return `deleted ${gone.size} item${gone.size === 1 ? '' : 's'} and ${n} file${n === 1 ? '' : 's'} (${(bytes / 1048576).toFixed(1)} MB) for good`;
  }

  // Called when the agent takes a feedback batch: closes the round and snapshots the board.
  closeRound() {
    const b = this.board;
    b.rounds.push({ id: b.round, at: now(), label: `Round ${b.round}, ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` });
    b.round++;
    b.revision++;
    this.save();
    fs.writeFileSync(path.join(this.p.history, `rev-${b.revision}.json`), JSON.stringify(b));
  }

  // Counts of sent-but-undelivered feedback.
  // The human's Send button: everything saved so far goes to the agent now (wait returns straight away).
  release(): string {
    const n = this.pending(true).total;
    this.board.released = this.bump(); this.lastHuman = 0; this.save();
    return `sent ${n}`;
  }

  // Which section a piece of feedback is about: a comment's or drawing's target, else the item's own section.
  // Lets several agents share a board (feedback/wait --section S).
  inSection(it: Item, title?: string): boolean {
    if (!title) return true;
    const ref = it.comment?.target ?? it.mark?.on ?? it.from;
    const sec = (ref ? this.board.items.find(i => i.id === ref)?.section : undefined) ?? it.section;
    const s = this.board.sections.find(x => x.id === sec);
    return !!s && (s.title.toLowerCase() === title.toLowerCase() || s.id === title);
  }

  // held: count feedback saved but not sent yet instead.
  pending(held = false, section?: string) {
    const r = this.board.released ?? Infinity, ok = (s?: number) => s !== undefined && (held ? s > r : s <= r);
    let comments = 0, items = 0, marks = 0, reactions = 0, replies = 0;
    for (const it of this.board.items) {
      if (!this.inSection(it, section)) continue;
      if (it.createdBy === 'human' && ok(it.sent) && !it.delivered && it.state === 'active') {
        if (it.comment) comments++; else if (it.kind === 'mark') marks++; else if (it.kind !== 'arrow') items++;
      }
      if (ok(it.reaction?.sent) && !it.reaction!.delivered) reactions++;
      for (const t of it.comment?.thread ?? []) if (t.by === 'human' && ok(t.sent) && !t.delivered) replies++;
    }
    return { comments, items, marks, reactions, replies, total: comments + items + marks + reactions + replies };
  }

  decisions(last = 3): string[] {
    if (!fs.existsSync(this.p.decisions)) return [];
    return fs.readFileSync(this.p.decisions, 'utf8').trim().split('\n').filter(Boolean).slice(-last);
  }
}

export function line(s: Store, it: Item): string {
  const v = it.versions[it.versions.length - 1].v;
  const sec = s.board.sections.find(x => x.id === it.section);
  return `${it.key} v${v} ${kindOf(it)} @${it.x},${it.y} ${it.w}x${it.h}${sec ? ` [${sec.title}]` : ''}`;
}

function migrate(b: Board): Board {
  if (b.schemaVersion > SCHEMA) throw new Error(`board.json schema ${b.schemaVersion} is newer than this drawpad`);
  b.schemaVersion = SCHEMA;
  b.released ??= b.revision; // boards from before the Send button: everything so far was sent
  // Boards from before drafts were dropped: anything still a draft counts as sent.
  for (const it of b.items) {
    if (it.createdBy === 'human' && it.sent === undefined) { it.sent = b.revision; it.delivered = false; }
    if (it.reaction && it.reaction.sent === undefined) { it.reaction.sent = b.revision; it.reaction.delivered = false; }
    for (const t of it.comment?.thread ?? []) if (t.by === 'human' && t.sent === undefined) t.sent = b.revision;
  }
  return b;
}

// Byte-identical files (cheap size check first).
function sameFile(a: string, b: string): boolean {
  try { return fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; }
}
