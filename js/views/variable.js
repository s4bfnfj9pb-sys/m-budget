// Vue Dépenses variables, en enveloppes : chaque enveloppe a un budget mensuel
// (ex. Essence 300 €) et chaque dépense saisie dedans fait baisser ce qui reste.
import * as store from '../store.js';
import { euro, esc, sum, parseAmount, dayLabel, monthLabel, daysInMonth } from '../utils.js';
import { icon } from '../icons.js';
import { openSheet, confirmBox, toast, chipPicker, bindPickers, amountField } from '../ui.js';
import { drawChart } from '../charts.js';
import { openCategoryEditor, openCategoryManager } from './categories.js';

const pct = (spent, budget) => (budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0);
const level = (e) => (e.spent > e.budget ? 'over' : e.budget <= 0 ? 'none' : e.spent >= e.budget * 0.8 ? 'warn' : 'ok');
/** Montant restant avec son signe : « 188 € » ou « −20 € ». */
const signed = (v, short) => (v < 0 ? '−' : '') + euro(Math.abs(v), short);

function envelopeCard(e, i) {
  const lv = level(e);
  const main = `<strong class="env-left">${signed(e.left, true)}</strong>
    <small>${e.budget > 0 ? (lv === 'over' ? `dépassé · ${euro(e.budget, true)} mis de côté` : `restants sur ${euro(e.budget, true)}`) : 'rien de mis de côté'}</small>`;
  return `<div class="env card env-${lv}" style="--ec:${esc(e.color)};--i:${i}">
    <button class="env-body" data-env="${esc(e.id)}" aria-label="Enveloppe ${esc(e.name)}">
      <span class="env-head"><span class="env-emoji">${esc(e.emoji)}</span><span class="env-name">${esc(e.name)}</span></span>
      ${main}
      ${e.budget > 0 ? `<span class="progress small"><i style="width:${pct(e.spent, e.budget)}%"></i></span>` : ''}
    </button>
    ${e.orphan ? '' : `<button class="env-add" data-add="${esc(e.id)}" aria-label="Ajouter une dépense dans ${esc(e.name)}">${icon('plus')}</button>`}
  </div>`;
}

export function renderVariable(main, ctx) {
  const list = store.expensesOf(ctx.ym);
  const envs = store.envelopes(ctx.ym);
  const budgeted = envs.filter((e) => e.budget > 0);
  const totalBudget = sum(budgeted, 'budget');
  const spentIn = sum(envs, 'spent');
  const left = totalBudget - spentIn;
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
    <section class="card hero hero-fixed" style="--c:${ctx.color}">
      <div class="fixed-stats">
        <div><small>Mis de côté</small><strong>${euro(totalBudget, true)}</strong></div>
        <div><small>Dépensé</small><strong>${euro(spentIn, true)}</strong></div>
        <div><small>Reste</small><strong class="${left < 0 ? 'neg' : 'ok'}">${signed(left, true)}</strong></div>
      </div>
      <div class="progress"><i style="width:${pct(spentIn, totalBudget)}%;background:${spentIn > totalBudget ? 'var(--danger)' : 'var(--c)'}"></i></div>
      <small class="muted">${totalBudget ? `${pct(spentIn, totalBudget)} % de l'argent des enveloppes utilisé` : 'Mettez de l\'argent de côté dans vos enveloppes'}</small>
    </section>

    <div class="list-head"><h3 class="section-title">Mes enveloppes</h3><button class="link-btn" data-act="cats">Gérer</button></div>
    <div class="envs">
      ${shown.map(envelopeCard).join('')}
      <button class="env card env-new" data-act="new-env"><span class="env-emoji">${icon('plus')}</span><span class="env-name">Nouvelle enveloppe</span></button>
    </div>
    ${empty.length ? `<p class="env-chips-title">Enveloppes vides : touchez-en une pour y mettre de l'argent</p><div class="env-chips">${empty.map((e) => `<button class="env-chip" data-env="${esc(e.id)}" style="--ec:${esc(e.color)}">${esc(e.emoji)} ${esc(e.name)}</button>`).join('')}</div>` : ''}

    ${list.length ? `
      <section class="card hero donut-card" style="--c:${ctx.color}">
        <div class="donut-wrap small"><canvas id="donut" width="110" height="110" aria-label="Répartition par enveloppe" role="img"></canvas>
          <div class="donut-center"><strong>${euro(sum(list), true)}</strong><small>${list.length} achat${list.length > 1 ? 's' : ''}</small></div></div>
        <ul class="legend">${envs.filter((e) => e.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 5).map((e) =>
          `<li><span class="dot" style="--d:${esc(e.color)}"></span><span>${esc(e.emoji)} ${esc(e.name)}</span><b>${euro(e.spent, true)}</b></li>`).join('')}</ul>
      </section>
      <div class="list-head searchable">
        <h3 class="section-title">Dépenses de ${monthLabel(ctx.ym).split(' ')[0].toLowerCase()}</h3>
        <div class="search" role="search">
          <input type="search" enterkeyhint="search" autocomplete="off" placeholder="Rechercher" aria-label="Rechercher une dépense" tabindex="-1">
          <button data-act="search" aria-label="Rechercher une dépense" aria-expanded="false"><span class="swap">${icon('search')}${icon('close')}</span></button>
        </div>
      </div>
      <p class="no-match" role="status" hidden></p>
      ${[...days.entries()].map(([date, items]) => `
        <div class="day"><h3 class="day-title"><span>${dayLabel(date)}</span><span>${euro(sum(items))}</span></h3>
        <ul class="list">${items.map((e, i) => expenseRow(e, i)).join('')}</ul></div>`).join('')}`
    : `<div class="empty"><p>Aucune dépense en ${monthLabel(ctx.ym).split(' ')[0].toLowerCase()}.<br>Touchez ＋ sur une enveloppe pour en ajouter une.</p></div>`}
    <button class="fab" data-act="add" aria-label="Ajouter une dépense">${icon('plus')}</button>`;

  if (list.length) {
    const withSpent = envs.filter((e) => e.spent > 0).sort((a, b) => b.spent - a.spent);
    drawChart('donut', main.querySelector('#donut'), {
      type: 'doughnut',
      data: {
        labels: withSpent.map((c) => `${c.emoji} ${c.name}`),
        datasets: [{ data: withSpent.map((c) => c.spent), backgroundColor: withSpent.map((c) => c.color), borderWidth: 0 }],
      },
      options: {
        cutout: '70%', responsive: false, animation: { duration: ctx.animateCharts === false ? 0 : 600 },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (t) => ` ${euro(t.raw)}` } } },
      },
    });
  }

  bindSearch(main, ctx.animateCharts !== false);

  main.onclick = async (e) => {
    const t = e.target;
    if (t.closest('[data-act="cats"]')) return openCategoryManager('variable', ctx.ym);
    if (t.closest('[data-act="new-env"]')) {
      if (await ctx.guard()) openCategoryEditor('variable', null, { ym: ctx.ym });
      return;
    }
    if (t.closest('[data-act="add"]')) { if (await ctx.guard()) openExpenseForm(ctx); return; }
    const add = t.closest('[data-add]');
    if (add) { if (await ctx.guard()) openExpenseForm(ctx, null, add.dataset.add); return; }
    const env = t.closest('[data-env]');
    if (env) return openEnvelope(ctx, env.dataset.env);
    const row = t.closest('[data-id]');
    if (row && await ctx.guard()) openExpenseForm(ctx, list.find((x) => x.id === row.dataset.id));
  };
}

// ---------- Recherche dans les dépenses du mois ----------
let query = null; // null = recherche fermée ; gardée quand on modifie une dépense trouvée

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s]/g, '');

/** La loupe se déroule en champ de texte ; la liste se filtre à chaque lettre. */
function bindSearch(main, fresh) {
  const head = main.querySelector('.searchable');
  if (fresh || !head) query = null;
  if (!head) return;
  const input = head.querySelector('input');
  const btn = head.querySelector('button');
  const note = main.querySelector('.no-match');
  const show = () => {
    const open = query !== null;
    head.classList.toggle('open', open);
    input.tabIndex = open ? 0 : -1;
    btn.setAttribute('aria-expanded', open);
    btn.setAttribute('aria-label', open ? 'Fermer la recherche' : 'Rechercher une dépense');
    const q = plain(query || '');
    let found = 0;
    main.querySelectorAll('.day').forEach((day) => {
      let n = 0;
      day.querySelectorAll('.row').forEach((r) => {
        const ok = !q || plain(r.textContent).includes(q);
        r.hidden = !ok;
        if (ok) n++;
      });
      day.hidden = !n;
      found += n;
    });
    note.hidden = found > 0;
    note.textContent = found ? '' : `Aucune dépense ne contient « ${query} » ce mois-ci.`;
  };
  if (query !== null) input.value = query;
  input.addEventListener('input', () => { query = input.value; show(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') btn.click();
  });
  btn.addEventListener('click', () => {
    query = query === null ? '' : null;
    input.value = '';
    show();
    if (query !== null) input.focus({ preventScroll: true }); else input.blur();
  });
  show();
}

function expenseRow(e, i) {
  const c = store.getCategory('variable', e.categoryId);
  return `<li class="row" style="--i:${i}"><button class="row-main" data-id="${esc(e.id)}">
    <span class="row-icon" style="background:color-mix(in srgb, ${esc(c.color)} 18%, transparent)">${esc(c.emoji)}</span>
    <span class="row-text"><b>${esc(e.note || c.name)}</b><small><span class="cat-tag" style="--cc:${esc(c.color)}">${esc(c.name)}</span></small></span>
    <span class="row-amount">−${euro(e.amount)}</span></button></li>`;
}

/** Détail d'une enveloppe : ce qui reste, ses dépenses du mois, ajouter / modifier. */
function openEnvelope(ctx, id) {
  const env = store.envelopes(ctx.ym).find((e) => e.id === id);
  if (!env) return;
  const items = store.expensesOf(ctx.ym).filter((e) => (env.orphan ? !store.getState().categories.variable.some((c) => c.id === e.categoryId) : e.categoryId === id));
  const lv = level(env);
  openSheet({
    title: `${env.emoji} ${env.name}`,
    color: env.color,
    render(body, close) {
      body.innerHTML = `
        <div class="env-detail env-${lv}" style="--ec:${esc(env.color)}">
          <small>Il reste dans l'enveloppe</small>
          <strong class="env-left big">${signed(env.left)}</strong>
          ${env.budget > 0 ? `<span class="progress"><i style="width:${pct(env.spent, env.budget)}%"></i></span>` : ''}
          <small class="muted">${euro(env.budget)} mis de côté − ${euro(env.spent)} dépensés · ${monthLabel(ctx.ym).toLowerCase()}</small>
          ${env.budget > 0 ? '' : '<small class="muted">Touchez « Modifier » pour mettre de l\'argent dans cette enveloppe.</small>'}
        </div>
        ${env.orphan ? '' : `<div class="btn-row">
          <button class="btn btn-primary" data-act="add">${icon('plus')}Dépense</button>
          <button class="btn btn-soft" data-act="edit">Modifier</button>
        </div>`}
        <h3 class="section-title">${items.length} dépense${items.length > 1 ? 's' : ''}</h3>
        ${items.length ? `<ul class="list">${items.map((e, i) => `<li class="row" style="--i:${i}"><button class="row-main" data-id="${esc(e.id)}">
            <span class="row-text"><b>${esc(e.note || env.name)}</b><small>${dayLabel(e.date)}</small></span>
            <span class="row-amount">−${euro(e.amount)}</span></button></li>`).join('')}</ul>`
          : '<p class="muted center">Rien pour l\'instant.</p>'}`;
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
    title: exp ? 'Modifier la dépense' : fixedEnv ? `${fixedEnv.emoji} ${fixedEnv.name}` : 'Nouvelle dépense',
    color: fixedEnv ? fixedEnv.color : ctx.color,
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate>
          ${amountField(v.amount)}
          ${fixedEnv ? `<input type="hidden" name="categoryId" value="${esc(fixedEnv.id)}">${leftHint(ctx.ym, fixedEnv.id)}`
            : `<div class="field"><span class="label">Dans quelle enveloppe ? (ce qu'il reste)</span>${chipPicker('categoryId', chips, v.categoryId)}</div>`}
          <div class="field-row">
            <label class="field"><span class="label">Date</span>
              <input class="input" type="date" name="date" value="${v.date}" min="${y}-${m}-01" max="${y}-${m}-${daysInMonth(ctx.ym)}"></label>
            <label class="field"><span class="label">Note</span>
              <input class="input" name="note" value="${esc(v.note)}" placeholder="Facultatif" maxlength="60"></label>
          </div>
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${exp ? 'Enregistrer' : 'Ajouter'}</button>
          ${exp ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>Supprimer</button>' : ''}
        </form>`;
      const form = body.querySelector('form');
      bindPickers(form);
      if (!exp) setTimeout(() => form.amount.focus(), 250);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = parseAmount(form.amount.value);
        const err = form.querySelector('.form-error');
        if (!(amount > 0)) { err.textContent = 'Indiquez un montant.'; form.amount.focus(); return; }
        if (!form.date.value) { err.textContent = 'Choisissez une date.'; return; }
        const categoryId = form.categoryId.value;
        if (!categoryId) { err.textContent = 'Choisissez une enveloppe.'; return; }
        store.saveExpense({ ...v, amount, date: form.date.value, categoryId, note: form.note.value.trim() });
        close();
        if (exp) return toast('Modifié');
        const env = store.envelopes(form.date.value.slice(0, 7)).find((x) => x.id === categoryId);
        toast(env ? `−${euro(amount)} · ${env.name} : il reste ${signed(env.left)}` : `${euro(amount)} ajouté`);
      });
      form.querySelector('[data-del]')?.addEventListener('click', async () => {
        close();
        if (!await confirmBox('Supprimer cette dépense ?', `${euro(exp.amount)} · ${exp.note || store.getCategory('variable', exp.categoryId).name}`, 'Supprimer', true)) return;
        const backup = { ...exp };
        store.deleteExpense(exp.id);
        toast('Dépense supprimée', { label: 'Annuler', run: () => store.update((s) => s.expenses.push(backup)) });
      });
    },
  });
}

function leftHint(ym, id) {
  const env = store.envelopes(ym).find((x) => x.id === id);
  if (!env) return '';
  return `<p class="env-hint ${env.left < 0 ? 'neg' : ''}">Il reste <b>${signed(env.left)}</b> dans cette enveloppe</p>`;
}
