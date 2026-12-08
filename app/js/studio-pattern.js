/* ============================================================
   PHOTO ART STUDIO — studio-pattern.js
   Pattern Maker: turn selected artwork into a seamless, editable pattern
   swatch (grid / brick / hex tiling, spacing, scale, rotation, overlap),
   pattern library (stored in the document + a personal library), apply
   as fill, expand pattern to real objects, pattern brushes hook.
   ============================================================ */
const StudioPattern = (() => {
  'use strict';
  const P = window.PAS, History = P.History;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = () => S().F;
  const uid = () => 'pt' + Math.random().toString(36).slice(2, 9);
  const lib = () => { try { return JSON.parse(localStorage.getItem('pas.patterns') || '[]'); } catch (e) { return []; } };
  const saveLib = l => { try { localStorage.setItem('pas.patterns', JSON.stringify(l)); } catch (e) { toast('Pattern library full — remove some patterns', 'err'); } };
  const docPats = () => { const D = doc(); if (!D) return []; D.patterns = D.patterns || []; return D.patterns; };
  const cache = new Map();
  /* pattern record: {id,name,tile:dataURL,w,h,type:'grid'|'brick'|'hex',spacing,scale,rot,overlap} */
  function all() { const ids = new Set(); const out = []; [...docPats(), ...lib()].forEach(p => { if (!ids.has(p.id)) { ids.add(p.id); out.push(p); } }); return out; }
  function find(id) { return all().find(p => p.id === id); }
  function tileImage(p) {
    let e = cache.get(p.id + '|' + p.tile.length); if (e) return e.img;
    const img = new Image(); img.src = p.tile; e = { img }; cache.set(p.id + '|' + p.tile.length, e); img.onload = () => P.markDirty(); return img;
  }
  /* build the repeat cell (one period of the tiling) as a canvas */
  function cellCanvas(p) {
    const key = JSON.stringify([p.id, p.tile.length, p.type, p.spacing, p.scale, p.overlap, p.bg]);
    const c0 = cache.get(key); if (c0) return c0;
    const img = tileImage(p); if (!img.complete || !img.naturalWidth) return null;
    const sc = p.scale || 1; const tw = Math.max(1, Math.round(p.w * sc)), th = Math.max(1, Math.round(p.h * sc)); const sp = Math.round((p.spacing || 0) * sc);
    const pw = tw + sp, ph = th + sp;
    let c;
    if (p.type === 'brick') { c = P.makeCanvas(pw, ph * 2); const g = P.ctx2d(c); if (p.bg && p.bg !== 'none') { g.fillStyle = p.bg; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, tw, th); g.drawImage(img, -pw / 2, ph, tw, th); g.drawImage(img, pw / 2, ph, tw, th); }
    else if (p.type === 'hex') { c = P.makeCanvas(pw * 2, Math.round(ph * .866)); const g = P.ctx2d(c); if (p.bg && p.bg !== 'none') { g.fillStyle = p.bg; g.fillRect(0, 0, c.width, c.height); } const hh = c.height; g.drawImage(img, 0, 0, tw, th); g.drawImage(img, pw, hh / 2, tw, th); g.drawImage(img, pw, hh / 2 - hh, tw, th); g.drawImage(img, 0, hh, tw, th); g.drawImage(img, 0, -hh, tw, th); }
    else { c = P.makeCanvas(pw, ph); const g = P.ctx2d(c); if (p.bg && p.bg !== 'none') { g.fillStyle = p.bg; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, tw, th); if (p.overlap) { g.drawImage(img, -pw, 0, tw, th); g.drawImage(img, 0, -ph, tw, th); g.drawImage(img, -pw, -ph, tw, th); } }
    cache.set(key, c); return c;
  }
  function canvasPattern(g, f) {
    const p = find(f.patternId); if (!p) return null;
    const cell = cellCanvas(p); if (!cell) return null;
    const pat = g.createPattern(cell, 'repeat');
    if (pat && pat.setTransform && (p.rot || f.ox || f.oy || f.rot)) { const m = new DOMMatrix(); m.translateSelf(f.ox || 0, f.oy || 0); m.rotateSelf(((p.rot || 0) + (f.rot || 0))); pat.setTransform(m); }
    return pat;
  }
  /* render selected layers to a tile canvas */
  function tileFromLayers(ls, pad = 0) {
    const b = S().unionBounds(ls); const w = Math.ceil(b.w + pad * 2), h = Math.ceil(b.h + pad * 2);
    if (w < 1 || h < 1 || w * h > 4e6) throw new Error('Selection too large for a tile (max ~2000×2000)');
    const c = P.makeCanvas(w, h); const g = P.ctx2d(c); g.translate(-b.x + pad, -b.y + pad);
    ls.forEach(l => { const src = P.layerSource(l); if (src) { if (l.type === 'raster') g.drawImage(src, l.x || 0, l.y || 0); else g.drawImage(src, 0, 0); } });
    return { canvas: c, bounds: b };
  }
  function fromCanvas(c, name, opts = {}) {
    const p = Object.assign({ id: uid(), name: name || `Pattern ${all().length + 1}`, tile: c.toDataURL('image/png'), w: c.width, h: c.height, type: 'grid', spacing: 0, scale: 1, rot: 0, overlap: false, bg: 'none' }, opts);
    docPats().push(p); P.markDirty(); return p;
  }
  function applyFill(p, ls) {
    ls = ls || S().selLayers().filter(l => l.type === 'vector'); if (!ls.length) { toast('Select a vector shape to fill', 'err'); return; }
    ls.forEach(l => { l.shape.fill = { type: 'pattern', preset: 'custom', patternId: p.id }; P.invalidateLayer(l); });
    History.pushFull('Pattern Fill'); P.markDirty(); S().refresh();
  }
  /* Expand: replace pattern fill with real tiled raster clipped to shape → editable raster layer; vector copies for grid tiles when source layers still exist */
  function expand(l) {
    const f = l.shape.fill; const p = f && find(f.patternId); if (!p) return toast('Not a custom pattern fill', 'err');
    const cell = cellCanvas(p); if (!cell) return toast('Tile not ready', 'err');
    const b = P.shapeBounds(l.shape); const c = P.makeCanvas(Math.ceil(b.w), Math.ceil(b.h)); const g = P.ctx2d(c); g.translate(-b.x, -b.y);
    const path = P.shapePath(l.shape); g.save(); g.clip(path); g.fillStyle = canvasPattern(g, f); g.fill(path); g.restore();
    const nl = P.createLayer({ type: 'raster', name: l.name + ' (expanded pattern)', canvas: c }); nl.x = Math.floor(b.x); nl.y = Math.floor(b.y);
    doc().layers.splice(P.layerIndex(l.id) + 1, 0, nl); l.shape.fill = 'none'; P.invalidateLayer(l); doc().active = P.layerIndex(nl.id);
    History.pushFull('Expand Pattern'); P.markDirty(); S().refresh();
  }
  function makerDialog(existing) {
    const ls = S().selLayers(); const f = F();
    if (!existing && !ls.length) { toast('Select the artwork to tile first', 'err'); return; }
    let p; try { p = existing || fromCanvas(tileFromLayers(ls, 0).canvas, undefined); } catch (e) { toast(e.message, 'err'); return; }
    if (!existing) docPats().pop(); /* not committed until Save */
    const prev = document.createElement('canvas'); prev.width = 320; prev.height = 200; prev.className = 'pat-preview';
    const redraw = () => { cache.forEach((v, k) => { if (k.startsWith('["' + p.id)) cache.delete(k); }); const g = prev.getContext('2d'); g.clearRect(0, 0, prev.width, prev.height); g.fillStyle = '#fff'; g.fillRect(0, 0, prev.width, prev.height); const cell = cellCanvas(p); if (!cell) { requestAnimationFrame(redraw); return; } const pat = g.createPattern(cell, 'repeat'); if (pat.setTransform && p.rot) { const m = new DOMMatrix(); m.rotateSelf(p.rot); pat.setTransform(m); } g.fillStyle = pat; g.fillRect(0, 0, prev.width, prev.height); g.strokeStyle = '#1473e6'; g.setLineDash([4, 3]); g.strokeRect(.5, .5, cell.width * (prev.width > cell.width ? 1 : 0), cell.height); };
    U().openDialog({
      title: existing ? 'Edit Pattern' : 'Pattern Maker', cls: 'narrow',
      body(b) {
        const nameIn = document.createElement('input'); nameIn.value = p.name; nameIn.onchange = () => p.name = nameIn.value; nameIn.onkeydown = e => e.stopPropagation(); b.appendChild(f.row(nameIn));
        b.appendChild(prev);
        b.appendChild(f.select('Tile type', p.type, [['grid', 'Grid'], ['brick', 'Brick by row'], ['hex', 'Hex by column']], v => { p.type = v; redraw(); }));
        b.appendChild(f.range('Spacing', p.spacing, -Math.min(p.w, p.h) / 2 | 0, 200, v => { p.spacing = v; redraw(); }, { unit: 'px' }));
        b.appendChild(f.range('Scale', Math.round(p.scale * 100), 10, 400, v => { p.scale = v / 100; redraw(); }, { unit: '%' }));
        b.appendChild(f.range('Rotation', p.rot, -180, 180, v => { p.rot = v; redraw(); }, { unit: '°' }));
        b.appendChild(f.row(f.check('Overlap wraps (seamless edges)', p.overlap, v => { p.overlap = v; redraw(); }), f.color('Background', p.bg === 'none' ? '#ffffff' : p.bg, v => { p.bg = v; redraw(); })));
        b.appendChild(f.row(f.btn('No background', () => { p.bg = 'none'; redraw(); }, 'mini'), f.btn('Re-capture from selection', () => { try { const t = tileFromLayers(S().selLayers(), 0); p.tile = t.canvas.toDataURL('image/png'); p.w = t.canvas.width; p.h = t.canvas.height; cache.clear(); redraw(); } catch (e) { toast(e.message, 'err'); } }, 'mini')));
        b.appendChild(f.hint('The dashed box shows one repeat cell. Saved patterns live in this document; “Add to library” keeps them for every project. Apply from the Swatches › Patterns panel, or Object › Pattern › Apply to Selection.'));
        redraw();
      },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => c() }, { label: 'Add to library', onClick: c => { const L = lib().filter(x => x.id !== p.id); L.push(p); saveLib(L); if (!docPats().some(x => x.id === p.id)) docPats().push(p); toast('Saved to pattern library', 'ok'); c(); S().renderDock(); } }, { label: existing ? 'Update' : 'Save pattern', primary: true, onClick: c => { if (!docPats().some(x => x.id === p.id)) docPats().push(p); cache.clear(); P.markDirty(); History.pushFull('Pattern'); c(); S().showPanel('patterns'); } }]
    });
  }
  function renderPanel(body) {
    const f = F(); const pats = all();
    body.appendChild(f.h('Patterns'));
    body.appendChild(f.row(f.btn('+ Make pattern from selection', () => makerDialog(), 'btn')));
    if (!pats.length) body.appendChild(f.hint('Select artwork and click Make pattern. Built-in presets (checker, dots, stripes, grid, noise) are in the Fill picker.'));
    const grid = document.createElement('div'); grid.className = 'tpl-grid';
    pats.forEach(p => {
      const it = document.createElement('div'); it.className = 'tpl'; it.innerHTML = `<div class="tpl-box pat-box"><img src="${p.tile}" alt=""></div><span>${esc(p.name)}</span>`;
      it.onclick = () => applyFill(p);
      it.oncontextmenu = e => { e.preventDefault(); U().popupMenu(e.clientX, e.clientY, [['Apply to selection', () => applyFill(p)], ['Edit…', () => makerDialog(p)], ['Expand selected fill', () => { const l = P.activeLayer(); if (l && l.type === 'vector') expand(l); }], ['Save tile as PNG', async () => { const r = await fetch(p.tile); P.downloadBlob(p.name + '.png', await r.blob()); }], ['Remove from document', () => { const D = docPats(); const i = D.findIndex(x => x.id === p.id); if (i >= 0) D.splice(i, 1); S().renderDock(); }], ['Remove from library', () => { saveLib(lib().filter(x => x.id !== p.id)); S().renderDock(); }]]); };
      grid.appendChild(it);
    });
    body.appendChild(grid);
    body.appendChild(f.hint('Click = fill selection · right-click = edit / expand / export.'));
  }
  function init() {
    const C = S().Cmd;
    S().registerPanel('patterns', 'Patterns', renderPanel);
    C.add('win.patterns', 'Patterns', () => S().showPanel('patterns'), { group: 'Window', needsDoc: false, noRecord: true });
    C.add('obj.makePattern', 'Pattern › Make…', () => makerDialog(), { group: 'Object' });
    C.add('obj.expandPattern', 'Pattern › Expand Fill', () => { const l = P.activeLayer(); if (!l || l.type !== 'vector') return toast('Select a shape with a pattern fill', 'err'); expand(l); return true; }, { group: 'Object' });
    C.add('obj.applyLastPattern', 'Pattern › Apply Last to Selection', () => { const ps = all(); if (!ps.length) return toast('No patterns yet', 'err'); applyFill(ps[ps.length - 1]); return true; }, { group: 'Object' });
    U().addMenuItems('Object', [null, ['Pattern › Make…', '', () => makerDialog(), () => !doc()], ['Pattern › Apply Last to Selection', '', () => C.run('obj.applyLastPattern'), () => !doc()], ['Pattern › Expand Fill', '', () => C.run('obj.expandPattern'), () => !doc()]]);
    U().buildMenubar();
    /* persist document patterns inside project JSON */
    if (P.docToJSON && !P.docToJSON._pat) { const o = P.docToJSON; P.docToJSON = async function (...a) { const j = await o.apply(this, a); if (doc() && doc().patterns) j.patterns = doc().patterns; return j; }; P.docToJSON._pat = true; const oi = P.docFromJSON; P.docFromJSON = async function (j, ...a) { const r = await oi.call(this, j, ...a); if (j && j.patterns && doc()) doc().patterns = j.patterns; return r; }; }
  }
  return { init, all, find, canvasPattern, cellCanvas, fromCanvas, applyFill, expand, makerDialog, tileFromLayers };
})();
window.StudioPattern = StudioPattern;
