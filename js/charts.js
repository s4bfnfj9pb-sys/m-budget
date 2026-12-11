// Enveloppe légère autour de Chart.js (chargé en global depuis vendor/).
const charts = new Map();

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Crée (ou recrée) un graphique sur un canvas identifié par `key`. */
export function drawChart(key, canvas, config) {
  charts.get(key)?.destroy();
  if (!window.Chart || !canvas) return null;
  const Chart = window.Chart;
  Chart.defaults.font.family = cssVar('--font');
  Chart.defaults.color = cssVar('--muted');
  Chart.defaults.borderColor = cssVar('--line');
  const chart = new Chart(canvas, config);
  charts.set(key, chart);
  return chart;
}

export const euroTick = (v) => `${Math.round(v).toLocaleString('fr-FR')} €`;
