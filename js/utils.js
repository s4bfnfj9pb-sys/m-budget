// Petits utilitaires partagés : dates, montants, échappement HTML.

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
  'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const pad = (n) => String(n).padStart(2, '0');

/** Mois au format 'AAAA-MM' */
export const ymOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
export const currentYM = () => ymOf(new Date());
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function addMonths(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return ymOf(d);
}

export function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Jour du mois borné à la longueur du mois (ex. 31 → 28 en février). */
export const clampDay = (ym, day) => Math.min(Math.max(1, day), daysInMonth(ym));

export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
export function monthShort(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`;
}

export function dayLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = todayISO();
  const yest = new Date(); yest.setDate(yest.getDate() - 1);
  if (iso === today) return "Aujourd'hui";
  if (iso === `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`) return 'Hier';
  const s = `${DAYS[date.getDay()]} ${d} ${MONTHS[m - 1].toLowerCase()}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const isoDate = (ym, day) => `${ym}-${pad(clampDay(ym, day))}`;

const fmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmt0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
/** Formate un montant en euros. `short` arrondit à l'euro. */
export const euro = (n, short = false) => (short ? fmt0 : fmt).format(n || 0);

/** Lit un montant saisi en français ("12,50", "1 200") → nombre ou NaN. */
export function parseAmount(str) {
  if (typeof str === 'number') return str;
  const clean = String(str || '').replace(/[\s €]/g, '').replace(',', '.');
  if (!clean) return NaN;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const sum = (arr, key = 'amount') => arr.reduce((t, x) => t + (Number(x[key]) || 0), 0);

/** Préférences d'affichage (onglet, période) : le stockage local peut être indisponible. */
export function prefGet(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch (e) { return fallback; }
}
export function prefSet(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* ignoré */ }
}
