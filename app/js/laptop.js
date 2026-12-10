/* =====================================================================
   PHOTO ART STUDIO — laptop.js
   Floating "laptop" input: a compact on-screen keyboard + a trackpad
   with left/right buttons and a scroll strip, driving a visible pointer.
   Lets touch devices use keyboard shortcuts, precise hover/click/drag,
   right-click, wheel-zoom and text entry exactly like a laptop.

   Everything is synthesised through the normal DOM event path
   (PointerEvent / MouseEvent / WheelEvent / KeyboardEvent) so every
   existing tool, menu, dialog and panel works unchanged. Synthetic
   events carry `ev.virtual = true`; main.js / studio.js honour
   shortcuts for virtual keys even when Settings.shortcuts is off
   (the Android build).
   ===================================================================== */
(function () {
  'use strict';
  const LS = 'pas.laptop';
  const DEF = { x: null, y: null, kb: true, pad: true, speed: 1.5, legend: true, open: false };
  let S = DEF;
  try { S = Object.assign({}, DEF, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) { /* ignore */ }
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { /* ignore */ } };
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, cls, txt) => { const el = document.createElement(tag); if (cls) el.className = cls; if (txt != null) el.textContent = txt; return el; };
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* ignore */ } };
  const toast = (m, k) => { if (window.UI && UI.toast) UI.toast(m, k); };

  /* ------------------------------------------------------------------
     keyboard layout
     ------------------------------------------------------------------ */
  const SHIFT = { '`': '~', 1: '!', 2: '@', 3: '#', 4: '$', 5: '%', 6: '^', 7: '&', 8: '*', 9: '(', 0: ')', '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?' };
  const CODE = { '`': 'Backquote', '-': 'Minus', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', ',': 'Comma', '.': 'Period', '/': 'Slash', ' ': 'Space' };
  const FN = { 1: 'F1', 2: 'F2', 3: 'F3', 4: 'F4', 5: 'F5', 6: 'F6', 7: 'F7', 8: 'F8', 9: 'F9', 0: 'F10', '-': 'F11', '=': 'F12' };
  const K = (k, w, label, cls) => ({ k, w: w || 1, label, cls });
  const ROWS = [
    [K('Escape', 1.3, 'Esc', 'fn'), K('`'), K('1'), K('2'), K('3'), K('4'), K('5'), K('6'), K('7'), K('8'), K('9'), K('0'), K('-'), K('='), K('Backspace', 1.7, '⌫', 'fn')],
    [K('Tab', 1.5, 'Tab', 'fn'), K('q'), K('w'), K('e'), K('r'), K('t'), K('y'), K('u'), K('i'), K('o'), K('p'), K('['), K(']'), K('\\', 1.5)],
    [K('CapsLock', 1.9, 'Caps', 'fn mod'), K('a'), K('s'), K('d'), K('f'), K('g'), K('h'), K('j'), K('k'), K('l'), K(';'), K("'"), K('Enter', 2.1, 'Enter ⏎', 'fn enter')],
    [K('Shift', 2.1, '⇧ Shift', 'fn mod'), K('z'), K('x'), K('c'), K('v'), K('b'), K('n'), K('m'), K(','), K('.'), K('/'), K('ArrowUp', 1, '▲', 'fn'), K('Delete', 1.4, 'Del', 'fn')],
    [K('Control', 1.5, 'Ctrl', 'fn mod'), K('Fn', 1, 'Fn', 'fn mod'), K('Alt', 1.3, 'Alt', 'fn mod'), K(' ', 5.2, '', 'space'), K('Alt', 1.1, 'Alt', 'fn mod'), K('ArrowLeft', 1, '◀', 'fn'), K('ArrowDown', 1, '▼', 'fn'), K('ArrowRight', 1, '▶', 'fn')]
  ];
  const mods = { Shift: 0, Control: 0, Alt: 0 }; /* 0 off · 1 one-shot · 2 locked */
  let caps = false, fn = false;

  /* ------------------------------------------------------------------
     DOM
     ------------------------------------------------------------------ */
  let panel, kbEl, padWrap, padEl, cursorEl, fab;
  let cx = Math.round(innerWidth * .5), cy = Math.round(innerHeight * .45);
  const keyEls = [];

  function build() {
    if (panel) return;
    panel = h('div'); panel.id = 'laptop'; panel.setAttribute('aria-label', 'Laptop keyboard and trackpad');
    /* header */
    const head = h('div', 'lp-head');
    const grip = h('div', 'lp-grip'); grip.innerHTML = '<span class="lp-dots">⋮⋮</span> Laptop';
    const btns = h('div', 'lp-btns');
    const mk = (a, txt, tip) => { const b = h('div', 'lp-hb', txt); b.dataset.a = a; b.title = tip; btns.appendChild(b); return b; };
    const bKb = mk('kb', '⌨', 'Show / hide keyboard');
    const bPad = mk('pad', '▭', 'Show / hide trackpad');
    const bLeg = mk('legend', 'Aa', 'Show tool names on keys');
    const bSpd = mk('speed', '', 'Pointer speed');
    mk('close', '✕', 'Close (keeps settings)');
    head.append(grip, btns);
    panel.appendChild(head);
    /* keyboard */
    kbEl = h('div', 'lp-kb');
    ROWS.forEach(row => {
      const r = h('div', 'lp-row');
      row.forEach(def => {
        const el = h('div', 'lp-key' + (def.cls ? ' ' + def.cls : ''));
        el.style.flex = def.w + ' 1 0';
        el.dataset.k = def.k;
        const cap = h('span', 'lp-cap', def.label != null ? def.label : def.k);
        el.appendChild(cap);
        if (SHIFT[def.k] !== undefined) { const s = h('span', 'lp-sym', SHIFT[def.k]); el.insertBefore(s, cap); }
        if (/^[a-z]$/.test(def.k)) el.appendChild(h('span', 'lp-leg', ''));
        el.__def = def;
        bindKey(el);
        keyEls.push(el);
        r.appendChild(el);
      });
      kbEl.appendChild(r);
    });
    panel.appendChild(kbEl);
    /* trackpad */
    padWrap = h('div', 'lp-padwrap');
    padEl = h('div', 'lp-pad');
    const hint = h('div', 'lp-padhint'); hint.innerHTML = '<span class="long">tap · click &nbsp;&nbsp; hold · drag &nbsp;&nbsp; two fingers · scroll / zoom &nbsp;&nbsp; two-finger tap · right-click</span><span class="short">tap click · hold drag · 2 fingers scroll · 2-tap right-click</span>'; padEl.appendChild(hint);
    const strip = h('div', 'lp-strip'); strip.title = 'Scroll / zoom';
    const mb = h('div', 'lp-mb');
    const bl = h('div', 'lp-mbtn lp-l', 'L'); const br = h('div', 'lp-mbtn lp-r', 'R');
    mb.append(bl, br);
    padWrap.append(padEl, strip, mb);
    panel.appendChild(padWrap);
    bindPad(padEl, strip, bl, br);
    /* pointer */
    cursorEl = h('div'); cursorEl.id = 'vcursor';
    cursorEl.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 1.5 L2 20 L7 15.5 L10.5 23 L13.8 21.6 L10.3 14.3 L17 14.3 Z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg><div class="vc-ring"></div>';
    /* panel wiring */
    panel.addEventListener('pointerdown', e => { if (e.cancelable && !e.target.closest('.lp-grip')) e.preventDefault(); }, { passive: false });
    panel.addEventListener('contextmenu', e => e.preventDefault());
    panel.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    panel.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    /* touchstart is prevented on the panel (no scroll/zoom), which suppresses click → use pointerup */
    btns.addEventListener('pointerup', e => {
      const b = e.target.closest('.lp-hb'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'kb') { S.kb = !S.kb; if (!S.kb && !S.pad) S.pad = true; }
      else if (a === 'pad') { S.pad = !S.pad; if (!S.kb && !S.pad) S.kb = true; }
      else if (a === 'legend') S.legend = !S.legend;
      else if (a === 'speed') { const sp = [1, 1.5, 2, 2.8]; S.speed = sp[(sp.indexOf(S.speed) + 1) % sp.length]; toast('Pointer speed ' + S.speed + '×'); }
      else if (a === 'close') { close(); return; }
      save(); apply();
    });
    bindDrag(grip);
    document.body.append(panel, cursorEl);
    /* floating toggle button */
    fab = h('button', 'lp-fab'); fab.id = 'laptop-fab'; fab.type = 'button'; fab.tabIndex = -1; fab.title = 'Laptop keyboard & trackpad';
    fab.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="11" rx="1.5"/><path d="M1.5 19h21M7 8.5h1M10 8.5h1M13 8.5h1M16 8.5h1M7 11.5h1M10 11.5h1M13 11.5h1M16 11.5h1M9 14h6"/></svg>';
    fab.addEventListener('pointerdown', e => e.preventDefault());
    fab.addEventListener('click', toggle);
    document.body.appendChild(fab);
    panel.__btns = { bKb, bPad, bLeg, bSpd };
    apply();
  }

  function apply() {
    if (!panel) return;
    const { bKb, bPad, bLeg, bSpd } = panel.__btns;
    kbEl.style.display = S.kb ? '' : 'none';
    padWrap.style.display = S.pad ? '' : 'none';
    bKb.classList.toggle('on', S.kb); bPad.classList.toggle('on', S.pad); bLeg.classList.toggle('on', S.legend);
    bSpd.textContent = S.speed + '×';
    panel.classList.toggle('no-legend', !S.legend);
    legends();
    place();
  }

  /* tool-name legends on letter keys (from Tools.defs single-letter keys) */
  function legends() {
    if (!window.Tools || !Tools.defs) return;
    const map = {}, smap = {};
    Object.entries(Tools.defs).forEach(([id, d]) => {
      if (d.key && /^[A-Z]$/.test(d.key) && !map[d.key]) map[d.key] = d.name;
      const m = d.skey && /^Shift\+([A-Z])$/.exec(d.skey); if (m && !smap[m[1]]) smap[m[1]] = d.name;
    });
    const shifted = mods.Shift > 0;
    keyEls.forEach(el => {
      const leg = el.querySelector('.lp-leg'); if (!leg) return;
      const K = el.dataset.k.toUpperCase();
      const n = shifted ? (smap[K] || '') : map[K];
      leg.textContent = n ? shortName(n) : '';
    });
  }

  const SHORT = { 'Direct Selection': 'Direct', 'Selection Tool': 'Select', 'Rectangular Marquee': 'Marquee', 'Clone Stamp': 'Clone', 'Free Transform': 'Transform', 'Column Graph': 'Graph', 'Magic Wand': 'Wand', 'Paint Bucket': 'Bucket', 'Live Paint Bucket': 'LivePaint', 'Object Selection': 'Object', 'Paintbrush Tool': 'Brush', 'Eyedropper Tool': 'Eyedrop', 'Lasso Tool': 'Lasso', 'Blend Tool': 'Blend', 'Mesh Tool': 'Mesh', 'Type Tool': 'Type', 'Hand Tool': 'Hand', 'Zoom Tool': 'Zoom', 'Pen Tool': 'Pen', 'Pencil Tool': 'Pencil', 'Crop Tool': 'Crop', 'Blur Tool': 'Blur', 'Rectangle Tool': 'Rect' };
  function shortName(n) { if (SHORT[n]) return SHORT[n]; const w = n.replace(/ Tool$/, '').split(' '); return (w.length > 1 && /^(Free|Live|Rect|Live)$/.test(w[0]) ? w[0] + w[1] : w[0]).slice(0, 9); }

  /* keep the panel on screen; default = bottom centre */
  function place() {
    if (!panel) return;
    const w = panel.offsetWidth, hh = panel.offsetHeight;
    let x = S.x, y = S.y;
    if (x == null || y == null) { x = Math.round((innerWidth - w) / 2); y = innerHeight - hh - 46; }
    x = Math.max(0, Math.min(innerWidth - w, x)); y = Math.max(0, Math.min(innerHeight - 28, y));
    panel.style.left = x + 'px'; panel.style.top = y + 'px';
  }
  function bindDrag(grip) {
    let sx, sy, ox, oy, id = null;
    grip.addEventListener('pointerdown', e => {
      id = e.pointerId; sx = e.clientX; sy = e.clientY; ox = panel.offsetLeft; oy = panel.offsetTop;
      try { grip.setPointerCapture(id); } catch (err) { /* synthetic */ }
      e.preventDefault();
    });
    grip.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      S.x = ox + e.clientX - sx; S.y = oy + e.clientY - sy; place();
    });
    const up = e => { if (e.pointerId !== id) return; id = null; S.x = panel.offsetLeft; S.y = panel.offsetTop; save(); };
    grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  }

  /* ------------------------------------------------------------------
     KEYBOARD → synthetic KeyboardEvents (+ text insertion in fields)
     ------------------------------------------------------------------ */
  const isTyping = el => !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable);
  function modState() { return { ctrlKey: mods.Control > 0, shiftKey: mods.Shift > 0, altKey: mods.Alt > 0, metaKey: false }; }
  function resolve(def) {
    const k = def.k;
    if (fn && FN[k] !== undefined) return { key: FN[k], code: FN[k] };
    if (/^[a-z]$/.test(k)) { const up = (mods.Shift > 0) !== caps; return { key: up ? k.toUpperCase() : k, code: 'Key' + k.toUpperCase() }; }
    if (/^[0-9]$/.test(k)) return { key: mods.Shift > 0 ? SHIFT[k] : k, code: 'Digit' + k };
    if (SHIFT[k] !== undefined) return { key: mods.Shift > 0 ? SHIFT[k] : k, code: CODE[k] || k };
    if (k === ' ') return { key: ' ', code: 'Space' };
    return { key: k, code: k };
  }
  function kev(type, key, code, repeat) {
    const ev = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, composed: true, repeat: !!repeat, view: window, ...modState() });
    try { ev.virtual = true; } catch (e) { /* ignore */ }
    return ev;
  }
  function target() { const ae = document.activeElement; return ae && ae !== document.body && !panel.contains(ae) ? ae : document.body; }

  /* text editing helpers for inputs / textareas / contentEditable */
  function editText(el, key) {
    const fire = (t, data) => { try { el.dispatchEvent(new InputEvent(t, { bubbles: true, data, inputType: data != null ? 'insertText' : 'deleteContentBackward' })); } catch (e) { el.dispatchEvent(new Event(t, { bubbles: true })); } };
    if (el.isContentEditable) {
      if (key.length === 1) document.execCommand('insertText', false, key);
      else if (key === 'Enter') document.execCommand('insertParagraph');
      else if (key === 'Backspace') document.execCommand('delete');
      else if (key === 'Delete') document.execCommand('forwardDelete');
      else return false;
      return true;
    }
    if (el.tagName === 'SELECT') {
      if (key === 'ArrowDown' || key === 'ArrowUp') { const i = el.selectedIndex + (key === 'ArrowDown' ? 1 : -1); if (i >= 0 && i < el.options.length) { el.selectedIndex = i; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } return true; }
      return false;
    }
    const numeric = el.tagName === 'INPUT' && !/^(text|search|url|tel|password|email)$/.test(el.type || 'text');
    const ctrl = mods.Control > 0;
    if (ctrl) {
      if (key === 'a' || key === 'A') { try { el.select(); } catch (e) { /* ignore */ } return true; }
      return false;
    }
    if (numeric) {
      /* number / range / color etc: no selection API */
      if (el.type === 'number' || el.type === 'range') {
        if (key === 'ArrowUp' || key === 'ArrowDown') { const step = +el.step || 1; el.value = String((+el.value || 0) + (key === 'ArrowUp' ? step : -step)); fire('input'); el.dispatchEvent(new Event('change', { bubbles: true })); return true; }
        if (el.type === 'number') {
          if (/^[0-9.\-]$/.test(key)) { el.value = (el.value || '') + key; fire('input', key); return true; }
          if (key === 'Backspace') { el.value = String(el.value || '').slice(0, -1); fire('input'); return true; }
        }
      }
      if (key === 'Enter') { el.dispatchEvent(new Event('change', { bubbles: true })); return true; }
      return false;
    }
    const s = el.selectionStart == null ? el.value.length : el.selectionStart, e = el.selectionEnd == null ? el.value.length : el.selectionEnd, v = el.value;
    const set = (txt, pos) => { el.value = txt; try { el.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } };
    if (key.length === 1) { set(v.slice(0, s) + key + v.slice(e), s + 1); fire('input', key); return true; }
    if (key === 'Enter') {
      if (el.tagName === 'TEXTAREA') { set(v.slice(0, s) + '\n' + v.slice(e), s + 1); fire('input', '\n'); return true; }
      el.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }
    if (key === 'Backspace') { if (s !== e) set(v.slice(0, s) + v.slice(e), s); else if (s > 0) set(v.slice(0, s - 1) + v.slice(e), s - 1); fire('input'); return true; }
    if (key === 'Delete') { if (s !== e) set(v.slice(0, s) + v.slice(e), s); else set(v.slice(0, s) + v.slice(s + 1), s); fire('input'); return true; }
    if (key === 'ArrowLeft') { const p = mods.Shift > 0 ? s : Math.max(0, s - 1); try { el.setSelectionRange(p, mods.Shift > 0 ? e : p); } catch (err) { /* ignore */ } return true; }
    if (key === 'ArrowRight') { const p = Math.min(v.length, e + 1); try { el.setSelectionRange(mods.Shift > 0 ? s : p, p); } catch (err) { /* ignore */ } return true; }
    if (key === 'Home') { try { el.setSelectionRange(0, 0); } catch (err) { /* ignore */ } return true; }
    if (key === 'End') { try { el.setSelectionRange(v.length, v.length); } catch (err) { /* ignore */ } return true; }
    return false;
  }
  function focusables() {
    return [...document.querySelectorAll('input,textarea,select,button,[tabindex],[contenteditable="true"]')].filter(el => !el.disabled && el.tabIndex >= 0 && !panel.contains(el) && el.offsetParent !== null);
  }
  function tabTo(dir) {
    const list = focusables(); if (!list.length) return;
    const ae = document.activeElement;
    let i = list.indexOf(ae);
    /* stay inside an open dialog */
    const dlg = ae && ae.closest ? ae.closest('#modal-root .overlay') : null;
    const scoped = dlg ? list.filter(el => dlg.contains(el)) : list;
    i = scoped.indexOf(ae);
    const nx = scoped[(i + dir + scoped.length) % scoped.length];
    if (nx) { nx.focus({ preventScroll: true }); if (nx.select && /INPUT|TEXTAREA/.test(nx.tagName)) { try { nx.select(); } catch (e) { /* ignore */ } } }
  }

  /** Send a full key press (down + up) through the app. Returns the keydown event. */
  function sendKey(key, opts = {}) {
    const prev = { ...mods };
    if (opts.ctrl) mods.Control = 1; if (opts.shift) mods.Shift = 1; if (opts.alt) mods.Alt = 1;
    const code = opts.code || (/^[a-zA-Z]$/.test(key) ? 'Key' + key.toUpperCase() : /^[0-9]$/.test(key) ? 'Digit' + key : CODE[key] || key);
    const d = keyDown(key, code, false);
    keyUp(key, code);
    Object.assign(mods, prev); paintMods();
    return d;
  }
  function keyDown(key, code, repeat) {
    const t = target();
    const ev = kev('keydown', key, code, repeat);
    t.dispatchEvent(ev);
    if (!ev.defaultPrevented) {
      if (key === 'Tab') { tabTo(mods.Shift > 0 ? -1 : 1); ev.preventDefault(); }
      else if (isTyping(t)) {
        const done = editText(t, key);
        if (done && key.length === 1) { /* keypress for legacy listeners */ try { t.dispatchEvent(new KeyboardEvent('keypress', { key, code, bubbles: true, cancelable: true, charCode: key.charCodeAt(0), ...modState() })); } catch (e) { /* ignore */ } }
      }
    }
    return ev;
  }
  function keyUp(key, code) { target().dispatchEvent(kev('keyup', key, code, false)); }

  /* on-screen key behaviour: press = keydown (+ auto-repeat), release = keyup */
  function bindKey(el) {
    let timer = null, rep = null, held = false, cur = null;
    const def = el.__def;
    const down = e => {
      if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
      buzz(8);
      if (def.cls && def.cls.includes('mod')) {
        if (def.k === 'CapsLock') caps = !caps;
        else if (def.k === 'Fn') fn = !fn;
        else mods[def.k] = (mods[def.k] + 1) % 3;
        paintMods();
        return;
      }
      held = true; el.classList.add('down');
      cur = resolve(def);
      keyDown(cur.key, cur.code, false);
      clearTimeout(timer); clearInterval(rep);
      timer = setTimeout(() => { rep = setInterval(() => { if (held) keyDown(cur.key, cur.code, true); }, 55); }, 420);
    };
    const up = () => {
      clearTimeout(timer); clearInterval(rep); timer = rep = null;
      if (!held) return;
      held = false; el.classList.remove('down');
      keyUp(cur.key, cur.code);
      /* one-shot modifiers release after the next real key */
      let changed = false;
      Object.keys(mods).forEach(m => { if (mods[m] === 1) { mods[m] = 0; changed = true; } });
      if (changed) paintMods();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }
  function paintMods() {
    keyEls.forEach(el => {
      const k = el.dataset.k;
      if (k in mods) { el.classList.toggle('on', mods[k] === 1); el.classList.toggle('lock', mods[k] === 2); }
      else if (k === 'CapsLock') el.classList.toggle('lock', caps);
      else if (k === 'Fn') el.classList.toggle('lock', fn);
    });
    const up = (mods.Shift > 0) !== caps;
    keyEls.forEach(el => {
      const k = el.dataset.k;
      const cap = el.querySelector('.lp-cap');
      if (/^[a-z]$/.test(k)) cap.textContent = up ? k.toUpperCase() : k;
      else if (fn && FN[k] !== undefined) cap.textContent = FN[k];
      else if (SHIFT[k] !== undefined && !(el.__def.label != null)) cap.textContent = k;
    });
    kbEl.classList.toggle('shifted', mods.Shift > 0);
    legends();
  }

  /* ------------------------------------------------------------------
     TRACKPAD → synthetic pointer / mouse / wheel events at the cursor
     ------------------------------------------------------------------ */
  let downEl = null, downBtn = -1, buttons = 0, hoverEl = null, lastClick = { t: 0, x: 0, y: 0, n: 0 }, moveRAF = 0;
  const BTN_MASK = { 0: 1, 1: 4, 2: 2 };
  function elAt() {
    const el = document.elementFromPoint(cx, cy);
    if (!el || panel.contains(el) || el === cursorEl || cursorEl.contains(el) || (fab && fab.contains(el))) return null;
    return el;
  }
  function mk(type, el, button, extra) {
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: cx, clientY: cy, screenX: cx, screenY: cy, pageX: cx + scrollX, pageY: cy + scrollY, button, buttons, detail: extra && extra.detail != null ? extra.detail : 0, ...modState(), ...(extra || {}) };
    let ev;
    if (type.startsWith('pointer')) { init.bubbles = !/enter|leave/.test(type); ev = new PointerEvent(type, { ...init, pointerId: 7, pointerType: 'mouse', isPrimary: true, pressure: buttons ? .5 : 0, width: 1, height: 1 }); }
    else if (type === 'wheel') ev = new WheelEvent(type, { ...init, deltaMode: 0 });
    else { if (/mouseenter|mouseleave/.test(type)) init.bubbles = false; ev = new MouseEvent(type, init); }
    try { ev.virtual = true; } catch (e) { /* ignore */ }
    el.dispatchEvent(ev);
    return ev;
  }
  function paintCursor() {
    cursorEl.style.transform = `translate3d(${cx}px,${cy}px,0)`;
    cursorEl.classList.toggle('down', buttons !== 0);
  }
  function hover() {
    const el = downEl || elAt();
    if (el !== hoverEl && !downEl) {
      if (hoverEl) { mk('pointerout', hoverEl, -1); mk('mouseout', hoverEl, -1); mk('pointerleave', hoverEl, -1); mk('mouseleave', hoverEl, -1); }
      if (el) { mk('pointerover', el, -1); mk('mouseover', el, -1); mk('pointerenter', el, -1); mk('mouseenter', el, -1); }
      hoverEl = el;
    }
    if (el) { mk('pointermove', el, -1); mk('mousemove', el, -1); }
  }
  function moveBy(dx, dy) {
    const v = Math.hypot(dx, dy);
    const gain = S.speed * (1 + Math.min(1.6, v / 9));
    moveTo(cx + dx * gain, cy + dy * gain);
  }
  function moveTo(x, y) {
    cx = Math.max(0, Math.min(innerWidth - 1, x)); cy = Math.max(0, Math.min(innerHeight - 1, y));
    paintCursor();
    if (!moveRAF) moveRAF = requestAnimationFrame(() => { moveRAF = 0; hover(); });
  }
  function press(btn) {
    if (downEl) return;
    const el = elAt(); if (!el) return;
    buttons |= BTN_MASK[btn] || 1;
    downEl = el; downBtn = btn;
    /* browser-like focus behaviour */
    if (btn === 0) {
      const f = el.closest('input,textarea,select,a[href],[tabindex],[contenteditable="true"]');
      if (f && !f.disabled && f.tabIndex >= 0 && f.tagName !== 'BUTTON') { if (f !== document.activeElement) f.focus({ preventScroll: true }); }
      else { const ae = document.activeElement; if (ae && ae !== document.body && !ae.contains(el)) ae.blur(); }
    }
    hoverEl = el;
    mk('pointerdown', el, btn); mk('mousedown', el, btn);
    paintCursor();
  }
  function release() {
    if (!downEl) return;
    const el = downEl, btn = downBtn;
    buttons &= ~(BTN_MASK[btn] || 1);
    mk('pointerup', el, btn); mk('mouseup', el, btn);
    downEl = null; downBtn = -1;
    const now = performance.now();
    const under = elAt();
    if (btn === 0) {
      let tgt = under === el || !under ? el : commonAncestor(el, under);
      const dbl = now - lastClick.t < 380 && Math.hypot(cx - lastClick.x, cy - lastClick.y) < 8;
      const n = dbl ? lastClick.n + 1 : 1;
      lastClick = { t: now, x: cx, y: cy, n };
      if (tgt) {
        mk('click', tgt, 0, { detail: n });
        if (n === 2) mk('dblclick', tgt, 0, { detail: 2 });
      }
    } else if (btn === 2) {
      mk('contextmenu', under || el, 2);
    }
    paintCursor();
    hover();
  }
  function commonAncestor(a, b) { let n = a; while (n && !n.contains(b)) n = n.parentElement; return n || a; }
  function click(btn = 0) { press(btn); release(); }
  function wheel(dx, dy) {
    const el = elAt(); if (!el) return;
    const ev = mk('wheel', el, 0, { deltaX: dx, deltaY: dy });
    if (ev.defaultPrevented) return;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (dy && /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) { n.scrollTop += dy; return; }
      if (dx && /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) { n.scrollLeft += dx; return; }
    }
  }

  function bindPad(pad, strip, bl, br) {
    const fingers = new Map();
    let t0 = 0, moved = 0, holdTimer = null, dragging = false, tapDrag = false, lastTap = 0, twoTap = false, scrollAcc = 0;
    const clearHold = () => { clearTimeout(holdTimer); holdTimer = null; };
    pad.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { pad.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      if (fingers.size === 1) {
        t0 = performance.now(); moved = 0; twoTap = false; scrollAcc = 0;
        /* tap-then-drag: a second touch right after a tap starts a drag */
        if (performance.now() - lastTap < 300 && !downEl) { tapDrag = true; press(0); dragging = true; }
        else {
          clearHold();
          holdTimer = setTimeout(() => { if (fingers.size === 1 && moved < 6 && !downEl) { press(0); dragging = true; buzz(15); } }, 380);
        }
      } else if (fingers.size === 2) { clearHold(); twoTap = performance.now() - t0 < 250 && moved < 6; }
    });
    pad.addEventListener('pointermove', e => {
      const f = fingers.get(e.pointerId); if (!f) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
      moved += Math.hypot(dx, dy);
      if (fingers.size >= 2) {
        /* two-finger scroll / zoom — use the first finger's motion */
        if (e.pointerId !== [...fingers.keys()][0]) return;
        if (moved > 6) twoTap = false;
        scrollAcc += dy;
        if (Math.abs(scrollAcc) >= 4) { wheel(0, Math.round(scrollAcc * 2.5)); scrollAcc = 0; }
        return;
      }
      if (moved > 6) clearHold();
      moveBy(dx, dy);
    });
    const up = e => {
      if (!fingers.has(e.pointerId)) return;
      fingers.delete(e.pointerId);
      if (fingers.size === 0) {
        clearHold();
        const dt = performance.now() - t0;
        if (dragging) { release(); dragging = false; tapDrag = false; lastTap = 0; }
        else if (twoTap) { click(2); buzz(10); twoTap = false; }
        else if (moved < 6 && dt < 280) { click(0); lastTap = performance.now(); }
      }
    };
    pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);

    /* L / R buttons: hold L and move on the pad to drag */
    const bindBtn = (b, btn) => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ } b.classList.add('down'); buzz(8); press(btn); });
      const rel = () => { if (!b.classList.contains('down')) return; b.classList.remove('down'); release(); };
      b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel); b.addEventListener('lostpointercapture', rel);
    };
    bindBtn(bl, 0); bindBtn(br, 2);

    /* scroll strip */
    let sy = null, acc = 0;
    strip.addEventListener('pointerdown', e => { e.preventDefault(); try { strip.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ } sy = e.clientY; acc = 0; });
    strip.addEventListener('pointermove', e => { if (sy == null) return; acc += e.clientY - sy; sy = e.clientY; if (Math.abs(acc) >= 3) { wheel(0, Math.round(acc * 3)); acc = 0; } });
    const sup = () => { sy = null; };
    strip.addEventListener('pointerup', sup); strip.addEventListener('pointercancel', sup);
  }

  /* ------------------------------------------------------------------
     open / close / public API
     ------------------------------------------------------------------ */
  function open() {
    build();
    S.open = true; save();
    panel.classList.add('open'); document.body.classList.add('laptop-on');
    if (fab) fab.classList.add('on');
    legends(); place(); paintCursor();
  }
  function close() {
    if (!panel) return;
    if (downEl) release();
    S.open = false; save();
    panel.classList.remove('open'); document.body.classList.remove('laptop-on');
    if (fab) fab.classList.remove('on');
    if (hoverEl) { try { mk('pointerleave', hoverEl, -1); mk('mouseleave', hoverEl, -1); } catch (e) { /* ignore */ } hoverEl = null; }
  }
  function toggle() { if (panel && panel.classList.contains('open')) close(); else open(); }
  const isOpen = () => !!panel && panel.classList.contains('open');

  function init() {
    build();
    addEventListener('resize', () => { place(); moveTo(cx, cy); });
    if (window.visualViewport) visualViewport.addEventListener('resize', place);
    /* menu + command */
    try {
      if (window.Studio && Studio.Cmd) Studio.Cmd.add('win.laptop', 'Laptop Keyboard & Trackpad', toggle, { group: 'Window', needsDoc: false, noRecord: true });
      if (window.UI && UI.addMenuItems) { UI.addMenuItems('Window', [null, ['Laptop Keyboard & Trackpad', '', toggle, null, isOpen]]); UI.buildMenubar && UI.buildMenubar(); }
    } catch (e) { console.warn('laptop menu', e); }
    if (S.open) open();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  else setTimeout(init, 0);

  window.Laptop = {
    open, close, toggle, isOpen, sendKey, click, press, release, wheel, moveTo, moveBy,
    get cursor() { return { x: cx, y: cy }; }, get mods() { return mods; }, get state() { return S; },
    setMod(m, v) { mods[m] = v; paintMods(); }
  };
})();
