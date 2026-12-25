// Composants d'interface réutilisables : feuille modale, choix, toast, sélecteurs.
import { esc } from './utils.js';
import { icon } from './icons.js';

const root = () => document.getElementById('sheet-root');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Bouton ＋ qui vient d'être touché : la feuille d'ajout sortira de cet endroit.
let source = null;
document.addEventListener('click', (e) => {
  const b = e.target.closest('.fab, .env-add, .env-new, .goal-new');
  source = b ? { box: b.getBoundingClientRect(), color: getComputedStyle(b).backgroundColor, t: performance.now() } : null;
}, true);

/** La feuille s'ouvre depuis le bouton touché, comme si celui-ci grandissait. */
function growFrom(wrap, from) {
  const sheet = wrap.querySelector('.sheet');
  wrap.classList.add('grow', 'open');
  const r = sheet.getBoundingClientRect();
  const x = Math.min(r.width, Math.max(0, from.box.left + from.box.width / 2 - r.left));
  const y = Math.min(r.height, Math.max(0, from.box.top + from.box.height / 2 - r.top));
  const far = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
  sheet.animate([{ clipPath: `circle(28px at ${x}px ${y}px)`, backgroundColor: from.color }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }],
    { duration: 380, easing: 'cubic-bezier(.3, .7, .2, 1)' }).onfinish = () => wrap.classList.remove('grow');
}

/**
 * Ouvre une feuille modale qui monte du bas de l'écran.
 * `render(body, close)` remplit le contenu. Renvoie la fonction de fermeture.
 */
export function openSheet({ title, color = 'var(--accent)', render, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="--c:${color}">
      <div class="sheet-grip"></div>
      <div class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Fermer">${icon('close')}</button>
      </div>
      <div class="sheet-body"></div>
    </div>`;
  root().appendChild(wrap);
  const prevFocus = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.add('closing');
    setTimeout(() => { wrap.remove(); prevFocus?.focus?.(); }, 200);
    onClose?.();
  };
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) close();
  });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  render(wrap.querySelector('.sheet-body'), close);
  const from = source && performance.now() - source.t < 400 ? source : null;
  source = null;
  if (from && !calm.matches) growFrom(wrap, from);
  else requestAnimationFrame(() => wrap.classList.add('open'));
  return close;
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
          ${message ? `<p class="muted center">${esc(message)}</p>` : ''}
          <div class="choice-list">
            ${options.map((o, i) => `
              <button class="btn ${o.kind || 'btn-soft'} btn-block" data-i="${i}">
                ${o.emoji ? `<span>${o.emoji}</span>` : ''}${esc(o.label)}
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

const HOLD_MS = 1200;

/**
 * Confirmation d'une action définitive : on maintient le bouton, il se remplit, et se vide si on
 * lâche trop tôt. Un second bouton permet de confirmer sans maintenir (clavier, VoiceOver).
 */
export function holdConfirm({ title, message, label }) {
  return new Promise((resolve) => {
    let ok = false;
    openSheet({
      title,
      onClose: () => resolve(ok),
      render(body, close) {
        body.innerHTML = `
          <p class="muted center">${esc(message)}</p>
          <div class="choice-list">
            <button class="btn btn-hold btn-block btn-lg" data-hold><i></i><span>Maintenir : ${esc(label.toLowerCase())}</span></button>
            <button class="btn btn-soft btn-block" data-tap>Confirmer sans maintenir</button>
            <button class="btn btn-ghost btn-block" data-close>Annuler</button>
          </div>`;
        const yes = () => { ok = true; close(); };
        const btn = body.querySelector('[data-hold]');
        const fill = btn.querySelector('i');
        let holding = false;
        let k = 0;
        let prev = 0;
        const step = (t) => {
          const dt = t - prev; prev = t;
          k = Math.min(1, Math.max(0, k + (holding ? dt / HOLD_MS : -dt / 300)));
          fill.style.transform = `scaleX(${k})`;
          if (k === 1) { holding = false; yes(); return; }
          if (holding || k > 0) requestAnimationFrame(step);
        };
        const start = () => { if (holding) return; holding = true; if (k === 0) { prev = performance.now(); requestAnimationFrame(step); } };
        const stop = () => { holding = false; };
        btn.addEventListener('pointerdown', start);
        for (const n of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) btn.addEventListener(n, stop);
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        const tap = body.querySelector('[data-tap]');
        tap.addEventListener('click', () => {
          if (tap.classList.contains('btn-danger')) return yes();
          tap.className = 'btn btn-danger btn-block';
          tap.textContent = `Oui, ${label.toLowerCase()}`;
        });
      },
    });
  });
}

/**
 * Bouton qui devient une barre de progression pendant `work(avance)`, puis reprend sa forme.
 * `avance(0..1)` fait progresser la barre. `work` renvoie le mot affiché à la fin.
 */
export async function withProgress(btn, work) {
  if (!btn || btn.classList.contains('busy')) return;
  const html = btn.innerHTML;
  btn.classList.add('busy');
  btn.setAttribute('aria-busy', 'true');
  btn.innerHTML = '<i></i>';
  const fill = btn.firstElementChild;
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  fill.getBoundingClientRect();
  let word = '';
  try { word = await work((v) => { fill.style.transform = `scaleX(${v})`; }); } finally {
    fill.style.transform = 'scaleX(1)';
    await wait(calm.matches ? 0 : 380);
    btn.classList.remove('busy');
    btn.removeAttribute('aria-busy');
    if (word) { btn.innerHTML = `${icon('check')}${esc(word)}`; await wait(1400); }
    btn.innerHTML = html;
  }
}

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
  el.classList.add('show');
  if (action) el.querySelector('button').onclick = () => { action.run(); el.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 5000 : 2200);
}

export const EMOJIS = {
  income: ['💼', '💶', '🏢', '🧾', '🎁', '🏠', '👶', '📈', '💻', '🤝', '🪙', '✨'],
  fixed: ['🏠', '⚡', '💧', '🔥', '🌐', '📱', '📺', '🎵', '🛡️', '🚗', '🚆', '🏦', '🏋️', '👶', '🐶', '📦'],
  savings: ['🐷', '🏦', '🏖️', '🚗', '🏠', '🎓', '💍', '🛟', '✈️', '🎮', '👶', '💎'],
  category: ['🛒', '🍽️', '🍔', '☕', '🚗', '⛽', '🎉', '🎬', '💊', '👕', '🛋️', '🎁', '📚', '🐶', '💇', '✈️', '🏋️', '🧒', '🍷', '📦'],
};
export const COLORS = ['#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#ec4899', '#f43f5e', '#ef4444', '#f97316', '#f59e0b', '#eab308', '#64748b'];

/** Rangée d'emojis sélectionnables (input caché `name`). */
export function emojiPicker(name, list, selected) {
  const sel = selected || list[0];
  const all = list.includes(sel) ? list : [sel, ...list];
  return `<div class="picker emoji-picker" data-picker="${name}">
    <input type="hidden" name="${name}" value="${esc(sel)}">
    ${all.map((e) => `<button type="button" class="pick ${e === sel ? 'on' : ''}" data-v="${esc(e)}">${esc(e)}</button>`).join('')}
    <label class="emoji-custom" title="N'importe quel emoji">
      <input type="text" inputmode="text" enterkeyhint="done" autocomplete="off" aria-label="Taper un autre emoji" placeholder="＋">
    </label>
  </div>
  <p class="emoji-hint">＋ : tape n'importe quel emoji avec le clavier de ton téléphone</p>`;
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
    ${COLORS.map((c) => `<button type="button" class="pick swatch ${c === sel ? 'on' : ''}" data-v="${c}" style="--sw:${c}" aria-label="Couleur ${c}"></button>`).join('')}
  </div>`;
}

/** Puces de catégories (une seule sélectionnée). */
export function chipPicker(name, items, selected) {
  return `<div class="picker chips" data-picker="${name}">
    <input type="hidden" name="${name}" value="${esc(selected || '')}">
    ${items.map((c) => `<button type="button" class="pick chip ${c.id === selected ? 'on' : ''}" data-v="${esc(c.id)}" style="--cc:${c.color}">
      <span>${c.emoji}</span>${esc(c.name)}</button>`).join('')}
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
