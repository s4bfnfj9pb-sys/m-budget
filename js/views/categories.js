// Gestion des catégories (dépenses fixes) et des enveloppes (dépenses variables) :
// ajouter, modifier, supprimer. Une enveloppe = une catégorie variable avec un budget mensuel.
import * as store from '../store.js';
import { esc, euro, parseAmount, currentYM, monthLabel } from '../utils.js';
import { openSheet, confirmBox, choose, toast, emojiPicker, colorPicker, bindPickers, EMOJIS } from '../ui.js';

const TITLES = { fixed: '📌 Catégories fixes', variable: '✉️ Enveloppes' };

export function openCategoryManager(group, ym = currentYM()) {
  openSheet({
    title: TITLES[group],
    color: group === 'fixed' ? '#3b82f6' : '#f97316',
    render(body, close) {
      const cats = store.getState().categories[group];
      body.innerHTML = `
        <ul class="cat-list">
          ${cats.map((c) => `<li><button class="cat-item" data-cat="${esc(c.id)}" style="--cc:${esc(c.color)}">
            <span class="cat-bubble">${esc(c.emoji)}</span><span>${esc(c.name)}</span>
            ${group === 'variable' ? `<span class="muted small">${store.envelopeBudget(c, ym) ? euro(store.envelopeBudget(c, ym), true) + '/mois' : 'vide'}</span>` : ''}
            <span class="muted">✏️</span></button></li>`).join('')}
        </ul>
        <button class="btn btn-primary btn-block" data-cat="new">➕ ${group === 'variable' ? 'Nouvelle enveloppe' : 'Nouvelle catégorie'}</button>`;
      body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cat]');
        if (!b) return;
        close();
        const cat = b.dataset.cat === 'new' ? null : store.getState().categories[group].find((c) => c.id === b.dataset.cat);
        openCategoryEditor(group, cat, { ym, back: () => openCategoryManager(group, ym) });
      });
    },
  });
}

/**
 * Éditeur d'une catégorie / enveloppe.
 * opts.ym   : mois concerné par le budget (mois affiché)
 * opts.back : action après enregistrement (ex. rouvrir la liste)
 */
export function openCategoryEditor(group, cat, opts = {}) {
  const ym = opts.ym || currentYM();
  const isEnv = group === 'variable';
  const c = cat || { name: '', emoji: EMOJIS.category[0], color: '#22c55e' };
  const oldBudget = cat && isEnv ? store.envelopeBudget(cat, ym) : 0;
  const color = isEnv ? '#f97316' : '#3b82f6';
  openSheet({
    title: cat ? (isEnv ? '✏️ Modifier l\'enveloppe' : '✏️ Modifier la catégorie') : (isEnv ? '✉️ Nouvelle enveloppe' : '➕ Nouvelle catégorie'),
    color,
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate>
          <div class="cat-preview" style="--cc:${esc(c.color)}"><span class="cat-bubble">${esc(c.emoji)}</span><b>${esc(c.name) || 'Aperçu'}</b></div>
          <label class="field"><span class="label">✏️ Nom</span>
            <input class="input" name="cname" value="${esc(c.name)}" maxlength="24" placeholder="${isEnv ? 'Ex. Essence' : 'Ex. Animaux'}"></label>
          ${isEnv ? `<label class="field"><span class="label">💶 Argent mis de côté chaque mois (dès ${monthLabel(ym).toLowerCase()})</span>
            <input class="input" name="budget" inputmode="decimal" autocomplete="off" value="${oldBudget ? String(oldBudget).replace('.', ',') : ''}" placeholder="Ex. 300"></label>` : ''}
          <div class="field"><span class="label">😀 Emoji</span>${emojiPicker('emoji', EMOJIS.category, c.emoji)}</div>
          <div class="field"><span class="label">🎨 Couleur</span>${colorPicker('color', c.color)}</div>
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${cat ? '💾 Enregistrer' : '✅ Créer'}</button>
          ${cat ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>🗑️ Supprimer</button>' : ''}
        </form>`;
      const form = body.querySelector('form');
      const preview = () => {
        const p = form.querySelector('.cat-preview');
        p.style.setProperty('--cc', form.color.value);
        p.innerHTML = `<span class="cat-bubble">${esc(form.emoji.value)}</span><b>${esc(form.cname.value) || 'Aperçu'}</b>`;
      };
      bindPickers(form, preview);
      form.cname.addEventListener('input', preview);
      if (!cat) setTimeout(() => form.cname.focus(), 250);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = form.querySelector('.form-error');
        const name = form.cname.value.trim();
        if (!name) { err.textContent = 'Indiquez un nom.'; return; }
        let budget = 0;
        if (isEnv && form.budget.value.trim()) {
          budget = parseAmount(form.budget.value);
          if (!(budget >= 0)) { err.textContent = 'Budget invalide.'; return; }
        }
        const saved = store.saveCategory(group, { ...c, name, emoji: form.emoji.value, color: form.color.value });
        close();
        if (isEnv && budget !== oldBudget) {
          let scope = 'future';
          if (cat && oldBudget > 0) {
            scope = await choose({
              title: 'Nouveau budget pour…',
              message: `${euro(oldBudget)} → ${euro(budget)}`,
              options: [
                { label: 'Ce mois seulement', value: 'one', emoji: '📅', kind: 'btn-soft' },
                { label: 'Ce mois et les suivants', value: 'future', emoji: '⏩', kind: 'btn-primary' },
                { label: 'Annuler', value: null, kind: 'btn-ghost' },
              ],
            });
          }
          if (scope) store.setEnvelopeBudget(saved.id, ym, budget, scope);
        }
        toast(isEnv ? `✉️ ${name} enregistrée` : '🏷️ Catégorie enregistrée');
        if (opts.back) setTimeout(opts.back, 220);
      });
      form.querySelector('[data-del]')?.addEventListener('click', async () => {
        close();
        const ok = await confirmBox(isEnv ? 'Supprimer l\'enveloppe ?' : 'Supprimer la catégorie ?',
          'Les dépenses déjà saisies restent comptées, affichées « Sans catégorie ».', 'Supprimer', true);
        if (ok) { store.deleteCategory(group, c.id); toast('🗑️ Supprimée'); }
        if (opts.back) setTimeout(opts.back, 220);
      });
    },
  });
}
