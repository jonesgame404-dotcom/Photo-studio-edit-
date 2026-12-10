/* =====================================================================
   PHOTO ART STUDIO — illustrator-ui.js  (v1.2)
   Illustrator-style interface layer:
     · Control bar under the menu (selection label · Fill / Stroke ·
       stroke weight · opacity · X Y W H · align · workspace switcher)
     · Document tab above the canvas  ("Untitled @ 122% (RGB/Preview)")
     · Fill / Stroke indicator at the bottom of the toolbar
       (swap · default · None / Colour / Gradient)
     · Illustrator status bar order (zoom · artboard nav · tool)
     · Workspace presets (Essentials, Painting, Typography, Layout, Tracing)
   Everything binds to the existing engine / Studio APIs; no tool logic
   lives here.
   ===================================================================== */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, cls, html) => { const el = document.createElement(tag); if (cls) el.className = cls; if (html != null) el.innerHTML = html; return el; };
  const P = () => window.PAS, S = () => window.Studio, U = () => window.UI, T = () => window.Tools;
  const doc = () => P() && P().Doc;
  const toast = (m, k) => U() && U().toast && U().toast(m, k);
  const sel = () => { const d = doc(); if (!d) return []; if (S() && S().selLayers) { const ls = S().selLayers(); if (ls && ls.length) return ls; } const a = d.layers[d.active]; return a ? [a] : []; };
  /* members of a Live Paint group are painted per face / edge by the Live Paint tools, so the Fill /
     Stroke squares show (and set) the default colours instead of the member path's own style */
  const inLivePaint = l => { const d = doc(); return !!(l.groupId && d && d.groups && d.groups[l.groupId] && d.groups[l.groupId].livePaint); };
  const vec = ls => ls.filter(l => l.type === 'vector' && l.shape && !inLivePaint(l));
  /* geometry bounds (Illustrator shows the path geometry, not the stroke-padded hit bounds) */
  function geomBounds(l) {
    if (l.type === 'vector' && l.shape && window.VEC && window.VEC.flattenShape && window.VEC.boundsOfPoly) {
      try { const b = window.VEC.boundsOfPoly(window.VEC.flattenShape(l.shape)); if (b && isFinite(b.w) && (b.w > 0 || b.h > 0)) return b; } catch (e) { /* fall through */ }
    }
    return U() && U().objBounds ? U().objBounds(l) : null;
  }
  function boundsOf(ls) {
    let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12;
    ls.forEach(l => { const b = geomBounds(l); if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return x0 > x1 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const fmt = n => (Math.abs(n - Math.round(n)) < .005 ? String(Math.round(n)) : n.toFixed(2));
  const swatchBg = c => !c || c === 'none' ? 'repeating-linear-gradient(45deg,#fff 0 4px,#fff 4px 8px), linear-gradient(135deg,transparent 46%,#e02020 46% 54%,transparent 54%)' : (typeof c === 'string' ? c : '#888');

  /* ------------------------------------------------------------------
     paint model: current Fill / Stroke
     – with a vector selection: the shape's fill / stroke
     – otherwise: Colors.fg (fill) / Colors.bg (stroke) as the defaults
     ------------------------------------------------------------------ */
  let focusPaint = 'fill'; /* which square is in front */
  function paint() {
    const v = vec(sel());
    if (v.length) { const sh = v[0].shape; return { fill: sh.fill == null ? '#fff' : sh.fill, stroke: sh.stroke == null ? 'none' : sh.stroke, width: sh.strokeWidth || 0, vector: true }; }
    const C = P().Colors; return { fill: C.fg, stroke: C.bg, width: 0, vector: false };
  }
  function setPaint(which, color, label) {
    const v = vec(sel());
    if (v.length) {
      v.forEach(l => { const sh = l.shape; if (which === 'fill') { sh.fill = color; if (color !== 'none') delete sh.fills; } else { sh.stroke = color; if (color !== 'none' && !sh.strokeWidth) sh.strokeWidth = 2; if (color !== 'none') delete sh.strokes; } l._vdirty = true; P().invalidateLayer(l); });
      P().History.push(label || (which === 'fill' ? 'Fill' : 'Stroke')); P().Bus.emit('props'); P().Bus.emit('layers'); P().markDirty();
    } else if (color !== 'none') { if (which === 'fill') P().setFg(color); else P().setBg(color); }
    refresh();
  }
  function swapPaint() {
    const v = vec(sel());
    if (v.length) { v.forEach(l => { const sh = l.shape; const f = sh.fill, s = sh.stroke; sh.fill = s == null ? 'none' : s; sh.stroke = f == null ? 'none' : f; if (sh.stroke !== 'none' && !sh.strokeWidth) sh.strokeWidth = 2; const ff = sh.fills; sh.fills = undefined; if (ff) sh.strokes = undefined; l._vdirty = true; P().invalidateLayer(l); }); P().History.push('Swap Fill & Stroke'); P().Bus.emit('props'); P().markDirty(); }
    else { const C = P().Colors; const f = C.fg; P().setFg(C.bg); P().setBg(f); }
    refresh();
  }
  function defaultPaint() {
    const v = vec(sel());
    if (v.length) { v.forEach(l => { const sh = l.shape; sh.fill = '#ffffff'; sh.stroke = '#000000'; sh.strokeWidth = sh.strokeWidth || 1; delete sh.fills; delete sh.strokes; l._vdirty = true; P().invalidateLayer(l); }); P().History.push('Default Fill & Stroke'); P().Bus.emit('props'); P().markDirty(); }
    else { P().setFg('#ffffff'); P().setBg('#000000'); }
    refresh();
  }
  function gradientPaint() {
    const v = vec(sel());
    if (!v.length) { toast('Select a shape to apply a gradient', 'err'); return; }
    if (S() && S().Cmd && S().Cmd.has && S().Cmd.has('win.appearance')) S().Cmd.run('win.appearance');
    else if (S() && S().showPanel) S().showPanel('appearance');
    const sh = v[0].shape;
    if (focusPaint === 'fill' && (!sh.fills || !sh.fills.length)) {
      sh.fills = [{ type: 'linear', angle: 90, stops: [{ pos: 0, color: sh.fill && sh.fill !== 'none' ? sh.fill : '#ffffff' }, { pos: 1, color: '#000000' }], opacity: 1 }];
      v[0]._vdirty = true; P().invalidateLayer(v[0]); P().History.push('Gradient Fill'); P().Bus.emit('props'); P().markDirty();
    }
    toast('Gradient — edit stops in the Appearance panel, or use the Gradient tool (G)');
    refresh();
  }
  /* native colour input: works everywhere incl. Android WebView */
  let colorInput = null;
  function pickColor(which) {
    const cur = paint()[which];
    if (!colorInput) { colorInput = document.createElement('input'); colorInput.type = 'color'; colorInput.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0'; document.body.appendChild(colorInput); }
    colorInput.value = /^#[0-9a-f]{6}$/i.test(cur || '') ? cur : '#ffffff';
    colorInput.oninput = () => setPaint(which, colorInput.value, which === 'fill' ? 'Fill colour' : 'Stroke colour');
    colorInput.onchange = () => setPaint(which, colorInput.value, which === 'fill' ? 'Fill colour' : 'Stroke colour');
    try { colorInput.showPicker ? colorInput.showPicker() : colorInput.click(); } catch (e) { colorInput.click(); }
  }

  /* ------------------------------------------------------------------
     CONTROL BAR
     ------------------------------------------------------------------ */
  let bar, elLabel, elFill, elStroke, elWeight, elOpacity, elX, elY, elW, elH, elWs, tabEl, tabName, railFS, abEl;
  function buildControlBar() {
    bar = $('#controlbar'); if (!bar) { bar = h('div'); bar.id = 'controlbar'; $('#topbar').after(bar); }
    bar.innerHTML = '';
    elLabel = h('span', 'cb-label', 'No Selection'); bar.appendChild(elLabel);
    bar.appendChild(h('span', 'cb-sep'));
    /* fill / stroke */
    const g1 = h('div', 'cb-group');
    g1.appendChild(h('span', 'cb-txt', 'Fill'));
    elFill = h('button', 'cb-swatch'); elFill.title = 'Fill colour'; elFill.onclick = () => { focusPaint = 'fill'; pickColor('fill'); };
    g1.appendChild(elFill);
    g1.appendChild(h('span', 'cb-txt', 'Stroke'));
    elStroke = h('button', 'cb-swatch stroke'); elStroke.title = 'Stroke colour'; elStroke.onclick = () => { focusPaint = 'stroke'; pickColor('stroke'); };
    g1.appendChild(elStroke);
    elWeight = h('input', 'cb-num'); elWeight.type = 'number'; elWeight.min = 0; elWeight.max = 400; elWeight.step = .5; elWeight.title = 'Stroke weight';
    elWeight.addEventListener('change', () => { const v = vec(sel()); if (!v.length) return; const w = Math.max(0, +elWeight.value || 0); v.forEach(l => { l.shape.strokeWidth = w; if (w > 0 && (!l.shape.stroke || l.shape.stroke === 'none')) l.shape.stroke = '#000000'; l._vdirty = true; P().invalidateLayer(l); }); P().History.push('Stroke weight'); P().Bus.emit('props'); P().markDirty(); refresh(); });
    g1.appendChild(elWeight); g1.appendChild(h('span', 'cb-unit', 'pt'));
    bar.appendChild(g1);
    bar.appendChild(h('span', 'cb-sep'));
    /* opacity */
    const g2 = h('div', 'cb-group');
    g2.appendChild(h('span', 'cb-txt', 'Opacity'));
    elOpacity = h('input', 'cb-num'); elOpacity.type = 'number'; elOpacity.min = 0; elOpacity.max = 100; elOpacity.step = 1; elOpacity.title = 'Opacity';
    elOpacity.addEventListener('change', () => { const ls = sel(); if (!ls.length) return; const o = Math.max(0, Math.min(100, +elOpacity.value || 0)) / 100; ls.forEach(l => { l.opacity = o; P().invalidateLayer(l); }); P().History.push('Opacity'); P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty(); });
    g2.appendChild(elOpacity); g2.appendChild(h('span', 'cb-unit', '%'));
    bar.appendChild(g2);
    bar.appendChild(h('span', 'cb-sep'));
    /* transform */
    const g3 = h('div', 'cb-group cb-xf');
    const num = (lab, title) => { g3.appendChild(h('span', 'cb-txt', lab)); const i = h('input', 'cb-num'); i.type = 'number'; i.step = 1; i.title = title; g3.appendChild(i); return i; };
    elX = num('X', 'X position'); elY = num('Y', 'Y position'); elW = num('W', 'Width'); elH = num('H', 'Height');
    const applyXf = () => {
      const ls = sel(); const b = boundsOf(ls); if (!b || !ls.length || !window.VEC) return;
      const nx = +elX.value, ny = +elY.value, nw = Math.max(1, +elW.value), nh = Math.max(1, +elH.value);
      const sx = nw / Math.max(1e-6, b.w), sy = nh / Math.max(1e-6, b.h);
      let changed = false;
      ls.forEach(l => {
        if (Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6) { if (U().xfObj(l, window.VEC.matScale(sx, sy, b.x, b.y), 'Scale')) changed = true; }
        if (Math.abs(nx - b.x) > 1e-6 || Math.abs(ny - b.y) > 1e-6) { if (U().xfObj(l, [1, 0, 0, 1, nx - b.x, ny - b.y], 'Move')) changed = true; }
      });
      if (changed) { P().History.push('Transform'); P().Bus.emit('props'); P().Bus.emit('layers'); P().markDirty(); }
      refresh();
    };
    [elX, elY, elW, elH].forEach(i => i.addEventListener('change', applyXf));
    bar.appendChild(g3);
    bar.appendChild(h('span', 'cb-sep'));
    /* align */
    const g4 = h('div', 'cb-group cb-align');
    const AL = [['left', 'Align left', 'M4 3v18M8 7h10v4H8M8 13h6v4H8'], ['hcenter', 'Align horizontal centre', 'M12 3v18M6 7h12v4H6M8 13h8v4H8'], ['right', 'Align right', 'M20 3v18M6 7h10v4H6M10 13h6v4h-6'], ['top', 'Align top', 'M3 4h18M7 8h4v10H7M13 8h4v6h-4'], ['vcenter', 'Align vertical centre', 'M3 12h18M7 6h4v12H7M13 8h4v8h-4'], ['bottom', 'Align bottom', 'M3 20h18M7 6h4v10H7M13 10h4v6h-4']];
    AL.forEach(([id, tip, d]) => { const b = h('button', 'cb-ib', `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`); b.title = tip; b.onclick = () => { if (S() && S().Cmd) S().Cmd.run('align.' + id); }; g4.appendChild(b); });
    bar.appendChild(g4);
    bar.appendChild(h('span', 'grow'));
    /* workspace switcher */
    elWs = h('button', 'cb-ws', `<span>${WS.current}</span> ▾`); elWs.title = 'Workspace';
    elWs.onclick = e => { e.stopPropagation(); openWsMenu(); };
    bar.appendChild(elWs);
    /* arrange documents / screen mode */
    const scr = h('button', 'cb-ib cb-screen', '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 21h8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'); scr.title = 'Change screen mode (F)';
    scr.onclick = () => U().cycleScreenMode && U().cycleScreenMode(); bar.appendChild(scr);
  }

  /* ------------------------------------------------------------------
     WORKSPACES (Illustrator-style presets)
     ------------------------------------------------------------------ */
  const WS = {
    current: (() => { try { return localStorage.getItem('pas.workspace') || 'Essentials'; } catch (e) { return 'Essentials'; } })(),
    list: {
      'Essentials': { panel: 'appearance' },
      'Essentials Classic': { panel: 'appearance', classic: true },
      'Painting': { panel: 'swatches' },
      'Typography': { panel: 'character' },
      'Layout': { panel: 'align' },
      'Tracing': { panel: 'links' },
      'Web': { panel: 'transform' }
    }
  };
  function applyWorkspace(name, announce) {
    const ws = WS.list[name]; if (!ws) return;
    WS.current = name; try { localStorage.setItem('pas.workspace', name); } catch (e) { /* ignore */ }
    if (S() && S().showPanel) {
      const rp = $('#rightpanel'); const wasOpen = rp && rp.classList.contains('open');
      try { S().showPanel(ws.panel); } catch (e) { /* panel may not exist */ }
      /* on phones showPanel slides the side panel in — only keep it open when the user asked for the workspace */
      if (rp && innerWidth < 900 && !announce && !wasOpen) rp.classList.remove('open');
    }
    document.body.classList.toggle('ws-classic', !!ws.classic);
    if (elWs) elWs.firstElementChild.textContent = name;
    if (announce) toast(name + ' workspace');
  }
  function openWsMenu() {
    document.querySelectorAll('.cb-pop').forEach(p => p.remove());
    const pop = h('div', 'cb-pop');
    Object.keys(WS.list).forEach(n => { const b = h('button', null, `<span class="chk">${n === WS.current ? '✓' : ''}</span>${n}`); b.onclick = () => { pop.remove(); applyWorkspace(n, true); }; pop.appendChild(b); });
    pop.appendChild(h('div', 'sep'));
    const r = h('button', null, '<span class="chk"></span>Reset ' + WS.current); r.onclick = () => { pop.remove(); const rp = $('#rightpanel'); if (rp) rp.classList.remove('open'); document.body.classList.remove('mode-full', 'mode-screen'); applyWorkspace(WS.current, true); }; pop.appendChild(r);
    const k = h('button', null, '<span class="chk"></span>Keyboard Shortcuts…'); k.onclick = () => { pop.remove(); S() && S().Keys && S().Keys.editor(); }; pop.appendChild(k);
    const rc = elWs.getBoundingClientRect(); pop.style.top = rc.bottom + 4 + 'px'; pop.style.right = (innerWidth - rc.right) + 'px';
    document.body.appendChild(pop);
    const off = ev => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  }

  /* ------------------------------------------------------------------
     DOCUMENT TAB  +  TOOLBAR FILL/STROKE  +  STATUS BAR
     ------------------------------------------------------------------ */
  function buildDocTab() {
    tabEl = $('#doctabs'); if (!tabEl) { tabEl = h('div'); tabEl.id = 'doctabs'; const stage = $('#stage'); stage.parentElement.insertBefore(tabEl, stage); }
    tabEl.innerHTML = '';
    const tab = h('div', 'doctab on');
    tabName = h('span', 'doctab-name', 'Untitled');
    const x = h('button', 'doctab-x', '×'); x.title = 'Close document';
    x.onclick = () => { if (!doc()) return; if (U().confirmDialog) U().confirmDialog('Close document', 'Close this document? Unsaved changes are kept in autosave/recovery.', closeDoc, 'Close'); else if (confirm('Close this document?')) closeDoc(); };
    tab.append(tabName, x);
    tabEl.appendChild(tab);
    const plus = h('button', 'doctab-new', '+'); plus.title = 'New document (Ctrl+N)'; plus.onclick = () => U().newDocDialog && U().newDocDialog();
    tabEl.appendChild(plus);
  }
  function closeDoc() {
    if (window.saveProjectQuick) { try { window.saveProjectQuick(); } catch (e) { /* ignore */ } }
    if (P().closeDocument) P().closeDocument(); else { try { P().Sel && P().Sel.clear && P().Sel.clear(); } catch (e) { /* ignore */ } P().Doc = null; P().History.reset(); P().Bus.emit('doc'); P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty(); P().requestRender(); }
    document.body.classList.remove('has-doc'); refresh();
  }
  function buildRailFS() {
    const rail = $('#toolrail'); if (!rail) return;
    if (!railFS) {
      railFS = h('div', 'rail-fs');
      railFS.innerHTML = `
        <div class="fs-ind">
          <button class="fs-sq fs-stroke" title="Stroke (click to edit · X toggles)"><span class="fs-ring"></span></button>
          <button class="fs-sq fs-fill" title="Fill (click to edit · X toggles)"></button>
          <button class="fs-mini fs-swap" title="Swap Fill and Stroke (Shift+X)"><svg viewBox="0 0 24 24"><path d="M7 4v9a5 5 0 0 0 5 5h8M16 14l4 4-4 4M4 7l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button class="fs-mini fs-def" title="Default Fill and Stroke (D)"><span class="fs-def-a"></span><span class="fs-def-b"></span></button>
        </div>
        <div class="fs-modes">
          <button class="fs-mode fs-color" title="Colour (<)"></button>
          <button class="fs-mode fs-grad" title="Gradient (>)"></button>
          <button class="fs-mode fs-none" title="None (/)"></button>
        </div>`;
      railFS.querySelector('.fs-fill').onclick = () => { if (focusPaint !== 'fill') { focusPaint = 'fill'; refresh(); return; } pickColor('fill'); };
      railFS.querySelector('.fs-stroke').onclick = () => { if (focusPaint !== 'stroke') { focusPaint = 'stroke'; refresh(); return; } pickColor('stroke'); };
      railFS.querySelector('.fs-swap').onclick = swapPaint;
      railFS.querySelector('.fs-def').onclick = defaultPaint;
      railFS.querySelector('.fs-color').onclick = () => pickColor(focusPaint);
      railFS.querySelector('.fs-grad').onclick = gradientPaint;
      railFS.querySelector('.fs-none').onclick = () => setPaint(focusPaint, 'none', focusPaint === 'fill' ? 'No Fill' : 'No Stroke');
    }
    rail.appendChild(railFS);
  }
  function buildStatus() {
    const sb = $('#statusbar'); if (!sb || abEl) return;
    abEl = h('span', 'sb-ab');
    abEl.innerHTML = '<button class="sb-abn" data-d="-1" title="Previous artboard">◀</button><span class="sb-abi">1</span><button class="sb-abn" data-d="1" title="Next artboard">▶</button>';
    abEl.querySelectorAll('.sb-abn').forEach(b => b.onclick = () => {
      const d = +b.dataset.d; const abs = doc() && doc().artboards;
      if (abs && abs.length > 1 && S() && S().Cmd) { const cur = +abEl.querySelector('.sb-abi').textContent - 1; const nx = (cur + d + abs.length) % abs.length; abEl.querySelector('.sb-abi').textContent = String(nx + 1); const a = abs[nx]; if (a && P().zoomToRect) P().zoomToRect(a.x, a.y, a.w, a.h); else if (a) { P().View.panX = -a.x * P().View.zoom; P().View.panY = -a.y * P().View.zoom; P().Bus.emit('view'); P().markDirty(); } }
      else toast('One artboard — add more in Window › Artboards');
    });
    const zoom = $('#status-zoom'); if (zoom) zoom.after(abEl); else sb.prepend(abEl);
  }

  /* ------------------------------------------------------------------
     refresh everything from the current document state
     ------------------------------------------------------------------ */
  let raf = 0;
  function refresh() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; doRefresh(); }); }
  function doRefresh() {
    const d = doc(); const ls = d ? sel() : []; const v = vec(ls);
    document.body.classList.toggle('has-doc', !!d);
    document.body.classList.toggle('paint-stroke', focusPaint === 'stroke');
    /* label */
    let label = 'No Selection';
    if (d && ls.length > 1) label = ls.length + ' Objects';
    else if (d && ls.length === 1) { const l = ls[0]; label = l.type === 'vector' ? ({ rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', path: 'Path', polygon: 'Polygon', star: 'Star' }[l.shape.kind] || 'Path') : l.type === 'text' ? 'Type' : l.type === 'group' ? 'Group' : 'Image'; if (l.name && l.type !== 'vector') label += ' · ' + l.name; }
    if (elLabel) elLabel.textContent = label;
    /* paint */
    const pt = d ? paint() : { fill: '#ffffff', stroke: '#000000', width: 0 };
    if (elFill) { elFill.style.background = swatchBg(pt.fill); elStroke.style.background = swatchBg(pt.stroke); }
    if (elWeight) { elWeight.value = pt.vector ? fmt(pt.width) : ''; elWeight.disabled = !pt.vector; }
    if (elOpacity) { elOpacity.value = ls.length ? Math.round((ls[0].opacity == null ? 1 : ls[0].opacity) * 100) : ''; elOpacity.disabled = !ls.length; }
    const b = ls.length ? boundsOf(ls) : null;
    [elX, elY, elW, elH].forEach((i, k) => { if (!i) return; i.disabled = !b; i.value = b ? fmt([b.x, b.y, b.w, b.h][k]) : ''; });
    if (railFS) {
      railFS.querySelector('.fs-fill').style.background = swatchBg(pt.fill);
      const st = railFS.querySelector('.fs-stroke'); st.style.setProperty('--stroke-c', pt.stroke === 'none' ? 'transparent' : pt.stroke); st.classList.toggle('none', !pt.stroke || pt.stroke === 'none');
      railFS.querySelector('.fs-color').style.background = swatchBg(pt[focusPaint] === 'none' ? '#888' : pt[focusPaint]);
    }
    /* doc tab + status */
    if (tabName) {
      const z = d ? Math.round((P().View.zoom || 1) * 100) : 100;
      tabName.textContent = d ? `${d.name || 'Untitled'} @ ${z}% (RGB/Preview)` : 'No document';
      tabEl.classList.toggle('empty', !d);
    }
    if (abEl) { const n = d && d.artboards ? d.artboards.length : 1; abEl.classList.toggle('multi', n > 1); abEl.title = n + (n === 1 ? ' artboard' : ' artboards'); }
  }

  /* keyboard: Shift+X swap, D default (already in main.js for Colors) — add '<' '>' '/' Illustrator paint modes */
  function onKey(e) {
    if (!P().Settings.shortcuts && !e.virtual) return;
    const t = e.target; if (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ',' || e.key === '<') { e.preventDefault(); pickColor(focusPaint); }
    else if (e.key === '.' || e.key === '>') { e.preventDefault(); gradientPaint(); }
    else if (e.key === '/' ) { e.preventDefault(); setPaint(focusPaint, 'none', focusPaint === 'fill' ? 'No Fill' : 'No Stroke'); }
    else if (e.key === 'X' && e.shiftKey && vec(sel()).length) { e.preventDefault(); swapPaint(); }
  }

  function init() {
    if (!P() || !$('#topbar')) return;
    document.body.classList.add('ai-ui');
    buildControlBar(); buildDocTab(); buildRailFS(); buildStatus();
    applyWorkspace(WS.current, false);
    /* keep the fill/stroke block when the rail is rebuilt (customise dialog) */
    if (T() && T().buildRail && !T().buildRail.__aiWrapped) { const orig = T().buildRail; const w = function () { const r = orig.apply(this, arguments); buildRailFS(); return r; }; w.__aiWrapped = true; T().buildRail = w; }
    ['props', 'layers', 'doc', 'colors', 'view', 'sel', 'sel-objects', 'history', 'tool'].forEach(ev => P().Bus.on(ev, refresh));
    addEventListener('keydown', onKey);
    /* Window › Workspace menu */
    try {
      if (U().addMenuItems) { U().addMenuItems('Window', [null, ...Object.keys(WS.list).map(n => ['Workspace › ' + n, '', () => applyWorkspace(n, true), null, () => WS.current === n])]); U().buildMenubar && U().buildMenubar(); }
      if (S() && S().Cmd) Object.keys(WS.list).forEach(n => S().Cmd.add('ws.' + n.toLowerCase().replace(/\W+/g, '-'), 'Workspace: ' + n, () => applyWorkspace(n, true), { group: 'Window', needsDoc: false, noRecord: true }));
    } catch (e) { console.warn('workspace menu', e); }
    setTimeout(() => { if (P().resizeCanvas) P().resizeCanvas(); refresh(); }, 0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0)); else setTimeout(init, 0);

  window.IllustratorUI = { refresh, paint, setPaint, swapPaint, defaultPaint, pickColor, applyWorkspace, get workspace() { return WS.current; }, get focusPaint() { return focusPaint; }, set focusPaint(v) { focusPaint = v; refresh(); } };
})();
