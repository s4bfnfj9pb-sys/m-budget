// Vue Dépenses variables, en enveloppes : chaque enveloppe a un budget mensuel
// (ex. Essence 300 €) et chaque dépense saisie dedans fait baisser ce qui reste.
import * as store from '../store.js';
import { euro, esc, sum, parseAmount, dayLabel, monthLabel, daysInMonth } from '../utils.js';
import { openSheet, toast, removeWithUndo, fieldError, chipPicker, bindPickers, amountField } from '../ui.js';
import { icon } from '../icons.js';
import { openCategoryEditor, openCategoryManager } from './categories.js';

const pct = (spent, budget) => (budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0);
const level = (e) => (e.spent > e.budget ? 'over' : e.budget <= 0 ? 'none' : e.spent >= e.budget * 0.8 ? 'warn' : 'ok');
/** Montant restant avec son signe : « 188 € » ou « −20 € ». */
const signed = (v, short) => (v < 0 ? '−' : '') + euro(Math.abs(v), short);

const used = (e) => `<span class="bar ${level(e) === 'over' ? 'is-over' : ''}"><i style="width:${pct(e.spent, e.budget)}%"></i></span>`;

function envelopeRow(e) {
  const lv = level(e);
  const text = e.budget > 0 ? `${euro(e.spent, true)} sur ${euro(e.budget, true)}` : `${euro(e.spent, true)} sans budget`;
  // Rouge = dépassée seulement ; ambre = bientôt vide.
  const sub = lv === 'over' || lv === 'warn' ? `<span class="alert ${lv === 'warn' ? 'is-soon' : ''}">${icon('alert')}${text}</span>` : text;
  return `<li class="row">
    <button class="row-main has-bar" data-env="${esc(e.id)}">
      <span class="tile" style="--cc:${esc(e.color)}">${esc(e.emoji)}</span>
      <span class="row-text"><b>${esc(e.name)}</b><small>${sub}</small></span>
      <span class="row-amount ${e.left < 0 ? 'neg' : ''}">${signed(e.left, true)}<small>${e.left < 0 ? 'dépassé' : 'restants'}</small></span>
      ${e.budget > 0 ? used(e) : ''}
    </button>
    ${e.orphan ? '<span class="row-gap"></span>' : `<button class="row-add" data-add="${esc(e.id)}" aria-label="Ajouter une dépense dans ${esc(e.name)}">${icon('plus')}</button>`}
  </li>`;
}

export function renderVariable(main, ctx) {
  const list = store.expensesOf(ctx.ym);
  const envs = store.envelopes(ctx.ym);
  const totalBudget = sum(envs, 'budget');
  const spent = sum(envs, 'spent');
  const month = monthLabel(ctx.ym).split(' ')[0].toLowerCase();
  // Les enveloppes avec un budget ou des dépenses d'abord, puis les autres.
  const shown = envs.filter((e) => e.budget > 0 || e.spent > 0)
    .sort((a, b) => (b.budget > 0) - (a.budget > 0) || b.budget - a.budget || b.spent - a.spent);
  const empty = envs.filter((e) => !(e.budget > 0 || e.spent > 0) && !e.orphan);

  const days = new Map();
  for (const e of list) {
    if (!days.has(e.date)) days.set(e.date, []);
    days.get(e.date).push(e);
  }

  main.innerHTML = `
    <header class="view-head">
      <div><h2>Enveloppes</h2><p>${totalBudget ? `${euro(spent, true)} dépensés sur ${euro(totalBudget, true)}` : 'Mettez de l’argent de côté dans une enveloppe'}</p></div>
      <strong class="${spent > totalBudget ? 'neg' : ''}">${signed(totalBudget - spent, true)}<small>${spent > totalBudget ? 'dépassé' : 'restants'}</small></strong>
    </header>
    <ul class="list panel cols">
      ${shown.map(envelopeRow).join('')}
      <li class="row"><button class="row-main row-new" data-act="new-env"><span class="tile">${icon('plus')}</span><span class="row-text"><b>Nouvelle enveloppe</b></span></button></li>
    </ul>
    ${empty.length ? `<h3 class="group-title">Enveloppes vides</h3><div class="env-chips">${empty.map((e) => `<button class="env-chip" data-env="${esc(e.id)}">${esc(e.emoji)} ${esc(e.name)}</button>`).join('')}</div>` : ''}
    <button class="link-btn" data-act="cats">${icon('edit')}Gérer les enveloppes</button>

    <h2 class="block-title">Dépenses de ${month}</h2>
    ${list.length ? [...days.entries()].map(([date, items]) => `
      <h3 class="group-title"><span>${dayLabel(date)}</span><span>${euro(sum(items))}</span></h3>
      <ul class="list panel">${items.map(expenseRow).join('')}</ul>`).join('')
    : `<div class="empty panel"><b>Aucune dépense en ${month}</b><p>Touchez « Ajouter une dépense » après votre prochain achat.</p></div>`}`;

  ctx.onAdd = async () => { if (await ctx.guard()) openExpenseForm(ctx); };
  main.onclick = async (e) => {
    const t = e.target;
    if (t.closest('[data-act="cats"]')) return openCategoryManager('variable', ctx.ym);
    if (t.closest('[data-act="new-env"]')) {
      if (await ctx.guard()) openCategoryEditor('variable', null, { ym: ctx.ym });
      return;
    }
    const add = t.closest('[data-add]');
    if (add) { if (await ctx.guard()) openExpenseForm(ctx, null, add.dataset.add); return; }
    const env = t.closest('[data-env]');
    if (env) return openEnvelope(ctx, env.dataset.env);
    const row = t.closest('[data-id]');
    if (row && await ctx.guard()) openExpenseForm(ctx, list.find((x) => x.id === row.dataset.id));
  };
}

function expenseRow(e) {
  const c = store.getCategory('variable', e.categoryId);
  return `<li class="row"><button class="row-main" data-id="${esc(e.id)}">
    <span class="tile" style="--cc:${esc(c.color)}">${esc(c.emoji)}</span>
    <span class="row-text"><b>${esc(e.note || c.name)}</b>${e.note ? `<small>${esc(c.name)}</small>` : ''}</span>
    <span class="row-amount">${euro(e.amount)}</span></button></li>`;
}

/** Détail d'une enveloppe : ce qui reste, ses dépenses du mois, ajouter / modifier. */
function openEnvelope(ctx, id) {
  const env = store.envelopes(ctx.ym).find((e) => e.id === id);
  if (!env) return;
  const items = store.expensesOf(ctx.ym).filter((e) => (env.orphan ? !store.getState().categories.variable.some((c) => c.id === e.categoryId) : e.categoryId === id));
  openSheet({
    title: env.name,
    render(body, close) {
      body.innerHTML = `
        <div class="env-detail">
          <span>Il reste</span>
          <strong class="${env.left < 0 ? 'neg' : ''}">${signed(env.left)}</strong>
          ${env.budget > 0 ? used(env) : ''}
          <p>${env.budget > 0 ? `${euro(env.spent)} dépensés sur ${euro(env.budget)} en ${monthLabel(ctx.ym).toLowerCase()}` : 'Touchez « Modifier » pour mettre de l’argent dans cette enveloppe.'}</p>
        </div>
        ${env.orphan ? '' : `<div class="btn-row">
          <button class="btn btn-soft" data-act="edit">Modifier</button>
          <button class="btn btn-primary" data-act="add">${icon('plus')}Dépense</button>
        </div>`}
        <h3 class="group-title">${items.length ? `${items.length} dépense${items.length > 1 ? 's' : ''}` : 'Aucune dépense ce mois-ci'}</h3>
        ${items.length ? `<ul class="list">${items.map((e) => `<li class="row"><button class="row-main" data-id="${esc(e.id)}">
            <span class="row-text"><b>${esc(e.note || env.name)}</b><small>${dayLabel(e.date)}</small></span>
            <span class="row-amount">${euro(e.amount)}</span></button></li>`).join('')}</ul>` : ''}`;
      body.addEventListener('click', async (e) => {
        if (e.target.closest('[data-act="add"]')) { close(); if (await ctx.guard()) openExpenseForm(ctx, null, id); return; }
        if (e.target.closest('[data-act="edit"]')) {
          close();
          if (await ctx.guard()) openCategoryEditor('variable', store.getState().categories.variable.find((c) => c.id === id), { ym: ctx.ym });
          return;
        }
        const row = e.target.closest('[data-id]');
        if (row) { close(); if (await ctx.guard()) openExpenseForm(ctx, items.find((x) => x.id === row.dataset.id)); }
      });
    },
  });
}

/** Ajout rapide : montant d'abord (clavier ouvert), enveloppe en un tap, puis « Ajouter ». */
export function openExpenseForm(ctx, exp, envelopeId) {
  const cats = store.getState().categories.variable;
  const v = exp || { amount: null, date: ctx.defaultDate, categoryId: envelopeId || '', note: '' };
  const lefts = Object.fromEntries(store.envelopes(ctx.ym).map((e) => [e.id, e.left]));
  const chips = cats.map((c) => ({ ...c, name: `${c.name} · ${signed(lefts[c.id] ?? 0, true)}` }));
  const [y, m] = ctx.ym.split('-');
  const fixedEnv = !exp && envelopeId ? store.getCategory('variable', envelopeId) : null;
  openSheet({
    title: exp ? 'Modifier la dépense' : fixedEnv ? `Dépense, ${fixedEnv.name}` : 'Nouvelle dépense',
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate autocomplete="off">
          ${amountField(v.amount)}
          ${fixedEnv ? `<input type="hidden" name="categoryId" value="${esc(fixedEnv.id)}">${leftHint(ctx.ym, fixedEnv.id)}`
            : `<div class="field"><span class="label">Dans quelle enveloppe ?</span>${chipPicker('categoryId', chips, v.categoryId)}</div>`}
          <div class="field-row">
            <label class="field"><span class="label">Date</span>
              <input class="input" type="date" name="date" value="${v.date}" min="${y}-${m}-01" max="${y}-${m}-${daysInMonth(ctx.ym)}"></label>
            <label class="field"><span class="label">Note</span>
              <input class="input" name="note" value="${esc(v.note)}" placeholder="Facultatif" maxlength="60"></label>
          </div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${exp ? 'Enregistrer' : 'Ajouter'}</button>
          ${exp ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>Supprimer</button>' : ''}
        </form>`;
      const form = body.querySelector('form');
      bindPickers(form);
      if (!exp) setTimeout(() => form.amount.focus(), 250);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = parseAmount(form.amount.value);
        if (!(amount > 0)) return fieldError(form.amount, 'Écrivez un montant plus grand que 0, par exemple 12,50.');
        if (!form.date.value) return fieldError(form.date, 'Choisissez la date de la dépense.');
        const categoryId = form.categoryId.value;
        if (!categoryId) return fieldError(form.categoryId, 'Touchez l’enveloppe à utiliser.');
        store.saveExpense({ ...v, amount, date: form.date.value, categoryId, note: form.note.value.trim() });
        close();
        if (exp) return toast('Modifié');
        const env = store.envelopes(form.date.value.slice(0, 7)).find((x) => x.id === categoryId);
        toast(env ? `Ajouté. ${env.name} : ${signed(env.left)}` : 'Ajouté');
      });
      form.querySelector('[data-del]')?.addEventListener('click', () => {
        close();
        removeWithUndo('Dépense supprimée', () => store.deleteExpense(exp.id));
      });
    },
  });
}

function leftHint(ym, id) {
  const env = store.envelopes(ym).find((x) => x.id === id);
  if (!env) return '';
  return `<p class="env-hint ${env.left < 0 ? 'neg' : ''}">Il reste <b>${signed(env.left)}</b> dans cette enveloppe</p>`;
}
