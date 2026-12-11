// Données d'exemple (marquées `sample: true`, supprimables en un geste).
import { addMonths, currentYM, uid, daysInMonth } from './utils.js';
import { update } from './store.js';

// Pseudo-aléatoire déterministe : le rendu d'exemple reste stable.
function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

export function loadSample() {
  const now = currentYM();
  const start = addMonths(now, -11);
  const rand = rng(42);
  const S = (kind, name, amount, day, extra = {}) => ({
    id: uid(), kind, name, amount, day, recurring: true, start, end: null, overrides: {}, sample: true, ...extra,
  });

  const goals = [
    { id: uid(), name: 'Livret A', emoji: '🏦', color: '#8b5cf6', target: 5000, sample: true },
    { id: uid(), name: 'Vacances', emoji: '🏖️', color: '#06b6d4', target: 1500, sample: true },
    { id: uid(), name: 'Nouvelle voiture', emoji: '🚗', color: '#f59e0b', target: 8000, sample: true },
  ];

  const series = [
    S('income', 'Salaire', 2450, 28, { emoji: '💼' }),
    S('income', 'Prime de fin d\'année', 600, 15, { emoji: '🎁', recurring: false, start: addMonths(now, 0), end: addMonths(now, 0) }),
    S('fixed', 'Loyer', 820, 5, { emoji: '🏠', categoryId: 'f-logement' }),
    S('fixed', 'Électricité', 68, 10, { emoji: '⚡', categoryId: 'f-energie' }),
    S('fixed', 'Box internet', 30, 12, { emoji: '🌐', categoryId: 'f-telecom' }),
    S('fixed', 'Forfait mobile', 12.99, 3, { emoji: '📱', categoryId: 'f-telecom' }),
    S('fixed', 'Assurance habitation', 18.5, 8, { emoji: '🛡️', categoryId: 'f-assurance' }),
    S('fixed', 'Streaming', 13.49, 20, { emoji: '📺', categoryId: 'f-abos' }),
    S('fixed', 'Pass Navigo', 86.4, 1, { emoji: '🚆', categoryId: 'f-transport' }),
    S('savings', 'Livret A', 150, 29, { goalId: goals[0].id }),
    S('savings', 'Vacances', 80, 29, { goalId: goals[1].id, start: addMonths(now, -5) }),
  ];
  const navigo = series.find((s) => s.name === 'Pass Navigo');
  navigo.overrides[addMonths(now, -4)] = { deleted: true }; // août : pas de pass
  series.push(S('savings', 'Nouvelle voiture', 300, 10,
    { goalId: goals[2].id, recurring: false, start: addMonths(now, -2), end: addMonths(now, -2) }));

  // Fixes déjà payés : tous les mois passés + ceux du mois courant dont le jour est passé (sauf le forfait mobile, pour montrer une dépense en retard).
  const paid = {};
  const today = new Date().getDate();
  for (const s of series.filter((x) => x.kind === 'fixed')) {
    for (let m = start; m <= now; m = addMonths(m, 1)) {
      if (m < now || (s.day < today && s.name !== 'Forfait mobile')) paid[`${s.id}|${m}`] = true;
    }
  }

  const templates = [
    ['v-courses', [25, 95], 7, ['Supermarché', 'Marché', '']],
    ['v-resto', [12, 45], 3, ['Pizzeria', 'Déj. collègues', '']],
    ['v-transport', [20, 60], 2, ['Essence', 'Parking']],
    ['v-loisirs', [9, 40], 2, ['Cinéma', 'Concert', 'Livre']],
    ['v-sante', [8, 30], 1, ['Pharmacie']],
    ['v-vetements', [20, 70], 1, ['Soldes', '']],
    ['v-maison', [10, 50], 1, ['Bricolage', '']],
  ];
  const expenses = [];
  for (let m = start; m <= now; m = addMonths(m, 1)) {
    const maxDay = m === now ? Math.max(1, today) : daysInMonth(m);
    for (const [cat, [min, max], count, notes] of templates) {
      const n = Math.max(0, Math.round(count * (0.6 + rand() * 0.8)));
      for (let i = 0; i < n; i++) {
        const d = 1 + Math.floor(rand() * maxDay);
        expenses.push({
          id: uid(), sample: true, created: Date.now(),
          amount: Math.round((min + rand() * (max - min)) * 100) / 100,
          date: `${m}-${String(d).padStart(2, '0')}`,
          categoryId: cat,
          note: notes[Math.floor(rand() * notes.length)],
        });
      }
    }
    if (m.endsWith('-12')) expenses.push({ id: uid(), sample: true, amount: 180, date: `${m}-0${Math.min(5, maxDay)}`, categoryId: 'v-cadeaux', note: 'Cadeaux de Noël', created: Date.now() });
  }

  const BUDGETS = { 'v-courses': 450, 'v-resto': 120, 'v-transport': 120, 'v-loisirs': 80, 'v-sante': 40, 'v-vetements': 60, 'v-maison': 50 };
  update((st) => {
    for (const c of st.categories.variable) {
      if (BUDGETS[c.id] && !(c.budgetHistory || []).length) {
        c.budgetHistory = [{ from: start, amount: BUDGETS[c.id] }];
        c.sampleBudget = true;
      }
    }
    st.goals.push(...goals);
    st.series.push(...series);
    Object.assign(st.paid, paid);
    st.expenses.push(...expenses);
    st.settings.sampleData = true;
  });
}
