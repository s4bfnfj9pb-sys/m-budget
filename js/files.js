// Pièces jointes (factures) : les fichiers sont rangés dans IndexedDB, sur l'appareil.
// L'état de l'app (`state.invoices`) ne garde que leur description ; le contenu est ici.

const DB_NAME = 'mybudget-files';
const STORE = 'files';
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const st = t.objectStore(STORE);
    let result;
    const r = fn(st);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Stockage interrompu'));
  });
}

export const putFile = (id, blob) => tx('readwrite', (st) => st.put(blob, id));
export const getFile = (id) => tx('readonly', (st) => st.get(id));
export const deleteFile = (id) => tx('readwrite', (st) => st.delete(id));
export const allIds = () => tx('readonly', (st) => st.getAllKeys());

// Fichiers en cours d'ajout : jamais supprimés par le ménage, même s'ils ne sont pas encore référencés.
export const inProgress = new Set();

/** Supprime les fichiers qui ne sont plus référencés. */
export async function removeUnused(usedIds) {
  const used = new Set([...usedIds, ...inProgress]);
  const ids = await allIds();
  await Promise.all(ids.filter((id) => !used.has(id)).map(deleteFile));
}

/** Demande au navigateur de ne pas effacer le stockage de l'app (best effort). */
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch (e) { /* ignoré */ }
}

/**
 * Réduit une photo trop grande (les photos d'iPhone pèsent plusieurs Mo) :
 * 2000 px max, JPEG. Les PDF et petits fichiers sont gardés tels quels.
 */
export async function shrinkImage(file) {
  if (!file.type.startsWith('image/') || file.size < 400 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  } catch (e) {
    return file;
  }
}

export const blobToDataURL = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function dataURLToBlob(url) {
  const res = await fetch(url);
  return res.blob();
}
