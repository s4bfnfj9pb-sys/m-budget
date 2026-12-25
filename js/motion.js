// Petites animations : elles montrent ce qui vient de changer après une action.
// Rien ne bouge quand on ouvre un écran déjà à jour, ni si « Réduire les animations » est activé.
import { euro } from './utils.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const DELAY = 180; // le temps que la feuille de saisie se referme
const TIME = 380;

let last = null; // dernier écran affiché

/** Barres de l'écran, avec un nom stable (une enveloppe peut changer de place). */
function bars() {
  const out = new Map();
  document.querySelectorAll('#header .stack-bar i, #view .progress i').forEach((el, i) => {
    const owner = el.closest('[data-env], [data-goal]');
    out.set(owner ? owner.dataset.env || owner.dataset.goal : `n${i}${el.closest('#header') ? 'h' : ''}`, el);
  });
  return out;
}

function envelopes() {
  return new Map([...document.querySelectorAll('#view .env-body')].map((el) => [el.dataset.env, el]));
}

/** À appeler après chaque rendu, avec l'onglet, le mois et le reste disponible affichés. */
export function showChanges(tab, ym, remaining) {
  const now = {
    tab, ym, remaining,
    bars: new Map([...bars()].map(([k, el]) => [k, el.style.width])),
    envs: new Map([...envelopes()].map(([k, el]) => [k, el.querySelector('.env-left').textContent])),
  };
  const was = last;
  last = now;
  if (!was || was.ym !== ym || calm.matches) return;

  if (was.remaining !== remaining) countTo(document.querySelector('.summary-value'), was.remaining, remaining);
  if (was.tab !== tab) return;
  for (const [k, el] of bars()) {
    const from = was.bars.get(k);
    if (from && from !== el.style.width) {
      el.animate([{ width: from }, { width: el.style.width }], { duration: TIME, delay: DELAY, easing: EASE, fill: 'backwards' });
    }
  }
  // L'enveloppe dont le reste vient de changer fait une petite pulsation.
  for (const [k, el] of envelopes()) {
    if (was.envs.has(k) && was.envs.get(k) !== now.envs.get(k)) pulse(el.closest('.env'), 1.04);
  }
}

/** Petite pulsation de réussite. */
export function pulse(el, scale = 1.18) {
  if (!el || calm.matches) return;
  el.animate([{ transform: 'none' }, { transform: `scale(${scale})` }, { transform: 'none' }], { duration: 340, delay: DELAY, easing: 'ease-out' });
}

/** Le montant défile de l'ancien au nouveau. */
function countTo(el, from, to) {
  const t0 = performance.now() + DELAY;
  el.textContent = euro(from);
  const step = (t) => {
    if (!el.isConnected) return;
    const k = Math.min(1, Math.max(0, (t - t0) / TIME));
    el.textContent = euro(k === 1 ? to : from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
