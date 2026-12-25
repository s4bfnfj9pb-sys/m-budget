// Composants d'interface réutilisables : feuille modale, choix, toast, sélecteurs.
import { esc } from './utils.js';
import { icon } from './icons.js';
import * as store from './store.js';

const root = () => document.getElementById('sheet-root');

/**
 * Ouvre une feuille modale qui monte du bas de l'écran.
 * `render(body, close)` remplit le contenu. Renvoie la fonction de fermeture.
 */
export function openSheet({ title, render, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
      <div class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Fermer">${icon('close')}</button>
      </div>
      <div class="sheet-body"></div>
    </div>`;
  root().appendChild(wrap);
  const prevFocus = document.activeElement;
  let closed = false;
  let dirty = false; // saisie en cours : toucher à côté ne doit pas la perdre
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.add('closing');
    lockBehind();
    // L'écran a pu être redessiné entre-temps : on retrouve alors le bouton par son id.
    (prevFocus?.isConnected ? prevFocus : document.getElementById(prevFocus?.id))?.focus({ preventScroll: true });
    setTimeout(() => wrap.remove(), 200);
    onClose?.();
  };
  wrap.addEventListener('click', (e) => {
    if ((e.target === wrap && !dirty) || e.target.closest('[data-close]')) close();
  });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  wrap.addEventListener('input', () => { dirty = true; });
  lockBehind();
  wrap.querySelector('.sheet').focus({ preventScroll: true });
  render(wrap.querySelector('.sheet-body'), close);
  requestAnimationFrame(() => wrap.classList.add('open'));
  return close;
}

/** Seule la feuille du dessus répond au clavier et à VoiceOver. */
function lockBehind() {
  const sheets = [...root().querySelectorAll('.sheet-backdrop:not(.closing)')];
  sheets.forEach((s, i) => { s.inert = i < sheets.length - 1; });
  document.querySelector('.app').inert = document.getElementById('dock').inert = sheets.length > 0;
}

/** Petite boîte de choix. Renvoie une promesse résolue avec la valeur choisie (ou null). */
export function choose({ title, message = '', options }) {
  return new Promise((resolve) => {
    let value = null;
    openSheet({
      title,
      onClose: () => resolve(value),
      render(body, close) {
        body.innerHTML = `
          ${message ? `<p class="muted">${esc(message)}</p>` : ''}
          <div class="choice-list">
            ${options.map((o, i) => `
              <button class="btn ${o.kind || 'btn-soft'} btn-block" data-i="${i}">
                ${esc(o.label)}
              </button>`).join('')}
          </div>`;
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-i]');
          if (!b) return;
          value = options[Number(b.dataset.i)].value;
          close();
        });
      },
    });
  });
}

export const confirmBox = (title, message, okLabel = 'Confirmer', danger = false) =>
  choose({
    title, message,
    options: [
      { label: okLabel, value: true, kind: danger ? 'btn-danger' : 'btn-primary' },
      { label: 'Annuler', value: false, kind: 'btn-ghost' },
    ],
  }).then(Boolean);

/** Demande la portée d'une modification sur un élément récurrent. */
export const askScope = (action) => choose({
  title: action === 'delete' ? 'Supprimer…' : 'Appliquer la modification à…',
  message: 'Cet élément se répète chaque mois.',
  options: [
    { label: 'Ce mois seulement', value: 'one', kind: 'btn-soft' },
    { label: 'Ce mois et les suivants', value: 'future', kind: action === 'delete' ? 'btn-danger' : 'btn-primary' },
    { label: 'Annuler', value: null, kind: 'btn-ghost' },
  ],
});

let toastTimer;
export function toast(msg, action) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  el.classList.toggle('has-action', !!action);
  el.classList.add('show');
  if (action) el.querySelector('button').onclick = () => { el.classList.remove('show'); action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? UNDO_MS : 2200);
}

export const UNDO_MS = 8000;

/** Supprime tout de suite, puis laisse le temps d'annuler. `after` rafraîchit une feuille restée ouverte. */
export function removeWithUndo(msg, remove, after) {
  const undo = store.undoable(remove);
  toast(msg, { label: 'Annuler', run: () => { undo(); after?.(); toast('Suppression annulée'); } });
}

// Annuler remet toutes les données d'avant : dès qu'autre chose change, on retire la proposition.
store.subscribe(() => {
  const el = document.getElementById('toast');
  if (el.classList.contains('has-action')) el.classList.remove('show');
});

/** Montre le champ à corriger, avec l'explication juste en dessous. */
export function fieldError(input, msg) {
  const form = input.form;
  form.querySelector('.form-error')?.remove();
  form.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
  const p = document.createElement('p');
  p.className = 'form-error';
  p.id = 'form-error';
  p.setAttribute('role', 'alert');
  p.innerHTML = `${icon('alert')}<span>${esc(msg)}</span>`;
  const box = input.closest('.field, .amount-field, .new-goal') || input;
  box.after(p);
  if (input.type === 'hidden') { p.scrollIntoView({ block: 'center' }); return; }
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', p.id);
  input.focus();
  input.addEventListener('input', () => { p.remove(); input.removeAttribute('aria-invalid'); }, { once: true });
}

export const EMOJIS = {
  income: ['💼', '💶', '🏢', '🧾', '🎁', '🏠', '👶', '📈', '💻', '🤝', '🪙', '✨'],
  fixed: ['🏠', '⚡', '💧', '🔥', '🌐', '📱', '📺', '🎵', '🛡️', '🚗', '🚆', '🏦', '🏋️', '👶', '🐶', '📦'],
  savings: ['🐷', '🏦', '🏖️', '🚗', '🏠', '🎓', '💍', '🛟', '✈️', '🎮', '👶', '💎'],
  category: ['🛒', '🍽️', '🍔', '☕', '🚗', '⛽', '🎉', '🎬', '💊', '👕', '🛋️', '🎁', '📚', '🐶', '💇', '✈️', '🏋️', '🧒', '🍷', '📦'],
};
const COLOR_NAMES = ['vert', 'émeraude', 'sarcelle', 'cyan', 'bleu ciel', 'bleu', 'indigo',
  'violet', 'mauve', 'rose', 'framboise', 'rouge', 'orange', 'ambre', 'jaune', 'gris'];
export const COLORS = ['#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#ec4899', '#f43f5e', '#ef4444', '#f97316', '#f59e0b', '#eab308', '#64748b'];

/** Rangée d'emojis sélectionnables (input caché `name`). */
export function emojiPicker(name, list, selected) {
  const sel = selected || list[0];
  const all = list.includes(sel) ? list : [sel, ...list];
  return `<div class="picker emoji-picker" data-picker="${name}">
    <input type="hidden" name="${name}" value="${esc(sel)}">
    ${all.map((e) => `<button type="button" class="pick ${e === sel ? 'on' : ''}" data-v="${esc(e)}">${esc(e)}</button>`).join('')}
    <label class="emoji-custom" title="N’importe quel emoji">
      <input type="text" inputmode="text" enterkeyhint="done" autocomplete="off" aria-label="Taper un autre emoji" placeholder="＋">
    </label>
  </div>
  <p class="emoji-hint">＋ : tapez l’emoji de votre choix au clavier.</p>`;
}

/** Premier caractère visible (un emoji composé compte pour un seul). */
export function firstGrapheme(str) {
  const t = String(str || '').trim();
  if (!t) return '';
  if (window.Intl?.Segmenter) {
    for (const { segment } of new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(t)) return segment;
  }
  return Array.from(t)[0];
}

export function colorPicker(name, selected) {
  const sel = selected || COLORS[0];
  return `<div class="picker color-picker" data-picker="${name}">
    <input type="hidden" name="${name}" value="${sel}">
    ${COLORS.map((c, i) => `<button type="button" class="pick swatch ${c === sel ? 'on' : ''}" data-v="${c}" style="--sw:${c}" aria-label="Couleur ${COLOR_NAMES[i]}"></button>`).join('')}
  </div>`;
}

/** Puces de catégories (une seule sélectionnée). */
export function chipPicker(name, items, selected) {
  return `<div class="picker chips" data-picker="${name}">
    <input type="hidden" name="${name}" value="${esc(selected || '')}">
    ${items.map((c) => `<button type="button" class="pick chip ${c.id === selected ? 'on' : ''}" data-v="${esc(c.id)}" style="--cc:${c.color}">
      <span>${esc(c.emoji)}</span>${esc(c.name)}</button>`).join('')}
  </div>`;
}

/** Active les sélecteurs d'une zone (délégation d'événements). */
export function bindPickers(scope, onPick) {
  scope.addEventListener('click', (e) => {
    const b = e.target.closest('.pick');
    if (!b) return;
    const picker = b.closest('[data-picker]');
    picker.querySelectorAll('.pick').forEach((x) => x.classList.toggle('on', x === b));
    picker.querySelector('.emoji-custom')?.classList.remove('on');
    picker.querySelector('input[type=hidden]').value = b.dataset.v;
    if (picker.parentElement.nextElementSibling?.classList.contains('form-error')) picker.parentElement.nextElementSibling.remove();
    onPick?.(picker.dataset.picker, b.dataset.v);
  });
  // Emoji libre : on garde le premier emoji tapé.
  scope.addEventListener('input', (e) => {
    const input = e.target.closest('.emoji-custom input');
    if (!input) return;
    const g = firstGrapheme(input.value);
    if (input.value !== g) input.value = g;
    if (!g) return;
    const picker = input.closest('[data-picker]');
    picker.querySelectorAll('.pick').forEach((x) => x.classList.remove('on'));
    input.parentElement.classList.add('on');
    picker.querySelector('input[type=hidden]').value = g;
    onPick?.(picker.dataset.picker, g);
  });
}

/** Champ montant géant, saisi en premier. */
export function amountField(value) {
  return `<label class="amount-field">
    <input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${value != null ? String(value).replace('.', ',') : ''}" aria-label="Montant en euros">
    <span>€</span>
  </label>`;
}
