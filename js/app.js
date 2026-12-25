// Point d'entrée : en-tête, sélecteur de mois, carte de synthèse, onglets, réglages.
import { addMonths, currentYM, monthLabel, euro, todayISO, prefGet, prefSet } from './utils.js';
import * as store from './store.js';
import { loadSample } from './sample.js';
import { openSheet, confirmBox, holdConfirm, withProgress, toast } from './ui.js';
import { renderSeriesView } from './views/series.js';
import { renderVariable } from './views/variable.js';
import { renderEvolution } from './views/evolution.js';
import { openCategoryManager } from './views/categories.js';
import * as cloud from './cloud.js';
import * as files from './files.js';
import { showChanges } from './motion.js';
import { icon } from './icons.js';

export const TABS = [
  { id: 'income', label: 'Revenus', color: '#10b981' },
  { id: 'fixed', label: 'Fixes', color: '#3b82f6' },
  { id: 'variable', label: 'Variables', color: '#f97316' },
  { id: 'savings', label: 'Épargne', color: '#8b5cf6' },
  { id: 'evolution', label: 'Évolution', color: '#14b8a6' },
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
  const ok = await confirmBox('Mois passé',
    `${monthLabel(ui.ym)} est terminé. Voulez-vous vraiment le modifier ?`, 'Oui, modifier ce mois');
  if (ok) { ui.unlocked.add(ui.ym); render(); }
  return ok;
}

// ---------- Rendu ----------
const SYNC = {
  ok: ['cloud', 'Enregistré dans votre compte Claude'],
  saving: ['saving', 'Enregistrement…'],
  error: ['alert', 'Échec de l\'enregistrement en ligne : réessayez plus tard'],
  offline: ['offline', 'Hors connexion : les modifications ne sont pas enregistrées en ligne'],
  full: ['alert', 'Espace de stockage plein : exportez puis supprimez d\'anciennes données'],
};
function syncBadge() {
  const s = SYNC[ui.sync];
  return s ? `<button class="sync-badge sync-${ui.sync}" id="sync-badge" title="${s[1]}" aria-label="${s[1]}">${icon(s[0])}</button>` : '';
}

function renderHeader() {
  const tab = TABS.find((t) => t.id === ui.tab);
  document.documentElement.style.setProperty('--accent', tab.color);
  const t = store.monthTotals(ui.ym);
  const isNow = ui.ym === currentYM();
  const base = Math.max(t.income, t.fixed + t.variable + t.savings, 1);
  const pct = (v) => `${Math.max(0, (v / base) * 100).toFixed(2)}%`;
  const lockBadge = isPast()
    ? `<span class="badge ${ui.unlocked.has(ui.ym) ? 'badge-warn' : ''}">${icon(ui.unlocked.has(ui.ym) ? 'unlock' : 'lock')}Mois passé</span>`
    : (isNow ? '' : '<span class="badge">À venir</span>');

  $('#header').innerHTML = `
    <div class="topbar">
      <div class="brand"><img class="brand-logo" src="icons/logo-mark.png" alt="">M’Y Budget</div>
      <div class="topbar-actions">
        ${syncBadge()}
        <button class="icon-btn" id="btn-settings" aria-label="Réglages">${icon('settings')}</button>
      </div>
    </div>
    <div class="month-nav">
      <button class="nav-arrow" data-month="-1" aria-label="Mois précédent">${icon('left')}</button>
      <button class="month-label" id="month-label" title="Revenir au mois actuel">
        <strong>${monthLabel(ui.ym)}</strong>
        ${lockBadge || '<span class="badge badge-now">Ce mois-ci</span>'}
      </button>
      <button class="nav-arrow" data-month="1" aria-label="Mois suivant">${icon('right')}</button>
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

// La barre est créée une seule fois : la pastille peut ainsi glisser d'un onglet à l'autre.
function renderTabs() {
  const bar = $('#tabbar');
  if (!bar.firstElementChild) {
    bar.innerHTML = `<div class="tab-track"><span class="tab-pill" aria-hidden="true"></span>${TABS.map((t) => `
      <button class="tab" data-tab="${t.id}" style="--tc:${t.color}" aria-label="${t.label}">
        <span class="tab-icon">${icon(t.id)}</span><span class="tab-label">${t.label}</span>
      </button>`).join('')}</div>`;
  }
  const at = TABS.findIndex((t) => t.id === ui.tab);
  bar.querySelectorAll('.tab').forEach((b, i) => {
    b.classList.toggle('active', i === at);
    if (i === at) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const pill = bar.querySelector('.tab-pill');
  const from = Number(pill.dataset.at ?? at);
  if (from !== at) pill.classList.toggle('to-left', at < from);
  pill.dataset.at = at;
  pill.style.setProperty('--at', at);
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
  showChanges(ui.tab, ui.ym, store.monthTotals(ui.ym).remaining);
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

// Pas de zoom au pincement : iOS ignore parfois le réglage de la page, on bloque aussi le geste.
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

// ---------- Réglages ----------
function openSettings() {
  openSheet({
    title: 'Réglages',
    render(body, close) {
      const s = store.getState().settings;
      body.innerHTML = `
        <h3 class="section-title">Apparence</h3>
        <div class="segmented" role="radiogroup">
          ${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Auto']].map(([v, l]) =>
            `<button data-theme-v="${v}" class="${s.theme === v ? 'on' : ''}" role="radio" aria-checked="${s.theme === v}">${l}</button>`).join('')}
        </div>

        <h3 class="section-title">Données d'exemple</h3>
        <label class="toggle-row">
          <span>Afficher des données d'exemple<small>Pour découvrir l'app. À désactiver avant de saisir vos vraies données.</small></span>
          <input type="checkbox" class="switch" id="sample-toggle" ${s.sampleData ? 'checked' : ''}>
        </label>

        <h3 class="section-title">Catégories</h3>
        <div class="btn-row">
          <button class="btn btn-soft" data-cats="fixed">Fixes</button>
          <button class="btn btn-soft" data-cats="variable">Enveloppes</button>
        </div>

        <h3 class="section-title">Sauvegarde</h3>
        <div class="btn-row">
          <button class="btn btn-soft" id="btn-export">${icon('download')}Exporter</button>
          <label class="btn btn-soft">${icon('upload')}Importer<input type="file" id="file-import" accept="application/json,.json" hidden></label>
        </div>
        <p class="muted small">${cloud.isCloud()
          ? 'Vos données sont enregistrées dans un espace privé de votre compte Claude : vous les retrouvez sur tous vos appareils. Un export de temps en temps reste une bonne précaution.'
          : 'Vos données restent uniquement sur cet appareil. Exportez-les régulièrement pour ne rien perdre.'}</p>

        <h3 class="section-title">Faire le ménage</h3>
        <button class="btn btn-soft btn-block" id="btn-purge">Effacer les mois avant…</button>
        <button class="btn btn-ghost-danger btn-block" id="btn-reset">${icon('trash')}Tout effacer</button>
        <p class="muted small center">M’Y Budget · gérez, suivez, économisez</p>`;

      body.addEventListener('click', async (e) => {
        const th = e.target.closest('[data-theme-v]');
        if (th) {
          store.setSetting('theme', th.dataset.themeV);
          body.querySelectorAll('[data-theme-v]').forEach((b) => b.classList.toggle('on', b === th));
        }
        const cats = e.target.closest('[data-cats]');
        if (cats) { close(); openCategoryManager(cats.dataset.cats); }
        const exp = e.target.closest('#btn-export');
        if (exp) withProgress(exp, exportFile);
        if (e.target.closest('#btn-purge')) { close(); openPurge(); }
        if (e.target.closest('#btn-reset')) {
          close();
          if (await holdConfirm({ title: 'Tout effacer ?', message: 'Toutes vos données seront supprimées de cet appareil. Pensez à exporter avant.', label: 'Tout effacer' })) {
            store.resetAll();
            toast('Données effacées');
          }
        }
      });
      body.querySelector('#sample-toggle').addEventListener('change', (e) => {
        if (e.target.checked) { loadSample(); toast('Données d\'exemple ajoutées'); } else { store.removeSample(); toast('Données d\'exemple retirées'); }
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
          toast('Données importées');
        } catch (err) {
          toast(`${err.message || 'Fichier invalide'}`);
        }
      });
    },
  });
}

// ---------- Effacer les anciens mois ----------
function openPurge() {
  const now = currentYM();
  const sept = `${now.slice(0, 4)}-09`;
  let ym = sept <= now ? sept : now;
  openSheet({
    title: 'Effacer les anciens mois',
    render(body, close) {
      const draw = () => {
        const n = store.purgePreview(ym);
        const nothing = !n.expenses && !n.series && !n.invoices;
        body.innerHTML = `
          <p class="muted center">Tout ce qui est <b>avant ${monthLabel(ym).toLowerCase()}</b> sera effacé. ${monthLabel(ym)} et les mois suivants ne changent pas.</p>
          <div class="month-nav purge-nav">
            <button class="nav-arrow" data-m="-1" aria-label="Mois précédent">${icon('left')}</button>
            <div class="month-label"><small class="muted">Garder à partir de</small><strong>${monthLabel(ym)}</strong></div>
            <button class="nav-arrow" data-m="1" aria-label="Mois suivant" ${ym >= now ? 'disabled' : ''}>${icon('right')}</button>
          </div>
          <ul class="purge-list">
            <li>${n.expenses} dépense${n.expenses > 1 ? 's' : ''} variable${n.expenses > 1 ? 's' : ''} effacée${n.expenses > 1 ? 's' : ''}</li>
            <li>Revenus, dépenses fixes et épargne des mois d'avant effacés (${n.series} élément${n.series > 1 ? 's' : ''} concerné${n.series > 1 ? 's' : ''}). Ceux qui se répètent continuent à partir de ${monthLabel(ym).split(' ')[0].toLowerCase()}.</li>
            ${n.invoices ? `<li>${n.invoices} facture${n.invoices > 1 ? 's' : ''} effacée${n.invoices > 1 ? 's' : ''}</li>` : ''}
            <li>Le cumul de l'épargne ne comptera plus que les versements à partir de ${monthLabel(ym).split(' ')[0].toLowerCase()}.</li>
          </ul>
          <p class="muted small center">Faites un export avant : vous pourrez tout récupérer en l’important.</p>
          <button class="btn btn-danger btn-block btn-lg" data-go ${nothing ? 'disabled' : ''}>${nothing ? 'Rien à effacer avant ce mois' : `Effacer avant ${monthLabel(ym).toLowerCase()}`}</button>`;
      };
      body.addEventListener('click', async (e) => {
        const m = e.target.closest('[data-m]');
        if (m) { ym = addMonths(ym, Number(m.dataset.m)); if (ym > now) ym = now; draw(); return; }
        if (e.target.closest('[data-go]')) {
          close();
          if (!await holdConfirm({ title: 'Effacer définitivement ?', message: `Toutes les données avant ${monthLabel(ym).toLowerCase()} seront supprimées de cet appareil.`, label: 'Effacer' })) return;
          store.purgeBefore(ym);
          go({ ym: ui.ym < ym ? ym : ui.ym });
          toast(`Données avant ${monthLabel(ym).toLowerCase()} effacées`);
        }
      });
      draw();
    },
  });
}

/** `advance(0..1)` fait avancer la barre du bouton. Renvoie le mot à afficher à la fin. */
async function exportFile(advance) {
  // Les factures sont incluses dans la sauvegarde (encodées dans le fichier).
  const content = {};
  try {
    const ids = store.usedFileIds();
    for (const [i, id] of ids.entries()) {
      const blob = await files.getFile(id);
      if (blob) content[id] = await files.blobToDataURL(blob);
      advance(((i + 1) / ids.length) * 0.9);
    }
  } catch (e) {
    console.warn('Factures non exportées', e);
    toast('Les factures n\'ont pas pu être ajoutées à la sauvegarde');
  }
  try {
    await cloud.saveFile(`mon-budget-${todayISO()}.json`, store.exportData(content));
    toast('Sauvegarde enregistrée');
    return 'Exporté';
  } catch (e) {
    toast('Export annulé');
    return '';
  }
}

// ---------- Démarrage ----------
cloud.onStatus((s) => { ui.sync = s; const h = document.querySelector('.topbar-actions'); if (h) renderHeader(); });

// Écran de démarrage : affiché au moins 1,2 s à l'ouverture, puis fondu.
const splashStart = performance.now();
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  setTimeout(() => { el.classList.add('hide'); $('#header .stack-bar')?.classList.add('reveal'); setTimeout(() => { el.remove(); setBarColor(); }, 450); },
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
    $('#view').innerHTML = '<div class="empty"><p>Chargement de vos données…</p></div>';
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
    // Premier lancement : on affiche des exemples (désactivables dans les réglages).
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
