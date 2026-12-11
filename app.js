/* Mapa de Campo — mapa de satélite offline (PWA) */
(function () {
  'use strict';
  const C = MAPA_CONFIG;
  const DB = MapaDB;
  const $ = (id) => document.getElementById(id);
  const LIMITE_BLOCOS = 30000;      // teto por área, para não sobrecarregar o servidor gratuito da EOX
  const ZOOM_MIN_DOWNLOAD = 6;      // baixa também a visão geral da região
  const SIMULTANEOS = 4;            // downloads ao mesmo tempo
  const OPAQUE_CACHE = 'mapa-v2-blocos-extra';

  const TIPOS = {
    porteira: '🚧', cocho: '🪣', sede: '🏠', bebedouro: '💧', curral: '🐄',
    lavoura: '🌱', ponte: '🌉', perigo: '⚠️', outro: '📌'
  };
  const NOMES_TIPO = {
    porteira: 'Porteira', cocho: 'Cocho', sede: 'Sede', bebedouro: 'Bebedouro', curral: 'Curral',
    lavoura: 'Lavoura', ponte: 'Ponte/Mata-burro', perigo: 'Perigo/Atenção', outro: 'Outro'
  };

  let mapboxKey = '';
  let fonteAtual = 'eox';
  let camada = null;
  let logoMapbox = null;

  /* ---------------- utilidades ---------------- */
  function aviso(msg, ms) {
    const el = $('aviso');
    el.textContent = msg; el.hidden = false;
    clearTimeout(aviso._t);
    aviso._t = setTimeout(() => { el.hidden = true; }, ms || 3500);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function mb(bytes) {
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(2).replace('.', ',') + ' GB';
  }
  function num(n) { return Number(n).toLocaleString('pt-BR'); }
  function dataBR(ts) { return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function coordTxt(lat, lng) { return lat.toFixed(6).replace('.', ',') + '  ' + lng.toFixed(6).replace('.', ','); }

  /* ---------------- painel ---------------- */
  let aoFecharPainel = null;
  function abrirPainel(titulo, html, aoFechar) {
    $('painelTitulo').textContent = titulo;
    $('painelCorpo').innerHTML = html;
    $('painel').hidden = false; $('fundo').hidden = false;
    $('painel').scrollTop = 0;
    aoFecharPainel = aoFechar || null;
  }
  function fecharPainel() {
    $('painel').hidden = true; $('fundo').hidden = true;
    const f = aoFecharPainel; aoFecharPainel = null;
    if (f) f();
  }
  $('painelFechar').onclick = fecharPainel;
  $('fundo').onclick = fecharPainel;

  /* ---------------- mapa ---------------- */
  const map = L.map('map', {
    center: C.CENTRO, zoom: C.ZOOM_INICIAL, minZoom: 3, maxZoom: 19,
    zoomControl: true, attributionControl: true, tap: false
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  map.zoomControl.setPosition('topright');

  /* Camada que procura primeiro o bloco salvo no aparelho; sem internet, usa um bloco "pai" ampliado. */
  const CamadaOffline = L.TileLayer.extend({
    createTile: function (coords, done) {
      const tile = document.createElement('div');
      tile.style.backgroundSize = '100% 100%';
      tile.setAttribute('role', 'presentation');
      const z = coords.z, x = coords.x, y = coords.y;
      const key = 'eox/' + z + '/' + x + '/' + y;
      const self = this;
      const usarBlob = (blob, pai) => {
        const u = URL.createObjectURL(blob);
        tile._objUrl = u;
        tile.style.backgroundImage = 'url("' + u + '")';
        if (pai) {
          const f = Math.pow(2, pai.dz);
          tile.style.backgroundSize = (f * 100) + '% ' + (f * 100) + '%';
          const ox = (x - pai.x * f), oy = (y - pai.y * f);
          tile.style.backgroundPosition = (f > 1 ? (ox / (f - 1) * 100) : 0) + '% ' + (f > 1 ? (oy / (f - 1) * 100) : 0) + '%';
        }
        done(null, tile);
      };
      const tentarPai = async () => {
        for (let dz = 1; dz <= 8 && z - dz >= 0; dz++) {
          const px = x >> dz, py = y >> dz;
          const rec = await DB.get('tiles', 'eox/' + (z - dz) + '/' + px + '/' + py).catch(() => null);
          if (rec && rec.blob) return usarBlob(rec.blob, { dz, x: px, y: py });
        }
        done(null, tile); // nada salvo: fica cinza
      };
      const daRede = () => {
        const img = new Image();
        img.onload = () => { tile.style.backgroundImage = 'url("' + img.src + '")'; done(null, tile); };
        img.onerror = () => { tentarPai(); };
        img.src = self.getTileUrl(coords);
      };
      DB.get('tiles', key).then((rec) => {
        if (rec && rec.blob) usarBlob(rec.blob);
        else if (rec && rec.opaco) daRede(); // o Service Worker entrega do cache
        else if (!navigator.onLine) tentarPai();
        else daRede();
      }).catch(daRede);
      return tile;
    }
  });

  function criarCamada(id) {
    const s = C.SOURCES[id];
    if (id === 'eox') {
      const l = new CamadaOffline(s.url, { maxNativeZoom: s.maxNativeZoom, maxZoom: 19, attribution: s.atribuicao, keepBuffer: 3 });
      l.on('tileunload', (e) => { if (e.tile && e.tile._objUrl) URL.revokeObjectURL(e.tile._objUrl); });
      return l;
    }
    return L.tileLayer(s.url, { token: mapboxKey, maxNativeZoom: s.maxNativeZoom, maxZoom: 19, attribution: s.atribuicao, keepBuffer: 3 });
  }

  const LogoCtrl = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd: function () {
      const a = L.DomUtil.create('a', 'logo-mapbox');
      a.href = 'https://www.mapbox.com/'; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', 'Mapbox');
      return a;
    }
  });

  function trocarFonte(id, silencioso) {
    if (id === 'mapbox' && !mapboxKey) {
      aviso('Cole a chave da Mapbox em Menu → Configurações.');
      abrirConfiguracoes();
      return;
    }
    if (camada) map.removeLayer(camada);
    camada = criarCamada(id);
    camada.addTo(map);
    fonteAtual = id;
    $('nomeFonte').textContent = C.SOURCES[id].curto;
    if (id === 'mapbox') { if (!logoMapbox) logoMapbox = new LogoCtrl(); logoMapbox.addTo(map); }
    else if (logoMapbox) map.removeControl(logoMapbox);
    DB.put('settings', { k: 'fonte', v: id });
    if (!silencioso && id === 'mapbox' && !navigator.onLine) aviso('Mapbox só funciona com internet. Sem sinal, use Sentinel-2.', 5000);
  }

  $('btnFonte').onclick = () => {
    const op = (id) => '<button class="btn ' + (id === fonteAtual ? 'sel' : 'claro') + '" data-fonte="' + id + '">' + esc(C.SOURCES[id].nome) + '</button>';
    abrirPainel('Imagem de satélite',
      '<div class="opcoes-fonte">' + op('eox') + op('mapbox') + '</div>' +
      '<p class="nota"><b>Sentinel-2 (EOX):</b> pode ser baixado para usar sem internet. Resolução de ~10 m (enxerga talhões, estradas e matas; não enxerga cocho ou porteira).</p>' +
      '<p class="nota"><b>Mapbox:</b> imagem bem mais nítida, mas os termos da Mapbox não permitem guardar a imagem para uso offline em app web. Por isso ela funciona só com internet.</p>');
    $('painelCorpo').querySelectorAll('[data-fonte]').forEach((b) => b.onclick = () => { fecharPainel(); trocarFonte(b.dataset.fonte); });
  };

  /* ---------------- rede ---------------- */
  function atualizarRede() {
    const el = $('statusRede');
    if (navigator.onLine) { el.textContent = '🟢 Online'; el.className = 'chip estado on'; }
    else { el.textContent = '🟡 Sem internet'; el.className = 'chip estado off'; }
  }
  window.addEventListener('online', atualizarRede);
  window.addEventListener('offline', atualizarRede);
  atualizarRede();

  /* ---------------- GPS ---------------- */
  let gpsWatch = null, gpsPonto = null, gpsCirculo = null, gpsSeguir = true, gpsUltima = null;
  function pararGps() {
    if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
    if (gpsPonto) map.removeLayer(gpsPonto);
    if (gpsCirculo) map.removeLayer(gpsCirculo);
    gpsPonto = gpsCirculo = null;
    $('btnGps').classList.remove('ativo');
    $('infoGps').hidden = true;
  }
  function iniciarGps() {
    if (!('geolocation' in navigator)) { aviso('Este aparelho não oferece GPS ao navegador.'); return; }
    gpsSeguir = true;
    $('btnGps').classList.add('ativo');
    $('infoGps').hidden = false;
    $('infoGps').textContent = '📡 Procurando sinal do GPS…';
    gpsWatch = navigator.geolocation.watchPosition((p) => {
      const ll = [p.coords.latitude, p.coords.longitude];
      const prec = p.coords.accuracy;
      gpsUltima = { lat: ll[0], lng: ll[1], prec, t: p.timestamp };
      if (!gpsPonto) {
        gpsCirculo = L.circle(ll, { radius: prec, color: '#1a73e8', weight: 2, fillColor: '#1a73e8', fillOpacity: 0.15, interactive: false }).addTo(map);
        gpsPonto = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="ponto-azul"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
        map.setView(ll, Math.max(map.getZoom(), 15));
      } else {
        gpsPonto.setLatLng(ll); gpsCirculo.setLatLng(ll); gpsCirculo.setRadius(prec);
        if (gpsSeguir) map.panTo(ll, { animate: true });
      }
      $('infoGps').innerHTML = '📍 Precisão: ± ' + Math.round(prec) + ' m<br><span style="font-weight:500">' + coordTxt(ll[0], ll[1]) + '</span>';
    }, (err) => {
      const msg = { 1: 'Permissão do GPS negada. No iPhone: Ajustes → Privacidade → Serviços de Localização → Safari/Mapa Campo → "Ao Usar o App".', 2: 'Sem sinal de GPS. Vá para céu aberto e aguarde.', 3: 'GPS demorou para responder. Tentando de novo…' }[err.code] || 'Erro no GPS.';
      aviso(msg, 7000);
      if (err.code === 1) pararGps();
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  }
  map.on('dragstart', () => { gpsSeguir = false; });
  $('btnGps').onclick = () => {
    if (gpsWatch == null) { iniciarGps(); return; }
    if (!gpsSeguir && gpsUltima) { gpsSeguir = true; map.setView([gpsUltima.lat, gpsUltima.lng], Math.max(map.getZoom(), 15)); aviso('Seguindo sua posição. Toque de novo para desligar o GPS.'); return; }
    pararGps(); aviso('GPS desligado.');
  };

  /* ---------------- desenhar área ---------------- */
  let modo = null, retangulo = null, inicioArrasto = null;
  function sairModo() {
    modo = null;
    $('faixaModo').hidden = true;
    $('mira').hidden = true;
    map.dragging.enable();
    $('btnBaixar').classList.remove('ativo');
    $('btnPonto').classList.remove('ativo');
  }
  $('btnModoCancelar').onclick = () => { if (retangulo) { map.removeLayer(retangulo); retangulo = null; } sairModo(); };
  $('btnModoTela').onclick = () => {
    if (modo === 'area') {
      const b = map.getBounds().pad(-0.05);
      desenharRet(b);
      sairModo();
      abrirConfirmarDownload(b);
    } else if (modo === 'ponto') {
      const c = map.getCenter();
      sairModo();
      abrirFormPonto({ lat: c.lat, lng: c.lng });
    }
  };
  function desenharRet(b) {
    if (retangulo) map.removeLayer(retangulo);
    retangulo = L.rectangle(b, { color: '#f2a900', weight: 4, fillOpacity: 0.12, dashArray: '10 6', interactive: false }).addTo(map);
  }
  $('btnBaixar').onclick = () => {
    if (!C.SOURCES[fonteAtual].podeBaixar) {
      abrirPainel('Baixar área',
        '<div class="caixa alerta"><p>A imagem <b>Mapbox</b> não pode ser salva para uso offline num app web: os termos da Mapbox só permitem isso nos aplicativos feitos com o SDK oficial deles.</p></div>' +
        '<p>Para usar sem internet, baixe a área com a imagem <b>Sentinel-2</b>.</p>' +
        '<button class="btn" id="irEox">Trocar para Sentinel-2 e desenhar área</button>');
      $('irEox').onclick = () => { fecharPainel(); trocarFonte('eox'); entrarModoArea(); };
      return;
    }
    if (!navigator.onLine) { aviso('Precisa de internet para baixar. Faça isso em casa ou na loja, no Wi-Fi.', 5000); return; }
    entrarModoArea();
  };
  function entrarModoArea() {
    sairModo();
    modo = 'area';
    map.dragging.disable();
    $('btnBaixar').classList.add('ativo');
    $('textoModo').textContent = 'Arraste o dedo no mapa para desenhar o retângulo da área. Ou use a tela toda.';
    $('btnModoTela').textContent = 'Usar a tela toda';
    $('faixaModo').hidden = false;
  }
  const mapEl = map.getContainer();
  function pontoEvento(e) {
    const t = e.touches ? (e.touches[0] || e.changedTouches[0]) : e;
    const r = mapEl.getBoundingClientRect();
    return map.containerPointToLatLng([t.clientX - r.left, t.clientY - r.top]);
  }
  function arrastoIni(e) {
    if (modo !== 'area') return;
    if (e.touches && e.touches.length > 1) return;
    e.preventDefault();
    inicioArrasto = pontoEvento(e);
    desenharRet(L.latLngBounds(inicioArrasto, inicioArrasto));
  }
  function arrastoMov(e) {
    if (modo !== 'area' || !inicioArrasto) return;
    e.preventDefault();
    desenharRet(L.latLngBounds(inicioArrasto, pontoEvento(e)));
  }
  function arrastoFim(e) {
    if (modo !== 'area' || !inicioArrasto) return;
    const fim = pontoEvento(e);
    const b = L.latLngBounds(inicioArrasto, fim);
    inicioArrasto = null;
    const p1 = map.latLngToContainerPoint(b.getNorthWest()), p2 = map.latLngToContainerPoint(b.getSouthEast());
    if (Math.abs(p2.x - p1.x) < 30 || Math.abs(p2.y - p1.y) < 30) { aviso('Retângulo muito pequeno. Arraste mais.'); return; }
    desenharRet(b);
    sairModo();
    abrirConfirmarDownload(b);
  }
  mapEl.addEventListener('touchstart', arrastoIni, { passive: false });
  mapEl.addEventListener('touchmove', arrastoMov, { passive: false });
  mapEl.addEventListener('touchend', arrastoFim);
  mapEl.addEventListener('mousedown', arrastoIni);
  mapEl.addEventListener('mousemove', arrastoMov);
  mapEl.addEventListener('mouseup', arrastoFim);

  /* ---------------- cálculo de blocos ---------------- */
  function lon2x(lon, z) { return Math.floor((lon + 180) / 360 * Math.pow(2, z)); }
  function lat2y(lat, z) { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z)); }
  function faixas(bounds, zmin, zmax) {
    const out = [];
    for (let z = zmin; z <= zmax; z++) {
      const n = Math.pow(2, z) - 1;
      const x1 = Math.max(0, lon2x(bounds.getWest(), z)), x2 = Math.min(n, lon2x(bounds.getEast(), z));
      const y1 = Math.max(0, lat2y(bounds.getNorth(), z)), y2 = Math.min(n, lat2y(bounds.getSouth(), z));
      out.push({ z, x1, x2, y1, y2, n: (x2 - x1 + 1) * (y2 - y1 + 1) });
    }
    return out;
  }
  function* blocos(fx) { for (const f of fx) for (let x = f.x1; x <= f.x2; x++) for (let y = f.y1; y <= f.y2; y++) yield { z: f.z, x, y }; }
  function metrosPorPixel(z, lat) { return 156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z); }
  function areaKm2(b) {
    const lat = (b.getNorth() + b.getSouth()) / 2;
    const w = (b.getEast() - b.getWest()) * 111.32 * Math.cos(lat * Math.PI / 180);
    const h = (b.getNorth() - b.getSouth()) * 110.57;
    return { w, h, a: w * h };
  }
  async function kbMedio() {
    const v = await DB.get('settings', 'kbMedio').catch(() => null);
    return (v && v.v) || C.SOURCES.eox.kbPorBloco;
  }

  async function abrirConfirmarDownload(bounds) {
    const s = C.SOURCES[fonteAtual];
    const kb = await kbMedio();
    const dim = areaKm2(bounds);
    const lat = bounds.getCenter().lat;
    let opts = '';
    for (let z = 10; z <= s.maxNativeZoom; z++) {
      opts += '<option value="' + z + '"' + (z === s.maxNativeZoom ? ' selected' : '') + '>Zoom ' + z + ' — ~' + Math.round(metrosPorPixel(z, lat)) + ' m por pixel</option>';
    }
    const hoje = new Date().toLocaleDateString('pt-BR');
    abrirPainel('Baixar esta área',
      '<p>Tamanho da área: <b>' + dim.w.toFixed(1).replace('.', ',') + ' × ' + dim.h.toFixed(1).replace('.', ',') + ' km</b> (≈ ' + num(Math.round(dim.a * 100)) + ' ha)</p>' +
      '<label for="nomeArea">Nome da área</label><input type="text" id="nomeArea" value="Área ' + esc(hoje) + '" maxlength="60">' +
      '<label for="zoomMax">Zoom máximo (detalhe)</label><select id="zoomMax">' + opts + '</select>' +
      '<p class="nota">A imagem Sentinel-2 tem ~10 m por pixel. Acima do zoom ' + s.maxNativeZoom + ' não aparece mais detalhe, só amplia.</p>' +
      '<div class="caixa" id="estimativa"></div>' +
      '<button class="btn" id="btnComecar">⬇️ Baixar agora</button>' +
      '<p class="nota">Deixe a tela ligada e o app aberto até terminar. Use Wi-Fi se puder.</p>',
      () => { if (!baixando && retangulo) { map.removeLayer(retangulo); retangulo = null; } });
    const atualizar = () => {
      const zmax = +$('zoomMax').value;
      const fx = faixas(bounds, Math.min(ZOOM_MIN_DOWNLOAD, zmax), zmax);
      const total = fx.reduce((a, f) => a + f.n, 0);
      const bytes = total * kb * 1024;
      const ok = total <= LIMITE_BLOCOS;
      $('estimativa').className = 'caixa' + (ok ? '' : ' alerta');
      $('estimativa').innerHTML =
        '<div>Blocos de imagem: <span class="numero-grande">' + num(total) + '</span></div>' +
        '<div>Tamanho estimado: <span class="numero-grande">≈ ' + mb(bytes) + '</span></div>' +
        '<div class="nota">Zooms ' + fx[0].z + ' a ' + zmax + '. Estimativa com média de ' + Math.round(kb) + ' KB por bloco; o tamanho real aparece no final.</div>' +
        (ok ? '' : '<p><b>Área grande demais</b> (limite: ' + num(LIMITE_BLOCOS) + ' blocos por área). Diminua o zoom máximo ou desenhe uma área menor.</p>');
      $('btnComecar').disabled = !ok;
      return { fx, total };
    };
    $('zoomMax').onchange = atualizar;
    atualizar();
    $('btnComecar').onclick = () => {
      const { fx, total } = atualizar();
      const nome = ($('nomeArea').value || '').trim() || ('Área ' + hoje);
      baixarArea(bounds, fx, total, nome, +$('zoomMax').value);
    };
  }

  /* ---------------- download ---------------- */
  let baixando = false, cancelar = false;
  async function baixarArea(bounds, fx, total, nome, zmax) {
    baixando = true; cancelar = false;
    pedirPersistencia(true);
    let wake = null;
    try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* opcional */ }

    const area = {
      id: uid(), nome, fonte: 'eox', criadaEm: Date.now(),
      bounds: [[bounds.getSouth(), bounds.getWest()], [bounds.getNorth(), bounds.getEast()]],
      zoomMin: fx[0].z, zoomMax: zmax, blocos: 0, bytes: 0, falhas: 0, completa: false
    };
    await DB.put('areas', area);

    abrirPainel('Baixando…',
      '<p><b>' + esc(nome) + '</b></p>' +
      '<div class="barra-prog"><div id="prog"></div></div>' +
      '<p id="progTxt" class="numero-grande">0%</p><p id="progDet"></p>' +
      '<button class="btn perigo" id="btnCancelarDl">Cancelar</button>');
    $('painelFechar').hidden = true; $('fundo').onclick = null;
    $('btnCancelarDl').onclick = () => { cancelar = true; $('btnCancelarDl').disabled = true; $('btnCancelarDl').textContent = 'Cancelando…'; };

    const it = blocos(fx);
    let feitos = 0, bytes = 0, falhas = 0, novos = 0, bytesNovos = 0, opaco = false;
    let ultimaTela = 0;
    const atualizarTela = (forcar) => {
      const agora = Date.now();
      if (!forcar && agora - ultimaTela < 200) return;
      ultimaTela = agora;
      const pct = Math.floor(feitos / total * 100);
      $('prog').style.width = pct + '%';
      $('progTxt').textContent = pct + '%';
      $('progDet').textContent = num(feitos) + ' de ' + num(total) + ' blocos · ' + mb(bytes) + (falhas ? ' · ' + num(falhas) + ' falharam' : '');
    };

    async function baixarUm(t) {
      const key = 'eox/' + t.z + '/' + t.x + '/' + t.y;
      const ja = await DB.claimTile(key, area.id);
      if (ja >= 0) { bytes += ja; return; }
      const url = C.tileUrl('eox', t.z, t.x, t.y);
      for (let tent = 0; tent < 3; tent++) {
        try {
          if (!opaco) {
            const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
            if (r.status === 404) { return; } // sem imagem para esse bloco
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const blob = await r.blob();
            await DB.putTile(key, blob, area.id);
            bytes += blob.size; novos++; bytesNovos += blob.size;
            return;
          } else {
            const r = await fetch(url, { mode: 'no-cors', credentials: 'omit' });
            const c = await caches.open(OPAQUE_CACHE);
            await c.put(url, r);
            const est = (await kbMedio()) * 1024;
            await DB.put('tiles', { key, blob: null, opaco: true, size: est, areas: [area.id] });
            bytes += est;
            return;
          }
        } catch (e) {
          // Se o primeiro bloco falhar por CORS com internet, passa para o modo "opaco" (Cache do navegador)
          if (!opaco && feitos === 0 && navigator.onLine && e instanceof TypeError && tent === 1) { opaco = true; area.opaco = true; continue; }
          await new Promise((r) => setTimeout(r, 600 * (tent + 1)));
        }
      }
      falhas++;
    }

    async function trabalhador() {
      for (;;) {
        if (cancelar) return;
        const n = it.next();
        if (n.done) return;
        await baixarUm(n.value);
        feitos++;
        atualizarTela();
      }
    }
    try {
      await Promise.all(Array.from({ length: SIMULTANEOS }, trabalhador));
    } catch (e) {
      aviso('Erro ao salvar: ' + (e && e.message ? e.message : e) + '. Pode faltar espaço no aparelho.', 8000);
      cancelar = true;
    }
    atualizarTela(true);

    if (novos > 20) {
      const kbNovo = bytesNovos / novos / 1024;
      const antigo = await kbMedio();
      DB.put('settings', { k: 'kbMedio', v: antigo * 0.3 + kbNovo * 0.7 });
    }
    area.blocos = feitos - falhas; area.bytes = bytes; area.falhas = falhas; area.completa = !cancelar && falhas === 0;
    if (cancelar) area.nome += ' (incompleta)';
    await DB.put('areas', area);
    if (wake) wake.release().catch(() => {});
    baixando = false;
    $('painelFechar').hidden = false; $('fundo').onclick = fecharPainel;
    if (retangulo) { map.removeLayer(retangulo); retangulo = null; }
    desenharAreas();
    abrirPainel(cancelar ? 'Download interrompido' : 'Pronto! ✅',
      '<p><b>' + esc(area.nome) + '</b></p>' +
      '<div class="caixa"><div>Blocos salvos: <b>' + num(area.blocos) + '</b></div><div>Tamanho: <b>' + mb(bytes) + '</b></div>' +
      (falhas ? '<div>Falharam: <b>' + num(falhas) + '</b> — baixe a área de novo para completar.</div>' : '') + '</div>' +
      '<p>Agora essa área abre <b>sem internet</b>. Teste: ative o modo avião e mova o mapa por ela.</p>' +
      '<button class="btn" id="okFim">Ok</button>');
    $('okFim').onclick = fecharPainel;
    camada && camada.redraw();
  }

  /* ---------------- áreas baixadas ---------------- */
  let grupoAreas = L.layerGroup().addTo(map);
  async function desenharAreas() {
    grupoAreas.clearLayers();
    const areas = await DB.all('areas');
    areas.forEach((a) => {
      L.rectangle(a.bounds, { color: '#2e7d3c', weight: 2, fill: false, dashArray: '4 6', interactive: false }).addTo(grupoAreas);
    });
  }
  async function abrirAreas() {
    const areas = (await DB.all('areas')).sort((a, b) => b.criadaEm - a.criadaEm);
    const st = await DB.tileStats();
    let html = '<p class="nota">Total no aparelho: <b>' + num(st.count) + ' blocos · ' + mb(st.bytes) + '</b>. Áreas que se sobrepõem dividem os mesmos blocos.</p>';
    if (!areas.length) html += '<div class="caixa"><p>Nenhuma área baixada ainda.</p><p>Toque em <b>⬇️ Baixar área</b> com internet para salvar uma região.</p></div>';
    html += '<ul class="lista">' + areas.map((a) =>
      '<li><h3>' + esc(a.nome) + '</h3>' +
      '<div class="meta">' + mb(a.bytes) + ' · ' + num(a.blocos) + ' blocos · zoom até ' + a.zoomMax + '<br>Baixada em ' + dataBR(a.criadaEm) +
      (a.falhas ? '<br>⚠️ ' + num(a.falhas) + ' blocos falharam' : '') + '</div>' +
      '<div class="linha"><button class="btn claro" data-ver="' + a.id + '">Ver</button>' +
      '<button class="btn claro" data-ren="' + a.id + '">Renomear</button>' +
      '<button class="btn perigo" data-del="' + a.id + '">Apagar</button></div></li>').join('') + '</ul>';
    abrirPainel('Áreas baixadas', html);
    const porId = Object.fromEntries(areas.map((a) => [a.id, a]));
    $('painelCorpo').querySelectorAll('[data-ver]').forEach((b) => b.onclick = () => {
      fecharPainel(); if (fonteAtual !== 'eox') trocarFonte('eox', true);
      map.fitBounds(porId[b.dataset.ver].bounds);
    });
    $('painelCorpo').querySelectorAll('[data-ren]').forEach((b) => b.onclick = async () => {
      const a = porId[b.dataset.ren];
      const novo = prompt('Novo nome da área:', a.nome);
      if (novo && novo.trim()) { a.nome = novo.trim().slice(0, 60); await DB.put('areas', a); abrirAreas(); }
    });
    $('painelCorpo').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      const a = porId[b.dataset.del];
      if (!confirm('Apagar a área "' + a.nome + '"? A imagem dela deixará de funcionar sem internet.')) return;
      b.disabled = true; b.textContent = 'Apagando…';
      await DB.deleteArea(a.id);
      await limparOpacos();
      desenharAreas(); camada && camada.redraw();
      aviso('Área apagada.');
      abrirAreas();
    });
  }
  async function limparOpacos() {
    if (!('caches' in window)) return;
    const c = await caches.open(OPAQUE_CACHE);
    const reqs = await c.keys();
    for (const r of reqs) {
      const t = C.parseOfflineTileUrl(r.url);
      if (!t) { await c.delete(r); continue; }
      const rec = await DB.get('tiles', t.key);
      if (!rec) await c.delete(r);
    }
  }

  /* ---------------- armazenamento ---------------- */
  async function pedirPersistencia(quieto) {
    if (!navigator.storage || !navigator.storage.persist) return null;
    try {
      if (await navigator.storage.persisted()) return true;
      const ok = await navigator.storage.persist();
      if (!quieto) aviso(ok ? 'Armazenamento persistente ativado ✅' : 'O iPhone não confirmou. Instale o app na Tela de Início e tente de novo.', 5000);
      return ok;
    } catch (e) { return null; }
  }
  async function abrirArmazenamento() {
    let usado = null, cota = null, persist = null;
    if (navigator.storage && navigator.storage.estimate) {
      try { const e = await navigator.storage.estimate(); usado = e.usage; cota = e.quota; } catch (e) { /* */ }
    }
    if (navigator.storage && navigator.storage.persisted) { try { persist = await navigator.storage.persisted(); } catch (e) { /* */ } }
    const st = await DB.tileStats();
    const pontos = (await DB.all('points')).length;
    const instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    abrirPainel('Armazenamento',
      '<div class="caixa">' +
      '<div>Imagens salvas: <b>' + mb(st.bytes) + '</b> (' + num(st.count) + ' blocos)</div>' +
      '<div>Pontos marcados: <b>' + num(pontos) + '</b></div>' +
      (usado != null ? '<div>Usado pelo app (total): <b>' + mb(usado) + '</b></div>' : '') +
      (cota ? '<div>Limite disponível para o app: <b>' + mb(cota) + '</b></div>' : '') +
      '</div>' +
      '<div class="caixa ' + (persist ? '' : 'alerta') + '"><p>Armazenamento persistente: <b>' + (persist === null ? 'não informado' : persist ? 'ATIVADO ✅' : 'NÃO ativado') + '</b></p>' +
      '<p class="nota">Com ele ativado o iPhone evita apagar os mapas quando falta espaço. ' + (instalado ? '' : '<b>Dica:</b> instale o app na Tela de Início — no iPhone isso ajuda muito a manter os dados.') + '</p></div>' +
      '<button class="btn" id="btnPersist">Pedir armazenamento persistente</button>' +
      '<p class="nota">Mesmo assim, faça backup dos pontos (Menu → Pontos → Exportar) de vez em quando.</p>');
    $('btnPersist').onclick = async () => { await pedirPersistencia(false); abrirArmazenamento(); };
  }

  /* ---------------- pontos ---------------- */
  const grupoPontos = L.layerGroup().addTo(map);
  let pontosCache = [];
  async function desenharPontos() {
    pontosCache = await DB.all('points');
    grupoPontos.clearLayers();
    pontosCache.forEach((p) => {
      const m = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: '', html: '<div class="marcador">' + (TIPOS[p.tipo] || '📌') + '</div>', iconSize: [40, 40], iconAnchor: [20, 20], popupAnchor: [0, -20] })
      });
      m.bindTooltip(esc(p.nome), { permanent: true, direction: 'bottom', offset: [0, 18], className: 'rotulo-ponto' });
      m.on('click', () => popupPonto(p, m));
      m.addTo(grupoPontos);
    });
  }
  function distRumo(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    const d = 2 * R * Math.asin(Math.sqrt(h));
    const y = Math.sin(dLng) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(dLng);
    const brg = (Math.atan2(y, x) / r + 360) % 360;
    const dirs = ['Norte', 'Nordeste', 'Leste', 'Sudeste', 'Sul', 'Sudoeste', 'Oeste', 'Noroeste'];
    return { d, dir: dirs[Math.round(brg / 45) % 8] };
  }
  function popupPonto(p, m) {
    let dist = '';
    if (gpsUltima) {
      const r = distRumo(gpsUltima, p);
      dist = '<div>Daqui: <b>' + (r.d < 1000 ? Math.round(r.d) + ' m' : (r.d / 1000).toFixed(2).replace('.', ',') + ' km') + '</b> para o ' + r.dir + '</div>';
    }
    const html = '<div><b style="font-size:18px">' + (TIPOS[p.tipo] || '') + ' ' + esc(p.nome) + '</b></div>' +
      '<div>' + esc(NOMES_TIPO[p.tipo] || '') + '</div>' +
      (p.obs ? '<div>' + esc(p.obs) + '</div>' : '') +
      '<div class="nota">' + coordTxt(p.lat, p.lng) + '</div>' + dist +
      '<button class="btn claro" data-ed="1">Editar</button><button class="btn perigo" data-ap="1">Apagar</button>';
    const pop = L.popup({ maxWidth: 280 }).setLatLng([p.lat, p.lng]).setContent(html).openOn(map);
    const el = pop.getElement();
    el.querySelector('[data-ed]').onclick = () => { map.closePopup(); abrirFormPonto(p); };
    el.querySelector('[data-ap]').onclick = async () => {
      if (!confirm('Apagar o ponto "' + p.nome + '"?')) return;
      await DB.del('points', p.id); map.closePopup(); desenharPontos(); aviso('Ponto apagado.');
    };
  }
  $('btnPonto').onclick = () => {
    sairModo();
    abrirPainel('Marcar ponto',
      '<div class="grade-menu">' +
      '<button class="btn" id="pGps">📍 Na minha posição (GPS)</button>' +
      '<button class="btn claro" id="pMira">➕ Escolher no mapa (mira)</button>' +
      '</div><p class="nota">Pelo GPS, fique parado alguns segundos para a precisão melhorar.</p>');
    $('pGps').onclick = () => {
      fecharPainel();
      if (gpsUltima && Date.now() - gpsUltima.t < 30000) { abrirFormPonto({ lat: gpsUltima.lat, lng: gpsUltima.lng, prec: gpsUltima.prec }); return; }
      aviso('Pegando posição do GPS…', 8000);
      navigator.geolocation.getCurrentPosition((pos) => {
        $('aviso').hidden = true;
        abrirFormPonto({ lat: pos.coords.latitude, lng: pos.coords.longitude, prec: pos.coords.accuracy });
      }, () => aviso('Não consegui a posição do GPS. Tente no céu aberto ou use a mira.', 6000),
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 5000 });
    };
    $('pMira').onclick = () => {
      fecharPainel();
      modo = 'ponto';
      $('btnPonto').classList.add('ativo');
      $('mira').hidden = false;
      $('textoModo').textContent = 'Mova o mapa até a mira ficar em cima do lugar.';
      $('btnModoTela').textContent = '✅ Marcar aqui';
      $('faixaModo').hidden = false;
    };
  };
  function abrirFormPonto(p) {
    const novo = !p.id;
    const opts = Object.keys(TIPOS).map((t) => '<option value="' + t + '"' + (p.tipo === t ? ' selected' : '') + '>' + TIPOS[t] + ' ' + NOMES_TIPO[t] + '</option>').join('');
    abrirPainel(novo ? 'Novo ponto' : 'Editar ponto',
      '<label for="pTipo">Tipo</label><select id="pTipo">' + opts + '</select>' +
      '<label for="pNome">Nome</label><input type="text" id="pNome" maxlength="60" placeholder="Ex.: Porteira do retiro" value="' + esc(p.nome || '') + '">' +
      '<label for="pObs">Observação (opcional)</label><textarea id="pObs" rows="2" maxlength="300">' + esc(p.obs || '') + '</textarea>' +
      '<p class="nota">' + coordTxt(p.lat, p.lng) + (p.prec ? ' · precisão ± ' + Math.round(p.prec) + ' m' : '') + '</p>' +
      '<button class="btn" id="pSalvar">💾 Salvar ponto</button>');
    if (novo) setTimeout(() => $('pNome').focus(), 300);
    $('pSalvar').onclick = async () => {
      const tipo = $('pTipo').value;
      const nome = ($('pNome').value || '').trim() || NOMES_TIPO[tipo];
      const reg = {
        id: p.id || uid(), tipo, nome, obs: ($('pObs').value || '').trim(),
        lat: p.lat, lng: p.lng, prec: p.prec || null,
        criadoEm: p.criadoEm || Date.now(), alteradoEm: Date.now()
      };
      await DB.put('points', reg);
      fecharPainel(); desenharPontos();
      aviso('Ponto "' + nome + '" salvo ✅');
    };
  }
  async function abrirListaPontos() {
    const pts = (await DB.all('points')).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    abrirPainel('Pontos marcados',
      '<div class="linha"><button class="btn" id="exp">📤 Exportar</button><button class="btn claro" id="imp">📥 Importar</button></div>' +
      '<p class="nota">Exporta um arquivo .geojson (abre no Google Earth, QGIS e outros). Guarde no "Arquivos" ou envie pelo WhatsApp como backup.</p>' +
      (pts.length ? '' : '<div class="caixa"><p>Nenhum ponto ainda. Toque em 📌 Marcar ponto.</p></div>') +
      '<ul class="lista">' + pts.map((p) =>
        '<li><h3>' + (TIPOS[p.tipo] || '📌') + ' ' + esc(p.nome) + '</h3><div class="meta">' + coordTxt(p.lat, p.lng) + (p.obs ? '<br>' + esc(p.obs) : '') + '</div>' +
        '<div class="linha"><button class="btn claro" data-ir="' + p.id + '">Ver no mapa</button></div></li>').join('') + '</ul>');
    $('exp').onclick = exportarPontos;
    $('imp').onclick = () => $('arquivoImportar').click();
    $('painelCorpo').querySelectorAll('[data-ir]').forEach((b) => b.onclick = () => {
      const p = pts.find((q) => q.id === b.dataset.ir);
      fecharPainel(); map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16));
    });
  }
  async function exportarPontos() {
    const pts = await DB.all('points');
    if (!pts.length) { aviso('Não há pontos para exportar.'); return; }
    const gj = {
      type: 'FeatureCollection',
      features: pts.map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { id: p.id, nome: p.nome, tipo: p.tipo, obs: p.obs || '', precisao_m: p.prec, criadoEm: new Date(p.criadoEm).toISOString() }
      }))
    };
    const nomeArq = 'pontos-' + new Date().toISOString().slice(0, 10) + '.geojson';
    const blob = new Blob([JSON.stringify(gj, null, 1)], { type: 'application/geo+json' });
    try {
      const file = new File([blob], nomeArq, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Pontos do mapa' });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nomeArq;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  $('arquivoImportar').onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    try {
      const gj = JSON.parse(await f.text());
      const feats = gj.type === 'FeatureCollection' ? gj.features : (gj.type === 'Feature' ? [gj] : []);
      const existentes = new Set((await DB.all('points')).map((p) => p.id));
      let n = 0, pulados = 0;
      for (const ft of feats) {
        if (!ft || !ft.geometry || ft.geometry.type !== 'Point') continue;
        const [lng, lat] = ft.geometry.coordinates;
        if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
        const pr = ft.properties || {};
        const id = pr.id ? String(pr.id) : uid();
        if (existentes.has(id)) { pulados++; continue; }
        const tipo = TIPOS[pr.tipo] ? pr.tipo : 'outro';
        await DB.put('points', {
          id, tipo, nome: String(pr.nome || pr.name || NOMES_TIPO[tipo]).slice(0, 60), obs: String(pr.obs || pr.description || '').slice(0, 300),
          lat, lng, prec: pr.precisao_m || null, criadoEm: Date.parse(pr.criadoEm) || Date.now(), alteradoEm: Date.now()
        });
        n++;
      }
      await desenharPontos();
      aviso(num(n) + ' pontos importados' + (pulados ? ' (' + pulados + ' já existiam)' : '') + ' ✅', 5000);
      if (!$('painel').hidden) abrirListaPontos();
    } catch (e) {
      aviso('Arquivo inválido. Use um .geojson exportado por este app.', 6000);
    }
  };

  /* ---------------- configurações ---------------- */
  function abrirConfiguracoes() {
    abrirPainel('Configurações',
      '<label for="cfgKey">Chave (token) da Mapbox</label>' +
      '<input type="password" id="cfgKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="pk.…" value="' + esc(mapboxKey) + '">' +
      '<p class="nota">Crie em account.mapbox.com → Tokens. Use um token público (começa com <b>pk.</b>) e, por segurança, restrinja ao endereço deste app. A chave fica só neste aparelho.</p>' +
      '<div class="linha"><button class="btn" id="cfgSalvar">Salvar chave</button><button class="btn claro" id="cfgApagar">Remover</button></div>' +
      '<div class="caixa"><p class="nota"><b>Sobre as imagens</b><br>Sentinel-2 cloudless © EOX IT Services GmbH, dados Copernicus Sentinel modificados (2024), licença CC BY-NC-SA 4.0 — uso não comercial. Para uso comercial, a EOX exige licença própria.<br><br>Mapbox Satellite © Mapbox © Maxar — uso conforme os termos da Mapbox; somente online neste app.</p></div>' +
      '<p class="nota">Versão 1.0.0</p>');
    $('cfgSalvar').onclick = async () => {
      const k = ($('cfgKey').value || '').trim();
      if (!/^pk\.[A-Za-z0-9._-]+$/.test(k)) { aviso('A chave pública da Mapbox começa com "pk." — confira se colou inteira.', 6000); return; }
      mapboxKey = k;
      await DB.put('settings', { k: 'mapboxKey', v: k });
      fecharPainel();
      trocarFonte('mapbox');
      aviso('Chave salva. Mostrando Mapbox.');
    };
    $('cfgApagar').onclick = async () => {
      mapboxKey = ''; await DB.del('settings', 'mapboxKey');
      if (fonteAtual === 'mapbox') trocarFonte('eox', true);
      fecharPainel(); aviso('Chave removida.');
    };
  }

  /* ---------------- menu ---------------- */
  $('btnMenu').onclick = () => {
    sairModo();
    abrirPainel('Menu',
      '<div class="grade-menu">' +
      '<button class="btn claro" id="mAreas">🗺️ Áreas baixadas</button>' +
      '<button class="btn claro" id="mPontos">📌 Pontos marcados (exportar / importar)</button>' +
      '<button class="btn claro" id="mArm">💾 Armazenamento</button>' +
      '<button class="btn claro" id="mCfg">⚙️ Configurações (chave Mapbox)</button>' +
      '<button class="btn claro" id="mCentro">🎯 Voltar para Colniza</button>' +
      '</div>');
    $('mAreas').onclick = abrirAreas;
    $('mPontos').onclick = abrirListaPontos;
    $('mArm').onclick = abrirArmazenamento;
    $('mCfg').onclick = abrirConfiguracoes;
    $('mCentro').onclick = () => { fecharPainel(); map.setView(C.CENTRO, C.ZOOM_INICIAL); };
  };

  /* ---------------- início ---------------- */
  (async function iniciar() {
    try {
      const k = await DB.get('settings', 'mapboxKey');
      if (k && k.v) mapboxKey = k.v;
      const f = await DB.get('settings', 'fonte');
      trocarFonte(f && f.v === 'mapbox' && mapboxKey ? 'mapbox' : 'eox', true);
    } catch (e) {
      trocarFonte('eox', true);
      aviso('Não foi possível abrir o armazenamento local. No Safari, desative a Navegação Privada.', 8000);
    }
    desenharAreas();
    await migrarPontosAntigos().catch(() => {});
    desenharPontos();
  })();

  /* Traz (uma vez) os pontos da versão anterior do app, que usava o banco "mapa-campo". Não apaga nada do banco antigo. */
  async function migrarPontosAntigos() {
    const feito = await DB.get('settings', 'migrouV1');
    if (feito) return;
    if (indexedDB.databases) {
      const lista = await indexedDB.databases();
      if (!lista.some((d) => d.name === 'mapa-campo')) { await DB.put('settings', { k: 'migrouV1', v: Date.now() }); return; }
    }
    const velho = await new Promise((res) => {
      const r = indexedDB.open('mapa-campo');
      r.onupgradeneeded = () => { r.transaction.abort(); }; // não existia: não cria nada
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
    let n = 0, outros = 0;
    if (velho && velho.objectStoreNames.contains('items')) {
      const itens = await new Promise((res) => {
        const q = velho.transaction('items').objectStore('items').getAll();
        q.onsuccess = () => res(q.result || []); q.onerror = () => res([]);
      });
      for (const it of itens) {
        if (it.type !== 'pt') { outros++; continue; }
        const ll = it.ll && it.ll[0];
        if (!ll || typeof ll[0] !== 'number') continue;
        const id = 'v1-' + it.id;
        if (await DB.get('points', id)) continue;
        await DB.put('points', { id, tipo: 'outro', nome: String(it.name || 'Ponto').slice(0, 60), obs: String(it.note || '').slice(0, 300),
          lat: ll[0], lng: ll[1], prec: null, criadoEm: it.t || Date.now(), alteradoEm: Date.now() });
        n++;
      }
    }
    if (velho) velho.close();
    await DB.put('settings', { k: 'migrouV1', v: Date.now(), pontos: n, outros });
    if (n) aviso(num(n) + ' pontos da versão anterior foram trazidos ✅', 6000);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      const jaTinhaApp = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          nw && nw.addEventListener('statechange', () => {
            if (nw.state === 'activated' && jaTinhaApp) aviso('App atualizado. Feche e abra de novo para usar a versão nova.', 6000);
          });
        });
      }).catch(() => aviso('Não foi possível ativar o modo offline neste navegador.', 6000));
    });
  }
})();
