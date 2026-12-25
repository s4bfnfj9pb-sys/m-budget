// Gestion des catégories (dépenses fixes) et des enveloppes (dépenses variables) :
// ajouter, modifier, supprimer. Une enveloppe = une catégorie variable avec un budget mensuel.
import * as store from '../store.js';
import { esc, euro, parseAmount, currentYM, monthLabel } from '../utils.js';
import { openSheet, choose, toast, removeWithUndo, fieldError, emojiPicker, colorPicker, bindPickers, EMOJIS } from '../ui.js';
import { icon } from '../icons.js';

const TITLES = { fixed: 'Catégories fixes', variable: 'Enveloppes' };

export function openCategoryManager(group, ym = currentYM()) {
  openSheet({
    title: TITLES[group],
    render(body, close) {
      const cats = store.getState().categories[group];
      body.innerHTML = `
        <ul class="list">
          ${cats.map((c) => `<li class="row"><button class="row-main" data-cat="${esc(c.id)}">
            <span class="tile" style="--cc:${esc(c.color)}">${esc(c.emoji)}</span><span class="row-text"><b>${esc(c.name)}</b>
            ${group === 'variable' ? `<small>${store.envelopeBudget(c, ym) ? euro(store.envelopeBudget(c, ym), true) + ' par mois' : 'Vide'}</small>` : ''}</span>
            ${icon('right')}</button></li>`).join('')}
        </ul>
        <button class="btn btn-primary btn-block btn-lg" data-cat="new">${icon('plus')}${group === 'variable' ? 'Nouvelle enveloppe' : 'Nouvelle catégorie'}</button>`;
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
  openSheet({
    title: cat ? (isEnv ? 'Modifier l’enveloppe' : 'Modifier la catégorie') : (isEnv ? 'Nouvelle enveloppe' : 'Nouvelle catégorie'),
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate autocomplete="off">
          <div class="cat-preview" style="--cc:${esc(c.color)}"><span class="tile">${esc(c.emoji)}</span><b>${esc(c.name) || 'Aperçu'}</b></div>
          <label class="field"><span class="label">Nom</span>
            <input class="input" name="cname" value="${esc(c.name)}" maxlength="24" placeholder="${isEnv ? 'Ex. Essence' : 'Ex. Animaux'}"></label>
          ${isEnv ? `<label class="field"><span class="label">Argent mis de côté chaque mois (dès ${monthLabel(ym).toLowerCase()})</span>
            <input class="input" name="budget" inputmode="decimal" autocomplete="off" value="${oldBudget ? String(oldBudget).replace('.', ',') : ''}" placeholder="Ex. 300"></label>` : ''}
          <div class="field"><span class="label">Emoji</span>${emojiPicker('emoji', EMOJIS.category, c.emoji)}</div>
          <div class="field"><span class="label">Couleur</span>${colorPicker('color', c.color)}</div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${cat ? 'Enregistrer' : 'Créer'}</button>
          ${cat ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>Supprimer</button>' : ''}
        </form>`;
      const form = body.querySelector('form');
      const preview = () => {
        const p = form.querySelector('.cat-preview');
        p.style.setProperty('--cc', form.color.value);
        p.innerHTML = `<span class="tile">${esc(form.emoji.value)}</span><b>${esc(form.cname.value) || 'Aperçu'}</b>`;
      };
      bindPickers(form, preview);
      form.cname.addEventListener('input', preview);
      if (!cat) setTimeout(() => form.cname.focus(), 250);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = form.cname.value.trim();
        if (!name) return fieldError(form.cname, `Donnez un nom, par exemple ${isEnv ? 'Essence' : 'Animaux'}.`);
        let budget = 0;
        if (isEnv && form.budget.value.trim()) {
          budget = parseAmount(form.budget.value);
          if (!(budget >= 0)) return fieldError(form.budget, 'Écrivez un nombre, par exemple 300, ou laissez vide.');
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
                { label: 'Ce mois seulement', value: 'one', kind: 'btn-soft' },
                { label: 'Ce mois et les suivants', value: 'future', kind: 'btn-primary' },
                { label: 'Annuler', value: null, kind: 'btn-ghost' },
              ],
            });
          }
          if (scope) store.setEnvelopeBudget(saved.id, ym, budget, scope);
        }
        toast(isEnv ? `Enveloppe ${name} enregistrée` : 'Catégorie enregistrée');
        if (opts.back) setTimeout(opts.back, 220);
      });
      form.querySelector('[data-del]')?.addEventListener('click', () => {
        close();
        removeWithUndo(isEnv ? 'Enveloppe supprimée, dépenses gardées' : 'Catégorie supprimée, dépenses gardées', () => store.deleteCategory(group, c.id));
        if (opts.back) setTimeout(opts.back, 220);
      });
    },
  });
}
