'use strict';
/* ============================================================
   PHOTO ART STUDIO — ui.js
   Panels · menus · dialogs · color picker · toasts · tooltips
   ============================================================ */
const UI = (() => {
  const P = window.PAS;
  const { Bus, Settings, Colors, Sel, History, View } = P;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

  /* ============================ TOASTS / HINTS ============================ */
  function toast(msg, kind = '') {
    const root = $('#toast-root');
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = msg;
    root.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 350); }, 2400);
  }
  let hintTimer = null;
  function hint(msg) {
    const el = $('#stroke-hint');
    if (!msg) { el.hidden = true; return; }
    el.textContent = msg; el.hidden = false;
    clearTimeout(hintTimer);
    if (msg.length < 60) hintTimer = setTimeout(() => { el.hidden = true; }, 4200);
  }

  /* ============================ TOOLTIPS ============================ */
  function initTooltips() {
    const tip = $('#tooltip');
    let el = null, timer = null;
    const show = (target) => {
      const text = target.dataset.tip; if (!text) return;
      tip.innerHTML = '';
      tip.textContent = text;
      const k = target.dataset.tipkey;
      if (k) { const s = document.createElement('span'); s.className = 'tk'; s.textContent = k; tip.appendChild(s); }
      tip.classList.add('show');
      const r = target.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      let x = r.right + 9, y = r.top + r.height / 2 - tr.height / 2;
      if (x + tr.width > innerWidth - 8) { x = r.left - tr.width - 9; }
      if (x < 6) { x = Math.min(r.left, innerWidth - tr.width - 6); y = r.bottom + 8; }
      if (y < 6) y = 6;
      if (y + tr.height > innerHeight - 6) y = innerHeight - tr.height - 6;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    };
    const hide = () => { tip.classList.remove('show'); clearTimeout(timer); };
    document.addEventListener('pointerover', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t === el) return;
      hide(); el = t;
      if (t) timer = setTimeout(() => show(t), 380);
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('pointerout', e => { if (el && !el.contains(e.relatedTarget)) { hide(); el = null; } });
    addEventListener('scroll', hide, true);
  }

  /* ============================ GENERIC DIALOG ============================ */
  function openDialog({ title, body, buttons, cls = '' }) {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const dlg = document.createElement('div');
    dlg.className = 'dialog ' + cls;
    const head = document.createElement('header');
    head.innerHTML = `<span></span><button class="x" aria-label="Close"><svg class="ic"><use href="#i-close"/></svg></button>`;
    head.querySelector('span').textContent = title;
    dlg.appendChild(head);
    const b = document.createElement('div');
    b.className = 'body';
    dlg.appendChild(b);
    let foot = null;
    if (buttons && buttons.length) {
      foot = document.createElement('footer');
      dlg.appendChild(foot);
    }
    overlay.appendChild(dlg);
    $('#modal-root').appendChild(overlay);
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); (buttons || []).find(x => x.cancel)?.onClick?.(); }
      if (e.key === 'Enter' && !/TEXTAREA|INPUT/.test(document.activeElement.tagName)) {
        const p = (buttons || []).find(x => x.primary);
        if (p) { e.stopPropagation(); p.onClick?.(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    head.querySelector('.x').onclick = () => { close(); (buttons || []).find(x => x.cancel)?.onClick?.(); };
    overlay.addEventListener('pointerdown', e => { if (e.target === overlay) { close(); (buttons || []).find(x => x.cancel)?.onClick?.(); } });
    if (body) typeof body === 'function' ? body(b, close) : b.innerHTML = body;
    if (foot) buttons.forEach(bn => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (bn.primary ? 'primary' : bn.danger ? 'danger' : '');
      btn.textContent = bn.label;
      btn.onclick = () => bn.onClick(close);
      foot.appendChild(btn);
    });
    return { close, root: dlg, body: b };
  }
  function promptDialog(title, label, value, onOk) {
    openDialog({
      title, cls: 'narrow',
      body(b, close) {
        b.innerHTML = `<label class="fld"><span>${label}</span><input type="text" id="pd-input"></label>`;
        const inp = b.querySelector('#pd-input');
        inp.value = value || '';
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
        inp.onkeydown = e => { if (e.key === 'Enter') { onOk(inp.value); close(); } };
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        { label: 'OK', primary: true, onClick: c => { const v = $('#pd-input')?.value; c(); onOk(v); } }
      ]
    });
  }
  function confirmDialog(title, text, onOk, okLabel = 'OK') {
    openDialog({
      title, cls: 'narrow',
      body: `<p style="color:var(--txt2);line-height:1.6">${text}</p>`,
      buttons: [{ label: 'Cancel', onClick: c => c() }, { label: okLabel, primary: true, onClick: c => { c(); onOk(); } }]
    });
  }

  /* ============================ COLOR PICKER ============================ */
  function openColorPicker(target = 'fg') {
    let cur = normalize(target === 'bg' ? Colors.bg : Colors.fg);
    let hue = hexToHsv(cur).h;
    openDialog({
      title: target === 'bg' ? 'Background Colour' : 'Foreground Colour',
      cls: 'narrow',
      body(b, close) {
        b.innerHTML = `
        <div class="picker">
          <canvas id="sv-canvas" width="260" height="190"></canvas>
          <canvas id="hue-canvas" width="34" height="190"></canvas>
        </div>
        <div class="picker-side">
          <div id="cp-preview"></div>
          <div class="hexrow"><span class="fld"><span>Hex</span></span><input type="text" id="cp-hex" maxlength="7"></div>
          <div class="picker-wheel"><canvas id="cp-wheel" width="112" height="112" title="Colour wheel — click to pick hue"></canvas></div>
          <div class="rgbrow" id="cp-rgb">
            <label>R<input type="number" min="0" max="255" data-c="r"></label>
            <label>G<input type="number" min="0" max="255" data-c="g"></label>
            <label>B<input type="number" min="0" max="255" data-c="b"></label>
          </div>
          <div class="rgbrow" id="cp-hsl">
            <label>H<input type="number" min="0" max="360" data-c="h"></label>
            <label>S<input type="number" min="0" max="100" data-c="s"></label>
            <label>L<input type="number" min="0" max="100" data-c="l"></label>
          </div>
          <div class="rgbrow" id="cp-cmyk" title="CMYK (naive conversion)">
            <label>C<input type="number" min="0" max="100" data-c="c"></label>
            <label>M<input type="number" min="0" max="100" data-c="m"></label>
            <label>Y<input type="number" min="0" max="100" data-c="y"></label>
            <label>K<input type="number" min="0" max="100" data-c="k"></label>
          </div>
        </div>
        <div class="fld"><span>Recent</span><div class="recent" id="cp-recent"></div></div>
        <div class="fld"><span>Swatches</span><div class="swatch-row" id="cp-sw"></div></div>`;
        const sv = b.querySelector('#sv-canvas'), hueC = b.querySelector('#hue-canvas');
        const sctx = sv.getContext('2d'), hctx = hueC.getContext('2d');
        const hexIn = b.querySelector('#cp-hex'), prev = b.querySelector('#cp-preview');
        const base = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#000000'];
        const sw = b.querySelector('#cp-sw');
        base.forEach(c => {
          const d = document.createElement('div');
          d.className = 'swatch'; d.style.background = c;
          d.onclick = () => setColor(c);
          sw.appendChild(d);
        });
        const rec = b.querySelector('#cp-recent');
        (Colors.recent || []).slice(0, 16).forEach(c => {
          const d = document.createElement('div');
          d.className = 'swatch'; d.style.background = c;
          d.onclick = () => setColor(c);
          rec.appendChild(d);
        });
        function drawHue() {
          const grd = hctx.createLinearGradient(0, 0, 0, 190);
          for (let i = 0; i <= 360; i += 30) grd.addColorStop(i / 360, `hsl(${i},100%,50%)`);
          hctx.fillStyle = grd; hctx.fillRect(0, 0, 34, 190);
        }
        function drawSV() {
          const { s, v } = hexToHsv(cur);
          sctx.fillStyle = `hsl(${hue},100%,50%)`;
          sctx.fillRect(0, 0, 260, 190);
          let g = sctx.createLinearGradient(0, 0, 260, 0);
          g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
          sctx.fillStyle = g; sctx.fillRect(0, 0, 260, 190);
          g = sctx.createLinearGradient(0, 0, 0, 190);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000');
          sctx.fillStyle = g; sctx.fillRect(0, 0, 260, 190);
          /* marker */
          const x = s * 260, y = (1 - v) * 190;
          sctx.strokeStyle = '#fff'; sctx.lineWidth = 2;
          sctx.beginPath(); sctx.arc(x, y, 7, 0, Math.PI * 2); sctx.stroke();
          sctx.strokeStyle = '#000'; sctx.lineWidth = 1;
          sctx.beginPath(); sctx.arc(x, y, 8.5, 0, Math.PI * 2); sctx.stroke();
        }
        function setColor(c, keepHue) {
          cur = normalize(c);
          if (!keepHue) hue = hexToHsv(cur).h;
          hexIn.value = cur.toUpperCase();
          prev.style.background = cur;
          drawSV();
          if (typeof drawWheel === 'function') drawWheel();
          if (typeof syncInputs === 'function') syncInputs();
        }
        /* hue wheel + RGB / HSL inputs */
        const wheelC = b.querySelector('#cp-wheel');
        const wctx = wheelC.getContext('2d');
        const rgbIns = [...b.querySelectorAll('#cp-rgb input')];
        const hslIns = [...b.querySelectorAll('#cp-hsl input')];
        const cmykIns = [...b.querySelectorAll('#cp-cmyk input')];
        const hexToCmyk = hex => { const { r, g, b: bb } = P.hexToRgb(hex); const k = 1 - Math.max(r, g, bb) / 255; if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 }; return { c: (1 - r / 255 - k) / (1 - k) * 100, m: (1 - g / 255 - k) / (1 - k) * 100, y: (1 - bb / 255 - k) / (1 - k) * 100, k: k * 100 }; };
        const cmykToHex = (c, m, y, k) => P.rgbToHex(Math.round(255 * (1 - c / 100) * (1 - k / 100)), Math.round(255 * (1 - m / 100) * (1 - k / 100)), Math.round(255 * (1 - y / 100) * (1 - k / 100)));
        function drawWheel() {
          const cx = 56, cy = 56, r = 48;
          wctx.clearRect(0, 0, 112, 112);
          for (let a = 0; a < 360; a += 2) {
            wctx.beginPath();
            wctx.strokeStyle = `hsl(${a},100%,50%)`;
            wctx.lineWidth = 13;
            wctx.arc(cx, cy, r, (a - 1.2) * Math.PI / 180, (a + 1.2) * Math.PI / 180);
            wctx.stroke();
          }
          const a = hue * Math.PI / 180;
          wctx.beginPath();
          wctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 6, 0, 7);
          wctx.fillStyle = cur;
          wctx.strokeStyle = '#fff'; wctx.lineWidth = 2;
          wctx.fill(); wctx.stroke();
        }
        function syncInputs() {
          const rgb = P.hexToRgb(cur);
          rgbIns.forEach(i => { i.value = rgb[i.dataset.c]; });
          const hsl = hexToHsl(cur);
          hslIns.forEach(i => { i.value = Math.round(hsl[i.dataset.c]); });
          const cmyk = hexToCmyk(cur);
          cmykIns.forEach(i => { if (document.activeElement !== i) i.value = Math.round(cmyk[i.dataset.c]); });
        }
        wheelC.addEventListener('pointerdown', e => {
          const rc = wheelC.getBoundingClientRect();
          const dx = e.clientX - rc.left - 56, dy = e.clientY - rc.top - 56;
          if (Math.hypot(dx, dy) < 24) return;
          hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
          const hsv = hexToHsv(cur);
          cur = hsvToHex(hue, hsv.s, hsv.v);
          hexIn.value = cur.toUpperCase(); prev.style.background = cur;
          drawSV(); drawWheel(); syncInputs();
        });
        rgbIns.forEach(i => i.oninput = () => {
          const rr = Math.min(255, +rgbIns[0].value || 0), gg = Math.min(255, +rgbIns[1].value || 0), bb = Math.min(255, +rgbIns[2].value || 0);
          setColor(P.rgbToHex(rr, gg, bb));
        });
        cmykIns.forEach(i => i.oninput = () => {
          const v = cmykIns.map(x => Math.max(0, Math.min(100, +x.value || 0)));
          setColor(cmykToHex(v[0], v[1], v[2], v[3]));
        });
        hslIns.forEach(i => i.oninput = () => {
          const hh = Math.min(360, +hslIns[0].value || 0), ss = Math.min(100, +hslIns[1].value || 0) / 100, ll = Math.min(100, +hslIns[2].value || 0) / 100;
          setColor(hslToHex(hh, ss, ll));
        });
        drawHue(); setColor(cur, true); hue = hexToHsv(cur).h; drawSV(); drawWheel(); syncInputs();
        const svPos = e => {
          const r = sv.getBoundingClientRect();
          const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
          cur = hsvToHex(hue, x, 1 - y);
          hexIn.value = cur.toUpperCase(); prev.style.background = cur; drawSV(); drawWheel(); syncInputs();
        };
        const huePos = e => {
          const r = hueC.getBoundingClientRect();
          hue = Math.max(0, Math.min(360, (e.clientY - r.top) / r.height * 360));
          const hsv = hexToHsv(cur);
          cur = hsvToHex(hue, hsv.s, hsv.v);
          hexIn.value = cur.toUpperCase(); prev.style.background = cur; drawSV(); drawWheel(); syncInputs();
        };
        let dragEl = null;
        const down = (el, fn) => e => { e.preventDefault(); dragEl = fn; fn(e); };
        sv.addEventListener('pointerdown', down(sv, svPos));
        hueC.addEventListener('pointerdown', down(hueC, huePos));
        addEventListener('pointermove', e => { if (dragEl) dragEl(e); });
        addEventListener('pointerup', () => dragEl = null);
        hexIn.oninput = () => {
          const v = normalize(hexIn.value);
          if (/^#[0-9a-f]{6}$/.test(v)) setColor(v);
        };
        b._set = c => setColor(c);
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'OK', primary: true, onClick: c => {
            const hex = $('#cp-hex')?.value;
            if (target === 'bg') P.Colors.bg = normalize(hex); else P.Colors.fg = normalize(hex);
            try {
              const i = Colors.recent.indexOf(P.Colors.fg); if (i >= 0) Colors.recent.splice(i, 1);
              Colors.recent.unshift(P.Colors.fg); Colors.recent = Colors.recent.slice(0, 16);
              localStorage.setItem('pas.colors', JSON.stringify(Colors));
            } catch (e) { }
            c(); Bus.emit('colors');
          }
        }
      ]
    });
  }
  function normalize(c) { return P.normalizeHex(c); }
  function hexToHsv(hex) {
    const { r, g, b } = P.hexToRgb(hex);
    const R = r / 255, G = g / 255, B = b / 255;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === R) h = ((G - B) / d) % 6;
      else if (mx === G) h = (B - R) / d + 2; else h = (R - G) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToHex(h, s, v) {
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    let R = 0, G = 0, B = 0;
    if (h < 60) { R = c; G = x; } else if (h < 120) { R = x; G = c; }
    else if (h < 180) { G = c; B = x; } else if (h < 240) { G = x; B = c; }
    else if (h < 300) { R = x; B = c; } else { R = c; B = x; }
    return P.rgbToHex((R + m) * 255, (G + m) * 255, (B + m) * 255);
  }
  function hexToHsl(hex) {
    const { r, g, b } = P.hexToRgb(hex);
    const R = r / 255, G = g / 255, B = b / 255;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
    const l = (mx + mn) / 2;
    let h = 0;
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    if (d) {
      if (mx === R) h = ((G - B) / d) % 6;
      else if (mx === G) h = (B - R) / d + 2; else h = (R - G) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s: s * 100, l: l * 100 };
  }
  function hslToHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let R = 0, G = 0, B = 0;
    if (h < 60) { R = c; G = x; } else if (h < 120) { R = x; G = c; }
    else if (h < 180) { G = c; B = x; } else if (h < 240) { G = x; B = c; }
    else if (h < 300) { R = x; B = c; } else { R = c; B = x; }
    return P.rgbToHex((R + m) * 255, (G + m) * 255, (B + m) * 255);
  }

  /* ============================ PROPERTIES PANEL ============================ */
  let propsCollapsed = false;
  let textFocusHandler = null;
  let cropSyncHandler = null;
  function renderProps() {
    const body = $('#props-body');
    const id = Tools.active;
    const d = Tools.defs[id];
    if (!d) return;
    $('#props-title').textContent = d.name;
    body.classList.toggle('collapsed', propsCollapsed);
    body.innerHTML = '';
    if (!P.Doc) { body.innerHTML = `<p class="hint">Open or create a document to use tools.</p>`; return; }
    body.appendChild(hintBox(d.hint));

    const isSel = ['marquee', 'ellipsem', 'lasso', 'polylasso', 'magic', 'quick', 'object'].includes(id);
    if (isSel) body.appendChild(selModeUI());

    Tools.propsOf(id).forEach(p => body.appendChild(fieldFor(p, id)));

    if (id === 'clone' || id === 'heal') {
      const box = document.createElement('div');
      box.className = 'hint';
      box.innerHTML = `Alt-click on the canvas to sample a source, then paint. <button class="btn sm" id="props-clear-src" style="margin-top:6px">Clear source</button>`;
      body.appendChild(box);
      setTimeout(() => $('#props-clear-src')?.addEventListener('click', () => toast('Click the canvas with Alt to set a new source')), 0);
    }
    if (id === 'crop') body.appendChild(cropUI());
    if (id === 'text') {
      const al = P.activeLayer();
      if (al && al.type === 'text') {
        const box = document.createElement('div');
        box.className = 'hint';
        box.textContent = 'Editing the selected text layer.';
        body.appendChild(box);
      }
    }
    /* ---- contextual panels (tool-specific object / document controls) ---- */
    const al = P.activeLayer();
    if (id === 'artboard') body.appendChild(artboardUI());
    if (id === 'slice' || id === 'sliceselect') body.appendChild(sliceUI());
    if (id.startsWith('symbol')) body.appendChild(symbolUI());
    if (id.startsWith('graph')) {
      if (al && al.type === 'graph') body.appendChild(graphUI(al));
      else body.appendChild(hintBox('Drag on the canvas to create a graph, then edit its data here.'));
    }
    if (id === 'blend' && al && al.type === 'blend') body.appendChild(blendUI(al));
    if (id === 'mesh') {
      if (al && al.type === 'mesh') body.appendChild(meshUI(al));
      else body.appendChild(hintBox('Drag on the canvas over artwork to create a gradient mesh.'));
    }
    if ((id === 'gradient' || id === 'freeformgrad') && al && al.type === 'vector') body.appendChild(gradLayerUI(al));
    const XF_SET = ['move', 'direct', 'object', 'freetransform', 'rotate', 'scale', 'reflect', 'shear', 'reshape', 'width',
      'rect', 'roundrect', 'ellipse', 'line', 'polygon', 'star', 'custom', 'flare', 'arc', 'spiral', 'grid', 'polargrid'];
    if (al && XF_SET.includes(id)) body.appendChild(objectSection(al, id));
    if (id === 'perspective' || id === 'perspectivesel') body.appendChild(hintBox('The grid follows the horizon and vanishing points — drag them on the canvas. Perspective Selection applies foreshortening to objects.'));
    if (id === 'zoom') { }
  }
  function hintBox(text) {
    const el = document.createElement('p');
    el.className = 'hint';
    el.textContent = text || '';
    return el;
  }
  function fieldFor(p, toolId) {
    const st = Tools.ts(toolId);
    const wrap = document.createElement('div');
    const TEXT_FAMILY = ['text', 'areatype', 'typepath', 'vertical', 'varea'];
    const commit = () => {
      Tools.saveTS();
      if (TEXT_FAMILY.includes(toolId)) Tools.syncEditText();
      Bus.emit('props');
    };
    switch (p.t) {
      case 'range': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span>
          <div class="row"><input type="range" min="${p.min}" max="${p.max}" step="${p.step || 1}"><output></output></div>`;
        const inp = wrap.querySelector('input'), out = wrap.querySelector('output');
        inp.value = st[p.k] ?? p.def;
        out.textContent = fmtVal(inp.value, p);
        inp.oninput = () => { st[p.k] = +inp.value; out.textContent = fmtVal(inp.value, p); commit(); };
        inp.onchange = () => { if (toolId === 'text') History.push('Edit Text'); };
        break;
      }
      case 'check': {
        wrap.className = 'chk';
        wrap.innerHTML = `<input type="checkbox"><span>${p.label}</span>`;
        const inp = wrap.querySelector('input');
        inp.checked = st[p.k] ?? p.def;
        inp.onchange = () => { st[p.k] = inp.checked; commit(); };
        break;
      }
      case 'color': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><div class="row"><input type="color"><input type="text" maxlength="7"></div>`;
        const cin = wrap.querySelector('input[type=color]'), tin = wrap.querySelector('input[type=text]');
        cin.value = st[p.k] ?? p.def; tin.value = cin.value.toUpperCase();
        cin.oninput = () => { st[p.k] = cin.value; tin.value = cin.value.toUpperCase(); commit(); };
        tin.onchange = () => { const v = P.normalizeHex(tin.value); st[p.k] = v; cin.value = v; tin.value = v.toUpperCase(); commit(); };
        break;
      }
      case 'seg': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><div class="seg">${p.opts.map(o => `<button data-v="${o}">${o}</button>`).join('')}</div>`;
        const cur = st[p.k] ?? p.def;
        wrap.querySelectorAll('button').forEach(b => {
          b.classList.toggle('on', b.dataset.v === cur);
          b.onclick = () => {
            st[p.k] = b.dataset.v;
            wrap.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
            commit();
          };
        });
        break;
      }
      case 'select': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><select>${p.opts.map(o => `<option>${o}</option>`).join('')}</select>`;
        const sel = wrap.querySelector('select');
        sel.value = st[p.k] ?? p.def;
        sel.onchange = () => { st[p.k] = sel.value; commit(); };
        break;
      }
      case 'textarea': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><textarea rows="3"></textarea>`;
        const ta = wrap.querySelector('textarea');
        ta.value = st[p.k] ?? p.def;
        ta.oninput = () => { st[p.k] = ta.value; commit(); };
        ta.onchange = () => History.push('Edit Text');
        if (textFocusHandler) Bus.off('focus-text', textFocusHandler);
        textFocusHandler = () => { ta.focus(); ta.select(); };
        Bus.on('focus-text', textFocusHandler);
        break;
      }
      case 'btn': {
        wrap.className = 'row';
        const b = document.createElement('button');
        b.className = 'btn sm'; b.textContent = p.btn;
        b.onclick = () => {
          if (p.act === 'fit') P.fitView();
          else if (p.act === '100') P.setZoom(1);
          else if (p.act === 'outlines') convertToOutlines();
          else if (p.act === 'apply-xf' && window.XF) window.XF.applyPropTransform(p);
          else if (typeof p.fn === 'function') p.fn();
          Bus.emit('view');
        };
        wrap.appendChild(b);
        break;
      }
      case 'gradient': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span>`;
        wrap.appendChild(gradientEditor(
          () => st[p.k] || (window.VEC ? window.VEC.defaultGradient(Colors.fg, Colors.bg) : null),
          v => { st[p.k] = v; },
          () => { Tools.saveTS(); Bus.emit('props'); },
          () => History.push('Edit Gradient')
        ));
        break;
      }
      case 'brushlib': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span>`;
        wrap.appendChild(brushLibUI(st));
        break;
      }
      case 'colors': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><div class="row"><button class="swatch" id="pf-fg"></button><button class="swatch" id="pf-bg"></button><span class="hint" style="margin-left:6px">Click to pick</span></div>`;
        wrap.querySelector('#pf-fg').style.background = Colors.fg;
        wrap.querySelector('#pf-bg').style.background = Colors.bg;
        wrap.querySelector('#pf-fg').onclick = () => openColorPicker('fg');
        wrap.querySelector('#pf-bg').onclick = () => openColorPicker('bg');
        break;
      }
      case 'brushpreview': {
        wrap.className = 'fld';
        wrap.innerHTML = `<span>${p.label}</span><canvas class="brush-preview" width="240" height="64" style="width:100%;height:64px;border-radius:6px;background:#fff"></canvas>`;
        const cv = wrap.querySelector('canvas');
        const draw = () => { try { if (window.StudioPro) StudioPro.drawBrushPreview(cv, toolId); } catch (e) { } };
        draw(); wrap._redraw = draw;
        break;
      }
      case 'custom': {
        wrap.className = p.cls || 'fld';
        try { if (typeof p.render === 'function') p.render(wrap, toolId); } catch (err) { console.error(err); }
        break;
      }
      case 'note': {
        if (toolId !== 'clone' && toolId !== 'heal') break;
        break;
      }
    }
    return wrap.children.length ? wrap : document.createTextNode('');
  }
  function fmtVal(v, p) { return `${v}${p.unit || ''}`; }

  /* ============================================================
     CONTEXTUAL UI — objects · artboards · graphs · symbols …
     ============================================================ */
  const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  function objBounds(l) {
    if (!l) return null;
    if (l.type === 'vector' && l.shape) return P.shapeBounds(l.shape);
    if (l.type === 'text' && l.text) return P.textBounds(l.text);
    if (l.type === 'raster') return { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height };
    if (window.VEC) return window.VEC.layerBounds(l);
    return null;
  }
  function translateObj(l, dx, dy) {
    if (l.type === 'vector') P.translateShape(l.shape, dx, dy);
    else if (l.type === 'text') P.translateText(l.text, dx, dy);
    else if (l.type === 'raster') { l.x += dx; l.y += dy; l._pix = true; }
    else if (window.VEC) window.VEC.translateLayer(l, dx, dy);
  }
  function bakeRaster(l, m) {
    const c = P.makeCanvas(l.canvas.width, l.canvas.height);
    const g = P.ctx2d(c);
    g.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    g.drawImage(l.canvas, l.x, l.y);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const g2 = P.ctx2d(l.canvas);
    g2.clearRect(0, 0, l.canvas.width, l.canvas.height);
    g2.drawImage(c, 0, 0);
    l.x = 0; l.y = 0; l._pix = true;
    P.invalidateLayer(l);
  }
  function xfObj(l, m, label) {
    if (!l) return false;
    if (l.type === 'vector') { if (!window.VEC) return false; window.VEC.transformShape(l.shape, m); l._vdirty = true; l._pix = true; }
    else if (l.type === 'text') {
      if (m.length === 8) { toast('Perspective is not supported on text — use Create Outlines first', 'err'); return false; }
      const t = l.text;
      const sx = Math.hypot(m[0], m[1]), rot = Math.atan2(m[1], m[0]);
      const cos = Math.cos(rot), sin = Math.sin(rot);
      const c2 = m[2] * cos + m[3] * sin, d2 = -m[2] * sin + m[3] * cos;
      const nx = m[0] * t.x + m[2] * t.y + m[4], ny = m[1] * t.x + m[3] * t.y + m[5];
      t.x = nx; t.y = ny;
      if (Math.abs(rot) > 1e-6) t.rot = (t.rot || 0) + rot;
      t.sx = (t.sx ?? 1) * sx; t.sy = (t.sy ?? 1) * d2;
      if (Math.abs(c2) > 1e-6) t.skewX = (t.skewX || 0) + Math.atan(c2 / (d2 || 1));
      l._vdirty = true; l._pix = true;
    }
    else if (l.type === 'raster') {
      if (m.length === 8) { toast('Perspective is not supported on raster layers', 'err'); return false; }
      bakeRaster(l, m);
    }
    else { toast('This layer type cannot be transformed', 'err'); return false; }
    P.invalidateLayer(l);
    History.push(label || 'Transform');
    P.markDirty();
    return true;
  }
  function objectSection(l, toolId) {
    const box = document.createElement('div');
    box.className = 'obj-sec';
    const b = objBounds(l);
    if (!b) return box;
    box.innerHTML = `<div class="sec-title">Object</div>
      <div class="grid2">
        <label class="fld"><span>X</span><input type="number" step="1" data-o="x" value="${Math.round(b.x)}"></label>
        <label class="fld"><span>Y</span><input type="number" step="1" data-o="y" value="${Math.round(b.y)}"></label>
        <label class="fld"><span>W</span><input type="number" step="1" min="1" data-o="w" value="${Math.round(b.w)}"></label>
        <label class="fld"><span>H</span><input type="number" step="1" min="1" data-o="h" value="${Math.round(b.h)}"></label>
      </div>
      <label class="fld"><span>Angle</span><div class="row"><input type="range" min="-180" max="180" step="1" data-o="rot" value="0"><output>0°</output></div></label>
      <label class="fld"><span>Opacity</span><div class="row"><input type="range" min="0" max="100" step="1" data-o="op" value="${Math.round((l.opacity ?? 1) * 100)}"><output>${Math.round((l.opacity ?? 1) * 100)}%</output></div></label>
      <div class="row obj-acts">
        <button class="btn sm" data-a="dup">Duplicate</button>
        <button class="btn sm" data-a="front">ToFront</button>
        <button class="btn sm" data-a="back">ToBack</button>
        <button class="btn danger sm" data-a="del">Delete</button>
      </div>`;
    if (l.type === 'vector' && l.shape) {
      const fillVal = typeof l.shape.fill === 'string' ? l.shape.fill : '#1473e6';
      const strVal = typeof l.shape.stroke === 'string' && l.shape.stroke !== 'none' ? l.shape.stroke : '#ffffff';
      const fr = document.createElement('div');
      fr.className = 'grid2';
      fr.innerHTML = `
        <label class="fld"><span>Fill</span><div class="row"><input type="color" data-o="fill" value="${escAttr(fillVal)}"></div></label>
        <label class="fld"><span>Stroke</span><div class="row"><input type="color" data-o="stroke" value="${escAttr(strVal)}"></div></label>
        <label class="fld" style="grid-column:1/-1"><span>Stroke Width</span><div class="row"><input type="range" min="0" max="60" step="1" data-o="sw" value="${l.shape.strokeWidth || 0}"><output>${l.shape.strokeWidth || 0}px</output></div></label>`;
      box.appendChild(fr);
    }
    const inv = () => { if (l.type === 'vector') { l._vdirty = true; } l._pix = true; P.invalidateLayer(l); };
    box.querySelectorAll('[data-o]').forEach(inp => {
      const kind = inp.dataset.o;
      if (inp.type === 'range') {
        inp.oninput = () => {
          const out = inp.nextElementSibling;
          if (out && out.tagName === 'OUTPUT') out.textContent = inp.value + (kind === 'rot' ? '°' : kind === 'op' ? '%' : 'px');
          if (kind === 'op') { l.opacity = +inp.value / 100; P.markDirty(); }
          else if (kind === 'sw' && l.type === 'vector') { l.shape.strokeWidth = +inp.value; inv(); P.markDirty(); }
        };
        inp.onchange = () => History.push('Object Properties');
        if (kind === 'rot') {
          let last = 0;
          inp.oninput = () => {
            const out = inp.nextElementSibling;
            if (out) out.textContent = inp.value + '°';
            const delta = (+inp.value - last) * Math.PI / 180;
            last = +inp.value;
            if (!delta) return;
            const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
            xfObj(l, window.VEC.matRot(delta, cx, cy), 'Rotate');
          };
          inp.onchange = () => { };
        }
      } else if (inp.type === 'color') {
        inp.oninput = () => {
          if (kind === 'fill' && l.type === 'vector') { l.shape.fill = inp.value; inv(); P.markDirty(); }
          if (kind === 'stroke' && l.type === 'vector') { l.shape.stroke = inp.value; if (!l.shape.strokeWidth) l.shape.strokeWidth = 4; inv(); P.markDirty(); }
        };
        inp.onchange = () => History.push('Object Properties');
      } else if (inp.type === 'number' || inp.type === 'text') {
        inp.onchange = () => {
          const v = inp.type === 'number' ? (+inp.value || 0) : inp.value;
          if (kind === 'x') { const dx = v - b.x; translateObj(l, dx, 0); }
          else if (kind === 'y') { const dy = v - b.y; translateObj(l, 0, dy); }
          else if (kind === 'w' && b.w > 0) { const sx = Math.max(.01, v / b.w); xfObj(l, window.VEC.matScale(sx, 1, b.x, b.y), 'Scale'); }
          else if (kind === 'h' && b.h > 0) { const sy = Math.max(.01, v / b.h); xfObj(l, window.VEC.matScale(1, sy, b.x, b.y), 'Scale'); }
          inv(); P.markDirty(); Bus.emit('props');
        };
      }
    });
    box.querySelectorAll('[data-a]').forEach(btn => {
      btn.onclick = () => {
        const a = btn.dataset.a;
        if (a === 'dup') { if (window.UI && UI.dupLayer) UI.dupLayer(); }
        else if (a === 'front') { const i = P.layerIndex(l.id); if (i < P.Doc.layers.length - 1) { P.Doc.layers.splice(i, 1); P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1; History.pushFull('Bring to Front'); Bus.emit('layers'); P.markDirty(); } }
        else if (a === 'back') { const i = P.layerIndex(l.id); if (i > 0) { P.Doc.layers.splice(i, 1); P.Doc.layers.unshift(l); P.Doc.active = 0; History.pushFull('Send to Back'); Bus.emit('layers'); P.markDirty(); } }
        else if (a === 'del') {
          if (P.Doc.layers.length <= 1) { toast('Cannot delete the last layer', 'err'); return; }
          const i = P.layerIndex(l.id);
          P.Doc.layers.splice(i, 1);
          P.Doc.active = Math.max(0, i - 1);
          History.pushFull('Delete Layer');
          Bus.emit('layers'); P.markDirty(); Bus.emit('props');
        }
      };
    });
    return box;
  }

  /* ---------------- gradient editor (shared) ---------------- */
  function gradientEditor(get, set, commit, pushHist) {
    const wrap = document.createElement('div');
    wrap.className = 'ged';
    const sortStops = g => { (g.stops || []).sort((a, b) => (a.t ?? 0) - (b.t ?? 0)); };
    const render = () => {
      const g = get();
      if (!g) return;
      wrap.innerHTML = '';
      const typeRow = document.createElement('div');
      typeRow.className = 'seg';
      ['linear', 'radial', 'freeform'].forEach(tp => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = tp[0].toUpperCase() + tp.slice(1);
        b.classList.toggle('on', (g.type || 'linear') === tp);
        b.onclick = () => {
          const v = get() || {};
          if (tp === 'freeform' && v.type !== 'freeform') {
            v.points = (v.stops || []).map(s => ({ x: (s.t ?? .5) * 100, y: 50, r: 70, color: s.color || '#ffffff', alpha: s.alpha ?? 1 }));
            if (!v.points.length) v.points = [{ x: 50, y: 50, r: 80, color: Colors.fg, alpha: 1 }];
          } else if (v.type === 'freeform' && tp !== 'freeform') {
            v.stops = (v.points || []).map((p, i) => ({ t: i / Math.max(1, (v.points || []).length - 1), color: p.color || '#ffffff', alpha: p.alpha ?? 1 }));
            if (!v.stops || v.stops.length < 2) v.stops = [{ t: 0, color: Colors.fg, alpha: 1 }, { t: 1, color: Colors.bg, alpha: 1 }];
          }
          v.type = tp;
          set(v); commit(); render(); pushHist && pushHist();
        };
        typeRow.appendChild(b);
      });
      wrap.appendChild(typeRow);
      if (g.type !== 'freeform') {
        const ang = document.createElement('div');
        ang.className = 'row ged-angle';
        ang.innerHTML = `<span class="mini-lbl">Angle</span><input type="range" min="0" max="360" value="${g.angle ?? 90}"><output>${g.angle ?? 90}°</output>`;
        const inp = ang.querySelector('input');
        inp.oninput = () => { const v = get(); v.angle = +inp.value; ang.querySelector('output').textContent = inp.value + '°'; set(v); commit(); };
        inp.onchange = () => pushHist && pushHist();
        wrap.appendChild(ang);
      }
      {
        const dr = document.createElement('label');
        dr.className = 'row ged-dither';
        dr.style.cssText = 'gap:6px;align-items:center;font-size:11px;cursor:pointer';
        dr.innerHTML = `<input type="checkbox"${g.dither || P.Settings.gradDither ? ' checked' : ''}${P.Settings.gradDither ? ' disabled' : ''}><span class="mini-lbl" style="min-width:0">Dither (smooth banding)${P.Settings.gradDither ? ' — on globally (View menu)' : ''}</span>`;
        dr.querySelector('input').onchange = ev => { const v = get(); v.dither = ev.target.checked; set(v); commit(); pushHist && pushHist(); };
        wrap.appendChild(dr);
      }
      const stops = document.createElement('div');
      stops.className = 'gstops';
      (g.type === 'freeform' ? (g.points || []) : (g.stops || [])).forEach((s, i, arr) => {
        const row = document.createElement('div');
        row.className = 'gstop';
        if (g.type === 'freeform') {
          row.innerHTML = `<input type="color" value="${escAttr(s.color || '#ffffff')}" title="Colour">
            <input type="range" min="0" max="100" value="${Math.round(s.x ?? 50)}" title="X position" class="mini">
            <input type="range" min="0" max="100" value="${Math.round(s.y ?? 50)}" title="Y position" class="mini">
            <input type="range" min="10" max="250" value="${Math.round(s.r ?? 70)}" title="Point size" class="mini">
            <button class="mini" title="Remove point">×</button>`;
          const [ci, xi, yi, ri, di] = row.querySelectorAll('input,button');
          ci.oninput = () => { s.color = ci.value; set(g); commit(); };
          xi.oninput = () => { s.x = +xi.value; set(g); commit(); };
          yi.oninput = () => { s.y = +yi.value; set(g); commit(); };
          ri.oninput = () => { s.r = +ri.value; set(g); commit(); };
          di.onclick = () => { if (arr.length > 1) { arr.splice(i, 1); set(g); commit(); render(); pushHist && pushHist(); } };
        } else {
          row.innerHTML = `<input type="color" value="${escAttr(s.color || '#000000')}" title="Colour">
            <input type="range" min="0" max="100" value="${Math.round((s.t ?? 0) * 100)}" title="Position">
            <input type="range" min="0" max="100" value="${Math.round((s.alpha ?? 1) * 100)}" title="Opacity" class="mini">
            <button class="mini" title="Remove stop">×</button>`;
          const [ci, pi, ai, di] = row.querySelectorAll('input,button');
          ci.oninput = () => { s.color = ci.value; set(g); commit(); };
          pi.oninput = () => { s.t = +pi.value / 100; set(g); commit(); };
          pi.onchange = () => { sortStops(g); set(g); commit(); render(); pushHist && pushHist(); };
          ai.oninput = () => { s.alpha = +ai.value / 100; set(g); commit(); };
          di.onclick = () => { if (arr.length > 1) { arr.splice(i, 1); set(g); commit(); render(); pushHist && pushHist(); } };
        }
        stops.appendChild(row);
      });
      wrap.appendChild(stops);
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn sm';
      add.textContent = g.type === 'freeform' ? '+ Point' : '+ Stop';
      add.onclick = () => {
        const v = get();
        if (v.type === 'freeform') { (v.points = v.points || []).push({ x: 40 + Math.random() * 20, y: 40 + Math.random() * 20, r: 70, color: Colors.fg, alpha: 1 }); }
        else { (v.stops = v.stops || []).push({ t: .5, color: Colors.fg, alpha: 1 }); sortStops(v); }
        set(v); commit(); render(); pushHist && pushHist();
      };
      wrap.appendChild(add);
    };
    render();
    return wrap;
  }

  /* ---------------- brush library ---------------- */
  const BUILTIN_BRUSHES = [
    { name: 'Soft Round', size: 60, hardness: 15, btype: 'Round' },
    { name: 'Hard Round', size: 30, hardness: 100, btype: 'Round' },
    { name: 'Calligraphy', size: 44, hardness: 100, btype: 'Calligraphy', angle: 45 },
    { name: 'Airbrush', size: 90, hardness: 40, btype: 'Airbrush', flow: 45 },
    { name: 'Marker', size: 36, hardness: 100, btype: 'Marker', angle: 30 },
    { name: 'Spray Can', size: 80, hardness: 100, btype: 'Spray' },
    { name: 'Textured', size: 70, hardness: 90, btype: 'Texture' },
    { name: 'Ink Fine', size: 8, hardness: 100, btype: 'Round', smooth: 85 },
    { name: 'Oil Broad', size: 120, hardness: 65, btype: 'Round', flow: 80 }
  ];
  function brushLibUI(st) {
    const wrap = document.createElement('div');
    const load = () => { try { return JSON.parse(localStorage.getItem('pas.brushlib') || '[]'); } catch (e) { return []; } };
    const saveList = list => { try { localStorage.setItem('pas.brushlib', JSON.stringify(list)); } catch (e) { } };
    const render = () => {
      wrap.innerHTML = '<div class="brushlib"></div>';
      const grid = wrap.querySelector('.brushlib');
      BUILTIN_BRUSHES.concat(load()).forEach(p => {
        const c = document.createElement('button');
        c.type = 'button'; c.className = 'bchip'; c.textContent = p.name;
        c.title = `${p.name} · ${p.size}px · ${p.btype}`;
        c.onclick = () => {
          ['size', 'hardness', 'btype', 'angle', 'flow', 'smooth', 'spacing', 'sizeJitter', 'opacityJitter', 'angleJitter', 'opacity'].forEach(k => { if (p[k] !== undefined) st[k] = p[k]; });
          Tools.saveTS(); Bus.emit('props');
          Bus.emit('toast', `Brush: ${p.name}`);
        };
        grid.appendChild(c);
      });
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<input type="text" placeholder="Custom brush name" style="min-width:0;flex:1"><button class="btn sm">Save Custom</button>`;
      row.querySelector('button').onclick = () => {
        const nm = row.querySelector('input').value.trim() || 'Custom Brush';
        const list = load();
        list.push({ name: nm, size: st.size, hardness: st.hardness, btype: st.btype, angle: st.angle, flow: st.flow, smooth: st.smooth, spacing: st.spacing, sizeJitter: st.sizeJitter, opacityJitter: st.opacityJitter, angleJitter: st.angleJitter, opacity: st.opacity });
        saveList(list); render();
        Bus.emit('toast', `Saved “${nm}” to the brush library`);
      };
      wrap.appendChild(row);
    };
    render();
    return wrap;
  }

  /* ---------------- artboards ---------------- */
  function artboardUI() {
    const V = window.VEC;
    const box = document.createElement('div');
    if (!V || !P.Doc) return box;
    V.ensureDoc();
    const D = P.Doc;
    const commit = label => { P.markDirty(); if (label) History.pushFull(label); Bus.emit('props'); };
    const render = () => {
      box.innerHTML = '<div class="sec-title">Artboards</div>';
      const list = document.createElement('div'); list.className = 'ablist';
      D.artboards.forEach((ab, i) => {
        const row = document.createElement('div');
        row.className = 'abrow' + (i === D.activeAB ? ' on' : '');
        row.innerHTML = `<span class="abn">${escAttr(ab.name)}</span><span class="abd">${Math.round(ab.w)}×${Math.round(ab.h)}</span>`;
        row.onclick = () => { D.activeAB = i; P.markDirty(); render(); Bus.emit('props'); };
        list.appendChild(row);
      });
      box.appendChild(list);
      const ab = D.artboards[D.activeAB];
      if (ab) {
        const f = document.createElement('div');
        f.className = 'grid2';
        f.innerHTML = `
          <label class="fld" style="grid-column:1/-1"><span>Name</span><input type="text" data-ab="name" value="${escAttr(ab.name)}"></label>
          <label class="fld"><span>X</span><input type="number" step="1" data-ab="x" value="${Math.round(ab.x)}"></label>
          <label class="fld"><span>Y</span><input type="number" step="1" data-ab="y" value="${Math.round(ab.y)}"></label>
          <label class="fld"><span>Width</span><input type="number" min="10" step="1" data-ab="w" value="${Math.round(ab.w)}"></label>
          <label class="fld"><span>Height</span><input type="number" min="10" step="1" data-ab="h" value="${Math.round(ab.h)}"></label>`;
        f.querySelectorAll('input').forEach(inp => {
          inp.onchange = () => {
            const k = inp.dataset.ab;
            ab[k] = k === 'name' ? (inp.value || 'Artboard') : Math.max(k === 'w' || k === 'h' ? 10 : -99999, Math.round(+inp.value || 0));
            commit('Edit Artboard');
          };
        });
        box.appendChild(f);
      }
      const acts = document.createElement('div'); acts.className = 'row';
      const mk = (label, fn) => {
        const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = label;
        b.onclick = () => { fn(); render(); Bus.emit('props'); };
        return b;
      };
      acts.appendChild(mk('+ Add', () => { V.addArtboard(40, 40, Math.min(800, D.width), Math.min(600, D.height)); commit('Add Artboard'); }));
      acts.appendChild(mk('Duplicate', () => { V.dupArtboard(D.activeAB); commit('Duplicate Artboard'); }));
      acts.appendChild(mk('Delete', () => { V.deleteArtboard(D.activeAB); commit('Delete Artboard'); }));
      box.appendChild(acts);
      box.insertAdjacentHTML('beforeend', '<p class="hint">Drag with the Artboard tool to create custom sizes. Pick the export scope in the Export dialog.</p>');
    };
    render();
    return box;
  }

  /* ---------------- slices ---------------- */
  function sliceUI() {
    const V = window.VEC;
    const box = document.createElement('div');
    if (!V || !P.Doc) return box;
    V.ensureDoc();
    const D = P.Doc;
    const commit = label => { P.markDirty(); if (label) History.pushFull(label); Bus.emit('props'); };
    const render = () => {
      box.innerHTML = '<div class="sec-title">Slices</div>';
      if (!D.slices.length) box.insertAdjacentHTML('beforeend', '<p class="hint">Drag with the Slice tool to define export regions.</p>');
      D.slices.forEach((s, i) => {
        const row = document.createElement('div');
        row.className = 'abrow';
        row.innerHTML = `<span class="abn">${escAttr(s.name)}</span><span class="abd">${Math.round(s.w)}×${Math.round(s.h)}</span>
          <button class="mini" title="Delete slice">×</button>`;
        row.querySelector('button').onclick = e => { e.stopPropagation(); V.deleteSlice(i); commit('Delete Slice'); };
        row.onclick = () => { render(); };
        box.appendChild(row);
      });
      const acts = document.createElement('div'); acts.className = 'row';
      const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = '+ Slice from canvas';
      b.onclick = () => { V.addSlice(D.width * .25, D.height * .25, D.width * .5, D.height * .5); commit('Add Slice'); };
      acts.appendChild(b);
      box.appendChild(acts);
      box.insertAdjacentHTML('beforeend', '<p class="hint">Slices appear as options in the Export dialog.</p>');
    };
    render();
    return box;
  }

  /* ---------------- symbols ---------------- */
  function symbolUI() {
    const V = window.VEC;
    const box = document.createElement('div');
    if (!V || !P.Doc) return box;
    V.ensureDoc();
    const render = () => {
      box.innerHTML = '<div class="sec-title">Symbol Library</div>';
      if (!P.Doc.symbols.length) {
        box.insertAdjacentHTML('beforeend', '<p class="hint">No symbols yet — select a layer, then create one.</p>');
      } else {
        const list = document.createElement('div'); list.className = 'symlist';
        P.Doc.symbols.forEach(s => {
          const row = document.createElement('div');
          row.className = 'symrow';
          row.innerHTML = `<span>${escAttr(s.name)}</span><button class="mini" title="Delete symbol">×</button>`;
          row.querySelector('button').onclick = () => {
            P.Doc.symbols = P.Doc.symbols.filter(x => x !== s);
            History.pushFull('Delete Symbol'); render();
          };
          list.appendChild(row);
        });
        box.appendChild(list);
      }
      const b = document.createElement('button');
      b.className = 'btn sm';
      b.textContent = 'New Symbol from Active Layer';
      b.onclick = () => {
        const sym = V.newSymbolFromLayer(P.activeLayer());
        if (sym) { History.pushFull('New Symbol'); Bus.emit('toast', `Created ${sym.name}`); render(); }
        else Bus.emit('toast', 'Select a raster, vector or text layer first', 'err');
      };
      box.appendChild(b);
      box.insertAdjacentHTML('beforeend', '<p class="hint">Spray instances on the canvas, then shift, scrunch, size, spin, stain, screen or style them.</p>');
    };
    render();
    return box;
  }

  /* ---------------- graph data ---------------- */
  function graphUI(l) {
    const gr = l.graph;
    const box = document.createElement('div');
    box.className = 'graph-ed';
    box.innerHTML = `<div class="sec-title">Graph Data</div>`;
    const data = gr.data;
    const commit = structural => {
      l._vdirty = true; l._pix = true; P.markDirty();
      if (structural) History.pushFull('Edit Graph');
    };
    const tbl = document.createElement('div');
    tbl.className = 'dtable';
    const renderTbl = () => {
      tbl.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'drow dhead';
      head.innerHTML = `<span class="dcell dname">Series</span>` +
        data.cats.map((c, i) => `<span class="dcell"><input value="${escAttr(c)}" data-cat="${i}"></span>`).join('') +
        `<span class="dcell dact"><button class="mini" data-addcol title="Add category">＋</button></span>`;
      tbl.appendChild(head);
      data.series.forEach((s, si) => {
        const row = document.createElement('div');
        row.className = 'drow';
        row.innerHTML = `<span class="dcell dname"><button class="mini" data-dels="${si}" title="Delete series">×</button><input value="${escAttr(s.name)}" data-sname="${si}"></span>` +
          data.cats.map((c, ci) => `<span class="dcell"><input type="number" step="any" value="${Number(s.values[ci] ?? 0)}" data-v="${si}-${ci}"></span>`).join('');
        tbl.appendChild(row);
      });
      const foot = document.createElement('div');
      foot.className = 'drow dfoot';
      foot.innerHTML = `<button class="btn sm" data-addrow>+ Series</button>`;
      tbl.appendChild(foot);
      tbl.querySelectorAll('[data-cat]').forEach(inp => inp.onchange = () => { data.cats[+inp.dataset.cat] = inp.value || 'Cat'; commit(true); });
      tbl.querySelectorAll('[data-sname]').forEach(inp => inp.onchange = () => { data.series[+inp.dataset.sname].name = inp.value; commit(false); });
      tbl.querySelectorAll('[data-v]').forEach(inp => inp.onchange = () => {
        const [si, ci] = inp.dataset.v.split('-').map(Number);
        data.series[si].values[ci] = +inp.value || 0;
        commit(false);
      });
      tbl.querySelector('[data-addcol]')?.addEventListener('click', () => {
        data.cats.push('Cat ' + (data.cats.length + 1));
        data.series.forEach(s => s.values.push(0));
        commit(true);
      });
      tbl.querySelector('[data-addrow]')?.addEventListener('click', () => {
        data.series.push({ name: 'Series ' + (data.series.length + 1), values: data.cats.map(() => 0) });
        commit(true); renderOpts();
      });
      tbl.querySelectorAll('[data-dels]').forEach(btn => btn.addEventListener('click', () => {
        if (data.series.length <= 1) { toast('A graph needs at least one series', 'err'); return; }
        data.series.splice(+btn.dataset.dels, 1);
        commit(true); renderTbl(); renderOpts();
      }));
    };
    const optsWrap = document.createElement('div');
    optsWrap.className = 'graph-opts';
    const renderOpts = () => {
      optsWrap.innerHTML = `
        <label class="chk"><input type="checkbox" data-o="labels" ${gr.opts.labels ? 'checked' : ''}><span>Value labels</span></label>
        <label class="chk"><input type="checkbox" data-o="legend" ${gr.opts.legend ? 'checked' : ''}><span>Legend</span></label>
        <label class="chk"><input type="checkbox" data-o="grid" ${gr.opts.grid ? 'checked' : ''}><span>Grid</span></label>`;
      optsWrap.querySelectorAll('input').forEach(cb => cb.onchange = () => { gr.opts[cb.dataset.o] = cb.checked; commit(false); });
      const cols = document.createElement('div');
      cols.className = 'row gcolors';
      data.series.forEach((s, i) => {
        const inp = document.createElement('input');
        inp.type = 'color'; inp.value = (gr.opts.colors || [])[i] || '#1473e6';
        inp.title = `${s.name} colour`;
        inp.oninput = () => { gr.opts.colors[i] = inp.value; commit(false); };
        cols.appendChild(inp);
      });
      const old = optsWrap.querySelector('.gcolors');
      if (old) old.remove();
      optsWrap.appendChild(cols);
    };
    renderTbl();
    renderOpts();
    box.appendChild(tbl);
    box.appendChild(optsWrap);
    box.insertAdjacentHTML('beforeend', '<p class="hint">Changes update the graph immediately.</p>');
    return box;
  }

  /* ---------------- blend / mesh ---------------- */
  function blendUI(l) {
    const box = document.createElement('div');
    box.innerHTML = `<div class="sec-title">Blend</div>
      <label class="fld"><span>Steps</span><div class="row"><input type="range" min="1" max="40" value="${l.blend.steps || 8}"><output>${l.blend.steps || 8}</output></div></label>
      <div class="row"><button class="btn sm" data-b="rev">Reverse</button><button class="btn sm" data-b="swap-fill">Swap colours</button></div>
      <p class="hint">A blend transitions between the two source shapes — edit the steps live.</p>`;
    const inp = box.querySelector('input');
    inp.oninput = () => {
      l.blend.steps = +inp.value;
      box.querySelector('output').textContent = inp.value;
      l._vdirty = true; l._pix = true; P.markDirty();
    };
    inp.onchange = () => History.push('Blend Steps');
    box.querySelector('[data-b="rev"]').onclick = () => {
      const t = l.blend.a; l.blend.a = l.blend.b; l.blend.b = t;
      l._vdirty = true; P.markDirty(); History.push('Reverse Blend');
    };
    box.querySelector('[data-b="swap-fill"]').onclick = () => {
      const fa = l.blend.a.fill, fb = l.blend.b.fill;
      l.blend.a.fill = fb; l.blend.b.fill = fa;
      l._vdirty = true; P.markDirty(); History.push('Blend Colours');
    };
    return box;
  }
  function meshUI(l) {
    const V = window.VEC;
    const m = l.mesh;
    const box = document.createElement('div');
    box.innerHTML = `<div class="sec-title">Gradient Mesh</div>
      <div class="grid2">
        <label class="fld"><span>Columns</span><input type="number" min="2" max="12" value="${m.cols}"></label>
        <label class="fld"><span>Rows</span><input type="number" min="2" max="12" value="${m.rows}"></label>
      </div>
      <div class="row"><button class="btn sm" data-m="rebuild">Rebuild &amp; resample</button></div>
      <div class="mesh-node"></div>
      <p class="hint">Click a mesh node on the canvas to select it, then recolour or drag it.</p>`;
    box.querySelector('[data-m="rebuild"]').onclick = () => {
      const cols = Math.max(2, Math.min(12, +box.querySelectorAll('input')[0].value || m.cols));
      const rows = Math.max(2, Math.min(12, +box.querySelectorAll('input')[1].value || m.rows));
      const nm = V.newMesh({ x: m.x, y: m.y, w: m.w, h: m.h }, rows, cols, (x, y) => P.pickColorAt(x, y) || '#888888');
      l.mesh = nm; l._vdirty = true; l._pix = true;
      P.markDirty(); History.pushFull('Rebuild Mesh');
      Bus.emit('props');
    };
    const nodeBox = box.querySelector('.mesh-node');
    const renderNode = () => {
      nodeBox.innerHTML = '';
      const sel = l._selNode;
      if (sel && m.nodes[sel.r] && m.nodes[sel.r][sel.c]) {
        const n = m.nodes[sel.r][sel.c];
        const f = document.createElement('label');
        f.className = 'fld';
        f.innerHTML = `<span>Node ${sel.r},${sel.c}</span><div class="row"><input type="color" value="${escAttr(n.color || '#1473e6')}"></div>`;
        f.querySelector('input').oninput = e => {
          n.color = e.target.value; l._vdirty = true; l._pix = true; P.markDirty();
        };
        f.querySelector('input').onchange = () => History.push('Mesh Node Colour');
        nodeBox.appendChild(f);
      } else nodeBox.innerHTML = '<p class="hint">No node selected — click one on the canvas.</p>';
    };
    renderNode();
    if (!meshUI._bound) {
      meshUI._bound = true;
      Bus.on('props', () => { if (P.activeLayer() === l && document.getElementById('props-title').textContent.includes('Mesh')) renderNode(); });
    }
    return box;
  }
  function gradLayerUI(l) {
    const box = document.createElement('div');
    box.className = 'fld';
    box.innerHTML = `<span>Shape Gradient</span>`;
    if (l.type !== 'vector') { box.insertAdjacentHTML('beforeend', '<p class="hint">Select a vector shape.</p>'); return box; }
    const sh = l.shape;
    box.appendChild(gradientEditor(
      () => (sh.fill && typeof sh.fill === 'object' ? sh.fill : (window.VEC ? window.VEC.defaultGradient(Colors.fg, Colors.bg) : null)),
      v => { sh.fill = v; l._vdirty = true; l._pix = true; P.markDirty(); },
      () => { },
      () => History.push('Edit Gradient')
    ));
    return box;
  }

  /* ---------------- text → outlines ---------------- */
  /* Create Outlines — v1.9: real glyph geometry (VEC.textToGlyphShapes). Default result is an
     Illustrator-style group with one compound path per letter; opts.single → one compound path
     (used by Puppet Warp); opts.keep → the original text stays as a hidden layer. */
  function convertToOutlines(target, opts = {}) {
    const l = target && target.type === 'text' ? target : P.activeLayer();
    if (!l || l.type !== 'text') { toast('Select a text layer first', 'err'); return; }
    if (!window.VEC) return;
    if (!opts.single && window.ShapeBuilder && window.ShapeBuilder.outlineTextLayer) {
      const made = window.ShapeBuilder.outlineTextLayer(l, { keep: !!opts.keep });
      if (made && made.length) {
        const ids = made.map(m => m.id);
        P.Doc.active = P.layerIndex(ids[ids.length - 1]);
        if (window.Studio && window.Studio.setSel) window.Studio.setSel(ids, ids[ids.length - 1]); else P.Doc.selIds = ids;
        if (!opts.silent) History.pushFull('Create Outlines');
        Bus.emit('layers'); P.markDirty();
        toast(`Text converted to ${made.length} editable glyph path${made.length === 1 ? '' : 's'}${opts.keep ? ' (original text kept hidden)' : ''}`);
        return made;
      }
    }
    const sh = window.VEC.textToShape(JSON.parse(JSON.stringify(l.text)));
    if (!sh) { toast('Could not trace the text into outlines', 'err'); return; }
    const idx = P.layerIndex(l.id);
    const nl = P.createLayer({ type: 'vector', name: (l.name || 'Text') + ' outlines', shape: sh });
    nl.opacity = l.opacity; if (typeof l.blend === 'string') nl.blend = l.blend; nl.groupId = l.groupId; nl.layerId = l.layerId || null;
    P.Doc.layers.splice(idx + 1, 0, nl);
    if (opts.keep) { l.visible = false; l.locked = true; } else P.Doc.layers.splice(idx, 1);
    P.Doc.active = P.layerIndex(nl.id);
    if (window.Studio && window.Studio.setSel) window.Studio.setSel([nl.id], nl.id);
    if (!opts.silent) History.pushFull('Create Outlines');
    Bus.emit('layers'); P.markDirty();
    toast('Text converted to vector outlines');
    return [nl];
  }

  /* ---------------- toolbar customization ---------------- */
  function railCustomize() {
    const groups = Tools.RAIL_GROUPS;
    let state;
    try { state = JSON.parse(JSON.stringify(Tools.railCustom() || {})); } catch (e) { state = {}; }
    state.hidden = state.hidden || {};
    state.order = state.order || {};
    const orderOf = g => {
      const ids = g.members.filter(id => Tools.defs[id]);
      const ord = state.order[g.id];
      if (!ord) return ids.slice();
      const known = ord.filter(id => ids.includes(id));
      return known.concat(ids.filter(id => !known.includes(id)));
    };
    openDialog({
      title: 'Customize Toolbar',
      cls: 'wide',
      body(b) {
        b.innerHTML = '<p class="hint">Show or hide tools and reorder them inside each group. The first two visible tools appear on the toolbar — the corner arrow opens the rest.</p><div id="rc-list"></div>';
        const listEl = b.querySelector('#rc-list');
        const renderList = () => {
          listEl.innerHTML = '';
          groups.forEach(g => {
            const sec = document.createElement('div');
            sec.className = 'rc-grp';
            sec.innerHTML = `<div class="rc-gh">${g.name}</div>`;
            orderOf(g).forEach(id => {
              const d = Tools.defs[id];
              if (!d) return;
              const row = document.createElement('div');
              row.className = 'rc-row';
              const vis = !state.hidden[id];
              row.innerHTML = `<input type="checkbox" ${vis ? 'checked' : ''} title="Show / hide">
                <svg class="ic"><use href="#${d.icon}"/></svg>
                <span class="rc-name">${d.name}</span>
                <kbd>${Tools.shortcutLabel(d)}</kbd>
                <span class="rc-move"><button class="mini" data-mv="up" title="Move up">▲</button><button class="mini" data-mv="dn" title="Move down">▼</button></span>`;
              row.querySelector('input').onchange = e => { state.hidden[id] = !e.target.checked; };
              row.querySelectorAll('[data-mv]').forEach(btn => btn.onclick = () => {
                const cur = orderOf(g);
                const i = cur.indexOf(id);
                const j = btn.dataset.mv === 'up' ? i - 1 : i + 1;
                if (j < 0 || j >= cur.length) return;
                [cur[i], cur[j]] = [cur[j], cur[i]];
                state.order[g.id] = cur;
                renderList();
              });
              sec.appendChild(row);
            });
            listEl.appendChild(sec);
          });
        };
        renderList();
      },
      buttons: [
        { label: 'Reset', onClick: c => { Tools.saveRailCustom({}); Tools.buildRail(); c(); toast('Toolbar reset to defaults'); } },
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'Apply', primary: true, onClick: c => {
            Tools.saveRailCustom(state); Tools.buildRail(); c(); toast('Toolbar updated');
          }
        }
      ]
    });
  }

  /* ---------------- screen modes ---------------- */
  function cycleScreenMode() {
    const b = document.body;
    if (!b.classList.contains('mode-screen')) { b.classList.add('mode-screen'); toast('Screen mode — press F or Esc to exit'); }
    else if (!b.classList.contains('mode-full')) { b.classList.add('mode-full'); toast('Full screen — Esc to exit'); }
    else { b.classList.remove('mode-full', 'mode-screen'); }
    if (window.PAS) P.resizeCanvas();
  }
  function exitScreenMode() {
    const b = document.body;
    if (b.classList.contains('mode-full') || b.classList.contains('mode-screen')) {
      b.classList.remove('mode-full', 'mode-screen');
      if (window.PAS) P.resizeCanvas();
      return true;
    }
    return false;
  }

  function selModeUI() {
    const wrap = document.createElement('div');
    wrap.className = 'fld';
    wrap.innerHTML = `<span>Selection Mode</span><div class="seg" id="sel-mode">
      ${['new', 'add', 'sub', 'intersect'].map(m => `<button data-m="${m}">${({ new: 'New', add: 'Add', sub: 'Sub', intersect: 'Intersect' })[m]}</button>`).join('')}</div>
      <div class="row" style="margin-top:4px">
        <button class="btn sm" id="sel-all">All</button>
        <button class="btn sm" id="sel-none">Deselect</button>
        <button class="btn sm" id="sel-inv">Invert</button>
      </div>`;
  setTimeout(() => {
    const seg = wrap.querySelector('#sel-mode');
    seg.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', b.dataset.m === Sel.mode);
      b.onclick = () => { Sel.mode = b.dataset.m; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
    });
    wrap.querySelector('#sel-all').onclick = () => { if (!P.Doc) return; Sel.setRect(0, 0, P.Doc.width, P.Doc.height, 'new', 0); History.push('Select All'); };
    wrap.querySelector('#sel-none').onclick = () => { Sel.clear(); History.push('Deselect'); };
    wrap.querySelector('#sel-inv').onclick = () => { if (Sel.mask) { Sel.invert(); History.push('Invert Selection'); } };
  }, 0);
    return wrap;
  }

  function cropUI() {
    const wrap = document.createElement('div');
    const cs = Tools.cropState;
    wrap.innerHTML = `
      <div class="divider"></div>
      <div class="grid2">
        <label class="fld"><span>Aspect</span><select id="cr-aspect">
          <option value="free">Free</option><option value="1:1">1 : 1</option><option value="16:9">16 : 9</option>
          <option value="4:3">4 : 3</option><option value="3:2">3 : 2</option><option value="9:16">9 : 16</option>
        </select></label>
        <div class="fld"><span>Size</span><div class="row"><input type="number" id="cr-w" step="1"><input type="number" id="cr-h" step="1"></div></div>
      </div>
      <div class="row">
        <button class="btn primary sm" id="cr-apply">Apply Crop</button>
        <button class="btn sm" id="cr-cancel">Cancel</button>
        <span class="grow"></span>
        <button class="btn sm" id="cr-rot">Rotate 90°</button>
      </div>`;
  setTimeout(() => {
    const a = wrap.querySelector('#cr-aspect');
    a.value = cs.aspect;
    a.onchange = () => { cs.aspect = a.value; P.requestRender(); };
    const wI = wrap.querySelector('#cr-w'), hI = wrap.querySelector('#cr-h');
    if (cs.rect) { wI.value = Math.round(cs.rect.w); hI.value = Math.round(cs.rect.h); }
    const sync = () => { if (cs.rect && document.body.contains(wI)) { wI.value = Math.round(cs.rect.w); hI.value = Math.round(cs.rect.h); } };
    if (cropSyncHandler) Bus.off('draw', cropSyncHandler);
    cropSyncHandler = sync;
    Bus.on('draw', sync);
    wI.onchange = () => { if (cs.rect) { cs.rect.w = Math.max(4, +wI.value || cs.rect.w); if (cs.aspect !== 'free') { const [aw, ah] = cs.aspect.split(':').map(Number); cs.rect.h = cs.rect.w * ah / aw; } P.requestRender(); } };
    hI.onchange = () => { if (cs.rect) { cs.rect.h = Math.max(4, +hI.value || cs.rect.h); if (cs.aspect !== 'free') { const [aw, ah] = cs.aspect.split(':').map(Number); cs.rect.w = cs.rect.h * aw / ah; } P.requestRender(); } };
    wrap.querySelector('#cr-apply').onclick = () => Tools.applyCrop();
    wrap.querySelector('#cr-cancel').onclick = () => { Tools.cancelActive(); renderProps(); };
    wrap.querySelector('#cr-rot').onclick = () => { if (P.Doc) { P.rotateDocument(1); } };
  }, 0);
    return wrap;
  }

  /* ============================ LAYERS PANEL ============================ */
  let layerSel = new Set();
  let thumbTimer = 0;
  function syncLayerSel() {
    if (!P.Doc) { layerSel = new Set(); return; }
    if (!P.Doc.layers.find(l => layerSel.has(l.id))) layerSel = new Set(P.Doc.active >= 0 && P.Doc.layers[P.Doc.active] ? [P.Doc.layers[P.Doc.active].id] : []);
  }
  /* Bus-driven refreshes are coalesced into one Layers-panel render per animation frame */
  function renderLayersSoon() {
    if (window.LayersPanel && window.LayersPanel.ready && window.LayersPanel.scheduleRender) { window.LayersPanel.scheduleRender(); return; }
    renderLayers();
  }
  function renderLayers() {
    if (window.LayersPanel && window.LayersPanel.ready) { window.LayersPanel.render(); return; }
    const list = $('#layer-list');
    if (!list) return;
    if (!P.Doc) { list.innerHTML = '<p class="hint" style="padding:10px">No document.</p>'; $('#layer-count').textContent = '0'; return; }
    syncLayerSel();
    list.innerHTML = '';
    $('#layer-count').textContent = P.Doc.layers.length;
    /* top layer first */
    const items = [];
    const seenGroups = new Set();
    for (let i = P.Doc.layers.length - 1; i >= 0; i--) {
      const l = P.Doc.layers[i];
      if (l.groupId && !seenGroups.has(l.groupId)) {
        seenGroups.add(l.groupId);
        items.push({ group: P.Doc.groups[l.groupId], id: l.groupId, index: i });
      }
      items.push({ layer: l, index: i });
    }
    items.forEach(it => {
      if (it.group) list.appendChild(groupRow(it.group, it.id));
      else list.appendChild(layerRow(it.layer, it.index));
    });
    /* header controls */
    const al = P.activeLayer();
    $('#layer-blend').value = al ? al.blend : 'source-over';
    $('#layer-opacity').value = al ? Math.round(al.opacity * 100) : 100;
    $('#layer-opacity-v').textContent = (al ? Math.round(al.opacity * 100) : 100) + '%';
  }
  function layerRow(l, index) {
    const row = document.createElement('div');
    row.className = 'layer' + (index === P.Doc.active ? ' active' : '') + (!l.visible ? ' hidden-l' : '') + (l.locked ? ' locked-l' : '');
    row.dataset.id = l.id;
    if (l.groupId) row.style.paddingLeft = '18px';
    const sub = [];
    sub.push(`<span>${Math.round(l.opacity * 100)}%</span>`);
    sub.push(`<span>${blendName(l.blend)}</span>`);
    if (l.mask) sub.push(`<span>mask</span>`);
    if (l.clipped) sub.push(`<span class="clip">clip</span>`);
    if (l.effects) sub.push(`<span class="fx">fx</span>`);
    row.innerHTML = `
      <div class="thumb"></div>
      <div class="meta"><div class="nm"></div><div class="sub">${sub.join('')}</div></div>
      <div class="acts">
        <button class="vis ${l.visible ? 'on' : ''}" data-tip="${l.visible ? 'Hide' : 'Show'}"><svg class="ic"><use href="#${l.visible ? 'i-eye' : 'i-eye-off'}"/></svg></button>
        <button class="lck ${l.locked ? 'on' : ''}" data-tip="${l.locked ? 'Unlock' : 'Lock'}"><svg class="ic"><use href="#${l.locked ? 'i-lock' : 'i-unlock'}"/></svg></button>
      </div>`;
    row.querySelector('.nm').textContent = l.name;
    /* thumbnail */
    const th = row.querySelector('.thumb');
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 40;
    drawThumb(cv, l);
    th.appendChild(cv);
    if (l.type !== 'raster') {
      const v = document.createElement('div');
      v.className = 'vicon';
      v.textContent = l.type === 'text' ? 'T' : '★';
      th.appendChild(v);
    }
    /* events */
    row.addEventListener('click', e => {
      if (e.target.closest('.vis')) {
        l.visible = !l.visible;
        History.pushFull('Toggle Visibility');
        P.markDirty(); renderLayers(); return;
      }
      if (e.target.closest('.lck')) {
        l.locked = !l.locked;
        History.pushFull('Toggle Lock');
        renderLayers(); return;
      }
      if (e.shiftKey) {
        const ids = P.Doc.layers.map(x => x.id);
        const a = ids.indexOf(P.Doc.layers[P.Doc.active].id), b = ids.indexOf(l.id);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        layerSel = new Set(ids.slice(lo, hi + 1));
      } else if (e.ctrlKey || e.metaKey) {
        layerSel.has(l.id) ? layerSel.delete(l.id) : layerSel.add(l.id);
        if (!layerSel.size) layerSel.add(l.id);
      } else layerSel = new Set([l.id]);
      P.Doc.active = index;
      renderLayers(); renderProps();
      Bus.emit('active-layer');
    });
    row.addEventListener('dblclick', e => {
      if (e.target.closest('.acts')) return;
      startRename(row, l);
    });
    row.addEventListener('contextmenu', e => { e.preventDefault(); layerMenu(e.clientX, e.clientY, l); });
    /* long-press for touch */
    let lp = null;
    row.addEventListener('pointerdown', e => {
      if (e.target.closest('.acts') || e.pointerType !== 'touch') return;
      lp = setTimeout(() => layerMenu(e.clientX, e.clientY, l), 520);
    });
    ['pointerup', 'pointercancel', 'pointermove'].forEach(ev => row.addEventListener(ev, () => clearTimeout(lp)));
    /* drag reorder */
    row.addEventListener('pointerdown', e => {
      if (e.target.closest('.acts') || e.button !== 0) return;
      startReorder(e, row, l);
    });
    return row;
  }
  function groupRow(grp, gid) {
    const row = document.createElement('div');
    row.className = 'layer';
    row.style.background = '#20242c';
    row.innerHTML = `
      <div class="thumb" style="background:#262b34;display:grid;place-items:center"><svg class="ic" style="color:#8fa8c8"><use href="#i-group"/></svg></div>
      <div class="meta"><div class="nm"></div><div class="sub"><span>${Math.round(grp.opacity * 100)}%</span><span>Group</span></div></div>
      <div class="acts"><button class="vis ${grp.visible ? 'on' : ''}" data-tip="Toggle group"><svg class="ic"><use href="#${grp.visible ? 'i-eye' : 'i-eye-off'}"/></svg></button></div>`;
    row.querySelector('.nm').textContent = grp.name || 'Group';
    row.querySelector('.vis').onclick = e => {
      e.stopPropagation();
      grp.visible = !grp.visible;
      History.pushFull('Toggle Group');
      P.markDirty(); renderLayers();
    };
    row.addEventListener('contextmenu', e => {
      e.preventDefault();
      openDialog({
        title: 'Group', cls: 'narrow',
        body(b, close) {
          b.innerHTML = `<label class="fld"><span>Name</span><input type="text" id="grp-nm"></label>
            <label class="fld inline"><span>Opacity</span><input type="range" min="0" max="100" id="grp-op"><output>${Math.round(grp.opacity * 100)}%</output></label>
            <button class="btn danger sm" id="grp-del">Ungroup</button>`;
          b.querySelector('#grp-nm').value = grp.name || 'Group';
          b.querySelector('#grp-op').value = Math.round(grp.opacity * 100);
          b.querySelector('#grp-op').oninput = e2 => {
            grp.opacity = +e2.target.value / 100;
            b.querySelector('output').textContent = e2.target.value + '%';
            P.markDirty();
          };
          b.querySelector('#grp-del').onclick = () => { close(); ungroup(gid); };
        },
        buttons: [{ label: 'Done', primary: true, onClick: c => { c(); History.pushFull('Group Settings'); renderLayers(); } }]
      });
    });
    return row;
  }
  function blendName(b) {
    return ({ 'source-over': 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color Dodge', 'color-burn': 'Color Burn', 'hard-light': 'Hard Light', 'soft-light': 'Soft Light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' })[b] || b;
  }
  function drawThumb(cv, l) { try { P.drawLayerThumb(cv, l); } catch (e) { } }
  function refreshThumbs() {
    $$('#layer-list .layer').forEach(row => {
      const id = +row.dataset.id;
      if (!id) return;
      const l = P.Doc && P.Doc.layers.find(x => x.id === id);
      if (!l) return;
      const cv = row.querySelector('.thumb canvas');
      if (cv) drawThumb(cv, l);
    });
  }
  function startRename(row, l) {
    const nm = row.querySelector('.nm');
    const inp = document.createElement('input');
    inp.className = 'rename'; inp.value = l.name;
    nm.replaceWith(inp);
    inp.focus(); inp.select();
    const done = ok => {
      if (ok && inp.value.trim()) {
        l.name = inp.value.trim();
        History.pushFull('Rename Layer');
      }
      renderLayers();
    };
    inp.onblur = () => done(true);
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    };
  }
  /* reorder via pointer drag */
  function startReorder(e, row, l) {
    const list = $('#layer-list');
    const startX = e.clientX, startY = e.clientY;
    let dragging = false, target = null, after = false;
    const move = ev => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 7) dragging = true;
      if (!dragging) return;
      row.style.opacity = .5;
      const rows = $$('#layer-list .layer').filter(r => r !== row);
      target = null;
      for (const r of rows) {
        const b = r.getBoundingClientRect();
        if (ev.clientY >= b.top && ev.clientY <= b.bottom) {
          target = r; after = ev.clientY > b.top + b.height / 2;
          r.classList.toggle('drop-top', !after);
          r.classList.toggle('drop-bottom', after);
          break;
        }
      }
      rows.forEach(r => { if (r !== target) r.classList.remove('drop-top', 'drop-bottom'); });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      row.style.opacity = '';
      $$('#layer-list .layer').forEach(r => r.classList.remove('drop-top', 'drop-bottom'));
      if (!dragging || !target) return;
      const from = P.Doc.layers.indexOf(l);
      let to = target.classList.contains('layer') && target.dataset.id
        ? P.Doc.layers.findIndex(x => x.id === +target.dataset.id)
        : -1;
      if (to < 0) return;
      const targetLayer = P.Doc.layers[to];
      let groupAdjust = false;
      if (l.groupId && targetLayer.groupId !== l.groupId) {
        /* leaving group — drop at group boundary */
        groupAdjust = true;
      }
      P.Doc.layers.splice(from, 1);
      let idx = P.Doc.layers.indexOf(targetLayer);
      if (after) idx++;
      P.Doc.layers.splice(idx, 0, l);
      P.Doc.active = P.Doc.layers.indexOf(l);
      History.pushFull('Reorder Layers');
      renderLayers(); P.markDirty();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }
  function layerMenu(x, y, l) {
    const idx = P.Doc.layers.indexOf(l);
    P.Doc.active = idx;
    renderLayers();
    const items = [
      ['Rename…', () => { renderLayers(); const row = $(`#layer-list .layer[data-id="${l.id}"]`); if (row) startRename(row, l); }],
      ['Duplicate Layer', () => dupLayer()],
      ['Delete Layer', () => delLayer()],
      null,
      ['Merge Down', () => P.mergeDown()],
      ['Rasterize Layer', () => { P.rasterize(l); History.pushFull('Rasterize'); renderLayers(); }],
      [l.clipped ? 'Release Clipping Mask' : 'Create Clipping Mask', () => toggleClip(l)],
      [l.mask ? 'Delete Layer Mask' : 'Add Layer Mask', () => toggleMask(l)],
      ['Layer Effects…', () => effectsDialog(l)],
      null,
      ['Clear Layer', () => { P.rasterize(l); P.ctx2d(l.canvas).clearRect(0, 0, l.canvas.width, l.canvas.height); P.invalidateLayer(l); History.push('Clear Layer'); renderLayers(); }]
    ];
    popupMenu(x, y, items);
  }
  function popupMenu(x, y, items) {
    const old = $('#ctx-menu'); if (old) old.remove();
    const m = document.createElement('div');
    m.id = 'ctx-menu';
    m.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:9900;background:#232326;border:1px solid var(--line2);border-radius:8px;padding:5px;min-width:210px;box-shadow:0 14px 40px rgba(0,0,0,.55);animation:pop .12s ease`;
    items.forEach(it => {
      if (!it) { const s = document.createElement('div'); s.className = 'menu-pop sep'; s.style.cssText = 'height:1px;background:var(--line2);margin:4px 6px'; m.appendChild(s); return; }
      const [label, fn, disabled] = it;
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'display:block;width:100%;padding:7px 10px;border-radius:4px;text-align:left;font-size:12.5px;color:var(--txt)';
      if (disabled) b.style.opacity = .4;
      else {
        b.onmouseenter = () => b.style.background = 'var(--acc)';
        b.onmouseleave = () => b.style.background = '';
        b.onclick = () => { m.remove(); fn(); };
      }
      m.appendChild(b);
    });
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    if (r.right > innerWidth) m.style.left = (innerWidth - r.width - 8) + 'px';
    if (r.bottom > innerHeight) m.style.top = (innerHeight - r.height - 8) + 'px';
    setTimeout(() => {
      const close = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', close, true); } };
      document.addEventListener('pointerdown', close, true);
    }, 0);
  }

  /* ---- layer actions ---- */
  function addLayer(opts = {}) {
    if (!P.Doc) return;
    const l = P.createLayer({ name: 'Layer ' + (P.Doc.layers.length + 1), ...opts });
    P.Doc.layers.splice(P.Doc.active + 1, 0, l);
    P.Doc.active = P.Doc.active + 1;
    History.pushFull('Add Layer');
    renderLayers(); renderProps(); P.markDirty();
    return l;
  }
  function dupLayer() {
    if (!P.Doc) return;
    const src = P.activeLayer(); if (!src) return;
    P.rasterize(src);
    const l = P.createLayer({ name: src.name + ' copy', w: P.Doc.width, h: P.Doc.height });
    l.ctx.drawImage(src.canvas, 0, 0);
    l.x = src.x; l.y = src.y;
    l.opacity = src.opacity; l.blend = src.blend; l.visible = src.visible;
    l.effects = src.effects ? JSON.parse(JSON.stringify(src.effects)) : null;
    if (src.mask) {
      l.mask = { canvas: P.makeCanvas(P.Doc.width, P.Doc.height), enabled: src.mask.enabled };
      P.ctx2d(l.mask.canvas).drawImage(src.mask.canvas, 0, 0);
    }
    P.Doc.layers.splice(P.Doc.active + 1, 0, l);
    P.Doc.active++;
    History.pushFull('Duplicate Layer');
    renderLayers(); P.markDirty();
  }
  function delLayer() {
    if (!P.Doc) return;
    if (P.Doc.layers.length <= 1) { toast('Cannot delete the last layer', 'err'); return; }
    P.Doc.layers.splice(P.Doc.active, 1);
    P.Doc.active = Math.max(0, P.Doc.active - 1);
    History.pushFull('Delete Layer');
    renderLayers(); renderProps(); P.markDirty();
  }
  function moveLayer(dir) {
    if (!P.Doc) return;
    const i = P.Doc.active, j = i + dir;
    if (j < 0 || j >= P.Doc.layers.length) return;
    const [l] = P.Doc.layers.splice(i, 1);
    P.Doc.layers.splice(j, 0, l);
    P.Doc.active = j;
    History.pushFull('Reorder Layers');
    renderLayers(); P.markDirty();
  }
  function groupDialog() {
    if (!P.Doc) return;
    openDialog({
      title: 'Group Layers',
      body(b, close) {
        b.innerHTML = `<p class="hint">Choose layers to place in a new group.</p>
          <div class="proj-list" id="grp-list" style="max-height:40dvh"></div>
          <label class="fld"><span>Group name</span><input type="text" id="grp-name" value="Group 1"></label>`;
        const list = b.querySelector('#grp-list');
        const pre = new Set();
        if (P.activeLayer() && P.activeLayer().groupId) pre.add(P.activeLayer().groupId);
        P.Doc.layers.slice().reverse().forEach(l => {
          const row = document.createElement('label');
          row.className = 'proj';
          row.style.cursor = 'pointer';
          row.innerHTML = `<input type="checkbox" ${l.id === P.activeLayer()?.id || (l.groupId && pre.has(l.groupId)) ? 'checked' : ''} value="${l.id}">
            <div class="info"><b></b><span>${l.type} layer</span></div>`;
          row.querySelector('b').textContent = l.name;
          list.appendChild(row);
        });
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'Group', primary: true, onClick: c => {
            const ids = [...document.querySelectorAll('#grp-list input:checked')].map(i => +i.value);
            const name = document.getElementById('grp-name')?.value || 'Group';
            c();
            if (ids.length) doGroup(ids, name);
          }
        }
      ]
    });
  }
  function doGroup(ids, name) {
    const layers = P.Doc.layers.filter(l => ids.includes(l.id));
    if (!layers.length) return;
    /* ungroup existing */
    layers.forEach(l => { if (l.groupId) delete l.groupId; });
    /* move contiguous to position of topmost */
    const topIdx = Math.max(...ids.map(id => P.Doc.layers.findIndex(l => l.id === id)));
    const moved = layers.slice().sort((a, b) => P.Doc.layers.indexOf(b) - P.Doc.layers.indexOf(a));
    moved.forEach(l => {
      const i = P.Doc.layers.indexOf(l);
      P.Doc.layers.splice(i, 1);
    });
    const gid = 'g' + Date.now();
    /* insert at topIdx adjusted */
    const insertAt = Math.min(P.Doc.layers.length, topIdx - (moved.length - 1) + 1);
    const before = P.Doc.layers.slice(0, Math.max(0, insertAt));
    const after = P.Doc.layers.slice(Math.max(0, insertAt));
    const mid = moved.slice().reverse();
    mid.forEach(l => l.groupId = gid);
    P.Doc.groups[gid] = { id: gid, name, opacity: 1, visible: true };
    P.Doc.layers = [...before, ...mid, ...after];
    P.Doc.active = P.Doc.layers.indexOf(mid[mid.length - 1]);
    History.pushFull('Group Layers');
    renderLayers(); P.markDirty();
    toast(`Grouped ${ids.length} layer(s)`, 'ok');
  }
  function ungroup(gid) {
    gid = gid || (P.activeLayer() && P.activeLayer().groupId);
    if (!gid) { toast('Active layer is not in a group'); return; }
    P.Doc.layers.forEach(l => { if (l.groupId === gid) l.groupId = null; });
    delete P.Doc.groups[gid];
    History.pushFull('Ungroup');
    renderLayers(); P.markDirty();
  }
  function toggleClip(l) {
    l = l || P.activeLayer();
    if (!l) return;
    if (!l.clipped && P.Doc.layers.indexOf(l) === 0) { toast('Need a layer below to clip to', 'err'); return; }
    l.clipped = !l.clipped;
    History.pushFull('Clipping Mask');
    renderLayers(); P.markDirty();
  }
  function toggleMask(l) {
    l = l || P.activeLayer();
    if (!l) return;
    if (l.mask) { l.mask = null; History.pushFull('Delete Mask'); }
    else {
      P.rasterize(l);
      l.mask = { canvas: P.makeCanvas(P.Doc.width, P.Doc.height), enabled: true };
      /* reveal all */
      const g = P.ctx2d(l.mask.canvas);
      g.fillStyle = '#fff'; g.fillRect(0, 0, l.mask.canvas.width, l.mask.canvas.height);
      l._pix = true;
      History.pushFull('Add Mask');
      toast('Mask added — paint with black to hide, white to reveal');
    }
    renderLayers(); P.markDirty();
  }

  /* ============================ LAYER EFFECTS ============================ */
  function effectsDialog(l) {
    l = l || P.activeLayer();
    if (!l) return;
    const orig = l.effects ? JSON.parse(JSON.stringify(l.effects)) : null;
    let draft = l.effects ? JSON.parse(JSON.stringify(l.effects)) : {};
    openDialog({
      title: `Layer Effects — ${l.name}`,
      body(b, close) {
        b.innerHTML = `
        <div class="grid2">
          <label class="chk"><input type="checkbox" id="fx-sh-on"> <span>Drop Shadow</span></label>
          <div class="row" id="fx-sh-f" style="display:none">
            <label class="fld grow"><span>X</span><input type="range" id="fx-sh-x" min="-80" max="80"></label>
            <label class="fld grow"><span>Y</span><input type="range" id="fx-sh-y" min="-80" max="80"></label>
          </div>
          <div class="row" id="fx-sh-f2" style="display:none">
            <label class="fld grow"><span>Blur</span><input type="range" id="fx-sh-b" min="0" max="80"></label>
            <input type="color" id="fx-sh-c">
            <label class="fld grow"><span>Op</span><input type="range" id="fx-sh-o" min="0" max="100"></label>
          </div>
          <label class="chk"><input type="checkbox" id="fx-gl-on"> <span>Outer Glow</span></label>
          <div class="row" id="fx-gl-f" style="display:none">
            <label class="fld grow"><span>Blur</span><input type="range" id="fx-gl-b" min="0" max="80"></label>
            <input type="color" id="fx-gl-c">
            <label class="fld grow"><span>Op</span><input type="range" id="fx-gl-o" min="0" max="100"></label>
          </div>
          <label class="chk"><input type="checkbox" id="fx-st-on"> <span>Stroke</span></label>
          <div class="row" id="fx-st-f" style="display:none">
            <label class="fld grow"><span>Size</span><input type="range" id="fx-st-s" min="1" max="40"></label>
            <input type="color" id="fx-st-c">
            <label class="fld grow"><span>Op</span><input type="range" id="fx-st-o" min="0" max="100"></label>
          </div>
        </div>`;
        const q = s => b.querySelector(s);
        const sh = draft.shadow || { x: 8, y: 8, blur: 16, color: '#000000', opacity: .6 };
        const gl = draft.glow || { blur: 18, color: '#ffffff', opacity: .7 };
        const st = draft.stroke || { size: 4, color: '#ffffff', opacity: 1 };
        q('#fx-sh-on').checked = !!draft.shadow;
        q('#fx-gl-on').checked = !!draft.glow;
        q('#fx-st-on').checked = !!draft.stroke;
        const bind = (id, obj, key, scale = 1, isColor = false) => {
          const el = q(id);
          el.value = isColor ? obj[key] : (obj[key] * scale);
          el.oninput = () => {
            obj[key] = isColor ? el.value : (+el.value) / scale;
            applyDraft();
          };
        };
        bind('#fx-sh-x', sh, 'x'); bind('#fx-sh-y', sh, 'y'); bind('#fx-sh-b', sh, 'blur');
        bind('#fx-sh-c', sh, 'color', 1, true); bind('#fx-sh-o', sh, 'opacity', 100);
        bind('#fx-gl-b', gl, 'blur'); bind('#fx-gl-c', gl, 'color', 1, true); bind('#fx-gl-o', gl, 'opacity', 100);
        bind('#fx-st-s', st, 'size'); bind('#fx-st-c', st, 'color', 1, true); bind('#fx-st-o', st, 'opacity', 100);
        const vis = () => {
          q('#fx-sh-f').style.display = q('#fx-sh-on').checked ? 'flex' : 'none';
          q('#fx-sh-f2').style.display = q('#fx-sh-on').checked ? 'flex' : 'none';
          q('#fx-gl-f').style.display = q('#fx-gl-on').checked ? 'flex' : 'none';
          q('#fx-st-f').style.display = q('#fx-st-on').checked ? 'flex' : 'none';
        };
        ['fx-sh-on', 'fx-gl-on', 'fx-st-on'].forEach(id => q('#' + id).onchange = () => { vis(); applyDraft(); });
        vis();
        function applyDraft() {
          draft = {};
          if (q('#fx-sh-on').checked) draft.shadow = { ...sh };
          if (q('#fx-gl-on').checked) draft.glow = { ...gl };
          if (q('#fx-st-on').checked) draft.stroke = { ...st };
          l.effects = Object.keys(draft).length ? draft : null;
          P.markDirty();
        }
        b._cancel = () => { l.effects = orig; P.markDirty(); };
      },
      buttons: [
        { label: 'Cancel', cancel: true, onClick: c => { c(); l.effects = orig; P.markDirty(); } },
        { label: 'Apply', primary: true, onClick: c => { c(); l.effects = Object.keys(draft).length ? draft : null; l._fxdirty = true; l._pix = true; History.pushFull('Layer Effects'); renderLayers(); P.markDirty(); } }
      ]
    });
  }

  /* ============================ ADJUSTMENT DIALOGS ============================ */
  function adjustDialog(title, controls, run) {
    const l = P.activeLayer();
    if (!l) { toast('No active layer', 'err'); return; }
    P.rasterize(l);
    const snap = P.ctx2d(l.canvas).getImageData(0, 0, l.canvas.width, l.canvas.height);
    const vals = {};
    controls.forEach(c => vals[c.k] = c.def);
    /* slider previews are coalesced to one filter pass per animation frame: dragging a slider fires
       `input` far faster than a full-layer pixel op can run, which used to queue dozens of passes and
       freeze the dialog on large images */
    let pvQueued = false, pvRunning = false, pvAgain = false, pvClosed = false;
    const previewNow = () => {
      if (pvClosed) return;
      pvRunning = true;
      P.restoreLayerPixels(l, snap);
      P.setPreviewMode(true);
      try { run(vals, l); } catch (e) { console.error(e); }
      P.setPreviewMode(false);
      pvRunning = false;
      if (pvAgain) { pvAgain = false; preview(); }
    };
    const preview = () => {
      if (pvRunning) { pvAgain = true; return; }
      if (pvQueued) return; pvQueued = true;
      requestAnimationFrame(() => { pvQueued = false; previewNow(); });
    };
    openDialog({
      title,
      body(b, close) {
        b.innerHTML = controls.map(c => {
          if (c.t === 'seg') return `<div class="fld"><span>${c.label}</span><div class="seg">${c.opts.map(o => `<button data-v="${o}" class="${o === c.def ? 'on' : ''}">${o}</button>`).join('')}</div></div>`;
          return `<label class="fld"><span>${c.label}</span><div class="row"><input type="range" min="${c.min}" max="${c.max}" step="${c.step || 1}" value="${c.def}"><output>${c.def}${c.unit || ''}</output></div></label>`;
        }).join('');
        b.querySelectorAll('input[type=range]').forEach((inp, i) => {
          const c = controls[i];
          inp.oninput = () => {
            vals[c.k] = +inp.value;
            inp.nextElementSibling.textContent = inp.value + (c.unit || '');
            preview();
          };
        });
        b.querySelectorAll('.seg button').forEach(btn => {
          btn.onclick = () => {
            btn.parentElement.querySelectorAll('button').forEach(x => x.classList.remove('on'));
            btn.classList.add('on');
            const c = controls.find(c2 => c2.opts && c2.opts.includes(btn.dataset.v));
            vals[c.k] = btn.dataset.v;
            preview();
          };
        });
      },
      buttons: [
        {
          label: 'Cancel', cancel: true, onClick: c => {
            pvClosed = true; c(); P.restoreLayerPixels(l, snap); P.markDirty();
          }
        },
        {
          label: 'Apply', primary: true, onClick: c => {
            pvClosed = true; c();
            P.restoreLayerPixels(l, snap);
            run(vals, l);            /* pushes history itself */
            renderLayers();
          }
        }
      ]
    });
  }
  function brightnessDialog() {
    adjustDialog('Brightness / Contrast', [
      { k: 'b', label: 'Brightness', min: -100, max: 100, def: 0 },
      { k: 'c', label: 'Contrast', min: -100, max: 100, def: 0 }
    ], v => P.Adjust.brightnessContrast(v.b, v.c));
  }
  function exposureDialog() {
    adjustDialog('Exposure', [
      { k: 'ev', label: 'Exposure (EV)', min: -200, max: 200, def: 0, step: 1 }
    ], v => P.Adjust.exposure(v.ev / 100));
  }
  function hueSatDialog() {
    adjustDialog('Hue / Saturation / Lightness', [
      { k: 'h', label: 'Hue', min: -180, max: 180, def: 0, unit: '°' },
      { k: 's', label: 'Saturation', min: -100, max: 100, def: 0 },
      { k: 'l', label: 'Lightness', min: -100, max: 100, def: 0 }
    ], v => P.Adjust.hueSaturation(v.h, v.s, v.l));
  }
  function tempDialog() {
    adjustDialog('Colour Temperature', [
      { k: 't', label: 'Warm ← → Cool', min: -100, max: 100, def: 0 }
    ], v => P.Adjust.temperature(-v.t));
  }
  function balanceDialog() {
    adjustDialog('Colour Balance', [
      { k: 'tone', label: 'Tone', opts: ['shadows', 'mids', 'highlights'], def: 'mids' },
      { k: 'r', label: 'Cyan ← → Red', min: -100, max: 100, def: 0 },
      { k: 'g', label: 'Magenta ← → Green', min: -100, max: 100, def: 0 },
      { k: 'b', label: 'Yellow ← → Blue', min: -100, max: 100, def: 0 }
    ], v => {
      const tone = (v.tone || 'mids').toLowerCase();
      const shift = { r: v.r, g: v.g, b: v.b };
      P.Adjust.colorBalance(shift, shift, shift, tone === 'shadows' ? 'shadows' : tone === 'highlights' ? 'highlights' : 'mids');
    });
  }

  /* ============================ NEW / RESIZE / EXPORT ============================ */
  function newDocDialog() {
    openDialog({
      title: 'New Document',
      body(b, close) {
        b.innerHTML = `
        <div class="row wrap" id="nd-presets">
          <button class="btn sm" data-w="1080" data-h="1080">1080 × 1080</button>
          <button class="btn sm" data-w="1920" data-h="1080">1920 × 1080</button>
          <button class="btn sm" data-w="1080" data-h="1920">1080 × 1920</button>
          <button class="btn sm" data-w="2048" data-h="2048">2048 × 2048</button>
          <button class="btn sm" data-w="3000" data-h="2000">3000 × 2000</button>
        </div>
        <div class="grid2">
          <label class="fld"><span>Width (px)</span><input type="number" id="nd-w" min="1" max="16384" value="1280"></label>
          <label class="fld"><span>Height (px)</span><input type="number" id="nd-h" min="1" max="16384" value="1280"></label>
        </div>
        <label class="fld"><span>Background</span><select id="nd-bg">
          <option value="white">White</option><option value="transparent">Transparent</option>
          <option value="#000000">Black</option><option value="fg">Foreground colour</option>
        </select></label>
        <label class="fld"><span>Name</span><input type="text" id="nd-nm" value="Untitled"></label>`;
        b.querySelectorAll('#nd-presets button').forEach(btn => {
          btn.onclick = () => { b.querySelector('#nd-w').value = btn.dataset.w; b.querySelector('#nd-h').value = btn.dataset.h; };
        });
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'Create', primary: true, onClick: c => {
            const w = +document.getElementById('nd-w').value, h = +document.getElementById('nd-h').value;
            const bg = document.getElementById('nd-bg').value;
            const nm = document.getElementById('nd-nm').value || 'Untitled';
            c();
            if (w > 0 && h > 0) {
              const opts = { name: nm, transparent: bg === 'transparent' };
              if (bg === 'fg') opts.bg = Colors.fg;
              else if (!opts.transparent && bg !== 'white') opts.bg = bg;
              P.newDocument(w, h, opts);
              toast('New document created', 'ok');
            }
          }
        }
      ]
    });
  }
  function imageSizeDialog() {
    if (!P.Doc) return;
    const W = P.Doc.width, H = P.Doc.height;
    openDialog({
      title: 'Image Size',
      body(b, close) {
        b.innerHTML = `
        <div class="grid2">
          <label class="fld"><span>Width</span><input type="number" id="is-w" min="1" max="16384" value="${W}"></label>
          <label class="fld"><span>Height</span><input type="number" id="is-h" min="1" max="16384" value="${H}"></label>
        </div>
        <label class="chk"><input type="checkbox" id="is-lock" checked> <span>Lock aspect ratio</span></label>
        <div class="row wrap" id="is-presets">
          <button class="btn sm" data-k="0.5">50%</button>
          <button class="btn sm" data-k="0.25">25%</button>
          <button class="btn sm" data-k="2">200%</button>
          <button class="btn sm" data-k="fit">Fit screen</button>
        </div>`;
        const wi = b.querySelector('#is-w'), hi = b.querySelector('#is-h'), lk = b.querySelector('#is-lock');
        const ratio = W / H;
        wi.oninput = () => { if (lk.checked) hi.value = Math.round(+wi.value / ratio); };
        hi.oninput = () => { if (lk.checked) wi.value = Math.round(+hi.value * ratio); };
        b.querySelectorAll('#is-presets button').forEach(btn => {
          btn.onclick = () => {
            if (btn.dataset.k === 'fit') { const k = Math.min(4096 / W, 4096 / H, 1); wi.value = Math.round(W * k); hi.value = Math.round(H * k); }
            else { wi.value = Math.round(W * +btn.dataset.k); hi.value = Math.round(H * +btn.dataset.k); }
          };
        });
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'Resize', primary: true, onClick: c => {
            const w = +document.getElementById('is-w').value, h = +document.getElementById('is-h').value;
            c();
            if (w > 0 && h > 0 && (w !== P.Doc.width || h !== P.Doc.height)) {
              if (Math.max(w, h) > 8192 && !confirm(`Resize to ${w}×${h}? Large canvases may be slow on phones.`)) return;
              P.resizeDocument(w, h);
              toast(`Resized to ${w} × ${h}`, 'ok');
            }
          }
        }
      ]
    });
  }
  function exportDialog() {
    if (!P.Doc) { toast('Nothing to export yet', 'err'); return; }
    let fmt = 'image/png', quality = Settings.exportQuality / 100, scale = 1, transparent = true, name = (P.Doc.name || 'artwork').replace(/[^\w-]+/g, '_');
    let scope = 'doc';
    let scopeRect = () => null;
    openDialog({
      title: 'Export Image',
      cls: 'wide',
      body(b, close) {
        b.innerHTML = `
        <div class="exp-preview"><canvas id="exp-pv"></canvas></div>
        <div class="grid3">
          <label class="fld"><span>Format</span><select id="exp-fmt">
            <option value="image/png">PNG (transparent)</option>
            <option value="image/jpeg">JPG</option>
            <option value="image/webp">WebP</option>
            <option value="svg">SVG (vector)</option>
            <option value="pdf">PDF</option>
          </select></label>
          <label class="fld"><span>Scope</span><select id="exp-scope"><option value="doc">Whole document</option></select></label>
          <label class="fld"><span>Scale</span><select id="exp-scale">
            <option value="1">100%</option><option value="0.75">75%</option><option value="0.5">50%</option>
            <option value="0.25">25%</option><option value="0.125">12.5%</option>
          </select></label>
          <label class="fld"><span>Quality</span><div class="row"><input type="range" id="exp-q" min="10" max="100" value="${Settings.exportQuality}"><output>${Settings.exportQuality}%</output></div></label>
        </div>
        <div class="grid2">
          <label class="fld"><span>File name</span><input type="text" id="exp-nm" value="${name}"></label>
          <label class="fld"><span>Dimensions</span><input type="text" id="exp-dim" readonly></label>
        </div>
        <label class="chk" id="exp-tr-wrap"><input type="checkbox" id="exp-tr" checked> <span>Transparent background (PNG / WebP)</span></label>`;
        /* scope: document / artboards / slices */
        const scopeSel = b.querySelector('#exp-scope');
        const fillScope = () => {
          scopeSel.innerHTML = '<option value="doc">Whole document</option>';
          if (P.Doc.artboards) P.Doc.artboards.forEach((ab, i) => {
            const o = document.createElement('option');
            o.value = 'ab:' + i;
            o.textContent = `Artboard: ${ab.name} (${Math.round(ab.w)}×${Math.round(ab.h)})`;
            scopeSel.appendChild(o);
          });
          if (P.Doc.slices) P.Doc.slices.forEach((s, i) => {
            const o = document.createElement('option');
            o.value = 'sl:' + i;
            o.textContent = `Slice: ${s.name}`;
            scopeSel.appendChild(o);
          });
        };
        fillScope();
        scopeRect = () => {
          if (scope === 'doc') return null;
          const [t, idx] = scope.split(':');
          if (t === 'ab' && P.Doc.artboards[idx]) { const a = P.Doc.artboards[idx]; return { x: a.x, y: a.y, w: a.w, h: a.h }; }
          if (t === 'sl' && P.Doc.slices[idx]) { const s = P.Doc.slices[idx]; return { x: s.x, y: s.y, w: s.w, h: s.h }; }
          return null;
        };
        const pv = b.querySelector('#exp-pv');
        const drawPv = () => {
          const rect = scopeRect();
          const c = P.flattenCanvas({ transparent: transparent && fmt !== 'image/jpeg', rect: rect || undefined });
          const k = Math.min(600 / c.width, 140 / c.height, 1);
          pv.width = Math.max(1, Math.round(c.width * k));
          pv.height = Math.max(1, Math.round(c.height * k));
          const g = pv.getContext('2d');
          g.clearRect(0, 0, pv.width, pv.height);
          g.drawImage(c, 0, 0, pv.width, pv.height);
          const w = Math.round(c.width * scale), h = Math.round(c.height * scale);
          b.querySelector('#exp-dim').value = `${w} × ${h} px`;
        };
        scopeSel.onchange = e => { scope = e.target.value; drawPv(); };
        b.querySelector('#exp-fmt').onchange = e => {
          fmt = e.target.value;
          const raster = fmt.startsWith('image/');
          b.querySelector('#exp-tr-wrap').style.display = fmt === 'image/png' || fmt === 'image/webp' ? 'flex' : 'none';
          b.querySelector('#exp-scale').parentElement.style.display = raster ? '' : 'none';
          b.querySelector('#exp-q').parentElement.parentElement.style.display = raster ? '' : 'none';
          if (fmt === 'image/jpeg') transparent = false;
          drawPv();
        };
        b.querySelector('#exp-scale').onchange = e => { scale = +e.target.value; drawPv(); };
        b.querySelector('#exp-q').oninput = e => { quality = +e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; };
        b.querySelector('#exp-tr').onchange = e => { transparent = e.target.checked; drawPv(); };
        b.querySelector('#exp-nm').oninput = e => name = e.target.value;
        setTimeout(drawPv, 30);
      },
      buttons: [
        { label: 'Cancel', onClick: c => c() },
        {
          label: 'Export', primary: true, onClick: async c => {
            showProgress(true); await new Promise(r => setTimeout(r, 0)); /* let the progress bar paint before the heavy work */
            try {
              const rect = scopeRect();
              const base = name || 'artwork';
              if (fmt === 'svg') {
                const svg = window.VEC ? window.VEC.docToSVG({ rect: rect || undefined }) : '';
                if (!svg) throw new Error('SVG export unavailable');
                const blob = new Blob([svg], { type: 'image/svg+xml' });
                const fname = `${base}.svg`;
                await downloadBlob(fname, blob);
                c();
                toast(`Exported ${fname} · ${(blob.size / 1024).toFixed(0)} KB`, 'ok');
                return;
              }
              if (fmt === 'pdf') {
                if (!window.VEC) throw new Error('PDF export unavailable');
                const blob = await window.VEC.docToPDF({ rect: rect || undefined });
                const fname = `${base}.pdf`;
                await downloadBlob(fname, blob);
                c();
                toast(`Exported ${fname} · ${(blob.size / 1024).toFixed(0)} KB`, 'ok');
                return;
              }
              const full = P.flattenCanvas({ transparent: transparent && fmt !== 'image/jpeg', rect: rect || undefined });
              const w = Math.max(1, Math.round(full.width * scale)), h = Math.max(1, Math.round(full.height * scale));
              let out = full;
              if (scale !== 1) {
                out = P.makeCanvas(w, h);
                const g = P.ctx2d(out);
                g.imageSmoothingQuality = 'high';
                g.drawImage(full, 0, 0, w, h);
              }
              const ext = fmt === 'image/png' ? 'png' : fmt === 'image/webp' ? 'webp' : 'jpg';
              const blob = await new Promise((res, rej) => out.toBlob(b2 => b2 ? res(b2) : rej(new Error('encode failed')), fmt, quality));
              const fname = `${base}.${ext}`;
              await downloadBlob(fname, blob);
              Settings.exportQuality = Math.round(quality * 100);
              saveSettings();
              c();
              toast(`Exported ${fname} · ${(blob.size / 1024).toFixed(0)} KB`, 'ok');
            } catch (e) {
              console.error(e); toast('Export failed: ' + e.message, 'err');
            } finally { showProgress(false); }
          }
        }
      ]
    });
  }
  function saveSettings() { try { localStorage.setItem('pas.settings', JSON.stringify(Settings)); } catch (e) { } }

  /* ============================ SETTINGS / HELP ============================ */
  function settingsDialog() {
    openDialog({
      title: 'Settings',
      body(b) {
        b.innerHTML = `
        <label class="chk"><input type="checkbox" id="st-auto" ${Settings.autosave ? 'checked' : ''}> <span>Autosave projects (recover after crash)</span></label>
        <label class="fld inline"><span>Autosave every</span><input type="number" id="st-int" min="5" max="300" value="${Settings.autosaveSec}" style="width:80px"> <span>seconds</span></label>
        <label class="fld inline"><span>Max import size</span><select id="st-max">
          <option value="2048" ${Settings.maxDim == 2048 ? 'selected' : ''}>2048 px</option>
          <option value="4096" ${Settings.maxDim == 4096 ? 'selected' : ''}>4096 px</option>
          <option value="8192" ${Settings.maxDim == 8192 ? 'selected' : ''}>8192 px</option>
        </select></label>
        <label class="chk"><input type="checkbox" id="st-chk" ${Settings.showChecker ? 'checked' : ''}> <span>Show transparency checkerboard</span></label>
        <label class="chk"><input type="checkbox" id="st-ants" ${Settings.showAnts ? 'checked' : ''}> <span>Show marching ants (selection outline)</span></label>
        <label class="chk"><input type="checkbox" id="st-curs" ${Settings.brushCursor ? 'checked' : ''}> <span>Show brush cursor ring</span></label>
        <div class="divider"></div>
        <div class="row">
          <button class="btn sm" id="st-clear">Clear autosave data</button>
          <button class="btn sm" id="st-reset">Reset all settings</button>
        </div>`;
        const upd = () => {
          Settings.autosave = b.querySelector('#st-auto').checked;
          Settings.autosaveSec = Math.max(5, +b.querySelector('#st-int').value || 20);
          Settings.maxDim = +b.querySelector('#st-max').value;
          Settings.showChecker = b.querySelector('#st-chk').checked;
          Settings.showAnts = b.querySelector('#st-ants').checked;
          Settings.brushCursor = b.querySelector('#st-curs').checked;
          saveSettings(); P.requestRender();
        };
        b.querySelectorAll('input,select').forEach(el => el.onchange = upd);
        b.querySelector('#st-clear').onclick = async () => {
          try { await Store.del('autosave'); toast('Autosave cleared', 'ok'); } catch (e) { toast('Failed: ' + e.message, 'err'); }
        };
        b.querySelector('#st-reset').onclick = () => {
          ['pas.settings', 'pas.colors', 'pas.tools'].forEach(k => localStorage.removeItem(k));
          location.reload();
        };
      },
      buttons: [{ label: 'Done', primary: true, onClick: c => c() }]
    });
  }
  function shortcutsDialog() {
    if (window.Studio && Studio.Keys) return Studio.Keys.editor();
    const rows = [
      ['Move tool', 'V'], ['Direct selection', 'A'], ['Object selection', 'O'], ['Magic wand', 'W'],
      ['Lasso / Polygonal', 'L (press again to switch)'], ['Quick selection', 'Q'], ['Marquee M / Ellipse', 'M (again)'],
      ['Crop', 'C'], ['Brush / Pencil', 'B (again)'], ['Eraser', 'E'], ['Bucket / Gradient', 'G (again)'],
      ['Clone / Healing', 'S (again)'], ['Blur / Sharpen / Smudge', 'R (again)'],
      ['Shapes', 'U (again cycles)'], ['Pen / Freehand / Curve', 'P (again)'],
      ['Text', 'T'], ['Eyedropper', 'I'], ['Hand', 'H (or hold Space)'], ['Zoom', 'Z'],
      ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y'], ['Save project', 'Ctrl+S'], ['Export', 'Ctrl+Shift+E'],
      ['Deselect', 'Ctrl+D'], ['Select all', 'Ctrl+A'], ['Fit to screen', '0'], ['100% zoom', '1'],
      ['Zoom in / out', '+ / −'], ['Swap colours', 'X'], ['Default colours', 'D'],
      ['Delete selection area', 'Backspace (on selection)'], ['Commit crop / pen', 'Enter'], ['Cancel', 'Esc']
    ];
    openDialog({
      title: 'Keyboard Shortcuts', cls: 'wide',
      body: `<div class="kbd-list">${rows.map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div>`,
      buttons: [{ label: 'Close', primary: true, onClick: c => c() }]
    });
  }
  function aboutDialog() {
    openDialog({
      title: 'About PHOTO ART STUDIO', cls: 'narrow',
      body: `
        <div style="text-align:center;padding:10px 0">
          <svg viewBox="0 0 24 24" width="56" height="56"><rect width="24" height="24" rx="5" fill="#1473e6"/><path d="M5 18.5 9.5 9l3.2 5.4 2.1-3L19 18.5z" fill="#fff"/><circle cx="16.8" cy="7" r="2" fill="#ffd666"/></svg>
          <h3 style="margin:10px 0 4px">PHOTO ART STUDIO</h3>
          <div class="hint" style="margin-bottom:6px">Version 1.2 · Illustrator-style interface</div>
          <p class="hint">Professional photo editing & logo design.<br>Runs fully offline — your images never leave your device.</p>
        </div>`,
      buttons: [{ label: 'Close', primary: true, onClick: c => c() }]
    });
  }

  /* ============================ MENUS ============================ */
  const MENUS = [
    ['File', [
      ['New…', 'Ctrl+N', newDocDialog],
      ['Open Image…', 'Ctrl+O', () => $('#file-input').click()],
      ['Open Project…', '', openProjectsDialog],
      null,
      ['Save Project', 'Ctrl+S', () => window.saveProjectQuick()],
      ['Save Project As File…', '', () => window.exportProjectFile()],
      ['Import Project File…', '', () => $('#project-input').click()],
      null,
      ['Export Image…', 'Ctrl+Shift+E', exportDialog]
    ]],
    ['Edit', [
      ['Undo', 'Ctrl+Z', () => History.undo(), () => !History.canUndo()],
      ['Redo', 'Ctrl+Y', () => History.redo(), () => !History.canRedo()],
      null,
      ['Select All', 'Ctrl+A', () => { if (P.Doc) { Sel.setRect(0, 0, P.Doc.width, P.Doc.height, 'new', 0); History.push('Select All'); } }],
      ['Deselect', 'Ctrl+D', () => { Sel.clear(); History.push('Deselect'); }],
      ['Invert Selection', '', () => { if (Sel.mask) { Sel.invert(); History.push('Invert'); } }],
      null,
      ['Fill with Foreground', 'Alt+Backspace', () => { if (P.activeLayer()) P.fillSelection(P.activeLayer(), Colors.fg); }],
      ['Fill with Background', 'Ctrl+Backspace', () => { if (P.activeLayer()) P.fillSelection(P.activeLayer(), Colors.bg); }],
      null,
      ['Reset Tool Settings', '', () => Tools.resetTS(Tools.active)]
    ]],
    ['Image', [
      ['Image Size…', '', imageSizeDialog],
      ['Rotate 90° CW', '', () => P.rotateDocument(1)],
      ['Rotate 90° CCW', '', () => P.rotateDocument(-1)],
      ['Flip Horizontal', '', () => P.flipDocument('h')],
      ['Flip Vertical', '', () => P.flipDocument('v')],
      null,
      ['Auto Enhance', '', () => { if (P.activeLayer()) P.Adjust.autoEnhance(); }],
      ['Adjustments', '', null, [
        ['Brightness / Contrast…', '', brightnessDialog],
        ['Exposure…', '', exposureDialog],
        ['Hue / Saturation…', '', hueSatDialog],
        ['Colour Temperature…', '', tempDialog],
        ['Colour Balance…', '', balanceDialog]
      ]],
      null,
      ['Flatten Image', '', () => confirmDialog('Flatten Image', 'Merge all visible layers into one background layer?', () => P.flattenDocument(), 'Flatten')]
    ]],
    ['Layer', [
      ['New Layer', 'Ctrl+Shift+N', () => (window.LayersPanel && window.LayersPanel.ready) ? window.LayersPanel.addLayer() : addLayer()],
      ['New Raster Layer', '', () => addLayer()],
      ['New Sublayer', '', () => window.LayersPanel && window.LayersPanel.ready && window.LayersPanel.addSublayer()],
      ['Collect in New Layer', '', () => window.LayersPanel && window.LayersPanel.ready && window.LayersPanel.collectInNewLayer()],
      ['Layer Options…', '', () => window.LayersPanel && window.LayersPanel.ready && window.LayersPanel.layerOptions()],
      ['Duplicate Layer', 'Ctrl+J', dupLayer],
      ['Delete Layer', '', delLayer],
      null,
      ['Group Layers…', '', groupDialog],
      ['Ungroup', '', () => ungroup()],
      ['Add Layer Mask', '', () => toggleMask()],
      ['Clipping Mask', '', () => toggleClip()],
      ['Layer Effects…', '', () => effectsDialog()],
      ['Rasterize Layer', '', () => { const l = P.activeLayer(); if (l && l.type !== 'raster') { P.rasterize(l); History.pushFull('Rasterize'); renderLayers(); } }],
      null,
      ['Merge Down', '', () => P.mergeDown()],
      ['Move Layer Up', '', () => moveLayer(1)],
      ['Move Layer Down', '', () => moveLayer(-1)]
    ]],
    ['Filter', [
      ['Blur', '', () => { if (P.activeLayer()) P.Filters.blur(P.activeLayer(), 6); }],
      ['Sharpen', '', () => { if (P.activeLayer()) P.Filters.sharpen(P.activeLayer(), 1); }],
      ['Remove Background (solid)', '', () => {
        const l = P.activeLayer();
        if (l) { P.removeBackground(l, 45); toast('Background removed — works best on solid backgrounds', 'ok'); }
      }],
      null,
      ['Grayscale', '', () => { if (P.activeLayer()) P.Filters.grayscale(P.activeLayer()); }],
      ['Sepia', '', () => { if (P.activeLayer()) P.Filters.sepia(P.activeLayer()); }],
      ['Invert', '', () => { if (P.activeLayer()) P.Filters.invert(P.activeLayer()); }],
      ['Vignette…', '', () => { if (P.activeLayer()) P.Filters.vignette(P.activeLayer(), .55); }],
      ['Film Noise', '', () => { if (P.activeLayer()) P.Filters.noise(P.activeLayer(), 22); }],
      ['Pixelate', '', () => { if (P.activeLayer()) P.Filters.pixelate(P.activeLayer(), 10); }]
    ]],
    ['View', [
      ['Zoom In', '+', () => P.setZoom(View.zoom * 1.5)],
      ['Zoom Out', '−', () => P.setZoom(View.zoom / 1.5)],
      ['Fit to Screen', '0', () => { P.fitView(); Bus.emit('view'); }],
      ['Actual Size', '1', () => { P.setZoom(1); Bus.emit('view'); }],
      null,
      ['Rotate View Left', '', () => P.rotateView(-1)],
      ['Rotate View Right', '', () => P.rotateView(1)],
      null,
      ['Checkerboard', '', () => { Settings.showChecker = !Settings.showChecker; saveSettings(); P.requestRender(); }, null, () => Settings.showChecker],
      ['Marching Ants', '', () => { Settings.showAnts = !Settings.showAnts; saveSettings(); P.requestRender(); }, null, () => Settings.showAnts],
      ['Brush Cursor', '', () => { Settings.brushCursor = !Settings.brushCursor; saveSettings(); }, null, () => Settings.brushCursor]
    ]],
    ['Help', [
      ['Keyboard Shortcuts…', '', shortcutsDialog, () => !Settings.shortcuts],
      ['Settings…', '', settingsDialog],
      null,
      ['About PHOTO ART STUDIO', '', aboutDialog]
    ]]
  ];
  const EXTRA_MENUS = [];   /* [label, items, insertBeforeLabel] registered by studio.js */
  function addMenu(label, items, before) {
    const i = EXTRA_MENUS.findIndex(m => m[0] === label);
    if (i >= 0) EXTRA_MENUS[i] = [label, items, before]; else EXTRA_MENUS.push([label, items, before]);
  }
  function addMenuItems(label, items) {
    const m = MENUS.find(x => x[0] === label) || EXTRA_MENUS.find(x => x[0] === label);
    if (m) m[1].push(...items);
  }
  function allMenus() {
    const out = MENUS.map(m => [m[0], m[1]]);
    EXTRA_MENUS.forEach(([label, items, before]) => {
      const i = before ? out.findIndex(m => m[0] === before) : -1;
      if (i >= 0) out.splice(i, 0, [label, items]); else out.push([label, items]);
    });
    return out;
  }
  function buildMenubar() {
    const bar = $('#menubar');
    bar.innerHTML = '';
    allMenus().forEach(([label, items]) => {
      const m = document.createElement('div');
      m.className = 'menu';
      const btn = document.createElement('button');
      btn.textContent = label;
      m.appendChild(btn);
      let pop = null;
      const close = () => { pop?.remove(); pop = null; m.classList.remove('open'); };
      const open = () => {
        document.querySelectorAll('.menu-pop').forEach(p => p.remove());
        document.querySelectorAll('.menu.open').forEach(x => x.classList.remove('open'));
        pop = document.createElement('div');
        pop.className = 'menu-pop';
        items.forEach(it => {
          if (!it) { const s = document.createElement('div'); s.className = 'sep'; pop.appendChild(s); return; }
          const [nm, key, fn, disabled, checked] = it;
          const b = document.createElement('button');
          const kl = Settings.shortcuts ? (window.Studio && Studio.Keys ? Studio.Keys.labelForCmd(nm, key) : key) : '';
          const chk = checked ? `<span class="chk">${checked() ? '✓' : ''}</span>` : '';
          b.innerHTML = `${chk}<span>${nm}</span>${kl ? `<span class="k">${kl}</span>` : ''}`;
          if (disabled && disabled()) b.disabled = true;
          b.onclick = () => { close(); fn && fn(); };
          pop.appendChild(b);
        });
        m.appendChild(pop);
        m.classList.add('open');
      };
      btn.onclick = e => { e.stopPropagation(); pop ? close() : open(); };
      m.onmouseenter = () => { if (pop) { close(); open(); } };
      bar.appendChild(m);
    });
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('.menu')) document.querySelectorAll('.menu.open').forEach(x => {
        x.querySelector('.menu-pop')?.remove(); x.classList.remove('open');
      });
    });
    /* mobile menu toggle */
    if (!$('#btn-menutoggle')) {
      const b = document.createElement('button');
      b.className = 'tb'; b.id = 'btn-menutoggle';
      b.dataset.tip = 'Menu';
      b.innerHTML = '<svg class="ic"><use href="#i-grid"/></svg>';
      b.onclick = () => bar.classList.toggle('mobile-open');
      $('#quickbar').prepend(b);
    }
  }

  /* ============================ PROJECTS ============================ */
  function openProjectsDialog() {
    openDialog({
      title: 'Open Project',
      body: async (b, close) => {
        b.innerHTML = '<p class="hint">Loading…</p>';
        let projects = [];
        try { projects = await Store.all('projects'); } catch (e) { }
        projects.sort((x, y) => (y.ts || 0) - (x.ts || 0));
        if (!projects.length) { b.innerHTML = '<p class="hint">No saved projects yet.<br>Use <b>File → Save Project</b> to keep your work here.</p>'; return; }
        b.innerHTML = '<div class="proj-list" id="prj-list"></div>';
        const list = b.querySelector('#prj-list');
        projects.forEach(pr => {
          const row = document.createElement('div');
          row.className = 'proj';
          row.innerHTML = `<div class="info"><b></b><span></span></div><button class="del" data-tip="Delete"><svg class="ic"><use href="#i-trash"/></svg></button>`;
          row.querySelector('b').textContent = pr.name || 'Untitled';
          row.querySelector('span').textContent = `${pr.w} × ${pr.h} · ${new Date(pr.ts).toLocaleString()} · ${pr.layers?.length || 0} layers`;
          if (pr.thumb) {
            const im = document.createElement('img');
            im.src = pr.thumb; im.style.cssText = 'width:54px;height:40px;object-fit:cover;border-radius:4px;background:#000;flex-shrink:0';
            row.prepend(im);
          }
          row.onclick = async e => {
            if (e.target.closest('.del')) {
              await Store.del('projects', pr.id);
              row.remove(); return;
            }
            try {
              showProgress(true);
              await window.openProjectById(pr.id);
              close();
              toast(`Opened “${pr.name}”`, 'ok');
            } catch (err) { toast('Open failed: ' + err.message, 'err'); }
            finally { showProgress(false); }
          };
          list.appendChild(row);
        });
      },
      buttons: [{ label: 'Close', onClick: c => c() }]
    });
  }
  function showProgress(v) { $('#progress').hidden = !v; }

  /* ============================ WIRING ============================ */
  function bindChrome() {
    $('#btn-undo').onclick = () => History.undo();
    $('#btn-redo').onclick = () => History.redo();
    $('#btn-open').onclick = () => $('#file-input').click();
    $('#btn-save').onclick = () => window.saveProjectQuick();
    $('#btn-export').onclick = exportDialog;
    $('#btn-settings').onclick = settingsDialog;
    $('#btn-screen').onclick = cycleScreenMode;
    $('#btn-panel').onclick = () => $('#rightpanel').classList.toggle('open');
    $('#panel-close').onclick = () => $('#rightpanel').classList.remove('open');
    $('#empty-open').onclick = () => $('#file-input').click();
    $('#empty-new').onclick = newDocDialog;
    $('#props-head').onclick = e => {
      if (e.target.closest('#props-reset')) return;
      propsCollapsed = !propsCollapsed;
      $('#props-body').classList.toggle('collapsed', propsCollapsed);
    };
    $('#props-reset').onclick = e => { e.stopPropagation(); Tools.resetTS(Tools.active); toast('Tool settings reset'); };

    $('#btn-zoom-in').onclick = () => P.setZoom(View.zoom * 1.4);
    $('#btn-zoom-out').onclick = () => P.setZoom(View.zoom / 1.4);
    $('#btn-zoom-fit').onclick = () => { P.fitView(); Bus.emit('view'); };
    $('#btn-rot-l').onclick = () => P.rotateView(-1);
    $('#btn-rot-r').onclick = () => P.rotateView(1);
    const zi = $('#zoom-input');
    zi.onchange = () => {
      const v = parseFloat(zi.value);
      if (!isNaN(v)) P.setZoom(v / 100);
      Bus.emit('view');
    };
    zi.onkeydown = e => { if (e.key === 'Enter') zi.blur(); e.stopPropagation(); };

    /* layer controls */
    $('#la-add').onclick = () => addLayer();
    $('#la-dup').onclick = dupLayer;
    $('#la-del').onclick = delLayer;
    $('#la-up').onclick = () => moveLayer(1);
    $('#la-down').onclick = () => moveLayer(-1);
    $('#la-group').onclick = groupDialog;
    $('#la-mask').onclick = () => toggleMask();
    $('#la-fx').onclick = () => effectsDialog();
    $('#layer-blend').onchange = e => {
      const l = P.activeLayer(); if (!l) return;
      l.blend = e.target.value;
      History.pushFull('Blend Mode');
      renderLayers(); P.markDirty();
    };
    $('#layer-opacity').oninput = e => {
      const l = P.activeLayer(); if (!l) return;
      l.opacity = +e.target.value / 100;
      $('#layer-opacity-v').textContent = e.target.value + '%';
      P.markDirty();
    };
    $('#layer-opacity').onchange = () => { const l = P.activeLayer(); if (l) { l._pix = true; History.push('Layer Opacity'); renderLayers(); } };
    $('#color-mini').onclick = () => openColorPicker('fg');
    $('#mini-fg').onclick = e => { e.stopPropagation(); openColorPicker('fg'); };
    $('#mini-bg').onclick = e => { e.stopPropagation(); openColorPicker('bg'); };

    /* bus */
    Bus.on('toast', toast);
    Bus.on('hint', hint);
    Bus.on('tool', () => { renderProps(); updateStatus(); });
    Bus.on('layers', () => { renderLayersSoon(); });
    Bus.on('doc', () => {
      renderLayersSoon(); renderProps(); updateStatus();
      const stage = $('#stage');
      stage.classList.toggle('empty', !P.Doc);
      $('#stage-empty').style.display = P.Doc ? 'none' : '';
      if (P.Doc) hint('');
    });
    Bus.on('history', () => {
      $('#btn-undo').disabled = !History.canUndo();
      $('#btn-redo').disabled = !History.canRedo();
      renderLayersSoon();
    });
    Bus.on('view', () => {
      $('#zoom-input').value = Math.round(View.zoom * 100) + '%';
      $('#status-zoom').textContent = Math.round(View.zoom * 100) + '%';
    });
    Bus.on('status-pos', p => {
      $('#status-pos').textContent = `${Math.round(p.x)}, ${Math.round(p.y)}`;
    });
    Bus.on('colors', () => {
      const fg = $('#mini-fg'), bg = $('#mini-bg');
      if (fg) fg.style.background = Colors.fg;
      if (bg) bg.style.background = Colors.bg;
      const ae = document.activeElement;
      const typing = ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && $('#props-body')?.contains(ae);
      if (!typing) renderProps();
    });
    Bus.on('open-picker', openColorPicker);
    Bus.on('focus-text', () => { });
    Bus.on('draw', () => {
      const now = performance.now();
      if (now - thumbTimer > 450) { thumbTimer = now; refreshThumbs(); }
    });
    Bus.on('active-layer', () => { $('#layer-blend').value = P.activeLayer()?.blend || 'source-over'; $('#layer-opacity').value = Math.round((P.activeLayer()?.opacity || 1) * 100); });
  }
  function updateStatus() {
    const d = Tools.defs[Tools.active];
    $('#status-tool').textContent = d ? d.name : '';
    if (P.Doc) {
      $('#status-doc').textContent = P.Doc.name;
      $('#status-size').textContent = `${P.Doc.width} × ${P.Doc.height}`;
    } else {
      $('#status-doc').textContent = 'No document';
      $('#status-size').textContent = '—';
    }
    $('#status-zoom').textContent = Math.round(View.zoom * 100) + '%';
  }
  /* continuous ants animation */
  function animLoop() {
    if (Sel.mask && Settings.showAnts && P.Doc) P.requestRender();
    setTimeout(() => requestAnimationFrame(animLoop), 200);
  }

  function init() {
    if (!Settings.shortcuts) document.querySelectorAll('[data-tip]').forEach(el => { el.dataset.tip = el.dataset.tip.replace(/\s*\((?:Ctrl|Shift|Alt|F|[-+0\/])[^)]*\)/g, '').replace(/\s*\(F\)\s*—/, ' —'); });
    buildMenubar();
    bindChrome();
    initTooltips();
    renderProps();
    renderLayers();
    updateStatus();
    animLoop();
    Bus.on('sel', () => { if (Tools.active && ['marquee', 'ellipsem', 'lasso', 'polylasso', 'magic', 'quick', 'object'].includes(Tools.active)) { } });
    Bus.on('props', () => { });
  }
  return {
    init, toast, hint, openDialog, promptDialog, confirmDialog,
    openColorPicker, exportDialog, newDocDialog, imageSizeDialog,
    settingsDialog, shortcutsDialog, openProjectsDialog, showProgress,
    renderProps, renderLayers, refreshThumbs, updateStatus,
    addLayer, dupLayer, delLayer, moveLayer, groupDialog, ungroup,
    toggleMask, toggleClip, effectsDialog, layerMenu, popupMenu,
    adjustDialog, brightnessDialog, exposureDialog, hueSatDialog, tempDialog, balanceDialog,
    railCustomize, cycleScreenMode, exitScreenMode, convertToOutlines,
    artboardUI, sliceUI, symbolUI, graphUI, objectSection, gradientEditor,
    xfObj, objBounds, translateObj,
    addMenu, addMenuItems, allMenus, buildMenubar, aboutDialog, MENUS, fieldFor
  };
})();
window.UI = UI;
