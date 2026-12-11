// Runs inside headless Chrome, in the page that holds a design's iframe (see images.ts). Plain JS on purpose:
// it is inlined into that page as a <script>, never imported by Node.

const css = (d, el) => d.defaultView.getComputedStyle(el);

// Short, readable selector: #id, or up to 3 levels of tag.class:nth-child.
function sel(el) {
  const parts = [];
  for (let e = el; e && e.nodeType === 1 && e.tagName !== 'BODY' && parts.length < 3; e = e.parentElement) {
    if (e.id) { parts.unshift('#' + e.id); break; }
    let s = e.tagName.toLowerCase();
    const cls = [...e.classList].slice(0, 2);
    if (cls.length) s = '.' + cls.join('.');
    const sib = e.parentElement ? [...e.parentElement.children].filter(x => x.tagName === e.tagName) : [];
    if (sib.length > 1) s += `:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`;
    parts.unshift(s);
  }
  return parts.join(' ') || 'body';
}

// Any CSS colour (rgb(), color(srgb …) from color-mix(), oklch(), …) as [r, g, b, a] 0..255 / 0..1, via a canvas.
let cv;
const rgb = c => {
  if (!c || c === 'transparent') return [0, 0, 0, 0];
  const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(c);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  cv ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1);
  const [R, G, B, A] = cv.getImageData(0, 0, 1, 1).data;
  return [R, G, B, A / 255];
};
const hex = c => { const [r, g, b, a] = rgb(c); return a === 0 ? 'transparent' : '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); };
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
// First solid background behind el; null when an image or gradient is in the way (contrast unknown).
function bgOf(d, el) {
  for (let e = el; e; e = e.parentElement) {
    const s = css(d, e);
    if (s.backgroundImage !== 'none') return null;
    const c = rgb(s.backgroundColor);
    if (c[3] > 0.5) return c.slice(0, 3);
  }
  return [255, 255, 255];
}
const ownText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim();
const visible = (d, el) => { const s = css(d, el), r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && r.width > 0 && r.height > 0; };

function measure(d) {
  const b = d.body, c = css(d, b), r = d.createRange(); r.selectNodeContents(b);
  // A body with a min-height (a full phone screen) is at least that tall.
  const minH = parseFloat(c.minHeight) > 0 ? b.getBoundingClientRect().bottom + parseFloat(c.marginBottom) : 0;
  return { h: Math.ceil(Math.max(minH, r.getBoundingClientRect().bottom + parseFloat(c.paddingBottom) + parseFloat(c.marginBottom))),
    // Clipped on purpose (overflow hidden/clip on html or body): not "cut".
    sw: [d.documentElement, b].some(e => /hidden|clip/.test(css(d, e).overflowX)) ? d.documentElement.clientWidth : Math.max(d.documentElement.scrollWidth, b.scrollWidth),
    fails: [...new Set([...d.fonts].filter(x => x.status === 'error').map(x => x.family.replace(/["']/g, '')))] };
}

// Legibility checks; each returns at most a few examples so the agent's report stays short.
// Tight box of an element's own text (glyphs, not the element's full width).
function textBox(d, el) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of el.childNodes) {
    if (n.nodeType !== 3 || !n.textContent.trim()) continue;
    const r = d.createRange(); r.selectNodeContents(n);
    for (const q of r.getClientRects()) if (q.width && q.height) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); }
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : null;
}
// Text running into other text or into a control (button, link, field). Ignores nesting and the small
// overlap of tight line spacing.
function overlaps(d, texts, controls) {
  const out = [], hitBox = (a, b) => {
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    // 40%: fonts with tall ascent/descent (Segoe UI) overlap ~25-30% at line-height 1, which isn't a problem.
    return w >= 4 && h > 0.4 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
  };
  const nested = (a, b) => a.contains(b) || b.contains(a);
  const name = x => `${sel(x.el)}${x.t ? ` "${x.t.slice(0, 20)}"` : ''}`;
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) if (!nested(texts[i].el, texts[j].el) && hitBox(texts[i].r, texts[j].r)) out.push(`${name(texts[i])} × ${name(texts[j])}`);
    for (const c of controls) if (!nested(texts[i].el, c.el) && hitBox(texts[i].r, c.r)) out.push(`${name(texts[i])} × ${name(c)}`);
  }
  return [...new Set(out)]; // a control with its own text is met both as text and as a control
}

function checks(d) {
  const cut = [], tiny = [], low = [], tap = [], texts = [], controls = [];
  for (const el of d.body.querySelectorAll('*')) {
    if (!visible(d, el) || el.closest('[data-drawpad-ignore]')) continue; // deliberate: the agent opted out
    const s = css(d, el), t = ownText(el);
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || (el.tagName === 'A' && el.hasAttribute('href')) || el.getAttribute('role') === 'button' || el.hasAttribute('data-tap')) {
      const r = el.getBoundingClientRect(); controls.push({ el, t: (el.innerText || '').trim(), r: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } });
    }
    if (t) {
      const r = textBox(d, el); if (r) texts.push({ el, t, r });
      if ((el.scrollWidth > el.clientWidth + 1 && s.overflowX !== 'visible' && s.textOverflow !== 'ellipsis') || (el.scrollHeight > el.clientHeight + 1 && s.overflowY !== 'visible' && s.overflowY !== 'auto' && s.overflowY !== 'scroll'))
        cut.push(`${sel(el)} "${t.slice(0, 30)}"`);
      const fs = parseFloat(s.fontSize);
      if (fs < 11) tiny.push(`${sel(el)} ${fs}px`);
      const bg = bgOf(d, el), fg = rgb(s.color);
      if (bg && fg.length) {
        const a = (fg[3] ?? 1) * +s.opacity, mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
        const L1 = lum(mix), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        const big = fs >= 24 || (fs >= 18.5 && +s.fontWeight >= 700);
        if (ratio < (big ? 3 : 4.5)) low.push(`${sel(el)} "${t.slice(0, 20)}" ${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`);
      }
    }
    if (el.hasAttribute('data-tap')) { const r = el.getBoundingClientRect(); if (r.width < 44 || r.height < 44) tap.push(`${sel(el)} ${Math.round(r.width)}x${Math.round(r.height)}`); }
  }
  const few = (a, label) => a.length ? [`${label} (${a.length}): ${a.slice(0, 3).join('; ')}${a.length > 3 ? `; +${a.length - 3} more` : ''}`] : [];
  const broken = [...d.images].filter(i => i.complete && !i.naturalWidth).map(i => (i.getAttribute('src') || '').slice(0, 60));
  return [...few(broken, 'images failed to load'), ...few(overlaps(d, texts, controls), 'overlapping'), ...few(cut, 'text cut off'), ...few(tiny, 'text under 11px'), ...few(low, 'low contrast'), ...few(tap, 'tap target under 44'), ];
}

// What a pin at (x, y) CSS px points at.
// A pin in a gap of a container (a grid, a card list) names the nearest text or control within 40px instead.
function elAt(d, x, y) {
  let el = d.elementFromPoint(x, y), near = '';
  if (!el) return null;
  const control = e => /^(BUTTON|INPUT|SELECT|TEXTAREA|IMG|A)$/.test(e.tagName);
  const leaf = e => ownText(e) || control(e);
  // A text element's box can be much wider than its text (a heading across the row): use where the text is.
  const box = e => { if (control(e)) return e.getBoundingClientRect(); const r = d.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const dist = q => Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom));
  const plain = e => hex(css(d, e).backgroundColor) === 'transparent';
  const gap = !leaf(el) || (!control(el) && plain(el) && dist(box(el)) > 4);
  if (gap) {
    let best, bd = 60;
    for (const c of (leaf(el) ? d.body : el).querySelectorAll('*')) {
      if (!leaf(c) || !visible(d, c)) continue;
      const q = dist(box(c));
      if (q < bd) { bd = q; best = c; }
    }
    if (best) { el = best; near = 'near '; }
  }
  const r = el.getBoundingClientRect(), s = css(d, el), t = (el.innerText || '').replace(/\s+/g, ' ').trim();
  let bg = s.backgroundColor;
  for (let e = el; e && hex(bg) === 'transparent'; e = e.parentElement) bg = css(d, e).backgroundColor;
  return `${near}${sel(el)} ${Math.round(r.width)}x${Math.round(r.height)} bg ${hex(bg)}${t ? ` color ${hex(s.color)} ${parseFloat(s.fontSize)}px ${s.fontFamily.split(',')[0].replace(/["']/g, '')} "${t.slice(0, 40)}"` : ''}`; // type only says something when there's text
}

// Visible text with positions, top to bottom: lets the agent check content without reading an image.
// boxes: also images and boxes that show something (background, border, shadow), for alignment questions.
function outline(d, boxes) {
  const out = [], pos = r => `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  for (const el of d.body.querySelectorAll('*')) {
    if (!visible(d, el)) continue;
    const t = ownText(el), r = el.getBoundingClientRect(), s = css(d, el);
    if (t) { out.push([r.y, `${pos(r)} ${parseFloat(s.fontSize)}px${+s.fontWeight >= 600 ? ' b' : ''} ${t.slice(0, 80)}`]); continue; }
    if (!boxes || r.width < 8 || r.height < 8) continue;
    const media = /^(IMG|SVG|VIDEO|CANVAS|PICTURE)$/i.test(el.tagName);
    const bg = hex(s.backgroundColor), deco = bg !== 'transparent' || s.backgroundImage !== 'none' || parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none';
    if (media || deco) out.push([r.y, `${pos(r)} [${sel(el)}${media ? '' : bg !== 'transparent' ? ' ' + bg : ''}]`]);
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, 200).map(x => x[1]);
}
