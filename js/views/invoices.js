// Factures jointes à une dépense fixe, pour un mois donné.
import * as store from '../store.js';
import * as files from '../files.js';
import { esc, euro, uid, monthLabel } from '../utils.js';
import { openSheet, toast, removeWithUndo } from '../ui.js';
import { icon } from '../icons.js';

const MAX_SIZE = 15 * 1024 * 1024; // 15 Mo par fichier

const sizeLabel = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
const isImage = (f) => f.type.startsWith('image/');
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Ouvre la feuille « Factures » d'une dépense fixe (item = occurrence du mois). */
export function openInvoices(item, ctx) {
  const urls = [];
  openSheet({
    title: 'Factures',
    onClose: () => setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000),
    render(body) {
      const draw = async () => {
        const list = store.invoicesOf(item.seriesId, item.ym);
        body.innerHTML = `
          <p class="muted">${esc(item.name)}, ${euro(item.amount)}, ${monthLabel(item.ym).toLowerCase()}</p>
          ${list.length ? `<ul class="inv-list">${list.map((f) => `
            <li class="inv" data-file="${esc(f.id)}">
              <button class="inv-open" data-open="${esc(f.id)}" aria-label="Voir ${esc(f.name)}">
                <span class="inv-thumb">${isImage(f) ? '' : icon(isPdf(f) ? 'file' : 'clip')}</span>
                <span class="inv-text"><b>${esc(f.name)}</b><small>${sizeLabel(f.size)}, ajoutée le ${new Date(f.added).toLocaleDateString('fr-FR')}</small></span>
              </button>
              <button class="inv-del" data-del="${esc(f.id)}" aria-label="Supprimer ${esc(f.name)}">${icon('trash')}</button>
            </li>`).join('')}</ul>`
            : '<div class="empty"><b>Aucune facture ce mois-ci</b><p>Prenez-la en photo ou choisissez un PDF.</p></div>'}
          <label class="btn btn-primary btn-block btn-lg inv-add">
            ${icon('plus')}Ajouter une facture
            <input type="file" accept="image/*,application/pdf,.pdf" multiple hidden>
          </label>
          <p class="muted small">Les factures restent sur cet appareil et sont incluses dans l'export.</p>`;

        // Miniatures des images.
        for (const f of list.filter(isImage)) {
          files.getFile(f.id).then((blob) => {
            const el = body.querySelector(`[data-file="${CSS.escape(f.id)}"] .inv-thumb`);
            if (!el) return;
            if (!blob) { el.innerHTML = icon('alert'); return; }
            const u = URL.createObjectURL(blob); urls.push(u);
            el.innerHTML = `<img src="${u}" alt="">`;
          }).catch(() => {});
        }
      };

      body.addEventListener('change', async (e) => {
        const input = e.target.closest('input[type=file]');
        if (!input || !input.files.length) return;
        const picked = [...input.files];
        input.value = '';
        files.askPersist();
        let added = 0;
        for (const raw of picked) {
          if (raw.size > MAX_SIZE) { toast(`${raw.name} est trop lourd (15 Mo max)`); continue; }
          const id = uid();
          files.inProgress.add(id);
          try {
            const file = await files.shrinkImage(raw);
            await files.putFile(id, file);
            store.addInvoice(item.seriesId, item.ym, {
              id, name: file.name || 'Facture', type: file.type || 'application/octet-stream', size: file.size, added: Date.now(),
            });
            added++;
          } catch (err) {
            console.warn('Facture', err);
            toast('Impossible d\'enregistrer ce fichier');
          } finally {
            files.inProgress.delete(id);
          }
        }
        if (added) toast(added > 1 ? `${added} factures ajoutées` : 'Facture ajoutée');
        draw();
      });

      body.addEventListener('click', (e) => {
        const del = e.target.closest('[data-del]');
        if (del) {
          const f = store.invoicesOf(item.seriesId, item.ym).find((x) => x.id === del.dataset.del);
          if (!f) return;
          // Le fichier lui-même est effacé plus tard par le ménage (app.js), une fois le délai d'annulation passé.
          removeWithUndo('Facture supprimée', () => store.removeInvoice(item.seriesId, item.ym, f.id), draw);
          draw();
          return;
        }
        const open = e.target.closest('[data-open]');
        if (open) {
          const f = store.invoicesOf(item.seriesId, item.ym).find((x) => x.id === open.dataset.open);
          if (f) viewInvoice(f, ctx);
        }
      });

      draw();
    },
  });
}

/** Affiche une facture en plein écran, avec un bouton pour la partager / l'enregistrer. */
async function viewInvoice(f, ctx) {
  let blob;
  try { blob = await files.getFile(f.id); } catch (e) { blob = null; }
  if (!blob) { toast('Fichier introuvable sur cet appareil'); return; }
  const url = URL.createObjectURL(blob);
  const file = new File([blob], f.name, { type: f.type });
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  openSheet({
    title: f.name,
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000),
    render(body) {
      body.innerHTML = `
        <div class="inv-view">
          ${isImage(f) ? `<img src="${url}" alt="${esc(f.name)}">`
            : isPdf(f) ? `<iframe src="${url}" title="${esc(f.name)}"></iframe>`
            : '<div class="empty"><b>Pas d\'aperçu</b><p>Aperçu indisponible pour ce type de fichier.</p></div>'}
        </div>
        ${isImage(f) ? '<p class="muted small">Touchez la photo pour l\'agrandir, puis faites-la glisser.</p>' : ''}
        ${canShare ? `<button class="btn btn-primary btn-block" data-share>${icon('share')}Partager ou enregistrer</button>` : ''}
        <a class="btn btn-soft btn-block" href="${url}" download="${esc(f.name)}" target="_blank" rel="noopener">${icon('download')}Ouvrir ou télécharger</a>`;
      // Le zoom au pincement est désactivé dans l'app : on touche la photo pour l'agrandir.
      body.querySelector('.inv-view img')?.addEventListener('click', (e) => {
        const box = e.currentTarget.parentElement;
        const r = e.currentTarget.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width;
        const fy = (e.clientY - r.top) / r.height;
        if (box.classList.toggle('zoomed')) {
          box.scrollLeft = fx * box.scrollWidth - box.clientWidth / 2;
          box.scrollTop = fy * box.scrollHeight - box.clientHeight / 2;
        }
      });
      body.querySelector('[data-share]')?.addEventListener('click', () => {
        navigator.share({ files: [file], title: f.name }).catch(() => {});
      });
    },
  });
}
