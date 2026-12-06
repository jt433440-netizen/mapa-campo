{
'use strict';
/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = (v, d = 2) => Number(v).toLocaleString('pt-BR', {maximumFractionDigits: d, minimumFractionDigits: 0});
const brl = v => Number(v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const rad = d => d * Math.PI / 180;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LS = {get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
            set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }};
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function dist(a, b) { const R = 6371008.8, dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function lineLen(ll) { let s = 0; for (let i = 1; i < ll.length; i++) s += dist(ll[i - 1], ll[i]); return s; }
function areaM2(ll) { if (ll.length < 3) return 0; const R = 6378137; let a = 0;
  for (let i = 0; i < ll.length; i++) { const p = ll[i], q = ll[(i + 1) % ll.length];
    a += rad(q[1] - p[1]) * (2 + Math.sin(rad(p[0])) + Math.sin(rad(q[0]))); }
  return Math.abs(a * R * R / 2); }
const perim = ll => ll.length < 2 ? 0 : lineLen(ll) + (ll.length > 2 ? dist(ll[ll.length - 1], ll[0]) : 0);
const fmtLen = m => m >= 1000 ? nf(m / 1000, 2) + ' km' : nf(m, 0) + ' m';
const fmtHa = m2 => nf(m2 / 10000, 2) + ' ha';
const fmtMB = b => b >= 1e9 ? nf(b / 1e9, 2) + ' GB' : nf(b / 1e6, 1) + ' MB';
const fmtDur = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min ${String(s % 60).padStart(2, '0')} s`; };
const today = () => { const d = new Date(); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}); };

/* ---------- banco local (IndexedDB) ---------- */
let dbp;
function db() { return dbp ??= new Promise((res, rej) => { const r = indexedDB.open('mapa-campo', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('tiles'); d.createObjectStore('regions', {keyPath: 'id'}); d.createObjectStore('items', {keyPath: 'id'}); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function tx(store, mode, fn) { return db().then(d => new Promise((res, rej) => {
  const t = d.transaction(store, mode), out = fn(t.objectStore(store));
  t.oncomplete = () => res(out ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); })); }
const getTile = k => tx('tiles', 'readonly', s => s.get(k));
const hasTile = k => tx('tiles', 'readonly', s => s.count(k)).then(n => n > 0);
const putTile = (k, b) => tx('tiles', 'readwrite', s => { s.put(b, k); });
const delTile = k => tx('tiles', 'readwrite', s => { s.delete(k); });
const allOf = st => tx(st, 'readonly', s => s.getAll());
const putRec = (st, o) => tx(st, 'readwrite', s => { s.put(o); });
const delRec = (st, id) => tx(st, 'readwrite', s => { s.delete(id); });

/* ---------- fontes de imagem ---------- */
const SRC = {
  e: {name: 'Satélite (Esri World Imagery)', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19,
      attr: 'Imagens © Esri, Maxar, Earthstar Geographics'},
};
const LBL = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const tUrl = (src, z, x, y) => SRC[src].url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
const tKey = (src, z, x, y) => `${src}/${z}/${x}/${y}`;
const settings = LS.get('mc-set', {labels: true, keep: false});

/* camada que lê primeiro do aparelho e só depois da internet */
const OffLayer = L.GridLayer.extend({
  createTile(c, done) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const src = this.options.src, draw = (bmp, d) => { const g = cv.getContext('2d');
      if (!d) g.drawImage(bmp, 0, 0, 256, 256);
      else { const n = 2 ** d, s = 256 / n; g.drawImage(bmp, (c.x % n) * s, (c.y % n) * s, s, s, 0, 0, 256, 256); }
      bmp.close?.(); done(null, cv); };
    const parent = async () => { for (let d = 1; d <= 6 && c.z - d >= 0; d++) {
        const b = await getTile(tKey(src, c.z - d, c.x >> d, c.y >> d)).catch(() => null);
        if (b) return draw(await createImageBitmap(b), d); }
      done(new Error('sem imagem'), cv); };
    (async () => {
      try {
        const b = c.z <= SRC[src].max ? await getTile(tKey(src, c.z, c.x, c.y)).catch(() => null) : null;
        if (b) return draw(await createImageBitmap(b), 0);
        if (navigator.onLine && c.z <= SRC[src].max) {
          const r = await fetch(tUrl(src, c.z, c.x, c.y)); if (!r.ok) throw new Error(r.status);
          const nb = await r.blob(); if (settings.keep) putTile(tKey(src, c.z, c.x, c.y), nb).catch(() => {});
          return draw(await createImageBitmap(nb), 0);
        }
        await parent();
      } catch { parent().catch(() => done(new Error('erro'), cv)); }
    })();
    return cv;
  }
});

/* ---------- mapa ---------- */
const view = LS.get('mc-view', {c: [-9.461, -59.025], z: 13});
const map = L.map('map', {zoomControl: false, maxZoom: 21, minZoom: 3, attributionControl: true}).setView(view.c, view.z);
map.attributionControl.setPrefix('');
const base = new OffLayer({src: 'e', maxZoom: 21, attribution: SRC.e.attr, keepBuffer: 3}).addTo(map);
const labels = L.tileLayer(LBL, {maxZoom: 21, maxNativeZoom: 19, opacity: .9});
if (settings.labels) labels.addTo(map);
const gItems = L.layerGroup().addTo(map), gDraw = L.layerGroup().addTo(map), gMe = L.layerGroup().addTo(map);

function updCoord() { const c = map.getCenter(); $('#coord').textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
  LS.set('mc-view', {c: [c.lat, c.lng], z: map.getZoom()}); }
map.on('moveend', updCoord); updCoord();
$('#coord').onclick = () => { const t = $('#coord').textContent;
  navigator.clipboard?.writeText(t).then(() => toast('Coordenada copiada: ' + t), () => toast(t)); };

function updNet() { const on = navigator.onLine, b = $('#net'); if (settings.labels) on ? labels.addTo(map) : labels.remove(); b.textContent = on ? 'Online' : 'Offline'; b.classList.toggle('off', !on); }
addEventListener('online', () => { updNet(); base.redraw(); }); addEventListener('offline', updNet); updNet();
$('#net').onclick = () => toast(navigator.onLine ? 'Com internet: imagens novas vêm da rede.' : 'Sem internet: mostrando só as áreas baixadas.');

/* ---------- painel (sheet) ---------- */
function openSheet(html, bind, cls = '') { $('#sheet').className = 'sheet ' + cls; $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; $('#scrim').hidden = false; bind?.($('#sheetBody')); $('#sheet').scrollTop = 0; }
let sheetOff = null;
function closeSheet() { sheetOff?.(); sheetOff = null; $('#sheet').hidden = true; $('#scrim').hidden = true; $('#sheetBody').innerHTML = ''; document.querySelector('.frame')?.remove(); }
$('#scrim').onclick = () => { if (!dl) closeSheet(); };

/* ---------- GPS ---------- */
let watch = null, me = null, meAcc = null, follow = false, lastFix = null;
function startGps() {
  if (watch != null) return;
  if (!navigator.geolocation) return toast('Este aparelho não oferece GPS ao navegador.');
  watch = navigator.geolocation.watchPosition(onPos, e => {
    toast(e.code === 1 ? 'Permita a localização: Ajustes › Privacidade › Serviços de Localização.' : 'Sem sinal de GPS ainda…');
    if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; follow = false; $('#bGps').classList.remove('on'); }
  }, {enableHighAccuracy: true, maximumAge: 1000, timeout: 30000});
}
function onPos(p) {
  const ll = [p.coords.latitude, p.coords.longitude], acc = p.coords.accuracy; lastFix = {ll, acc, t: p.timestamp};
  if (!me) { me = L.marker(ll, {icon: L.divIcon({className: '', html: '<div class="me"></div>', iconSize: [18, 18]}), interactive: false}).addTo(gMe);
    meAcc = L.circle(ll, {radius: acc, color: '#1c7ed6', weight: 1, fillOpacity: .12, interactive: false}).addTo(gMe); }
  else { me.setLatLng(ll); meAcc.setLatLng(ll).setRadius(acc); }
  if (follow) map.setView(ll, Math.max(map.getZoom(), 16), {animate: true});
  if (rec) recPoint(ll, acc, p.timestamp);
}
$('#bGps').onclick = () => { startGps(); follow = true; $('#bGps').classList.add('on');
  if (lastFix) map.setView(lastFix.ll, Math.max(map.getZoom(), 16)); else toast('Procurando o GPS…'); };
map.on('dragstart', () => { follow = false; $('#bGps').classList.remove('on'); });

/* ---------- itens: pontos, áreas, trilhas ---------- */
let items = [];
const COLORS = ['#ffd43b', '#ff6b6b', '#ff922b', '#4dabf7', '#ffffff', '#da77f2', '#69db7c'];
const TYPE = {pt: 'Ponto', area: 'Área', trk: 'Trilha'};
function metric(it) { return it.type === 'area' ? fmtHa(areaM2(it.ll)) : it.type === 'trk' ? fmtLen(lineLen(it.ll)) : `${it.ll[0][0].toFixed(5)}, ${it.ll[0][1].toFixed(5)}`; }
function drawItems() {
  gItems.clearLayers();
  for (const it of items) {
    let l;
    if (it.type === 'pt') l = L.marker(it.ll[0], {icon: L.divIcon({className: '', html: `<div class="pin" style="background:${esc(it.color)}"></div>`, iconSize: [28, 28], iconAnchor: [14, 30]})})
      .bindTooltip(esc(it.name), {className: 'lbl', direction: 'top', offset: [0, -30]});
    else if (it.type === 'area') l = L.polygon(it.ll, {color: it.color, weight: 3, fillOpacity: .18})
      .bindTooltip(esc(it.name) + ' · ' + fmtHa(areaM2(it.ll)), {className: 'lbl', permanent: map.getZoom() >= 14, direction: 'center'});
    else l = L.polyline(it.ll, {color: it.color, weight: 4, dashArray: '8 6'});
    l.on('click', () => { if (!drawing) editItem(it.id); }); l.addTo(gItems);
  }
}
map.on('zoomend', () => { if (items.some(i => i.type === 'area')) drawItems(); });
async function loadItems() { items = (await allOf('items').catch(() => [])).sort((a, b) => b.t - a.t); drawItems(); }
async function saveItem(it) { const i = items.findIndex(x => x.id === it.id); if (i < 0) items.unshift(it); else items[i] = it;
  drawItems(); await putRec('items', it).catch(() => toast('Não foi possível salvar no aparelho.')); }
async function removeItem(id) { items = items.filter(x => x.id !== id); drawItems(); await delRec('items', id).catch(() => {}); }

function editItem(id) {
  const it = items.find(x => x.id === id); if (!it) return;
  const isA = it.type === 'area', isT = it.type === 'trk';
  const c = it.calc || {dose: '', un: 'L', price: '', calda: '', tank: 20};
  let html = `<h2>${TYPE[it.type]}</h2><p>Criado em ${esc(it.date || '')}</p>`;
  if (isA) html += `<div class="big">${fmtHa(areaM2(it.ll))}</div><p>${nf(areaM2(it.ll), 0)} m² · perímetro ${fmtLen(perim(it.ll))} · ${it.ll.length} vértices</p>`;
  if (isT) html += `<div class="big">${fmtLen(lineLen(it.ll))}</div><p>${it.ll.length} pontos${it.dur ? ' · ' + fmtDur(it.dur) : ''}</p>`;
  if (it.type === 'pt') html += `<p class="mono">${it.ll[0][0].toFixed(6)}, ${it.ll[0][1].toFixed(6)}</p>`;
  html += `<label for="fNm">Nome</label><input id="fNm" type="text" value="${esc(it.name)}">
    <label for="fNt">Anotação</label><textarea id="fNt" placeholder="Ex.: reboleira de capim-amargoso, cerca quebrada…">${esc(it.note || '')}</textarea>
    <label>Cor</label><div class="sw">${COLORS.map(k => `<button type="button" data-c="${k}" class="${k === it.color ? 'on' : ''}" style="background:${k}" aria-label="Cor ${k}"></button>`).join('')}</div>`;
  if (isA) html += `<h2 style="margin-top:20px">Calculadora de aplicação</h2><p>Quanto produto, calda e dinheiro para esta área.</p>
    <div class="grid2"><div><label for="cDose">Dose por ha</label><input id="cDose" type="number" inputmode="decimal" step="any" value="${esc(c.dose)}" placeholder="2"></div>
    <div><label for="cUn">Unidade</label><select id="cUn"><option ${c.un === 'L' ? 'selected' : ''}>L</option><option ${c.un === 'kg' ? 'selected' : ''}>kg</option></select></div>
    <div><label for="cPr">Preço por ${'L/kg'} (R$)</label><input id="cPr" type="number" inputmode="decimal" step="any" value="${esc(c.price)}" placeholder="45,00"></div>
    <div><label for="cCa">Calda (L/ha)</label><input id="cCa" type="number" inputmode="decimal" step="any" value="${esc(c.calda)}" placeholder="200"></div>
    <div><label for="cTk">Tanque / bomba (L)</label><input id="cTk" type="number" inputmode="decimal" step="any" value="${esc(c.tank)}"></div></div>
    <div class="kpis" id="cOut"></div><p class="note">Confira sempre a dose e a calda na bula registrada no MAPA (Agrofit) para a cultura e o alvo.</p>`;
  html += `<div class="row"><button class="btn pri grow" id="fSv" type="button">Salvar</button><button class="btn" id="fGo" type="button">Ver no mapa</button></div>
    <div class="row">${isT ? '<button class="btn" id="fToA" type="button">Transformar em área</button>' : ''}<button class="btn danger" id="fDel" type="button">Excluir</button></div>`;
  openSheet(html, b => {
    let color = it.color;
    b.querySelectorAll('.sw button').forEach(x => x.onclick = () => { color = x.dataset.c; b.querySelectorAll('.sw button').forEach(y => y.classList.toggle('on', y === x)); });
    const calc = () => { if (!isA) return; const ha = areaM2(it.ll) / 1e4, v = id => parseFloat(String(b.querySelector(id).value).replace(',', '.')) || 0;
      const dose = v('#cDose'), pr = v('#cPr'), ca = v('#cCa'), tk = v('#cTk'), un = b.querySelector('#cUn').value;
      const tot = ha * dose, calda = ha * ca, tanks = tk ? calda / tk : 0, perTank = ca ? dose * tk / ca : 0;
      const small = un === 'L' ? [perTank * 1000, 'mL'] : [perTank * 1000, 'g'];
      b.querySelector('#cOut').innerHTML = `<div class="kpi"><small>Produto total</small><b>${nf(tot, 2)} ${un}</b></div>
        <div class="kpi"><small>Custo do produto</small><b>${pr ? brl(tot * pr) : '—'}</b></div>
        <div class="kpi"><small>Calda total</small><b>${ca ? nf(calda, 0) + ' L' : '—'}</b></div>
        <div class="kpi"><small>Tanques de ${nf(tk, 0)} L</small><b>${ca && tk ? nf(tanks, 1) : '—'}</b></div>
        <div class="kpi" style="grid-column:1/-1"><small>Produto em cada tanque de ${nf(tk, 0)} L</small><b>${ca && tk ? nf(small[0], 0) + ' ' + small[1] : 'informe a calda'}</b></div>`;
      return {dose: b.querySelector('#cDose').value, un, price: b.querySelector('#cPr').value, calda: b.querySelector('#cCa').value, tank: b.querySelector('#cTk').value}; };
    if (isA) { b.querySelectorAll('#cDose,#cUn,#cPr,#cCa,#cTk').forEach(x => x.oninput = calc); calc(); }
    b.querySelector('#fSv').onclick = async () => { it.name = b.querySelector('#fNm').value.trim() || TYPE[it.type]; it.note = b.querySelector('#fNt').value; it.color = color;
      if (isA) it.calc = calc(); await saveItem(it); closeSheet(); toast('Salvo no aparelho.'); };
    b.querySelector('#fGo').onclick = () => { closeSheet(); fitItem(it); };
    b.querySelector('#fDel').onclick = () => { const btn = b.querySelector('#fDel');
      if (btn.dataset.sure) { removeItem(it.id); closeSheet(); toast('Excluído.'); } else { btn.dataset.sure = 1; btn.textContent = 'Toque de novo para excluir'; } };
    b.querySelector('#fToA')?.addEventListener('click', async () => { if (it.ll.length < 3) return toast('Trilha curta demais.');
      const a = {id: uid(), type: 'area', name: it.name.replace(/^Trilha/, 'Área'), note: it.note, color: '#ffd43b', ll: it.ll, t: Date.now(), date: today()};
      await saveItem(a); editItem(a.id); });
  });
}
function fitItem(it) { if (it.type === 'pt') map.setView(it.ll[0], Math.max(map.getZoom(), 17)); else map.fitBounds(L.latLngBounds(it.ll), {padding: [40, 40]}); }

/* ---------- modo desenho: ponto e área ---------- */
let drawing = null;
function setMode(text, btns) { $('#mode').hidden = false; $('#modeText').innerHTML = text;
  $('#modeBtns').innerHTML = btns.map((b, i) => `<button type="button" class="btn sm ${b.cls || ''}" data-i="${i}">${b.t}</button>`).join('');
  $('#modeBtns').querySelectorAll('button').forEach(x => x.onclick = btns[x.dataset.i].f); }
function endMode() { drawing = null; $('#mode').hidden = true; $('#cross').hidden = true; gDraw.clearLayers(); document.querySelectorAll('.dock button').forEach(b => b.classList.remove('on')); }

function startPoint() {
  endMode(); drawing = 'pt'; $('#cross').hidden = false;
  const make = async ll => { const n = items.filter(i => i.type === 'pt').length + 1;
    const it = {id: uid(), type: 'pt', name: 'Ponto ' + n, note: '', color: '#ff6b6b', ll: [ll], t: Date.now(), date: today()};
    endMode(); await saveItem(it); editItem(it.id); };
  setMode('Arraste o mapa até a <b>mira</b> ficar no lugar certo.', [
    {t: 'Marcar na mira', cls: 'pri', f: () => { const c = map.getCenter(); make([c.lat, c.lng]); }},
    {t: 'Onde estou (GPS)', f: () => { if (lastFix) make(lastFix.ll); else { startGps(); toast('Aguardando o GPS… tente de novo em instantes.'); } }},
    {t: 'Cancelar', f: endMode}]);
}

let vtx = [];
function startArea() {
  endMode(); drawing = 'area'; vtx = []; $('#cross').hidden = false; areaUi();
}
function areaUi() {
  gDraw.clearLayers();
  if (vtx.length > 1) L.polygon(vtx, {color: '#ffd43b', weight: 3, fillOpacity: .2, interactive: false}).addTo(gDraw);
  vtx.forEach(v => L.marker(v, {icon: L.divIcon({className: '', html: '<div class="vtx"></div>', iconSize: [14, 14]}), interactive: false}).addTo(gDraw));
  const a = areaM2(vtx);
  setMode(vtx.length < 3 ? `Toque no mapa em cada canto da área, ou use a mira. <b>${vtx.length}</b> de no mínimo 3 cantos.`
    : `<b>${fmtHa(a)}</b> · perímetro ${fmtLen(perim(vtx))} · ${vtx.length} cantos`, [
    {t: '+ Canto na mira', f: () => { const c = map.getCenter(); vtx.push([c.lat, c.lng]); areaUi(); }},
    {t: '+ Canto no GPS', f: () => { if (lastFix) { vtx.push(lastFix.ll); areaUi(); } else { startGps(); toast('Aguardando o GPS…'); } }},
    {t: 'Desfazer', f: () => { vtx.pop(); areaUi(); }},
    {t: 'Concluir', cls: 'pri', f: async () => { if (vtx.length < 3) return toast('Marque pelo menos 3 cantos.');
      const n = items.filter(i => i.type === 'area').length + 1;
      const it = {id: uid(), type: 'area', name: 'Área ' + n, note: '', color: '#ffd43b', ll: vtx.slice(), t: Date.now(), date: today()};
      endMode(); await saveItem(it); editItem(it.id); }},
    {t: 'Cancelar', f: endMode}]);
}
map.on('click', e => { if (drawing === 'area') { vtx.push([e.latlng.lat, e.latlng.lng]); areaUi(); } });

/* ---------- gravação de trilha ---------- */
let rec = null, wake = null, recTimer = null;
async function startRec() {
  endMode(); startGps(); rec = {pts: [], t0: Date.now()}; $('#recBar').hidden = false; updRec();
  recTimer = setInterval(updRec, 1000);
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}
  toast('Gravando. Mantenha a tela ligada e o app aberto.');
}
function recPoint(ll, acc) { if (acc > 35) return; const last = rec.pts[rec.pts.length - 1];
  if (!last || dist(last, ll) >= 3) { rec.pts.push(ll); gDraw.clearLayers(); L.polyline(rec.pts, {color: '#e8590c', weight: 4, interactive: false}).addTo(gDraw); } }
function updRec() { if (rec) $('#recText').textContent = `Gravando · ${fmtLen(lineLen(rec.pts))} · ${fmtDur(Date.now() - rec.t0)}`; }
$('#recStop').onclick = async () => {
  const r = rec; rec = null; clearInterval(recTimer); $('#recBar').hidden = true; gDraw.clearLayers(); wake?.release?.().catch(() => {}); wake = null;
  if (!r || r.pts.length < 2) return toast('Trilha muito curta, não foi salva.');
  const n = items.filter(i => i.type === 'trk').length + 1;
  const it = {id: uid(), type: 'trk', name: 'Trilha ' + n, note: '', color: '#e8590c', ll: r.pts, dur: Date.now() - r.t0, t: Date.now(), date: today()};
  await saveItem(it); editItem(it.id);
};
document.addEventListener('visibilitychange', async () => { if (rec && document.visibilityState === 'visible' && !wake) { try { wake = await navigator.wakeLock?.request('screen'); } catch {} } });

/* ---------- download offline ---------- */
let dl = null;
function lon2x(lng, z) { return Math.floor((lng + 180) / 360 * 2 ** z); }
function lat2y(lat, z) { const r = rad(lat); return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); }
function range(b, z) { const n = 2 ** z - 1, cl = v => Math.max(0, Math.min(n, v));
  return {x0: cl(lon2x(b[1], z)), x1: cl(lon2x(b[3], z)), y0: cl(lat2y(b[2], z)), y1: cl(lat2y(b[0], z))}; }
function* tilesOf(r) { for (let z = r.z0; z <= r.z1; z++) { const g = range(r.b, z);
  for (let x = g.x0; x <= g.x1; x++) for (let y = g.y0; y <= g.y1; y++) yield [z, x, y]; } }
function countOf(r) { let n = 0; for (let z = r.z0; z <= r.z1; z++) { const g = range(r.b, z); n += (g.x1 - g.x0 + 1) * (g.y1 - g.y0 + 1); } return n; }
function frameBounds() { const f = document.querySelector('.frame'), m = $('#map').getBoundingClientRect();
  const r = f ? f.getBoundingClientRect() : m;
  const sw = map.containerPointToLatLng([r.left - m.left, r.bottom - m.top]), ne = map.containerPointToLatLng([r.right - m.left, r.top - m.top]);
  return [sw.lat, sw.lng, ne.lat, ne.lng]; }
const RES = {14: 'visão geral, ~9 m/pixel', 15: '~4,7 m/pixel', 16: '~2,4 m/pixel, talhões e estradas', 17: '~1,2 m/pixel, cercas e reboleiras (recomendado)', 18: '~0,6 m/pixel, árvores e cochos', 19: '~0,3 m/pixel, máximo detalhe (pesado)'};
const KB = 24 * 1024, MAXT = 40000;

async function openDownload() {
  endMode(); closeSheet();
  const f = document.createElement('div'); f.className = 'frame'; document.body.appendChild(f);
  const regs = (await allOf('regions').catch(() => [])).sort((a, b) => b.t - a.t);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const zSel = LS.get('mc-z', 17);
  openSheet(`<h2>Baixar para usar sem internet</h2><p>Enquadre a fazenda dentro do retângulo amarelo, com internet (de preferência Wi-Fi).</p>
    <label for="dNm">Nome da área</label><input id="dNm" type="text" placeholder="Ex.: Fazenda Boa Vista">
    <label for="dZ">Detalhe máximo</label><select id="dZ">${Object.entries(RES).map(([z, t]) => `<option value="${z}" ${+z === zSel ? 'selected' : ''}>Nível ${z} · ${t}</option>`).join('')}</select>
    <div class="kpis"><div class="kpi"><small>Pedaços de imagem</small><b id="dN">—</b></div><div class="kpi"><small>Tamanho estimado</small><b id="dMB">—</b></div></div>
    <div class="bar" id="dBar" hidden><i></i></div><p id="dSt" hidden></p>
    <div class="row"><button class="btn acc grow" id="dGo" type="button">Baixar esta área</button><button class="btn" id="dX" type="button">Fechar</button></div>
    <h2 style="margin-top:18px">Áreas baixadas</h2>
    ${est ? `<p>Usando ${fmtMB(est.usage || 0)} de ${fmtMB(est.quota || 0)} disponíveis para o app.</p>` : ''}
    <ul class="list" id="dList">${regs.length ? regs.map(r => `<li><span class="ico" style="background:#69db7c">${r.z1}</span><span class="t"><b>${esc(r.name)}</b><small>${nf(r.n, 0)} pedaços · ${fmtMB(r.bytes)} · ${esc(r.date)}${r.fail ? ` · ${r.fail} falharam` : ''}</small></span>
      <button class="btn sm" data-go="${esc(r.id)}" type="button">Ver</button><button class="btn sm" data-del="${esc(r.id)}" type="button">Apagar</button></li>`).join('')
      : '<li class="empty">Nenhuma área baixada ainda.</li>'}</ul>
    <p class="note">As imagens de satélite são da Esri (World Imagery). Use para consulta pessoal; a data das fotos varia por região e pode ter alguns anos.</p>`, b => {
    const upd = () => { if (dl) return; const z = +b.querySelector('#dZ').value, r = {b: frameBounds(), z0: Math.min(10, z), z1: z}, n = countOf(r);
      b.querySelector('#dN').textContent = nf(n, 0); b.querySelector('#dMB').textContent = '~' + fmtMB(n * KB);
      const go = b.querySelector('#dGo'); go.disabled = n > MAXT;
      go.textContent = n > MAXT ? 'Área grande demais: aproxime o mapa ou baixe menos detalhe' : 'Baixar esta área'; return r; };
    requestAnimationFrame(() => { const top = $('#sheet').getBoundingClientRect().top; f.style.bottom = (innerHeight - top + 12) + 'px'; upd(); });
    b.querySelector('#dZ').onchange = () => { LS.set('mc-z', +b.querySelector('#dZ').value); upd(); };
    map.on('moveend', upd); sheetOff = () => map.off('moveend', upd); upd();
    b.querySelector('#dX').onclick = () => { if (dl) { dl.cancel = true; return; } closeSheet(); };
    b.querySelector('#dGo').onclick = () => { if (!navigator.onLine) return toast('Precisa de internet para baixar.');
      const r = upd(); r.name = b.querySelector('#dNm').value.trim() || 'Área ' + (regs.length + 1); runDownload(r, b, upd); };
    b.querySelectorAll('[data-go]').forEach(x => x.onclick = () => { const r = regs.find(q => q.id === x.dataset.go);
      closeSheet(); map.fitBounds([[r.b[0], r.b[1]], [r.b[2], r.b[3]]]); });
    b.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => {
      if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = 'Confirmar'; return; }
      x.disabled = true; x.textContent = 'Apagando…'; await deleteRegion(regs.find(q => q.id === x.dataset.del), regs);
      openDownload(); });
  }, 'compact');
}
async function runDownload(r, b, upd) {
  const list = [...tilesOf(r)], N = list.length; let i = 0, done = 0, fail = 0, bytes = 0;
  dl = {cancel: false}; navigator.storage?.persist?.().catch(() => {});
  const go = b.querySelector('#dGo'), bar = b.querySelector('#dBar'), st = b.querySelector('#dSt');
  go.disabled = true; bar.hidden = false; st.hidden = false; b.querySelector('#dX').textContent = 'Cancelar';
  try { wake = wake || await navigator.wakeLock?.request('screen'); } catch {}
  const show = () => { bar.firstElementChild.style.width = (done / N * 100).toFixed(1) + '%';
    st.textContent = `${nf(done, 0)} de ${nf(N, 0)} · ${fmtMB(bytes)} baixados${fail ? ` · ${fail} falharam` : ''}`; };
  const worker = async () => { while (i < N && !dl.cancel) { const [z, x, y] = list[i++], k = tKey('e', z, x, y);
      try { if (!(await hasTile(k))) { let ok = false;
          for (let t = 0; t < 3 && !ok; t++) { try { const res = await fetch(tUrl('e', z, x, y)); if (res.ok) { const bl = await res.blob(); await putTile(k, bl); bytes += bl.size; ok = true; } } catch {} }
          if (!ok) fail++; }
      } catch { fail++; }
      done++; if (done % 8 === 0 || done === N) show(); } };
  await Promise.all(Array.from({length: 6}, worker));
  const canceled = dl.cancel; dl = null; if (!rec) { wake?.release?.().catch(() => {}); wake = null; }
  const reg = {id: uid(), name: r.name, b: r.b, z0: r.z0, z1: r.z1, n: N, bytes, fail, t: Date.now(), date: today() + (canceled ? ' (incompleta)' : '')};
  await putRec('regions', reg).catch(() => {});
  toast(canceled ? 'Download interrompido; o que baixou ficou salvo.' : fail ? `Pronto, mas ${fail} pedaços falharam. Baixe de novo para completar.` : 'Área baixada! Já funciona sem internet.');
  base.redraw(); openDownload();
}
async function deleteRegion(r, regs) {
  const others = regs.filter(q => q.id !== r.id);
  const covered = (z, x, y) => others.some(o => { if (z < o.z0 || z > o.z1) return false; const g = range(o.b, z); return x >= g.x0 && x <= g.x1 && y >= g.y0 && y <= g.y1; });
  const keys = []; for (const [z, x, y] of tilesOf(r)) if (!covered(z, x, y)) keys.push(tKey('e', z, x, y));
  for (let i = 0; i < keys.length; i += 500) await tx('tiles', 'readwrite', s => { keys.slice(i, i + 500).forEach(k => s.delete(k)); }).catch(() => {});
  await delRec('regions', r.id).catch(() => {}); base.redraw(); toast('Área apagada do aparelho.');
}

/* ---------- lista, exportar e importar ---------- */
function openList(q = '') {
  endMode();
  const f = items.filter(i => (i.name + ' ' + (i.note || '')).toLowerCase().includes(q.toLowerCase()));
  const tot = items.filter(i => i.type === 'area').reduce((s, i) => s + areaM2(i.ll), 0);
  openSheet(`<h2>Meus itens</h2><p>${items.length} itens salvos no aparelho${tot ? ' · ' + fmtHa(tot) + ' em áreas' : ''}.</p>
    <input id="lQ" type="search" placeholder="Buscar por nome ou anotação" value="${esc(q)}">
    <ul class="list">${f.length ? f.map(i => `<li data-id="${esc(i.id)}"><span class="ico" style="background:${esc(i.color)}">${i.type === 'pt' ? 'P' : i.type === 'area' ? 'A' : 'T'}</span>
      <span class="t"><b>${esc(i.name)}</b><small>${TYPE[i.type]} · ${metric(i)}</small></span><button class="btn sm" type="button" data-open="${esc(i.id)}">Abrir</button></li>`).join('')
      : `<li class="empty">${items.length ? 'Nada encontrado.' : 'Use Ponto, Área ou Trilha para começar.'}</li>`}</ul>
    <div class="row"><button class="btn grow" id="eK" type="button">Exportar KML</button><button class="btn grow" id="eG" type="button">Exportar GPX</button></div>
    <div class="row"><button class="btn pri grow" id="eI" type="button">Importar KML ou GPX</button></div>
    <p class="note">KML abre no Google Earth; GPX abre na maioria dos apps de GPS.</p>`, b => {
    const qi = b.querySelector('#lQ'); qi.oninput = () => { const v = qi.value; openList(v); const n = $('#lQ'); n.focus(); n.setSelectionRange(v.length, v.length); };
    b.querySelectorAll('[data-open]').forEach(x => x.onclick = () => editItem(x.dataset.open));
    b.querySelector('#eK').onclick = () => share(toKML(), 'mapa-campo.kml', 'application/vnd.google-earth.kml+xml');
    b.querySelector('#eG').onclick = () => share(toGPX(), 'mapa-campo.gpx', 'application/gpx+xml');
    b.querySelector('#eI').onclick = () => $('#fileIn').click();
  });
}
const xe = s => esc(s);
function toKML() {
  const c = ll => ll.map(p => `${p[1]},${p[0]},0`).join(' ');
  const pm = items.map(i => `<Placemark><name>${xe(i.name)}</name><description>${xe(i.note || '')}</description>` +
    (i.type === 'pt' ? `<Point><coordinates>${c(i.ll)}</coordinates></Point>`
      : i.type === 'area' ? `<Style><LineStyle><color>ff3bd4ff</color><width>3</width></LineStyle><PolyStyle><color>403bd4ff</color></PolyStyle></Style><Polygon><outerBoundaryIs><LinearRing><coordinates>${c([...i.ll, i.ll[0]])}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
      : `<LineString><coordinates>${c(i.ll)}</coordinates></LineString>`) + '</Placemark>').join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Mapa do Campo</name>\n${pm}\n</Document></kml>`;
}
function toGPX() {
  const w = items.filter(i => i.type === 'pt').map(i => `<wpt lat="${i.ll[0][0]}" lon="${i.ll[0][1]}"><name>${xe(i.name)}</name><desc>${xe(i.note || '')}</desc></wpt>`);
  const t = items.filter(i => i.type !== 'pt').map(i => { const ll = i.type === 'area' ? [...i.ll, i.ll[0]] : i.ll;
    return `<trk><name>${xe(i.name)}</name><desc>${xe(i.note || '')}</desc><type>${i.type === 'area' ? 'area' : 'track'}</type><trkseg>${ll.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('')}</trkseg></trk>`; });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Mapa do Campo" xmlns="http://www.topografix.com/GPX/1/1">\n${[...w, ...t].join('\n')}\n</gpx>`;
}
async function share(text, name, type) {
  const file = new File([text], name, {type});
  try { if (navigator.canShare?.({files: [file]})) { await navigator.share({files: [file], title: name}); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast('Arquivo gerado: ' + name);
}
$('#fileIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const doc = new DOMParser().parseFromString(await f.text(), 'application/xml'); if (doc.querySelector('parsererror')) throw 0;
    const txt = (el, n) => el.getElementsByTagName(n)[0]?.textContent?.trim() || '';
    const pc = s => s.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(p => p.length >= 2 && isFinite(p[0]) && isFinite(p[1])).map(p => [p[1], p[0]]);
    const out = [], mk = (type, name, note, ll, color) => ll.length && out.push({id: uid(), type, name: name || TYPE[type], note, color, ll, t: Date.now(), date: today()});
    for (const p of doc.getElementsByTagName('Placemark')) { const nm = txt(p, 'name'), ds = txt(p, 'description');
      for (const g of p.getElementsByTagName('Point')) mk('pt', nm, ds, pc(txt(g, 'coordinates')).slice(0, 1), '#ff6b6b');
      for (const g of p.getElementsByTagName('Polygon')) { const ll = pc(txt(g.getElementsByTagName('outerBoundaryIs')[0] || g, 'coordinates'));
        if (ll.length > 3 && dist(ll[0], ll[ll.length - 1]) < .5) ll.pop(); mk('area', nm, ds, ll, '#ffd43b'); }
      for (const g of p.getElementsByTagName('LineString')) mk('trk', nm, ds, pc(txt(g, 'coordinates')), '#e8590c'); }
    const gp = el => [+el.getAttribute('lat'), +el.getAttribute('lon')];
    for (const w of doc.getElementsByTagName('wpt')) mk('pt', txt(w, 'name'), txt(w, 'desc'), [gp(w)], '#ff6b6b');
    for (const t of doc.getElementsByTagName('trk')) { const ll = [...t.getElementsByTagName('trkpt')].map(gp), isA = txt(t, 'type') === 'area';
      if (isA && ll.length > 3) ll.pop(); mk(isA ? 'area' : 'trk', txt(t, 'name'), txt(t, 'desc'), ll, isA ? '#ffd43b' : '#e8590c'); }
    for (const r of doc.getElementsByTagName('rte')) mk('trk', txt(r, 'name'), txt(r, 'desc'), [...r.getElementsByTagName('rtept')].map(gp), '#e8590c');
    if (!out.length) return toast('Nenhum ponto, área ou trilha encontrado no arquivo.');
    for (const it of out) await saveItem(it);
    closeSheet(); map.fitBounds(L.latLngBounds(out.flatMap(i => i.ll)), {padding: [40, 40]}); toast(`${out.length} itens importados.`);
  } catch { toast('Não consegui ler este arquivo. Use KML (não KMZ) ou GPX.'); }
};

/* ---------- camadas ---------- */
function openLayers() {
  openSheet(`<h2>Camadas e ajustes</h2><p>Base: ${SRC.e.name}.</p>
    <label class="toggle">Nomes de cidades e divisas (só com internet)<input id="sL" type="checkbox" ${settings.labels ? 'checked' : ''}></label>
    <label class="toggle">Guardar no aparelho tudo o que eu ver online<input id="sK" type="checkbox" ${settings.keep ? 'checked' : ''}></label>
    <p class="note">Com a segunda opção ligada, qualquer lugar que você olhar com internet também fica disponível offline. Ocupa mais espaço.</p>
    <div class="row"><button class="btn grow" id="sX" type="button">Fechar</button></div>`, b => {
    b.querySelector('#sL').onchange = e => { settings.labels = e.target.checked; LS.set('mc-set', settings); settings.labels ? labels.addTo(map) : labels.remove(); };
    b.querySelector('#sK').onchange = e => { settings.keep = e.target.checked; LS.set('mc-set', settings); };
    b.querySelector('#sX').onclick = closeSheet;
  });
}
$('#bLayers').onclick = openLayers;

/* ---------- doca ---------- */
document.querySelectorAll('.dock button').forEach(btn => btn.onclick = () => {
  if (dl) return toast('Aguarde o download terminar ou cancele.');
  const a = btn.dataset.act; closeSheet();
  if (a === 'dl') openDownload();
  else if (a === 'pt') { startPoint(); btn.classList.add('on'); }
  else if (a === 'area') { startArea(); btn.classList.add('on'); }
  else if (a === 'trk') { if (rec) toast('Já está gravando.'); else startRec(); }
  else if (a === 'list') openList();
});

loadItems();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
