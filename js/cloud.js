// Synchronisation avec l'espace privé du compte Claude, quand l'app est ouverte depuis claude.ai.
// Ailleurs (ordinateur, autre hébergement), l'app reste 100 % locale et ce module ne fait rien.
//
// Rangement : data/users/<id>/core      → réglages, catégories, objectifs, séries, statut « payée »
//             data/users/<id>/exp-AAAA  → dépenses variables d'une année
// (un document est limité à 256 Ko : on découpe les dépenses par année).

let db = null;
let base = null;           // collection privée de l'utilisateur
let ready = false;         // true une fois les données distantes lues
const written = new Map(); // id de document → JSON déjà envoyé
let pending = null;
let timer = null;
let chain = Promise.resolve();
let statusFn = () => {};

export const isCloud = () => !!base;
export const onStatus = (fn) => { statusFn = fn; };

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

/**
 * Se connecte au stockage Claude s'il est disponible.
 * Renvoie { mode: 'local' } ou { mode: 'cloud', data } (data = null si rien n'est encore enregistré).
 */
export async function connect() {
  if (!window.claude?.use) return { mode: 'local' };
  try {
    const [d, user] = await withTimeout(Promise.all([window.claude.use('db'), window.claude.use('user')]), 12000) || [];
    const id = user ? await user.id() : null;
    if (!d || !id) return { mode: 'local' };
    db = d;
    base = db.collection(`data/users/${id}`);
    const snap = await withTimeout(base.get(), 12000);
    if (!snap) { statusFn('offline'); return { mode: 'local', reason: 'timeout' }; }
    ready = true;
    if (snap.empty) return { mode: 'cloud', data: null };
    const docs = Object.fromEntries(snap.docs.map((s) => [s.id, s.data()]));
    for (const [k, v] of Object.entries(docs)) written.set(k, JSON.stringify(v));
    const core = docs.core;
    if (!core) return { mode: 'cloud', data: null };
    const expenses = Object.entries(docs)
      .filter(([k]) => k.startsWith('exp-'))
      .flatMap(([, v]) => (Array.isArray(v.items) ? v.items : []));
    statusFn('ok');
    return { mode: 'cloud', data: { ...core, expenses } };
  } catch (e) {
    console.warn('Stockage Claude indisponible', e);
    base = null;
    return { mode: 'local' };
  }
}

/** Découpe l'état en documents. */
function split(state) {
  const { expenses, ...core } = state;
  const docs = { core };
  for (const e of expenses) {
    const k = `exp-${e.date.slice(0, 4)}`;
    (docs[k] ||= { items: [] }).items.push(e);
  }
  // Une année vidée doit être réécrite vide.
  for (const k of written.keys()) if (k.startsWith('exp-') && !docs[k]) docs[k] = { items: [] };
  return docs;
}

/** Après chargement : mémorise l'état tel qu'il est déjà enregistré, pour ne pas le renvoyer. */
export function markSynced(state) {
  for (const [k, body] of Object.entries(split(state))) written.set(k, JSON.stringify(body));
}

/** Dans une page intégrée (claude.ai), laisse un court délai à l'environnement pour s'annoncer. */
export async function waitForClaude() {
  if (window.claude?.use || window.top === window) return !!window.claude?.use;
  for (let i = 0; i < 20 && !window.claude?.use; i++) await new Promise((r) => setTimeout(r, 100));
  return !!window.claude?.use;
}

/** Programme l'envoi de l'état (regroupé, un seul envoi à la fois, uniquement ce qui a changé). */
export function schedule(state) {
  if (!base || !ready) return;
  pending = state;
  statusFn('saving');
  clearTimeout(timer);
  timer = setTimeout(flush, 700);
}

function flush() {
  const state = pending;
  pending = null;
  if (!state) return;
  chain = chain.then(async () => {
    try {
      for (const [k, body] of Object.entries(split(state))) {
        const json = JSON.stringify(body);
        if (written.get(k) === json) continue;
        await writeDoc(k, body);
        written.set(k, json);
      }
      if (!pending) statusFn('ok');
    } catch (e) {
      console.warn('Échec de la sauvegarde distante', e);
      statusFn(e?.code === 'quota_exceeded' ? 'full' : 'error');
    }
  });
}

async function writeDoc(k, body) {
  try {
    await base.doc(k).set(body);
  } catch (e) {
    if (e?.code !== 'unavailable') throw e;
    await new Promise((r) => setTimeout(r, 800 + Math.random() * 800));
    await base.doc(k).set(body);
  }
}

/** Enregistrement d'un fichier : via Claude si disponible, sinon téléchargement classique. */
export async function saveFile(filename, text) {
  const dl = window.claude?.use ? await withTimeout(window.claude.use('downloads'), 5000) : null;
  if (dl) {
    await dl.save({ filename, data: text });
    return;
  }
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
