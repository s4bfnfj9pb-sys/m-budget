// Vue Évolution : barres revenus / dépenses / épargne, courbe du solde, tableau récapitulatif.
import * as store from '../store.js';
import { addMonths, euro, monthShort, monthLabel, prefGet, prefSet } from '../utils.js';
import { drawChart, cssVar, euroTick } from '../charts.js';

let period = Number(prefGet('budget-period', 6)) || 6;

export function renderEvolution(main, ctx) {
  const months = Array.from({ length: period }, (_, i) => addMonths(ctx.ym, i - period + 1));
  const rows = months.map((ym) => ({ ym, ...store.monthTotals(ym) }));
  const avg = (k) => rows.reduce((t, r) => t + r[k], 0) / rows.length;
  const totalSaved = rows.reduce((t, r) => t + r.savings, 0);
  const best = rows.reduce((a, b) => (b.remaining > a.remaining ? b : a), rows[0]);

  main.innerHTML = `
    <div class="segmented" role="radiogroup" aria-label="Période">
      ${[6, 12].map((p) => `<button data-period="${p}" class="${p === period ? 'on' : ''}" role="radio" aria-checked="${p === period}">${p} mois</button>`).join('')}
    </div>
    <div class="kpis">
      <div class="kpi card"><span>💸</span><small>Dépenses moy.</small><b>${euro(avg('expenses'), true)}</b></div>
      <div class="kpi card"><span>🐷</span><small>Épargné</small><b>${euro(totalSaved, true)}</b></div>
      <div class="kpi card"><span>🏆</span><small>Meilleur mois</small><b>${monthShort(best.ym)}</b></div>
    </div>
    <section class="card chart-card">
      <h3 class="card-title">📊 Revenus, dépenses, épargne</h3>
      <div class="chart-box"><canvas id="bars" role="img" aria-label="Graphique revenus, dépenses et épargne par mois"></canvas></div>
    </section>
    <section class="card chart-card">
      <h3 class="card-title">📈 Reste disponible chaque mois</h3>
      <div class="chart-box small"><canvas id="line" role="img" aria-label="Courbe du solde mensuel"></canvas></div>
    </section>
    <section class="card table-card">
      <h3 class="card-title">🧾 Récapitulatif</h3>
      <table class="recap">
        <thead><tr><th>Mois</th><th class="c-income">Rev.</th><th class="c-exp">Dép.</th><th class="c-sav">Ép.</th><th>Reste</th></tr></thead>
        <tbody>
          ${rows.slice().reverse().map((r) => `<tr class="${r.ym === ctx.ym ? 'current' : ''}">
            <td>${monthShort(r.ym)}</td><td>${euro(r.income, true)}</td><td>${euro(r.expenses, true)}</td>
            <td>${euro(r.savings, true)}</td><td class="${r.remaining < 0 ? 'neg' : 'pos'}">${euro(r.remaining, true)}</td></tr>`).join('')}
        </tbody>
      </table>
      <p class="muted small center">Période se terminant en ${monthLabel(ctx.ym).toLowerCase()} · changez de mois en haut</p>
    </section>`;

  const labels = months.map(monthShort);
  const anim = ctx.animateCharts === false ? false : { duration: 600 };
  const tooltip = { callbacks: { label: (t) => ` ${t.dataset.label} : ${euro(t.raw)}` } };

  drawChart('bars', main.querySelector('#bars'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Revenus', data: rows.map((r) => r.income), backgroundColor: cssVar('--c-income'), borderRadius: 6 },
        { label: 'Dépenses fixes', data: rows.map((r) => r.fixed), backgroundColor: cssVar('--c-fixed'), stack: 'dep', borderRadius: 4 },
        { label: 'Dépenses variables', data: rows.map((r) => r.variable), backgroundColor: cssVar('--c-variable'), stack: 'dep', borderRadius: 4 },
        { label: 'Épargne', data: rows.map((r) => r.savings), backgroundColor: cssVar('--c-savings'), borderRadius: 6 },
      ],
    },
    options: {
      maintainAspectRatio: false, animation: anim,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: period > 6, font: { size: 11 } } },
        y: { beginAtZero: true, ticks: { callback: euroTick, maxTicksLimit: 5, font: { size: 11 } } },
      },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } }, tooltip },
    },
  });

  const teal = cssVar('--c-evolution');
  drawChart('line', main.querySelector('#line'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Reste', data: rows.map((r) => r.remaining), borderColor: teal, borderWidth: 3, tension: 0.35,
        fill: true, backgroundColor: teal + '22',
        pointBackgroundColor: rows.map((r) => (r.remaining < 0 ? cssVar('--danger') : teal)), pointRadius: 4,
      }],
    },
    options: {
      maintainAspectRatio: false, animation: anim,
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: period > 6, font: { size: 11 } } },
        y: { ticks: { callback: euroTick, maxTicksLimit: 4, font: { size: 11 } } },
      },
      plugins: { legend: { display: false }, tooltip },
    },
  });

  main.onclick = (e) => {
    const p = e.target.closest('[data-period]');
    if (!p) return;
    period = Number(p.dataset.period);
    prefSet('budget-period', period);
    renderEvolution(main, { ...ctx, animateCharts: true });
  };
}
