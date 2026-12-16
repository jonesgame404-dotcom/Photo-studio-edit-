/* ============================================================
   PHOTO ART STUDIO — studio-type.js
   Typography studio (Character · Paragraph · Glyphs · Font browser ·
   threading · columns) · Colour studio (Swatches · global colours ·
   colour groups · Colour Guide harmonies · Recolor Artwork · CMYK/HSL inputs)
   · Dimension tools · Actions & batch automation
   ============================================================ */
const StudioType = (() => {
  'use strict';
  const P = window.PAS, Bus = P.Bus, History = P.History, Settings = P.Settings;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio, T = () => window.Tools;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = () => S().F;
  const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ============================================================
     FONTS
     ============================================================ */
  const BASE_FONTS = ['Arial', 'Arial Black', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Roboto', 'Noto Sans', 'Open Sans', 'Inter', 'Georgia', 'Times New Roman', 'Palatino', 'Garamond', 'Book Antiqua', 'Cambria', 'Courier New', 'Consolas', 'Lucida Console', 'Impact', 'Comic Sans MS', 'Brush Script MT', 'Papyrus', 'Copperplate', 'Monaco', 'Futura', 'Gill Sans', 'Optima', 'Didot', 'Baskerville', 'Rockwell', 'Franklin Gothic Medium', 'Century Gothic', 'Candara', 'Calibri', 'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'];
  const Fonts = {
    custom: store('pas.fonts', []),       /* [{family, dataUrl}] loaded via FontFace */
    local: [],
    list() { return [...new Set([...this.custom.map(f => f.family), ...this.local, ...BASE_FONTS, ...recentFonts()])]; },
    available(f) { try { return document.fonts.check(`16px "${f}"`); } catch (e) { return true; } },
    async queryLocal() {
      if (!('queryLocalFonts' in window)) { toast('Local font access is not available in this browser — you can still load font files', 'err'); return []; }
      try { const fs = await window.queryLocalFonts(); this.local = [...new Set(fs.map(f => f.family))].sort(); toast(`${this.local.length} system fonts found`, 'ok'); return this.local; } catch (e) { toast('Font access denied', 'err'); return []; }
    },
    async loadFile(file) {
      const buf = await file.arrayBuffer(); const family = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
      const ff = new FontFace(family, buf); await ff.load(); document.fonts.add(ff);
      const dataUrl = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
      this.custom = this.custom.filter(f => f.family !== family); this.custom.push({ family, dataUrl }); if (JSON.stringify(this.custom).length < 4e6) save('pas.fonts', this.custom); else toast('Font loaded for this session (too large to persist)', 'ok');
      P.markDirty(); return family;
    },
    async restore() { for (const f of this.custom) { try { const ff = new FontFace(f.family, `url(${f.dataUrl})`); await ff.load(); document.fonts.add(ff); } catch (e) { } } if (this.custom.length) P.markDirty(); }
  };
  const recentFonts = () => store('pas.recentFonts', []);
  const pushRecentFont = f => { const r = recentFonts().filter(x => x !== f); r.unshift(f); save('pas.recentFonts', r.slice(0, 8)); };
  const PAIRS = [['Playfair Display', 'Inter'], ['Georgia', 'Verdana'], ['Impact', 'Arial'], ['Palatino', 'Helvetica'], ['Rockwell', 'Open Sans'], ['Courier New', 'Arial']];

  /* ---- helpers for text layers ---- */
  const textLayers = () => S().selLayers().filter(l => l.type === 'text');
  function setText(fn, label, done = true) {
    const ls = textLayers(); if (!ls.length) { toast('Select a text object', 'err'); return false; }
    ls.forEach(l => { fn(l.text, l); P.invalidateLayer(l); });
    P.markDirty(); if (done) { History.pushFull(label); S().refresh(); }
    return true;
  }
  function fontBrowser(onPick) {
    const f = F(); let q = '', sample = 'The quick brown fox 0123';
    U().openDialog({
      title: 'Font Browser', cls: 'wide',
      body(b) {
        b.innerHTML = `<div class="row" style="margin-bottom:6px"><input id="fb-q" type="search" placeholder="Search fonts…" style="flex:1"><input id="fb-sample" value="${esc(sample)}" style="flex:1"><button class="btn" id="fb-local">System fonts</button><button class="btn" id="fb-load">Load font file…</button></div><p class="hint">Fonts marked ✓ are available on this device. Load TTF / OTF / WOFF files to add your own (they are embedded in exports as outlines).</p><div id="fb-list" class="fb-list"></div>`;
        const list = b.querySelector('#fb-list');
        const render = () => {
          const items = Fonts.list().filter(x => x.toLowerCase().includes(q));
          list.innerHTML = items.slice(0, 200).map(fm => `<button class="fb-it" data-f="${esc(fm)}"><span class="fb-name">${Fonts.available(fm) ? '✓ ' : ''}${esc(fm)}</span><span class="fb-sample" style="font-family:'${esc(fm)}'">${esc(sample)}</span></button>`).join('') || '<p class="hint">No matches</p>';
          list.querySelectorAll('.fb-it').forEach(bt => bt.onclick = () => { pushRecentFont(bt.dataset.f); onPick(bt.dataset.f); b.closest('.overlay').remove(); });
        };
        b.querySelector('#fb-q').oninput = e => { q = e.target.value.toLowerCase(); render(); };
        b.querySelector('#fb-sample').oninput = e => { sample = e.target.value; render(); };
        b.querySelector('#fb-local').onclick = async () => { await Fonts.queryLocal(); render(); };
        b.querySelector('#fb-load').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.ttf,.otf,.woff,.woff2'; i.multiple = true; i.onchange = async () => { for (const fl of i.files) { try { await Fonts.loadFile(fl); } catch (e) { toast('Could not load ' + fl.name, 'err'); } } render(); }; i.click(); };
        [...b.querySelectorAll('input')].forEach(i => i.onkeydown = e => e.stopPropagation());
        render();
      },
      buttons: [{ label: 'Close', onClick: c => c() }]
    });
  }
  /* ============================================================
     CHARACTER PANEL
     ============================================================ */
  function renderCharacter(body) {
    const f = F(); const ls = textLayers(); const t = ls.length ? ls[ls.length - 1].text : null;
    if (!t) { body.appendChild(f.hint('Select a text object (or create one with the Type tool).')); body.appendChild(f.row(f.btn('Font Browser…', () => fontBrowser(fm => { const s = T().ts('text'); s.font = fm; T().saveTS(); Bus.emit('props'); toast('Default font: ' + fm); }), 'mini'))); return; }
    body.appendChild(f.h(`Character${ls.length > 1 ? ` · ${ls.length} objects` : ''}`));
    const fontRow = document.createElement('div'); fontRow.className = 'row';
    const fsel = document.createElement('select'); fsel.style.flex = '1';
    Fonts.list().forEach(fm => { const o = document.createElement('option'); o.value = fm; o.textContent = fm; o.style.fontFamily = fm; fsel.appendChild(o); }); fsel.value = t.font; if (fsel.value !== t.font) { const o = document.createElement('option'); o.value = t.font; o.textContent = t.font; fsel.prepend(o); fsel.value = t.font; }
    fsel.onchange = () => { pushRecentFont(fsel.value); setText(x => x.font = fsel.value, 'Font'); };
    fontRow.appendChild(fsel); fontRow.appendChild(f.btn('…', () => fontBrowser(fm => setText(x => x.font = fm, 'Font')), 'mini')); body.appendChild(fontRow);
    body.appendChild(f.row(f.num('Size', t.size, v => setText(x => x.size = Math.max(2, v), 'Font Size'), { min: 2 }), f.select('Weight', String(t.weight || (t.bold ? 700 : 400)), ['100', '200', '300', '400', '500', '600', '700', '800', '900'], v => setText(x => { x.weight = +v; x.bold = +v >= 600; }, 'Weight'))));
    body.appendChild(f.row(f.btn('<i>I</i>', () => setText(x => x.italic = !x.italic, 'Italic'), 'mini' + (t.italic ? ' on' : '')), f.btn('<u>U</u>', () => setText(x => x.underline = !x.underline, 'Underline'), 'mini' + (t.underline ? ' on' : '')), f.btn('<s>S</s>', () => setText(x => x.strike = !x.strike, 'Strikethrough'), 'mini' + (t.strike ? ' on' : '')), f.select('Caps', t.caps || 'none', [['none', 'Normal'], ['all', 'ALL CAPS'], ['small', 'Small Caps'], ['lower', 'lowercase']], v => setText(x => x.caps = v === 'none' ? undefined : v, 'Caps'))));
    body.appendChild(f.range('Tracking', t.charSpacing || 0, -20, 80, (v, d) => setText(x => x.charSpacing = v, 'Tracking', d), { unit: ' px' }));
    body.appendChild(f.range('Word spacing', t.wordSpacing || 0, -10, 80, (v, d) => setText(x => x.wordSpacing = v, 'Word Spacing', d), { unit: ' px' }));
    body.appendChild(f.range('Leading', Math.round((t.lh ?? 1) * 100), 50, 300, (v, d) => setText(x => x.lh = v / 100, 'Leading', d), { unit: '%' }));
    body.appendChild(f.range('Baseline shift', t.baseline || 0, -100, 100, (v, d) => setText(x => x.baseline = v, 'Baseline', d), { unit: ' px' }));
    body.appendChild(f.row(f.select('Stretch', t.stretch || 'normal', [['ultra-condensed', 'Ultra condensed'], ['condensed', 'Condensed'], ['semi-condensed', 'Semi condensed'], ['normal', 'Normal'], ['semi-expanded', 'Semi expanded'], ['expanded', 'Expanded'], ['ultra-expanded', 'Ultra expanded']], v => setText(x => x.stretch = v, 'Stretch')), f.check('Kerning', t.kerning !== false, v => setText(x => x.kerning = v, 'Kerning'))));
    body.appendChild(f.row(f.color('Colour', t.color, (v, d) => setText(x => { x.color = v; delete x.colorSwatch; }, 'Text Colour', d)), f.num('Rotate °', Math.round((t.rot || 0) * 180 / Math.PI), v => setText(x => x.rot = v * Math.PI / 180, 'Rotate Text'))));
    body.appendChild(f.hint('OpenType: kerning, small caps and width axes are applied through the browser text engine; variable fonts respond to the weight menu (100–900) when the font supports it.'));
    body.appendChild(f.row(f.btn('Glyphs…', () => S().showPanel('glyphs'), 'mini'), f.btn('Create Outlines', () => { ls.forEach(l => U().convertToOutlines && U().convertToOutlines(l)); S().refresh(); }, 'mini'), f.btn('Font pairing', () => { const r = PAIRS[Math.floor(Math.random() * PAIRS.length)]; toast(`Try ${r[0]} for headings with ${r[1]} for body text`); }, 'mini')));
  }
  /* ============================================================
     PARAGRAPH PANEL
     ============================================================ */
  function renderParagraph(body) {
    const f = F(); const ls = textLayers(); const t = ls.length ? ls[ls.length - 1].text : null;
    if (!t) { body.appendChild(f.hint('Select a text object.')); return; }
    body.appendChild(f.h('Paragraph'));
    body.appendChild(f.row(...[['left', '⯇'], ['center', '☰'], ['right', '⯈'], ['justify', '≡']].map(([a, ic]) => f.btn(ic, () => setText(x => x.align = a, 'Align'), 'mini' + (t.align === a ? ' on' : '')))));
    body.appendChild(f.row(f.num('Area width', Math.round(t.width || 0), v => setText(x => x.width = v > 4 ? v : 0, 'Area Width'), { min: 0 }), f.num('Columns', t.columns || 1, v => setText(x => x.columns = clamp(Math.round(v), 1, 12), 'Columns'), { min: 1, max: 12 })));
    body.appendChild(f.row(f.num('Gutter', t.gutter ?? Math.round(t.size * .8), v => setText(x => x.gutter = v, 'Gutter')), f.num('First-line indent', t.indent || 0, v => setText(x => x.indent = v, 'Indent'))));
    body.appendChild(f.range('Space between paragraphs', t.paraSpace || 0, 0, 120, (v, d) => setText(x => x.paraSpace = v, 'Paragraph Spacing', d), { unit: ' px' }));
    body.appendChild(f.row(f.check('Vertical', !!t.vertical, v => setText(x => x.vertical = v, 'Vertical Text')), f.btn('Thread overflow →', () => threadOverflow(ls[ls.length - 1]), 'mini')));
    body.appendChild(f.hint('Justify works with area text (set an Area width). Thread overflow moves the lines that don\'t fit the frame height into a new linked frame to the right.'));
    const tb = document.createElement('div'); tb.className = 'row wrap';
    tb.appendChild(f.btn('Wrap around object', () => wrapAround(ls[ls.length - 1]), 'mini'));
    body.appendChild(tb);
  }
  function threadOverflow(l) {
    const t = l.text; if (!(t.width > 4)) { toast('Set an Area width first', 'err'); return; }
    const c = P.makeCanvas(4, 4), g = P.ctx2d(c); g.font = P.textFontStr(t);
    const h = t.height || Math.round(t.size * 1.22 * (t.lh ?? 1) * 6);
    const lh = t.size * 1.22 * (t.lh ?? 1); const maxLines = Math.max(1, Math.floor(h / lh));
    const words = String(t.content).split(/\s+/); let keep = [], cur = '', lines = 0, i = 0;
    for (; i < words.length; i++) { const trial = cur ? cur + ' ' + words[i] : words[i]; if (g.measureText(trial).width > t.width && cur) { lines++; if (lines >= maxLines) break; cur = words[i]; } else cur = trial; }
    if (i >= words.length) { toast('All text fits — nothing to thread', 'ok'); return; }
    const rest = words.slice(i).join(' '); const head = words.slice(0, i).join(' ');
    t.content = head; t.height = h; t.threadTo = true;
    const nl = P.createLayer({ type: 'text', name: l.name + ' (thread)', text: Object.assign({}, t, { content: rest, x: t.x + t.width + Math.round(t.size), threadFrom: l.id, threadTo: false }) });
    doc().layers.splice(P.layerIndex(l.id) + 1, 0, nl); doc().active = P.layerIndex(nl.id); S().setSel([nl.id], nl.id);
    P.invalidateLayer(l); P.invalidateLayer(nl); History.pushFull('Thread Text'); P.markDirty(); S().refresh(); toast('Overflow threaded into a new frame', 'ok');
  }
  function wrapAround(l) {
    /* text wrap: the text frame is split into lines that avoid the bounds of other selected objects */
    const others = S().selLayers().filter(x => x !== l && x.type !== 'text'); if (!others.length) { toast('Select the text and the object to wrap around', 'err'); return; }
    const t = l.text; if (!(t.width > 4)) { toast('Set an Area width first', 'err'); return; }
    const ob = S().unionBounds(others); const tb = P.textBounds(t); const lh = t.size * 1.22 * (t.lh ?? 1); const pad = Math.round(t.size * .4);
    const c = P.makeCanvas(4, 4), g = P.ctx2d(c); g.font = P.textFontStr(t);
    const words = String(t.content).split(/\s+/); const out = []; let y = tb.y + t.size * .8, cur = '';
    const widthAt = yy => { if (yy + lh < ob.y - pad || yy > ob.y + ob.h + pad) return t.width; const left = ob.x - pad - tb.x, right = tb.x + t.width - (ob.x + ob.w + pad); return Math.max(left, right, t.size * 2); };
    for (const w of words) { const trial = cur ? cur + ' ' + w : w; if (g.measureText(trial).width > widthAt(y) && cur) { out.push(cur); y += lh; cur = w; } else cur = trial; }
    if (cur) out.push(cur);
    t.content = out.join('\n'); t.width = 0; t.wrapped = true;
    const left = ob.x - pad - tb.x, right = tb.x + tb.w - (ob.x + ob.w + pad);
    if (right > left) { t.align = 'right'; t.x = tb.x + tb.w; }
    P.invalidateLayer(l); History.pushFull('Text Wrap'); P.markDirty(); S().refresh(); toast('Text wrapped around the object (lines baked — edit text in Properties)', 'ok');
  }
  /* ============================================================
     GLYPHS PANEL
     ============================================================ */
  const BLOCKS = { 'Basic Latin': [0x21, 0x7e], 'Latin-1': [0xa1, 0xff], 'Latin Extended': [0x100, 0x17f], 'Greek': [0x391, 0x3c9], 'Cyrillic': [0x410, 0x44f], 'Punctuation': [0x2010, 0x205e], 'Currency': [0x20a0, 0x20bf], 'Arrows': [0x2190, 0x21ff], 'Math': [0x2200, 0x22ff], 'Box & blocks': [0x2500, 0x259f], 'Shapes': [0x25a0, 0x25ff], 'Symbols': [0x2600, 0x26ff], 'Dingbats': [0x2700, 0x27bf], 'Devanagari': [0x905, 0x939], 'Kannada': [0xc85, 0xcb9], 'Emoji': [0x1f600, 0x1f64f] };
  function renderGlyphs(body) {
    const f = F(); const ls = textLayers(); const t = ls.length ? ls[ls.length - 1].text : null; let block = 'Basic Latin';
    const grid = document.createElement('div'); grid.className = 'glyph-grid';
    const render = () => { const [a, b2] = BLOCKS[block]; grid.innerHTML = ''; for (let c = a; c <= b2; c++) { const ch = String.fromCodePoint(c); const bt = document.createElement('button'); bt.className = 'glyph'; bt.textContent = ch; bt.title = 'U+' + c.toString(16).toUpperCase().padStart(4, '0'); if (t) bt.style.fontFamily = `'${t.font}'`; bt.onclick = () => { if (t) setText(x => x.content = String(x.content ?? '') + ch, 'Insert Glyph'); else { navigator.clipboard && navigator.clipboard.writeText(ch); toast('Copied ' + ch); } }; grid.appendChild(bt); } };
    body.appendChild(f.select('Block', block, Object.keys(BLOCKS), v => { block = v; render(); }));
    body.appendChild(grid); render();
    body.appendChild(f.hint(t ? 'Click a glyph to append it to the selected text.' : 'Select a text object to insert glyphs; otherwise glyphs are copied to the clipboard.'));
  }

  /* ============================================================
     SWATCHES · GLOBAL COLOURS · COLOUR GROUPS · COLOUR GUIDE
     ============================================================ */
  const Swatches = {
    list: store('pas.swatches', null) || [{ id: 'w', name: 'White', color: '#ffffff' }, { id: 'k', name: 'Black', color: '#000000' }, { id: 'b', name: 'Brand Blue', color: '#1473e6', global: true }, { id: 'y', name: 'Accent', color: '#ffd666', global: true }, { id: 'r', name: 'Red', color: '#e5484d' }, { id: 'g', name: 'Green', color: '#30a46c' }],
    groups: store('pas.colorGroups', []),
    save() { save('pas.swatches', this.list); save('pas.colorGroups', this.groups); },
    add(color, name, global = false) { const s = { id: 's' + Math.random().toString(36).slice(2, 8), name: name || color.toUpperCase(), color: P.normalizeHex(color), global }; this.list.push(s); this.save(); return s; },
    update(id, color) {
      const s = this.list.find(x => x.id === id); if (!s) return; s.color = P.normalizeHex(color); this.save();
      if (s.global && doc()) { let n = 0; doc().layers.forEach(l => { if (l.type === 'vector') { if (l.shape.fillSwatch === id) { l.shape.fill = s.color; n++; } if (l.shape.strokeSwatch === id) { l.shape.stroke = s.color; n++; } } if (l.type === 'text' && l.text.colorSwatch === id) { l.text.color = s.color; n++; } if (n) P.invalidateLayer(l); }); if (n) { History.pushFull('Global colour'); P.markDirty(); } }
    },
    applyTo(s, target = 'fill') {
      const ls = S().selLayers(); if (!ls.length) { P.Colors.fg = s.color; Bus.emit('colors'); toast('Foreground colour set'); return; }
      ls.forEach(l => { if (l.type === 'vector') { if (target === 'fill') { l.shape.fill = s.color; l.shape.fillSwatch = s.global ? s.id : undefined; } else { l.shape.stroke = s.color; if (!l.shape.strokeWidth) l.shape.strokeWidth = 2; l.shape.strokeSwatch = s.global ? s.id : undefined; } } else if (l.type === 'text') { l.text.color = s.color; l.text.colorSwatch = s.global ? s.id : undefined; } P.invalidateLayer(l); });
      History.pushFull('Apply Swatch'); P.markDirty(); S().refresh();
    }
  };
  const hexToHsl = h => { const { r, g, b } = P.hexToRgb(P.normalizeHex(h)); const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B); let hh = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === R ? (G - B) / d + (G < B ? 6 : 0) : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; hh *= 60; } return { h: hh, s: s * 100, l: l * 100 }; };
  const hslToHex = (h, s, l) => { h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; let r = 0, g = 0, b = 0; if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x]; return P.rgbToHex(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)); };
  const hexToCmyk = h => { const { r, g, b } = P.hexToRgb(P.normalizeHex(h)); const R = r / 255, G = g / 255, B = b / 255, k = 1 - Math.max(R, G, B); if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 }; return { c: Math.round((1 - R - k) / (1 - k) * 100), m: Math.round((1 - G - k) / (1 - k) * 100), y: Math.round((1 - B - k) / (1 - k) * 100), k: Math.round(k * 100) }; };
  const cmykToHex = (c, m, y, k) => P.rgbToHex(Math.round(255 * (1 - c / 100) * (1 - k / 100)), Math.round(255 * (1 - m / 100) * (1 - k / 100)), Math.round(255 * (1 - y / 100) * (1 - k / 100)));
  const HARMONIES = { Complementary: [0, 180], Analogous: [-30, 0, 30], Triadic: [0, 120, 240], 'Split complementary': [0, 150, 210], Tetradic: [0, 90, 180, 270], Monochromatic: 'mono', Shades: 'shades', Tints: 'tints' };
  function harmony(base, name) { const { h, s, l } = hexToHsl(base); const spec = HARMONIES[name]; if (spec === 'mono') return [20, 35, 50, 65, 80].map(L => hslToHex(h, s, L)); if (spec === 'shades') return [0, 1, 2, 3, 4].map(i => hslToHex(h, s, l * (1 - i * .18))); if (spec === 'tints') return [0, 1, 2, 3, 4].map(i => hslToHex(h, s, l + (100 - l) * i * .2)); return spec.map(d => hslToHex(h + d, s, l)); }
  function renderSwatches(body) {
    const f = F();
    const sw = document.createElement('div'); sw.className = 'sw-grid';
    const draw = () => {
      sw.innerHTML = '';
      Swatches.list.forEach(s => { const d = document.createElement('button'); d.className = 'sw' + (s.global ? ' global' : ''); d.style.background = s.color; d.title = `${s.name} ${s.color}${s.global ? ' (global)' : ''}`; d.onclick = e => Swatches.applyTo(s, e.shiftKey ? 'stroke' : 'fill'); d.oncontextmenu = e => { e.preventDefault(); U().popupMenu(e.clientX, e.clientY, [['Apply to fill', () => Swatches.applyTo(s, 'fill')], ['Apply to stroke', () => Swatches.applyTo(s, 'stroke')], ['Set as foreground', () => { P.Colors.fg = s.color; Bus.emit('colors'); }], [s.global ? 'Make local' : 'Make global', () => { s.global = !s.global; Swatches.save(); draw(); }], ['Edit colour…', () => { const i = document.createElement('input'); i.type = 'color'; i.value = s.color; i.oninput = () => { Swatches.update(s.id, i.value); draw(); }; i.click(); }], ['Rename…', () => U().promptDialog('Rename swatch', 'Name', s.name, v => { s.name = v; Swatches.save(); draw(); })], ['Delete', () => { Swatches.list = Swatches.list.filter(x => x !== s); Swatches.save(); draw(); }]]); }; sw.appendChild(d); });
    };
    body.appendChild(f.h('Swatches')); body.appendChild(sw); draw();
    body.appendChild(f.row(f.btn('+ Foreground', () => { Swatches.add(P.Colors.fg); draw(); }, 'mini'), f.btn('+ Global', () => { Swatches.add(P.Colors.fg, null, true); draw(); }, 'mini'), f.btn('+ From artwork', () => { const seen = new Set(); (doc() ? doc().layers : []).forEach(l => { const c = l.type === 'vector' && typeof l.shape.fill === 'string' ? l.shape.fill : l.type === 'text' ? l.text.color : null; if (c && c !== 'none' && !seen.has(c)) { seen.add(c); if (!Swatches.list.some(s => s.color === c)) Swatches.add(c); } }); draw(); }, 'mini')));
    body.appendChild(f.hint('Click = fill · Shift-click = stroke · right-click for options. <b>Global</b> swatches (corner mark) update every object that uses them when edited.'));
    /* colour inputs */
    body.appendChild(f.h('Colour'));
    const cur = P.Colors.fg; const hsl = hexToHsl(cur), cmyk = hexToCmyk(cur), rgb = P.hexToRgb(cur);
    const setFg = c => { P.Colors.fg = P.normalizeHex(c); Bus.emit('colors'); S().renderDock(); };
    const hexIn = document.createElement('input'); hexIn.value = cur.toUpperCase(); hexIn.maxLength = 7; hexIn.style.width = '80px'; hexIn.onchange = () => setFg(hexIn.value); hexIn.onkeydown = e => e.stopPropagation();
    const swatchBtn = document.createElement('button'); swatchBtn.className = 'sw big'; swatchBtn.style.background = cur; swatchBtn.onclick = () => U().openColorPicker('fg');
    body.appendChild(f.row(swatchBtn, hexIn));
    body.appendChild(f.row(f.num('R', rgb.r, v => setFg(P.rgbToHex(clamp(v, 0, 255), rgb.g, rgb.b))), f.num('G', rgb.g, v => setFg(P.rgbToHex(rgb.r, clamp(v, 0, 255), rgb.b))), f.num('B', rgb.b, v => setFg(P.rgbToHex(rgb.r, rgb.g, clamp(v, 0, 255))))));
    body.appendChild(f.row(f.num('H', Math.round(hsl.h), v => setFg(hslToHex(v, hsl.s, hsl.l))), f.num('S', Math.round(hsl.s), v => setFg(hslToHex(hsl.h, v, hsl.l))), f.num('L', Math.round(hsl.l), v => setFg(hslToHex(hsl.h, hsl.s, v)))));
    body.appendChild(f.row(f.num('C', cmyk.c, v => setFg(cmykToHex(v, cmyk.m, cmyk.y, cmyk.k))), f.num('M', cmyk.m, v => setFg(cmykToHex(cmyk.c, v, cmyk.y, cmyk.k))), f.num('Y', cmyk.y, v => setFg(cmykToHex(cmyk.c, cmyk.m, v, cmyk.k))), f.num('K', cmyk.k, v => setFg(cmykToHex(cmyk.c, cmyk.m, cmyk.y, v)))));
    /* colour guide */
    body.appendChild(f.h('Colour Guide'));
    let hName = store('pas.harmony', 'Analogous');
    const guide = document.createElement('div'); guide.className = 'sw-grid';
    const drawGuide = () => { guide.innerHTML = ''; harmony(P.Colors.fg, hName).forEach(c => { const d = document.createElement('button'); d.className = 'sw'; d.style.background = c; d.title = c; d.onclick = () => Swatches.applyTo({ color: c, global: false }, 'fill'); d.oncontextmenu = e => { e.preventDefault(); setFg(c); }; guide.appendChild(d); }); };
    body.appendChild(f.select('Harmony', hName, Object.keys(HARMONIES), v => { hName = v; save('pas.harmony', v); drawGuide(); }));
    body.appendChild(guide); drawGuide();
    body.appendChild(f.row(f.btn('Save as colour group', () => { const g = { id: 'cg' + Date.now(), name: hName + ' ' + P.Colors.fg, colors: harmony(P.Colors.fg, hName) }; Swatches.groups.push(g); Swatches.save(); S().renderDock(); }, 'mini'), f.btn('Recolor Artwork…', () => recolorDialog(), 'mini')));
    if (Swatches.groups.length) {
      body.appendChild(f.h('Colour groups'));
      Swatches.groups.forEach(g => { const r = document.createElement('div'); r.className = 'row'; const gg = document.createElement('div'); gg.className = 'sw-grid'; g.colors.forEach(c => { const d = document.createElement('button'); d.className = 'sw'; d.style.background = c; d.onclick = () => Swatches.applyTo({ color: c }, 'fill'); gg.appendChild(d); }); r.appendChild(gg); r.appendChild(f.btn('Apply to artwork', () => recolorWithPalette(g.colors), 'mini')); r.appendChild(f.btn('✕', () => { Swatches.groups = Swatches.groups.filter(x => x !== g); Swatches.save(); S().renderDock(); }, 'mini')); body.appendChild(r); });
    }
  }
  /* ---- Recolor Artwork ---- */
  function artColors(ls) {
    const map = new Map();
    ls.forEach(l => {
      const add = (c, setter) => { if (!c || c === 'none' || typeof c !== 'string') return; const k = P.normalizeHex(c); (map.get(k) || map.set(k, []).get(k)).push(setter); };
      if (l.type === 'vector') { add(l.shape.fill, v => l.shape.fill = v); add(l.shape.stroke, v => l.shape.stroke = v); (l.shape.fills || []).forEach(f => add(f.color, v => f.color = v)); (l.shape.strokes || []).forEach(s => add(s.color, v => s.color = v)); if (typeof l.shape.fill === 'object' && l.shape.fill.stops) l.shape.fill.stops.forEach(s => add(s.color, v => s.color = v)); }
      if (l.type === 'text') add(l.text.color, v => l.text.color = v);
      if (l.type === 'graph' && l.graph && l.graph.colors) l.graph.colors.forEach((c, i) => add(c, v => l.graph.colors[i] = v));
    });
    return map;
  }
  function recolorWithPalette(palette) {
    const ls = S().selLayers().length > 1 ? S().selLayers() : doc().layers.filter(l => !l.locked && l.type !== 'raster');
    const map = artColors(ls); const keys = [...map.keys()].sort((a, b) => hexToHsl(a).l - hexToHsl(b).l);
    const pal = [...palette].sort((a, b) => hexToHsl(a).l - hexToHsl(b).l);
    keys.forEach((k, i) => { const nc = pal[Math.round(i * (pal.length - 1) / Math.max(1, keys.length - 1))]; map.get(k).forEach(set => set(nc)); });
    ls.forEach(l => P.invalidateLayer(l)); History.pushFull('Recolor Artwork'); P.markDirty(); S().refresh(); toast(`Recoloured ${keys.length} colours`, 'ok');
  }
  function recolorDialog() {
    if (!doc()) return toast('Open a document first', 'err');
    const ls = S().selLayers().length > 1 ? S().selLayers() : doc().layers.filter(l => !l.locked && l.type !== 'raster');
    const map = artColors(ls); if (!map.size) return toast('No vector or text colours to recolor (select objects first)', 'err');
    const f = F(); const orig = [...map.keys()]; const cur = Object.fromEntries(orig.map(k => [k, k])); let H = 0, Sa = 0, L = 0;
    const applyAll = () => { orig.forEach(k => { let c = cur[k]; if (H || Sa || L) { const h = hexToHsl(c); c = hslToHex(h.h + H, h.s + Sa, h.l + L); } map.get(k).forEach(set => set(c)); }); ls.forEach(l => P.invalidateLayer(l)); P.markDirty(); };
    U().openDialog({
      title: `Recolor Artwork — ${orig.length} colours in ${ls.length} objects`, cls: 'narrow',
      body(b) {
        const rows = document.createElement('div'); rows.className = 'rc-rows';
        orig.forEach(k => { const r = document.createElement('div'); r.className = 'rc-row'; r.innerHTML = `<span class="sw" style="background:${k}"></span><span class="hint">${k.toUpperCase()}</span><span>→</span>`; const i = document.createElement('input'); i.type = 'color'; i.value = k; i.oninput = () => { cur[k] = i.value; applyAll(); }; r.appendChild(i); rows.appendChild(r); });
        b.appendChild(rows);
        b.appendChild(f.h('Global adjust'));
        b.appendChild(f.range('Hue shift', 0, -180, 180, v => { H = v; applyAll(); }, { unit: '°' }));
        b.appendChild(f.range('Saturation', 0, -100, 100, v => { Sa = v; applyAll(); }));
        b.appendChild(f.range('Lightness', 0, -100, 100, v => { L = v; applyAll(); }));
        b.appendChild(f.select('Apply harmony from foreground', '', [['', '— choose —'], ...Object.keys(HARMONIES)], v => { if (!v) return; const pal = harmony(P.Colors.fg, v); const sorted = [...orig].sort((a, c) => hexToHsl(a).l - hexToHsl(c).l); const ps = [...pal].sort((a, c) => hexToHsl(a).l - hexToHsl(c).l); sorted.forEach((k, i) => cur[k] = ps[Math.round(i * (ps.length - 1) / Math.max(1, sorted.length - 1))]); rows.querySelectorAll('input').forEach((inp, i) => inp.value = cur[orig[i]]); applyAll(); }));
        b.appendChild(f.row(f.btn('Randomise order', () => { const vals = orig.map(k => cur[k]); for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; } orig.forEach((k, i) => cur[k] = vals[i]); rows.querySelectorAll('input').forEach((inp, i) => inp.value = cur[orig[i]]); applyAll(); }, 'mini'), f.btn('Grayscale', () => { orig.forEach(k => { const h = hexToHsl(k); cur[k] = hslToHex(0, 0, h.l); }); rows.querySelectorAll('input').forEach((inp, i) => inp.value = cur[orig[i]]); applyAll(); }, 'mini')));
      },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => { orig.forEach(k => map.get(k).forEach(set => set(k))); ls.forEach(l => P.invalidateLayer(l)); P.markDirty(); c(); } }, { label: 'Apply', primary: true, onClick: c => { History.pushFull('Recolor Artwork'); S().refresh(); c(); } }]
    });
  }

  /* ============================================================
     DIMENSION TOOLS  (linear · angular · radial) → grouped vector + text
     ============================================================ */
  const dimStyle = () => ({ color: Settings.dimColor || '#ff3b7f', size: Settings.dimFont || 12, prec: Settings.precision ?? 2, arrow: 7 });
  function dimGroup(name, shapes, label, lx, ly, rot) {
    const D = doc(); const gid = 'dim' + Math.random().toString(36).slice(2, 7); D.groups = D.groups || {}; D.groups[gid] = { id: gid, name };
    const st = dimStyle(); const made = [];
    shapes.forEach((sh, i) => { const l = P.createLayer({ type: 'vector', name: `${name} line ${i + 1}`, shape: Object.assign({ fill: 'none', stroke: st.color, strokeWidth: 1 }, sh) }); l.groupId = gid; l.isDimension = true; D.layers.push(l); made.push(l); });
    const tl = P.createLayer({ type: 'text', name: `${name} label`, text: { content: label, x: lx, y: ly, size: st.size, font: 'Arial', weight: 600, color: st.color, align: 'center', rot: rot || 0, lh: 1 } }); tl.groupId = gid; D.layers.push(tl); made.push(tl);
    D.active = D.layers.length - 1; made.forEach(l => P.invalidateLayer(l)); History.pushFull(name); P.markDirty(); S().refresh();
  }
  const arrowHead = (x, y, ang, s) => ({ kind: 'path', closed: true, anchors: [{ x, y }, { x: x - Math.cos(ang - .4) * s, y: y - Math.sin(ang - .4) * s }, { x: x - Math.cos(ang + .4) * s, y: y - Math.sin(ang + .4) * s }].map(p => ({ ...p, ix: 0, iy: 0, ox: 0, oy: 0 })), fill: dimStyle().color, stroke: 'none', strokeWidth: 0 });
  function registerDimensionTools() {
    const I = T().internals; const defs = I.defs, H = I.handlers; const drag = {};
    defs.lineardim = { skey: 'Alt+Shift+D', name: 'Linear Dimension', icon: 'i-measure', grp: 'shape', hint: 'Drag between two points to place a measured dimension line.', cursor: false, props: [{ k: 'offset', t: 'range', label: 'Offset', min: 0, max: 120, def: 24, unit: 'px' }, { k: 'dimnote', t: 'note', label: 'Units, precision and colour: View → Units…' }] };
    defs.angulardim = { skey: 'Alt+Shift+Q', name: 'Angular Dimension', icon: 'i-measure', grp: 'shape', hint: 'Click the vertex, then two points to measure the angle.', cursor: false, props: [{ k: 'adnote', t: 'note', label: 'Three clicks: vertex, first arm, second arm.' }] };
    defs.radialdim = { skey: 'Alt+Shift+R', name: 'Radial Dimension', icon: 'i-measure', grp: 'shape', hint: 'Click a circle / ellipse to annotate its radius (or drag from centre).', cursor: false, props: [{ k: 'rdmode', t: 'seg', label: 'Show', opts: ['Radius', 'Diameter'], def: 'Radius' }] };
    const fmt = v => S().fmtU(v, dimStyle().prec);
    H.lineardim = {
      down(pt) { drag.a = { x: pt.x, y: pt.y }; drag.b = null; },
      move(pt) { if (drag.a) drag.b = { x: pt.x, y: pt.y }; },
      up(pt) {
        if (!drag.a) return; const a = drag.a, b = { x: pt.x, y: pt.y }; drag.a = null; drag.b = null;
        const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 3) return;
        const off = T().ts('lineardim').offset ?? 24; const ang = Math.atan2(b.y - a.y, b.x - a.x); const nx = -Math.sin(ang) * off, ny = Math.cos(ang) * off;
        const A = { x: a.x + nx, y: a.y + ny }, B2 = { x: b.x + nx, y: b.y + ny };
        const seg = (p, q) => ({ kind: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y });
        const shapes = [seg(a, A), seg(b, B2), seg(A, B2), arrowHead(A.x, A.y, ang + Math.PI, 7), arrowHead(B2.x, B2.y, ang, 7)];
        let rot = ang; if (rot > Math.PI / 2 || rot < -Math.PI / 2) rot += Math.PI;
        dimGroup('Linear Dimension', shapes, fmt(len), (A.x + B2.x) / 2 - Math.sin(ang) * 6, (A.y + B2.y) / 2 + Math.cos(ang) * 6 - 4, rot);
      },
      overlay(g) { if (drag.a && drag.b) { g.save(); g.strokeStyle = dimStyle().color; g.lineWidth = 1 / P.View.zoom; g.setLineDash([4 / P.View.zoom, 3 / P.View.zoom]); g.beginPath(); g.moveTo(drag.a.x, drag.a.y); g.lineTo(drag.b.x, drag.b.y); g.stroke(); g.restore(); } },
      cancel() { drag.a = null; }
    };
    const ad = { pts: [] };
    H.angulardim = {
      down(pt) {
        ad.pts.push({ x: pt.x, y: pt.y });
        if (ad.pts.length === 3) {
          const [v, p1, p2] = ad.pts; ad.pts = [];
          const a1 = Math.atan2(p1.y - v.y, p1.x - v.x), a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
          let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          const r = Math.min(Math.hypot(p1.x - v.x, p1.y - v.y), Math.hypot(p2.x - v.x, p2.y - v.y)) * .6;
          const arc = []; const n = 24; for (let i = 0; i <= n; i++) { const a = a1 + d * i / n; arc.push({ x: v.x + Math.cos(a) * r, y: v.y + Math.sin(a) * r, ix: 0, iy: 0, ox: 0, oy: 0 }); }
          const seg = (p, q) => ({ kind: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y });
          const mid = a1 + d / 2;
          dimGroup('Angular Dimension', [seg(v, p1), seg(v, p2), { kind: 'path', closed: false, anchors: arc }], (Math.abs(d) * 180 / Math.PI).toFixed(dimStyle().prec) + '°', v.x + Math.cos(mid) * (r + 16), v.y + Math.sin(mid) * (r + 16) + 4, 0);
        } else U().hint && U().hint(ad.pts.length === 1 ? 'Click the first arm end point' : 'Click the second arm end point');
      }, move() { }, up() { },
      overlay(g) { if (ad.pts.length) { g.save(); g.fillStyle = dimStyle().color; ad.pts.forEach(p => { g.beginPath(); g.arc(p.x, p.y, 3 / P.View.zoom, 0, Math.PI * 2); g.fill(); }); g.restore(); } },
      cancel() { ad.pts = []; }
    };
    H.radialdim = {
      down(pt) {
        const l = I.pickLayerAt ? I.pickLayerAt(pt.x, pt.y) : null; let c, r;
        const target = l && l.type === 'vector' && ['ellipse', 'polygon', 'star', 'arc', 'spiral'].includes(l.shape.kind) ? l : doc().layers.slice().reverse().find(x => x.type === 'vector' && x.shape.kind === 'ellipse' && P.hitShape(x.shape, pt.x, pt.y, 6));
        if (target) { const sh = target.shape; c = { x: sh.cx, y: sh.cy }; r = sh.kind === 'ellipse' ? Math.abs(sh.rx) : (sh.r || sh.r1 || 40); } else { drag.c = { x: pt.x, y: pt.y }; return; }
        placeRadial(c, r, Math.atan2(pt.y - c.y, pt.x - c.x));
      },
      move(pt) { if (drag.c) drag.r = Math.hypot(pt.x - drag.c.x, pt.y - drag.c.y); },
      up(pt) { if (drag.c && drag.r > 3) placeRadial(drag.c, drag.r, Math.atan2(pt.y - drag.c.y, pt.x - drag.c.x)); drag.c = null; drag.r = 0; },
      overlay(g) { if (drag.c && drag.r) { g.save(); g.strokeStyle = dimStyle().color; g.lineWidth = 1 / P.View.zoom; g.beginPath(); g.arc(drag.c.x, drag.c.y, drag.r, 0, Math.PI * 2); g.stroke(); g.restore(); } },
      cancel() { drag.c = null; }
    };
    function placeRadial(c, r, ang) {
      const dia = (T().ts('radialdim').rdmode || 'Radius') === 'Diameter';
      const e = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r }; const s0 = dia ? { x: c.x - Math.cos(ang) * r, y: c.y - Math.sin(ang) * r } : c;
      const shapes = [{ kind: 'line', x1: s0.x, y1: s0.y, x2: e.x, y2: e.y }, arrowHead(e.x, e.y, ang, 7)]; if (dia) shapes.push(arrowHead(s0.x, s0.y, ang + Math.PI, 7)); else shapes.push({ kind: 'ellipse', cx: c.x, cy: c.y, rx: 2.5, ry: 2.5, fill: dimStyle().color, stroke: 'none', strokeWidth: 0 });
      let rot = ang; if (rot > Math.PI / 2 || rot < -Math.PI / 2) rot += Math.PI;
      dimGroup(dia ? 'Diameter Dimension' : 'Radial Dimension', shapes, (dia ? 'Ø ' : 'R ') + fmt(dia ? r * 2 : r), (s0.x + e.x) / 2 - Math.sin(ang) * 8, (s0.y + e.y) / 2 + Math.cos(ang) * 8 - 2, rot);
    }
    /* rail placement: next to the Measure tool */
    const grp = T().RAIL_GROUPS.find(g => g.members && g.members.includes('measure'));
    if (grp) ['lineardim', 'angulardim', 'radialdim'].forEach(id => { if (!grp.members.includes(id)) grp.members.push(id); });
    if (!defs.lineardim.key) { /* no shortcuts — Android rule; desktop users may assign in the editor */ }
    T().buildRail(); T().syncRail();
  }

  /* ============================================================
     ACTIONS · BATCH
     ============================================================ */
  const Actions = {
    list: store('pas.actions', []), recording: null,
    save() { save('pas.actions', this.list); },
    start(name) { this.recording = { id: 'a' + Date.now(), name: name || 'Action ' + (this.list.length + 1), steps: [] }; toast('Recording — every command, filter and adjustment is captured', 'ok'); S().renderDock(); },
    stop() { if (!this.recording) return; if (this.recording.steps.length) this.list.push(this.recording); this.recording = null; this.save(); S().renderDock(); toast('Action saved', 'ok'); },
    record(step) { if (this.recording) { this.recording.steps.push(step); S().renderDock(); } },
    async play(a, opts = {}) {
      for (const st of a.steps) {
        if (st.cmd === 'export.screens') { if (opts.exporter) await opts.exporter(st.args); continue; }
        if (st.cmd) { S().Cmd.run(st.cmd, st.args); }
        else if (st.filter) { const fn = P.Filters[st.filter]; if (fn) { const l = P.activeLayer(); if (l && l.type === 'raster') fn.call(P.Filters, l, ...(st.args || [])); } }
        else if (st.adjust) { const fn = P.Adjust[st.adjust]; if (fn) fn.call(P.Adjust, ...(st.args || [])); }
        else if (st.tool) { T().setActive(st.tool); }
        await new Promise(r => setTimeout(r, 0));
      }
      P.markDirty(); S().refresh();
    },
    async batchLayers(a) { const ls = doc().layers.filter(l => !l.locked); for (const l of ls) { doc().active = P.layerIndex(l.id); await this.play(a); } toast(`Applied “${a.name}” to ${ls.length} layers`, 'ok'); },
    async batchFiles(a, files, fmt = 'image/png') {
      const out = []; U().showProgress(true);
      try {
        for (const f of files) {
          const bmp = await createImageBitmap(f); P.importImage(bmp, f.name); await this.play(a);
          const r = await StudioIO.rasterBlob(fmt, { scale: 1, transparent: fmt !== 'image/jpeg', quality: .92 });
          out.push({ name: f.name.replace(/\.[^.]+$/, '') + (fmt === 'image/png' ? '.png' : fmt === 'image/webp' ? '.webp' : '.jpg'), blob: r.blob });
        }
        const z = await StudioIO.makeZip(out); await P.downloadBlob(`batch_${a.name.replace(/\W+/g, '_')}.zip`, z); toast(`Batch done — ${out.length} files`, 'ok');
      } catch (e) { toast('Batch failed: ' + e.message, 'err'); } finally { U().showProgress(false); }
    }
  };
  window.Actions = Actions;
  /* record filters & adjustments by wrapping their functions */
  function wrapRecorders() {
    Object.keys(P.Filters).forEach(k => { const fn = P.Filters[k]; if (typeof fn !== 'function' || /Pass|V$/.test(k)) return; P.Filters[k] = function (l, ...args) { const r = fn.call(this, l, ...args); Actions.record({ filter: k, args }); return r; }; });
    Object.keys(P.Adjust).forEach(k => { const fn = P.Adjust[k]; if (typeof fn !== 'function') return; P.Adjust[k] = function (...args) { const r = fn.apply(this, args); Actions.record({ adjust: k, args }); return r; }; });
  }
  function renderActions(body) {
    const f = F(); const rec = Actions.recording;
    body.appendChild(f.h('Actions'));
    if (rec) { body.appendChild(f.hint(`<b style="color:#ff5c5c">● Recording “${esc(rec.name)}”</b> — ${rec.steps.length} step(s)`)); body.appendChild(f.row(f.btn('■ Stop', () => Actions.stop(), 'btn primary'))); }
    else body.appendChild(f.row(f.btn('● Record new action', () => U().promptDialog('New Action', 'Name', 'Action ' + (Actions.list.length + 1), v => Actions.start(v)), 'btn')));
    if (!Actions.list.length) body.appendChild(f.hint('Record once, replay anywhere: menu commands, filters, adjustments, pathfinder ops, exports and tool switches are captured.'));
    Actions.list.forEach(a => {
      const box = document.createElement('div'); box.className = 'fx-item';
      box.innerHTML = `<div class="fx-head"><b>${esc(a.name)}</b><span class="hint">${a.steps.length} steps</span><span class="grow"></span></div>`;
      const steps = document.createElement('div'); steps.className = 'act-steps'; steps.innerHTML = a.steps.map((s, i) => `<div class="act-step"><span>${i + 1}. ${esc(s.cmd ? (S().Cmd.map.get(s.cmd) || { name: s.cmd }).name : s.filter ? 'Filter: ' + s.filter : s.adjust ? 'Adjust: ' + s.adjust : 'Tool: ' + s.tool)}${s.args && !s.cmd ? ' (' + esc(JSON.stringify(s.args)) + ')' : ''}</span><button class="mini" data-i="${i}">✕</button></div>`).join(''); box.appendChild(steps);
      steps.querySelectorAll('button').forEach(b => b.onclick = () => { a.steps.splice(+b.dataset.i, 1); Actions.save(); S().renderDock(); });
      box.appendChild(f.row(f.btn('▶ Play', () => Actions.play(a), 'mini'), f.btn('All layers', () => Actions.batchLayers(a), 'mini'), f.btn('Batch files…', () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'image/*'; i.onchange = () => Actions.batchFiles(a, [...i.files]); i.click(); }, 'mini'), f.btn('Rename', () => U().promptDialog('Rename', 'Name', a.name, v => { a.name = v; Actions.save(); S().renderDock(); }), 'mini'), f.btn('✕', () => { Actions.list = Actions.list.filter(x => x !== a); Actions.save(); S().renderDock(); }, 'mini')));
      body.appendChild(box);
    });
    body.appendChild(f.row(f.btn('Export actions (JSON)', () => P.downloadBlob('actions.json', new Blob([JSON.stringify(Actions.list, null, 1)], { type: 'application/json' })), 'mini'), f.btn('Import…', () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = async () => { try { const j = JSON.parse(await i.files[0].text()); if (Array.isArray(j)) { Actions.list.push(...j); Actions.save(); S().renderDock(); } } catch (e) { toast('Invalid actions file', 'err'); } }; i.click(); }, 'mini')));
  }

  function init() {
    const C = S().Cmd;
    S().registerPanel('character', 'Character', renderCharacter);
    S().registerPanel('paragraph', 'Paragraph', renderParagraph);
    S().registerPanel('glyphs', 'Glyphs', renderGlyphs);
    S().registerPanel('swatches', 'Swatches & Colour', renderSwatches);
    S().registerPanel('actions', 'Actions', renderActions);
    ['character', 'paragraph', 'glyphs', 'swatches', 'actions'].forEach(id => C.add('win.' + id, { character: 'Character', paragraph: 'Paragraph', glyphs: 'Glyphs', swatches: 'Swatches & Colour', actions: 'Actions' }[id], () => S().showPanel(id), { group: 'Window', needsDoc: false, noRecord: true }));
    C.add('type.fontBrowser', 'Font Browser…', () => fontBrowser(fm => setText(x => x.font = fm, 'Font') || (() => { const s = T().ts('text'); s.font = fm; T().saveTS(); Bus.emit('props'); })()), { group: 'Type', needsDoc: false });
    C.add('type.outlinesKeep', 'Create Outlines (keep text)', () => { const ls = textLayers(); if (!ls.length) return toast('Select text', 'err'); ls.forEach(l => U().convertToOutlines(l, { keep: true, silent: true })); P.History.pushFull('Create Outlines'); S().refresh(); return true; }, { group: 'Type' });
    C.add('type.outlines', 'Create Outlines', () => { const ls = textLayers(); if (!ls.length) return toast('Select text', 'err'); ls.forEach(l => U().convertToOutlines(l, { silent: true })); P.History.pushFull('Create Outlines'); S().refresh(); return true; }, { key: 'Ctrl+Shift+O', group: 'Type' });
    C.add('type.thread', 'Thread Overflow Text', () => { const ls = textLayers(); if (!ls.length) return toast('Select area text', 'err'); threadOverflow(ls[ls.length - 1]); return true; }, { group: 'Type' });
    C.add('type.wrap', 'Make Text Wrap', () => { const ls = textLayers(); if (!ls.length) return toast('Select text + object', 'err'); wrapAround(ls[ls.length - 1]); return true; }, { group: 'Type' });
    C.add('type.case', 'Change Case › UPPER', () => setText(x => x.content = String(x.content).toUpperCase(), 'Change Case'), { group: 'Type' });
    C.add('type.caseLower', 'Change Case › lower', () => setText(x => x.content = String(x.content).toLowerCase(), 'Change Case'), { group: 'Type' });
    C.add('type.caseTitle', 'Change Case › Title', () => setText(x => x.content = String(x.content).replace(/\b\w/g, c => c.toUpperCase()), 'Change Case'), { group: 'Type' });
    C.add('type.fitHeadline', 'Fit Headline to Area', () => setText((x) => { if (!(x.width > 4)) return; const c = P.makeCanvas(2, 2), g = P.ctx2d(c); let s = x.size; for (let i = 0; i < 40; i++) { g.font = P.textFontStr({ ...x, size: s }); const w = g.measureText(String(x.content).split('\n')[0]).width; if (Math.abs(w - x.width) < 2) break; s *= x.width / Math.max(1, w); } x.size = Math.max(4, Math.round(s)); }, 'Fit Headline'), { group: 'Type' });
    C.add('color.recolor', 'Recolor Artwork…', recolorDialog, { group: 'Edit' });
    C.add('color.swatchFg', 'Add Foreground to Swatches', () => { Swatches.add(P.Colors.fg); S().renderDock(); return true; }, { group: 'Edit', needsDoc: false });
    C.add('act.record', 'Start Recording Action…', () => U().promptDialog('New Action', 'Name', 'Action ' + (Actions.list.length + 1), v => Actions.start(v)), { group: 'Actions', needsDoc: false, noRecord: true });
    C.add('act.stop', 'Stop Recording', () => Actions.stop(), { group: 'Actions', needsDoc: false, noRecord: true });
    C.add('act.panel', 'Actions Panel', () => S().showPanel('actions'), { group: 'Actions', needsDoc: false, noRecord: true });
    const mi = id => { const c = C.map.get(id); return [c.name, c.key || '', () => C.run(id), c.needsDoc === false ? null : () => !doc()]; };
    U().addMenu('Type', [mi('type.fontBrowser'), ['Character Panel', '', () => S().showPanel('character')], ['Paragraph Panel', '', () => S().showPanel('paragraph')], ['Glyphs Panel', '', () => S().showPanel('glyphs')], null, mi('type.outlines'), mi('type.outlinesKeep'), mi('type.thread'), mi('type.wrap'), mi('type.fitHeadline'), null, mi('type.case'), mi('type.caseLower'), mi('type.caseTitle')], 'Select');
    U().addMenuItems('Edit', [null, mi('color.recolor'), mi('color.swatchFg'), null, mi('act.record'), mi('act.stop'), mi('act.panel')]);
    U().buildMenubar();
    registerDimensionTools();
    wrapRecorders();
    Fonts.restore();
    /* tool switches are recorded too */
    const _sa = T().setActive; T().setActive = function (id, ...rest) { const r = _sa.call(this, id, ...rest); if (Actions.recording && T().active === id) { const last = Actions.recording.steps[Actions.recording.steps.length - 1]; if (!last || last.tool !== id) Actions.record({ tool: id }); } return r; };
  }
  return { init, Fonts, fontBrowser, Swatches, harmony, hexToHsl, hslToHex, hexToCmyk, cmykToHex, recolorDialog, recolorWithPalette, Actions, threadOverflow, wrapAround, BLOCKS };
})();
window.StudioType = StudioType;
