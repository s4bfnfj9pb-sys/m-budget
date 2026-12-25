// État de l'application, persistance locale et règles de calcul.
//
// Modèle :
// - `series` : revenus, dépenses fixes et versements d'épargne. Une série
//   récurrente n'est stockée qu'une fois ; ses occurrences mensuelles sont
//   calculées à la volée (rien n'est dupliqué). Une série ponctuelle a
//   start === end. Les écarts d'un mois précis vont dans `overrides[ym]`.
// - `paid` : statut « Payée » par série ET par mois (clé `${id}|${ym}`).
// - `expenses` : dépenses variables, une ligne par dépense.
// - `goals` : comptes / objectifs d'épargne.
// - `invoices` : factures jointes à une dépense fixe, par série ET par mois
//   (clé `${id}|${ym}` → [{ id, name, type, size, added }]). Le contenu des
//   fichiers est rangé à part, dans IndexedDB (voir files.js).

import { addMonths, clampDay, currentYM, uid, sum } from './utils.js';

const KEY = 'budget-mensuel-v1';

export const KINDS = ['income', 'fixed', 'savings'];

const DEFAULT_CATEGORIES = {
  fixed: [
    { id: 'f-logement', name: 'Logement', emoji: '🏠', color: '#3b82f6' },
    { id: 'f-energie', name: 'Énergie', emoji: '⚡', color: '#f59e0b' },
    { id: 'f-telecom', name: 'Internet & tél.', emoji: '📱', color: '#06b6d4' },
    { id: 'f-assurance', name: 'Assurances', emoji: '🛡️', color: '#6366f1' },
    { id: 'f-abos', name: 'Abonnements', emoji: '📺', color: '#ec4899' },
    { id: 'f-credit', name: 'Crédit', emoji: '🏦', color: '#64748b' },
    { id: 'f-transport', name: 'Transport', emoji: '🚆', color: '#14b8a6' },
    { id: 'f-autre', name: 'Autre', emoji: '📦', color: '#94a3b8' },
  ],
  variable: [
    { id: 'v-courses', name: 'Courses', emoji: '🛒', color: '#22c55e' },
    { id: 'v-resto', name: 'Restaurant', emoji: '🍽️', color: '#f97316' },
    { id: 'v-transport', name: 'Transport', emoji: '🚗', color: '#0ea5e9' },
    { id: 'v-loisirs', name: 'Loisirs', emoji: '🎉', color: '#a855f7' },
    { id: 'v-sante', name: 'Santé', emoji: '💊', color: '#ef4444' },
    { id: 'v-vetements', name: 'Vêtements', emoji: '👕', color: '#ec4899' },
    { id: 'v-maison', name: 'Maison', emoji: '🛋️', color: '#eab308' },
    { id: 'v-cadeaux', name: 'Cadeaux', emoji: '🎁', color: '#f43f5e' },
    { id: 'v-autre', name: 'Autre', emoji: '📦', color: '#94a3b8' },
  ],
};

const FALLBACK_CAT = { id: '_none', name: 'Sans catégorie', emoji: '❔', color: '#94a3b8' };

function defaultState() {
  return {
    version: 1,
    settings: { theme: 'light', sampleData: false, initialized: false },
    categories: structuredClone(DEFAULT_CATEGORIES),
    goals: [],
    series: [],
    paid: {},
    invoices: {},
    expenses: [],
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    return normalize(JSON.parse(raw));
  } catch (e) {
    console.warn('Données illisibles, réinitialisation', e);
    return defaultState();
  }
}

/** Complète un état importé/ancien avec les champs manquants. */
function normalize(data) {
  const base = defaultState();
  if (!data || typeof data !== 'object') throw new Error('Format invalide');
  return {
    ...base,
    ...data,
    settings: { ...base.settings, ...(data.settings || {}) },
    categories: {
      fixed: Array.isArray(data.categories?.fixed) ? data.categories.fixed : base.categories.fixed,
      variable: Array.isArray(data.categories?.variable) ? data.categories.variable : base.categories.variable,
    },
    goals: Array.isArray(data.goals) ? data.goals : [],
    series: Array.isArray(data.series) ? data.series.map((s) => ({ overrides: {}, ...s })) : [],
    paid: data.paid && typeof data.paid === 'object' ? data.paid : {},
    invoices: data.invoices && typeof data.invoices === 'object' && !Array.isArray(data.invoices) ? data.invoices : {},
    expenses: Array.isArray(data.expenses) ? data.expenses : [],
  };
}

function writeLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* stockage local indisponible */ }
}

let persistHook = null;
/** Branche une sauvegarde supplémentaire (ex. synchronisation avec le compte Claude). */
export const setPersistHook = (fn) => { persistHook = fn; };

function save() {
  writeLocal();
  persistHook?.(state);
  listeners.forEach((fn) => fn());
}

/** Remplace l'état par des données venues du stockage distant, sans les renvoyer. */
export function replaceState(data) {
  state = normalize(data);
  writeLocal();
  listeners.forEach((fn) => fn());
}

export const getState = () => state;
export const subscribe = (fn) => listeners.add(fn);

export function update(mutator) {
  mutator(state);
  save();
}

/** Exécute une suppression et renvoie la fonction qui remet les données comme avant. */
export function undoable(remove) {
  const before = JSON.stringify(state);
  remove();
  return () => { state = normalize(JSON.parse(before)); save(); };
}

// ---------- Paramètres ----------
export function setSetting(key, value) {
  update((s) => { s.settings[key] = value; });
}

// ---------- Catégories ----------
export function getCategory(group, id) {
  return state.categories[group].find((c) => c.id === id) || FALLBACK_CAT;
}
export function saveCategory(group, cat) {
  const c = { ...cat, id: cat.id || uid() };
  update((s) => {
    const list = s.categories[group];
    const i = list.findIndex((x) => x.id === c.id);
    if (i >= 0) list[i] = c; else list.push(c);
  });
  return c;
}

// ---------- Enveloppes (budget mensuel des catégories variables) ----------
// Le budget d'une enveloppe a un historique : chaque changement « ce mois et les suivants »
// ajoute une étape { from: 'AAAA-MM', amount }, les mois d'avant gardent l'ancien montant.
// « Ce mois seulement » est rangé dans `budgets[ym]`.
export function envelopeBudget(cat, ym) {
  if (cat.budgets && Object.prototype.hasOwnProperty.call(cat.budgets, ym)) return cat.budgets[ym];
  let amount = 0;
  for (const h of cat.budgetHistory || []) if (h.from <= ym) amount = h.amount;
  return amount;
}

export function setEnvelopeBudget(id, ym, amount, scope) {
  update((s) => {
    const c = s.categories.variable.find((x) => x.id === id);
    if (!c) return;
    c.budgets ||= {};
    if (scope === 'one') { c.budgets[ym] = amount; return; }
    c.budgetHistory = (c.budgetHistory || []).filter((h) => h.from < ym);
    c.budgetHistory.push({ from: ym, amount });
    for (const m of Object.keys(c.budgets)) if (m >= ym) delete c.budgets[m];
  });
}

/** Enveloppes du mois : budget, dépensé, reste. Les dépenses d'une catégorie supprimée sont regroupées. */
export function envelopes(ym) {
  const list = expensesOf(ym);
  const spentBy = {};
  for (const e of list) spentBy[e.categoryId] = (spentBy[e.categoryId] || 0) + e.amount;
  const out = state.categories.variable.map((c) => {
    const budget = envelopeBudget(c, ym);
    const spent = Math.round((spentBy[c.id] || 0) * 100) / 100;
    delete spentBy[c.id];
    return { ...c, budget, spent, left: Math.round((budget - spent) * 100) / 100 };
  });
  const orphan = Object.values(spentBy).reduce((t, v) => t + v, 0);
  if (orphan > 0) out.push({ ...FALLBACK_CAT, budget: 0, spent: orphan, left: -orphan, orphan: true });
  return out;
}
export function deleteCategory(group, id) {
  update((s) => { s.categories[group] = s.categories[group].filter((c) => c.id !== id); });
}

// ---------- Objectifs d'épargne ----------
export function getGoal(id) {
  return state.goals.find((g) => g.id === id) || { id: '_none', name: 'Épargne', emoji: '🐷', color: '#8b5cf6', target: 0 };
}
export function saveGoal(goal) {
  const g = { ...goal, id: goal.id || uid() };
  update((s) => {
    const i = s.goals.findIndex((x) => x.id === g.id);
    if (i >= 0) s.goals[i] = g; else s.goals.push(g);
  });
  return g;
}
export function deleteGoal(id) {
  update((s) => { s.goals = s.goals.filter((g) => g.id !== id); });
}

// ---------- Séries (revenus, fixes, épargne) ----------
const isActive = (s, ym) => s.start <= ym && (!s.end || s.end >= ym);

/** Occurrences d'un type pour un mois, triées par jour. */
export function occurrences(kind, ym) {
  return state.series
    .filter((s) => s.kind === kind && isActive(s, ym))
    .map((s) => {
      const o = s.overrides?.[ym] || {};
      if (o.deleted) return null;
      const occ = { ...s, ...o, seriesId: s.id, ym };
      delete occ.overrides;
      occ.day = clampDay(ym, occ.day || 1);
      occ.paid = !!state.paid[`${s.id}|${ym}`];
      occ.overridden = Object.keys(o).length > 0;
      return occ;
    })
    .filter(Boolean)
    .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
}

/** Crée une série. Récurrente → démarre au mois `ym` sans fin ; sinon ce mois seulement. */
export function addSeries(kind, ym, data, recurring) {
  const s = {
    id: uid(), kind, ...data,
    recurring: !!recurring,
    start: ym,
    end: recurring ? null : ym,
    overrides: {},
  };
  update((st) => { st.series.push(s); });
  return s;
}

const FIELDS = ['name', 'amount', 'day', 'emoji', 'categoryId', 'goalId'];

/**
 * Modifie une occurrence.
 * scope 'one'    → ce mois seulement (override)
 * scope 'future' → ce mois et les suivants (la série est coupée en deux,
 *                  les mois précédents restent intacts)
 * `recurring` (optionnel) permet d'arrêter/relancer la répétition à partir de ce mois.
 */
export function editSeries(id, ym, changes, scope, recurring) {
  update((st) => {
    const s = st.series.find((x) => x.id === id);
    if (!s) return;
    const clean = Object.fromEntries(Object.entries(changes).filter(([k]) => FIELDS.includes(k)));

    if (!s.recurring || (scope === 'future' && s.start === ym)) {
      // Série ponctuelle, ou on modifie depuis son premier mois : on modifie la base.
      Object.assign(s, clean);
      for (const [m, o] of Object.entries(s.overrides)) {
        if (m >= ym) Object.keys(clean).forEach((k) => delete o[k]);
        if (!Object.keys(o).length) delete s.overrides[m];
      }
      if (recurring !== undefined) applyRecurring(s, ym, recurring);
      return;
    }

    if (scope === 'one') {
      s.overrides[ym] = { ...(s.overrides[ym] || {}), ...clean };
      return;
    }

    // scope 'future' : on termine la série le mois d'avant et on en crée une nouvelle.
    const next = { ...s, ...clean, id: uid(), start: ym, overrides: {} };
    for (const [m, o] of Object.entries(s.overrides)) {
      if (m >= ym) {
        const rest = { ...o };
        Object.keys(clean).forEach((k) => delete rest[k]);
        if (Object.keys(rest).length) next.overrides[m] = rest;
        delete s.overrides[m];
      }
    }
    // Le statut « payée » des mois suivants suit la nouvelle série.
    for (const key of Object.keys(st.paid)) {
      const [sid, m] = key.split('|');
      if (sid === s.id && m >= ym) { st.paid[`${next.id}|${m}`] = st.paid[key]; delete st.paid[key]; }
    }
    // Les factures aussi.
    for (const key of Object.keys(st.invoices)) {
      const [sid, m] = key.split('|');
      if (sid === s.id && m >= ym) { st.invoices[`${next.id}|${m}`] = st.invoices[key]; delete st.invoices[key]; }
    }
    s.end = addMonths(ym, -1);
    if (recurring !== undefined) applyRecurring(next, ym, recurring);
    st.series.push(next);
  });
}

function applyRecurring(s, ym, recurring) {
  s.recurring = recurring;
  s.end = recurring ? null : ym;
  if (!recurring) {
    for (const m of Object.keys(s.overrides)) if (m > ym) delete s.overrides[m];
  }
}

/** Supprime une occurrence : ce mois seulement, ou ce mois et les suivants. */
export function deleteSeries(id, ym, scope) {
  update((st) => {
    const s = st.series.find((x) => x.id === id);
    if (!s) return;
    if (scope === 'one' && s.recurring) {
      s.overrides[ym] = { deleted: true };
      delete st.paid[`${id}|${ym}`];
      delete st.invoices[`${id}|${ym}`];
      return;
    }
    const dropPaid = (from) => {
      for (const map of [st.paid, st.invoices]) {
        for (const key of Object.keys(map)) {
          const [sid, m] = key.split('|');
          if (sid === id && m >= from) delete map[key];
        }
      }
    };
    if (s.start >= ym) {
      st.series = st.series.filter((x) => x.id !== id);
      dropPaid('0000-00');
    } else {
      s.end = addMonths(ym, -1);
      for (const m of Object.keys(s.overrides)) if (m >= ym) delete s.overrides[m];
      dropPaid(ym);
    }
  });
}

// ---------- Factures jointes ----------
export const invoicesOf = (id, ym) => state.invoices[`${id}|${ym}`] || [];

export function addInvoice(id, ym, meta) {
  update((st) => {
    const k = `${id}|${ym}`;
    st.invoices[k] = [...(st.invoices[k] || []), meta];
  });
}

export function removeInvoice(id, ym, fileId) {
  update((st) => {
    const k = `${id}|${ym}`;
    const list = (st.invoices[k] || []).filter((f) => f.id !== fileId);
    if (list.length) st.invoices[k] = list; else delete st.invoices[k];
  });
}

/** Identifiants de tous les fichiers encore utilisés. */
export const usedFileIds = () => Object.values(state.invoices).flat().map((f) => f.id);

export function togglePaid(id, ym) {
  update((st) => {
    const k = `${id}|${ym}`;
    if (st.paid[k]) delete st.paid[k]; else st.paid[k] = true;
  });
}

// ---------- Dépenses variables ----------
export const expensesOf = (ym) => state.expenses
  .filter((e) => e.date.startsWith(ym))
  .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));

export function saveExpense(e) {
  update((st) => {
    const i = st.expenses.findIndex((x) => x.id === e.id);
    if (i >= 0) st.expenses[i] = e;
    else st.expenses.push({ ...e, id: uid(), created: Date.now() });
  });
}
export function deleteExpense(id) {
  update((st) => { st.expenses = st.expenses.filter((e) => e.id !== id); });
}

// ---------- Calculs ----------
export function monthTotals(ym) {
  const income = sum(occurrences('income', ym));
  const fixedList = occurrences('fixed', ym);
  const fixed = sum(fixedList);
  const fixedPaid = sum(fixedList.filter((f) => f.paid));
  // Enveloppes : pour le mois en cours et à venir, l'argent mis dans une enveloppe est réservé
  // (on compte le plus grand de budget / dépensé). Un mois terminé compte ce qui a vraiment été dépensé.
  const env = envelopes(ym);
  const variableSpent = sum(env, 'spent');
  const variableBudget = sum(env, 'budget');
  const reserved = env.reduce((t, e) => t + Math.max(e.budget, e.spent), 0);
  const variable = ym < currentYM() ? variableSpent : reserved;
  const savings = sum(occurrences('savings', ym));
  const expenses = fixed + variable;
  return {
    income, fixed, fixedPaid, variable, variableSpent, variableBudget, savings, expenses,
    remaining: income - fixed - variable - savings,
  };
}

/** Premier mois contenant des données (pour les cumuls). */
export function firstMonth() {
  const months = [
    ...state.series.map((s) => s.start),
    ...state.expenses.map((e) => e.date.slice(0, 7)),
  ];
  return months.length ? months.sort()[0] : currentYM();
}

/** Épargne cumulée jusqu'au mois `ym` inclus, au total et par objectif. */
export function savingsCumul(ym) {
  const byGoal = {};
  let total = 0;
  for (let m = firstMonth(); m <= ym; m = addMonths(m, 1)) {
    for (const o of occurrences('savings', m)) {
      byGoal[o.goalId] = (byGoal[o.goalId] || 0) + o.amount;
      total += o.amount;
    }
  }
  return { total, byGoal };
}

// ---------- Données d'exemple / import / export ----------
export function removeSample() {
  update((st) => {
    const ids = new Set(st.series.filter((s) => s.sample).map((s) => s.id));
    st.series = st.series.filter((s) => !s.sample);
    st.expenses = st.expenses.filter((e) => !e.sample);
    st.goals = st.goals.filter((g) => !g.sample);
    for (const c of st.categories.variable) {
      if (c.sampleBudget) { delete c.budgetHistory; delete c.budgets; delete c.sampleBudget; }
    }
    for (const map of [st.paid, st.invoices]) {
      for (const k of Object.keys(map)) if (ids.has(k.split('|')[0])) delete map[k];
    }
    st.settings.sampleData = false;
  });
}

/** Sauvegarde complète. `files` : contenu des factures ({ id: dataURL }), facultatif. */
export function exportData(files) {
  const out = { app: 'budget-mensuel', exportedAt: new Date().toISOString(), ...state };
  if (files && Object.keys(files).length) out.files = files;
  return JSON.stringify(out, null, 2);
}

/** Lit un fichier de sauvegarde (texte JSON) et vérifie qu'il vient bien de l'app. */
export function parseBackup(json) {
  let data;
  try { data = JSON.parse(json); } catch (e) { throw new Error("Ce fichier n’est pas une sauvegarde de l’app."); }
  if (!data || !Array.isArray(data.series) || !Array.isArray(data.expenses)) {
    throw new Error("Ce fichier ne ressemble pas à une sauvegarde de l’app.");
  }
  return data;
}

export function importData(json) {
  const data = typeof json === 'string' ? parseBackup(json) : json;
  delete data.app; delete data.exportedAt; delete data.files;
  state = normalize(data);
  state.settings.initialized = true;
  save();
}

/**
 * Efface tout ce qui précède le mois `ym` (exclu) : dépenses, versements, statuts « payée »,
 * factures et exceptions des mois d'avant. Les éléments récurrents encore en cours sont gardés
 * à partir de `ym` ; les objectifs, catégories et réglages ne bougent pas.
 */
export function purgeBefore(ym) {
  update((st) => {
    st.series = st.series.filter((x) => !(x.end && x.end < ym));
    for (const x of st.series) {
      if (x.start < ym) x.start = ym;
      for (const m of Object.keys(x.overrides || {})) if (m < ym) delete x.overrides[m];
    }
    st.expenses = st.expenses.filter((e) => e.date.slice(0, 7) >= ym);
    for (const map of [st.paid, st.invoices]) {
      for (const k of Object.keys(map)) if (k.split('|')[1] < ym) delete map[k];
    }
    for (const c of st.categories.variable) {
      if (c.budgets) for (const m of Object.keys(c.budgets)) if (m < ym) delete c.budgets[m];
      if (c.budgetHistory?.length) {
        const before = c.budgetHistory.filter((h) => h.from < ym);
        const after = c.budgetHistory.filter((h) => h.from >= ym);
        if (before.length && !after.some((h) => h.from === ym)) after.unshift({ from: ym, amount: before[before.length - 1].amount });
        c.budgetHistory = after.sort((x, y) => x.from.localeCompare(y.from));
      }
    }
  });
}

/** Ce que purgeBefore(ym) supprimerait (pour le message de confirmation). */
export function purgePreview(ym) {
  return {
    expenses: state.expenses.filter((e) => e.date.slice(0, 7) < ym).length,
    series: state.series.filter((x) => x.start < ym).length,
    invoices: Object.entries(state.invoices).filter(([k]) => k.split('|')[1] < ym).reduce((t, [, l]) => t + l.length, 0),
  };
}

export function resetAll() {
  const theme = state.settings.theme;
  state = defaultState();
  state.settings.initialized = true;
  state.settings.theme = theme;
  save();
}
