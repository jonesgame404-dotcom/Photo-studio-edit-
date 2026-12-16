/* ============================================================
   PHOTO ART STUDIO — studio.js
   Professional layer: commands · custom shortcuts · multi-selection ·
   Pathfinder / object ops · Align · Transform · Appearance & live effects ·
   Graphic Styles · rulers / guides / grid / snapping · isolation mode ·
   dockable right-hand panels (Window menu).
   ============================================================ */
const Studio = (() => {
  'use strict';
  const P = window.PAS, Bus = P.Bus, History = P.History, Settings = P.Settings;
  const $ = s => document.querySelector(s);
  const V = () => window.VEC, T = () => window.Tools, U = () => window.UI;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const store = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  /* ============================================================
     UNITS
     ============================================================ */
  const UNITS = { px: 1, pt: 96 / 72, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  const unit = () => Settings.units || 'px';
  const toUnit = (px, u = unit()) => px / UNITS[u];
  const fromUnit = (v, u = unit()) => v * UNITS[u];
  const fmtU = (px, prec = 2) => { const u = unit(); const v = toUnit(px, u); return (u === 'px' ? Math.round(v * 100) / 100 : v.toFixed(prec)) + ' ' + u; };

  /* ============================================================
     COMMAND REGISTRY  (menus · shortcuts · actions · AI assistant)
     ============================================================ */
  const Cmd = {
    map: new Map(),
    add(id, name, run, opts = {}) { this.map.set(id, { id, name, run, ...opts }); return id; },
    run(id, args) {
      const c = this.map.get(id);
      if (!c) { toast('Unknown command: ' + id, 'err'); return false; }
      if (c.needsDoc !== false && !doc()) { toast('Open or create a document first', 'err'); return false; }
      try { const r = c.run(args); if (window.Actions && Actions.recording && !c.noRecord) Actions.record({ cmd: id, args }); return r; }
      catch (e) { console.error(e); toast(c.name + ' failed: ' + e.message, 'err'); return false; }
    },
    list() { return [...this.map.values()]; },
    find(name) { name = name.toLowerCase(); return this.list().find(c => c.name.toLowerCase() === name) || this.list().find(c => c.name.toLowerCase().includes(name)); }
  };

  /* ============================================================
     SHORTCUTS  (desktop only — Settings.shortcuts is false on Android)
     ============================================================ */
  const Keys = {
    custom: store('pas.keys', {}),        /* { 'tool:pen': 'P', 'cmd:unite': 'Ctrl+Shift+U' } */
    comboOf(e) {
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
      return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
    },
    defaults() {
      const out = [];
      Object.entries(T().defs).forEach(([id, d]) => out.push({ key: 'tool:' + id, name: d.name, def: d.skey || d.key || '', kind: 'Tool' }));
      Cmd.list().forEach(c => out.push({ key: 'cmd:' + c.id, name: c.name, def: c.key || '', kind: c.group || 'Command' }));
      return out;
    },
    current(entryKey, def) { return this.custom[entryKey] !== undefined ? this.custom[entryKey] : def; },
    labelFor(d) {
      const id = Object.keys(T().defs).find(k => T().defs[k] === d);
      return this.current('tool:' + id, d.skey || d.key || '') || '';
    },
    labelForCmd(name, def) {
      const c = Cmd.list().find(x => x.name === name);
      return c ? (this.current('cmd:' + c.id, c.key || def || '') || '') : def || '';
    },
    conflicts(combo, exceptKey) {
      return this.defaults().filter(e => e.key !== exceptKey && this.current(e.key, e.def) === combo && combo);
    },
    handle(e) {
      if (!Settings.shortcuts && !e.virtual) return false;
      const combo = this.comboOf(e); if (!combo) return false;
      /* custom bindings first (both tools and commands) */
      for (const [k, v] of Object.entries(this.custom)) {
        if (v === combo) {
          e.preventDefault();
          if (k.startsWith('tool:')) T().setActive(k.slice(5)); else Cmd.run(k.slice(4));
          return true;
        }
      }
      /* default command keys */
      for (const c of Cmd.list()) {
        if (c.key && c.key === combo && this.custom['cmd:' + c.id] === undefined) { e.preventDefault(); Cmd.run(c.id); return true; }
      }
      /* default tool keys that use Alt / Ctrl (plain letters and Shift+letter families are handled in main.js) */
      if (e.altKey || e.ctrlKey || e.metaKey) {
        for (const [id, d] of Object.entries(T().defs)) {
          if (d.skey === combo && this.custom['tool:' + id] === undefined) { e.preventDefault(); T().setActive(id); return true; }
        }
      }
      return false;
    },
    set(entryKey, combo) { if (combo == null) delete this.custom[entryKey]; else this.custom[entryKey] = combo; save('pas.keys', this.custom); if (window.rebuildKeyMap) window.rebuildKeyMap(); T().syncRail(); U().buildMenubar(); },
    editor() {
      if (!Settings.shortcuts && !(window.Laptop && Laptop.isOpen())) { toast('Keyboard shortcuts are turned off on this device — open the Laptop keyboard (Window menu) to use them', 'err'); return; }
      const self = this;
      U().openDialog({
        title: 'Keyboard Shortcuts', cls: 'wide',
        body(b) {
          let q = '', capture = null;
          const render = () => {
            const rows = self.defaults().filter(e => !q || e.name.toLowerCase().includes(q) || (self.current(e.key, e.def) || '').toLowerCase().includes(q));
            b.querySelector('#ks-list').innerHTML = rows.map(e => {
              const cur = self.current(e.key, e.def);
                const conf = cur ? self.conflicts(cur, e.key) : [];
              return `<div class="ks-row${capture === e.key ? ' cap' : ''}" data-k="${e.key}">
                <span class="ks-kind">${esc(e.kind)}</span><span class="ks-name">${esc(e.name)}</span>
                <button class="ks-key${self.custom[e.key] !== undefined ? ' custom' : ''}${conf.length ? ' conflict' : ''}" title="${conf.length ? 'Conflicts with ' + esc(conf.map(c => c.name).join(', ')) : 'Click, then press the new key combination'}">${capture === e.key ? 'Press keys…' : esc(cur || '—')}</button>
                <button class="mini ks-clear" title="Remove shortcut">✕</button>
              </div>`;
            }).join('') || '<p class="hint">No matches.</p>';
            b.querySelectorAll('.ks-key').forEach(btn => btn.onclick = () => { capture = btn.closest('.ks-row').dataset.k; render(); });
            b.querySelectorAll('.ks-clear').forEach(btn => btn.onclick = () => { self.set(btn.closest('.ks-row').dataset.k, ''); render(); });
          };
          b.innerHTML = `<div class="row" style="margin-bottom:8px"><input id="ks-q" type="search" placeholder="Search tools and commands…" style="flex:1"><button class="btn" id="ks-reset">Reset all</button></div>
            <p class="hint">Click a key cell, then press the combination you want. Conflicting assignments are highlighted in red and the newest one wins.</p>
            <div id="ks-list" class="ks-list"></div>`;
          b.querySelector('#ks-q').oninput = e => { q = e.target.value.toLowerCase(); render(); };
          b.querySelector('#ks-reset').onclick = () => { self.custom = {}; save('pas.keys', {}); if (window.rebuildKeyMap) window.rebuildKeyMap(); T().syncRail(); U().buildMenubar(); render(); };
          const onKey = e => {
            if (!capture) return;
            if (e.key === 'Escape') { capture = null; render(); e.stopPropagation(); return; }
            const combo = self.comboOf(e); if (!combo) return;
            e.preventDefault(); e.stopPropagation();
            const conf = self.conflicts(combo, capture);
            conf.forEach(c => self.set(c.key, ''));           /* prevent conflicts: newest wins */
            self.set(capture, combo); capture = null; render();
            if (conf.length) toast(`Reassigned from ${conf.map(c => c.name).join(', ')}`);
          };
          document.addEventListener('keydown', onKey, true);
          b.closest('.overlay').addEventListener('remove', () => document.removeEventListener('keydown', onKey, true));
          new MutationObserver((m, o) => { if (!document.body.contains(b)) { document.removeEventListener('keydown', onKey, true); o.disconnect(); } }).observe(document.body, { childList: true });
          render();
        },
        buttons: [{ label: 'Close', primary: true, onClick: c => c() }]
      });
    }
  };

  /* ============================================================
     MULTI-SELECTION
     ============================================================ */
  const selIds = () => (doc() && doc().selIds) || [];
  function selLayers(opts = {}) {
    if (!doc()) return [];
    const ids = new Set(selIds());
    const al = P.activeLayer(); if (al) ids.add(al.id);
    return doc().layers.filter(l => ids.has(l.id) && (opts.locked || !l.locked));
  }
  function setSel(ids, activeId) {
    if (!doc()) return;
    doc().selIds = [...new Set(ids)];
    if (activeId != null) { const i = P.layerIndex(activeId); if (i >= 0) doc().active = i; }
    Bus.emit('layers'); Bus.emit('sel-objects'); P.requestRender();
    if (U().renderLayers) U().renderLayers();
  }
  function clearSel() { if (doc()) { doc().selIds = []; Bus.emit('sel-objects'); P.requestRender(); } }
  function selectWhere(pred, label) {
    const ids = doc().layers.filter(pred).map(l => l.id);
    if (!ids.length) { toast('Nothing matched', 'err'); return; }
    setSel(ids, ids[ids.length - 1]); toast(`${ids.length} object${ids.length > 1 ? 's' : ''} selected — ${label}`);
  }
  const fillKey = l => l.type === 'vector' ? JSON.stringify(l.shape.fill) : l.type === 'text' ? l.text.color : null;
  const strokeKey = l => l.type === 'vector' ? JSON.stringify([l.shape.stroke, l.shape.strokeWidth]) : null;
  const isObj = l => l && (l.type === 'vector' || l.type === 'text' || l.type === 'raster' || l.graph || l.mesh || l.instances);
  function bindLayerModifiers() {
    const list = $('#layer-list'); if (!list) return;
    list.addEventListener('click', e => {
      const row = e.target.closest('.layer'); if (!row || !doc()) return;
      if (e.target.closest('.vis,.lck,input')) return;
      const id = +row.dataset.id;
      if (e.shiftKey && selIds().length) {
        const a = P.layerIndex(selIds()[selIds().length - 1]), b2 = P.layerIndex(id);
        const lo = Math.min(a, b2), hi = Math.max(a, b2);
        const ids = doc().layers.slice(lo, hi + 1).map(l => l.id);
        setTimeout(() => setSel([...selIds(), ...ids], id), 0);
      } else if (e.ctrlKey || e.metaKey) {
        const ids = selIds().includes(id) ? selIds().filter(x => x !== id) : [...selIds(), id];
        setTimeout(() => setSel(ids, id), 0);
      } else if (!selIds().includes(id)) setTimeout(() => { doc().selIds = [id]; Bus.emit('sel-objects'); P.requestRender(); }, 0);
    }, true);
  }

  /* ============================================================
     GEOMETRY HELPERS
     ============================================================ */
  const B = l => U().objBounds(l);
  function unionBounds(ls) {
    let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12;
    ls.forEach(l => { const b = B(l); if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return x0 > x1 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function shapeOf(l) {
    if (l.type === 'vector' && l.shape) return l.shape;
    if (l.type === 'text' && l.text && V()) return V().textToShape(l.text);
    return null;
  }
  function cloneLayer(l) {
    const deep = o => o == null ? o : JSON.parse(JSON.stringify(o));
    let nl;
    if (l.type === 'raster') { nl = P.createLayer({ name: l.name + ' copy', w: l.canvas.width, h: l.canvas.height }); nl.ctx.drawImage(l.canvas, 0, 0); }
    else if (l.type === 'vector') nl = P.createLayer({ type: 'vector', name: l.name + ' copy', shape: deep(l.shape) });
    else if (l.type === 'text') nl = P.createLayer({ type: 'text', name: l.name + ' copy', text: deep(l.text) });
    else { nl = P.createLayer({ type: l.type, name: l.name + ' copy' }); ['graph', 'blend', 'mesh', 'instances', 'shape', 'symbolId'].forEach(k => { if (l[k] !== undefined && k !== 'blend') nl[k] = deep(l[k]); }); if (l.type === 'blend') nl.blend = deep(l.blend); }
    nl.x = l.x; nl.y = l.y; nl.opacity = l.opacity; if (typeof l.blend === 'string') nl.blend = l.blend; nl.visible = l.visible; nl.effects = deep(l.effects); nl.groupId = l.groupId; nl.layerId = l.layerId || null; nl.clipped = l.clipped;
    if (l.mask) { nl.mask = { canvas: P.makeCanvas(l.mask.canvas.width, l.mask.canvas.height), enabled: l.mask.enabled }; P.ctx2d(nl.mask.canvas).drawImage(l.mask.canvas, 0, 0); }
    return nl;
  }
  const mat = { t: (x, y) => [1, 0, 0, 1, x, y], s: (sx, sy, cx, cy) => [sx, 0, 0, sy, cx - cx * sx, cy - cy * sy], r: (a, cx, cy) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, cx - cx * c + cy * s, cy - cx * s - cy * c]; } };
  const mul = (a, b) => V().matMul(a, b);
  function transformLayers(ls, m, label) {
    ls.forEach(l => { if (l.type === 'vector') { V().transformShape(l.shape, m); P.invalidateLayer(l); } else U().xfObj(l, m, null); });
    ls.forEach(l => P.invalidateLayer(l));
    History.pushFull(label); P.markDirty(); refresh();
  }

  /* ============================================================
     PATHFINDER  — generic coverage-label engine
     Each selected object is rasterised into its own coverage mask (work
     resolution ≤ ~1.5 MP); every pixel gets a bitmask of covering objects
     and each distinct region is traced back to an editable path.
     ============================================================ */
  function coverage(ls) {
    const shapes = ls.map(shapeOf);
    if (shapes.some(s => !s)) throw new Error('Pathfinder works on vector and text objects');
    const ub = unionBounds(ls);
    const pad = 4;
    const rect = { x: Math.floor(ub.x) - pad, y: Math.floor(ub.y) - pad, w: Math.ceil(ub.w) + pad * 2, h: Math.ceil(ub.h) + pad * 2 };
    const scale = Math.min(1, Math.sqrt(1.5e6 / Math.max(1, rect.w * rect.h)));
    const w = Math.max(2, Math.round(rect.w * scale)), h = Math.max(2, Math.round(rect.h * scale));
    const masks = shapes.map(sh => {
      const c = P.makeCanvas(w, h), g = P.ctx2d(c);
      g.scale(scale, scale); g.translate(-rect.x, -rect.y);
      const clone = JSON.parse(JSON.stringify(sh));
      clone.fill = '#fff'; clone.stroke = 'none'; clone.strokeWidth = 0; delete clone.fills; delete clone.strokes; delete clone.live;
      if (clone.kind === 'line' || (clone.kind === 'path' && !clone.closed)) { clone.stroke = '#fff'; clone.strokeWidth = Math.max(1, sh.strokeWidth || 1); clone.fill = 'none'; }
      P.drawShape(g, clone, 1);
      return g.getImageData(0, 0, w, h).data;
    });
    const label = new Uint32Array(w * h);
    for (let i = 0; i < w * h; i++) { let m = 0; for (let k = 0; k < masks.length; k++) if (masks[k][i * 4 + 3] > 127) m |= (1 << k); label[i] = m; }
    return { shapes, rect, scale, w, h, label, n: ls.length };
  }
  function traceRegion(cov, pred) {
    const { w, h, label, rect, scale } = cov;
    const img = new ImageData(w, h);
    let any = false;
    for (let i = 0; i < w * h; i++) if (label[i] && pred(label[i])) { img.data[i * 4 + 3] = 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; any = true; }
    if (!any) return null;
    const loops = V().traceMask(img, 1.2).map(lp => lp.map(p => ({ x: p.x / scale + rect.x, y: p.y / scale + rect.y })));
    return loops.length ? loops : null;
  }
  const popcount = m => { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; };
  const topBit = m => 31 - Math.clz32(m);
  function styleOf(sh) { return { fill: sh.fill ?? '#1473e6', stroke: sh.stroke ?? 'none', strokeWidth: sh.strokeWidth ?? 0 }; }
  function pathfinder(op) {
    const ls = selLayers().filter(l => l.type === 'vector' || l.type === 'text');
    if (ls.length < 2 && !['outline', 'merge'].includes(op)) { toast('Select two or more objects (Shift-click in the Layers panel)', 'err'); return false; }
    if (ls.length > 24) { toast('Pathfinder supports up to 24 objects at once', 'err'); return false; }
    const cov = coverage(ls);
    const n = cov.n, ALL = (1 << n) - 1, TOP = 1 << (n - 1);
    const out = [];   /* {loops, style, name} */
    const add = (loops, style, name) => { if (loops) out.push({ loops, style, name }); };
    const st = i => styleOf(cov.shapes[i]);
    switch (op) {
      case 'unite': add(traceRegion(cov, m => m), st(n - 1), 'Unite'); break;
      case 'minusFront': add(traceRegion(cov, m => m === 1), st(0), 'Minus Front'); break;
      case 'minusBack': add(traceRegion(cov, m => m === TOP), st(n - 1), 'Minus Back'); break;
      case 'intersect': add(traceRegion(cov, m => m === ALL), st(n - 1), 'Intersect'); break;
      case 'exclude': add(traceRegion(cov, m => popcount(m) % 2 === 1), st(n - 1), 'Exclude'); break;
      case 'divide': {
        const seen = new Set(cov.label);
        [...seen].filter(m => m).sort((a, b) => a - b).forEach(m => add(traceRegion(cov, x => x === m), st(topBit(m)), 'Face'));
        break;
      }
      case 'trim': for (let i = 0; i < n; i++) add(traceRegion(cov, m => topBit(m) === i), st(i), 'Trim'); break;
      case 'merge': {
        const groups = new Map();
        for (let i = 0; i < n; i++) { const k = JSON.stringify(cov.shapes[i].fill); (groups.get(k) || groups.set(k, []).get(k)).push(i); }
        groups.forEach(idx => add(traceRegion(cov, m => idx.includes(topBit(m))), st(idx[idx.length - 1]), 'Merge'));
        break;
      }
      case 'crop': for (let i = 0; i < n - 1; i++) add(traceRegion(cov, m => (m & TOP) && topBit(m & ~TOP) === i), st(i), 'Crop'); break;
      case 'outline': for (let i = 0; i < n; i++) { const s = st(i); add(traceRegion(cov, m => topBit(m) === i), { fill: 'none', stroke: typeof s.fill === 'string' && s.fill !== 'none' ? s.fill : '#000', strokeWidth: 1 }, 'Outline'); } break;
      default: toast('Unknown pathfinder op', 'err'); return false;
    }
    if (!out.length) { toast('The result is empty', 'err'); return false; }
    const topIdx = Math.max(...ls.map(l => P.layerIndex(l.id)));
    const gid = out.length > 1 ? 'pf' + uid() : null;
    if (gid) { doc().groups = doc().groups || {}; doc().groups[gid] = { name: 'Pathfinder ' + op, id: gid }; }
    const made = [];
    out.forEach((o, i) => {
      const shp = V().loopsToShape(o.loops, o.style); if (!shp) return;
      const l = P.createLayer({ type: 'vector', name: `${o.name} ${i + 1}`, shape: shp, groupId: gid || undefined });
      if (gid) l.groupId = gid;
      made.push(l);
    });
    /* remove sources, insert results where the top source was */
    const srcIds = new Set(ls.map(l => l.id));
    const remaining = doc().layers.filter(l => !srcIds.has(l.id));
    const insertAt = Math.min(remaining.length, topIdx - (ls.length - 1));
    remaining.splice(insertAt, 0, ...made);
    doc().layers = remaining;
    doc().active = P.layerIndex(made[made.length - 1].id);
    doc().selIds = made.map(l => l.id);
    made.forEach(l => P.invalidateLayer(l));
    History.pushFull('Pathfinder ' + op); P.markDirty(); refresh();
    toast(`${op}: ${made.length} object${made.length > 1 ? 's' : ''}`, 'ok');
    return true;
  }

  /* ---- other object operations ---- */
  function offsetPath(dist, join = 'round') {
    const ls = selLayers().filter(l => l.type === 'vector');
    if (!ls.length) { toast('Select a vector object', 'err'); return false; }
    ls.forEach(l => {
      const sh = l.shape, b = P.shapeBounds(sh), pad = Math.abs(dist) + 6;
      const rect = { x: Math.floor(b.x) - pad, y: Math.floor(b.y) - pad, w: Math.ceil(b.w) + pad * 2, h: Math.ceil(b.h) + pad * 2 };
      const c = P.makeCanvas(rect.w, rect.h), g = P.ctx2d(c); g.translate(-rect.x, -rect.y);
      const clone = JSON.parse(JSON.stringify(sh)); delete clone.live; delete clone.fills; delete clone.strokes;
      clone.fill = '#fff'; clone.stroke = '#fff'; clone.strokeWidth = Math.abs(dist) * 2; clone.anchors && clone.anchors.forEach(a => delete a.w);
      const p = P.shapePath(clone);
      g.lineJoin = join; g.lineCap = join === 'miter' ? 'square' : 'round';
      if (dist >= 0) { g.fillStyle = '#fff'; g.fill(p); g.strokeStyle = '#fff'; g.lineWidth = dist * 2; g.stroke(p); }
      else { g.fillStyle = '#fff'; g.fill(p); g.globalCompositeOperation = 'destination-out'; g.strokeStyle = '#fff'; g.lineWidth = -dist * 2; g.stroke(p); }
      const loops = V().traceLoops(g.getImageData(0, 0, rect.w, rect.h), rect, 1.2);
      const ns = V().loopsToShape(loops, styleOf(sh));
      if (!ns) return;
      const nl = P.createLayer({ type: 'vector', name: l.name + ' offset', shape: ns });
      const i = P.layerIndex(l.id); doc().layers.splice(i + 1, 0, nl); doc().active = i + 1;
    });
    History.pushFull('Offset Path'); P.markDirty(); refresh(); return true;
  }
  function simplifyPaths(tol) {
    const ls = selLayers().filter(l => l.type === 'vector');
    if (!ls.length) { toast('Select a vector path', 'err'); return false; }
    ls.forEach(l => {
      const sh = l.shape, closed = sh.kind !== 'line' && (sh.kind !== 'path' || sh.closed);
      const loops = V().flattenLoops ? [V().flattenShape(sh)] : [V().flattenShape(sh)];
      const main = closed ? V().simplifyClosed(loops[0], tol) : V().simplifyDP(loops[0], tol);
      const ns = { kind: 'path', anchors: V().polyToAnchors(main, closed), closed, ...styleOf(sh) };
      if (sh.subs) ns.subs = sh.subs.map(s => V().polyToAnchors(V().simplifyClosed(V().anchorsToPoly(s, true, 6), tol), true));
      l.shape = ns; P.invalidateLayer(l);
    });
    History.pushFull('Simplify'); P.markDirty(); refresh(); return true;
  }
  function makeCompound() {
    const ls = selLayers().filter(l => l.type === 'vector');
    if (ls.length < 2) { toast('Select two or more paths', 'err'); return false; }
    const base = ls[ls.length - 1];
    const toAnch = sh => { const poly = V().flattenShape(sh); return V().polyToAnchors(poly, true); };
    const ns = { kind: 'path', closed: true, anchors: base.shape.kind === 'path' ? base.shape.anchors : toAnch(base.shape), subs: [...(base.shape.subs || [])], ...styleOf(base.shape) };
    ls.slice(0, -1).forEach(l => { ns.subs.push(l.shape.kind === 'path' ? l.shape.anchors : toAnch(l.shape)); if (l.shape.subs) ns.subs.push(...l.shape.subs); });
    ns.compound = true;
    base.shape = ns; base.name = 'Compound Path';
    const ids = new Set(ls.slice(0, -1).map(l => l.id)); doc().layers = doc().layers.filter(l => !ids.has(l.id));
    doc().active = P.layerIndex(base.id); doc().selIds = [base.id];
    P.invalidateLayer(base); History.pushFull('Make Compound Path'); P.markDirty(); refresh(); return true;
  }
  function releaseCompound() {
    const l = P.activeLayer();
    if (!l || l.type !== 'vector' || !(l.shape.subs && l.shape.subs.length)) { toast('Active object is not a compound path', 'err'); return false; }
    const i = P.layerIndex(l.id), st = styleOf(l.shape);
    const subs = l.shape.subs; l.shape.subs = []; delete l.shape.compound;
    subs.forEach((s, k) => { const nl = P.createLayer({ type: 'vector', name: `Path ${k + 1}`, shape: { kind: 'path', closed: true, anchors: s, ...st } }); doc().layers.splice(i + 1 + k, 0, nl); });
    P.invalidateLayer(l); History.pushFull('Release Compound Path'); P.markDirty(); refresh(); return true;
  }
  function expandAppearance() {
    const ls = selLayers().filter(l => l.type === 'vector' || l.type === 'text');
    if (!ls.length) { toast('Select an object to expand', 'err'); return false; }
    ls.forEach(l => {
      if (l.type === 'text') { U().convertToOutlines && U().convertToOutlines(l); return; }
      const sh = l.shape, b = P.shapeBounds(sh), pad = (sh.strokeWidth || 0) + 8;
      const rect = { x: Math.floor(b.x) - pad, y: Math.floor(b.y) - pad, w: Math.ceil(b.w) + pad * 2, h: Math.ceil(b.h) + pad * 2 };
      const i = P.layerIndex(l.id); const made = [];
      /* stroke → filled shape */
      if (sh.stroke && sh.stroke !== 'none' && sh.strokeWidth > 0) {
        const c = P.makeCanvas(rect.w, rect.h), g = P.ctx2d(c); g.translate(-rect.x, -rect.y);
        const clone = JSON.parse(JSON.stringify(sh)); clone.fill = 'none'; clone.stroke = '#fff'; delete clone.fills; delete clone.strokes;
        P.drawShape(g, clone, 1);
        const loops = V().traceLoops(g.getImageData(0, 0, rect.w, rect.h), rect, 1.2);
        const ns = V().loopsToShape(loops, { fill: sh.stroke, stroke: 'none', strokeWidth: 0 });
        if (ns) made.push(P.createLayer({ type: 'vector', name: l.name + ' stroke', shape: ns }));
      }
      (sh.strokes || []).forEach((st, k) => {
        const c = P.makeCanvas(rect.w, rect.h), g = P.ctx2d(c); g.translate(-rect.x, -rect.y);
        const clone = JSON.parse(JSON.stringify(sh)); clone.fill = 'none'; clone.stroke = '#fff'; clone.strokeWidth = st.width; delete clone.fills; delete clone.strokes; delete clone.live;
        P.drawShape(g, clone, 1);
        const loops = V().traceLoops(g.getImageData(0, 0, rect.w, rect.h), rect, 1.2);
        const ns = V().loopsToShape(loops, { fill: st.color, stroke: 'none', strokeWidth: 0 });
        if (ns) made.push(P.createLayer({ type: 'vector', name: l.name + ` stroke ${k + 2}`, shape: ns }));
      });
      /* live effects → baked geometry */
      if (sh.live) { const poly = V().flattenShape ? flattenLive(sh) : null; if (poly) { l.shape = { kind: 'path', closed: true, anchors: V().polyToAnchors(poly[0], true), subs: poly.slice(1).map(p => V().polyToAnchors(p, true)), ...styleOf(sh) }; } }
      l.shape.stroke = 'none'; l.shape.strokeWidth = 0; delete l.shape.strokes; delete l.shape.fills; delete l.shape.live;
      made.forEach((nl, k) => doc().layers.splice(i + 1 + k, 0, nl));
      P.invalidateLayer(l);
    });
    History.pushFull('Expand Appearance'); P.markDirty(); refresh(); return true;
  }
  function makeClipMask() {
    const ls = selLayers();
    if (ls.length < 2) { toast('Select the clipping shape (top) and the content below it', 'err'); return false; }
    const top = ls.reduce((a, b) => P.layerIndex(a.id) > P.layerIndex(b.id) ? a : b);
    const others = ls.filter(l => l !== top);
    if (top.type !== 'vector') { toast('The topmost selected object must be a vector shape', 'err'); return false; }
    /* move the clip shape directly beneath the lowest content layer, mark content as clipped, make it invisible fill */
    const low = Math.min(...others.map(l => P.layerIndex(l.id)));
    doc().layers.splice(P.layerIndex(top.id), 1);
    doc().layers.splice(low, 0, top);
    top.shape.fill = top.shape.fill === 'none' ? 'rgba(0,0,0,0.001)' : top.shape.fill; top.name = 'Clip: ' + top.name; top.isClipPath = true;
    others.forEach(l => l.clipped = true);
    doc().active = P.layerIndex(others[0].id);
    P.invalidateLayer(top); History.pushFull('Make Clipping Mask'); P.markDirty(); refresh(); return true;
  }
  function releaseClipMask() {
    const ls = selLayers(); let n = 0;
    ls.forEach(l => { if (l.clipped) { l.clipped = false; n++; } if (l.isClipPath) { delete l.isClipPath; l.name = l.name.replace(/^Clip: /, ''); } });
    if (!n) { toast('No clipping mask in the selection', 'err'); return false; }
    History.pushFull('Release Clipping Mask'); P.markDirty(); refresh(); return true;
  }
  function makeOpacityMask() {
    const ls = selLayers();
    if (ls.length < 2) { toast('Select the mask object (top) and the target below it', 'err'); return false; }
    const top = ls.reduce((a, b) => P.layerIndex(a.id) > P.layerIndex(b.id) ? a : b);
    const target = ls.filter(l => l !== top).sort((a, b) => P.layerIndex(b.id) - P.layerIndex(a.id))[0];
    const src = P.layerSource(top);
    const m = P.makeCanvas(doc().width, doc().height), g = P.ctx2d(m);
    g.fillStyle = '#000'; g.fillRect(0, 0, m.width, m.height);
    /* luminance of the mask object → alpha */
    const tmp = P.makeCanvas(doc().width, doc().height), tg = P.ctx2d(tmp);
    tg.drawImage(src, top.x || 0, top.y || 0);
    const d = tg.getImageData(0, 0, tmp.width, tmp.height), md = g.getImageData(0, 0, m.width, m.height);
    for (let i = 0; i < d.data.length; i += 4) { const lum = (d.data[i] * .299 + d.data[i + 1] * .587 + d.data[i + 2] * .114) * d.data[i + 3] / 255; md.data[i] = md.data[i + 1] = md.data[i + 2] = lum; md.data[i + 3] = 255; }
    g.putImageData(md, 0, 0);
    target.mask = { canvas: m, enabled: true, fromOpacity: true };
    doc().layers.splice(P.layerIndex(top.id), 1);
    doc().active = P.layerIndex(target.id); doc().selIds = [target.id];
    P.invalidateLayer(target); History.pushFull('Make Opacity Mask'); P.markDirty(); refresh(); return true;
  }

  /* ============================================================
     ARRANGE · ALIGN · DISTRIBUTE · TRANSFORM
     ============================================================ */
  function arrange(how) {
    const ls = selLayers({ locked: true }); if (!ls.length) return false;
    const L = doc().layers;
    const idx = ls.map(l => L.indexOf(l)).sort((a, b) => a - b);
    const moved = idx.map(i => L[i]);
    const rest = L.filter(l => !moved.includes(l));
    let at;
    if (how === 'front') at = rest.length;
    else if (how === 'back') at = 0;
    else if (how === 'forward') at = Math.min(rest.length, idx[idx.length - 1] + 2 - moved.length + 0);
    else at = Math.max(0, idx[0] - 1);
    if (how === 'forward') at = Math.min(rest.length, idx[0] + 1);
    rest.splice(at, 0, ...moved);
    doc().layers = rest; doc().active = rest.indexOf(moved[moved.length - 1]);
    History.pushFull('Arrange'); P.markDirty(); refresh(); return true;
  }
  function align(how, to = 'selection') {
    const ls = selLayers(); if (!ls.length) { toast('Nothing selected', 'err'); return false; }
    let ref;
    if (to === 'artboard' || ls.length === 1) { const ab = (V() && V().activeArtboard && V().activeArtboard()) || { x: 0, y: 0, w: doc().width, h: doc().height }; ref = ab; }
    else ref = unionBounds(ls);
    ls.forEach(l => {
      const b = B(l); if (!b) return;
      let dx = 0, dy = 0;
      if (how === 'left') dx = ref.x - b.x; if (how === 'hcenter') dx = ref.x + ref.w / 2 - (b.x + b.w / 2); if (how === 'right') dx = ref.x + ref.w - (b.x + b.w);
      if (how === 'top') dy = ref.y - b.y; if (how === 'vcenter') dy = ref.y + ref.h / 2 - (b.y + b.h / 2); if (how === 'bottom') dy = ref.y + ref.h - (b.y + b.h);
      if (dx || dy) { U().translateObj(l, dx, dy); P.invalidateLayer(l); }
    });
    History.pushFull('Align ' + how); P.markDirty(); refresh(); return true;
  }
  function distribute(axis, spacing = null) {
    const ls = selLayers(); if (ls.length < 3 && spacing == null) { toast('Select three or more objects', 'err'); return false; }
    const items = ls.map(l => ({ l, b: B(l) })).filter(o => o.b).sort((a, b) => axis === 'h' ? a.b.x - b.b.x : a.b.y - b.b.y);
    if (spacing != null) {
      let cur = axis === 'h' ? items[0].b.x : items[0].b.y;
      items.forEach(o => { const d = (axis === 'h' ? cur - o.b.x : cur - o.b.y); if (d) U().translateObj(o.l, axis === 'h' ? d : 0, axis === 'h' ? 0 : d); cur += (axis === 'h' ? o.b.w : o.b.h) + spacing; P.invalidateLayer(o.l); });
    } else {
      const first = items[0].b, last = items[items.length - 1].b;
      const c0 = axis === 'h' ? first.x + first.w / 2 : first.y + first.h / 2;
      const c1 = axis === 'h' ? last.x + last.w / 2 : last.y + last.h / 2;
      items.forEach((o, i) => { const tc = c0 + (c1 - c0) * i / (items.length - 1); const c = axis === 'h' ? o.b.x + o.b.w / 2 : o.b.y + o.b.h / 2; const d = tc - c; if (d) U().translateObj(o.l, axis === 'h' ? d : 0, axis === 'h' ? 0 : d); P.invalidateLayer(o.l); });
    }
    History.pushFull('Distribute'); P.markDirty(); refresh(); return true;
  }
  function transformEach(o) {
    const ls = selLayers(); if (!ls.length) { toast('Nothing selected', 'err'); return false; }
    ls.forEach(l => {
      const b = B(l); if (!b) return;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const rnd = o.random ? () => (Math.random() * 2 - 1) : () => 1;
      let m = mat.t(o.dx * rnd(), o.dy * rnd());
      const sx = 1 + (o.sx / 100 - 1) * rnd(), sy = 1 + (o.sy / 100 - 1) * rnd();
      m = mul(m, mat.s(sx, sy, cx, cy));
      if (o.angle) m = mul(m, mat.r(o.angle * Math.PI / 180 * rnd(), cx, cy));
      if (o.flipH) m = mul(m, mat.s(-1, 1, cx, cy));
      if (o.flipV) m = mul(m, mat.s(1, -1, cx, cy));
      if (l.type === 'vector') { V().transformShape(l.shape, m); P.invalidateLayer(l); } else U().xfObj(l, m, null);
    });
    History.pushFull('Transform Each'); P.markDirty(); refresh(); return true;
  }

  /* ============================================================
     LIVE EFFECTS on vector geometry (roughen · zigzag · scribble · transform copies)
     ============================================================ */
  function seeded(seed) { let s = seed | 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function liveLoops(sh) {
    const base = JSON.parse(JSON.stringify(sh)); delete base.live;
    const loops = [V().flattenShape(base)];
    if (base.subs) base.subs.forEach(s => loops.push(V().anchorsToPoly(s, true, 6)));
    const L = sh.live, rnd = seeded(L.seed || 7);
    let out = loops;
    if (L.roughen && L.roughen.size > 0) {
      out = out.map(poly => {
        const res = V().resamplePoly(poly, Math.max(8, Math.round(V().polyLength(poly, true) / Math.max(2, 60 / Math.max(1, L.roughen.detail || 10)))), true);
        return res.map(p => ({ x: p.x + (rnd() * 2 - 1) * L.roughen.size, y: p.y + (rnd() * 2 - 1) * L.roughen.size }));
      });
    }
    if (L.zigzag && L.zigzag.size > 0) {
      out = out.map(poly => {
        const n = Math.max(2, L.zigzag.ridges || 6);
        const res = V().resamplePoly(poly, Math.max(8, Math.round(V().polyLength(poly, true) / Math.max(2, 400 / (n * 4)))), true);
        const o = [];
        for (let i = 0; i < res.length; i++) {
          const a = res[(i - 1 + res.length) % res.length], c = res[(i + 1) % res.length];
          const nx = -(c.y - a.y), ny = c.x - a.x, len = Math.hypot(nx, ny) || 1;
          const s = (i % 2 ? 1 : -1) * L.zigzag.size;
          o.push({ x: res[i].x + nx / len * s, y: res[i].y + ny / len * s });
        }
        return L.zigzag.smooth ? V().chaikin(o, 2, true) : o;
      });
    }
    return out;
  }
  function flattenLive(sh) { try { return liveLoops(sh); } catch (e) { return null; } }
  function liveShapePath(sh) {
    const p = new Path2D();
    const L = sh.live;
    const add = (loops, m) => loops.forEach(poly => {
      const q = new Path2D(); poly.forEach((pt, i) => i ? q.lineTo(pt.x, pt.y) : q.moveTo(pt.x, pt.y)); q.closePath();
      m ? p.addPath(q, new DOMMatrix([m[0], m[1], m[2], m[3], m[4], m[5]])) : p.addPath(q);
    });
    const geomChanged = (L.roughen && L.roughen.size > 0) || (L.zigzag && L.zigzag.size > 0);
    const loops = geomChanged ? liveLoops(sh) : null;
    const basePath = () => { const c = JSON.parse(JSON.stringify(sh)); delete c.live; return P.shapePath(c); };
    if (L.scribble && L.scribble.enabled) {
      /* scribble: hatch lines clipped to the shape, drawn as a stroked path */
      const b = P.shapeBounds(sh), ang = (L.scribble.angle || 30) * Math.PI / 180, gap = Math.max(2, L.scribble.spacing || 6);
      const rnd = seeded(L.seed || 7), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.hypot(b.w, b.h) / 2 + gap;
      const cos = Math.cos(ang), sin = Math.sin(ang), hatch = new Path2D();
      for (let d = -R; d <= R; d += gap) {
        const jit = (rnd() - .5) * gap * (L.scribble.variation ?? .5);
        const x0 = cx + cos * (d + jit) - sin * -R, y0 = cy + sin * (d + jit) + cos * -R;
        const x1 = cx + cos * (d + jit) - sin * R, y1 = cy + sin * (d + jit) + cos * R;
        hatch.moveTo(x0, y0); hatch.lineTo(x1, y1);
      }
      sh._scribbleHatch = hatch;   /* consumed by drawShape wrapper below */
    }
    if (loops) add(loops); else p.addPath(basePath());
    if (L.transform && (L.transform.copies | 0) > 0) {
      const b = P.shapeBounds(sh), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      let m = [1, 0, 0, 1, 0, 0];
      for (let i = 0; i < L.transform.copies; i++) {
        m = mul(m, mat.t(L.transform.dx || 0, L.transform.dy || 0));
        m = mul(m, mat.r((L.transform.angle || 0) * Math.PI / 180, cx, cy));
        m = mul(m, mat.s((L.transform.scale ?? 100) / 100, (L.transform.scale ?? 100) / 100, cx, cy));
        if (loops) add(loops, m); else p.addPath(basePath(), new DOMMatrix([m[0], m[1], m[2], m[3], m[4], m[5]]));
      }
    }
    return p;
  }
  /* scribble is painted by wrapping drawShape: fill becomes a clipped hatch */
  const _drawShape = P.drawShape;
  P.drawShape = function (g, sh, alpha = 1) {
    if (sh.live && sh.live.scribble && sh.live.scribble.enabled) {
      const p = liveShapePath(sh);
      g.save(); g.globalAlpha *= alpha;
      g.clip(p);
      g.strokeStyle = typeof sh.fill === 'string' && sh.fill !== 'none' ? sh.fill : '#1473e6';
      g.lineWidth = sh.live.scribble.width || 1.5; g.lineCap = 'round';
      if (sh._scribbleHatch) g.stroke(sh._scribbleHatch);
      g.restore();
      if (sh.stroke && sh.stroke !== 'none' && sh.strokeWidth > 0) { g.save(); g.globalAlpha *= alpha; g.strokeStyle = sh.stroke; g.lineWidth = sh.strokeWidth; g.stroke(p); g.restore(); }
      return;
    }
    return _drawShape(g, sh, alpha);
  };

  /* ============================================================
     GRAPHIC STYLES  (appearance presets)
     ============================================================ */
  const Styles = {
    list: store('pas.styles', []),
    capture(l) {
      const s = { id: uid(), name: 'Style ' + (this.list.length + 1), effects: JSON.parse(JSON.stringify(l.effects || {})), opacity: l.opacity, blend: l.blend };
      if (l.type === 'vector') { const sh = l.shape; s.fill = sh.fill; s.stroke = sh.stroke; s.strokeWidth = sh.strokeWidth; s.fills = sh.fills; s.strokes = sh.strokes; s.live = sh.live; s.dash = sh.dash; }
      return s;
    },
    saveFrom(l) { const s = this.capture(l); this.list.push(s); save('pas.styles', this.list); return s; },
    apply(s, ls) {
      ls.forEach(l => {
        l.effects = JSON.parse(JSON.stringify(s.effects || {})); if (s.opacity != null) l.opacity = s.opacity; if (s.blend) l.blend = s.blend;
        if (l.type === 'vector' && s.fill !== undefined) { const sh = l.shape; sh.fill = s.fill; sh.stroke = s.stroke; sh.strokeWidth = s.strokeWidth; sh.fills = s.fills ? JSON.parse(JSON.stringify(s.fills)) : undefined; sh.strokes = s.strokes ? JSON.parse(JSON.stringify(s.strokes)) : undefined; sh.live = s.live ? JSON.parse(JSON.stringify(s.live)) : undefined; sh.dash = s.dash; }
        P.invalidateLayer(l);
      });
      History.pushFull('Apply Graphic Style'); P.markDirty(); refresh();
    },
    remove(id) { this.list = this.list.filter(s => s.id !== id); save('pas.styles', this.list); },
    thumb(s) {
      const c = P.makeCanvas(40, 40), g = P.ctx2d(c);
      const sh = { kind: 'rect', x: 8, y: 8, w: 24, h: 24, r: 4, fill: s.fill ?? '#1473e6', stroke: s.stroke ?? 'none', strokeWidth: Math.min(4, s.strokeWidth ?? 0), fills: s.fills, strokes: (s.strokes || []).map(x => ({ ...x, width: Math.min(4, x.width) })) };
      const fx = s.effects || {};
      if (fx.shadow && (fx.shadow.blur || fx.shadow.x || fx.shadow.y)) { g.shadowColor = fx.shadow.color || 'rgba(0,0,0,.6)'; g.shadowBlur = Math.min(6, fx.shadow.blur || 0); g.shadowOffsetX = Math.sign(fx.shadow.x || 0) * 2; g.shadowOffsetY = Math.sign(fx.shadow.y || 0) * 2; }
      try { P.drawShape(g, sh, 1); } catch (e) { }
      return c.toDataURL();
    }
  };

  /* ============================================================
     VIEW: rulers · guides · grid · snapping · smart guides · isolation
     ============================================================ */
  const RULER = 18;
  const guides = () => { const d = doc(); if (!d) return []; d.guides = d.guides || []; return d.guides; };
  let dragGuide = null, smart = [];
  function niceStep(zoom) {
    const u = unit(), base = UNITS[u];
    const want = 70 / zoom / base;   /* ≈70 screen px per labelled tick, in units */
    const pow = Math.pow(10, Math.floor(Math.log10(want)));
    const m = [1, 2, 5, 10].find(k => k * pow >= want) || 10;
    return m * pow * base;   /* px */
  }
  function drawScreenOverlay(g, dpr, vw, vh) {
    if (!doc()) return;
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const zoom = P.View.zoom;
    /* smart guides (world → screen) */
    if (smart.length) {
      g.strokeStyle = '#ff4fd8'; g.lineWidth = 1; g.setLineDash([4, 3]);
      smart.forEach(s => { const a = P.docToScreen(s.x1, s.y1), b = P.docToScreen(s.x2, s.y2); g.beginPath(); g.moveTo(a.sx ?? a.x, a.sy ?? a.y); g.lineTo(b.sx ?? b.x, b.sy ?? b.y); g.stroke(); });
      g.setLineDash([]);
    }
    if (Settings.rulers) {
      const step = niceStep(zoom), sub = step / 5;
      g.fillStyle = '#1c1c20'; g.fillRect(0, 0, vw, RULER); g.fillRect(0, 0, RULER, vh);
      g.strokeStyle = '#3a3a42'; g.beginPath(); g.moveTo(0, RULER + .5); g.lineTo(vw, RULER + .5); g.moveTo(RULER + .5, 0); g.lineTo(RULER + .5, vh); g.stroke();
      g.fillStyle = '#9a9aa6'; g.font = '9px system-ui, sans-serif'; g.textBaseline = 'top';
      const o = P.docToScreen(0, 0), ox = o.sx ?? o.x, oy = o.sy ?? o.y;
      const x0 = Math.floor((RULER - ox) / (zoom * sub)) * sub, x1 = (vw - ox) / zoom;
      g.beginPath();
      for (let x = x0; x <= x1; x += sub) {
        const sx = ox + x * zoom; if (sx < RULER) continue;
        const major = Math.abs(x / step - Math.round(x / step)) < 1e-6;
        g.moveTo(Math.round(sx) + .5, major ? 4 : 12); g.lineTo(Math.round(sx) + .5, RULER);
        if (major) g.fillText(String(Math.round(toUnit(x) * 100) / 100), sx + 3, 2);
      }
      const y0 = Math.floor((RULER - oy) / (zoom * sub)) * sub, y1 = (vh - oy) / zoom;
      for (let y = y0; y <= y1; y += sub) {
        const sy = oy + y * zoom; if (sy < RULER) continue;
        const major = Math.abs(y / step - Math.round(y / step)) < 1e-6;
        g.moveTo(major ? 4 : 12, Math.round(sy) + .5); g.lineTo(RULER, Math.round(sy) + .5);
        if (major) { g.save(); g.translate(2, sy + 3); g.rotate(Math.PI / 2); g.fillText(String(Math.round(toUnit(y) * 100) / 100), 0, -9); g.restore(); }
      }
      g.strokeStyle = '#7a7a86'; g.stroke();
      /* pointer markers */
      const pt = T().pointer; if (pt && pt.over) { g.strokeStyle = '#1473e6'; g.beginPath(); g.moveTo(pt.sx + .5, 0); g.lineTo(pt.sx + .5, RULER); g.moveTo(0, pt.sy + .5); g.lineTo(RULER, pt.sy + .5); g.stroke(); }
      g.fillStyle = '#1c1c20'; g.fillRect(0, 0, RULER, RULER); g.fillStyle = '#777'; g.fillText(unit(), 2, 4);
    }
    if (dragGuide) { g.strokeStyle = Settings.guideColor; g.setLineDash([5, 4]); g.beginPath(); if (dragGuide.axis === 'x') { g.moveTo(dragGuide.s + .5, 0); g.lineTo(dragGuide.s + .5, vh); } else { g.moveTo(0, dragGuide.s + .5); g.lineTo(vw, dragGuide.s + .5); } g.stroke(); g.setLineDash([]); }
    g.restore();
  }
  function drawDocOverlay(g) {
    if (!doc()) return;
    const z = P.View.zoom;
    if (Settings.grid) {
      const gs = Math.max(2, Settings.gridSize || 32);
      g.save(); g.strokeStyle = 'rgba(120,160,255,.18)'; g.lineWidth = 1 / z; g.beginPath();
      for (let x = 0; x <= doc().width; x += gs) { g.moveTo(x, 0); g.lineTo(x, doc().height); }
      for (let y = 0; y <= doc().height; y += gs) { g.moveTo(0, y); g.lineTo(doc().width, y); }
      g.stroke();
      g.strokeStyle = 'rgba(120,160,255,.38)'; g.beginPath();
      for (let x = 0; x <= doc().width; x += gs * 4) { g.moveTo(x, 0); g.lineTo(x, doc().height); }
      for (let y = 0; y <= doc().height; y += gs * 4) { g.moveTo(0, y); g.lineTo(doc().width, y); }
      g.stroke(); g.restore();
    }
    if (Settings.guides !== false && guides().length) {
      g.save(); g.strokeStyle = Settings.guideColor || '#36c6ff'; g.lineWidth = 1 / z; g.beginPath();
      guides().forEach(gd => { if (gd.axis === 'x') { g.moveTo(gd.pos, -1e5); g.lineTo(gd.pos, 1e5); } else { g.moveTo(-1e5, gd.pos); g.lineTo(1e5, gd.pos); } });
      g.stroke(); g.restore();
    }
    /* multi-selection outlines */
    const ids = selIds();
    if (ids.length > 1) {
      g.save(); g.strokeStyle = 'rgba(80,150,255,.8)'; g.lineWidth = 1 / z; g.setLineDash([3 / z, 3 / z]);
      doc().layers.forEach(l => { if (!ids.includes(l.id) || !l.visible) return; const b = B(l); if (b) g.strokeRect(b.x, b.y, b.w, b.h); });
      const ub = unionBounds(doc().layers.filter(l => ids.includes(l.id)));
      if (ub) { g.setLineDash([]); g.strokeStyle = 'rgba(80,150,255,.5)'; g.strokeRect(ub.x - 4 / z, ub.y - 4 / z, ub.w + 8 / z, ub.h + 8 / z); }
      g.restore();
    }
  }
  /* snapping — wraps P.screenToDoc for pointer input of drawing/editing tools */
  const NO_SNAP_TOOLS = new Set(['hand', 'zoom', 'rotateview', 'brush', 'pencil', 'eraser', 'clone', 'heal', 'blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'blobbrush', 'paintbrush', 'warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle', 'lasso', 'quick', 'magic', 'eyedropper', 'symbolsprayer']);
  const _s2d = P.screenToDoc;
  let snapIndicator = null;
  P.screenToDoc = function (sx, sy) {
    const pt = _s2d(sx, sy);
    if (!doc() || !(Settings.snapGrid || Settings.snapPoint || Settings.snapPixel)) return pt;
    const act = T() && T().active; if (!act || NO_SNAP_TOOLS.has(act)) return pt;
    const z = P.View.zoom, tol = 7 / z;
    let x = pt.x, y = pt.y, hit = false;
    if (Settings.snapPoint) {
      let best = tol, bx = null, by = null;
      const consider = (px, py) => { const d = Math.hypot(px - pt.x, py - pt.y); if (d < best) { best = d; bx = px; by = py; } };
      const cands = [];
      guides().forEach(gd => { if (gd.axis === 'x' && Math.abs(gd.pos - pt.x) < tol) { x = gd.pos; hit = true; } if (gd.axis === 'y' && Math.abs(gd.pos - pt.y) < tol) { y = gd.pos; hit = true; } });
      const al = P.activeLayer();
      doc().layers.forEach(l => {
        if (!l.visible || l === al && T().drag && Object.keys(T().drag).length) return;
        if (l.type === 'vector' && l.shape && l.shape.kind === 'path') l.shape.anchors.forEach(a => cands.push(a));
        const b = B(l); if (b) cands.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x + b.w / 2, y: b.y + b.h / 2 });
        if (cands.length > 4000) return;
      });
      cands.forEach(c => consider(c.x, c.y));
      if (bx != null) { x = bx; y = by; hit = true; }
    }
    if (!hit && Settings.snapGrid) { const gs = Math.max(2, Settings.gridSize || 32); const gx = Math.round(pt.x / gs) * gs, gy = Math.round(pt.y / gs) * gs; if (Math.abs(gx - pt.x) < tol) x = gx; if (Math.abs(gy - pt.y) < tol) y = gy; }
    if (Settings.snapPixel) { x = Math.round(x); y = Math.round(y); }
    snapIndicator = (x !== pt.x || y !== pt.y) ? { x, y } : null;
    return { x, y };
  };
  /* smart guides: computed while the move tool drags the active object */
  function updateSmart() {
    smart = [];
    if (!Settings.smartGuides || !doc() || !T().pointer || !T().pointer.down) return;
    if (!['move', 'groupselect', 'object'].includes(T().active)) return;
    const al = P.activeLayer(); const b = al && B(al); if (!b) return;
    const z = P.View.zoom, tol = 4 / z;
    const mine = { xs: [b.x, b.x + b.w / 2, b.x + b.w], ys: [b.y, b.y + b.h / 2, b.y + b.h] };
    const others = doc().layers.filter(l => l !== al && l.visible && !selIds().includes(l.id)).slice(-60);
    others.push({ _ab: true });
    for (const l of others) {
      const ob = l._ab ? { x: 0, y: 0, w: doc().width, h: doc().height } : B(l); if (!ob) continue;
      const oxs = [ob.x, ob.x + ob.w / 2, ob.x + ob.w], oys = [ob.y, ob.y + ob.h / 2, ob.y + ob.h];
      mine.xs.forEach(x => oxs.forEach(ox => { if (Math.abs(x - ox) < tol) smart.push({ x1: ox, y1: Math.min(b.y, ob.y) - 20 / z, x2: ox, y2: Math.max(b.y + b.h, ob.y + ob.h) + 20 / z }); }));
      mine.ys.forEach(y => oys.forEach(oy => { if (Math.abs(y - oy) < tol) smart.push({ x1: Math.min(b.x, ob.x) - 20 / z, y1: oy, x2: Math.max(b.x + b.w, ob.x + ob.w) + 20 / z, y2: oy }); }));
      if (smart.length > 8) break;
    }
  }
  function bindGuides(stage) {
    const canvas = $('#view');
    canvas.addEventListener('pointerdown', e => {
      if (!Settings.rulers || !doc()) return;
      const r = canvas.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (sx < RULER && sy < RULER) { e.stopImmediatePropagation(); e.preventDefault(); Settings.units = ['px', 'mm', 'cm', 'in', 'pt'][(['px', 'mm', 'cm', 'in', 'pt'].indexOf(unit()) + 1) % 5]; P.saveSettings(); P.requestRender(); toast('Units: ' + Settings.units); return; }
      if (sy < RULER) { dragGuide = { axis: 'y', s: sy }; e.stopImmediatePropagation(); e.preventDefault(); }
      else if (sx < RULER) { dragGuide = { axis: 'x', s: sx }; e.stopImmediatePropagation(); e.preventDefault(); }
      if (dragGuide) { canvas.setPointerCapture(e.pointerId); }
    }, true);
    canvas.addEventListener('pointermove', e => {
      if (dragGuide) { const r = canvas.getBoundingClientRect(); dragGuide.s = dragGuide.axis === 'x' ? e.clientX - r.left : e.clientY - r.top; e.stopImmediatePropagation(); P.requestRender(); return; }
      updateSmart();
    }, true);
    canvas.addEventListener('pointerup', e => {
      smart = [];
      if (!dragGuide) return;
      const r = canvas.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
      const d = _s2d(sx, sy);
      if (dragGuide.axis === 'x' && sx > RULER) guides().push({ axis: 'x', pos: Math.round(d.x * 10) / 10 });
      if (dragGuide.axis === 'y' && sy > RULER) guides().push({ axis: 'y', pos: Math.round(d.y * 10) / 10 });
      dragGuide = null; e.stopImmediatePropagation(); History.pushFull('Add Guide'); P.requestRender();
    }, true);
  }
  /* isolation mode */
  let iso = null;
  function isolate() {
    const ls = selLayers({ locked: true }); if (!ls.length) { toast('Nothing selected', 'err'); return false; }
    if (iso) exitIsolation(false);
    const ids = new Set(ls.map(l => l.id)); const gids = new Set(ls.map(l => l.groupId).filter(Boolean));
    iso = { prev: doc().layers.map(l => ({ id: l.id, locked: l.locked, opacity: l.opacity })) };
    doc().layers.forEach(l => { if (!ids.has(l.id) && !(l.groupId && gids.has(l.groupId))) { l.locked = true; l.opacity = Math.min(l.opacity, .25); P.invalidateLayer(l); } });
    document.body.classList.add('isolation'); P.markDirty(); refresh(); toast('Isolation mode — Object → Exit Isolation to leave'); return true;
  }
  function exitIsolation(notify = true) {
    if (!iso) return false;
    const m = new Map(iso.prev.map(p => [p.id, p]));
    doc().layers.forEach(l => { const p = m.get(l.id); if (p) { l.locked = p.locked; l.opacity = p.opacity; P.invalidateLayer(l); } });
    iso = null; document.body.classList.remove('isolation'); P.markDirty(); refresh(); if (notify) toast('Exited isolation mode'); return true;
  }

  /* ============================================================
     PANEL DOCK (right side, tabbed) — Window menu toggles tabs
     ============================================================ */
  const PANELS = {};  /* id → {name, render(body)} */
  let openTab = store('pas.panelTab', 'appearance');
  function registerPanel(id, name, render, group) { PANELS[id] = { id, name, render, group }; }
  function dockEl() {
    let sec = $('#studio-dock');
    if (sec) return sec;
    sec = document.createElement('section'); sec.id = 'studio-dock'; sec.className = 'panel';
    sec.innerHTML = `<header class="panel-head"><div id="dock-tabs"></div><button class="mini" id="dock-collapse" data-tip="Collapse panel">▾</button></header><div id="dock-body"></div>`;
    const layers = $('#layers'); layers.parentNode.insertBefore(sec, layers);
    sec.querySelector('#dock-collapse').onclick = () => { sec.classList.toggle('collapsed'); sec.querySelector('#dock-collapse').textContent = sec.classList.contains('collapsed') ? '▸' : '▾'; };
    return sec;
  }
  function showPanel(id) { openTab = id; save('pas.panelTab', id); const d = dockEl(); d.classList.remove('collapsed'); renderDock(); const rp = $('#rightpanel'); if (rp && window.innerWidth < 900) rp.classList.add('open'); }
  function renderDock() {
    if (!Object.keys(PANELS).length) return;
    const d = dockEl();
    const tabs = d.querySelector('#dock-tabs');
    const visible = store('pas.panelTabs', ['appearance', 'align', 'transform', 'pathfinder', 'swatches', 'character']);
    if (!visible.includes(openTab)) visible.push(openTab);
    tabs.innerHTML = visible.filter(id => PANELS[id]).map(id => `<button class="dock-tab${id === openTab ? ' on' : ''}" data-id="${id}">${esc(PANELS[id].name)}</button>`).join('') +
      `<button class="dock-tab more" data-id="__more" title="More panels">⋯</button>`;
    tabs.querySelectorAll('.dock-tab').forEach(b => b.onclick = e => {
      if (b.dataset.id === '__more') { const r = b.getBoundingClientRect(); U().popupMenu(r.left, r.bottom, Object.values(PANELS).map(p => [p.name + (visible.includes(p.id) ? ' ✓' : ''), () => { const v = store('pas.panelTabs', visible); if (!v.includes(p.id)) v.push(p.id); save('pas.panelTabs', v); showPanel(p.id); }])); return; }
      openTab = b.dataset.id; save('pas.panelTab', openTab); renderDock();
    });
    tabs.querySelectorAll('.dock-tab:not(.more)').forEach(b => b.oncontextmenu = e => { e.preventDefault(); const v = visible.filter(x => x !== b.dataset.id); save('pas.panelTabs', v); if (openTab === b.dataset.id) openTab = v[0] || 'appearance'; renderDock(); });
    const body = d.querySelector('#dock-body'); body.innerHTML = '';
    const p = PANELS[openTab]; if (!p) return;
    try { p.render(body); } catch (e) { console.error(e); body.innerHTML = `<p class="hint">Panel error: ${esc(e.message)}</p>`; }
  }
  /* render any registered panel into an arbitrary element (used by the Layers panel tab group) */
  function renderPanelInto(id, body) { const p = PANELS[id]; if (!p || !body) return false; body.innerHTML = ''; try { p.render(body); } catch (e) { console.error(e); body.innerHTML = `<p class="hint">Panel error: ${esc(e.message)}</p>`; } return true; }
  let dockTimer = null;
  function refresh() { if (U().renderLayers) U().renderLayers(); if (U().renderProps) U().renderProps(); clearTimeout(dockTimer); dockTimer = setTimeout(renderDock, 30); P.requestRender(); }

  /* ---- small field builders ---- */
  const F = {
    num: (label, v, cb, o = {}) => { const w = document.createElement('label'); w.className = 'fld inline'; w.innerHTML = `<span>${label}</span><input type="number" step="${o.step ?? 1}" ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''} value="${v}">${o.unit ? `<em class="unit">${o.unit}</em>` : ''}`; const i = w.querySelector('input'); i.onchange = () => cb(parseFloat(i.value) || 0); i.onkeydown = e => e.stopPropagation(); return w; },
    range: (label, v, min, max, cb, o = {}) => { const w = document.createElement('label'); w.className = 'fld'; w.innerHTML = `<span>${label} <output>${v}${o.unit || ''}</output></span><input type="range" min="${min}" max="${max}" step="${o.step ?? 1}" value="${v}">`; const i = w.querySelector('input'), out = w.querySelector('output'); i.oninput = () => { out.textContent = i.value + (o.unit || ''); cb(parseFloat(i.value), false); }; i.onchange = () => cb(parseFloat(i.value), true); return w; },
    color: (label, v, cb) => { const w = document.createElement('label'); w.className = 'fld inline'; const isNone = !v || v === 'none' || typeof v === 'object'; w.innerHTML = `<span>${label}</span><input type="color" value="${isNone ? '#000000' : esc(v)}"><button class="mini${isNone ? ' on' : ''}" title="None">∅</button>`; const i = w.querySelector('input'), nb = w.querySelector('button'); i.oninput = () => { nb.classList.remove('on'); cb(i.value, false); }; i.onchange = () => cb(i.value, true); nb.onclick = () => { nb.classList.add('on'); cb('none', true); }; return w; },
    check: (label, v, cb) => { const w = document.createElement('label'); w.className = 'fld inline chk'; w.innerHTML = `<input type="checkbox" ${v ? 'checked' : ''}><span>${label}</span>`; w.querySelector('input').onchange = e => cb(e.target.checked); return w; },
    select: (label, v, opts, cb) => { const w = document.createElement('label'); w.className = 'fld inline'; w.innerHTML = `<span>${label}</span><select>${opts.map(o => `<option value="${esc(o[0] ?? o)}" ${(o[0] ?? o) == v ? 'selected' : ''}>${esc(o[1] ?? o)}</option>`).join('')}</select>`; w.querySelector('select').onchange = e => cb(e.target.value); return w; },
    btn: (label, cb, cls = 'btn') => { const b = document.createElement('button'); b.className = cls; b.innerHTML = label; b.onclick = cb; return b; },
    row: (...els) => { const r = document.createElement('div'); r.className = 'row wrap'; els.forEach(e => e && r.appendChild(e)); return r; },
    h: (t) => { const h = document.createElement('div'); h.className = 'sub-h'; h.textContent = t; return h; },
    hint: (t) => { const h = document.createElement('p'); h.className = 'hint'; h.innerHTML = t; return h; }
  };

  /* ---------------- Appearance panel ---------------- */
  const FX_DEFS = {
    shadow: { name: 'Drop Shadow', def: { x: 4, y: 4, blur: 8, color: '#000000', opacity: .6 } },
    innerShadow: { name: 'Inner Shadow', def: { x: 3, y: 3, blur: 6, color: '#000000', opacity: .6 } },
    glow: { name: 'Outer Glow', def: { blur: 12, color: '#ffffff', opacity: .7 } },
    innerGlow: { name: 'Inner Glow', def: { blur: 10, color: '#ffffff', opacity: .7 } },
    stroke: { name: 'Outer Stroke', def: { size: 3, color: '#000000', opacity: 1 } },
    overlay: { name: 'Colour Overlay', def: { color: '#1473e6', opacity: .5 } },
    blur: { name: 'Gaussian Blur', def: { radius: 4 } },
    feather: { name: 'Feather', def: { radius: 6 } }
  };
  const LIVE_DEFS = {
    roughen: { name: 'Roughen', def: { size: 4, detail: 10 } },
    zigzag: { name: 'Zig Zag', def: { size: 6, ridges: 4, smooth: false } },
    scribble: { name: 'Scribble', def: { enabled: true, angle: 30, spacing: 6, width: 1.5, variation: .5 } },
    transform: { name: 'Transform (copies)', def: { copies: 3, dx: 12, dy: 0, angle: 0, scale: 100 } }
  };
  function fxEditor(l, key, spec, obj, onChange) {
    const box = document.createElement('div'); box.className = 'fx-item';
    const head = document.createElement('div'); head.className = 'fx-head';
    head.innerHTML = `<b>${esc(spec.name)}</b><span class="grow"></span><button class="mini" title="Remove effect">✕</button>`;
    head.querySelector('button').onclick = () => { onChange(null, true); };
    box.appendChild(head);
    const add = (k, label, min, max, step = 1) => { if (obj[k] === undefined) return; box.appendChild(F.range(label, obj[k], min, max, (v, done) => { obj[k] = v; onChange(obj, done); }, { step })); };
    add('x', 'Offset X', -60, 60); add('y', 'Offset Y', -60, 60); add('blur', 'Blur', 0, 80); add('radius', 'Radius', 0, 80); add('size', 'Size', 0, 40); add('opacity', 'Opacity', 0, 1, .01);
    add('detail', 'Detail', 1, 60); add('ridges', 'Ridges', 1, 30); add('angle', 'Angle', -180, 180); add('spacing', 'Spacing', 1, 40); add('width', 'Line width', .5, 12, .5); add('variation', 'Variation', 0, 1, .05);
    add('copies', 'Copies', 1, 40); add('dx', 'Move X', -200, 200); add('dy', 'Move Y', -200, 200); add('scale', 'Scale %', 10, 200);
    if (obj.color !== undefined) box.appendChild(F.color('Colour', obj.color, (v, done) => { obj.color = v; onChange(obj, done); }));
    if (obj.smooth !== undefined) box.appendChild(F.check('Smooth', obj.smooth, v => { obj.smooth = v; onChange(obj, true); }));
    return box;
  }
  function renderAppearance(body) {
    const l = P.activeLayer();
    if (!l) { body.appendChild(F.hint('Select a layer to edit its appearance.')); return; }
    const commit = (label, done = true) => { P.invalidateLayer(l); P.markDirty(); if (done) { History.pushFull(label); if (U().renderLayers) U().renderLayers(); } };
    const sel = selLayers();
    body.appendChild(F.h(`${esc(l.name)}${sel.length > 1 ? ` · ${sel.length} selected` : ''}`));
    if (l.type === 'vector' && l.shape) {
      const sh = l.shape;
      /* strokes list (top = main stroke) */
      body.appendChild(F.h('Strokes'));
      const strokeRow = (st, i) => {
        const r = document.createElement('div'); r.className = 'ap-row';
        const c = F.color('', st.color, (v, done) => { st.color = v; commit('Stroke', done); });
        const w = F.num('', st.width, v => { st.width = v; commit('Stroke Width'); }, { min: 0, step: .5 });
        r.appendChild(c); r.appendChild(w);
        if (i >= 0) { const del = F.btn('✕', () => { sh.strokes.splice(i, 1); commit('Remove Stroke'); renderDock(); }, 'mini'); r.appendChild(del); }
        return r;
      };
      const mainStroke = { get color() { return sh.stroke; }, set color(v) { sh.stroke = v; }, get width() { return sh.strokeWidth || 0; }, set width(v) { sh.strokeWidth = v; } };
      body.appendChild(strokeRow(mainStroke, -1));
      (sh.strokes || []).forEach((st, i) => body.appendChild(strokeRow(st, i)));
      body.appendChild(F.row(F.btn('+ Add Stroke', () => { sh.strokes = sh.strokes || []; sh.strokes.push({ color: P.Colors.fg, width: (sh.strokeWidth || 2) + 4, opacity: 1 }); commit('Add Stroke'); renderDock(); }, 'mini'),
        F.select('', sh.dash && sh.dash.length ? 'dashed' : 'solid', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], v => { sh.dash = v === 'solid' ? null : v === 'dashed' ? [Math.max(4, (sh.strokeWidth || 2) * 3), (sh.strokeWidth || 2) * 2] : [1, (sh.strokeWidth || 2) * 2]; commit('Dash'); })));
      body.appendChild(F.h('Fills'));
      const fr = document.createElement('div'); fr.className = 'ap-row';
      if (typeof sh.fill === 'object' && sh.fill) fr.appendChild(F.row(F.hint('Gradient / pattern fill — edit in the Properties panel'), F.btn('Solid', () => { sh.fill = P.Colors.fg; commit('Fill'); renderDock(); }, 'mini')));
      else fr.appendChild(F.color('', sh.fill, (v, done) => { sh.fill = v; commit('Fill', done); }));
      body.appendChild(fr);
      (sh.fills || []).forEach((f, i) => { const r = document.createElement('div'); r.className = 'ap-row'; r.appendChild(F.color('', f.color, (v, done) => { f.color = v; commit('Fill', done); })); r.appendChild(F.range('Opacity', Math.round((f.opacity ?? 1) * 100), 0, 100, (v, done) => { f.opacity = v / 100; commit('Fill Opacity', done); }, { unit: '%' })); r.appendChild(F.btn('✕', () => { sh.fills.splice(i, 1); commit('Remove Fill'); renderDock(); }, 'mini')); body.appendChild(r); });
      body.appendChild(F.row(F.btn('+ Add Fill', () => { sh.fills = sh.fills || []; sh.fills.push({ color: P.Colors.bg, opacity: .6 }); commit('Add Fill'); renderDock(); }, 'mini')));
    }
    /* opacity + blend */
    body.appendChild(F.h('Transparency'));
    body.appendChild(F.range('Opacity', Math.round(l.opacity * 100), 0, 100, (v, done) => { l.opacity = v / 100; P.markDirty(); if (done) { History.pushFull('Opacity'); U().renderLayers(); } }, { unit: '%' }));
    body.appendChild(F.select('Blend', l.blend || 'source-over', [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']], v => { l.blend = v; P.markDirty(); History.pushFull('Blend Mode'); U().renderLayers(); }));
    /* effects */
    body.appendChild(F.h('Effects'));
    l.effects = l.effects || {};
    Object.entries(FX_DEFS).forEach(([k, spec]) => { if (l.effects[k]) body.appendChild(fxEditor(l, k, spec, l.effects[k], (obj, done) => { if (obj === null) { delete l.effects[k]; renderDock(); } commit(spec.name, done); })); });
    if (l.type === 'vector') { l.shape.live = l.shape.live || {}; Object.entries(LIVE_DEFS).forEach(([k, spec]) => { if (l.shape.live[k]) body.appendChild(fxEditor(l, k, spec, l.shape.live[k], (obj, done) => { if (obj === null) { delete l.shape.live[k]; if (!Object.keys(l.shape.live).length) delete l.shape.live; renderDock(); } commit(spec.name, done); })); }); if (l.shape.live && !Object.keys(l.shape.live).length) delete l.shape.live; }
    const addSel = document.createElement('select');
    addSel.innerHTML = `<option value="">+ Add effect…</option><optgroup label="Stylize">${Object.entries(FX_DEFS).map(([k, s]) => `<option value="fx:${k}">${s.name}</option>`).join('')}</optgroup>` + (l.type === 'vector' ? `<optgroup label="Distort & Transform (live)">${Object.entries(LIVE_DEFS).map(([k, s]) => `<option value="live:${k}">${s.name}</option>`).join('')}</optgroup>` : '') + `<optgroup label="3D"><option value="3d:extrude">3D Extrude & Bevel…</option><option value="3d:revolve">3D Revolve…</option><option value="3d:rotate">3D Rotate…</option></optgroup><optgroup label="Warp"><option value="warp:arc">Warp: Arc…</option><option value="warp:flag">Warp: Flag…</option><option value="warp:bulge">Warp: Bulge…</option><option value="warp:fish">Warp: Fish…</option></optgroup>`;
    addSel.onchange = () => {
      const [kind, k] = addSel.value.split(':'); addSel.value = '';
      if (kind === 'fx') { l.effects[k] = JSON.parse(JSON.stringify(FX_DEFS[k].def)); commit('Add ' + FX_DEFS[k].name); renderDock(); }
      else if (kind === 'live') { l.shape.live = l.shape.live || {}; l.shape.live[k] = JSON.parse(JSON.stringify(LIVE_DEFS[k].def)); l.shape.live.seed = Math.floor(Math.random() * 1e6); commit('Add ' + LIVE_DEFS[k].name); renderDock(); }
      else if (kind === '3d') { if (window.Studio3D) Studio3D.dialog(k); else toast('3D module not loaded', 'err'); }
      else if (kind === 'warp') { warpDialog(k); }
    };
    body.appendChild(addSel);
    body.appendChild(F.row(F.btn('Clear Appearance', () => { l.effects = {}; if (l.type === 'vector') { delete l.shape.live; delete l.shape.fills; delete l.shape.strokes; } commit('Clear Appearance'); renderDock(); }, 'mini'), F.btn('Save as Graphic Style', () => { Styles.saveFrom(l); toast('Graphic style saved', 'ok'); showPanel('styles'); }, 'mini')));
  }
  /* ---- Warp (envelope) effect: bakes a warp into the geometry (editable afterwards) ---- */
  function warpDialog(kind) {
    const ls = selLayers().filter(l => l.type === 'vector' || l.type === 'text');
    if (!ls.length) { toast('Select a vector or text object', 'err'); return; }
    let bend = 40, hd = 0, vd = 0;
    const snapshot = ls.map(l => JSON.stringify(l.type === 'vector' ? l.shape : l.text));
    const apply = () => {
      ls.forEach((l, i) => {
        if (l.type === 'text') { if (!V()) return; const sh = V().textToShape(JSON.parse(snapshot[i])); if (!sh) return; l.type = 'vector'; l.shape = sh; delete l.text; }
        const sh = JSON.parse(snapshot[i]); if (l.type === 'vector' && sh.kind) l.shape = sh;
        const loops = [V().flattenShape(l.shape)]; if (l.shape.subs) l.shape.subs.forEach(s => loops.push(V().anchorsToPoly(s, true, 6)));
        const b = V().boundsOfPoly(loops.flat()); const k = bend / 100;
        const f = (p) => {
          const u = (p.x - b.x) / (b.w || 1), v = (p.y - b.y) / (b.h || 1);
          let x = p.x, y = p.y;
          if (kind === 'arc') y += -Math.sin(u * Math.PI) * k * b.h * .5 + k * b.h * .25;
          if (kind === 'flag') y += Math.sin(u * Math.PI * 2) * k * b.h * .25;
          if (kind === 'bulge') y += (v - .5) * Math.sin(u * Math.PI) * k * b.h * .6;
          if (kind === 'fish') y += (v - .5) * (Math.sin(u * Math.PI) - .5) * k * b.h * .8;
          x += (v - .5) * hd / 100 * b.w; y += (u - .5) * vd / 100 * b.h;
          return { x, y };
        };
        const warped = loops.map(poly => V().resamplePoly(poly, Math.max(24, Math.round(V().polyLength(poly, true) / 4)), true).map(f));
        l.shape = { kind: 'path', closed: true, anchors: V().polyToAnchors(warped[0], true), subs: warped.slice(1).map(p => V().polyToAnchors(p, true)), ...styleOf(l.shape) };
        P.invalidateLayer(l);
      });
      P.markDirty();
    };
    apply();
    U().openDialog({
      title: 'Warp: ' + kind[0].toUpperCase() + kind.slice(1), cls: 'narrow',
      body(b) { b.appendChild(F.range('Bend', bend, -100, 100, v => { bend = v; apply(); }, { unit: '%' })); b.appendChild(F.range('Horizontal distortion', hd, -100, 100, v => { hd = v; apply(); }, { unit: '%' })); b.appendChild(F.range('Vertical distortion', vd, -100, 100, v => { vd = v; apply(); }, { unit: '%' })); b.appendChild(F.hint('The warp is baked into editable path geometry (Undo restores the original).')); },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => { ls.forEach((l, i) => { const s = JSON.parse(snapshot[i]); if (s.kind) l.shape = s; else { l.type = 'text'; l.text = s; delete l.shape; } P.invalidateLayer(l); }); P.markDirty(); c(); } }, { label: 'Apply', primary: true, onClick: c => { History.pushFull('Warp ' + kind); refresh(); c(); } }]
    });
  }

  /* ---------------- Align panel ---------------- */
  function renderAlign(body) {
    let to = 'selection';
    const mk = (icon, how, title) => F.btn(icon, () => align(how, to), 'tb al');
    body.appendChild(F.h('Align objects'));
    body.appendChild(F.row(mk('⇤', 'left', 'Left'), mk('↔', 'hcenter', 'H centre'), mk('⇥', 'right', 'Right'), mk('⤒', 'top', 'Top'), mk('↕', 'vcenter', 'V centre'), mk('⤓', 'bottom', 'Bottom')));
    body.appendChild(F.h('Distribute'));
    const sp = { v: 20 };
    body.appendChild(F.row(F.btn('⫴ Horizontal', () => distribute('h'), 'mini'), F.btn('⫵ Vertical', () => distribute('v'), 'mini')));
    body.appendChild(F.row(F.num('Spacing', sp.v, v => sp.v = v, { unit: 'px' }), F.btn('H', () => distribute('h', sp.v), 'mini'), F.btn('V', () => distribute('v', sp.v), 'mini')));
    body.appendChild(F.select('Align to', to, [['selection', 'Selection'], ['artboard', 'Artboard']], v => to = v));
    body.appendChild(F.hint(`${selLayers().length} object(s) selected. Shift / Ctrl-click layers to select several.`));
  }
  /* ---------------- Transform panel ---------------- */
  function renderTransform(body) {
    const ls = selLayers(); const l = P.activeLayer();
    if (!l || !B(l)) { body.appendChild(F.hint('Select an object.')); return; }
    const b = ls.length > 1 ? unionBounds(ls) : B(l);
    const u = unit();
    const apply = (m, label) => transformLayers(ls, m, label);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    body.appendChild(F.h(`${ls.length > 1 ? ls.length + ' objects' : esc(l.name)} · ${u}`));
    body.appendChild(F.row(F.num('X', +toUnit(b.x).toFixed(2), v => apply(mat.t(fromUnit(v) - b.x, 0), 'Move'), { step: .5 }), F.num('Y', +toUnit(b.y).toFixed(2), v => apply(mat.t(0, fromUnit(v) - b.y), 'Move'), { step: .5 })));
    let lock = true;
    body.appendChild(F.row(F.num('W', +toUnit(b.w).toFixed(2), v => { const s = fromUnit(v) / (b.w || 1); apply(mat.s(s, lock ? s : 1, b.x, b.y), 'Resize'); }, { step: .5 }), F.num('H', +toUnit(b.h).toFixed(2), v => { const s = fromUnit(v) / (b.h || 1); apply(mat.s(lock ? s : 1, s, b.x, b.y), 'Resize'); }, { step: .5 })));
    body.appendChild(F.check('Constrain proportions', lock, v => lock = v));
    body.appendChild(F.row(F.num('Rotate °', 0, v => { if (v) apply(mat.r(v * Math.PI / 180, cx, cy), 'Rotate'); }), F.num('Shear °', 0, v => { if (v) apply([1, 0, Math.tan(v * Math.PI / 180), 1, -cy * Math.tan(v * Math.PI / 180), 0], 'Shear'); })));
    body.appendChild(F.row(F.btn('Flip H', () => apply(mat.s(-1, 1, cx, cy), 'Reflect'), 'mini'), F.btn('Flip V', () => apply(mat.s(1, -1, cx, cy), 'Reflect'), 'mini'), F.btn('Rotate 90°', () => apply(mat.r(Math.PI / 2, cx, cy), 'Rotate'), 'mini'), F.btn('Scale…', () => { const o = { dx: 0, dy: 0, sx: 100, sy: 100, angle: 0 }; U().promptDialog('Scale', 'Scale % (uniform)', '150', v => { const s = parseFloat(v) / 100; if (s > 0) apply(mat.s(s, s, cx, cy), 'Scale'); }); }, 'mini')));
    body.appendChild(F.h('Transform Each'));
    const o = { dx: 0, dy: 0, sx: 100, sy: 100, angle: 0, random: false, flipH: false, flipV: false };
    body.appendChild(F.row(F.num('ΔX', 0, v => o.dx = v), F.num('ΔY', 0, v => o.dy = v)));
    body.appendChild(F.row(F.num('Scale X %', 100, v => o.sx = v), F.num('Scale Y %', 100, v => o.sy = v)));
    body.appendChild(F.row(F.num('Angle', 0, v => o.angle = v), F.check('Random', false, v => o.random = v)));
    body.appendChild(F.row(F.btn('Apply to each', () => transformEach(o), 'btn primary')));
  }
  /* ---------------- Pathfinder panel ---------------- */
  function renderPathfinder(body) {
    body.appendChild(F.h('Shape modes'));
    body.appendChild(F.row(...[['Unite', 'unite'], ['Minus Front', 'minusFront'], ['Intersect', 'intersect'], ['Exclude', 'exclude']].map(([n, op]) => F.btn(n, () => Cmd.run('pf.' + op), 'mini'))));
    body.appendChild(F.h('Pathfinders'));
    body.appendChild(F.row(...[['Divide', 'divide'], ['Trim', 'trim'], ['Merge', 'merge'], ['Crop', 'crop'], ['Outline', 'outline'], ['Minus Back', 'minusBack']].map(([n, op]) => F.btn(n, () => Cmd.run('pf.' + op), 'mini'))));
    body.appendChild(F.h('Path'));
    body.appendChild(F.row(F.btn('Offset…', () => Cmd.run('path.offset'), 'mini'), F.btn('Simplify…', () => Cmd.run('path.simplify'), 'mini'), F.btn('Compound', () => Cmd.run('path.compound'), 'mini'), F.btn('Release', () => Cmd.run('path.releaseCompound'), 'mini'), F.btn('Expand', () => Cmd.run('obj.expand'), 'mini')));
    body.appendChild(F.h('Masks'));
    body.appendChild(F.row(F.btn('Clipping Mask', () => Cmd.run('obj.clip'), 'mini'), F.btn('Release Clip', () => Cmd.run('obj.releaseClip'), 'mini'), F.btn('Opacity Mask', () => Cmd.run('obj.opacityMask'), 'mini')));
    body.appendChild(F.hint(`${selLayers().length} object(s) selected. Results are editable paths; strokes are not preserved by shape modes.`));
  }
  /* ---------------- Graphic Styles panel ---------------- */
  function renderStyles(body) {
    const l = P.activeLayer();
    body.appendChild(F.row(F.btn('+ New from selection', () => { if (!l) return toast('Select a layer', 'err'); Styles.saveFrom(l); renderDock(); }, 'mini')));
    if (!Styles.list.length) { body.appendChild(F.hint('No graphic styles yet. Build an appearance, then save it here to re-apply with one click.')); return; }
    const grid = document.createElement('div'); grid.className = 'style-grid';
    Styles.list.forEach(s => {
      const it = document.createElement('div'); it.className = 'style-it'; it.title = s.name;
      it.innerHTML = `<img src="${Styles.thumb(s)}" width="40" height="40"><span>${esc(s.name)}</span>`;
      it.onclick = () => { const ls = selLayers(); if (!ls.length) return toast('Select a layer first', 'err'); Styles.apply(s, ls); };
      it.oncontextmenu = e => { e.preventDefault(); U().popupMenu(e.clientX, e.clientY, [['Rename…', () => U().promptDialog('Rename style', 'Name', s.name, v => { s.name = v; save('pas.styles', Styles.list); renderDock(); })], ['Update from selection', () => { if (!l) return; Object.assign(s, Styles.capture(l), { id: s.id, name: s.name }); save('pas.styles', Styles.list); renderDock(); }], ['Delete', () => { Styles.remove(s.id); renderDock(); }]]); };
      grid.appendChild(it);
    });
    body.appendChild(grid);
    body.appendChild(F.hint('Click to apply to the selection · right-click for options.'));
  }
  /* ---------------- Layers extras: search + isolation strip ---------------- */
  function bindLayerSearch() {
    const head = document.querySelector('#layers .panel-head'); if (!head || $('#layer-search')) return;
    const inp = document.createElement('input'); inp.id = 'layer-search'; inp.type = 'search'; inp.placeholder = 'Filter…'; inp.title = 'Filter layers by name or type (vector, text, raster)';
    inp.onkeydown = e => e.stopPropagation();
    const applyFilter = () => { const q = inp.value.trim().toLowerCase(); document.querySelectorAll('#layer-list .layer').forEach(row => { const l = doc() && doc().layers.find(x => x.id == row.dataset.id); const ok = !q || !l || l.name.toLowerCase().includes(q) || l.type.includes(q) || (q === 'hidden' && !l.visible) || (q === 'locked' && l.locked); row.style.display = ok ? '' : 'none'; }); };
    inp.oninput = applyFilter;
    head.insertBefore(inp, head.querySelector('.pill'));
    Bus.on('layers', () => setTimeout(applyFilter, 0));
    const origRL = U().renderLayers; if (origRL) { const w = () => { origRL(); applyFilter(); }; U().renderLayers = w; }
  }

  /* ============================================================
     COMMANDS + MENUS
     ============================================================ */
  function registerCommands() {
    const ops = [['unite', 'Unite', 'Ctrl+Shift+U'], ['minusFront', 'Minus Front'], ['minusBack', 'Minus Back'], ['intersect', 'Intersect'], ['exclude', 'Exclude'], ['divide', 'Divide'], ['trim', 'Trim'], ['merge', 'Merge'], ['crop', 'Crop'], ['outline', 'Outline']];
    ops.forEach(([op, n, key]) => Cmd.add('pf.' + op, 'Pathfinder: ' + n, () => pathfinder(op), { key, group: 'Object' }));
    Cmd.add('path.offset', 'Offset Path…', () => U().promptDialog('Offset Path', 'Offset (px, negative = inset)', '10', v => offsetPath(parseFloat(v) || 0)), { group: 'Object' });
    Cmd.add('path.simplify', 'Simplify…', () => U().promptDialog('Simplify Path', 'Tolerance (px)', '2', v => simplifyPaths(parseFloat(v) || 1)), { group: 'Object' });
    Cmd.add('path.compound', 'Make Compound Path', makeCompound, { key: 'Ctrl+8', group: 'Object' });
    Cmd.add('path.releaseCompound', 'Release Compound Path', releaseCompound, { key: 'Ctrl+Alt+Shift+8', group: 'Object' });
    Cmd.add('obj.expand', 'Expand Appearance', expandAppearance, { group: 'Object' });
    Cmd.add('obj.clip', 'Make Clipping Mask', makeClipMask, { key: 'Ctrl+7', group: 'Object' });
    Cmd.add('obj.releaseClip', 'Release Clipping Mask', releaseClipMask, { key: 'Ctrl+Alt+7', group: 'Object' });
    Cmd.add('obj.opacityMask', 'Make Opacity Mask', makeOpacityMask, { group: 'Object' });
    Cmd.add('obj.front', 'Bring to Front', () => arrange('front'), { key: 'Ctrl+Shift+]', group: 'Arrange' });
    Cmd.add('obj.forward', 'Bring Forward', () => arrange('forward'), { key: 'Ctrl+]', group: 'Arrange' });
    Cmd.add('obj.backward', 'Send Backward', () => arrange('backward'), { key: 'Ctrl+[', group: 'Arrange' });
    Cmd.add('obj.back', 'Send to Back', () => arrange('back'), { key: 'Ctrl+Shift+[', group: 'Arrange' });
    ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].forEach(h => Cmd.add('align.' + h, 'Align ' + h.replace('hcenter', 'horizontal centre').replace('vcenter', 'vertical centre'), () => align(h), { group: 'Align' }));
    Cmd.add('dist.h', 'Distribute Horizontally', () => distribute('h'), { group: 'Align' });
    Cmd.add('dist.v', 'Distribute Vertically', () => distribute('v'), { group: 'Align' });
    /* nested groups: a selection that contains whole groups nests them inside the new group (Illustrator) */
    Cmd.add('obj.group', 'Group', () => {
      const ls = selLayers({ locked: true }); if (ls.length < 2) return toast('Select two or more layers', 'err');
      const D = doc(); D.groups = D.groups || {}; const G = D.groups; const sel = new Set(ls.map(l => l.id));
      const members = gid => D.layers.filter(l => l.groupId === gid);
      const whole = gid => { if (!G[gid]) return false; const ms = members(gid); const kids = Object.values(G).filter(x => x.parent === gid && x.kind !== 'layer'); return (ms.length || kids.length) && ms.every(l => sel.has(l.id)) && kids.every(k => whole(k.id)); };
      const gid = 'g' + uid(); G[gid] = { id: gid, name: 'Group' };
      const layerId = ls.find(l => l.layerId) ? ls.find(l => l.layerId).layerId : null; if (layerId) G[gid].layerId = layerId;
      ls.forEach(l => {
        /* climb to the outermost wholly-selected group of this object */
        let top = null, g = l.groupId; const seen = new Set();
        while (g && G[g] && !seen.has(g) && whole(g)) { seen.add(g); top = g; g = G[g].parent; }
        if (top) G[top].parent = gid; else l.groupId = gid;
        if (layerId) l.layerId = layerId;
      });
      History.pushFull('Group'); refresh(); return true;
    }, { key: 'Ctrl+G', group: 'Object' });
    Cmd.add('obj.ungroup', 'Ungroup', () => {
      const ls = selLayers({ locked: true }); const D = doc(); const G = D.groups || {}; let n = 0;
      /* ungroup the outermost group of every selected object */
      const roots = new Set();
      ls.forEach(l => { let g = l.groupId, top = null; const seen = new Set(); while (g && G[g] && !seen.has(g)) { seen.add(g); top = g; g = G[g].parent; } if (top) roots.add(top); });
      roots.forEach(r => { const parent = G[r].parent || null; D.layers.forEach(l => { if (l.groupId === r) { l.groupId = parent; n++; } }); Object.values(G).forEach(x => { if (x.parent === r) x.parent = parent; }); delete G[r]; });
      if (!n && !roots.size) return toast('No group selected', 'err'); History.pushFull('Ungroup'); refresh(); return true;
    }, { key: 'Ctrl+Shift+G', group: 'Object' });
    Cmd.add('obj.lock', 'Lock Selection', () => { selLayers().forEach(l => l.locked = true); History.pushFull('Lock'); refresh(); return true; }, { key: 'Ctrl+2', group: 'Object' });
    Cmd.add('obj.unlockAll', 'Unlock All', () => { doc().layers.forEach(l => l.locked = false); History.pushFull('Unlock All'); refresh(); return true; }, { key: 'Ctrl+Alt+2', group: 'Object' });
    Cmd.add('obj.hide', 'Hide Selection', () => { selLayers().forEach(l => { l.visible = false; }); History.pushFull('Hide'); P.markDirty(); refresh(); return true; }, { key: 'Ctrl+3', group: 'Object' });
    Cmd.add('obj.showAll', 'Show All', () => { doc().layers.forEach(l => l.visible = true); History.pushFull('Show All'); P.markDirty(); refresh(); return true; }, { key: 'Ctrl+Alt+3', group: 'Object' });
    Cmd.add('obj.isolate', 'Isolate Selection', isolate, { group: 'Object' });
    Cmd.add('obj.exitIsolate', 'Exit Isolation Mode', exitIsolation, { group: 'Object' });
    Cmd.add('obj.duplicate', 'Duplicate', () => { const ls = selLayers({ locked: true }); if (!ls.length) return false; const made = []; ls.forEach(l => { const nl = cloneLayer(l); if (!nl) return; U().translateObj(nl, 10, 10); doc().layers.splice(P.layerIndex(l.id) + 1, 0, nl); P.invalidateLayer(nl); made.push(nl.id); }); if (made.length) setSel(made, made[made.length - 1]); History.pushFull('Duplicate'); P.markDirty(); refresh(); return true; }, { key: 'Ctrl+Alt+D', group: 'Object' });
    Cmd.add('obj.delete', 'Delete Selection', () => { const ls = selLayers(); if (!ls.length) return false; const ids = new Set(ls.map(l => l.id)); doc().layers = doc().layers.filter(l => !ids.has(l.id)); doc().active = Math.max(0, Math.min(doc().active, doc().layers.length - 1)); doc().selIds = []; History.pushFull('Delete'); P.markDirty(); refresh(); return true; }, { group: 'Object' });
    Cmd.add('obj.transformEach', 'Transform Each…', () => showPanel('transform'), { key: 'Ctrl+Alt+Shift+D', group: 'Object' });
    /* select */
    Cmd.add('sel.all', 'Select All Objects', () => selectWhere(l => isObj(l) && !l.locked, 'all'), { group: 'Select' });
    Cmd.add('sel.none', 'Deselect All', () => { clearSel(); refresh(); return true; }, { group: 'Select' });
    Cmd.add('sel.inverse', 'Inverse Selection', () => { const cur = new Set(selLayers().map(l => l.id)); selectWhere(l => isObj(l) && !l.locked && !cur.has(l.id), 'inverse'); }, { group: 'Select' });
    Cmd.add('sel.sameFill', 'Same Fill Colour', () => { const k = fillKey(P.activeLayer()); if (k == null) return toast('Select a vector or text object', 'err'); selectWhere(l => fillKey(l) === k, 'same fill'); }, { group: 'Select' });
    Cmd.add('sel.sameStroke', 'Same Stroke', () => { const k = strokeKey(P.activeLayer()); if (k == null) return toast('Select a vector object', 'err'); selectWhere(l => strokeKey(l) === k, 'same stroke'); }, { group: 'Select' });
    Cmd.add('sel.sameType', 'Same Object Type', () => { const t = P.activeLayer() && P.activeLayer().type; selectWhere(l => l.type === t, 'same type'); }, { group: 'Select' });
    Cmd.add('sel.text', 'All Text Objects', () => selectWhere(l => l.type === 'text', 'text'), { group: 'Select' });
    Cmd.add('sel.next', 'Next Object Above', () => { const i = doc().active; if (i < doc().layers.length - 1) setSel([doc().layers[i + 1].id], doc().layers[i + 1].id); return true; }, { key: 'Ctrl+Alt+]', group: 'Select' });
    Cmd.add('sel.prevObj', 'Next Object Below', () => { const i = doc().active; if (i > 0) setSel([doc().layers[i - 1].id], doc().layers[i - 1].id); return true; }, { key: 'Ctrl+Alt+[', group: 'Select' });
    /* view */
    const tog = (k, label, after) => Cmd.add('view.' + k, label, () => { Settings[k] = !Settings[k]; P.saveSettings(); after && after(); P.requestRender(); U().buildMenubar(); return true; }, { group: 'View', noRecord: true });
    tog('rulers', 'Show Rulers', () => P.resizeCanvas()); tog('guides', 'Show Guides'); tog('grid', 'Show Grid'); tog('snapGrid', 'Snap to Grid'); tog('snapPoint', 'Snap to Point'); tog('snapPixel', 'Snap to Pixel'); tog('smartGuides', 'Smart Guides');
    Cmd.add('view.clearGuides', 'Clear Guides', () => { doc().guides = []; History.pushFull('Clear Guides'); P.requestRender(); return true; }, { group: 'View' });
    Cmd.add('view.lockGuides', 'Lock Guides', () => { Settings.lockGuides = !Settings.lockGuides; P.saveSettings(); return true; }, { group: 'View' });
    Cmd.add('view.gridSize', 'Grid Size…', () => U().promptDialog('Grid', 'Grid spacing (px)', String(Settings.gridSize || 32), v => { Settings.gridSize = Math.max(2, parseFloat(v) || 32); P.saveSettings(); P.requestRender(); }), { group: 'View', needsDoc: false });
    Cmd.add('view.units', 'Units…', () => U().openDialog({ title: 'Units & Guides', cls: 'narrow', body(b) { b.appendChild(F.select('Units', unit(), ['px', 'pt', 'mm', 'cm', 'in'], v => { Settings.units = v; P.saveSettings(); P.requestRender(); refresh(); })); b.appendChild(F.color('Guide colour', Settings.guideColor || '#36c6ff', v => { Settings.guideColor = v; P.saveSettings(); P.requestRender(); })); b.appendChild(F.num('Grid spacing (px)', Settings.gridSize || 32, v => { Settings.gridSize = Math.max(2, v); P.saveSettings(); P.requestRender(); })); b.appendChild(F.num('Precision (decimals)', Settings.precision ?? 2, v => { Settings.precision = clamp(Math.round(v), 0, 4); P.saveSettings(); })); }, buttons: [{ label: 'Done', primary: true, onClick: c => c() }] }), { group: 'View', needsDoc: false });
    /* window */
    Object.keys(PANELS).forEach(id => Cmd.add('win.' + id, PANELS[id].name, () => showPanel(id), { group: 'Window', needsDoc: false, noRecord: true }));
    Cmd.add('win.shortcuts', 'Keyboard Shortcuts…', () => Keys.editor(), { group: 'Window', needsDoc: false, noRecord: true });
  }
  function registerMenus() {
    const mi = (id, disabled) => { const c = Cmd.map.get(id); return [c.name, c.key || '', () => Cmd.run(id), disabled || (() => !doc())]; };
    const chk = (id, k) => { const c = Cmd.map.get(id); return [c.name, c.key || '', () => Cmd.run(id), null, () => !!Settings[k]]; };
    U().addMenu('Object', [
      mi('obj.group'), mi('obj.ungroup'), mi('obj.duplicate'), mi('obj.delete'), null,
      mi('obj.front'), mi('obj.forward'), mi('obj.backward'), mi('obj.back'), null,
      mi('obj.lock'), mi('obj.unlockAll'), mi('obj.hide'), mi('obj.showAll'), null,
      mi('obj.isolate'), mi('obj.exitIsolate'), null,
      ['Transform Each…', '', () => showPanel('transform')],
      ['Align & Distribute…', '', () => showPanel('align')],
      ['Pathfinder…', '', () => showPanel('pathfinder')], null,
      mi('path.offset'), mi('path.simplify'), mi('path.compound'), mi('path.releaseCompound'), mi('obj.expand'), null,
      mi('obj.clip'), mi('obj.releaseClip'), mi('obj.opacityMask')
    ], 'Filter');
    U().addMenu('Select', [
      mi('sel.all'), mi('sel.none'), mi('sel.inverse'), null, mi('sel.next'), mi('sel.prevObj'), null,
      mi('sel.sameFill'), mi('sel.sameStroke'), mi('sel.sameType'), mi('sel.text')
    ], 'Object');
    U().addMenu('Effect', [
      ['Appearance Panel…', '', () => showPanel('appearance'), () => !doc()],
      ...Object.entries(FX_DEFS).map(([k, s]) => [s.name, '', () => { const ls = selLayers(); if (!ls.length) return toast('Select a layer', 'err'); ls.forEach(l => { l.effects = l.effects || {}; l.effects[k] = JSON.parse(JSON.stringify(s.def)); P.invalidateLayer(l); }); History.pushFull('Add ' + s.name); P.markDirty(); showPanel('appearance'); refresh(); }, () => !doc()]),
      null,
      ...Object.entries(LIVE_DEFS).map(([k, s]) => [s.name + ' (live)', '', () => { const ls = selLayers().filter(l => l.type === 'vector'); if (!ls.length) return toast('Select a vector object', 'err'); ls.forEach(l => { l.shape.live = l.shape.live || {}; l.shape.live[k] = JSON.parse(JSON.stringify(s.def)); l.shape.live.seed = Math.floor(Math.random() * 1e6); P.invalidateLayer(l); }); History.pushFull('Add ' + s.name); P.markDirty(); showPanel('appearance'); refresh(); }, () => !doc()]),
      null,
      ['Warp › Arc…', '', () => warpDialog('arc'), () => !doc()], ['Warp › Flag…', '', () => warpDialog('flag'), () => !doc()], ['Warp › Bulge…', '', () => warpDialog('bulge'), () => !doc()], ['Warp › Fish…', '', () => warpDialog('fish'), () => !doc()],
      null,
      ['3D › Extrude & Bevel…', '', () => window.Studio3D && Studio3D.dialog('extrude'), () => !doc()],
      ['3D › Revolve…', '', () => window.Studio3D && Studio3D.dialog('revolve'), () => !doc()],
      ['3D › Rotate…', '', () => window.Studio3D && Studio3D.dialog('rotate'), () => !doc()]
    ], 'Filter');
    U().addMenuItems('View', [null, chk('view.rulers', 'rulers'), chk('view.guides', 'guides'), chk('view.grid', 'grid'), mi('view.gridSize', () => false), null, chk('view.snapGrid', 'snapGrid'), chk('view.snapPoint', 'snapPoint'), chk('view.snapPixel', 'snapPixel'), chk('view.smartGuides', 'smartGuides'), null, mi('view.clearGuides'), mi('view.units', () => false)]);
    U().addMenu('Window', [
      ...Object.values(PANELS).map(p => [p.name, '', () => showPanel(p.id), null, () => openTab === p.id]),
      null, ['Keyboard Shortcuts…', '', () => Keys.editor(), () => !Settings.shortcuts && !(window.Laptop && Laptop.isOpen())]
    ], 'Help');
  }

  /* ============================================================
     INIT
     ============================================================ */
  function init() {
    registerPanel('appearance', 'Appearance', renderAppearance);
    registerPanel('align', 'Align', renderAlign);
    registerPanel('transform', 'Transform', renderTransform);
    registerPanel('pathfinder', 'Pathfinder', renderPathfinder);
    registerPanel('styles', 'Graphic Styles', renderStyles);
    /* other modules register more panels before init() runs (they load first) */
    (window.__studioPanels || []).forEach(a => registerPanel(...a));
    registerCommands(); registerMenus(); U().buildMenubar();
    bindLayerModifiers(); bindLayerSearch(); bindGuides($('#stage'));
    /* overlay chaining */
    const T0 = T();
    const _ov = T0.drawOverlay, _sov = T0.drawScreenOverlay;
    T0.drawOverlay = g => { _ov && _ov(g); drawDocOverlay(g); };
    T0.drawScreenOverlay = (g, dpr, vw, vh) => { _sov && _sov(g, dpr, vw, vh); drawScreenOverlay(g, dpr, vw, vh); };
    renderDock();
    ['layers', 'history', 'doc', 'sel-objects'].forEach(ev => Bus.on(ev, () => { clearTimeout(dockTimer); dockTimer = setTimeout(renderDock, 40); }));
    Bus.on('doc', () => { iso = null; document.body.classList.remove('isolation'); });
    document.body.classList.toggle('no-shortcuts', !Settings.shortcuts);
    document.body.classList.toggle('android', !!P.Platform.android);
  }

  return {
    init, Cmd, Keys, F, Styles, UNITS, unit, toUnit, fromUnit, fmtU,
    selLayers, setSel, clearSel, selIds, unionBounds, shapeOf, styleOf, B,
    pathfinder, offsetPath, simplifyPaths, makeCompound, releaseCompound, expandAppearance, makeClipMask, releaseClipMask, makeOpacityMask,
    arrange, align, distribute, transformEach, transformLayers, mat, warpDialog, cloneLayer,
    liveShapePath, liveLoops, FX_DEFS, LIVE_DEFS,
    registerPanel, showPanel, renderDock, refresh, isolate, exitIsolation, guides, PANELS, renderPanelInto,
    get snapIndicator() { return snapIndicator; }
  };
})();
window.Studio = Studio;
