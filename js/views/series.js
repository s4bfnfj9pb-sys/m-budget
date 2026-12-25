// Vues Revenus, Dépenses fixes et Épargne (éléments datés au jour du mois, récurrents ou non).
import * as store from '../store.js';
import { euro, esc, sum, parseAmount, currentYM, monthLabel } from '../utils.js';
import {
  openSheet, askScope, confirmBox, toast, emojiPicker, chipPicker, bindPickers, amountField, EMOJIS, COLORS,
} from '../ui.js';
import { openGoalEditor } from './goals.js';
import { openCategoryManager } from './categories.js';
import { openInvoices } from './invoices.js';

const CONFIG = {
  income: {
    title: 'Revenus', emoji: '💰', addLabel: 'Nouveau revenu', repeatLabel: 'Se répète chaque mois',
    empty: 'Aucun revenu ce mois-ci', presets: [
      ['Salaire', '💼'], ['Prime', '🎁'], ['Allocations', '👶'], ['Freelance', '💻'], ['Loyer perçu', '🏠'],
    ],
  },
  fixed: {
    title: 'Dépenses fixes', emoji: '📌', addLabel: 'Nouvelle dépense fixe', repeatLabel: 'À répéter chaque mois',
    empty: 'Aucune dépense fixe ce mois-ci', presets: [
      ['Loyer', '🏠', 'f-logement'], ['Électricité', '⚡', 'f-energie'], ['Internet', '🌐', 'f-telecom'],
      ['Mobile', '📱', 'f-telecom'], ['Assurance', '🛡️', 'f-assurance'], ['Crédit', '🏦', 'f-credit'], ['Streaming', '📺', 'f-abos'],
    ],
  },
  savings: {
    title: 'Épargne', emoji: '🐷', addLabel: 'Nouveau versement', repeatLabel: 'Épargne récurrente chaque mois',
    empty: 'Aucun versement ce mois-ci',
  },
};

export function renderSeriesView(kind, main, ctx) {
  const cfg = CONFIG[kind];
  const items = store.occurrences(kind, ctx.ym);
  const total = sum(items);
  let html = '';

  if (kind === 'income') {
    html += `<section class="card hero" style="--c:${ctx.color}">
      <div class="hero-icon">💰</div>
      <div><small>Total des revenus</small><strong>${euro(total)}</strong>
      <span class="muted">${items.length} revenu${items.length > 1 ? 's' : ''}</span></div>
    </section>`;
  }

  if (kind === 'fixed') {
    const paid = sum(items.filter((i) => i.paid));
    const pct = total ? Math.round((paid / total) * 100) : 0;
    html += `<section class="card hero hero-fixed" style="--c:${ctx.color}">
      <div class="fixed-stats">
        <div><small>📋 Prévu</small><strong>${euro(total)}</strong></div>
        <div><small>✅ Payé</small><strong class="ok">${euro(paid)}</strong></div>
        <div><small>⏳ Reste</small><strong>${euro(total - paid)}</strong></div>
      </div>
      <div class="progress"><i style="width:${pct}%"></i></div>
      <small class="muted">${items.filter((i) => i.paid).length}/${items.length} payées · ${pct} %</small>
    </section>
    <div class="list-tools"><button class="link-btn" data-act="cats">🏷️ Catégories</button></div>`;
  }

  if (kind === 'savings') {
    const cumul = store.savingsCumul(ctx.ym);
    html += `<section class="card hero" style="--c:${ctx.color}">
      <div class="hero-icon">🐷</div>
      <div class="hero-split">
        <div><small>Ce mois-ci</small><strong>${euro(total)}</strong></div>
        <div><small>Cumulé</small><strong>${euro(cumul.total)}</strong></div>
      </div>
    </section>
    ${goalsBlock(cumul)}`;
  }

  html += `<h3 class="section-title">${cfg.emoji} ${cfg.title} de ${monthLabel(ctx.ym).split(' ')[0].toLowerCase()}</h3>`;
  html += items.length
    ? `<ul class="list">${items.map((it, i) => row(kind, it, ctx, i)).join('')}</ul>`
    : `<div class="empty"><div class="empty-emoji">${cfg.emoji}</div><p>${cfg.empty}</p>
       <button class="btn btn-primary" data-act="add">➕ ${cfg.addLabel}</button></div>`;

  html += `<button class="fab" data-act="add" aria-label="${cfg.addLabel}">＋</button>`;
  main.innerHTML = html;

  main.onclick = async (e) => {
    const t = e.target;
    if (t.closest('[data-act="add"]')) { if (await ctx.guard()) openForm(kind, ctx); return; }
    if (t.closest('[data-act="cats"]')) return openCategoryManager('fixed');
    const goal = t.closest('[data-goal]');
    if (goal) return openGoalEditor(goal.dataset.goal === 'new' ? null : store.getGoal(goal.dataset.goal));
    const inv = t.closest('[data-inv]');
    if (inv) return openInvoices(items.find((x) => x.seriesId === inv.dataset.inv), ctx);
    const paid = t.closest('[data-paid]');
    if (paid) {
      store.togglePaid(paid.dataset.paid, ctx.ym);
      const box = main.querySelector(`[data-paid="${CSS.escape(paid.dataset.paid)}"]`);
      if (box?.classList.contains('on')) box.classList.add('done'); // pulsation de réussite
      return;
    }
    const li = t.closest('[data-id]');
    if (li) {
      if (!await ctx.guard()) return;
      openForm(kind, ctx, items.find((x) => x.seriesId === li.dataset.id));
    }
  };
}

function goalsBlock(cumul) {
  const goals = store.getState().goals;
  return `<h3 class="section-title">🎯 Mes objectifs</h3>
    <div class="goals">
      ${goals.map((g) => {
        const saved = cumul.byGoal[g.id] || 0;
        const pct = g.target ? Math.min(100, Math.round((saved / g.target) * 100)) : null;
        return `<button class="goal card" data-goal="${g.id}" style="--gc:${g.color}">
          <span class="goal-emoji">${g.emoji}</span>
          <span class="goal-name">${esc(g.name)}</span>
          <strong>${euro(saved, true)}</strong>
          ${pct !== null
            ? `<span class="progress small"><i style="width:${pct}%"></i></span><small class="muted">${pct} % de ${euro(g.target, true)}</small>`
            : '<small class="muted">Sans objectif chiffré</small>'}
        </button>`;
      }).join('')}
      <button class="goal card goal-new" data-goal="new"><span class="goal-emoji">➕</span><span class="goal-name">Nouvel objectif</span></button>
    </div>`;
}

function row(kind, it, ctx, i) {
  const now = currentYM();
  const today = new Date().getDate();
  let icon = it.emoji || '💶';
  let sub = `le ${it.day}`;
  let cls = '';
  let lead = '';
  let tag = '';
  let tail = '';

  if (kind === 'fixed') {
    const cat = store.getCategory('fixed', it.categoryId);
    const late = !it.paid && (it.ym < now || (it.ym === now && it.day < today));
    cls = it.paid ? 'is-paid' : late ? 'is-late' : '';
    lead = `<button class="check ${it.paid ? 'on' : ''}" data-paid="${it.seriesId}" aria-label="${it.paid ? 'Marquer non payée' : 'Marquer payée'}" aria-pressed="${it.paid}">${it.paid ? '<i>✓</i>' : ''}</button>`;
    tag = `<span class="cat-tag" style="--cc:${cat.color}">${cat.emoji} ${esc(cat.name)}</span>`;
    if (late) tag += '<span class="late-tag">⚠️ En retard</span>';
    if (it.paid) tag += '<span class="paid-tag">Payée</span>';
    const n = store.invoicesOf(it.seriesId, it.ym).length;
    tail = `<button class="clip ${n ? 'has' : ''}" data-inv="${it.seriesId}" aria-label="${n ? `${n} facture${n > 1 ? 's' : ''}` : 'Joindre une facture'}">📎${n ? `<small>${n}</small>` : ''}</button>`;
  }
  if (kind === 'savings') {
    const g = store.getGoal(it.goalId);
    icon = g.emoji;
    it = { ...it, name: g.name };
  }
  const rec = it.recurring ? '<span class="rec" title="Se répète chaque mois">🔁</span>' : '';

  return `<li class="row ${cls}" style="--i:${i}">
    ${lead}
    <button class="row-main" data-id="${it.seriesId}">
      <span class="row-icon">${icon}</span>
      <span class="row-text"><b>${esc(it.name)}</b><small>${sub} ${rec} ${tag}</small></span>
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
    title: editing ? `✏️ Modifier` : `${cfg.emoji} ${cfg.addLabel}`,
    color: ctx.color,
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate>
          ${amountField(v.amount)}
          ${!editing && cfg.presets ? `<div class="presets">${cfg.presets.map(([n, e, c]) =>
            `<button type="button" class="preset" data-preset="${esc(n)}" data-emoji="${e}" data-cat="${c || ''}">${e} ${esc(n)}</button>`).join('')}</div>` : ''}
          ${isSav ? `
            <div class="field"><span class="label">🎯 Compte ou objectif</span>
              ${chipPicker('goalId', [...goals, { id: '__new', name: 'Nouveau', emoji: '➕', color: '#8b5cf6' }], v.goalId || (goals.length ? goals[0].id : '__new'))}
            </div>
            <div class="new-goal ${goals.length ? 'hidden' : ''}">
              <input name="goalName" class="input" placeholder="Nom (ex. Livret A, Vacances…)" maxlength="40">
              ${emojiPicker('goalEmoji', EMOJIS.savings)}
            </div>` : `
            <label class="field"><span class="label">✏️ Nom</span>
              <input name="name" class="input" value="${esc(v.name)}" placeholder="${kind === 'income' ? 'Ex. Salaire' : 'Ex. Loyer'}" maxlength="40" required>
            </label>`}
          <div class="field-row">
            <label class="field"><span class="label">📅 Jour du mois</span>
              <input name="day" class="input" type="number" inputmode="numeric" min="1" max="31" value="${v.day}">
            </label>
            <label class="toggle-row compact">
              <span>🔁 ${cfg.repeatLabel}</span>
              <input type="checkbox" class="switch" name="recurring" ${v.recurring ? 'checked' : ''}>
            </label>
          </div>
          ${kind === 'fixed' ? `<div class="field"><span class="label">🏷️ Catégorie</span>${chipPicker('categoryId', cats, v.categoryId)}</div>` : ''}
          ${!isSav ? `<div class="field"><span class="label">😀 Icône</span>${emojiPicker('emoji', EMOJIS[kind], v.emoji)}</div>` : ''}
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${editing ? '💾 Enregistrer' : '✅ Ajouter'}</button>
          ${editing ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>🗑️ Supprimer</button>' : ''}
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
        const err = form.querySelector('.form-error');
        const amount = parseAmount(form.amount.value);
        if (!(amount > 0)) { err.textContent = 'Indiquez un montant.'; form.amount.focus(); return; }
        const day = Math.min(31, Math.max(1, parseInt(form.day.value, 10) || 1));
        const data = { amount, day };
        if (isSav) {
          let goalId = form.goalId.value;
          if (goalId === '__new' || !goalId) {
            const name = form.goalName.value.trim();
            if (!name) { err.textContent = 'Donnez un nom au compte ou à l\'objectif.'; form.goalName.focus(); return; }
            goalId = store.saveGoal({ name, emoji: form.goalEmoji.value, color: COLORS[(goals.length * 5 + 7) % COLORS.length], target: 0 }).id;
          }
          data.goalId = goalId;
          data.name = store.getGoal(goalId).name;
        } else {
          data.name = form.elements.name.value.trim();
          if (!data.name) { err.textContent = 'Indiquez un nom.'; form.elements.name.focus(); return; }
          data.emoji = form.emoji.value;
          if (kind === 'fixed') data.categoryId = form.categoryId.value;
        }
        const recurring = form.recurring.checked;

        if (!editing) {
          store.addSeries(kind, ctx.ym, data, recurring);
          close();
          toast(`✅ Ajouté${recurring ? ' · chaque mois' : ''}`);
          return;
        }
        let scope = 'future';
        const recurringChanged = recurring !== item.recurring;
        if (item.recurring && !recurringChanged) {
          close();
          scope = await askScope('edit');
          if (!scope) return;
        } else close();
        store.editSeries(item.seriesId, ctx.ym, data, scope, recurringChanged ? recurring : undefined);
        toast('💾 Modifié');
      });

      form.querySelector('[data-del]')?.addEventListener('click', async () => {
        close();
        let scope = 'future';
        if (item.recurring) {
          scope = await askScope('delete');
          if (!scope) return;
        } else if (!await confirmBox('Supprimer ?', `« ${item.name} » sera supprimé.`, 'Supprimer', true)) return;
        store.deleteSeries(item.seriesId, ctx.ym, scope);
        toast('🗑️ Supprimé');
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
