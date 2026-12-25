// Vues Revenus, Dépenses fixes et Épargne (éléments datés au jour du mois, récurrents ou non).
import * as store from '../store.js';
import { euro, esc, sum, parseAmount, currentYM, monthLabel } from '../utils.js';
import {
  openSheet, askScope, toast, removeWithUndo, fieldError, emojiPicker, chipPicker, bindPickers, amountField, EMOJIS, COLORS,
} from '../ui.js';
import { icon } from '../icons.js';
import { openGoalEditor } from './goals.js';
import { openCategoryManager } from './categories.js';
import { openInvoices } from './invoices.js';

const CONFIG = {
  income: {
    title: 'Revenus', addLabel: 'Nouveau revenu', repeatLabel: 'Se répète chaque mois',
    empty: 'Aucun revenu ce mois-ci', hint: 'Commencez par votre salaire : le reste du budget se calcule à partir de là.', presets: [
      ['Salaire', '💼'], ['Prime', '🎁'], ['Allocations', '👶'], ['Freelance', '💻'], ['Loyer perçu', '🏠'],
    ],
  },
  fixed: {
    title: 'Dépenses fixes', addLabel: 'Nouvelle dépense fixe', repeatLabel: 'À répéter chaque mois',
    empty: 'Aucune dépense fixe ce mois-ci', hint: 'Loyer, énergie, abonnements : ajoutez ce qui revient chaque mois.', presets: [
      ['Loyer', '🏠', 'f-logement'], ['Électricité', '⚡', 'f-energie'], ['Internet', '🌐', 'f-telecom'],
      ['Mobile', '📱', 'f-telecom'], ['Assurance', '🛡️', 'f-assurance'], ['Crédit', '🏦', 'f-credit'], ['Streaming', '📺', 'f-abos'],
    ],
  },
  savings: {
    title: 'Épargne', addLabel: 'Nouveau versement', repeatLabel: 'Épargne récurrente chaque mois',
    empty: 'Aucun versement ce mois-ci', hint: 'Même une petite somme compte. Ajoutez votre premier versement.',
  },
};

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const listOf = (kind, items) => `<ul class="list panel">${items.map((it) => row(kind, it)).join('')}</ul>`;

export function renderSeriesView(kind, main, ctx) {
  const cfg = CONFIG[kind];
  const items = store.occurrences(kind, ctx.ym);
  const total = sum(items);
  const month = monthLabel(ctx.ym).split(' ')[0].toLowerCase();
  let note = items.length ? plural(items.length, kind === 'income' ? 'revenu' : 'versement') : '';
  let html = '';

  if (kind === 'fixed') {
    const due = items.filter((i) => !i.paid);
    const paid = items.filter((i) => i.paid);
    if (items.length) {
      note = !paid.length ? 'Rien de payé pour l’instant' : due.length ? `${paid.length} sur ${items.length} payées, reste ${euro(sum(due), true)}` : 'Tout est payé';
      if (due.length) html += `<h3 class="group-title">À payer</h3>${listOf(kind, due)}`;
      if (paid.length) html += `<h3 class="group-title">Payées</h3>${listOf(kind, paid)}`;
    }
  } else if (items.length) {
    html += kind === 'savings' ? `<h3 class="group-title">Versements de ${month}</h3>${listOf(kind, items)}` : listOf(kind, items);
  }
  if (!items.length) {
    html += `<div class="empty panel"><b>${cfg.empty}</b><p>${cfg.hint}</p></div>`;
  }
  if (kind === 'savings') {
    const cumul = store.savingsCumul(ctx.ym);
    note = `${euro(cumul.total)} épargnés en tout`;
    html += goalsBlock(cumul);
  }

  main.innerHTML = `
    <header class="view-head">
      <div><h2>${cfg.title}</h2>${note ? `<p>${note}</p>` : ''}</div>
      <strong>${euro(total)}</strong>
    </header>
    ${html}
    ${kind === 'fixed' ? `<button class="link-btn" data-act="cats">${icon('edit')}Gérer les catégories</button>` : ''}`;

  ctx.onAdd = async () => { if (await ctx.guard()) openForm(kind, ctx); };
  main.onclick = async (e) => {
    const t = e.target;
    if (t.closest('[data-act="cats"]')) return openCategoryManager('fixed');
    const goal = t.closest('[data-goal]');
    if (goal) return openGoalEditor(goal.dataset.goal === 'new' ? null : store.getGoal(goal.dataset.goal));
    const inv = t.closest('[data-inv]');
    if (inv) return openInvoices(items.find((x) => x.seriesId === inv.dataset.inv), ctx);
    const paid = t.closest('[data-paid]');
    if (paid) {
      const from = paid.closest('.row').getBoundingClientRect().top;
      store.togglePaid(paid.dataset.paid, ctx.ym);
      // La ligne change de groupe : on garde le focus dessus (clavier, VoiceOver).
      const box = main.querySelector(`[data-paid="${CSS.escape(paid.dataset.paid)}"]`);
      box?.focus({ preventScroll: true });
      if (box?.classList.contains('on')) box.classList.add('done'); // pulsation de réussite
      slideFrom(box?.closest('.row'), from);
      return;
    }
    const li = t.closest('[data-id]');
    if (li) {
      if (!await ctx.guard()) return;
      openForm(kind, ctx, items.find((x) => x.seriesId === li.dataset.id));
    }
  };
}

/** La ligne glisse de son ancienne place à la nouvelle : on voit où elle est partie. */
function slideFrom(li, from) {
  if (!li || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  li.classList.add('moving');
  li.animate([{ transform: `translateY(${from - li.getBoundingClientRect().top}px)` }, { transform: 'none' }],
    { duration: 340, easing: 'cubic-bezier(.2, .8, .2, 1)' }).onfinish = () => li.classList.remove('moving');
}

function goalsBlock(cumul) {
  const goals = store.getState().goals;
  return `<h3 class="group-title">Mes objectifs</h3>
    <ul class="list panel cols">
      ${goals.map((g) => {
        const saved = cumul.byGoal[g.id] || 0;
        const pct = g.target ? Math.min(100, Math.round((saved / g.target) * 100)) : null;
        return `<li class="row"><button class="row-main has-bar" data-goal="${esc(g.id)}">
          <span class="tile" style="--cc:${esc(g.color)}">${esc(g.emoji)}</span>
          <span class="row-text"><b>${esc(g.name)}</b><small>${pct !== null ? `${pct} % de ${euro(g.target, true)}` : 'Sans montant visé'}</small></span>
          <span class="row-amount">${euro(saved, true)}</span>
          ${pct !== null ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}
        </button></li>`;
      }).join('')}
      <li class="row"><button class="row-main row-new" data-goal="new"><span class="tile">${icon('plus')}</span><span class="row-text"><b>Nouvel objectif</b></span></button></li>
    </ul>`;
}

function row(kind, it) {
  const now = currentYM();
  const today = new Date().getDate();
  let emoji = it.emoji || '💶';
  let color = '';
  let name = it.name;
  let sub = `Le ${it.day}`;
  let cls = '';
  let lead = '';
  let tail = '';

  if (kind === 'fixed') {
    const cat = store.getCategory('fixed', it.categoryId);
    const late = !it.paid && (it.ym < now || (it.ym === now && it.day < today));
    cls = it.paid ? 'is-paid' : '';
    lead = `<button class="check ${it.paid ? 'on' : ''}" data-paid="${esc(it.seriesId)}" aria-label="${esc(it.name)} : ${it.paid ? 'marquer non payée' : 'marquer payée'}" aria-pressed="${it.paid}"><span>${it.paid ? icon('check') : ''}</span></button>`;
    sub = late ? `<span class="alert">${icon('alert')}En retard, le ${it.day}</span>` : `${sub}, ${esc(cat.name)}`;
    const n = store.invoicesOf(it.seriesId, it.ym).length;
    tail = `<button class="clip ${n ? 'has' : ''}" data-inv="${esc(it.seriesId)}" aria-label="${esc(it.name)} : ${n ? plural(n, 'facture') : 'joindre une facture'}">${icon('clip')}${n ? `<small>${n}</small>` : ''}</button>`;
  }
  if (kind === 'savings') {
    const g = store.getGoal(it.goalId);
    emoji = g.emoji; name = g.name; color = g.color;
  }

  return `<li class="row ${cls}">
    ${lead}
    <button class="row-main" data-id="${esc(it.seriesId)}">
      ${kind === 'fixed' ? '' : `<span class="tile" ${color ? `style="--cc:${esc(color)}"` : ''}>${esc(emoji)}</span>`}
      <span class="row-text"><b>${esc(name)}</b><small>${sub}${it.recurring ? '' : ', une seule fois'}</small></span>
      <span class="row-amount">${euro(it.amount)}</span>
    </button>
    ${tail}
  </li>`;
}

// ---------- Formulaire d'ajout / modification ----------
function openForm(kind, ctx, item) {
  const cfg = CONFIG[kind];
  const editing = !!item;
  const isSav = kind === 'savings';
  const goals = store.getState().goals;
  const cats = store.getState().categories.fixed;
  const v = item || {
    amount: null, name: '', day: ctx.defaultDay, emoji: EMOJIS[kind][0], recurring: true,
    categoryId: cats[0]?.id, goalId: goals[0]?.id,
  };

  openSheet({
    title: editing ? `Modifier « ${isSav ? store.getGoal(item.goalId).name : item.name} »` : cfg.addLabel,
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate autocomplete="off">
          ${amountField(v.amount)}
          ${!editing && cfg.presets ? `<div class="presets">${cfg.presets.map(([n, e, c]) =>
            `<button type="button" class="preset" data-preset="${esc(n)}" data-emoji="${e}" data-cat="${c || ''}">${e} ${esc(n)}</button>`).join('')}</div>` : ''}
          ${isSav ? `
            <div class="field"><span class="label">Compte ou objectif</span>
              ${chipPicker('goalId', [...goals, { id: '__new', name: 'Nouveau', emoji: '➕', color: '#8b5cf6' }], v.goalId || (goals.length ? goals[0].id : '__new'))}
            </div>
            <div class="new-goal ${goals.length ? 'hidden' : ''}">
              <input name="goalName" class="input" placeholder="Nom (ex. Livret A, Vacances…)" maxlength="40">
              ${emojiPicker('goalEmoji', EMOJIS.savings)}
            </div>` : `
            <label class="field"><span class="label">Nom</span>
              <input name="name" class="input" value="${esc(v.name)}" placeholder="${kind === 'income' ? 'Ex. Salaire' : 'Ex. Loyer'}" maxlength="40" required>
            </label>`}
          <div class="field-row">
            <label class="field"><span class="label">Jour du mois</span>
              <input name="day" class="input" type="number" inputmode="numeric" min="1" max="31" value="${v.day}">
            </label>
            <label class="toggle-row compact">
              <span>${cfg.repeatLabel}</span>
              <input type="checkbox" class="switch" name="recurring" ${v.recurring ? 'checked' : ''}>
            </label>
          </div>
          ${kind === 'fixed' ? `<div class="field"><span class="label">Catégorie</span>${chipPicker('categoryId', cats, v.categoryId)}</div>` : ''}
          ${kind === 'income' ? `<div class="field"><span class="label">Icône</span>${emojiPicker('emoji', EMOJIS[kind], v.emoji)}</div>` : ''}
          <button class="btn btn-primary btn-block btn-lg" type="submit">${editing ? 'Enregistrer' : 'Ajouter'}</button>
          ${editing ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>Supprimer</button>' : ''}
        </form>`;

      const form = body.querySelector('form');
      bindPickers(form, (name, val) => {
        if (name === 'goalId') form.querySelector('.new-goal').classList.toggle('hidden', val !== '__new');
      });
      form.addEventListener('click', (e) => {
        const p = e.target.closest('[data-preset]');
        if (!p) return;
        form.elements.name.value = p.dataset.preset;
        selectPick(form, 'emoji', p.dataset.emoji);
        if (p.dataset.cat) selectPick(form, 'categoryId', p.dataset.cat);
      });
      if (!editing) setTimeout(() => form.amount.focus(), 250);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = parseAmount(form.amount.value);
        if (!(amount > 0)) return fieldError(form.amount, 'Écrivez un montant plus grand que 0, par exemple 12,50.');
        const day = Number(form.day.value);
        if (!Number.isInteger(day) || day < 1 || day > 31) return fieldError(form.day, 'Écrivez un jour entre 1 et 31.');
        const data = { amount, day };
        if (isSav) {
          let goalId = form.goalId.value;
          if (goalId === '__new' || !goalId) {
            const name = form.goalName.value.trim();
            if (!name) return fieldError(form.goalName, 'Donnez un nom, par exemple Livret A.');
            goalId = store.saveGoal({ name, emoji: form.goalEmoji.value, color: COLORS[(goals.length * 5 + 7) % COLORS.length], target: 0 }).id;
          }
          data.goalId = goalId;
          data.name = store.getGoal(goalId).name;
        } else {
          data.name = form.elements.name.value.trim();
          if (!data.name) return fieldError(form.elements.name, `Donnez un nom, par exemple ${kind === 'income' ? 'Salaire' : 'Loyer'}.`);
          if (kind === 'income') data.emoji = form.emoji.value;
          else data.categoryId = form.categoryId.value;
        }
        const recurring = form.recurring.checked;

        if (!editing) {
          store.addSeries(kind, ctx.ym, data, recurring);
          close();
          toast(recurring ? 'Ajouté, chaque mois' : 'Ajouté');
          return;
        }
        let scope = 'future';
        const recurringChanged = recurring !== item.recurring;
        if (item.recurring && !recurringChanged) {
          scope = await askScope('edit');
          if (!scope) return; // le formulaire est resté ouvert, rien n'est perdu
        }
        close();
        store.editSeries(item.seriesId, ctx.ym, data, scope, recurringChanged ? recurring : undefined);
        toast('Modifié');
      });

      form.querySelector('[data-del]')?.addEventListener('click', async () => {
        let scope = 'future';
        if (item.recurring) {
          scope = await askScope('delete');
          if (!scope) return;
        }
        close();
        removeWithUndo(`${item.name} : supprimé`, () => store.deleteSeries(item.seriesId, ctx.ym, scope));
      });
    },
  });
}

function selectPick(form, name, value) {
  const picker = form.querySelector(`[data-picker="${name}"]`);
  if (!picker) return;
  const btn = picker.querySelector(`[data-v="${CSS.escape(value)}"]`);
  if (btn) btn.click();
}
