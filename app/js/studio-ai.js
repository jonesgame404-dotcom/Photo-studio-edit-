/* ============================================================
   PHOTO ART STUDIO — studio-ai.js
   AI Creative Studio (BETA).  Bring-your-own API key: features call an
   authorized provider endpoint directly from the device; nothing is faked.
   If no key / network / quota → the feature reports itself unavailable.
   Offline helpers (on-device, no model): background removal by colour key
   and Image Trace are linked here because they do not need a provider.
   ============================================================ */
const StudioAI = (() => {
  'use strict';
  const P = window.PAS, History = P.History;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio, IO = () => window.StudioIO;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = () => S().F;
  const cfgKey = 'pas.ai';
  const cfg = Object.assign({ provider: 'openai', key: '', model: '', imageModel: '', endpoint: '', usage: { calls: 0, approxUSD: 0 }, consent: false }, JSON.parse(localStorage.getItem(cfgKey) || '{}'));
  const saveCfg = () => localStorage.setItem(cfgKey, JSON.stringify(cfg));
  /* built-in defaults (js/ai-config.js) seed the panel until the user enters their own key */
  (function seed() {
    const d = window.PAS_AI_DEFAULTS; if (!d || !d.key) return;
    const stored = JSON.parse(localStorage.getItem(cfgKey) || '{}');
    if (stored.seededKey === d.key) return;                               /* already seeded once (kept, replaced or forgotten by the user) */
    if (stored.key && stored.key !== d.key) return;                       /* user-entered key wins */
    Object.assign(cfg, { provider: d.provider || cfg.provider, key: d.key, endpoint: cfg.endpoint || d.endpoint || '', model: cfg.model || d.model || '', imageModel: cfg.imageModel || d.imageModel || '', consent: cfg.consent || !!d.consent, seededKey: d.key });
    saveCfg();
  })();
  const PROVIDERS = {
    openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', chat: 'gpt-4o-mini', image: 'gpt-image-1', vision: true, images: true, edit: true, costNote: 'Text ≈ $0.001–0.01 / request · Images ≈ $0.02–0.19 each (provider pricing applies)' },
    anthropic: { name: 'Anthropic', base: 'https://api.anthropic.com/v1', chat: 'claude-3-5-haiku-latest', image: null, vision: true, images: false, edit: false, costNote: 'Text ≈ $0.001–0.02 / request · no image generation on this provider' },
    gemini: { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', chat: 'gemini-2.0-flash', image: 'gemini-2.0-flash-preview-image-generation', vision: true, images: true, edit: false, costNote: 'Free tier limits apply; paid tiers billed per token' },
    stability: { name: 'Stability AI', base: 'https://api.stability.ai/v2beta', chat: null, image: 'core', vision: false, images: true, edit: true, costNote: '≈ 3–8 credits per image' },
    custom: { name: 'Custom (OpenAI-compatible)', base: '', chat: '', image: '', vision: true, images: true, edit: false, costNote: 'Depends on your endpoint' },
  };
  const prov = () => PROVIDERS[cfg.provider] || PROVIDERS.custom;
  const base = () => cfg.endpoint || prov().base;
  const ready = () => !!cfg.key && !!base() && cfg.consent;
  const online = () => navigator.onLine !== false;
  const bump = (usd) => { cfg.usage.calls++; cfg.usage.approxUSD += usd || 0; saveCfg(); };
  class AIError extends Error { constructor(m, kind) { super(m); this.kind = kind || 'error'; } }
  function unavailable(reason) { return new AIError(reason, 'unavailable'); }
  function httpErr(r, body) {
    let msg = `${r.status} ${r.statusText}`; try { const j = JSON.parse(body); msg = (j.error && (j.error.message || j.error)) || j.message || msg; } catch (e) { }
    if (r.status === 401 || r.status === 403) return new AIError('API key rejected: ' + msg, 'auth');
    if (r.status === 429) return new AIError('Rate limit / quota reached: ' + msg, 'limit');
    if (r.status === 402) return new AIError('Billing / credits required: ' + msg, 'limit');
    return new AIError(msg, 'error');
  }
  async function fetchJSON(url, opt) {
    if (!online()) throw unavailable('You are offline — AI features need a network connection');
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 120000);
    let r; try { r = await fetch(url, Object.assign({ signal: ctrl.signal }, opt)); } catch (e) { clearTimeout(t); throw new AIError(e.name === 'AbortError' ? 'Request timed out' : 'Network / CORS error: ' + e.message + ' (some providers block browser calls — use a proxy endpoint)', 'network'); }
    clearTimeout(t); const body = await r.text(); if (!r.ok) throw httpErr(r, body); try { return JSON.parse(body); } catch (e) { return body; }
  }
  /* ---------- chat ---------- */
  async function chat(messages, { json = false, image = null } = {}) {
    if (!ready()) throw unavailable('Add an API key in AI Studio › Settings to enable this feature');
    const p = prov(); const model = cfg.model || p.chat; if (!model) throw unavailable(`${p.name} has no text model configured`);
    if (cfg.provider === 'anthropic') {
      const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      const msgs = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: image && m === messages[messages.length - 1] ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image.split(',')[1] } }, { type: 'text', text: m.content }] : m.content }));
      const j = await fetchJSON(base() + '/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model, max_tokens: 2048, system: sys || undefined, messages: msgs }) });
      bump(.005); return j.content.map(c => c.text || '').join('');
    }
    if (cfg.provider === 'gemini') {
      const parts = []; messages.forEach(m => parts.push({ text: `${m.role}: ${m.content}` })); if (image) parts.push({ inline_data: { mime_type: 'image/png', data: image.split(',')[1] } });
      const j = await fetchJSON(`${base()}/models/${model}:generateContent?key=${encodeURIComponent(cfg.key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts }], generationConfig: json ? { responseMimeType: 'application/json' } : {} }) });
      bump(.002); return j.candidates[0].content.parts.map(p => p.text || '').join('');
    }
    /* openai-compatible */
    const msgs = messages.map(m => ({ role: m.role, content: image && m === messages[messages.length - 1] ? [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: image } }] : m.content }));
    const j = await fetchJSON(base() + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key }, body: JSON.stringify(Object.assign({ model, messages: msgs, temperature: .7 }, json ? { response_format: { type: 'json_object' } } : {})) });
    bump(.004); return j.choices[0].message.content;
  }
  /* ---------- images ---------- */
  async function genImage(prompt, { size = '1024x1024', transparent = false } = {}) {
    if (!ready()) throw unavailable('Add an API key in AI Studio › Settings');
    const p = prov(); if (!p.images) throw unavailable(`${p.name} does not offer image generation — switch provider`);
    const model = cfg.imageModel || p.image;
    if (cfg.provider === 'stability') {
      const fd = new FormData(); fd.append('prompt', prompt); fd.append('output_format', 'png');
      const r = await fetch(`${base()}/stable-image/generate/${model || 'core'}`, { method: 'POST', headers: { authorization: 'Bearer ' + cfg.key, accept: 'image/*' }, body: fd }).catch(e => { throw new AIError('Network error: ' + e.message, 'network'); });
      if (!r.ok) throw httpErr(r, await r.text()); bump(.03); return URL.createObjectURL(await r.blob());
    }
    if (cfg.provider === 'gemini') {
      const j = await fetchJSON(`${base()}/models/${model}:generateContent?key=${encodeURIComponent(cfg.key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }) });
      const part = (j.candidates[0].content.parts || []).find(p => p.inlineData); if (!part) throw new AIError('Provider returned no image', 'error'); bump(.02); return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
    }
    const bodyObj = { model, prompt, n: 1, size }; if (transparent && /gpt-image/.test(model)) bodyObj.background = 'transparent'; if (!/gpt-image/.test(model)) bodyObj.response_format = 'b64_json';
    const j = await fetchJSON(base() + '/images/generations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key }, body: JSON.stringify(bodyObj) });
    const d = j.data[0]; bump(.04); return d.b64_json ? 'data:image/png;base64,' + d.b64_json : d.url;
  }
  async function editImage(prompt, canvas, maskCanvas) {
    if (!ready()) throw unavailable('Add an API key in AI Studio › Settings');
    const p = prov(); if (!p.edit) throw unavailable(`${p.name} does not support image editing / inpainting here`);
    const toBlob = c => new Promise(r => c.toBlob(r, 'image/png'));
    const fd = new FormData();
    if (cfg.provider === 'stability') {
      fd.append('image', await toBlob(canvas), 'image.png'); if (maskCanvas) fd.append('mask', await toBlob(maskCanvas), 'mask.png'); fd.append('prompt', prompt); fd.append('output_format', 'png');
      const r = await fetch(`${base()}/stable-image/edit/inpaint`, { method: 'POST', headers: { authorization: 'Bearer ' + cfg.key, accept: 'image/*' }, body: fd }).catch(e => { throw new AIError('Network error: ' + e.message, 'network'); });
      if (!r.ok) throw httpErr(r, await r.text()); bump(.03); return URL.createObjectURL(await r.blob());
    }
    fd.append('model', cfg.imageModel || p.image); fd.append('prompt', prompt); fd.append('image', await toBlob(canvas), 'image.png'); if (maskCanvas) fd.append('mask', await toBlob(maskCanvas), 'mask.png'); fd.append('n', '1'); fd.append('size', '1024x1024');
    const r = await fetch(base() + '/images/edits', { method: 'POST', headers: { authorization: 'Bearer ' + cfg.key }, body: fd }).catch(e => { throw new AIError('Network error: ' + e.message, 'network'); });
    if (!r.ok) throw httpErr(r, await r.text()); const j = await r.json(); const d = j.data[0]; bump(.05); return d.b64_json ? 'data:image/png;base64,' + d.b64_json : d.url;
  }
  async function loadImg(src) { const im = new Image(); im.crossOrigin = 'anonymous'; await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new AIError('Could not load the returned image', 'error')); im.src = src; }); return im; }
  /* ---------- UI helpers ---------- */
  function statusBox(b) { const d = document.createElement('div'); d.className = 'ai-status'; d.innerHTML = `<span class="ai-badge">BETA</span> ${ready() ? `<b>${esc(prov().name)}</b> connected · ${cfg.usage.calls} calls · est. $${cfg.usage.approxUSD.toFixed(3)} this device` : '<b>Unavailable</b> — no API key configured'} <button class="mini" id="ai-settings">Settings</button>`; b.appendChild(d); d.querySelector('#ai-settings').onclick = () => settingsDialog(); return d; }
  function busy(b, msg) { let el = b.querySelector('.ai-busy'); if (!el) { el = document.createElement('div'); el.className = 'ai-busy'; b.appendChild(el); } el.innerHTML = msg ? `<span class="spin"></span> ${esc(msg)}` : ''; el.style.display = msg ? '' : 'none'; }
  function fail(b, e) { let el = b.querySelector('.ai-err'); if (!el) { el = document.createElement('div'); el.className = 'ai-err'; b.appendChild(el); } el.innerHTML = `<b>${e.kind === 'unavailable' ? 'Unavailable' : e.kind === 'limit' ? 'Limit reached' : e.kind === 'auth' ? 'Authentication' : 'Error'}:</b> ${esc(e.message)}`; }
  function settingsDialog() {
    const f = F(); const p = prov();
    U().openDialog({
      title: 'AI Studio — Settings (BETA)', cls: 'narrow',
      body(b) {
        b.appendChild(f.hint('AI features call a third-party provider <b>directly from this device using your own API key</b>. The key is stored only in this browser/app storage. Requests are billed by the provider to your account; the usage estimate here is approximate.'));
        b.appendChild(f.select('Provider', cfg.provider, Object.entries(PROVIDERS).map(([k, v]) => [k, v.name]), v => { cfg.provider = v; saveCfg(); b.querySelector('#ai-cost').textContent = PROVIDERS[v].costNote; }));
        const key = document.createElement('input'); key.type = 'password'; key.placeholder = 'API key'; key.value = cfg.key; key.style.width = '100%'; key.onchange = () => { cfg.key = key.value.trim(); saveCfg(); }; key.onkeydown = e => e.stopPropagation();
        const eye = document.createElement('button'); eye.className = 'btn sm'; eye.type = 'button'; eye.textContent = 'Show'; eye.onclick = () => { key.type = key.type === 'password' ? 'text' : 'password'; eye.textContent = key.type === 'password' ? 'Show' : 'Hide'; };
        b.appendChild(f.row(key, eye));
        if (window.PAS_AI_DEFAULTS && window.PAS_AI_DEFAULTS.key && cfg.key === window.PAS_AI_DEFAULTS.key) b.appendChild(f.hint(`Built-in key <code>${cfg.key.slice(0, 9)}…${cfg.key.slice(-4)}</code> is active${cfg.endpoint ? '' : ' — <b>enter the endpoint base URL of the proxy that issued it below</b> (e.g. https://your-proxy.example.com/v1)'}.`));
        const ep = document.createElement('input'); ep.placeholder = 'Custom endpoint base URL (optional, e.g. your proxy)'; ep.value = cfg.endpoint; ep.style.width = '100%'; ep.onchange = () => { cfg.endpoint = ep.value.trim().replace(/\/$/, ''); saveCfg(); }; ep.onkeydown = e => e.stopPropagation(); b.appendChild(f.row(ep));
        const m1 = document.createElement('input'); m1.placeholder = 'Text model override (optional)'; m1.value = cfg.model; m1.onchange = () => { cfg.model = m1.value.trim(); saveCfg(); }; m1.onkeydown = e => e.stopPropagation();
        const m2 = document.createElement('input'); m2.placeholder = 'Image model override (optional)'; m2.value = cfg.imageModel; m2.onchange = () => { cfg.imageModel = m2.value.trim(); saveCfg(); }; m2.onkeydown = e => e.stopPropagation();
        b.appendChild(f.row(m1, m2));
        const cost = document.createElement('p'); cost.className = 'hint'; cost.id = 'ai-cost'; cost.textContent = p.costNote; b.appendChild(cost);
        b.appendChild(f.check('I understand requests are sent to the selected provider and may incur costs', cfg.consent, v => { cfg.consent = v; saveCfg(); }));
        b.appendChild(f.row(f.btn('Test connection', async () => { busy(b, 'Testing…'); try { const r = await chat([{ role: 'user', content: 'Reply with the single word OK.' }]); busy(b, ''); toast('Connected: ' + String(r).slice(0, 40), 'ok'); } catch (e) { busy(b, ''); fail(b, e); } }, 'mini'), f.btn('Reset usage counter', () => { cfg.usage = { calls: 0, approxUSD: 0 }; saveCfg(); toast('Usage reset'); }, 'mini'), f.btn('Forget key', () => { cfg.key = ''; cfg.consent = false; saveCfg(); key.value = ''; toast('Key removed'); }, 'mini')));
      },
      buttons: [{ label: 'Done', primary: true, onClick: c => { c(); S().renderDock(); } }]
    });
  }
  /* ---------- features ---------- */
  function selRaster() { const l = P.activeLayer(); return l && l.type === 'raster' ? l : null; }
  function svgFromAnswer(txt) { const m = String(txt).match(/<svg[\s\S]*?<\/svg>/i); return m ? m[0] : null; }
  async function textToVector(prompt, b) {
    busy(b, 'Generating vector artwork…');
    try {
      const sys = 'You are a vector illustrator. Reply with ONLY a single valid SVG document (no markdown) sized 512x512 using viewBox, flat fills, simple paths/shapes, no external refs, no scripts, no text elements unless asked.';
      const ans = await chat([{ role: 'system', content: sys }, { role: 'user', content: prompt }]);
      const svg = svgFromAnswer(ans); if (!svg) throw new AIError('The model did not return SVG. Try rephrasing.', 'error');
      const n = IO().importSVG(svg, 'AI: ' + prompt.slice(0, 24)); busy(b, ''); toast(`Imported ${n} editable vector layer(s)`, 'ok');
    } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function textToImage(prompt, b, { transparent = false, trace = false } = {}) {
    busy(b, 'Generating image… (this can take 10–40 s)');
    try {
      const src = await genImage(prompt, { transparent }); const im = await loadImg(src);
      const c = P.makeCanvas(im.naturalWidth, im.naturalHeight); P.ctx2d(c).drawImage(im, 0, 0);
      P.importImage(c, 'AI: ' + prompt.slice(0, 24));
      if (trace) { const l = P.activeLayer(); IO().traceImage(l.canvas, Object.assign({}, IO().TRACE_PRESETS['6 colours'] || {}, { name: 'AI trace' })); }
      busy(b, ''); toast('Image generated and placed as a new layer', 'ok');
    } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function generativeFill(prompt, b, { expand = 0 } = {}) {
    const l = selRaster(); if (!l) { fail(b, new AIError('Select a raster (image) layer first', 'error')); return; }
    busy(b, 'Preparing mask…');
    try {
      let src = l.canvas, mask = null;
      const D = doc();
      if (expand) { /* generative expand: pad the canvas and mask the new border */
        const c = P.makeCanvas(src.width + expand * 2, src.height + expand * 2); P.ctx2d(c).drawImage(src, expand, expand); src = c;
        mask = P.makeCanvas(c.width, c.height); const mg = P.ctx2d(mask); mg.fillStyle = '#000'; mg.fillRect(0, 0, mask.width, mask.height); mg.clearRect(expand, expand, src.width - expand * 2, src.height - expand * 2);
        /* OpenAI expects transparent = area to fill; convert: opaque black where keep, transparent where fill */
        const m2 = P.makeCanvas(mask.width, mask.height); const g2 = P.ctx2d(m2); g2.fillStyle = '#000'; g2.fillRect(expand, expand, src.width - expand * 2, src.height - expand * 2); mask = m2;
      } else if (P.Sel && P.Sel.mask && P.Sel.bounds) {
        mask = P.makeCanvas(src.width, src.height); const g = P.ctx2d(mask); g.fillStyle = '#000'; g.fillRect(0, 0, mask.width, mask.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(P.Sel.mask, -l.x, -l.y);
      } else throw new AIError('Make a selection (marquee/lasso/quick select) over the area to fill, or use Generative Expand', 'error');
      if (cfg.provider === 'stability' && mask) { /* stability wants white = fill */ const inv = P.makeCanvas(mask.width, mask.height); const g = P.ctx2d(inv); g.fillStyle = '#fff'; g.fillRect(0, 0, inv.width, inv.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(mask, 0, 0); const out = P.makeCanvas(mask.width, mask.height); const og = P.ctx2d(out); og.fillStyle = '#000'; og.fillRect(0, 0, out.width, out.height); og.drawImage(inv, 0, 0); mask = out; }
      busy(b, 'Filling… (10–40 s)');
      const res = await editImage(prompt || 'Fill the masked area so it blends naturally with the surrounding image', src, mask); const im = await loadImg(res);
      const c = P.makeCanvas(src.width, src.height); P.ctx2d(c).drawImage(im, 0, 0, c.width, c.height);
      const nl = P.createLayer({ type: 'raster', name: (expand ? 'Expand: ' : 'Fill: ') + (prompt || 'auto').slice(0, 20), canvas: c }); nl.x = l.x - expand; nl.y = l.y - expand;
      D.layers.splice(P.layerIndex(l.id) + 1, 0, nl); D.active = P.layerIndex(nl.id);
      if (expand) { const nw = Math.max(D.width, nl.x + c.width), nh = Math.max(D.height, nl.y + c.height); const ox = Math.max(0, -nl.x), oy = Math.max(0, -nl.y); if (ox || oy || nw > D.width || nh > D.height) P.cropDocument(-ox, -oy, nw + ox, nh + oy); }
      History.pushFull(expand ? 'Generative Expand' : 'Generative Fill'); P.markDirty(); S().refresh(); busy(b, ''); toast('Result placed as a new layer (non-destructive)', 'ok');
    } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function describe(b, question) {
    const l = P.activeLayer(); if (!doc()) { fail(b, new AIError('Open a document', 'error')); return; }
    busy(b, 'Analysing…');
    try { if (!prov().vision) throw unavailable('Provider has no vision model'); const c = P.flattenCanvas(); const small = P.makeCanvas(Math.min(768, c.width), Math.round(Math.min(768, c.width) * c.height / c.width)); P.ctx2d(small).drawImage(c, 0, 0, small.width, small.height); const ans = await chat([{ role: 'system', content: 'You are a concise design assistant inside a vector/photo editor. Give practical, specific advice.' }, { role: 'user', content: question || 'Critique this design: composition, colour, typography, and 3 concrete improvements.' }], { image: small.toDataURL('image/png') }); busy(b, ''); showAnswer(b, ans); } catch (e) { busy(b, ''); fail(b, e); }
  }
  function showAnswer(b, txt) { let el = b.querySelector('.ai-answer'); if (!el) { el = document.createElement('div'); el.className = 'ai-answer'; b.appendChild(el); } el.textContent = txt; }
  async function rewrite(b, instruction) {
    const ls = S().selLayers().filter(l => l.type === 'text'); if (!ls.length) { fail(b, new AIError('Select a text object', 'error')); return; }
    busy(b, 'Rewriting…');
    try { for (const l of ls) { const ans = await chat([{ role: 'system', content: 'Rewrite the user text per the instruction. Reply with the rewritten text only.' }, { role: 'user', content: `Instruction: ${instruction}\n\nText:\n${l.text.content}` }]); l.text.content = String(ans).trim(); P.invalidateLayer(l); } History.pushFull('AI Rewrite'); P.markDirty(); S().refresh(); busy(b, ''); } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function retype(b) {
    const l = selRaster(); if (!l) { fail(b, new AIError('Select an image layer containing text', 'error')); return; }
    busy(b, 'Reading text from the image…');
    try { if (!prov().vision) throw unavailable('Provider has no vision model'); const ans = await chat([{ role: 'system', content: 'Extract all visible text from the image. Then guess the typeface category. Respond as JSON {"text":"...","font":"closest common font family name","weight":400-900,"color":"#hex"}' }, { role: 'user', content: 'Extract.' }], { json: true, image: l.canvas.toDataURL('image/png') }); let j; try { j = JSON.parse(String(ans).replace(/```json|```/g, '')); } catch (e) { throw new AIError('Could not parse model response', 'error'); } const nl = P.createLayer({ type: 'text', name: 'Retype', text: { content: j.text || '', x: l.x + 20, y: l.y + 60, size: 48, font: j.font || 'Arial', weight: j.weight || 400, color: j.color || '#000000', align: 'left', lh: 1 } }); doc().layers.push(nl); doc().active = doc().layers.length - 1; History.pushFull('Retype'); P.markDirty(); S().refresh(); busy(b, ''); toast('Editable text layer created', 'ok'); } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function aiRecolor(b, mood) {
    busy(b, 'Suggesting palette…');
    try { const cur = [...StudioType.recolorWithPalette ? new Set() : []]; const ans = await chat([{ role: 'system', content: 'Reply with JSON {"colors":["#hex",...5]} only.' }, { role: 'user', content: `Design a 5-colour palette for: ${mood}` }], { json: true }); const j = JSON.parse(String(ans).replace(/```json|```/g, '')); const cols = (j.colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c)); if (cols.length < 2) throw new AIError('No usable palette returned', 'error'); StudioType.recolorWithPalette(cols); busy(b, ''); } catch (e) { busy(b, ''); fail(b, e); }
  }
  async function textToPattern(prompt, b) {
    busy(b, 'Generating seamless tile…');
    try { const src = await genImage(`Seamless repeating pattern tile, flat vector style, ${prompt}`); const im = await loadImg(src); const c = P.makeCanvas(im.naturalWidth, im.naturalHeight); P.ctx2d(c).drawImage(im, 0, 0); if (window.StudioPattern) StudioPattern.fromCanvas(c, 'AI ' + prompt.slice(0, 16)); else P.importImage(c, 'Pattern tile'); busy(b, ''); toast('Pattern tile added to Swatches › Patterns', 'ok'); } catch (e) { busy(b, ''); fail(b, e); }
  }
  /* on-device, no provider: colour-key background removal */
  function removeBgLocal(tol = 40) {
    const l = selRaster(); if (!l) return toast('Select an image layer', 'err');
    const c = l.canvas, g = P.ctx2d(c), w = c.width, h = c.height, id = g.getImageData(0, 0, w, h), d = id.data;
    /* sample the four corners for the background colour */
    const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2]]; });
    const bg = corners.reduce((a, c2) => [a[0] + c2[0] / 4, a[1] + c2[1] / 4, a[2] + c2[2] / 4], [0, 0, 0]);
    const vis = new Uint8Array(w * h); const stack = [0, w - 1, (h - 1) * w, h * w - 1]; const t2 = tol * tol * 3;
    const near = i => { const k = i * 4; const dr = d[k] - bg[0], dg = d[k + 1] - bg[1], db = d[k + 2] - bg[2]; return dr * dr + dg * dg + db * db < t2; };
    while (stack.length) { const i = stack.pop(); if (vis[i] || !near(i)) continue; vis[i] = 1; const x = i % w; if (x > 0) stack.push(i - 1); if (x < w - 1) stack.push(i + 1); if (i >= w) stack.push(i - w); if (i + w < w * h) stack.push(i + w); }
    /* soft edge: partial alpha by distance */
    for (let i = 0; i < w * h; i++) if (vis[i]) { const k = i * 4; d[k + 3] = 0; } else { const k = i * 4; const dr = d[k] - bg[0], dg = d[k + 1] - bg[1], db = d[k + 2] - bg[2]; const dist = Math.sqrt(dr * dr + dg * dg + db * db); if (dist < tol * 1.6) d[k + 3] = Math.min(d[k + 3], Math.round(255 * (dist / (tol * 1.6)))); }
    g.putImageData(id, 0, 0); P.invalidateLayer(l); History.pushFull('Remove Background'); P.markDirty(); S().refresh(); toast('Background removed (on-device colour key; use the Eraser/Quick Select to refine)', 'ok');
  }
  /* ---------- panel ---------- */
  function renderPanel(body) {
    const f = F(); statusBox(body);
    const prompt = document.createElement('textarea'); prompt.rows = 3; prompt.placeholder = 'Describe what you want… e.g. "flat minimalist fox logo, orange and navy"'; prompt.style.width = '100%'; prompt.onkeydown = e => e.stopPropagation(); body.appendChild(prompt);
    const out = document.createElement('div'); out.className = 'ai-out';
    const P2 = () => prompt.value.trim();
    const need = () => { if (!P2()) { toast('Type a prompt first', 'err'); return false; } return true; };
    body.appendChild(f.h('Vector'));
    body.appendChild(f.row(f.btn('Text → Vector', () => need() && textToVector(P2(), out), 'mini'), f.btn('Concept → Vector (image + trace)', () => need() && textToImage(P2(), out, { transparent: true, trace: true }), 'mini')));
    body.appendChild(f.h('Image'));
    body.appendChild(f.row(f.btn('Text → Image', () => need() && textToImage(P2(), out), 'mini'), f.btn('Generative Fill (selection)', () => generativeFill(P2(), out), 'mini')));
    let expandPx = 128; body.appendChild(f.row(f.num('Expand px', expandPx, v => expandPx = v), f.btn('Generative Expand', () => generativeFill(P2(), out, { expand: expandPx }), 'mini')));
    body.appendChild(f.row(f.btn('Remove background (on-device)', () => removeBgLocal(40), 'mini'), f.btn('Text → Pattern', () => need() && textToPattern(P2(), out), 'mini')));
    body.appendChild(f.h('Text & colour'));
    body.appendChild(f.row(f.btn('Rewrite selected text', () => need() && rewrite(out, P2()), 'mini'), f.btn('Retype (image → text)', () => retype(out), 'mini')));
    body.appendChild(f.row(f.btn('Generative Recolor', () => need() && aiRecolor(out, P2()), 'mini'), f.btn('Design critique', () => describe(out, P2() || null), 'mini')));
    body.appendChild(out);
    body.appendChild(f.hint(`${ready() ? '' : '<b>Features are unavailable until an API key is added.</b> '}Every result is placed as a new layer so the original stays intact. “Remove background (on-device)” and Image Trace work offline without a provider. Provider output can be wrong or unusable — review before exporting.`));
  }
  function init() {
    const C = S().Cmd;
    S().registerPanel('ai', 'AI Studio (beta)', renderPanel);
    C.add('win.ai', 'AI Studio (beta)', () => S().showPanel('ai'), { group: 'Window', needsDoc: false, noRecord: true });
    C.add('ai.settings', 'AI Studio Settings…', settingsDialog, { group: 'AI', needsDoc: false, noRecord: true });
    C.add('ai.removeBgLocal', 'Remove Background (on-device)', () => removeBgLocal(40), { group: 'AI' });
    U().addMenu('AI', [['AI Studio Panel (beta)', '', () => S().showPanel('ai')], ['Settings & API key…', '', settingsDialog], null, ['Remove Background (on-device)', '', () => removeBgLocal(40), () => !doc()], ['Image Trace…', '', () => C.run('obj.imageTrace'), () => !doc()]], 'Window');
    U().buildMenubar();
  }
  return { init, cfg: () => ({ provider: cfg.provider, ready: ready(), usage: cfg.usage }), settingsDialog, chat, genImage, editImage, textToVector, textToImage, generativeFill, removeBgLocal, PROVIDERS, AIError };
})();
window.StudioAI = StudioAI;
