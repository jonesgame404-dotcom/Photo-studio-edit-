'use strict';
/* ============================================================
   PHOTO ART STUDIO — main.js
   Boot · file import/export · keyboard · autosave · projects
   ============================================================ */

/* ============================ IndexedDB store ============================ */
const Store = (() => {
  const DB = 'photoartstudio';
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return db().then(d => new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const os = t.objectStore(store);
      const out = fn(os);
      t.oncomplete = () => res(out && out.__req ? out.__req.result : out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    }));
  }
  return {
    async put(store, val, key) {
      const d = await db();
      return new Promise((res, rej) => {
        const t = d.transaction(store, 'readwrite');
        const os = t.objectStore(store);
        if (key === undefined) os.put(val); else os.put(val, key);
        t.oncomplete = () => res(true);
        t.onerror = () => rej(t.error);
      });
    },
    async get(store, key) {
      const d = await db();
      return new Promise((res, rej) => {
        const rq = d.transaction(store, 'readonly').objectStore(store).get(key);
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => rej(rq.error);
      });
    },
    async del(store, key) {
      const d = await db();
      return new Promise((res, rej) => {
        const t = d.transaction(store, 'readwrite');
        t.objectStore(store).delete(key);
        t.oncomplete = () => res(true);
        t.onerror = () => rej(t.error);
      });
    },
    async all(store) {
      const d = await db();
      return new Promise((res, rej) => {
        const rq = d.transaction(store, 'readonly').objectStore(store).getAll();
        rq.onsuccess = () => res(rq.result || []);
        rq.onerror = () => rej(rq.error);
      });
    }
  };
})();
window.Store = Store;

/* ============================ helpers ============================ */
const $ = s => document.querySelector(s);
function showProgress(v) { $('#progress').hidden = !v; }

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return bmp;
    } catch (e) { /* fall through */ }
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not decode image')); };
    im.src = url;
  });
}
async function openImageFile(file) {
  if (!file || !file.type.startsWith('image/')) { UI.toast('Please choose an image file (PNG, JPG, WebP…)', 'err'); return; }
  showProgress(true);
  try {
    const img = await decodeImage(file);
    PAS.importImage(img, file.name);
    UI.toast(`Imported ${file.name}`, 'ok');
    UI.renderProps();
  } catch (e) {
    console.error(e);
    UI.toast('Import failed: ' + e.message, 'err');
  } finally { showProgress(false); }
}

/* ============================ projects ============================ */
async function docSnapshot(name) {
  const json = await PAS.docToJSON();
  if (name) json.name = name;
  const thumbC = PAS.flattenCanvas({ transparent: false });
  const k = Math.min(160 / thumbC.width, 120 / thumbC.height, 1);
  const t = PAS.makeCanvas(Math.max(1, thumbC.width * k), Math.max(1, thumbC.height * k));
  PAS.ctx2d(t).drawImage(thumbC, 0, 0, t.width, t.height);
  return {
    id: 'p' + Date.now(), name: name || PAS.Doc.name || 'Untitled',
    ts: Date.now(), w: PAS.Doc.width, h: PAS.Doc.height,
    layers: json.layers.map(l => ({ name: l.name })),
    thumb: t.toDataURL('image/jpeg', .7),
    json
  };
}
async function saveProjectAs(name) {
  if (!PAS.Doc) { UI.toast('Nothing to save yet', 'err'); return; }
  showProgress(true);
  try {
    const snap = await docSnapshot(name);
    snap.id = 'p' + Date.now();
    await Store.put('projects', snap);
    PAS.Doc.name = snap.name;
    UI.updateStatus();
    UI.toast(`Saved “${snap.name}”`, 'ok');
  } catch (e) {
    console.error(e); UI.toast('Save failed: ' + e.message, 'err');
  } finally { showProgress(false); }
}
window.saveProjectQuick = function () {
  if (!PAS.Doc) { UI.toast('Nothing to save yet', 'err'); return; }
  UI.promptDialog('Save Project', 'Project name', PAS.Doc.name || 'Untitled', v => saveProjectAs(v || 'Untitled'));
};
window.exportProjectFile = async function () {
  if (!PAS.Doc) { UI.toast('Nothing to save yet', 'err'); return; }
  try {
    showProgress(true);
    const json = await PAS.docToJSON();
    const blob = new Blob([JSON.stringify(json)], { type: 'application/json' });
    const fname = (PAS.Doc.name || 'project').replace(/[^\w-]+/g, '_') + '.pasjson';
    await downloadBlob(fname, blob);
    UI.toast('Project file saved', 'ok');
  } catch (e) { UI.toast('Failed: ' + e.message, 'err'); }
  finally { showProgress(false); }
};
window.openProjectById = async function (id) {
  const pr = await Store.get('projects', id);
  if (!pr || !pr.json) throw new Error('Project not found');
  await PAS.docFromJSON(pr.json);
  UI.renderProps();
};
async function importProjectJSON(json) {
  showProgress(true);
  try {
    await PAS.docFromJSON(json);
    UI.toast('Project opened', 'ok');
    UI.renderProps();
  } catch (e) { UI.toast('Invalid project file: ' + e.message, 'err'); }
  finally { showProgress(false); }
}

/* ============================ autosave ============================ */
let autosaveDirty = false, autosaveBusy = false, lastInput = 0;
/* autosave never interrupts editing: it waits until the user has been idle (no pointer/key input)
   for a moment, runs in an idle callback, encodes changed raster layers only (PNG cache keyed on pixel
   revision) and yields between layers. */
window.addEventListener('pointerdown', () => { lastInput = performance.now(); }, { capture: true, passive: true });
window.addEventListener('pointermove', e => { if (e.buttons) lastInput = performance.now(); }, { capture: true, passive: true });
window.addEventListener('keydown', () => { lastInput = performance.now(); }, { capture: true, passive: true });
function userIdle() { return performance.now() - lastInput > 1200 && !document.querySelector('#ctx-menu'); }
function whenIdle(timeout = 2000) { return new Promise(r => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout }) : setTimeout(r, 50))); }
async function autosaveTick() {
  if (!Settings_autosave() || !PAS.Doc || !autosaveDirty || autosaveBusy) return;
  if (!userIdle()) return; /* try again on the next tick */
  autosaveBusy = true; autosaveDirty = false;
  try {
    await whenIdle();
    const json = await PAS.docToJSON();
    if (!PAS.Doc) return;
    const comp = PAS.getComposite ? PAS.getComposite() : PAS.flattenCanvas({ transparent: false });
    const k = Math.min(160 / comp.width, 120 / comp.height, 1);
    const t = PAS.makeCanvas(Math.max(1, Math.round(comp.width * k)), Math.max(1, Math.round(comp.height * k)));
    const tg = PAS.ctx2d(t); tg.fillStyle = '#fff'; tg.fillRect(0, 0, t.width, t.height); tg.drawImage(comp, 0, 0, t.width, t.height);
    const rec = {
      key: 'autosave', ts: Date.now(), name: PAS.Doc.name,
      w: PAS.Doc.width, h: PAS.Doc.height, layers: PAS.Doc.layers.length,
      thumb: t.toDataURL('image/jpeg', .6), json
    };
    await Store.put('kv', rec, 'autosave');
  } catch (e) { console.warn('autosave failed', e); autosaveDirty = true; }
  finally { autosaveBusy = false; }
}
function Settings_autosave() { return window.PAS.Settings.autosave; }
function markAutosaveDirty() { autosaveDirty = true; }
async function checkRecovery() {
  let as = null;
  try { as = await Store.get('kv', 'autosave'); } catch (e) { return; }
  if (!as || !as.json) return;
  const age = Date.now() - (as.ts || 0);
  if (age > 7 * 24 * 3600 * 1000) { try { await Store.del('kv', 'autosave'); } catch (e) { } return; }
  UI.confirmDialog(
    'Recover previous session?',
    `An autosave of <b>${as.name || 'Untitled'}</b> (${as.w} × ${as.h}, ${as.layers} layers) from ${new Date(as.ts).toLocaleString()} was found.<br><br>Continue where you left off?`,
    async () => {
      try {
        showProgress(true);
        await PAS.docFromJSON(as.json);
        UI.renderProps();
        UI.toast('Session restored', 'ok');
      } catch (e) { UI.toast('Recovery failed: ' + e.message, 'err'); }
      finally { showProgress(false); }
    },
    'Recover'
  );
}

/* ============================ keyboard ============================ */
const KEY_TOOLS = {};
const SFAM = {}; /* Shift+letter → tool list (cycled) */
function buildKeyMap() {
  Object.keys(KEY_TOOLS).forEach(k => delete KEY_TOOLS[k]); Object.keys(SFAM).forEach(k => delete SFAM[k]);
  /* map is always built; onKeyDown gates it (virtual laptop keys bypass the Android/off setting) */
  Object.entries(Tools.defs).forEach(([id, d]) => {
    if (d.skey) {
      const m = /^Shift\+(.)$/.exec(d.skey);
      if (m) {
        const K = m[1].toUpperCase();
        (SFAM[K] ||= []);
        if (!SFAM[K].includes(id)) SFAM[K].push(id);
      }
    }
    if (!d.key) return;
    if (Tools.FAMILIES[d.key]) return; /* families handled separately */
    if (!KEY_TOOLS[d.key]) KEY_TOOLS[d.key] = id;
  });
}
let spacePrev = null;
function onKeyDown(e) {
  const t = e.target;
  const typing = t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable);
  const mod = e.ctrlKey || e.metaKey;

  /* dialog-level keys are handled by their own capture listeners */
  if (typing && e.key !== 'Escape') return;

  /* ---- tool-specific keys (Enter/Esc/Backspace for crop, pen, poly) ---- */
  if (!mod) {
    if (Tools.handleKey(e)) { e.preventDefault(); return; }
  }

  /* ---- shortcuts disabled (Android build / user setting): only Enter/Esc commit keys above survive ---- */
  if (!PAS.Settings.shortcuts && !e.virtual) {
    if (e.key === 'Escape' && document.body.classList.contains('mode-full')) { e.preventDefault(); UI.exitScreenMode && UI.exitScreenMode(); }
    return;
  }

  /* ---- user-customised shortcuts (desktop) take precedence ---- */
  if (window.Studio && Studio.Keys && Studio.Keys.handle(e)) return;

  /* ---- screen modes ---- */
  if (e.key === 'Escape' && document.body.classList.contains('mode-full')) {
    e.preventDefault();
    if (window.UI && UI.exitScreenMode) UI.exitScreenMode();
    return;
  }
  /* ---- Esc / Enter defaults when no tool consumed them ---- */
  if (e.key === 'Escape' && !typing && !document.querySelector('#modal-root .overlay')) {
    e.preventDefault();
    if (Tools.cancelActive) Tools.cancelActive();
    if (Tools.editingText && Tools.editingText()) { Tools.setEditingText(null); PAS.Bus.emit('layers'); PAS.Bus.emit('props'); }
    if (window.Studio && document.body.classList.contains('isolation')) Studio.exitIsolation();
    else if (PAS.Doc && PAS.Sel.mask) { PAS.Sel.clear(); PAS.History.push('Deselect'); UI.toast('Selection cleared'); }
    else if (window.Studio && PAS.Doc && PAS.Doc.selIds && PAS.Doc.selIds.length > 1) { Studio.clearSel(); }
    PAS.markDirty();
    return;
  }
  if (e.key === 'Enter' && !mod && !typing && Tools.editingText && Tools.editingText() && !document.querySelector('#modal-root .overlay')) {
    e.preventDefault();
    Tools.setEditingText(null); PAS.Bus.emit('layers'); PAS.Bus.emit('props'); PAS.markDirty(); UI.toast('Text committed', 'ok');
    return;
  }

  /* ---- shortcuts with modifier ---- */
  if (mod) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); PAS.History.undo(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); PAS.History.redo(); return; }
    if (k === 's' && !e.shiftKey) { e.preventDefault(); window.saveProjectQuick(); return; }
    if (k === 's' && e.shiftKey) { e.preventDefault(); UI.exportDialog(); return; }
    if (k === 'o') { e.preventDefault(); $('#file-input').click(); return; }
    if (k === 'n' && !e.shiftKey) { e.preventDefault(); UI.newDocDialog(); return; }
    if (k === 'n' && e.shiftKey) { e.preventDefault(); UI.addLayer(); return; }
    if (k === 'j') { e.preventDefault(); UI.dupLayer(); return; }
    if (k === 'a') {
      e.preventDefault();
      if (PAS.Doc) { PAS.Sel.setRect(0, 0, PAS.Doc.width, PAS.Doc.height, 'new', 0); PAS.History.push('Select All'); }
      return;
    }
    if (k === 'd') { e.preventDefault(); PAS.Sel.clear(); PAS.History.push('Deselect'); return; }
    if (k === 'e') { e.preventDefault(); UI.exportDialog(); return; }
    return;
  }

  /* ---- space = temporary hand ---- */
  if (e.key === ' ' && !spacePrev) {
    e.preventDefault();
    spacePrev = Tools.active;
    Tools.setSpace(true);
    document.getElementById('stage')?.classList.add('tool-hand');
    return;
  }

  /* ---- delete / backspace clears selection pixels ---- */
  if ((e.key === 'Delete' || e.key === 'Backspace') && PAS.Sel.mask && PAS.Doc) {
    const l = PAS.activeLayer();
    if (l && !l.locked && l.type === 'raster') {
      e.preventDefault();
      const g = PAS.ctx2d(l.canvas);
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(PAS.Sel.mask, -l.x, -l.y);
      g.restore();
      PAS.invalidateLayer(l);
      PAS.History.push('Clear Selection');
      UI.toast('Cleared selection area');
    }
    return;
  }

  /* ---- tool keys (Shift+letter = Illustrator-style overrides) ---- */
  const K = e.key.toUpperCase();
  if (e.shiftKey) {
    const sf = SFAM[K];
    if (sf) {
      e.preventDefault();
      const i = sf.indexOf(Tools.active);
      Tools.setActive(i >= 0 ? sf[(i + 1) % sf.length] : sf[0]);
      return;
    }
    /* no shift mapping — fall through to colour keys below (Shift+X swaps) */
  } else {
    const fam = Tools.FAMILIES[K];
    if (fam) {
      e.preventDefault();
      if (fam.includes(Tools.active)) Tools.setActive(Tools.active, true);
      else Tools.setActive(fam[0]);
      return;
    }
    if (KEY_TOOLS[K]) { e.preventDefault(); Tools.setActive(KEY_TOOLS[K]); return; }
  }

  /* ---- misc ---- */
  if (e.key === 'f' || e.key === 'F') {
    if (window.UI && UI.cycleScreenMode) { e.preventDefault(); UI.cycleScreenMode(); }
    return;
  }
  if (e.key === '/') {
    const l = PAS.activeLayer ? PAS.activeLayer() : null;
    if (l && l.type === 'vector') {
      l.shape.fill = 'none'; l._vdirty = true; l._pix = true;
      PAS.invalidateLayer(l); PAS.History.push('None Fill');
      if (window.UI) UI.toast('Fill set to None');
    } else {
      const s = Tools.ts(Tools.active);
      if (s.fillMode !== undefined) { s.fillMode = 'None'; Tools.saveTS(); PAS.Bus.emit('props'); if (window.UI) UI.toast('Fill set to None'); }
      else if (window.UI) UI.toast('Nothing to clear');
    }
    return;
  }
  if (e.key === '<') {
    const rec = PAS.Colors.recent || [];
    if (rec.length > 1) {
      const prevC = rec[1], cur = PAS.Colors.fg;
      PAS.Colors.fg = prevC; rec[1] = cur;
      try { localStorage.setItem('pas.colors', JSON.stringify(PAS.Colors)); } catch (err) { }
      PAS.Bus.emit('colors');
      if (window.UI) UI.toast(`Previous colour restored — ${prevC}`);
    }
    return;
  }
  if (e.key === '>') {
    const l = PAS.activeLayer ? PAS.activeLayer() : null;
    if (l && l.type === 'vector' && window.VEC) {
      l.shape.fill = window.VEC.defaultGradient(PAS.Colors.fg, PAS.Colors.bg);
      PAS.invalidateLayer(l); PAS.History.push('Reset Gradient');
      if (window.UI) UI.toast('Gradient reset to foreground → background');
    } else if (window.UI) UI.toast('Gradient reset to foreground → background');
    return;
  }
  if (e.key === 'x' || e.key === 'X') {
    const c = PAS.Colors.fg; PAS.Colors.fg = PAS.Colors.bg; PAS.Colors.bg = c;
    try { localStorage.setItem('pas.colors', JSON.stringify(PAS.Colors)); } catch (err) { }
    PAS.Bus.emit('colors'); return;
  }
  if (e.key === 'd' || e.key === 'D') {
    PAS.Colors.fg = '#ffffff'; PAS.Colors.bg = '#000000';
    try { localStorage.setItem('pas.colors', JSON.stringify(PAS.Colors)); } catch (err) { }
    PAS.Bus.emit('colors'); return;
  }
  if (e.key === '+' || e.key === '=') { PAS.setZoom(PAS.View.zoom * 1.4); return; }
  if (e.key === '-' || e.key === '_') { PAS.setZoom(PAS.View.zoom / 1.4); return; }
  if (e.key === '0') { PAS.fitView(); PAS.Bus.emit('view'); return; }
  if (e.key === '1') { PAS.setZoom(1); return; }
  if (e.key === '[') { const s = Tools.ts(Tools.active); if (s.size) { s.size = Math.max(1, s.size - 4); Tools.saveTS(); PAS.Bus.emit('props'); } return; }
  if (e.key === ']') { const s = Tools.ts(Tools.active); if (s.size) { s.size = Math.min(500, s.size + 4); Tools.saveTS(); PAS.Bus.emit('props'); } return; }
}
function onKeyUp(e) {
  if (e.key === ' ' && spacePrev) {
    Tools.setSpace(false);
    spacePrev = null;
    const stage = document.getElementById('stage');
    if (stage) stage.className = 'tool-' + Tools.active;
    Tools.syncRail();
  }
}

/* ============================ drag & drop / paste ============================ */
function bindFiles() {
  const stage = $('#stage');
  let dragDepth = 0;
  stage.addEventListener('dragenter', e => {
    e.preventDefault(); dragDepth++;
    stage.classList.add('dragover');
  });
  stage.addEventListener('dragover', e => { e.preventDefault(); });
  stage.addEventListener('dragleave', e => {
    e.preventDefault(); dragDepth--;
    if (dragDepth <= 0) { dragDepth = 0; stage.classList.remove('dragover'); }
  });
  stage.addEventListener('drop', async e => {
    e.preventDefault(); dragDepth = 0; stage.classList.remove('dragover');
    const dt = e.dataTransfer;
    if (!dt) return;
    const file = [...(dt.files || [])][0];
    if (!file) return;
    if (file.name.endsWith('.pasjson') || file.type === 'application/json') {
      try { const j = JSON.parse(await file.text()); importProjectJSON(j); } catch (err) { UI.toast('Invalid project file', 'err'); }
    } else openImageFile(file);
  });
  addEventListener('paste', async e => {
    const items = [...(e.clipboardData?.items || [])];
    const img = items.find(i => i.type.startsWith('image/'));
    if (img) {
      const f = img.getAsFile();
      if (f) { e.preventDefault(); openImageFile(f); }
    }
  });
  $('#file-input').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) openImageFile(f);
    e.target.value = '';
  });
  $('#project-input').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (f) {
      try { const j = JSON.parse(await f.text()); importProjectJSON(j); }
      catch (err) { UI.toast('Invalid project file', 'err'); }
    }
    e.target.value = '';
  });
}

/* ============================ boot ============================ */
function boot() {
  const canvas = $('#view');
  PAS.initCanvas(canvas);
  PAS.resizeCanvas();
  Tools.buildRail();
  UI.init();
  if (window.Studio) Studio.init();
  for (const mod of ['StudioIO', 'StudioType', 'Studio3D', 'StudioPattern', 'StudioWarp', 'StudioTools2', 'StudioAI']) { try { if (window[mod] && window.Studio) window[mod].init(); } catch (e) { console.error(mod + ' init failed', e); } }
  buildKeyMap(); /* after module init so tools registered by Studio modules get their keys */
  Tools.setActive('move');
  Tools.syncRail();
  UI.updateStatus();

  Tools.bindStage($('#stage'), canvas);
  bindFiles();

  addEventListener('keydown', onKeyDown);
  window.rebuildKeyMap = buildKeyMap;
  /* Enter / Esc on touch devices come from the Laptop keyboard (js/laptop.js) */
  addEventListener('keyup', onKeyUp);
  addEventListener('resize', () => PAS.resizeCanvas());
  if (window.visualViewport) visualViewport.addEventListener('resize', () => PAS.resizeCanvas());

  /* keep autosave fresh */
  PAS.Bus.on('history', markAutosaveDirty);
  PAS.Bus.on('doc', markAutosaveDirty);
  setInterval(autosaveTick, Math.max(5, PAS.Settings.autosaveSec) * 1000);
  /* flush an autosave when the tab goes to the background / the Android activity is paused, and
     release render caches so the OS does not kill the app under memory pressure */
  const onHide = () => { if (document.visibilityState === 'hidden') { lastInput = 0; autosaveTick(); try { PAS.trimMemory('soft'); } catch (e) { } } };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', () => { lastInput = 0; autosaveTick(); });
  window.addEventListener('pas-low-memory', e => { const lvl = (e && e.detail && e.detail.level) || 'hard'; try { PAS.trimMemory(lvl); } catch (err) { } if (lvl === 'hard') { lastInput = 0; autosaveTick(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosaveTick(); });

  /* first run: gentle hint */
  setTimeout(() => {
    if (!PAS.Doc) UI.hint('Import a photo to start editing — everything stays on your device');
  }, 600);

  checkRecovery();
  console.log('%cPHOTO ART STUDIO%c ready', 'background:#1473e6;color:#fff;padding:2px 8px;border-radius:3px', 'color:#888');
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
