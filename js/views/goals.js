// Création / modification d'un compte ou objectif d'épargne.
import * as store from '../store.js';
import { esc, parseAmount } from '../utils.js';
import { openSheet, confirmBox, toast, emojiPicker, colorPicker, bindPickers, EMOJIS } from '../ui.js';

export function openGoalEditor(goal) {
  const g = goal || { name: '', emoji: '🐷', color: '#8b5cf6', target: '' };
  openSheet({
    title: goal ? `${g.emoji} ${g.name}` : '🎯 Nouvel objectif',
    color: '#8b5cf6',
    render(body, close) {
      body.innerHTML = `
        <form class="form" novalidate>
          <label class="field"><span class="label">✏️ Nom du compte ou de l'objectif</span>
            <input class="input" name="gname" value="${esc(g.name)}" placeholder="Ex. Livret A, Vacances…" maxlength="40"></label>
          <label class="field"><span class="label">🎯 Montant visé (facultatif)</span>
            <input class="input" name="target" inputmode="decimal" value="${g.target ? String(g.target).replace('.', ',') : ''}" placeholder="Ex. 1 500"></label>
          <div class="field"><span class="label">😀 Icône</span>${emojiPicker('emoji', EMOJIS.savings, g.emoji)}</div>
          <div class="field"><span class="label">🎨 Couleur</span>${colorPicker('color', g.color)}</div>
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary btn-block btn-lg" type="submit">${goal ? '💾 Enregistrer' : '✅ Créer'}</button>
          ${goal ? '<button class="btn btn-ghost-danger btn-block" type="button" data-del>🗑️ Supprimer l\'objectif</button>' : ''}
        </form>`;
      const form = body.querySelector('form');
      bindPickers(form);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.gname.value.trim();
        if (!name) { form.querySelector('.form-error').textContent = 'Indiquez un nom.'; return; }
        const target = parseAmount(form.target.value);
        store.saveGoal({ ...g, name, target: target > 0 ? target : 0, emoji: form.emoji.value, color: form.color.value });
        close();
        toast(goal ? '💾 Objectif modifié' : '🎯 Objectif créé');
      });
      form.querySelector('[data-del]')?.addEventListener('click', async () => {
        close();
        const used = store.getState().series.some((s) => s.goalId === g.id);
        const ok = await confirmBox('Supprimer cet objectif ?',
          used ? 'Les versements déjà enregistrés restent comptés dans votre épargne.' : '', 'Supprimer', true);
        if (ok) { store.deleteGoal(g.id); toast('🗑️ Objectif supprimé'); }
      });
    },
  });
}
