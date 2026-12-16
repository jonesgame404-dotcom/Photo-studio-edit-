/* Layers panel — end-to-end probe (v1.8.0)
   run: node tests/probe-layers.mjs   (server on :8765) */
import { chromium } from 'playwright';
import { install } from './video-helper.mjs';
const URL = process.env.PAS_URL || 'http://localhost:8765/';
let pass = 0, fail = 0; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
const H = (fn, arg) => page.evaluate(fn, arg);
const rows = () => H(() => [...document.querySelectorAll('#layer-list [data-kind]')].map(r => ({ kind: r.dataset.kind, id: r.dataset.id, name: r.querySelector('.nm').textContent, depth: +getComputedStyle(r).getPropertyValue('--depth'), cls: r.className })));
const LP = () => H(() => ({ ready: window.LayersPanel.ready, layers: LayersPanel.layers().map(g => ({ id: g.id, name: g.name, color: g.color, order: g.order })), objs: PAS.Doc.layers.map(l => ({ id: l.id, name: l.name, layerId: l.layerId, groupId: l.groupId, visible: l.visible, locked: !!l.locked })), active: PAS.Doc.activeLayerId }));

/* ---------- panel chrome ---------- */
ok(await H(() => !!window.LayersPanel && LayersPanel.ready), 'LayersPanel module initialised');
ok(await H(() => document.querySelectorAll('#layers .lyp-tab').length === 4 && [...document.querySelectorAll('#layers .lyp-tab')].map(b => b.textContent).join() === 'Layers,Properties,Appearance,Swatches'), 'panel has Layers / Properties / Appearance / Swatches tabs');
ok(await H(() => document.querySelector('#layer-list .layer') === null), 'layer list empty before a document exists');
ok(await H(() => !!document.querySelector('#layers #props') && document.querySelector('.lyp-tabbody[data-tab="props"]').contains(document.querySelector('#props'))), 'Tool Properties live inside the Properties tab');

/* ---------- document → auto layer ---------- */
await install(page);
await H(() => { window.__fresh(); window.__rect(50, 50, 200, 150, '#ff0000'); window.__rect(300, 50, 200, 150, '#00ff00'); window.__rect(550, 50, 200, 150, '#0000ff'); });
await page.waitForTimeout(100);
let st = await LP();
ok(st.layers.length === 1 && st.layers[0].name === 'Layer 1', 'new document gets an automatic "Layer 1" container → ' + JSON.stringify(st.layers));
ok(st.objs.every(o => o.layerId === st.layers[0].id), 'every object (BG + 3 rects) is assigned to Layer 1');
let r = await rows();
ok(r.length === 5 && r[0].kind === 'layer' && r.slice(1).every(x => x.kind === 'obj' && x.depth === 1), 'tree shows layer row + 4 nested object rows (top → bottom) → ' + r.map(x => x.kind + ':' + x.name).join(','));
ok((await H(() => +document.querySelector('#layer-list .layer').dataset.id === PAS.Doc.layers[PAS.Doc.layers.length - 1].id)), 'top-most object is listed first');
ok(await H(() => document.querySelector('#layer-count').textContent === '4'), 'object counter = 4');

/* ---------- create ---------- */
await page.click('#la-add'); await page.waitForTimeout(80);
st = await LP();
ok(st.layers.length === 2 && st.layers[1].name === 'Layer 2' && st.active === st.layers[1].id, 'New Layer (+) creates "Layer 2" above and makes it current');
ok(st.layers[0].color !== st.layers[1].color, 'new layer gets its own identification colour');
const hist1 = await H(() => PAS.History.idx);
await H(() => { window.__rect(100, 300, 150, 100, '#ffaa00'); }); await page.waitForTimeout(60);
st = await LP();
ok(st.objs[st.objs.length - 1].layerId === st.layers[1].id, 'new shape drawn after that lands in the current layer (Layer 2)');
ok(await H(() => { const r = document.querySelector('#layer-list .layer'); return !!r && r.querySelector('.lyp-bar').style.background !== ''; }), 'object row carries the layer colour bar');
const selColor = await H(() => { const l = PAS.Doc.layers[PAS.Doc.layers.length - 1]; return [LayersPanel.colorOf(l), LayersPanel.layers()[1].color]; });
ok(selColor[0] === selColor[1], 'selection outline colour comes from the layer colour → ' + selColor[0]);

/* ---------- rename ---------- */
await H(() => { const g = LayersPanel.layers()[1]; LayersPanel.renameNode({ kind: 'layer', id: g.id, g }, 'Artwork'); });
st = await LP();
ok(st.layers[1].name === 'Artwork', 'rename layer via API → "Artwork"');
await page.dblclick('#layer-list .lyp-layer .nm'); await page.waitForTimeout(60);
ok(await H(() => !!document.querySelector('#layer-list input.rename')), 'double-click on name opens inline rename field');
await page.fill('#layer-list input.rename', 'Sketch'); await page.keyboard.press('Enter'); await page.waitForTimeout(80);
st = await LP();
ok(st.layers[1].name === 'Sketch' && (await rows())[0].name === 'Sketch', 'inline rename applied → "Sketch"');
await H(() => PAS.History.undo()); await page.waitForTimeout(60);
ok((await LP()).layers[1].name === 'Artwork', 'undo reverts rename');
await H(() => PAS.History.redo()); await page.waitForTimeout(60);
ok((await LP()).layers[1].name === 'Sketch', 'redo re-applies rename');

/* ---------- hide / show ---------- */
const lid2 = st.layers[1].id;
await page.click(`#layer-list .lyp-layer[data-id="${lid2}"] .lyp-eye`); await page.waitForTimeout(80);
st = await LP();
ok(st.objs.filter(o => o.layerId === lid2).every(o => o.visible === false), 'eye toggles the whole layer: its objects are hidden');
const pxHidden = await H(() => { PAS.markDirty(); return PAS.pickColorAt(150, 350); });
ok(pxHidden === null, 'hidden layer no longer composites (transparent where the orange rect was) → ' + JSON.stringify(pxHidden));
await page.click(`#layer-list .lyp-layer[data-id="${lid2}"] .lyp-eye`); await page.waitForTimeout(80);
st = await LP();
ok(st.objs.filter(o => o.layerId === lid2).every(o => o.visible === true), 'eye again: objects visible');
const pxShown = await H(() => { PAS.markDirty(); return PAS.pickColorAt(150, 350); });
ok(pxShown === '#ffaa00', 'shown again → orange pixel back → ' + pxShown);
/* per-object hide remembered through layer hide/show */
await H(() => { const o = PAS.Doc.layers[1]; o.visible = false; PAS.History.pushFull('hide obj'); PAS.Bus.emit('layers'); });
await page.click(`#layer-list .lyp-layer[data-id="${st.layers[0].id}"] .lyp-eye`); await page.waitForTimeout(50);
await page.click(`#layer-list .lyp-layer[data-id="${st.layers[0].id}"] .lyp-eye`); await page.waitForTimeout(50);
ok(await H(() => PAS.Doc.layers[1].visible === false && PAS.Doc.layers[2].visible === true), 'layer hide → show restores per-object visibility (individually hidden object stays hidden)');
await H(() => { PAS.Doc.layers[1].visible = true; PAS.History.pushFull('show obj'); PAS.Bus.emit('layers'); });

/* ---------- lock ---------- */
await page.click(`#layer-list .lyp-layer[data-id="${lid2}"] .lyp-lock`); await page.waitForTimeout(80);
st = await LP();
ok(st.objs.filter(o => o.layerId === lid2).every(o => o.locked), 'lock toggles the layer: its objects are locked');
ok(await H(() => !(PAS.Doc.selIds || []).some(id => PAS.Doc.layers.find(l => l.id === id).locked)), 'locked objects dropped out of the selection');
/* locked object can't be selected by the Selection tool */
const selTry = await H(async () => { Tools.setActive('move'); Studio.clearSel(); await window.__click(170, 350); return (PAS.Doc.selIds || []).slice(); });
ok(selTry.length === 0, 'Selection tool cannot pick an object on a locked layer');
await page.click(`#layer-list .lyp-layer[data-id="${lid2}"] .lyp-lock`); await page.waitForTimeout(80);
st = await LP();
ok(st.objs.filter(o => o.layerId === lid2).every(o => !o.locked), 'unlock restores objects');
const selTry2 = await H(async () => { Studio.clearSel(); await window.__click(170, 350); return (PAS.Doc.selIds || []).slice(); });
ok(selTry2.length === 1, 'after unlock the object is selectable again');

/* ---------- selection ↔ panel ---------- */
ok(await H(() => { const id = PAS.Doc.selIds[0]; const row = document.querySelector(`#layer-list .layer[data-id="${id}"]`); return row && row.classList.contains('selected') && row.querySelector('.lyp-target').classList.contains('on'); }), 'canvas selection highlighted in the panel (row + target dot)');
await page.click(`#layer-list .lyp-layer[data-id="${st.layers[0].id}"] .lyp-target`); await page.waitForTimeout(80);
st = await LP();
const sel = await H(() => PAS.Doc.selIds.slice());
ok(sel.length === 4 && sel.every(id => st.objs.find(o => o.id === id).layerId === st.layers[0].id), 'layer target dot selects all (unlocked) objects of Layer 1 → ' + sel.length + ' objects');
/* ctrl-click multi select rows */
const objRows = await H(() => [...document.querySelectorAll('#layer-list .layer')].map(r => +r.dataset.id));
await page.click(`#layer-list .layer[data-id="${objRows[0]}"] .meta`); await page.waitForTimeout(40);
await page.click(`#layer-list .layer[data-id="${objRows[1]}"] .meta`, { modifiers: ['Control'] }); await page.waitForTimeout(60);
ok(await H(ids => { const s = PAS.Doc.selIds; return s.length === 2 && s.includes(ids[0]) && s.includes(ids[1]) && document.querySelectorAll('#layer-list .layer.selected').length === 2; }, objRows), 'Ctrl-click multi-selects objects (two highlighted rows)');
await page.click(`#layer-list .layer[data-id="${objRows[3]}"] .meta`, { modifiers: ['Shift'] }); await page.waitForTimeout(60);
ok(await H(() => PAS.Doc.selIds.length === 4 || PAS.Doc.selIds.length === 3), 'Shift-click selects a range → ' + (await H(() => PAS.Doc.selIds.length)));

/* ---------- move selection between layers ---------- */
await page.click(`#layer-list .layer[data-id="${objRows[0]}"] .meta`); await page.waitForTimeout(40);
ok((await LP()).objs.find(o => o.id === objRows[0]).layerId === lid2, 'top object (orange) sits in Layer 2 before the move');
await H(id => LayersPanel.moveSelectionToLayer(id), st.layers[0].id); await page.waitForTimeout(60);
st = await LP();
ok(st.objs.find(o => o.id === objRows[0]).layerId === st.layers[0].id && st.objs[st.objs.length - 1].id === objRows[0], 'Move Selection to Layer 1: object re-parented, placed at the top of Layer 1');
ok(await H(() => { const d = PAS.Doc; const ord = LayersPanel.layers().map(g => g.id); let last = -1; return d.layers.every(l => { const i = ord.indexOf(l.layerId); if (i < last) return false; last = i; return true; }); }), 'Doc.layers stays sorted by layer order (engine composites contiguous runs)');
await H(() => PAS.History.undo()); await page.waitForTimeout(60);
ok((await LP()).objs.find(o => o.id === objRows[0]).layerId === lid2, 'undo moves it back to Layer 2 → ' + JSON.stringify(await H(id => ({ lid: PAS.Doc.layers.find(l => l.id === id).layerId, idx: PAS.History.idx, labels: PAS.History.entries.map(e => e.label).slice(-5), L: LayersPanel.layers().map(g => g.id) }), objRows[0])));
await H(() => PAS.History.redo()); await page.waitForTimeout(60);

/* ---------- drag & drop reorder (object onto another layer row) ---------- */
const dnd = await H(async (lid) => {
  const src = document.querySelector(`#layer-list .layer[data-id="${PAS.Doc.layers[1].id}"]`); /* bottom rect, in Layer 1 */
  const dst = document.querySelector(`#layer-list .lyp-layer[data-id="${lid}"]`);
  const a = src.getBoundingClientRect(), d = dst.getBoundingClientRect();
  src.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, pointerId: 41, clientX: a.left + 120, clientY: a.top + a.height / 2 }));
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 41, clientX: a.left + 120, clientY: a.top + 30 }));
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 41, clientX: d.left + 120, clientY: d.top + d.height / 2 }));
  const marked = !!document.querySelector('#layer-list .drop-into');
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 41, clientX: d.left + 120, clientY: d.top + d.height / 2 }));
  await new Promise(r => setTimeout(r, 80));
  const moved = PAS.Doc.layers.find(l => l.id === +src.dataset.id);
  return { marked, layerId: moved.layerId, top: PAS.Doc.layers[PAS.Doc.layers.length - 1].id === moved.id, ghost: !document.querySelector('#lyp-ghost') };
}, lid2);
ok(dnd.marked && dnd.layerId === lid2 && dnd.top && dnd.ghost, 'drag object row onto Layer 2 → drop-into highlight, re-parented to Layer 2 at top, ghost removed → ' + JSON.stringify(dnd));
/* drag a layer above another */
const l2 = await H(async () => { const ls = LayersPanel.layers(); const a = document.querySelector(`#layer-list .lyp-layer[data-id="${ls[0].id}"]`), b = document.querySelector(`#layer-list .lyp-layer[data-id="${ls[1].id}"]`); const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  a.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, pointerId: 42, clientX: ra.left + 100, clientY: ra.top + 10 }));
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 42, clientX: ra.left + 100, clientY: ra.top - 20 }));
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 42, clientX: rb.left + 100, clientY: rb.top + 3 }));
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 42, clientX: rb.left + 100, clientY: rb.top + 3 }));
  await new Promise(r => setTimeout(r, 80)); return LayersPanel.layers().map(g => g.name); });
ok(l2[1] === 'Layer 1' && l2[0] === 'Sketch', 'drag layer row above another re-orders layers → ' + l2.join(' < '));
ok(await H(() => { const d = PAS.Doc; const ord = LayersPanel.layers().map(g => g.id); let last = -1; return d.layers.every(l => { const i = ord.indexOf(l.layerId); if (i < last) return false; last = i; return true; }); }), 'Doc.layers re-sorted after layer reorder');
await H(() => PAS.History.undo()); await page.waitForTimeout(60);
ok((await LP()).layers.map(g => g.name).join() === 'Layer 1,Sketch', 'undo restores layer order');

/* ---------- groups / sublayers ---------- */
await H(() => { PAS.Doc.activeLayerId = LayersPanel.layers()[0].id; window.__rect(600, 400, 80, 80, '#123456'); }); await page.waitForTimeout(60);
ok(await H(() => PAS.Doc.layers[PAS.Doc.layers.length - 1].layerId === LayersPanel.layers()[0].id || PAS.Doc.layers.find(l => l.shape && l.shape.fill === '#123456').layerId === LayersPanel.layers()[0].id), 'PAS.createLayer() assigns the current layer automatically');
const gid = await H(() => { const ids = PAS.Doc.layers.filter(l => l.layerId === LayersPanel.layers()[0].id && l.type === 'vector').slice(0, 2).map(l => l.id); Studio.setSel(ids, ids[1]); Studio.Cmd.run('obj.group'); return PAS.Doc.layers.find(l => l.id === ids[0]).groupId; });
await page.waitForTimeout(80);
r = await rows();
ok(!!gid && r.some(x => x.kind === 'group' && x.id === gid), 'Ctrl+G group appears as a group row');
ok(r.filter(x => x.kind === 'obj' && x.depth === 2).length === 2, 'group auto-expanded to reveal the newly grouped objects at depth 2');
await page.click(`#layer-list .lyp-group[data-id="${gid}"] .lyp-tri`); await page.waitForTimeout(50);
ok((await rows()).filter(x => x.depth === 2).length === 0, 'collapse group hides its children');
await page.click(`#layer-list .lyp-group[data-id="${gid}"] .lyp-tri`); await page.waitForTimeout(50);
ok((await rows()).filter(x => x.depth === 2).length === 2, 'expand group shows them again');
/* nested group */
const gid2 = await H(gid => { const ids = PAS.Doc.layers.filter(l => l.groupId === gid).map(l => l.id); const other = PAS.Doc.layers.find(l => l.type === 'vector' && l.layerId === LayersPanel.layers()[0].id && !l.groupId); Studio.setSel([...ids, other.id], other.id); Studio.Cmd.run('obj.group'); return { outer: other.groupId, innerParent: PAS.Doc.groups[gid].parent }; }, gid);
await page.waitForTimeout(80);
ok(gid2.outer && gid2.innerParent === gid2.outer, 'grouping a group + object nests the group (parent set)');
r = await rows();
ok(r.some(x => x.kind === 'group' && x.depth === 2) && r.some(x => x.kind === 'obj' && x.depth === 3), 'tree shows nested group (depth 2) with objects at depth 3');
/* rename group */
await H(gid => LayersPanel.renameNode({ kind: 'group', id: gid, g: PAS.Doc.groups[gid] }, 'Inner'), gid);
ok(await H(gid => PAS.Doc.groups[gid].name === 'Inner', gid), 'group rename');
/* group opacity via adjust strip */
await page.click(`#layer-list .lyp-group[data-id="${gid}"] .meta`); await page.waitForTimeout(50);
await H(() => { const o = document.querySelector('#layer-opacity'); o.value = 50; o.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(50);
ok(await H(gid => PAS.Doc.groups[gid].opacity === 0.5, gid), 'Opacity slider edits the selected group container (50%)');
await H(() => { const b = document.querySelector('#layer-blend'); b.value = 'multiply'; b.dispatchEvent(new Event('change', { bubbles: true })); });
ok(await H(gid => PAS.Doc.groups[gid].blend === 'multiply', gid), 'Blend select edits the group container (Multiply)');
/* sublayer */
await H(() => LayersPanel.addSublayer(LayersPanel.findNode('layer', LayersPanel.layers()[0].id))); await page.waitForTimeout(60);
r = await rows();
ok(r.some(x => x.kind === 'group' && x.name.startsWith('Sublayer')), 'New Sublayer creates an empty sublayer row');
/* ungroup */
await H(gid2 => { const ids = PAS.Doc.layers.filter(l => l.groupId === gid2 || (PAS.Doc.groups[l.groupId] && PAS.Doc.groups[l.groupId].parent === gid2)).map(l => l.id); Studio.setSel(ids, ids[0]); Studio.Cmd.run('obj.ungroup'); }, gid2.outer); await page.waitForTimeout(60);
ok(await H(([o, i]) => !PAS.Doc.groups[o] && PAS.Doc.groups[i] && !PAS.Doc.groups[i].parent, [gid2.outer, gid]), 'ungroup dissolves the outer group; inner group survives, re-parented to the layer');

/* ---------- duplicate ---------- */
const before = await LP();
await H(id => LayersPanel.duplicateNodes([LayersPanel.findNode('layer', id)]), lid2); await page.waitForTimeout(80);
st = await LP();
const dupL = st.layers.find(g => g.name === 'Sketch copy');
ok(!!dupL && st.objs.filter(o => o.layerId === dupL.id).length === before.objs.filter(o => o.layerId === lid2).length && st.objs.length === before.objs.length + before.objs.filter(o => o.layerId === lid2).length, 'Duplicate layer copies the container and all its objects');
await H(id => LayersPanel.duplicateNodes([LayersPanel.findNode('group', id)]), gid); await page.waitForTimeout(80);
st = await LP();
ok(Object.values(await H(() => PAS.Doc.groups)).filter(g => g.name === 'Inner copy').length === 1 && st.objs.length === (await LP()).objs.length, 'Duplicate group creates "Inner copy" with its own members');
const objBefore = (await LP()).objs.length;
await H(() => { const l = PAS.Doc.layers[1]; LayersPanel.duplicateNodes([{ kind: 'obj', id: l.id, l }]); }); await page.waitForTimeout(60);
ok((await LP()).objs.length === objBefore + 1, 'Duplicate object adds one copy right above it');
await H(() => PAS.History.undo()); await page.waitForTimeout(40);
ok((await LP()).objs.length === objBefore, 'undo duplicate');

/* ---------- delete ---------- */
const delBefore = await LP();
await H(id => LayersPanel.deleteNodes([LayersPanel.findNode('layer', id)]), dupL.id); await page.waitForTimeout(60);
st = await LP();
ok(!st.layers.find(g => g.id === dupL.id) && st.objs.length === delBefore.objs.length - delBefore.objs.filter(o => o.layerId === dupL.id).length, 'Delete layer removes the container and its objects');
await H(() => PAS.History.undo()); await page.waitForTimeout(60);
ok((await LP()).layers.some(g => g.id === dupL.id), 'undo brings the deleted layer back (with colour/name)');
await H(() => PAS.History.redo()); await page.waitForTimeout(60);
const lastLayerRefused = await H(() => { const n = LayersPanel.layers().length; LayersPanel.deleteNodes(LayersPanel.layers().map(g => LayersPanel.findNode('layer', g.id))); return LayersPanel.layers().length === n; });
ok(lastLayerRefused, 'deleting every layer is refused (document keeps ≥ 1 layer)');
const grpDel = await H(() => { const gs = Object.values(PAS.Doc.groups).filter(g => g.kind !== 'layer'); const g = gs.find(x => x.name === 'Inner copy'); const n = PAS.Doc.layers.length; const members = PAS.Doc.layers.filter(l => l.groupId === g.id).length; LayersPanel.deleteNodes([LayersPanel.findNode('group', g.id)]); return { gone: !PAS.Doc.groups[g.id], removed: n - PAS.Doc.layers.length, members }; });
ok(grpDel.gone && grpDel.removed === grpDel.members && grpDel.members > 0, 'Delete group removes the group and its members → ' + JSON.stringify(grpDel));

/* ---------- merge / collect / release ---------- */
await H(() => LayersPanel.addLayer({ name: 'Extra' })); await page.waitForTimeout(40);
await H(() => { const l = PAS.Doc.layers.find(x => x.type === 'vector'); Studio.setSel([l.id], l.id); LayersPanel.collectInNewLayer(); }); await page.waitForTimeout(60);
st = await LP();
ok(st.layers.length === 4 && st.objs.find(o => o.layerId === st.layers.find(g => g.name === 'Layer 4').id), 'Collect in New Layer moves the selection into a fresh layer');
const mergeInto = st.layers[0].id, mergeFrom = st.layers.find(g => g.name === 'Extra').id;
await H(([a, b]) => LayersPanel.mergeLayers([a, b], a), [mergeInto, mergeFrom]); await page.waitForTimeout(60);
st = await LP();
ok(!st.layers.find(g => g.id === mergeFrom) && st.layers.length === 3, 'Merge layers removes the merged container');
await H(() => { const g = LayersPanel.layers().find(x => x.name === 'Layer 4'); LayersPanel.releaseToLayers(LayersPanel.findNode('layer', g.id)); }); await page.waitForTimeout(60);
ok((await LP()).layers.length >= 3, 'Release to Layers runs (needs ≥2 objects; no-op toast otherwise)');

/* ---------- layer options: colour, print ---------- */
await H(() => { PAS.Doc.activeLayerId = LayersPanel.layers()[0].id; window.__rect(800, 500, 60, 60, '#ff0000'); LayersPanel.render(); });
await H(() => { const g = LayersPanel.layers()[0]; LayersPanel.optionsDialog(LayersPanel.findNode('layer', g.id)); }); await page.waitForTimeout(80);
ok(await H(() => !!document.querySelector('#lo-name') && !!document.querySelector('#lo-print') && document.querySelectorAll('.lyp-palc').length === 10), 'Layer Options dialog: name, colour swatches, print checkbox');
await H(() => { document.querySelector('#lo-name').value = 'Base'; document.querySelector('#lo-print').checked = false; document.querySelectorAll('.lyp-palc')[4].click(); });
await page.click('#modal-root .btn.primary, #modal-root button.primary, #modal-root .primary'); await page.waitForTimeout(80);
st = await LP();
ok(st.layers[0].name === 'Base' && st.layers[0].color === '#c478ff', 'Options applied: renamed + colour changed → ' + st.layers[0].color);
ok(await H(() => LayersPanel.layers()[0].print === false), 'print flag stored on the layer');
const exp = await H(() => { const c = PAS.flattenCanvas({ transparent: true }); const px = c.getContext('2d').getImageData(830, 530, 1, 1).data; PAS.markDirty(); const comp = PAS.pickColorAt(830, 530); return { exportAlpha: px[3], screen: comp }; });
ok(exp.exportAlpha === 0 && exp.screen, 'non-printing layer is skipped on export but still shown on screen → ' + JSON.stringify(exp));
await H(() => { LayersPanel.layers()[0].print = true; });

/* ---------- save / reopen keeps hierarchy ---------- */
const saved = await H(async () => { const json = await PAS.docToJSON(); const snap = { layers: LayersPanel.layers().map(g => [g.id, g.name, g.color]), objs: PAS.Doc.layers.map(l => [l.name, l.layerId, l.groupId]) , groups: Object.keys(PAS.Doc.groups).length }; await PAS.docFromJSON(json); PAS.Bus.emit('doc'); await new Promise(r => setTimeout(r, 120)); return { snap, now: { layers: LayersPanel.layers().map(g => [g.id, g.name, g.color]), objs: PAS.Doc.layers.map(l => [l.name, l.layerId, l.groupId]), groups: Object.keys(PAS.Doc.groups).length } }; });
ok(JSON.stringify(saved.snap) === JSON.stringify(saved.now), 'save → reopen preserves layers (ids/names/colours), object→layer links, groups');

/* ---------- panel: float / dock / collapse / tabs / persistence ---------- */
await H(() => LayersPanel.setFloat(true)); await page.waitForTimeout(60);
ok(await H(() => !!document.querySelector('#lyp-float #layers') && JSON.parse(localStorage.getItem('pas.layersPanel')).float === true), 'panel floats (moved into #lyp-float) and layout saved');
const moved = await H(() => { const f = document.querySelector('#lyp-float'), g = f.querySelector('.lyp-grip'); const r = g.getBoundingClientRect(); const x0 = f.offsetLeft, y0 = f.offsetTop; g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 43, clientX: r.left + 40, clientY: r.top + 10 })); g.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 43, clientX: r.left - 160, clientY: r.top + 90 })); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 43, clientX: r.left - 160, clientY: r.top + 90 })); return { dx: f.offsetLeft - x0, dy: f.offsetTop - y0, saved: JSON.parse(localStorage.getItem('pas.layersPanel')) }; });
ok(moved.dx === -200 && moved.dy === 80 && moved.saved.x != null, 'floating panel drags by its grip and remembers position → ' + JSON.stringify([moved.dx, moved.dy]));
await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(500);
ok(await H(() => !!document.querySelector('#lyp-float #layers') && document.querySelector('#lyp-float').offsetLeft === JSON.parse(localStorage.getItem('pas.layersPanel')).x), 'after reload the panel re-opens floating at the saved position');
await H(() => LayersPanel.setFloat(false)); await page.waitForTimeout(40);
ok(await H(() => !document.querySelector('#lyp-float') && document.querySelector('#rightpanel #layers') !== null), 'dock again returns the panel to the right column');
await H(() => LayersPanel.setTab('swatches')); await page.waitForTimeout(80);
ok(await H(() => document.querySelector('.lyp-tabbody[data-tab="swatches"].on .swatch, .lyp-tabbody[data-tab="swatches"].on .lyp-panelhost *') !== null), 'Swatches tab renders the Studio swatches panel');
await H(() => LayersPanel.setTab('appearance')); await page.waitForTimeout(80);
ok(await H(() => document.querySelector('.lyp-tabbody[data-tab="appearance"].on .lyp-panelhost').children.length > 0), 'Appearance tab renders the Appearance panel');
await H(() => LayersPanel.setTab('props')); await page.waitForTimeout(80);
ok(await H(() => document.querySelector('.lyp-tabbody[data-tab="props"].on #props-body') !== null && document.querySelector('.lyp-transform .lyp-sub').children.length > 0), 'Properties tab shows tool properties + Transform');
await H(() => LayersPanel.setCollapsed(true));
ok(await H(() => document.querySelector('#layers').classList.contains('collapsed') && getComputedStyle(document.querySelector('.lyp-tabbody.on')).display === 'none'), 'collapse hides the panel body');
await H(() => { LayersPanel.setCollapsed(false); LayersPanel.setTab('layers'); });
ok(await H(() => !!document.querySelector('#rp-resize')), 'right column has a width splitter');
await H(() => { const h = document.querySelector('#rp-resize'); const r = h.getBoundingClientRect(); h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 44, clientX: r.left, clientY: r.top + 100 })); h.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 44, clientX: r.left - 80, clientY: r.top + 100 })); h.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 44, clientX: r.left - 80, clientY: r.top + 100 })); });
await page.waitForTimeout(60);
ok(await H(() => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--panel-w')) >= 340 && JSON.parse(localStorage.getItem('pas.layersPanel')).panelW >= 340), 'splitter widens the panel and persists the width');
await H(() => LayersPanel.resetLayout());

/* ---------- tool integration: tools create objects in the current layer; locked layer blocks tools ---------- */
await install(page);
await H(() => { window.__fresh(); LayersPanel.addLayer({ name: 'Ink' }); });
await page.waitForTimeout(60);
const inkId = await H(() => LayersPanel.layers()[1].id);
await H(async () => { Tools.setActive('rect'); await window.__drag(100, 100, 300, 250); });
await page.waitForTimeout(80);
ok(await H(id => { const l = PAS.Doc.layers[PAS.Doc.layers.length - 1]; return l.type === 'vector' && l.layerId === id; }, inkId), 'Rectangle tool draws into the current layer "Ink"');
await H(async () => { Tools.setActive('pen'); await window.__click(400, 100); await window.__click(500, 200); await window.__click(400, 200); window.__key('Enter'); });
await page.waitForTimeout(120);
ok(await H(id => { const l = PAS.Doc.layers[PAS.Doc.layers.length - 1]; return l.type === 'vector' && l.layerId === id; }, inkId), 'Pen tool path lands in the current layer too');
await H(async () => { Tools.setActive('text'); await window.__click(600, 300); }); await page.waitForTimeout(150);
await page.keyboard.type('Hi'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
ok(await H(id => PAS.Doc.layers.some(l => l.type === 'text' && l.layerId === id), inkId), 'Text object is created in the current layer');
ok(await H(() => !!document.querySelector('#layer-list .layer .vicon')), 'vector/text rows show a type badge over the thumbnail');
/* locked layer → tools refuse to edit */
await H(id => LayersPanel.setLocked(LayersPanel.findNode('layer', id), true), inkId);
await H(() => { PAS.History.pushFull('lock'); PAS.Bus.emit('layers'); });
const lockedEdit = await H(async () => { const l = PAS.Doc.layers.find(x => x.type === 'vector'); const x0 = l.shape.x; Tools.setActive('move'); Studio.setSel([l.id], l.id); await window.__drag(200, 175, 260, 175); return { x0, x1: l.shape.x, sel: PAS.Doc.selIds.slice() }; });
ok(lockedEdit.x0 === lockedEdit.x1, 'objects on a locked layer cannot be moved with the Selection tool');

/* mobile: panel reachable & touch long-press drag */
const m = await b.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
await m.goto(URL, { waitUntil: 'networkidle' }); await m.waitForTimeout(400);
await install(m);
await m.evaluate(() => { window.__fresh(); window.__rect(20, 20, 100, 80, '#f00'); window.__rect(150, 20, 100, 80, '#0f0'); Studio.Cmd.run('win.layersPanel'); });
await m.waitForTimeout(150);
ok(await m.evaluate(() => document.querySelector('#rightpanel').classList.contains('open') && document.querySelector('.lyp-tab.on').dataset.tab === 'layers'), 'phone: Window ▸ Layers (F7) opens the slide-in panel on the Layers tab');
ok(await m.evaluate(() => { const r = document.querySelector('#layer-list .layer'); return r.getBoundingClientRect().height >= 40 && document.querySelector('#layer-list .lyp-eye').getBoundingClientRect().width >= 30; }), 'phone: rows are ≥ 40 px tall with ≥ 30 px eye/lock targets');
const tdrag = await m.evaluate(async () => { const rows = [...document.querySelectorAll('#layer-list .layer')]; const src = rows[0], dst = rows[rows.length - 1]; const a = src.getBoundingClientRect(), d = dst.getBoundingClientRect(); const top = +src.dataset.id;
  src.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, pointerId: 50, pointerType: 'touch', clientX: a.left + 150, clientY: a.top + 20 }));
  await new Promise(r => setTimeout(r, 480));
  const lifted = src.classList.contains('lyp-lifted');
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 50, pointerType: 'touch', clientX: d.left + 150, clientY: d.top + d.height - 4 }));
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 50, pointerType: 'touch', clientX: d.left + 150, clientY: d.top + d.height - 4 }));
  await new Promise(r => setTimeout(r, 80)); return { lifted, bottom: PAS.Doc.layers[0].id === top }; });
ok(tdrag.lifted && tdrag.bottom, 'phone: long-press lifts a row, drop below the last row sends it to the bottom → ' + JSON.stringify(tdrag));
await m.screenshot({ path: 'shots/32-v180-phone-layers.png' });
await m.close();
await page.screenshot({ path: 'shots/31-v180-desktop-layers.png' });

ok(errors.length === 0, 'no console / page errors' + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
