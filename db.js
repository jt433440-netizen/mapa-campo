/* Banco local (IndexedDB) — usado pela página e pelo Service Worker. */
(function (global) {
  const DB_NAME = 'mapa-campo-v2';
  const DB_VERSION = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        // Blocos de imagem: chave "fonte/z/x/y"
        if (!db.objectStoreNames.contains('tiles')) db.createObjectStore('tiles', { keyPath: 'key' });
        // Áreas baixadas
        if (!db.objectStoreNames.contains('areas')) db.createObjectStore('areas', { keyPath: 'id' });
        // Pontos marcados
        if (!db.objectStoreNames.contains('points')) db.createObjectStore('points', { keyPath: 'id' });
        // Configurações (chave Mapbox etc.)
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'k' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  function reqP(req) {
    return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  }
  function txDone(tx) {
    return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  }

  async function get(store, key) {
    const db = await open();
    return reqP(db.transaction(store).objectStore(store).get(key));
  }
  async function put(store, value) {
    const db = await open();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    return txDone(tx);
  }
  async function del(store, key) {
    const db = await open();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    return txDone(tx);
  }
  async function all(store) {
    const db = await open();
    return reqP(db.transaction(store).objectStore(store).getAll());
  }

  /* Salva um bloco, registrando a área dona. Blocos compartilhados entre áreas são guardados uma vez só. */
  async function putTile(key, blob, areaId) {
    const db = await open();
    const tx = db.transaction('tiles', 'readwrite');
    const st = tx.objectStore('tiles');
    const cur = await reqP(st.get(key));
    if (cur) {
      if (!cur.areas.includes(areaId)) cur.areas.push(areaId);
      cur.blob = blob; cur.size = blob.size;
      st.put(cur);
    } else {
      st.put({ key, blob, size: blob.size, areas: [areaId] });
    }
    await txDone(tx);
    return !cur;
  }

  /* Marca um bloco já existente como pertencente também a esta área (sem baixar de novo). */
  async function claimTile(key, areaId) {
    const db = await open();
    const tx = db.transaction('tiles', 'readwrite');
    const st = tx.objectStore('tiles');
    const cur = await reqP(st.get(key));
    if (cur && !cur.areas.includes(areaId)) { cur.areas.push(areaId); st.put(cur); }
    await txDone(tx);
    return cur ? cur.size : -1;
  }

  /* Remove a área e apaga os blocos que só ela usava. */
  async function deleteArea(areaId) {
    const db = await open();
    const tx = db.transaction(['tiles', 'areas'], 'readwrite');
    const st = tx.objectStore('tiles');
    const cursorReq = st.openCursor();
    cursorReq.onsuccess = () => {
      const c = cursorReq.result;
      if (!c) return;
      const v = c.value;
      const i = v.areas.indexOf(areaId);
      if (i >= 0) {
        v.areas.splice(i, 1);
        if (v.areas.length === 0) c.delete(); else c.update(v);
      }
      c.continue();
    };
    tx.objectStore('areas').delete(areaId);
    return txDone(tx);
  }

  async function tileStats() {
    const db = await open();
    const tx = db.transaction('tiles');
    const st = tx.objectStore('tiles');
    let count = 0, bytes = 0;
    await new Promise((res, rej) => {
      const r = st.openCursor();
      r.onsuccess = () => { const c = r.result; if (!c) return res(); count++; bytes += c.value.size || 0; c.continue(); };
      r.onerror = () => rej(r.error);
    });
    return { count, bytes };
  }

  global.MapaDB = { open, get, put, del, all, putTile, claimTile, deleteArea, tileStats };
})(typeof self !== 'undefined' ? self : window);
