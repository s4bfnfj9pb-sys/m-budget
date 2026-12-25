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
    <header class="view-head"><div><h2>Évolution</h2><p>Jusqu’à ${monthLabel(ctx.ym).toLowerCase()}</p></div></header>
    <div class="segmented" role="radiogroup" aria-label="Période">
      ${[6, 12].map((p) => `<button data-period="${p}" class="${p === period ? 'on' : ''}" role="radio" aria-checked="${p === period}">${p} mois</button>`).join('')}
    </div>
    <dl class="kpis">
      <div><dt>Dépenses par mois</dt><dd>${euro(avg('expenses'), true)}</dd></div>
      <div><dt>Épargné en tout</dt><dd>${euro(totalSaved, true)}</dd></div>
      <div><dt>Meilleur mois</dt><dd>${monthShort(best.ym)}</dd></div>
    </dl>
    <section class="panel chart-card">
      <h3>Où va l’argent</h3>
      <div class="chart-box"><canvas id="bars" role="img" aria-label="Dépenses fixes, dépenses variables et épargne par mois, comparées aux revenus. Les montants sont dans le tableau plus bas."></canvas></div>
    </section>
    <section class="panel chart-card">
      <h3>Reste disponible</h3>
      <div class="chart-box small"><canvas id="line" role="img" aria-label="Reste disponible par mois. Les montants sont dans le tableau plus bas."></canvas></div>
    </section>
    <section class="panel chart-card">
      <h3>Mois par mois</h3>
      <table class="recap">
        <thead><tr><th>Mois</th><th>Revenus</th><th>Dépenses</th><th>Épargne</th><th>Reste</th></tr></thead>
        <tbody>
          ${rows.slice().reverse().map((r) => `<tr class="${r.ym === ctx.ym ? 'current' : ''}">
            <td>${monthShort(r.ym)}</td><td>${euro(r.income, true)}</td><td>${euro(r.expenses, true)}</td>
            <td>${euro(r.savings, true)}</td><td class="${r.remaining < 0 ? 'neg' : 'pos'}">${euro(r.remaining, true)}</td></tr>`).join('')}
        </tbody>
      </table>
    </section>`;

  const labels = months.map((ym) => monthShort(ym).split(' ')[0]);
  const anim = ctx.animateCharts === false ? false : { duration: 340 };
  const tooltip = { callbacks: { label: (t) => ` ${t.dataset.label} : ${euro(t.raw)}` } };

  const bar = (label, key, color) => ({ pointStyle: 'rect',
    label, data: rows.map((r) => r[key]), backgroundColor: cssVar(color), stack: 'sorties', order: 1, maxBarThickness: 34,
    borderColor: cssVar('--card'), borderWidth: { top: 1 }, // fin liseré entre les parts
  });

  drawChart('bars', main.querySelector('#bars'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        // Repère horizontal au niveau des revenus : la barre ne doit pas le dépasser.
        { type: 'line', label: 'Revenus', data: rows.map((r) => r.income), showLine: false, pointStyle: 'line', pointRadius: period > 6 ? 8 : 13, pointHoverRadius: period > 6 ? 8 : 13, borderWidth: 3, borderColor: cssVar('--mark'), order: 0 },
        bar('Dépenses fixes', 'fixed', '--s1'),
        bar('Dépenses variables', 'variable', '--s2'),
        bar('Épargne', 'savings', '--s3'),
      ],
    },
    options: {
      maintainAspectRatio: false, animation: anim,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, font: { size: 13 } } },
        y: { stacked: true, beginAtZero: true, ticks: { callback: euroTick, maxTicksLimit: 5, font: { size: 13 } } },
      },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 13 } } }, tooltip },
    },
  });

  const ink = cssVar('--s1');
  drawChart('line', main.querySelector('#line'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Reste', data: rows.map((r) => r.remaining), borderColor: ink, borderWidth: 3,
        pointBackgroundColor: rows.map((r) => (r.remaining < 0 ? cssVar('--danger') : ink)), pointRadius: 4, pointStyle: 'rect',
      }],
    },
    options: {
      maintainAspectRatio: false, animation: anim,
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, font: { size: 13 } } },
        y: { ticks: { callback: euroTick, maxTicksLimit: 4, font: { size: 13 } } },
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
