// Point d'entrée : en-tête, sélecteur de mois, carte de synthèse, onglets, réglages.
import { addMonths, currentYM, daysInMonth, monthLabel, euro, todayISO, prefGet, prefSet } from './utils.js';
import * as store from './store.js';
import { loadSample } from './sample.js';
import { openSheet, confirmBox, toast, removeWithUndo, UNDO_MS } from './ui.js';
import { icon } from './icons.js';
import { renderSeriesView } from './views/series.js';
import { renderVariable } from './views/variable.js';
import { renderEvolution } from './views/evolution.js';
import { openCategoryManager } from './views/categories.js';
import * as cloud from './cloud.js';
import * as files from './files.js';

export const TABS = [
  { id: 'income', label: 'Revenus', add: 'Ajouter un revenu' },
  { id: 'fixed', label: 'Fixes', add: 'Ajouter une dépense fixe' },
  { id: 'variable', label: 'Variables', add: 'Ajouter une dépense' },
  { id: 'savings', label: 'Épargne', add: 'Ajouter un versement' },
  { id: 'evolution', label: 'Évolution' },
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
  const color = document.getElementById('splash') ? SPLASH_COLOR : dark ? '#0b0f1d' : '#f2f4f8';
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
  error: ['alert', 'Échec de l’enregistrement en ligne : réessayez plus tard'],
  offline: ['offline', 'Hors connexion : les modifications ne sont pas enregistrées en ligne'],
  full: ['alert', 'Espace de stockage plein : exportez puis supprimez d’anciennes données'],
};
function syncBadge() {
  const s = SYNC[ui.sync];
  return s ? `<button class="icon-btn sync-${ui.sync}" id="sync-badge" title="${s[1]}" aria-label="${s[1]}">${icon(s[0])}</button>` : '';
}

/** Phrase sous le reste disponible : ce que ce montant veut dire aujourd'hui. */
function remainingHint(t, daysLeft) {
  if (t.remaining < 0) return `Il manque ${euro(-t.remaining, true)} pour équilibrer le mois`;
  if (!daysLeft || t.remaining < daysLeft) return isPast() ? 'Mois terminé' : '';
  return `Soit ${euro(Math.floor(t.remaining / daysLeft), true)} par jour jusqu’au ${daysInMonth(ui.ym)}`;
}

/** Réglette du mois : un trait par jour. Traits pleins = part des revenus déjà utilisée, repère = aujourd'hui. */
function monthRuler(share, today, old = share) {
  const n = daysInMonth(ui.ym);
  const full = Math.min(n, Math.round(share * n));
  const was = Math.min(n, Math.round(old * n));
  return `<div class="ruler" aria-hidden="true">${Array.from({ length: n }, (_, i) =>
    `<i class="${i < full ? 'on' : ''}${i + 1 === today ? ' today' : ''}${i >= Math.min(full, was) && i < Math.max(full, was) ? ' fresh' : ''}"></i>`).join('')}</div>`;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let shown = {}; // dernier résumé affiché : sert à montrer ce qui vient de changer

/** Fait défiler le montant de l'ancien au nouveau, une fois la feuille refermée. */
function countTo(el, from, to) {
  const t0 = performance.now() + 180;
  const step = (now) => {
    if (!el.isConnected) return;
    const k = Math.min(1, Math.max(0, (now - t0) / 340));
    el.textContent = money(k === 1 ? to : from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const money = (v) => euro(v).replace('-', '−');

// Une fois le résumé hors de l'écran, la barre du mois garde le reste disponible sous les yeux.
const summarySeen = new IntersectionObserver(([e]) => {
  document.querySelector('.month-nav')?.classList.toggle('stuck', !e.isIntersecting);
}, { rootMargin: '-89px 0px 0px' });

function renderHeader() {
  const t = store.monthTotals(ui.ym);
  const now = currentYM();
  const isNow = ui.ym === now;
  const today = isNow ? new Date().getDate() : 0;
  const days = daysInMonth(ui.ym);
  const out = t.expenses + t.savings;
  const share = t.income > 0 ? out / t.income : out > 0 ? 1 : 0;
  const hint = remainingHint(t, isNow ? days - today + 1 : 0);
  const value = money(t.remaining);
  const before = shown.ym === ui.ym && shown.remaining !== t.remaining && !calm.matches ? shown : null;
  shown = { ym: ui.ym, remaining: t.remaining, share };
  const status = isNow ? 'Ce mois-ci'
    : `${isPast() ? `${icon(ui.unlocked.has(ui.ym) ? 'unlock' : 'lock')}Mois passé` : 'À venir'}, <u>revenir</u>`;

  $('#header').innerHTML = `
    <div class="month-nav">
      <button class="month-label" id="month-label" ${isNow ? 'disabled' : `aria-label="${monthLabel(ui.ym)}, revenir au mois actuel"`}>
        <strong>${monthLabel(ui.ym)}</strong><small class="when">${status}</small><small class="left">Reste ${value}${isNow ? '' : ', <u>revenir</u>'}</small>
      </button>
      ${syncBadge()}
      <button class="icon-btn" data-month="-1" aria-label="Mois précédent">${icon('left')}</button>
      <button class="icon-btn" data-month="1" aria-label="Mois suivant">${icon('right')}</button>
      <button class="icon-btn" id="btn-settings" aria-label="Réglages">${icon('settings')}</button>
    </div>
    <section class="summary" aria-label="Résumé du mois">
      <p class="summary-caption">Reste disponible</p>
      <p class="summary-value ${value.length > 10 ? 'long' : ''}">${t.remaining < 0 ? icon('alert') : ''}<span>${value}</span></p>
      ${hint ? `<p class="summary-hint">${hint}</p>` : ''}
      ${monthRuler(share, today, before?.share)}
      <p class="ruler-key"><span>${t.income > 0 ? `${Math.round(share * 100)} % des revenus utilisés` : 'Aucun revenu noté'}</span>${today ? `<span class="is-today">Jour ${today} sur ${days}</span>` : ''}</p>
      <dl class="summary-grid">
        <div><dt>Revenus</dt><dd>${euro(t.income, true)}</dd></div>
        <div><dt>Dépenses</dt><dd>${euro(t.expenses, true)}</dd></div>
        <div><dt>Épargne</dt><dd>${euro(t.savings, true)}</dd></div>
      </dl>
    </section>`;
  if (before) countTo($('.summary-value span'), before.remaining, t.remaining);
  summarySeen.disconnect();
  summarySeen.observe($('.summary'));
}

let view = {}; // contexte de l'onglet affiché ; `onAdd` est fourni par la vue

// La barre est créée une seule fois : le repère peut ainsi glisser d'une rubrique à l'autre.
function renderDock() {
  const dock = $('#dock');
  if (!dock.firstElementChild) {
    dock.innerHTML = `
      <button class="btn btn-primary btn-lg" id="btn-add"></button>
      <nav class="tabbar" aria-label="Rubriques">${TABS.map((t) => `
        <button class="tab" data-tab="${t.id}">${icon(t.id)}<span>${t.label}</span></button>`).join('')}
        <span class="tab-mark" aria-hidden="true"></span>
      </nav>`;
  }
  const at = TABS.findIndex((t) => t.id === ui.tab);
  const { add } = TABS[at];
  const btn = $('#btn-add');
  btn.classList.toggle('hidden', !add);
  if (add) btn.innerHTML = `${icon('plus')}${add}`;
  dock.querySelectorAll('.tab').forEach((b, i) => {
    if (i === at) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const mark = dock.querySelector('.tab-mark');
  const from = Number(mark.dataset.at ?? at);
  if (from !== at) mark.classList.toggle('to-left', at < from);
  mark.dataset.at = at;
  mark.style.setProperty('--at', at);
  document.documentElement.style.setProperty('--dock-h', `${$('#dock').offsetHeight}px`);
}

function renderView() {
  const main = $('#view');
  document.body.dataset.view = ui.tab;
  main.className = `view ${ui.animate ? 'animate' : ''}`;
  view = {
    ym: ui.ym, guard,
    defaultDay: ui.ym === currentYM() ? new Date().getDate() : 1,
    defaultDate: ui.ym === currentYM() ? todayISO() : `${ui.ym}-01`,
    animateCharts: ui.animate,
  };
  if (ui.tab === 'variable') renderVariable(main, view);
  else if (ui.tab === 'evolution') renderEvolution(main, view);
  else renderSeriesView(ui.tab, main, view);
  if (store.getState().settings.sampleData) {
    main.insertAdjacentHTML('afterbegin', `<div class="notice"><p><b>Ces chiffres sont des exemples.</b> Explorez, puis mettez les vôtres.</p><button class="btn btn-soft" id="btn-mine">Commencer avec mes chiffres</button></div>`);
  }
  ui.animate = false;
}

export function render() {
  applyTheme();
  renderHeader();
  renderDock();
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
  if (e.target.closest('#btn-add')) return view.onAdd();
  if (e.target.closest('#btn-mine')) {
    go({ tab: 'income', ym: currentYM() });
    return removeWithUndo('Exemples retirés', store.removeSample);
  }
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
        <h3 class="group-title">Apparence</h3>
        <div class="segmented" role="radiogroup">
          ${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Auto']].map(([v, l]) =>
            `<button data-theme-v="${v}" class="${s.theme === v ? 'on' : ''}" role="radio" aria-checked="${s.theme === v}">${l}</button>`).join('')}
        </div>

        <h3 class="group-title">Données d’exemple</h3>
        <label class="toggle-row">
          <span>Afficher des données d’exemple<small>Pour découvrir l’app. À désactiver avant de saisir vos vraies données.</small></span>
          <input type="checkbox" class="switch" id="sample-toggle" ${s.sampleData ? 'checked' : ''}>
        </label>

        <h3 class="group-title">Catégories</h3>
        <div class="btn-row">
          <button class="btn btn-soft" data-cats="fixed">Fixes</button>
          <button class="btn btn-soft" data-cats="variable">Enveloppes</button>
        </div>

        <h3 class="group-title">Sauvegarde</h3>
        <div class="btn-row">
          <button class="btn btn-soft" id="btn-export">${icon('download')}Exporter</button>
          <label class="btn btn-soft">${icon('upload')}Importer<input type="file" id="file-import" accept="application/json,.json" hidden></label>
        </div>
        <p class="muted small">${cloud.isCloud()
          ? 'Vos données sont enregistrées dans un espace privé de votre compte Claude : vous les retrouvez sur tous vos appareils. Un export de temps en temps reste une bonne précaution.'
          : 'Vos données restent uniquement sur cet appareil. Exportez-les régulièrement pour ne rien perdre.'}</p>

        <h3 class="group-title">Faire le ménage</h3>
        <button class="btn btn-soft btn-block" id="btn-purge">Effacer les mois avant…</button>
        <button class="btn btn-ghost-danger btn-block" id="btn-reset">${icon('trash')}Tout effacer</button>
        <p class="muted small">M’Y Budget</p>`;

      body.addEventListener('click', async (e) => {
        const th = e.target.closest('[data-theme-v]');
        if (th) {
          store.setSetting('theme', th.dataset.themeV);
          body.querySelectorAll('[data-theme-v]').forEach((b) => { b.classList.toggle('on', b === th); b.setAttribute('aria-checked', b === th); });
        }
        const cats = e.target.closest('[data-cats]');
        if (cats) { close(); openCategoryManager(cats.dataset.cats); }
        if (e.target.closest('#btn-export')) exportFile();
        if (e.target.closest('#btn-purge')) { close(); openPurge(); }
        if (e.target.closest('#btn-reset')) {
          close();
          if (await confirmBox('Tout effacer ?', 'Vos revenus, dépenses, objectifs et factures seront supprimés. Exportez-les avant si vous voulez les garder.', 'Tout effacer', true)) {
            removeWithUndo('Données effacées', store.resetAll);
          }
        }
      });
      body.querySelector('#sample-toggle').addEventListener('change', (e) => {
        if (e.target.checked) { loadSample(); toast('Données d’exemple ajoutées'); } else { store.removeSample(); toast('Données d’exemple retirées'); }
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
          <p class="muted">Tout ce qui est <b>avant ${monthLabel(ym).toLowerCase()}</b> sera effacé. ${monthLabel(ym)} et les mois suivants ne changent pas.</p>
          <div class="purge-nav">
            <button class="icon-btn" data-m="-1" aria-label="Mois précédent">${icon('left')}</button>
            <div><small>Garder à partir de</small><strong>${monthLabel(ym)}</strong></div>
            <button class="icon-btn" data-m="1" aria-label="Mois suivant" ${ym >= now ? 'disabled' : ''}>${icon('right')}</button>
          </div>
          <ul class="purge-list">
            <li>${n.expenses} dépense${n.expenses > 1 ? 's' : ''} variable${n.expenses > 1 ? 's' : ''} effacée${n.expenses > 1 ? 's' : ''}</li>
            <li>Revenus, dépenses fixes et épargne des mois d’avant effacés (${n.series} élément${n.series > 1 ? 's' : ''} concerné${n.series > 1 ? 's' : ''}). Ceux qui se répètent continuent à partir de ${monthLabel(ym).split(' ')[0].toLowerCase()}.</li>
            ${n.invoices ? `<li>${n.invoices} facture${n.invoices > 1 ? 's' : ''} effacée${n.invoices > 1 ? 's' : ''}</li>` : ''}
            <li>Le cumul de l’épargne ne comptera plus que les versements à partir de ${monthLabel(ym).split(' ')[0].toLowerCase()}.</li>
          </ul>
          <p class="muted small">Exportez d’abord vos données (Réglages, Sauvegarde) : vous pourrez tout récupérer.</p>
          <button class="btn btn-danger btn-block btn-lg" data-go ${nothing ? 'disabled' : ''}>${nothing ? 'Rien à effacer avant ce mois' : `Effacer avant ${monthLabel(ym).toLowerCase()}`}</button>`;
      };
      body.addEventListener('click', async (e) => {
        const m = e.target.closest('[data-m]');
        if (m) { ym = addMonths(ym, Number(m.dataset.m)); if (ym > now) ym = now; draw(); return; }
        if (e.target.closest('[data-go]')) {
          close();
          if (!await confirmBox('Effacer définitivement ?', `Toutes les données avant ${monthLabel(ym).toLowerCase()} seront supprimées de cet appareil.`, 'Effacer', true)) return;
          if (ui.ym < ym) go({ ym });
          removeWithUndo(`Avant ${monthLabel(ym).toLowerCase()} : effacé`, () => store.purgeBefore(ym));
        }
      });
      draw();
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
    toast('Les factures n’ont pas pu être ajoutées à la sauvegarde');
  }
  try {
    await cloud.saveFile(`mon-budget-${todayISO()}.json`, store.exportData(content));
    toast('Sauvegarde enregistrée');
  } catch (e) {
    toast('Export annulé');
  }
}

// ---------- Démarrage ----------
cloud.onStatus((s) => { ui.sync = s; if (document.querySelector('.summary')) renderHeader(); });

// Écran de démarrage : affiché le temps du chargement, sans faire attendre, puis fondu.
const splashStart = performance.now();
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  setTimeout(() => { el.classList.add('hide'); setTimeout(() => { el.remove(); setBarColor(); }, 450); },
    Math.max(0, 340 - (performance.now() - splashStart)));
}

// Ménage : supprime les fichiers de factures qui ne sont plus utilisés (après une suppression, un import…).
let cleanTimer;
function cleanFiles() {
  clearTimeout(cleanTimer);
  cleanTimer = setTimeout(() => {
    if (!window.indexedDB) return;
    files.removeUnused(store.usedFileIds()).catch((e) => console.warn('Ménage des factures', e));
  }, UNDO_MS + 2000); // après le délai d'annulation : une facture supprimée doit pouvoir revenir
}

async function start() {
  const inClaude = await cloud.waitForClaude();
  if (inClaude) {
    // Dans Claude : on attend les données du compte avant d'afficher quoi que ce soit,
    // pour ne jamais écraser des données en ligne par celles (ou les exemples) de l'appareil.
    $('#view').innerHTML = '<div class="empty panel" role="status"><b>Chargement de vos données…</b><p>Cela prend quelques secondes.</p></div>';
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
