/* Fontes de imagem e regras de uso. Compartilhado entre a página e o Service Worker. */
(function (global) {
  const EOX_LAYER = 's2cloudless-2024_3857';
  const EOX_BASE = 'https://tiles.maps.eox.at/wmts/1.0.0/' + EOX_LAYER + '/default/g/';

  const SOURCES = {
    eox: {
      id: 'eox',
      nome: 'Sentinel-2 (EOX) — sem chave, baixa resolução',
      curto: 'Sentinel-2',
      url: EOX_BASE + '{z}/{y}/{x}.jpg',
      maxNativeZoom: 14,       // ~10 m por pixel: acima disso não ganha detalhe
      podeBaixar: true,
      kbPorBloco: 18,          // estimativa inicial; o app ajusta com a média real
      atribuicao:
        '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> ' +
        'by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> ' +
        '(Contains modified Copernicus Sentinel data 2024)'
    },
    mapbox: {
      id: 'mapbox',
      nome: 'Mapbox Satellite — precisa de chave, alta resolução (só online)',
      curto: 'Mapbox',
      url: 'https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token={token}',
      maxNativeZoom: 19,
      podeBaixar: false,       // termos da Mapbox: cache offline só pelos SDKs móveis oficiais
      atribuicao:
        '<a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">© Mapbox</a> ' +
        '<a href="https://www.maxar.com/" target="_blank" rel="noopener">© Maxar</a> ' +
        '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> ' +
        '<a href="https://apps.mapbox.com/feedback/" target="_blank" rel="noopener"><b>Melhore este mapa</b></a>'
    }
  };

  function tileUrl(sourceId, z, x, y) {
    return SOURCES[sourceId].url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }

  // Reconhece a URL de um bloco da EOX e devolve a chave usada no IndexedDB
  const RE_EOX = /^https:\/\/tiles\.maps\.eox\.at\/wmts\/1\.0\.0\/([^/]+)\/default\/g\/(\d+)\/(\d+)\/(\d+)\.jpg/;
  function parseOfflineTileUrl(u) {
    const m = RE_EOX.exec(u);
    if (!m || m[1] !== EOX_LAYER) return null;
    const z = +m[2], y = +m[3], x = +m[4];
    return { source: 'eox', z, x, y, key: 'eox/' + z + '/' + x + '/' + y };
  }

  global.MAPA_CONFIG = { SOURCES, tileUrl, parseOfflineTileUrl, CENTRO: [-9.46, -59.22], ZOOM_INICIAL: 11 };
})(typeof self !== 'undefined' ? self : window);
