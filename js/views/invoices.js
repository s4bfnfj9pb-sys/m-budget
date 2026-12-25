// Factures jointes à une dépense fixe, pour un mois donné.
import * as store from '../store.js';
import * as files from '../files.js';
import { esc, euro, uid, monthLabel } from '../utils.js';
import { icon } from '../icons.js';
import { openSheet, confirmBox, toast } from '../ui.js';

const MAX_SIZE = 15 * 1024 * 1024; // 15 Mo par fichier

const sizeLabel = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
const isImage = (f) => f.type.startsWith('image/');
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Ouvre la feuille « Factures » d'une dépense fixe (item = occurrence du mois). */
export function openInvoices(item, ctx) {
  const urls = [];
  openSheet({
    title: `Factures · ${item.name}`,
    color: ctx.color,
    onClose: () => setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000),
    render(body) {
      const draw = async () => {
        const list = store.invoicesOf(item.seriesId, item.ym);
        body.innerHTML = `
          <p class="muted small center">${esc(item.name)} · ${euro(item.amount)} · ${monthLabel(item.ym)}</p>
          ${list.length ? `<ul class="inv-list">${list.map((f) => `
            <li class="inv" data-file="${esc(f.id)}">
              <button class="inv-open" data-open="${esc(f.id)}" aria-label="Voir ${esc(f.name)}">
                <span class="inv-thumb">${isImage(f) ? '' : icon(isPdf(f) ? 'file' : 'clip')}</span>
                <span class="inv-text"><b>${esc(f.name)}</b><small>${sizeLabel(f.size)} · ajoutée le ${new Date(f.added).toLocaleDateString('fr-FR')}</small></span>
              </button>
              <button class="inv-del" data-del="${esc(f.id)}" aria-label="Supprimer ${esc(f.name)}">${icon('trash')}</button>
            </li>`).join('')}</ul>`
            : '<div class="empty small-empty"><p>Aucune facture pour ce mois.</p></div>'}
          <label class="btn btn-primary btn-block btn-lg inv-add">
            ${icon('plus')}Ajouter une facture
            <input type="file" accept="image/*,application/pdf,.pdf" multiple hidden>
          </label>
          <p class="muted small center">Photo, image ou PDF. Les factures restent sur ce téléphone et sont incluses dans l'export.</p>`;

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

      body.addEventListener('click', async (e) => {
        const del = e.target.closest('[data-del]');
        if (del) {
          const f = store.invoicesOf(item.seriesId, item.ym).find((x) => x.id === del.dataset.del);
          if (!f) return;
          if (!await confirmBox('Supprimer cette facture ?', `« ${f.name} » sera supprimée de l'app.`, 'Supprimer', true)) return;
          store.removeInvoice(item.seriesId, item.ym, f.id);
          files.deleteFile(f.id).catch(() => {});
          toast('Facture supprimée');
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
    color: ctx.color,
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000),
    render(body) {
      body.innerHTML = `
        <div class="inv-view">
          ${isImage(f) ? `<img src="${url}" alt="${esc(f.name)}">`
            : isPdf(f) ? `<iframe src="${url}" title="${esc(f.name)}"></iframe>`
            : '<div class="empty"><p>Aperçu indisponible pour ce type de fichier.</p></div>'}
        </div>
        ${isImage(f) ? '<p class="muted small center">Touche la photo pour l\'agrandir, puis fais-la glisser.</p>' : ''}
        ${canShare ? `<button class="btn btn-primary btn-block" data-share>${icon('share')}Partager ou enregistrer</button>` : ''}
        <a class="btn btn-soft btn-block" href="${url}" download="${esc(f.name)}" target="_blank" rel="noopener">${icon('download')}Ouvrir / télécharger</a>`;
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
