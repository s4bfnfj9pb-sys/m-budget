// Point d'entrée : en-tête, sélecteur de mois, carte de synthèse, onglets, réglages.
import { addMonths, currentYM, monthLabel, euro, todayISO, prefGet, prefSet } from './utils.js';
import * as store from './store.js';
import { loadSample } from './sample.js';
import { openSheet, confirmBox, toast } from './ui.js';
import { renderSeriesView } from './views/series.js';
import { renderVariable } from './views/variable.js';
import { renderEvolution } from './views/evolution.js';
import { openCategoryManager } from './views/categories.js';
import * as cloud from './cloud.js';
import * as files from './files.js';

export const TABS = [
  { id: 'income', label: 'Revenus', emoji: '💰', color: '#10b981' },
  { id: 'fixed', label: 'Fixes', emoji: '📌', color: '#3b82f6' },
  { id: 'variable', label: 'Variables', emoji: '🛒', color: '#f97316' },
  { id: 'savings', label: 'Épargne', emoji: '🐷', color: '#8b5cf6' },
  { id: 'evolution', label: 'Évolution', emoji: '📈', color: '#14b8a6' },
];

const ui = {
  tab: prefGet('budget-tab', 'income'),
  ym: currentYM(),
  unlocked: new Set(), // mois passés déverrouillés pour cette session
  animate: true,
  sync: '', // '', 'ok', 'saving', 'error', 'offline', 'full'
};

const $ = (s) => document.querySelector(s);

// ---------- Thème ----------
function applyTheme() {
  const t = store.getState().settings.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  setBarColor();
}

// Couleur de la barre d'état de l'iPhone : celle de l'écran de démarrage tant qu'il est affiché,
// puis celle du fond de l'app, pour que le haut de l'écran se prolonge sans coupure.
const SPLASH_COLOR = '#111628';
function setBarColor() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const color = document.getElementById('splash') ? SPLASH_COLOR : dark ? '#0b1120' : '#f6f7fb';
  document.querySelector('meta[name=theme-color]').content = color;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); render(); });

// ---------- Protection des mois passés ----------
const isPast = () => ui.ym < currentYM();

/** À appeler avant toute création/modification/suppression. */
async function guard() {
  if (!isPast() || ui.unlocked.has(ui.ym)) return true;
  const ok = await confirmBox('🔒 Mois passé',
    `${monthLabel(ui.ym)} est terminé. Voulez-vous vraiment le modifier ?`, 'Oui, modifier ce mois');
  if (ok) { ui.unlocked.add(ui.ym); render(); }
  return ok;
}

// ---------- Rendu ----------
const SYNC = {
  ok: ['☁️', 'Enregistré dans votre compte Claude'],
  saving: ['⏳', 'Enregistrement…'],
  error: ['⚠️', 'Échec de l\'enregistrement en ligne : réessayez plus tard'],
  offline: ['📴', 'Hors connexion : les modifications ne sont pas enregistrées en ligne'],
  full: ['⚠️', 'Espace de stockage plein : exportez puis supprimez d\'anciennes données'],
};
function syncBadge() {
  const s = SYNC[ui.sync];
  return s ? `<button class="sync-badge sync-${ui.sync}" id="sync-badge" title="${s[1]}" aria-label="${s[1]}">${s[0]}</button>` : '';
}

function renderHeader() {
  const tab = TABS.find((t) => t.id === ui.tab);
  document.documentElement.style.setProperty('--accent', tab.color);
  const t = store.monthTotals(ui.ym);
  const isNow = ui.ym === currentYM();
  const base = Math.max(t.income, t.fixed + t.variable + t.savings, 1);
  const pct = (v) => `${Math.max(0, (v / base) * 100).toFixed(2)}%`;
  const lockBadge = isPast()
    ? `<span class="badge ${ui.unlocked.has(ui.ym) ? 'badge-warn' : ''}">${ui.unlocked.has(ui.ym) ? '🔓 Mois passé' : '🔒 Mois passé'}</span>`
    : (isNow ? '' : '<span class="badge">🔮 À venir</span>');

  $('#header').innerHTML = `
    <div class="topbar">
      <div class="brand"><img class="brand-logo" src="icons/logo-mark.png" alt="">M’Y Budget</div>
      <div class="topbar-actions">
        ${syncBadge()}
        <button class="icon-btn" id="btn-settings" aria-label="Réglages">⚙️</button>
      </div>
    </div>
    <div class="month-nav">
      <button class="nav-arrow" data-month="-1" aria-label="Mois précédent">‹</button>
      <button class="month-label" id="month-label" title="Revenir au mois actuel">
        <strong>${monthLabel(ui.ym)}</strong>
        ${lockBadge || '<span class="badge badge-now">Ce mois-ci</span>'}
      </button>
      <button class="nav-arrow" data-month="1" aria-label="Mois suivant">›</button>
    </div>
    <section class="summary card" aria-label="Résumé du mois">
      <div class="summary-main">
        <span class="summary-caption">Reste disponible</span>
        <span class="summary-value ${t.remaining < 0 ? 'neg' : ''}">${euro(t.remaining)}</span>
      </div>
      <div class="stack-bar" aria-hidden="true">
        <i style="width:${pct(t.fixed)};background:var(--c-fixed)"></i>
        <i style="width:${pct(t.variable)};background:var(--c-variable)"></i>
        <i style="width:${pct(t.savings)};background:var(--c-savings)"></i>
      </div>
      <div class="summary-grid">
        <div><span class="dot" style="--d:var(--c-income)"></span><small>Revenus</small><b>${euro(t.income, true)}</b></div>
        <div><span class="dot" style="--d:var(--c-fixed)"></span><small>Dépenses</small><b>${euro(t.expenses, true)}</b></div>
        <div><span class="dot" style="--d:var(--c-savings)"></span><small>Épargne</small><b>${euro(t.savings, true)}</b></div>
      </div>
    </section>`;
}

function renderTabs() {
  $('#tabbar').innerHTML = TABS.map((t) => `
    <button class="tab ${t.id === ui.tab ? 'active' : ''}" data-tab="${t.id}" style="--tc:${t.color}" aria-label="${t.label}" ${t.id === ui.tab ? 'aria-current="page"' : ''}>
      <span class="tab-emoji">${t.emoji}</span><span class="tab-label">${t.label}</span>
    </button>`).join('');
}

function renderView() {
  const main = $('#view');
  main.className = `view view-${ui.tab} ${ui.animate ? 'animate' : ''}`;
  const ctx = {
    ym: ui.ym, guard, render,
    locked: isPast() && !ui.unlocked.has(ui.ym),
    defaultDay: ui.ym === currentYM() ? new Date().getDate() : 1,
    defaultDate: ui.ym === currentYM() ? todayISO() : `${ui.ym}-01`,
    color: TABS.find((t) => t.id === ui.tab).color,
    animateCharts: ui.animate,
  };
  if (ui.tab === 'variable') renderVariable(main, ctx);
  else if (ui.tab === 'evolution') renderEvolution(main, ctx);
  else renderSeriesView(ui.tab, main, ctx);
  ui.animate = false;
}

export function render() {
  applyTheme();
  renderHeader();
  renderTabs();
  renderView();
}

// ---------- Navigation ----------
function go({ tab, ym }) {
  if (tab) { ui.tab = tab; prefSet('budget-tab', tab); }
  if (ym) ui.ym = ym;
  ui.animate = true;
  render();
  window.scrollTo({ top: 0 });
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) return go({ tab: tab.dataset.tab });
  const m = e.target.closest('[data-month]');
  if (m) return go({ ym: addMonths(ui.ym, Number(m.dataset.month)) });
  if (e.target.closest('#month-label')) return go({ ym: currentYM() });
  if (e.target.closest('#btn-settings')) return openSettings();
  const sb = e.target.closest('#sync-badge');
  if (sb) return toast(sb.title);
});

// Glisser horizontalement sur l'en-tête pour changer de mois.
let touchX = null;
$('#header').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
$('#header').addEventListener('touchend', (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 60) go({ ym: addMonths(ui.ym, dx < 0 ? 1 : -1) });
});

// ---------- Réglages ----------
function openSettings() {
  openSheet({
    title: '⚙️ Réglages',
    render(body, close) {
      const s = store.getState().settings;
      body.innerHTML = `
        <h3 class="section-title">🎨 Apparence</h3>
        <div class="segmented" role="radiogroup">
          ${[['light', '☀️ Clair'], ['dark', '🌙 Sombre'], ['auto', '📱 Auto']].map(([v, l]) =>
            `<button data-theme-v="${v}" class="${s.theme === v ? 'on' : ''}" role="radio" aria-checked="${s.theme === v}">${l}</button>`).join('')}
        </div>

        <h3 class="section-title">🧪 Données d'exemple</h3>
        <label class="toggle-row">
          <span>Afficher des données d'exemple<small>Pour découvrir l'app. À désactiver avant de saisir vos vraies données.</small></span>
          <input type="checkbox" class="switch" id="sample-toggle" ${s.sampleData ? 'checked' : ''}>
        </label>

        <h3 class="section-title">🏷️ Catégories</h3>
        <div class="btn-row">
          <button class="btn btn-soft" data-cats="fixed">📌 Fixes</button>
          <button class="btn btn-soft" data-cats="variable">✉️ Enveloppes</button>
        </div>

        <h3 class="section-title">💾 Sauvegarde</h3>
        <div class="btn-row">
          <button class="btn btn-soft" id="btn-export">⬇️ Exporter</button>
          <label class="btn btn-soft">⬆️ Importer<input type="file" id="file-import" accept="application/json,.json" hidden></label>
        </div>
        <p class="muted small">${cloud.isCloud()
          ? '☁️ Vos données sont enregistrées dans un espace privé de votre compte Claude : vous les retrouvez sur tous vos appareils. Un export de temps en temps reste une bonne précaution.'
          : '📱 Vos données restent uniquement sur cet appareil. Exportez-les régulièrement pour ne rien perdre.'}</p>

        <button class="btn btn-ghost-danger btn-block" id="btn-reset">🗑️ Tout effacer</button>
        <p class="muted small center">M’Y Budget · gérez, suivez, économisez</p>`;

      body.addEventListener('click', async (e) => {
        const th = e.target.closest('[data-theme-v]');
        if (th) {
          store.setSetting('theme', th.dataset.themeV);
          body.querySelectorAll('[data-theme-v]').forEach((b) => b.classList.toggle('on', b === th));
        }
        const cats = e.target.closest('[data-cats]');
        if (cats) { close(); openCategoryManager(cats.dataset.cats); }
        if (e.target.closest('#btn-export')) exportFile();
        if (e.target.closest('#btn-reset')) {
          close();
          if (await confirmBox('Tout effacer ?', 'Toutes vos données seront supprimées de cet appareil. Pensez à exporter avant.', 'Tout effacer', true)) {
            store.resetAll();
            toast('Données effacées');
          }
        }
      });
      body.querySelector('#sample-toggle').addEventListener('change', (e) => {
        if (e.target.checked) { loadSample(); toast('🧪 Données d\'exemple ajoutées'); } else { store.removeSample(); toast('Données d\'exemple retirées'); }
      });
      body.querySelector('#file-import').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        close();
        if (!await confirmBox('Importer ce fichier ?', 'Vos données actuelles seront remplacées par celles du fichier.', 'Importer')) return;
        try {
          const data = store.parseBackup(await file.text());
          // Les factures d'abord, puis les données (qui y font référence).
          for (const [id, url] of Object.entries(data.files || {})) {
            await files.putFile(id, await files.dataURLToBlob(url));
          }
          store.importData(data);
          toast('✅ Données importées');
        } catch (err) {
          toast(`❌ ${err.message || 'Fichier invalide'}`);
        }
      });
    },
  });
}

async function exportFile() {
  // Les factures sont incluses dans la sauvegarde (encodées dans le fichier).
  const content = {};
  try {
    for (const id of store.usedFileIds()) {
      const blob = await files.getFile(id);
      if (blob) content[id] = await files.blobToDataURL(blob);
    }
  } catch (e) {
    console.warn('Factures non exportées', e);
    toast('⚠️ Les factures n\'ont pas pu être ajoutées à la sauvegarde');
  }
  try {
    await cloud.saveFile(`mon-budget-${todayISO()}.json`, store.exportData(content));
    toast('💾 Sauvegarde enregistrée');
  } catch (e) {
    toast('Export annulé');
  }
}

// ---------- Démarrage ----------
cloud.onStatus((s) => { ui.sync = s; const h = document.querySelector('.topbar-actions'); if (h) renderHeader(); });

// Écran de démarrage : affiché au moins 1,2 s à l'ouverture, puis fondu.
const splashStart = performance.now();
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  setTimeout(() => { el.classList.add('hide'); setTimeout(() => { el.remove(); setBarColor(); }, 450); },
    Math.max(0, 1200 - (performance.now() - splashStart)));
}

// Ménage : supprime les fichiers de factures qui ne sont plus utilisés (après une suppression, un import…).
let cleanTimer;
function cleanFiles() {
  clearTimeout(cleanTimer);
  cleanTimer = setTimeout(() => {
    if (!window.indexedDB) return;
    files.removeUnused(store.usedFileIds()).catch((e) => console.warn('Ménage des factures', e));
  }, 3000);
}

async function start() {
  const inClaude = await cloud.waitForClaude();
  if (inClaude) {
    // Dans Claude : on attend les données du compte avant d'afficher quoi que ce soit,
    // pour ne jamais écraser des données en ligne par celles (ou les exemples) de l'appareil.
    $('#view').innerHTML = '<div class="empty"><div class="empty-emoji">☁️</div><p>Chargement de vos données…</p></div>';
    const res = await cloud.connect();
    if (res.mode === 'cloud') {
      if (res.data) {
        store.replaceState({ ...res.data, settings: { ...res.data.settings, initialized: true } });
        cloud.markSynced(store.getState());
      }
      store.setPersistHook(cloud.schedule);
      ui.sync = 'ok';
      if (!res.data && store.getState().settings.initialized) cloud.schedule(store.getState()); // premier envoi
    }
  }
  store.subscribe(render);
  store.subscribe(cleanFiles);
  cleanFiles();
  if (!store.getState().settings.initialized) {
    // Premier lancement : on affiche des exemples (désactivables dans ⚙️).
    store.getState().settings.initialized = true;
    loadSample();
  } else {
    render();
  }
  hideSplash();
  if (!inClaude && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
  }
}
start();

// Débogage / tests
window.__budget = { store, ui, go };
