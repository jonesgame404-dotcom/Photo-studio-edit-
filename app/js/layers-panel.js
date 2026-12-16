/* PHOTO ART STUDIO — Layers panel (v1.8)
   An Illustrator-style Layers panel on top of the real document model.

   Model (all persisted in the project file and in History snapshots):
   · Doc.groups[id] with kind:'layer' = a top-level LAYER container
       { id, kind:'layer', name, color, visible, locked, opacity, blend, print, order }
   · every object (Doc.layers[i]) carries layerId → its container
   · groups (Ctrl+G / Live Paint / sublayers) = Doc.groups[id] without kind; nested through
     Doc.groups[id].parent; objects keep groupId = innermost group
   · Doc.layers stays sorted in tree order (bottom → top) so the engine can composite
     containers as contiguous runs (engine.drawRun)

   The panel is a tab group — Layers · Properties · Appearance · Swatches — that can be
   collapsed, resized, undocked (floating, draggable, resizable) and docked again; the
   layout is remembered. Everything here operates on the document data and pushes
   History entries, so undo / redo cover every operation.                              */
(function () {
  'use strict';
  const P = () => window.PAS, S = () => window.Studio, U = () => window.UI, T = () => window.Tools;
  const doc = () => P() && P().Doc;
  const G = () => { const d = doc(); if (!d.groups) d.groups = {}; return d.groups; };
  const $ = (q, r) => (r || document).querySelector(q);
  const $$ = (q, r) => [...(r || document).querySelectorAll(q)];
  const uid = () => Math.random().toString(36).slice(2, 9);
  const toast = (m, k) => { if (U() && U().toast) U().toast(m, k); };
  const History = () => P().History;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const PALETTE = ['#4da3ff', '#ff5a5a', '#39d46f', '#ffb020', '#c478ff', '#19c9d8', '#ff6fb0', '#ffe34d', '#9aa3b2', '#ff8a3d'];
  const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']];
  const blendName = b => (BLENDS.find(x => x[0] === b) || BLENDS[0])[1];
  const TYPE_NAMES = { raster: 'Image', vector: 'Path', text: 'Text', graph: 'Graph', blend: 'Blend', mesh: 'Mesh', symbols: 'Symbols' };

  const St = {
    ready: false, tab: 'layers', float: false, collapsed: false,
    cur: null,              /* {kind:'layer'|'group'|'obj', id} — last clicked row */
    selL: new Set(),        /* highlighted container rows (Ctrl-click) */
    collapsedL: new Set(),  /* layer containers the user collapsed */
    expandedG: new Set(),   /* groups the user expanded */
    lastAct: null, lastObjClick: null, tree: [], rows: [], layout: {}, drop: null, seenG: new Set(), docSeen: false
  };

  /* ================================================================
     model helpers
     ================================================================ */
  const isLayerG = g => !!g && g.kind === 'layer';
  const layersSorted = () => Object.values(G()).filter(isLayerG).sort((a, b) => (a.order || 0) - (b.order || 0)); /* bottom → top */
  function groupChain(l) { /* root → innermost group ids */
    const out = []; const GG = G(); let g = l.groupId; const seen = new Set();
    while (g && GG[g] && !isLayerG(GG[g]) && !seen.has(g)) { seen.add(g); out.unshift(g); g = GG[g].parent; }
    return out;
  }
  function groupParentChain(gid) { const out = []; const GG = G(); let g = GG[gid] && GG[gid].parent; const seen = new Set(); while (g && GG[g] && !isLayerG(GG[g]) && !seen.has(g)) { seen.add(g); out.unshift(g); g = GG[g].parent; } return out; }
  const objsOfLayer = id => doc().layers.filter(l => l.layerId === id);
  const objsOfGroup = gid => doc().layers.filter(l => groupChain(l).includes(gid));
  const objsOf = n => n.kind === 'obj' ? [n.l] : n.kind === 'layer' ? objsOfLayer(n.id) : objsOfGroup(n.id);
  function layerOfGroup(gid) { const g = G()[gid]; if (!g) return null; const m = doc().layers.find(l => groupChain(l).includes(gid)); return m ? m.layerId : (g.layerId || null); }
  function newLayerG(name, opts = {}) {
    const ls = layersSorted(); const n = ls.length + 1; const id = 'L' + uid();
    const g = Object.assign({ id, kind: 'layer', name: name || ('Layer ' + n), color: PALETTE[(n - 1) % PALETTE.length], visible: true, locked: false, opacity: 1, blend: 'source-over', print: true, order: ls.length ? (ls[ls.length - 1].order || 0) + 1 : 0 }, opts);
    G()[id] = g; return g;
  }
  function activeLayerG() {
    const d = doc(); if (!d) return null; const GG = G();
    let g = d.activeLayerId && GG[d.activeLayerId];
    if (!isLayerG(g)) { const al = P().activeLayer(); g = al && al.layerId && GG[al.layerId]; }
    if (!isLayerG(g)) { const ls = layersSorted(); g = ls[ls.length - 1]; }
    if (g) d.activeLayerId = g.id;
    return g || null;
  }
  const colorOfLayerId = id => { const g = G()[id]; return isLayerG(g) ? (g.color || PALETTE[0]) : null; };
  function colorOf(l) { if (!doc() || !l) return null; return colorOfLayerId(l.layerId) || PALETTE[0]; }
  function colorOfNode(n) { if (n.kind === 'layer') return n.g.color || PALETTE[0]; if (n.kind === 'obj') return colorOf(n.l); return colorOfLayerId(layerOfGroup(n.id)) || PALETTE[0]; }

  /* make the document consistent: ≥ 1 layer container, every object in a valid container,
     group members share one container, objects sorted in tree order (bottom → top). */
  function ensure() {
    const d = doc(); if (!d) return false; let changed = false; const GG = G();
    let ls = layersSorted();
    if (!ls.length) { newLayerG('Layer 1'); ls = layersSorted(); changed = true; }
    ls.forEach((g, i) => { if (g.order !== i) { g.order = i; changed = true; } if (g.visible == null) g.visible = true; if (g.opacity == null) g.opacity = 1; if (!g.color) g.color = PALETTE[i % PALETTE.length]; });
    const valid = new Set(ls.map(g => g.id));
    d.layers.forEach(l => { if (!l.layerId || !valid.has(l.layerId)) { l.layerId = activeLayerG().id; changed = true; } });
    /* broken parents */
    Object.values(GG).forEach(g => { if (isLayerG(g)) return; if (g.parent && (!GG[g.parent] || isLayerG(GG[g.parent]) || g.parent === g.id)) { g.parent = null; changed = true; } if (g.layerId && !valid.has(g.layerId)) { g.layerId = activeLayerG().id; changed = true; } });
    /* members of one group tree live in one layer container (the first member's) */
    const rootLayer = new Map();
    d.layers.forEach(l => { const ch = groupChain(l); if (!ch.length) return; const r = ch[0]; if (!rootLayer.has(r)) rootLayer.set(r, l.layerId); else if (rootLayer.get(r) !== l.layerId) { l.layerId = rootLayer.get(r); changed = true; } });
    return changed;
  }
  function normalize() {
    const d = doc(); if (!d) return false;
    let changed = ensure();
    const order = new Map(layersSorted().map((g, i) => [g.id, i]));
    const idx = new Map(d.layers.map((l, i) => [l, i]));
    const first = new Map();
    d.layers.forEach((l, i) => groupChain(l).forEach(g => { if (!first.has(g)) first.set(g, i); }));
    const keys = new Map(d.layers.map(l => [l, [order.get(l.layerId) || 0, ...groupChain(l).map(g => first.get(g)), idx.get(l)]]));
    const cmp = (a, b) => { const ka = keys.get(a), kb = keys.get(b); const n = Math.min(ka.length, kb.length); for (let i = 0; i < n; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]; return ka.length - kb.length; };
    const sorted = d.layers.slice().sort(cmp);
    if (sorted.some((l, i) => l !== d.layers[i])) {
      const act = d.layers[d.active]; d.layers = sorted; d.active = Math.max(0, d.layers.indexOf(act)); changed = true;
    }
    if (changed) P().markDirty();
    return changed;
  }

  /* ================================================================
     tree
     ================================================================ */
  const isExpanded = n => n.kind === 'layer' ? !St.collapsedL.has(n.id) : St.expandedG.has(n.id);
  function emptyGroupsUnder(layerId, parentGid, used) {
    return Object.values(G()).filter(g => !isLayerG(g) && !used.has(g.id) && g.sub && (g.layerId === layerId) && (g.parent || null) === (parentGid || null) && !objsOfGroup(g.id).length);
  }
  function buildChildren(objs, level, depth, layerId, parentGid, used) {
    const out = []; let i = 0;
    while (i < objs.length) {
      const l = objs[i]; const key = groupChain(l)[level];
      if (!key) { out.push({ kind: 'obj', id: l.id, l, depth }); i++; continue; }
      let k = i; while (k < objs.length && groupChain(objs[k])[level] === key) k++;
      used.add(key);
      const g = G()[key];
      if (!St.seenG.has(key)) { St.seenG.add(key); if (St.docSeen) St.expandedG.add(key); } /* groups created while editing open up */
      out.push({ kind: 'group', id: key, g, depth, children: buildChildren(objs.slice(i, k), level + 1, depth + 1, layerId, key, used) });
      i = k;
    }
    /* empty sublayers created from the panel */
    emptyGroupsUnder(layerId, parentGid, used).forEach(g => { used.add(g.id); out.unshift({ kind: 'group', id: g.id, g, depth, children: [] }); });
    return out;
  }
  function buildTree() {
    const used = new Set();
    return layersSorted().slice().reverse().map(g => ({ kind: 'layer', id: g.id, g, depth: 0, children: buildChildren(objsOfLayer(g.id).reverse(), 0, 1, g.id, null, used) }));
  }
  function flatten(nodes, out = [], parent = null) { nodes.forEach(n => { n.parent = parent; out.push(n); if (n.children && isExpanded(n)) flatten(n.children, out, n); }); return out; }
  function findNode(kind, id, nodes) { for (const n of nodes || St.tree) { if (n.kind === kind && n.id === id) return n; if (n.children) { const f = findNode(kind, id, n.children); if (f) return f; } } return null; }
  /* the layer container that new objects go to follows the active object (canvas selection) */
  function syncActiveContainer() {
    const d = doc(); const al = P().activeLayer();
    if (al && al.id !== St.lastAct && al.layerId && G()[al.layerId]) d.activeLayerId = al.layerId;
  }
  function revealActive() {
    const al = P().activeLayer(); if (!al || St.lastAct === al.id) return; St.lastAct = al.id;
    if (al.layerId) St.collapsedL.delete(al.layerId);
    groupChain(al).forEach(g => St.expandedG.add(g));
  }

  /* ================================================================
     rendering
     ================================================================ */
  function drawThumb(cv, l) {
    try { P().drawLayerThumb(cv, l); } catch (e) { /* no preview */ }
  }
  function render() {
    const list = $('#layer-list'); if (!list) return;
    const d = doc();
    if (!d) { list.innerHTML = '<p class="hint" style="padding:10px">No document.</p>'; const c = $('#layer-count'); if (c) c.textContent = '0'; St.tree = []; St.rows = []; syncAdjust(); return; }
    syncActiveContainer(); normalize(); revealActive();
    if (St.cur && !((St.cur.kind === 'obj' && d.layers.some(l => l.id === St.cur.id)) || (St.cur.kind !== 'obj' && G()[St.cur.id]))) St.cur = null;
    [...St.selL].forEach(id => { if (!G()[id]) St.selL.delete(id); });
    const tree = St.tree = buildTree(); const rows = St.rows = flatten(tree); St.docSeen = true;
    St.renderGen = (St.renderGen || 0) + 1;
    renderWindow(true);
    const c = $('#layer-count'); if (c) c.textContent = d.layers.length;
    syncAdjust();
    refreshAux();
  }
  /* ---- windowed list: only the rows inside the scroll viewport (+ a buffer) exist in the DOM.
     A 300-object document used to rebuild 300 rows + 300 thumbnails on every history step (≈120 ms);
     now it builds ~20. Row elements are cached per node so identities survive re-renders (drag source,
     rename input, pointer capture). ---- */
  function rowHeights(list) {
    const m = St.measured; const cls = window.innerWidth < 900 ? 'p' : 'd';
    if (m && m.cls === cls) return m;
    const cs = getComputedStyle(list); const rh = (parseFloat(cs.getPropertyValue('--row-h')) || 30) + 1;
    return { cls, layer: (cls === 'p' ? 42 : 36) + 1, other: rh, est: true };
  }
  function rowTop(rows, i, hs) { let y = 0; for (let k = 0; k < i && k < rows.length; k++) y += rows[k].kind === 'layer' ? hs.layer : hs.other; return y; }
  function renderWindow(full) {
    const list = $('#layer-list'); const d = doc(); if (!list || !d) return;
    const rows = St.rows || []; const sel = new Set(d.selIds || []); const act = P().activeLayer();
    const hs = rowHeights(list);
    const pos = new Array(rows.length + 1); pos[0] = 0;
    for (let i = 0; i < rows.length; i++) pos[i + 1] = pos[i] + (rows[i].kind === 'layer' ? hs.layer : hs.other);
    const total = pos[rows.length];
    const vh = list.clientHeight || 600; const top = list.scrollTop; const buf = Math.max(240, vh);
    let a = 0; while (a < rows.length && pos[a + 1] < top - buf) a++;
    let b = a; while (b < rows.length && pos[b] < top + vh + buf) b++;
    if (rows.length <= 60) { a = 0; b = rows.length; } /* small lists: render everything */
    St.win = { a, b, top, vh };
    const cache = St.rowCache || (St.rowCache = new Map()); const used = new Set();
    const frag = document.createDocumentFragment();
    const spTop = document.createElement('div'); spTop.className = 'lyp-spacer'; spTop.style.height = pos[a] + 'px'; frag.appendChild(spTop);
    for (let i = a; i < b; i++) { const n = rows[i]; const key = n.kind + ':' + n.id; let el = cache.get(key); if (!el) { el = document.createElement('div'); cache.set(key, el); } used.add(key); rowEl(n, sel, act, el); frag.appendChild(el); }
    const spBot = document.createElement('div'); spBot.className = 'lyp-spacer'; spBot.style.height = Math.max(0, total - pos[b]) + 'px'; frag.appendChild(spBot);
    if (full) { const live = new Set(rows.map(r => r.kind + ':' + r.id)); for (const k of [...cache.keys()]) if (!live.has(k)) cache.delete(k); if (St.thumbs) { const ids = new Set(d.layers.map(l => l.id)); for (const id of [...St.thumbs.keys()]) if (!ids.has(id)) St.thumbs.delete(id); } }
    list.replaceChildren(frag);
    list.scrollTop = top;
    /* measure real row heights once per layout class; re-render if the estimate was off */
    if (hs.est && b > a) {
      let lh = 0, oh = 0; for (let i = a; i < b; i++) { const h = list.children[i - a + 1].getBoundingClientRect().height; if (!h) continue; if (rows[i].kind === 'layer') lh = lh || h; else oh = oh || h; if (lh && oh) break; }
      if (lh || oh) { St.measured = { cls: hs.cls, layer: lh || hs.layer, other: oh || hs.other }; if (Math.abs((lh || hs.layer) - hs.layer) > 0.5 || Math.abs((oh || hs.other) - hs.other) > 0.5) renderWindow(false); }
    }
  }
  /* scroll the list so that a node is visible (works for rows outside the rendered window) */
  function scrollToNode(n, block) {
    const list = $('#layer-list'); if (!list || !St.rows) return; const i = St.rows.indexOf(n); if (i < 0) return;
    const hs = rowHeights(list); const y = rowTop(St.rows, i, hs), h = n.kind === 'layer' ? hs.layer : hs.other; const vh = list.clientHeight || 600;
    if (block === 'center') list.scrollTop = Math.max(0, y - vh / 2 + h / 2);
    else if (y < list.scrollTop) list.scrollTop = y; else if (y + h > list.scrollTop + vh) list.scrollTop = y + h - vh;
    renderWindow(false);
  }
  let _scrollRaf = 0;
  function onListScroll() {
    if (_scrollRaf) return;
    _scrollRaf = requestAnimationFrame(() => {
      _scrollRaf = 0; const w = St.win; const list = $('#layer-list'); if (!w || !St.rows || !list) return;
      if ((St.rows.length > 60) && (Math.abs(list.scrollTop - w.top) > Math.max(120, w.vh * .5) || list.clientHeight !== w.vh)) renderWindow(false);
    });
  }
  /* coalesce bursts of Bus events (layers + history + doc fire back to back) into ONE render per frame */
  let _renderRaf = 0;
  function scheduleRender() {
    /* the document-side bookkeeping (default layer group, ordering, active container) stays synchronous so
       callers that act right after an event see a consistent model; only the DOM rebuild is deferred */
    if (doc()) { try { syncActiveContainer(); normalize(); revealActive(); } catch (e) { /* render() will report */ } }
    if (_renderRaf) return; _renderRaf = requestAnimationFrame(() => { _renderRaf = 0; render(); });
  }
  function ancestorsHidden(n) { if (n.kind === 'obj') { const L = G()[n.l.layerId]; return (L && L.visible === false) || groupChain(n.l).some(g => G()[g].visible === false); } if (n.kind === 'group') { const lid = layerOfGroup(n.id); const L = G()[lid]; return (L && L.visible === false) || groupParentChain(n.id).some(g => G()[g].visible === false); } return false; }
  function ancestorsLocked(n) { if (n.kind === 'obj') { const L = G()[n.l.layerId]; return (L && L.locked) || groupChain(n.l).some(g => G()[g].locked); } if (n.kind === 'group') { const lid = layerOfGroup(n.id); const L = G()[lid]; return (L && L.locked) || groupParentChain(n.id).some(g => G()[g].locked); } return false; }
  function rowEl(n, sel, act, reuse) {
    const el = reuse || document.createElement('div');
    if (el._bound && el._boundNode && el._boundNode.kind === n.kind && el._boundNode.id === n.id) { el._boundNode = n; }
    const isObj = n.kind === 'obj'; const g = n.g, l = n.l;
    const vis = isObj ? l.visible !== false : g.visible !== false;
    const lock = isObj ? !!l.locked : !!g.locked;
    const objs = objsOf(n);
    const hasSel = isObj ? sel.has(l.id) : objs.some(o => sel.has(o.id));
    const allSel = !isObj && objs.length > 0 && objs.every(o => sel.has(o.id));
    const isAct = isObj ? act === l : (St.cur && St.cur.kind === n.kind && St.cur.id === n.id) || St.selL.has(n.id);
    const isCurL = n.kind === 'layer' && doc().activeLayerId === n.id;
    const inhH = ancestorsHidden(n), inhL = ancestorsLocked(n);
    el.className = (isObj ? 'layer lyp-obj' : 'lyp-row lyp-' + n.kind) + (isAct ? ' active' : '') + (hasSel ? ' selected' : '') + (!vis ? ' hidden-l' : '') + (lock ? ' locked-l' : '') + (isCurL ? ' current' : '') + (inhH ? ' inh-hidden' : '') + (inhL ? ' inh-locked' : '');
    el.dataset.id = n.id; el.dataset.kind = n.kind;
    el.style.setProperty('--depth', n.depth);
    const color = colorOfNode(n);
    const expandable = !isObj; const open = expandable && isExpanded(n);
    const sub = [];
    if (isObj) { sub.push(TYPE_NAMES[l.type] || l.type); if (Math.round(l.opacity * 100) !== 100) sub.push(Math.round(l.opacity * 100) + '%'); if (typeof l.blend === 'string' && l.blend !== 'source-over') sub.push(blendName(l.blend)); if (l.mask) sub.push('mask'); if (l.clipped) sub.push('<span class="clip">clip</span>'); if (l.effects) sub.push('<span class="fx">fx</span>'); }
    else { sub.push(objs.length + (objs.length === 1 ? ' object' : ' objects')); if (g.livePaint) sub.push('Live Paint'); if (g.opacity != null && Math.round(g.opacity * 100) !== 100) sub.push(Math.round(g.opacity * 100) + '%'); if (g.blend && g.blend !== 'source-over') sub.push(blendName(g.blend)); if (n.kind === 'layer' && g.print === false) sub.push('no print'); }
    el.innerHTML = `
      <button class="lyp-eye" data-tip="${vis ? 'Hide' : 'Show'} (Alt: others)" ${inhH ? 'disabled' : ''}><svg class="ic"><use href="#${vis ? 'i-eye' : 'i-eye-off'}"/></svg></button>
      <button class="lyp-lock ${lock ? 'on' : ''}" data-tip="${lock ? 'Unlock' : 'Lock'} (Alt: others)" ${inhL ? 'disabled' : ''}><svg class="ic"><use href="#${lock ? 'i-lock' : 'i-unlock'}"/></svg></button>
      <span class="lyp-bar" style="background:${color}"></span>
      <span class="lyp-indent"></span>
      <button class="lyp-tri${expandable ? '' : ' none'}${open ? ' open' : ''}" data-tip="${open ? 'Collapse' : 'Expand'}">▸</button>
      <div class="thumb"></div>
      <div class="meta"><div class="nm"></div><div class="sub">${sub.join('<i>·</i>')}</div></div>
      <button class="lyp-target${hasSel ? ' on' : ''}" data-tip="${isObj ? 'Select object' : 'Select everything in this ' + n.kind}">${allSel || (isObj && hasSel) ? '◉' : hasSel ? '◐' : '◎'}</button>
      <span class="lyp-chip" style="background:${hasSel ? color : 'transparent'};border-color:${hasSel ? color : 'transparent'}"></span>
      <button class="lyp-more" data-tip="Options">⋯</button>`;
    el.querySelector('.nm').textContent = isObj ? l.name : (g.name || (n.kind === 'layer' ? 'Layer' : 'Group'));
    const th = el.querySelector('.thumb');
    if (isObj) {
      const tc = St.thumbs || (St.thumbs = new Map()); let cv = tc.get(l.id); if (!cv) { cv = document.createElement('canvas'); cv.width = 32; cv.height = 32; tc.set(l.id, cv); }
      drawThumb(cv, l); th.appendChild(cv);
      if (l.type !== 'raster') { const v = document.createElement('div'); v.className = 'vicon'; v.textContent = l.type === 'text' ? 'T' : l.type === 'vector' ? '✎' : '★'; th.appendChild(v); }
    } else th.innerHTML = `<svg class="ic" style="color:${n.kind === 'layer' ? color : '#8fa8c8'}"><use href="#${n.kind === 'layer' ? 'i-layers' : 'i-group'}"/></svg>`;
    if (!$('#i-layers')) th.innerHTML = isObj ? th.innerHTML : (n.kind === 'layer' ? `<span style="font-size:14px;color:${color}">▤</span>` : `<svg class="ic" style="color:#8fa8c8"><use href="#i-group"/></svg>`);
    if (!el._bound) { bindRow(el, n); el._bound = true; }
    el._boundNode = n;
    return el;
  }
  function bindRow(el, n0) {
    /* handlers read the CURRENT node for this row (rows are reused across renders) */
    const N = () => el._boundNode || n0;
    el.addEventListener('click', e => { const n = N();
      const t = e.target;
      if (t.closest('.lyp-eye')) { toggleVisible(n, e.altKey); return; }
      if (t.closest('.lyp-lock')) { toggleLock(n, e.altKey); return; }
      if (t.closest('.lyp-tri')) { toggleExpand(n); return; }
      if (t.closest('.lyp-target')) { selectNode(n, e.shiftKey || e.ctrlKey || e.metaKey); return; }
      if (t.closest('.lyp-more')) { const r = t.closest('.lyp-more').getBoundingClientRect(); menuFor(n, r.left, r.bottom); return; }
      if (t.closest('input.rename')) return;
      /* rows are re-rendered on click, so the browser never pairs two clicks into a dblclick — detect it here */
      const key = n.kind + ':' + n.id, now = Date.now();
      if (St.lastClick && St.lastClick.key === key && now - St.lastClick.t < 420 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        St.lastClick = null;
        const fresh = rowDom(n) || el;
        if (t.closest('.nm') || n.kind === 'obj') startRename(fresh, n); else optionsDialog(n);
        return;
      }
      St.lastClick = { key, t: now };
      onRowClick(n, e);
    });
    el.addEventListener('dblclick', e => { const n = N(); if (e.target.closest('button,input')) return; if (!document.querySelector('#layer-list input.rename')) { if (e.target.closest('.nm') || n.kind === 'obj') startRename(rowDom(n) || el, n); else optionsDialog(n); } });
    el.addEventListener('contextmenu', e => { const n = N(); e.preventDefault(); menuFor(n, e.clientX, e.clientY); });
    el.addEventListener('pointerdown', e => { const n = N(); if (e.button !== 0 || e.target.closest('button,input')) return; startDrag(e, n, el); });
  }
  function rowDom(n) { return $(`#layer-list [data-kind="${n.kind}"][data-id="${n.id}"]`); }

  /* ================================================================
     selection / current
     ================================================================ */
  const setSel = (ids, activeId) => { if (S() && S().setSel) S().setSel(ids, activeId); else { doc().selIds = ids; if (activeId != null) doc().active = P().layerIndex(activeId); P().Bus.emit('layers'); P().requestRender(); } };
  function onRowClick(n, e) {
    const d = doc(); const multi = e.ctrlKey || e.metaKey;
    if (n.kind === 'obj') {
      const ids = (d.selIds || []).slice();
      if (e.shiftKey && St.lastObjClick != null) {
        const objRows = St.rows.filter(r => r.kind === 'obj').map(r => r.id);
        const a = objRows.indexOf(St.lastObjClick), b = objRows.indexOf(n.id);
        if (a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; const range = objRows.slice(lo, hi + 1); setSel([...new Set([...ids, ...range])], n.id); }
        else setSel([n.id], n.id);
      } else if (multi) { const i = ids.indexOf(n.id); if (i >= 0) { ids.splice(i, 1); setSel(ids, ids[ids.length - 1]); } else setSel([...ids, n.id], n.id); }
      else setSel([n.id], n.id);
      St.lastObjClick = n.id; St.cur = { kind: 'obj', id: n.id }; St.selL.clear();
      d.activeLayerId = n.l.layerId;
      if (U() && U().renderProps) U().renderProps();
      P().Bus.emit('active-layer');
    } else if (n.kind === 'layer') {
      if (multi) { St.selL.has(n.id) ? St.selL.delete(n.id) : St.selL.add(n.id); if (St.cur && St.cur.kind === 'layer') St.selL.add(St.cur.id); }
      else St.selL.clear();
      St.cur = { kind: 'layer', id: n.id }; d.activeLayerId = n.id;
      /* the top object of the layer becomes the active (target) object so tools paint into this layer */
      const objs = objsOfLayer(n.id); if (objs.length) { d.active = P().layerIndex(objs[objs.length - 1].id); if (U() && U().renderProps) U().renderProps(); P().Bus.emit('active-layer'); }
      render();
    } else { /* group → select its members */
      const ids = objsOf(n).map(o => o.id);
      St.cur = { kind: 'group', id: n.id }; St.selL.clear();
      if (ids.length) setSel(multi ? [...new Set([...(d.selIds || []), ...ids])] : ids, ids[ids.length - 1]); else render();
    }
  }
  function selectNode(n, add) {
    const ids = objsOf(n).filter(o => !o.locked).map(o => o.id);
    if (!ids.length) { toast('Nothing selectable in this ' + n.kind, 'err'); return; }
    const cur = add ? (doc().selIds || []) : [];
    const all = ids.every(id => cur.includes(id));
    setSel(all && add ? cur.filter(id => !ids.includes(id)) : [...new Set([...cur, ...ids])], ids[ids.length - 1]);
    if (n.kind !== 'obj') St.cur = { kind: n.kind, id: n.id };
    if (T() && T().active !== 'move' && n.kind !== 'obj' && !/^(direct|groupselect)$/.test(T().active)) T().setActive('move');
  }
  function toggleExpand(n) {
    if (n.kind === 'layer') St.collapsedL.has(n.id) ? St.collapsedL.delete(n.id) : St.collapsedL.add(n.id);
    else St.expandedG.has(n.id) ? St.expandedG.delete(n.id) : St.expandedG.add(n.id);
    saveExpand(); render();
  }
  function setExpandAll(open) { St.tree.forEach(walk); function walk(n) { if (n.kind === 'layer') { open ? St.collapsedL.delete(n.id) : St.collapsedL.add(n.id); } else if (n.kind === 'group') { open ? St.expandedG.add(n.id) : St.expandedG.delete(n.id); } (n.children || []).forEach(walk); } saveExpand(); render(); }

  /* ================================================================
     visibility / lock (containers propagate to their objects, remembering per-object state)
     ================================================================ */
  function setVisible(n, v) {
    if (n.kind === 'obj') { n.l.visible = v; P().invalidateLayer && P().invalidateLayer(n.l); return; }
    const g = n.g, objs = objsOf(n);
    if (!v) { g.hiddenIds = objs.filter(o => o.visible === false).map(o => o.id); objs.forEach(o => { o.visible = false; }); g.visible = false; }
    else {
      const h = new Set(g.hiddenIds || []); objs.forEach(o => { o.visible = !h.has(o.id); }); g.hiddenIds = null; g.visible = true;
      /* nested containers that were hidden on their own stay hidden */
      Object.values(G()).forEach(sg => { if (sg !== g && !isLayerG(sg) && sg.visible === false) objsOfGroup(sg.id).forEach(o => { if (objs.includes(o)) o.visible = false; }); });
    }
  }
  function toggleVisible(n, others) {
    const d = doc();
    if (others && n.kind !== 'obj') {
      const sibs = (n.kind === 'layer' ? St.tree : (findNode(n.kind, n.id).parent || { children: [] }).children).filter(x => x !== n && x.kind !== 'obj' && !(x.kind === n.kind && x.id === n.id));
      const allHidden = sibs.length && sibs.every(x => x.g.visible === false);
      sibs.forEach(x => setVisible(x, !!allHidden)); setVisible(n, true);
      History().pushFull(allHidden ? 'Show All' : 'Hide Others');
    } else { const vis = n.kind === 'obj' ? n.l.visible !== false : n.g.visible !== false; setVisible(n, !vis); History().pushFull(vis ? 'Hide' : 'Show'); }
    d.layers.forEach(l => P().invalidateLayer && P().invalidateLayer(l));
    P().markDirty(); render(); P().requestRender();
  }
  function setLocked(n, v) {
    if (n.kind === 'obj') { n.l.locked = v; return; }
    const g = n.g, objs = objsOf(n);
    if (v) { g.lockedIds = objs.filter(o => o.locked).map(o => o.id); objs.forEach(o => { o.locked = true; }); g.locked = true; }
    else { const h = new Set(g.lockedIds || []); objs.forEach(o => { o.locked = h.has(o.id); }); g.lockedIds = null; g.locked = false; Object.values(G()).forEach(sg => { if (sg !== g && !isLayerG(sg) && sg.locked) objsOfGroup(sg.id).forEach(o => { if (objs.includes(o)) o.locked = true; }); }); }
  }
  function toggleLock(n, others) {
    const d = doc();
    if (others && n.kind !== 'obj') {
      const sibs = (n.kind === 'layer' ? St.tree : (findNode(n.kind, n.id).parent || { children: [] }).children).filter(x => x.kind !== 'obj' && !(x.kind === n.kind && x.id === n.id));
      const allLocked = sibs.length && sibs.every(x => x.g.locked);
      sibs.forEach(x => setLocked(x, !allLocked)); setLocked(n, false);
      History().pushFull(allLocked ? 'Unlock All' : 'Lock Others');
    } else { const lk = n.kind === 'obj' ? !!n.l.locked : !!n.g.locked; setLocked(n, !lk); History().pushFull(lk ? 'Unlock' : 'Lock'); }
    /* locked objects drop out of the selection */
    const sel = (d.selIds || []).filter(id => { const l = d.layers.find(x => x.id === id); return l && !l.locked; });
    if (sel.length !== (d.selIds || []).length) setSel(sel, sel[sel.length - 1]); else render();
    P().requestRender();
  }

  /* ================================================================
     structural operations
     ================================================================ */
  function finish(label) { normalize(); History().pushFull(label); P().markDirty(); P().Bus.emit('layers'); if (S() && S().refresh) S().refresh(); else render(); P().requestRender(); }
  function addLayer(opts = {}) {
    const d = doc(); if (!d) return null;
    const cur = activeLayerG(); const g = newLayerG(opts.name, opts);
    /* above the current layer */
    if (cur) { const ls = layersSorted().filter(x => x !== g); const at = ls.indexOf(cur) + 1; ls.splice(at, 0, g); ls.forEach((x, i) => x.order = i); }
    d.activeLayerId = g.id; St.cur = { kind: 'layer', id: g.id }; St.selL.clear(); St.collapsedL.delete(g.id);
    finish('New Layer'); toast(`${g.name} added`, 'ok');
    return g;
  }
  function addSublayer(parentNode) {
    const d = doc(); if (!d) return null;
    if (parentNode === undefined) parentNode = curContainerNode();
    const id = 'g' + uid();
    const layerId = parentNode ? (parentNode.kind === 'layer' ? parentNode.id : layerOfGroup(parentNode.id)) : activeLayerG().id;
    const parent = parentNode && parentNode.kind === 'group' ? parentNode.id : null;
    const n = Object.values(G()).filter(x => !isLayerG(x)).length + 1;
    G()[id] = { id, name: 'Sublayer ' + n, sub: true, layerId, parent, visible: true, opacity: 1 };
    St.expandedG.add(id); if (parent) St.expandedG.add(parent); St.collapsedL.delete(layerId);
    St.cur = { kind: 'group', id };
    finish('New Sublayer'); return G()[id];
  }
  function deleteNodes(nodes) {
    const d = doc(); if (!d || !nodes.length) return;
    const objs = new Set(); nodes.forEach(n => objsOf(n).forEach(o => objs.add(o)));
    if (objs.size && objs.size >= d.layers.length) { toast('The document must keep at least one object', 'err'); return; }
    const layersToDrop = nodes.filter(n => n.kind === 'layer');
    if (layersToDrop.length && layersToDrop.length >= layersSorted().length) { toast('The document must keep at least one layer', 'err'); return; }
    const act = P().activeLayer();
    d.layers = d.layers.filter(l => !objs.has(l));
    nodes.forEach(n => { if (n.kind !== 'obj') { /* drop the container and everything nested in it */ Object.values(G()).forEach(g => { if (g.id === n.id || (n.kind === 'group' && groupParentChain(g.id).includes(n.id)) || (n.kind === 'layer' && (g.layerId === n.id && !objsOfGroup(g.id).length))) delete G()[g.id]; }); } });
    d.selIds = (d.selIds || []).filter(id => d.layers.some(l => l.id === id));
    d.active = Math.max(0, Math.min(d.layers.length - 1, act && d.layers.includes(act) ? d.layers.indexOf(act) : d.active - 1));
    if (!G()[d.activeLayerId]) d.activeLayerId = null;
    St.cur = null; St.selL.clear();
    finish('Delete'); toast('Deleted', 'ok');
  }
  function cloneObj(l) {
    if (S() && S().cloneLayer) { const nl = S().cloneLayer(l); if (nl) { nl.name = l.name; nl.locked = l.locked; } return nl; }
    return null;
  }
  function duplicateNodes(nodes) {
    const d = doc(); if (!d || !nodes.length) return;
    const made = []; const GG = G();
    nodes.forEach(n => {
      if (n.kind === 'layer') {
        const g = n.g; const ng = newLayerG(g.name + ' copy', { color: g.color, visible: g.visible, locked: g.locked, opacity: g.opacity, blend: g.blend, print: g.print });
        const ls = layersSorted().filter(x => x !== ng); ls.splice(ls.indexOf(g) + 1, 0, ng); ls.forEach((x, i) => x.order = i);
        const map = new Map();
        const objs = objsOfLayer(g.id); const top = objs.length ? P().layerIndex(objs[objs.length - 1].id) + 1 : d.layers.length;
        const copies = objs.map(o => { const c = cloneObj(o); if (!c) return null; c.layerId = ng.id; const ch = groupChain(o); c.groupId = ch.length ? mapGroup(ch[ch.length - 1], map, ng.id) : null; return c; }).filter(Boolean);
        d.layers.splice(top, 0, ...copies); made.push(...copies.map(c => c.id)); d.activeLayerId = ng.id; St.cur = { kind: 'layer', id: ng.id };
      } else if (n.kind === 'group') {
        const map = new Map(); const objs = objsOf(n); const top = objs.length ? P().layerIndex(objs[objs.length - 1].id) + 1 : d.layers.length;
        const lid = layerOfGroup(n.id);
        const copies = objs.map(o => { const c = cloneObj(o); if (!c) return null; c.layerId = lid; const ch = groupChain(o); c.groupId = mapGroup(ch[ch.length - 1], map, lid, n.id); return c; }).filter(Boolean);
        d.layers.splice(top, 0, ...copies); made.push(...copies.map(c => c.id));
        const ngid = map.get(n.id); if (ngid) { St.cur = { kind: 'group', id: ngid }; St.expandedG.add(ngid); }
      } else {
        const c = cloneObj(n.l); if (!c) return; c.layerId = n.l.layerId; c.groupId = n.l.groupId;
        d.layers.splice(P().layerIndex(n.l.id) + 1, 0, c); made.push(c.id);
      }
    });
    /* copy a group chain, re-creating groups up to (and including) `stopAt` (or the root) */
    function mapGroup(gid, map, layerId, stopAt) {
      if (!gid || !GG[gid]) return null;
      if (map.has(gid)) return map.get(gid);
      const src = GG[gid]; const nid = 'g' + uid();
      map.set(gid, nid);
      const parent = gid === stopAt ? (src.parent || null) : mapGroup(src.parent, map, layerId, stopAt);
      GG[nid] = Object.assign(JSON.parse(JSON.stringify(src)), { id: nid, name: (src.name || 'Group') + (gid === stopAt ? ' copy' : ''), parent, layerId: src.layerId ? layerId : undefined, livePaint: src.livePaint ? JSON.parse(JSON.stringify(src.livePaint)) : undefined });
      if (GG[nid].layerId === undefined) delete GG[nid].layerId; if (GG[nid].livePaint === undefined) delete GG[nid].livePaint;
      return nid;
    }
    made.forEach(id => { const l = d.layers.find(x => x.id === id); if (l) P().invalidateLayer && P().invalidateLayer(l); });
    if (made.length) { d.selIds = nodes.some(n => n.kind === 'obj') ? made : []; d.active = P().layerIndex(made[made.length - 1]); }
    finish('Duplicate');
  }
  /* move nodes (objects / groups) into a container at a z position */
  function moveNodes(nodes, target) { /* target: {layerId, groupId, index} — index = insertion index in Doc.layers before removal */
    const d = doc(); if (!d) return false;
    nodes = nodes.filter(n => n.kind !== 'layer');
    /* drop nodes nested in other moving nodes */
    nodes = nodes.filter(n => !nodes.some(m => m !== n && m.kind === 'group' && (n.kind === 'obj' ? groupChain(n.l).includes(m.id) : groupParentChain(n.id).includes(m.id))));
    if (!nodes.length) return false;
    /* cannot move a group into itself */
    if (target.groupId && nodes.some(n => n.kind === 'group' && (n.id === target.groupId || groupParentChain(target.groupId).includes(n.id)))) { toast('Cannot move a group into itself', 'err'); return false; }
    const moving = []; nodes.forEach(n => objsOf(n).forEach(o => { if (!moving.includes(o)) moving.push(o); }));
    moving.sort((a, b) => d.layers.indexOf(a) - d.layers.indexOf(b));
    let idx = target.index;
    moving.forEach(o => { if (d.layers.indexOf(o) < target.index) idx--; });
    const act = P().activeLayer();
    d.layers = d.layers.filter(l => !moving.includes(l));
    nodes.forEach(n => {
      if (n.kind === 'obj') { n.l.groupId = target.groupId || null; n.l.layerId = target.layerId; }
      else { n.g.parent = target.groupId || null; if (n.g.layerId) n.g.layerId = target.layerId; objsOf(n).forEach(o => { o.layerId = target.layerId; }); Object.values(G()).forEach(sg => { if (sg.layerId && !isLayerG(sg) && groupParentChain(sg.id).includes(n.id)) sg.layerId = target.layerId; }); }
    });
    idx = Math.max(0, Math.min(d.layers.length, idx));
    d.layers.splice(idx, 0, ...moving);
    d.active = Math.max(0, d.layers.indexOf(act));
    return true;
  }
  /* insertion index for "top of container" */
  function topIndexOf(n) {
    const d = doc(); const objs = objsOf(n);
    if (objs.length) return P().layerIndex(objs[objs.length - 1].id) + 1;
    const lid = n.kind === 'layer' ? n.id : layerOfGroup(n.id); const ord = (G()[lid] || {}).order || 0;
    const order = new Map(layersSorted().map((g, i) => [g.id, i]));
    const i = d.layers.findIndex(l => (order.get(l.layerId) || 0) > ord);
    return i < 0 ? d.layers.length : i;
  }
  function containerOf(n) { /* {layerId, groupId} the node lives in */
    if (n.kind === 'obj') return { layerId: n.l.layerId, groupId: n.l.groupId || null };
    if (n.kind === 'group') return { layerId: layerOfGroup(n.id), groupId: n.g.parent || null };
    return { layerId: n.id, groupId: null };
  }
  function dropTargetFor(nodes, tn, pos) {
    /* returns {layerId, groupId, index} or null */
    if (!tn) return null;
    const layerDrag = nodes.some(n => n.kind === 'layer');
    if (layerDrag) return tn.kind === 'layer' && pos !== 'into' ? { layerReorder: true, ref: tn, pos } : null;
    if (nodes.some(n => n.kind === tn.kind && n.id === tn.id)) return null;
    if (tn.kind === 'obj' && pos === 'into') pos = 'after';
    if (tn.kind === 'layer' && pos !== 'into') pos = 'into';
    if (pos === 'into' || (pos === 'after' && tn.kind === 'group' && isExpanded(tn) && tn.children.length)) {
      return { layerId: tn.kind === 'layer' ? tn.id : layerOfGroup(tn.id), groupId: tn.kind === 'group' ? tn.id : null, index: topIndexOf(tn) };
    }
    const c = containerOf(tn); const objs = objsOf(tn);
    if (!objs.length) return { layerId: c.layerId, groupId: c.groupId, index: topIndexOf(tn) };
    const index = pos === 'before' ? P().layerIndex(objs[objs.length - 1].id) + 1 : P().layerIndex(objs[0].id);
    return { layerId: c.layerId, groupId: c.groupId, index };
  }
  function reorderLayer(g, ref, pos) {
    const top = layersSorted().reverse().filter(x => x !== g); const at = top.indexOf(ref); top.splice(pos === 'before' ? at : at + 1, 0, g);
    top.reverse().forEach((x, i) => x.order = i);
  }
  function moveSelectionToLayer(layerId) {
    const d = doc(); const sel = (S() && S().selLayers ? S().selLayers() : []).filter(l => !l.locked);
    if (!sel.length) return toast('Select objects first', 'err');
    const nodes = collapseSelection(sel.map(l => l.id));
    const ln = findNode('layer', layerId); if (!ln) return;
    if (moveNodes(nodes, { layerId, groupId: null, index: topIndexOf(ln) })) { d.activeLayerId = layerId; St.collapsedL.delete(layerId); finish('Move to Layer'); toast(`Moved to ${ln.g.name}`, 'ok'); }
  }
  /* selected object ids → nodes, whole groups collapsed into group nodes */
  function collapseSelection(ids) {
    const set = new Set(ids); const out = []; const seenG = new Set();
    const whole = gid => { const objs = objsOfGroup(gid); return objs.length && objs.every(o => set.has(o.id)); };
    doc().layers.forEach(l => {
      if (!set.has(l.id)) return;
      const ch = groupChain(l); let top = null;
      for (const g of ch) { if (whole(g)) { top = g; break; } }
      if (top) { if (!seenG.has(top)) { seenG.add(top); out.push({ kind: 'group', id: top, g: G()[top] }); } }
      else out.push({ kind: 'obj', id: l.id, l });
    });
    return out;
  }
  function collectInNewLayer() {
    const sel = (S() && S().selLayers ? S().selLayers() : []).filter(l => !l.locked);
    if (!sel.length) return toast('Select objects first', 'err');
    const g = newLayerG(null, {}); const cur = activeLayerG(); const ls = layersSorted().filter(x => x !== g); ls.splice(ls.indexOf(cur) + 1, 0, g); ls.forEach((x, i) => x.order = i);
    const nodes = collapseSelection(sel.map(l => l.id));
    moveNodes(nodes, { layerId: g.id, groupId: null, index: doc().layers.length });
    doc().activeLayerId = g.id; St.cur = { kind: 'layer', id: g.id };
    finish('Collect in New Layer'); toast(`${g.name} created from the selection`, 'ok');
  }
  function releaseToLayers(n) {
    const objs = objsOf(n); if (objs.length < 2) return toast('Nothing to release', 'err');
    const base = n.kind === 'layer' ? n.g : G()[layerOfGroup(n.id)];
    let after = base;
    objs.forEach(o => {
      const g = newLayerG(o.name, { color: PALETTE[Object.keys(G()).length % PALETTE.length] });
      const ls = layersSorted().filter(x => x !== g); ls.splice(ls.indexOf(after) + 1, 0, g); ls.forEach((x, i) => x.order = i); after = g;
      o.layerId = g.id; o.groupId = null;
    });
    if (n.kind === 'group') delete G()[n.id];
    finish('Release to Layers'); toast(`${objs.length} layers created`, 'ok');
  }
  function mergeLayers(ids, intoId) {
    const d = doc(); const into = G()[intoId]; if (!into) return;
    const others = ids.filter(id => id !== intoId && G()[id]); if (!others.length) return toast('Select two or more layers (Ctrl-click) to merge', 'err');
    d.layers.forEach(l => { if (others.includes(l.layerId)) l.layerId = intoId; });
    Object.values(G()).forEach(g => { if (g.layerId && others.includes(g.layerId)) g.layerId = intoId; });
    others.forEach(id => delete G()[id]);
    d.activeLayerId = intoId; St.selL.clear(); St.cur = { kind: 'layer', id: intoId };
    finish('Merge Layers'); toast(`Merged into ${into.name}`, 'ok');
  }
  function flattenArtwork() {
    const ls = layersSorted(); if (ls.length < 2) return toast('Only one layer', 'err');
    mergeLayers(ls.map(g => g.id), ls[ls.length - 1].id);
  }
  function renameNode(n, name) { name = (name || '').trim(); if (!name) return; if (n.kind === 'obj') n.l.name = name; else n.g.name = name; finish('Rename'); }
  function startRename(el, n) {
    const nm = el.querySelector('.nm'); if (!nm) return;
    const inp = document.createElement('input'); inp.className = 'rename'; inp.value = n.kind === 'obj' ? n.l.name : (n.g.name || '');
    nm.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = ok => { if (done) return; done = true; if (ok && inp.value.trim()) renameNode(n, inp.value); else render(); };
    inp.onblur = () => fin(true);
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); };
    inp.onpointerdown = e => e.stopPropagation();
  }
  function setProp(n, k, v, label) {
    const targets = targetsForAdjust(n);
    targets.forEach(t => { if (t.kind === 'obj') { t.l[k] = v; P().invalidateLayer && P().invalidateLayer(t.l); } else t.g[k] = v; });
    P().markDirty(); History().pushFull(label); render(); P().requestRender(); P().Bus.emit('props');
  }
  /* which items do the Blend / Opacity controls edit? */
  function targetsForAdjust() {
    const d = doc(); if (!d) return [];
    if (St.cur && St.cur.kind !== 'obj' && G()[St.cur.id]) { const set = [St.cur.id, ...St.selL]; return [...new Set(set)].filter(id => G()[id]).map(id => ({ kind: isLayerG(G()[id]) ? 'layer' : 'group', id, g: G()[id] })); }
    const sel = (d.selIds || []).map(id => d.layers.find(l => l.id === id)).filter(Boolean);
    if (sel.length) return sel.map(l => ({ kind: 'obj', id: l.id, l }));
    const al = P().activeLayer(); return al ? [{ kind: 'obj', id: al.id, l: al }] : [];
  }
  function syncAdjust() {
    const b = $('#layer-blend'), o = $('#layer-opacity'), ov = $('#layer-opacity-v'), lab = $('#lyp-adjust-for');
    if (!b || !o) return;
    const ts = targetsForAdjust(); const t = ts[0];
    const op = t ? (t.kind === 'obj' ? t.l.opacity : (t.g.opacity == null ? 1 : t.g.opacity)) : 1;
    const bl = t ? (t.kind === 'obj' ? (typeof t.l.blend === 'string' ? t.l.blend : 'source-over') : (t.g.blend || 'source-over')) : 'source-over';
    b.value = bl; o.value = Math.round(op * 100); if (ov) ov.textContent = Math.round(op * 100) + '%';
    if (lab) lab.textContent = !t ? '' : ts.length > 1 ? `${ts.length} items` : t.kind === 'obj' ? t.l.name : (t.g.name || t.kind);
    b.disabled = o.disabled = !t;
  }

  /* ================================================================
     drag & drop
     ================================================================ */
  function dragSetFor(n) {
    const d = doc(); const sel = d.selIds || [];
    if (n.kind === 'obj' && sel.includes(n.id) && sel.length > 1) return collapseSelection(sel);
    if (n.kind === 'layer' && St.selL.size > 1 && St.selL.has(n.id)) return [...St.selL].map(id => findNode('layer', id)).filter(Boolean);
    return [n];
  }
  function startDrag(e, n, el) {
    const list = $('#layer-list'); const touch = e.pointerType === 'touch';
    const start = { x: e.clientX, y: e.clientY }; let active = false, lpTimer = null, ghost = null, lastTarget = null;
    const nodes = dragSetFor(n);
    const label = nodes.length > 1 ? `${nodes.length} items` : (n.kind === 'obj' ? n.l.name : (n.g.name || n.kind));
    const clearMarks = () => $$('#layer-list .drop-top,#layer-list .drop-bottom,#layer-list .drop-into').forEach(r => r.classList.remove('drop-top', 'drop-bottom', 'drop-into'));
    const begin = () => {
      active = true; list.classList.add('dragging'); el.classList.add('drag-src');
      ghost = document.createElement('div'); ghost.id = 'lyp-ghost'; ghost.textContent = label; document.body.appendChild(ghost);
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    };
    const onMove = ev => {
      if (!active) { if (touch) return; if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return; begin(); }
      ev.preventDefault();
      ghost.style.left = (ev.clientX + 12) + 'px'; ghost.style.top = (ev.clientY + 10) + 'px';
      const lr = list.getBoundingClientRect();
      if (ev.clientY < lr.top + 24) list.scrollTop -= 8; else if (ev.clientY > lr.bottom - 24) list.scrollTop += 8;
      ghost.style.display = 'none';
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      ghost.style.display = '';
      const row = under && under.closest && under.closest('#layer-list [data-kind]');
      clearMarks(); St.drop = null;
      if (!row) return;
      const tn = St.rows.find(r => r.kind === row.dataset.kind && String(r.id) === row.dataset.id); if (!tn) return;
      const rb = row.getBoundingClientRect(); const f = (ev.clientY - rb.top) / rb.height;
      let pos = f < 0.3 ? 'before' : f > 0.7 ? 'after' : 'into';
      if (tn.kind === 'obj') pos = f < 0.5 ? 'before' : 'after';
      const t = dropTargetFor(nodes, tn, pos);
      if (!t) return;
      St.drop = { t, tn, pos };
      if (t.layerReorder) row.classList.add(pos === 'before' ? 'drop-top' : 'drop-bottom');
      else if (tn.kind === 'layer' || (pos === 'into') || (pos === 'after' && tn.kind === 'group' && isExpanded(tn) && tn.children.length)) row.classList.add('drop-into');
      else row.classList.add(pos === 'before' ? 'drop-top' : 'drop-bottom');
      lastTarget = row;
    };
    const cleanup = () => {
      clearTimeout(lpTimer); document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); document.removeEventListener('pointercancel', onUp);
      list.classList.remove('dragging'); el.classList.remove('drag-src'); clearMarks(); if (ghost) ghost.remove();
      try { el.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    };
    const onUp = () => {
      const drop = St.drop; const was = active; cleanup(); St.drop = null;
      if (!was || !drop) return;
      if (drop.t.layerReorder) { nodes.forEach(nd => reorderLayer(nd.g, drop.t.ref.g, drop.t.pos)); finish('Reorder Layers'); return; }
      if (moveNodes(nodes, drop.t)) { if (drop.tn.kind !== 'obj') { if (drop.tn.kind === 'layer') St.collapsedL.delete(drop.tn.id); else St.expandedG.add(drop.tn.id); } finish('Move'); }
    };
    if (touch) lpTimer = setTimeout(() => { begin(); el.classList.add('lyp-lifted'); }, 420);
    document.addEventListener('pointermove', onMove, { passive: false }); document.addEventListener('pointerup', onUp); document.addEventListener('pointercancel', onUp);
  }

  /* ================================================================
     menus & dialogs
     ================================================================ */
  function menuFor(n, x, y) {
    const d = doc(); const items = [];
    const selObjs = (d.selIds || []).length;
    const layerList = layersSorted().slice().reverse();
    if (n.kind !== 'obj') St.cur = { kind: n.kind, id: n.id };
    items.push(['Rename…', () => { render(); const el = rowDom(n); if (el) startRename(el, n); }]);
    items.push([n.kind === 'obj' ? 'Object Options…' : (n.kind === 'layer' ? 'Layer Options…' : 'Sublayer Options…'), () => optionsDialog(n)]);
    items.push(null);
    items.push(['New Layer', () => addLayer()]);
    items.push(['New Sublayer', () => addSublayer(n.kind === 'obj' ? findNode('layer', n.l.layerId) : n)]);
    items.push([`Duplicate “${n.kind === 'obj' ? n.l.name : n.g.name || n.kind}”`, () => duplicateNodes(n.kind === 'obj' && (d.selIds || []).includes(n.id) && selObjs > 1 ? collapseSelection(d.selIds) : [n])]);
    items.push([`Delete “${n.kind === 'obj' ? n.l.name : n.g.name || n.kind}”`, () => deleteNodes(n.kind === 'obj' && (d.selIds || []).includes(n.id) && selObjs > 1 ? collapseSelection(d.selIds) : (n.kind === 'layer' && St.selL.size > 1 ? [...St.selL].map(id => findNode('layer', id)).filter(Boolean) : [n]))]);
    items.push(null);
    items.push([n.kind === 'obj' ? 'Select Object' : 'Select All in ' + (n.kind === 'layer' ? 'Layer' : 'Group'), () => selectNode(n, false)]);
    if (n.kind !== 'obj') items.push([n.g.locked ? 'Unlock' : 'Lock', () => toggleLock(n, false)]);
    items.push(['Lock Others', () => toggleLock(n.kind === 'obj' ? findNode('layer', n.l.layerId) : n, true)]);
    items.push(['Hide Others', () => toggleVisible(n.kind === 'obj' ? findNode('layer', n.l.layerId) : n, true)]);
    items.push(['Show All / Unlock All', () => { d.layers.forEach(l => { l.visible = true; l.locked = false; }); Object.values(G()).forEach(g => { g.visible = true; g.locked = false; g.hiddenIds = null; g.lockedIds = null; }); finish('Show All'); }]);
    items.push(null);
    if (selObjs) {
      items.push(['Move Selection to Layer ▸', () => { const sub = layerList.map(g => [g.name, () => moveSelectionToLayer(g.id)]); U().popupMenu(x + 20, y + 10, sub); }]);
      items.push(['Collect in New Layer', () => collectInNewLayer()]);
      items.push(['Group Selection  (Ctrl+G)', () => S().Cmd.run('obj.group')]);
      items.push(['Ungroup  (Ctrl+Shift+G)', () => S().Cmd.run('obj.ungroup')]);
    }
    if (n.kind !== 'obj') items.push(['Release to Layers (Sequence)', () => releaseToLayers(n)]);
    if (n.kind === 'layer') items.push(['Merge Selected Layers', () => mergeLayers([n.id, ...St.selL], n.id), St.selL.size < 1 || (St.selL.size === 1 && St.selL.has(n.id))]);
    if (n.kind === 'obj') { items.push(['Merge Down (rasterize)', () => { d.active = P().layerIndex(n.id); P().mergeDown(); }]); items.push(['Layer Effects…', () => U().effectsDialog && U().effectsDialog(n.l)]); items.push([n.l.mask ? 'Delete Layer Mask' : 'Add Layer Mask', () => U().toggleMask && U().toggleMask(n.l)]); items.push([n.l.clipped ? 'Release Clipping Mask' : 'Create Clipping Mask', () => U().toggleClip && U().toggleClip(n.l)]); }
    items.push(null);
    items.push(['Expand All', () => setExpandAll(true)]);
    items.push(['Collapse All', () => setExpandAll(false)]);
    items.push(['Flatten Artwork', () => flattenArtwork()]);
    U().popupMenu(x, y, items);
  }
  function panelMenu(x, y) {
    const d = doc(); if (!d) return;
    const cur = St.cur && St.cur.kind !== 'obj' ? findNode(St.cur.kind, St.cur.id) : findNode('layer', activeLayerG().id);
    const items = [
      ['New Layer', () => addLayer()], ['New Sublayer', () => addSublayer(cur)],
      cur ? [`Duplicate “${cur.g.name}”`, () => duplicateNodes([cur])] : null,
      cur ? [`Delete “${cur.g.name}”`, () => deleteNodes(St.selL.size > 1 ? [...St.selL].map(id => findNode('layer', id)).filter(Boolean) : [cur])] : null,
      cur ? ['Options…', () => optionsDialog(cur)] : null, null,
      ['Collect in New Layer', () => collectInNewLayer(), !(d.selIds || []).length],
      ['Release to Layers (Sequence)', () => cur && releaseToLayers(cur)],
      ['Merge Selected Layers', () => cur && mergeLayers([cur.id, ...St.selL], cur.id), St.selL.size < 1],
      ['Flatten Artwork', () => flattenArtwork()], null,
      ['Locate Object', () => { const al = P().activeLayer(); if (!al) return; St.lastAct = null; revealActive(); render(); const n = findNode('obj', al.id); if (n) scrollToNode(n, 'center'); }],
      ['Expand All', () => setExpandAll(true)], ['Collapse All', () => setExpandAll(false)], null,
      [(St.layout.followTool === false ? '☐' : '☑') + ' Show Properties when switching tools', () => { saveLayout({ followTool: St.layout.followTool === false }); }],
      [St.collapsed ? 'Expand Panel' : 'Collapse Panel', () => setCollapsed(!St.collapsed)],
      [St.float ? 'Dock Panel' : 'Float Panel', () => setFloat(!St.float)],
      ['Reset Panel Layout', () => { resetLayout(); }]
    ].filter(Boolean);
    U().popupMenu(x, y, items);
  }
  function optionsDialog(n) {
    const isObj = n.kind === 'obj'; const o = isObj ? n.l : n.g;
    U().openDialog({
      title: isObj ? 'Object Options' : n.kind === 'layer' ? 'Layer Options' : 'Sublayer Options', cls: 'narrow',
      body(b) {
        const op = Math.round((o.opacity == null ? 1 : o.opacity) * 100);
        const bl = typeof o.blend === 'string' ? o.blend : 'source-over';
        b.innerHTML = `<label class="fld"><span>Name</span><input type="text" id="lo-name"></label>
          ${n.kind === 'layer' ? `<div class="fld"><span>Colour</span><div class="lyp-pal">${PALETTE.map(c => `<button class="lyp-palc${c === o.color ? ' on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}<input type="color" id="lo-color" value="${o.color || PALETTE[0]}" title="Custom colour"></div></div>` : ''}
          <div class="lyp-opts">
            <label class="chk"><input type="checkbox" id="lo-show"> Show</label>
            <label class="chk"><input type="checkbox" id="lo-lock"> Lock</label>
            ${n.kind === 'layer' ? `<label class="chk"><input type="checkbox" id="lo-print"> Print</label>` : ''}
          </div>
          <label class="fld inline"><span>Opacity</span><input type="range" id="lo-op" min="0" max="100" value="${op}"><output id="lo-opv">${op}%</output></label>
          <label class="fld inline"><span>Blend</span><select id="lo-blend">${BLENDS.map(([v, t]) => `<option value="${v}"${v === bl ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
        b.querySelector('#lo-name').value = isObj ? o.name : (o.name || '');
        b.querySelector('#lo-show').checked = o.visible !== false; b.querySelector('#lo-lock').checked = !!o.locked;
        if (b.querySelector('#lo-print')) b.querySelector('#lo-print').checked = o.print !== false;
        b.querySelector('#lo-op').oninput = e => { b.querySelector('#lo-opv').textContent = e.target.value + '%'; };
        $$('.lyp-palc', b).forEach(btn => btn.onclick = () => { $$('.lyp-palc', b).forEach(x => x.classList.remove('on')); btn.classList.add('on'); b.querySelector('#lo-color').value = btn.dataset.c; });
        if (b.querySelector('#lo-color')) b.querySelector('#lo-color').oninput = () => $$('.lyp-palc', b).forEach(x => x.classList.remove('on'));
      },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => { if (typeof c === 'function') c(); } }, {
        label: 'OK', primary: true, onClick: c => {
          const b = document; const name = $('#lo-name', b).value.trim();
          if (name) { if (isObj) o.name = name; else o.name = name; }
          const show = $('#lo-show', b).checked, lock = $('#lo-lock', b).checked;
          if (n.kind === 'layer') { o.color = $('#lo-color', b).value; o.print = $('#lo-print', b).checked; }
          o.opacity = (+$('#lo-op', b).value || 0) / 100; o.blend = $('#lo-blend', b).value;
          if ((o.visible !== false) !== show) setVisible(n, show);
          if (!!o.locked !== lock) setLocked(n, lock);
          if (isObj && P().invalidateLayer) P().invalidateLayer(o);
          if (typeof c === 'function') c();
          doc().layers.forEach(l => P().invalidateLayer && P().invalidateLayer(l));
          finish('Layer Options');
        }
      }]
    });
  }

  /* ================================================================
     panel chrome: tabs · collapse · float · resize · persistence
     ================================================================ */
  const LS = 'pas.layersPanel';
  function loadLayout() { try { St.layout = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { St.layout = {}; } try { const ex = JSON.parse(localStorage.getItem('pas.layersExpand') || 'null'); if (ex) { St.collapsedL = new Set(ex.c || []); St.expandedG = new Set(ex.e || []); } } catch (e) { /* ignore */ } }
  function saveLayout(patch) { Object.assign(St.layout, patch || {}); try { localStorage.setItem(LS, JSON.stringify(St.layout)); } catch (e) { /* ignore */ } }
  function saveExpand() { try { localStorage.setItem('pas.layersExpand', JSON.stringify({ c: [...St.collapsedL].slice(-200), e: [...St.expandedG].slice(-400) })); } catch (e) { /* ignore */ } }
  const TABS = [['layers', 'Layers'], ['props', 'Properties'], ['appearance', 'Appearance'], ['swatches', 'Swatches']];
  function buildChrome() {
    const sec = $('#layers'); if (!sec || sec.dataset.lp) return; sec.dataset.lp = '1';
    const head = sec.querySelector('.panel-head');
    const search = $('#layer-search'); if (search) search.remove();
    head.innerHTML = `<div class="lyp-tabs">${TABS.map(([id, t]) => `<button class="lyp-tab" data-tab="${id}">${t}</button>`).join('')}</div>
      <button class="lyp-hbtn" id="lyp-menu" data-tip="Panel menu">≡</button>
      <button class="lyp-hbtn" id="lyp-floatbtn" data-tip="Float / dock the panel">⧉</button>
      <button class="lyp-hbtn" id="lyp-collapse" data-tip="Collapse / expand (double-click the tab bar)">▾</button>`;
    head.addEventListener('dblclick', e => { if (!e.target.closest('button')) setCollapsed(!St.collapsed); });
    /* vertical splitter between the Studio dock and this panel */
    const vs = document.createElement('div'); vs.id = 'lyp-vsplit'; vs.title = 'Drag to resize'; sec.insertBefore(vs, head);
    vs.addEventListener('pointerdown', e => {
      const dock = $('#studio-dock'); if (!dock || St.float) return; e.preventDefault(); try { vs.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ }
      const y0 = e.clientY, h0 = dock.getBoundingClientRect().height; const rp = $('#rightpanel').getBoundingClientRect();
      const mv = ev => { const h = Math.max(34, Math.min(rp.height - 160, h0 + (ev.clientY - y0))); dock.style.maxHeight = h + 'px'; dock.style.height = h + 'px'; dock.style.flex = '0 0 auto'; };
      const up = () => { vs.removeEventListener('pointermove', mv); vs.removeEventListener('pointerup', up); saveLayout({ dockH: parseInt(dock.style.height) || null }); };
      vs.addEventListener('pointermove', mv); vs.addEventListener('pointerup', up);
    });
    /* tab bodies */
    const mk = id => { const b = document.createElement('div'); b.className = 'lyp-tabbody'; b.dataset.tab = id; return b; };
    const bL = mk('layers'), bP = mk('props'), bA = mk('appearance'), bS = mk('swatches');
    const adjust = $('#layer-adjust'), list = $('#layer-list'), acts = $('#layer-actions');
    /* the Blend / Opacity strip tells you what it edits */
    if (adjust) { const lab = document.createElement('div'); lab.id = 'lyp-adjust-for'; lab.className = 'lyp-adjust-for'; adjust.insertBefore(lab, adjust.firstChild); }
    if (search) { const sw = document.createElement('div'); sw.className = 'lyp-search'; sw.appendChild(search); bL.appendChild(sw); }
    [adjust, list, acts].forEach(x => x && bL.appendChild(x));
    const props = $('#props'); if (props) bP.appendChild(props);
    const tr = document.createElement('div'); tr.className = 'lyp-panelhost lyp-transform'; tr.innerHTML = '<div class="lyp-subhead">Transform</div><div class="lyp-sub"></div>'; bP.appendChild(tr);
    bA.innerHTML = '<div class="lyp-panelhost"></div>'; bS.innerHTML = '<div class="lyp-panelhost"></div>';
    [bL, bP, bA, bS].forEach(b => sec.appendChild(b));
    head.querySelectorAll('.lyp-tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
    $('#lyp-menu').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); panelMenu(r.left - 160, r.bottom + 4); };
    $('#lyp-floatbtn').onclick = () => setFloat(!St.float);
    $('#lyp-collapse').onclick = () => setCollapsed(!St.collapsed);
    /* right-panel width splitter (desktop) */
    const rp = $('#rightpanel');
    if (rp && !$('#rp-resize')) {
      const h = document.createElement('div'); h.id = 'rp-resize'; h.title = 'Drag to resize the panel'; rp.appendChild(h);
      h.addEventListener('pointerdown', e => {
        e.preventDefault(); try { h.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } const x0 = e.clientX, w0 = rp.getBoundingClientRect().width;
        const mv = ev => { const w = Math.max(220, Math.min(620, w0 + (x0 - ev.clientX))); document.documentElement.style.setProperty('--panel-w', w + 'px'); if (P().resizeCanvas) P().resizeCanvas(); };
        const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); saveLayout({ panelW: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--panel-w')) || null }); };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
      });
    }
    /* footer buttons → Illustrator semantics */
    const bind = (id, fn, tip) => { const b = $('#' + id); if (!b) return; b.onclick = fn; if (tip) b.dataset.tip = tip; };
    if (acts) { const c = document.createElement('span'); c.id = 'layer-count'; c.className = 'lyp-count'; c.dataset.tip = 'Objects in the document'; c.textContent = '0'; acts.insertBefore(c, acts.querySelector('.grow') ? acts.querySelector('.grow').nextSibling : null); }
    bind('la-add', e => e.altKey ? addSublayer(curContainerNode()) : addLayer(), 'New Layer (Alt: New Sublayer)');
    bind('la-dup', () => duplicateNodes(actionNodes()), 'Duplicate selection / layer');
    bind('la-del', () => deleteNodes(actionNodes()), 'Delete selection / layer');
    bind('la-group', () => { const d = doc(); if (!d) return; if ((d.selIds || []).length >= 2) S().Cmd.run('obj.group'); else addSublayer(curContainerNode()); }, 'Group selection (Ctrl+G) · New Sublayer when nothing is selected');
    bind('la-up', () => nudge(1), 'Bring forward');
    bind('la-down', () => nudge(-1), 'Send backward');
    /* blend / opacity strip (replace ui.js listeners) */
    ['layer-blend', 'layer-opacity'].forEach(id => { const el = $('#' + id); if (!el) return; const c = el.cloneNode(true); el.replaceWith(c); });
    $('#layer-blend').onchange = e => setProp(null, 'blend', e.target.value, 'Blend Mode');
    const opEl = $('#layer-opacity');
    opEl.oninput = e => { const v = +e.target.value; const ov = $('#layer-opacity-v'); if (ov) ov.textContent = v + '%'; targetsForAdjust().forEach(t => { if (t.kind === 'obj') { t.l.opacity = v / 100; P().invalidateLayer && P().invalidateLayer(t.l); } else t.g.opacity = v / 100; }); P().markDirty(); P().requestRender(); };
    opEl.onchange = e => setProp(null, 'opacity', (+e.target.value) / 100, 'Opacity');
    /* keep Appearance / Swatches tabs live */
    let auxTimer = null;
    ['layers', 'sel-objects', 'props', 'colors', 'history', 'doc'].forEach(ev => P().Bus.on(ev, () => { clearTimeout(auxTimer); auxTimer = setTimeout(refreshAux, 40); }));
    const _ll = $('#layer-list'); if (_ll) _ll.addEventListener('scroll', onListScroll, { passive: true });
    /* layout */
    loadLayout();
    document.body.classList.add('lyp-on');
    if (St.layout.dockH && $('#studio-dock')) { const d = $('#studio-dock'); d.style.maxHeight = d.style.height = St.layout.dockH + 'px'; d.style.flex = '0 0 auto'; }
    if (St.layout.panelW && window.innerWidth >= 900) document.documentElement.style.setProperty('--panel-w', St.layout.panelW + 'px');
    setTab(St.layout.tab || 'layers', true);
    setCollapsed(!!St.layout.collapsed, true);
    if (St.layout.float && window.innerWidth >= 900) setFloat(true, true);
  }
  function curContainerNode() { if (St.cur && St.cur.kind !== 'obj') { const n = findNode(St.cur.kind, St.cur.id); if (n) return n; } const al = P().activeLayer(); return findNode('layer', (al && al.layerId) || activeLayerG().id); }
  function actionNodes() {
    const d = doc(); if (!d) return [];
    if (St.cur && St.cur.kind !== 'obj' && G()[St.cur.id] && !(d.selIds || []).length) { const ids = St.cur.kind === 'layer' && St.selL.size ? [...new Set([St.cur.id, ...St.selL])] : [St.cur.id]; return ids.map(id => findNode(isLayerG(G()[id]) ? 'layer' : 'group', id)).filter(Boolean); }
    if ((d.selIds || []).length) return collapseSelection(d.selIds);
    const al = P().activeLayer(); return al ? [{ kind: 'obj', id: al.id, l: al }] : [];
  }
  function nudge(dir) {
    const d = doc(); if (!d) return; const nodes = actionNodes().filter(n => n.kind !== 'layer'); if (!nodes.length) return;
    const objs = []; nodes.forEach(n => objsOf(n).forEach(o => objs.push(o)));
    const idxs = objs.map(o => d.layers.indexOf(o)).sort((a, b) => a - b);
    const lo = idxs[0], hi = idxs[idxs.length - 1];
    const c = containerOf(nodes[0]);
    const nb = dir > 0 ? d.layers[hi + 1] : d.layers[lo - 1];
    if (!nb || nb.layerId !== c.layerId) return toast(dir > 0 ? 'Already at the top of its layer' : 'Already at the bottom of its layer');
    /* jump over the neighbour (whole group if it is one) */
    const nbNode = groupChain(nb).length && !groupChain(nb).includes(c.groupId) ? { kind: 'group', id: groupChain(nb).filter(g => !groupParentChain(c.groupId || '').includes(g) && g !== c.groupId)[0] || groupChain(nb)[0], g: null } : null;
    const nbObjs = nbNode && G()[nbNode.id] ? objsOfGroup(nbNode.id) : [nb];
    const target = dir > 0 ? P().layerIndex(nbObjs[nbObjs.length - 1].id) + 1 : P().layerIndex(nbObjs[0].id);
    moveNodes(nodes, { layerId: c.layerId, groupId: c.groupId, index: target });
    finish(dir > 0 ? 'Bring Forward' : 'Send Backward');
  }
  function setTab(id, silent) {
    if (!TABS.some(t => t[0] === id)) id = 'layers';
    St.tab = id; const sec = $('#layers'); if (!sec) return;
    sec.querySelectorAll('.lyp-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    sec.querySelectorAll('.lyp-tabbody').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    if (St.collapsed) setCollapsed(false, true);
    if (!silent) saveLayout({ tab: id });
    if (id === 'props' && U() && U().renderProps) U().renderProps();
    refreshAux();
  }
  function refreshAux() {
    if (!S() || !S().renderPanelInto) return;
    const sec = $('#layers'); if (!sec || St.collapsed) return;
    if (St.tab === 'props') { const h = sec.querySelector('.lyp-transform .lyp-sub'); if (h && !(document.activeElement && h.contains(document.activeElement))) { S().renderPanelInto('transform', h); } }
    if (St.tab === 'appearance') { const h = sec.querySelector('.lyp-tabbody[data-tab="appearance"] .lyp-panelhost'); if (h && !(document.activeElement && h.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) S().renderPanelInto('appearance', h); }
    if (St.tab === 'swatches') { const h = sec.querySelector('.lyp-tabbody[data-tab="swatches"] .lyp-panelhost'); if (h && !(document.activeElement && h.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) S().renderPanelInto('swatches', h); }
  }
  function setCollapsed(v, silent) {
    St.collapsed = !!v; const sec = $('#layers'); if (!sec) return;
    sec.classList.toggle('collapsed', St.collapsed); const b = $('#lyp-collapse'); if (b) b.textContent = St.collapsed ? '▸' : '▾';
    if (!silent) saveLayout({ collapsed: St.collapsed });
    if (P().resizeCanvas) P().resizeCanvas();
  }
  function setFloat(v, silent) {
    const sec = $('#layers'); if (!sec) return;
    const host = $('#workspace') || document.body;
    if (v && !St.float) {
      const f = document.createElement('div'); f.id = 'lyp-float';
      f.innerHTML = '<div class="lyp-grip"><span>Panels</span><span class="grow"></span><button class="lyp-hbtn lyp-dock" data-tip="Dock the panel">⧈</button></div>';
      const L = St.layout; const hr = host.getBoundingClientRect();
      const w = Math.min(L.w || 340, hr.width - 20), h = Math.min(L.h || Math.round(hr.height * 0.7), hr.height - 20);
      f.style.width = w + 'px'; f.style.height = h + 'px';
      f.style.left = Math.max(0, Math.min(hr.width - w, L.x != null ? L.x : hr.width - w - 24)) + 'px';
      f.style.top = Math.max(0, Math.min(hr.height - 40, L.y != null ? L.y : 60)) + 'px';
      host.appendChild(f); St.placeholder = document.createComment('layers-panel'); sec.parentNode.insertBefore(St.placeholder, sec); f.appendChild(sec);
      f.querySelector('.lyp-dock').onclick = () => setFloat(false);
      const grip = f.querySelector('.lyp-grip'); let drag = null;
      grip.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX - f.offsetLeft, y: e.clientY - f.offsetTop }; try { grip.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } e.preventDefault(); });
      grip.addEventListener('pointermove', e => { if (!drag) return; const r = host.getBoundingClientRect(); f.style.left = Math.min(Math.max(0, e.clientX - drag.x), r.width - 80) + 'px'; f.style.top = Math.min(Math.max(0, e.clientY - drag.y), r.height - 30) + 'px'; });
      const end = () => { if (!drag) return; drag = null; saveLayout({ x: f.offsetLeft, y: f.offsetTop }); };
      grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
      /* remember resize (CSS resize handle) */
      if (window.ResizeObserver) { let t = null; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => saveLayout({ w: f.offsetWidth, h: f.offsetHeight }), 200); }).observe(f); }
      St.float = true; document.body.classList.add('lyp-floating');
    } else if (!v && St.float) {
      const f = $('#lyp-float'); if (St.placeholder && St.placeholder.parentNode) St.placeholder.parentNode.insertBefore(sec, St.placeholder); else ($('#rightpanel') || document.body).appendChild(sec);
      if (St.placeholder) St.placeholder.remove(); St.placeholder = null; if (f) f.remove();
      St.float = false; document.body.classList.remove('lyp-floating');
    }
    const btn = $('#lyp-floatbtn'); if (btn) { btn.textContent = St.float ? '⧈' : '⧉'; btn.dataset.tip = St.float ? 'Dock the panel' : 'Float the panel'; }
    if (!silent) saveLayout({ float: St.float });
    if (P().resizeCanvas) P().resizeCanvas();
  }
  function resetLayout() { St.layout = {}; try { localStorage.removeItem(LS); } catch (e) { /* ignore */ } document.documentElement.style.removeProperty('--panel-w'); const dk = $('#studio-dock'); if (dk) { dk.style.maxHeight = ''; dk.style.height = ''; dk.style.flex = ''; } setFloat(false, true); setCollapsed(false, true); setTab('layers', true); if (P().resizeCanvas) P().resizeCanvas(); toast('Panel layout reset', 'ok'); }

  /* ================================================================
     init
     ================================================================ */
  function init() {
    if (!P() || !U() || !$('#layers')) return;
    buildChrome();
    /* every object created through the API lands in the current layer */
    if (!P().createLayer.__lp) { const orig = P().createLayer; const w = function (opts) { const l = orig.apply(this, arguments); if (l && !l.layerId && doc() && Object.values(G()).some(isLayerG)) l.layerId = activeLayerG().id; return l; }; w.__lp = true; P().createLayer = w; }
    St.ready = true;
    window.LayersPanel = Object.assign(window.LayersPanel || {}, {
      ready: true, state: St, render, scheduleRender, scrollToNode, normalize, ensure, colorOf, layers: layersSorted, activeLayer: activeLayerG,
      addLayer, addSublayer, deleteNodes, duplicateNodes, moveNodes, moveSelectionToLayer, collectInNewLayer, releaseToLayers, mergeLayers, flattenArtwork,
      layerOptions: () => { const n = curContainerNode(); if (n) optionsDialog(n); }, setVisible, setLocked, toggleVisible, toggleLock, renameNode, findNode, objsOf, setTab, setFloat, setCollapsed, resetLayout, optionsDialog, menuFor, selectNode, nudge, version: '1.8.0'
    });
    /* commands + Window menu */
    if (S() && S().Cmd) {
      S().Cmd.add('layer.new', 'New Layer', () => { addLayer(); return true; }, { group: 'Layer' });
      S().Cmd.add('layer.newSub', 'New Sublayer', () => { addSublayer(curContainerNode()); return true; }, { group: 'Layer' });
      S().Cmd.add('layer.collect', 'Collect in New Layer', () => { collectInNewLayer(); return true; }, { group: 'Layer' });
      S().Cmd.add('layer.options', 'Layer Options…', () => { const n = curContainerNode(); if (n) optionsDialog(n); return true; }, { group: 'Layer' });
      S().Cmd.add('win.layersPanel', 'Layers', () => { setTab('layers'); const rp = $('#rightpanel'); if (rp && window.innerWidth < 900) rp.classList.add('open'); return true; }, { key: 'F7', group: 'Window', needsDoc: false, noRecord: true });
      S().Cmd.add('win.layersFloat', 'Layers Panel (floating)', () => { setFloat(!St.float); return true; }, { group: 'Window', needsDoc: false, noRecord: true });
      if (U().addMenuItems) { try { U().addMenuItems('Window', [['Layers  (F7)', '', () => S().Cmd.run('win.layersPanel')], ['Layers Panel (floating)', '', () => setFloat(!St.float)]]); if (U().buildMenubar) U().buildMenubar(); } catch (e) { /* ignore */ } }
    }
    P().Bus.on('doc', () => { St.cur = null; St.selL.clear(); St.lastAct = null; St.seenG = new Set(); St.docSeen = false; });
    /* switching tools shows the tool's Properties (panel menu: "Follow tool") — ignored during boot */
    let lastTool = T() && T().active;
    P().Bus.on('tool', () => { const cur = T() && T().active; if (cur === lastTool) return; lastTool = cur; if (St.layout.followTool === false) return; if (St.tab !== 'props') setTab('props'); });
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 20)); else setTimeout(init, 20);
})();
