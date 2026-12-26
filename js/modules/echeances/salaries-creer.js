// Module Échéances (E2) : la petite fenêtre « + Salarié » (nom, et poste depuis la page Salariés).
import { h, dialogue, toast } from '../../os/ui.js';
import { donnees, messageRefus } from './donnees.js';
import { champ } from './commun.js';
import { creerSalarieAuRepertoire, estDoublon } from './salaries-repertoire.js';

/** Rend { id, libelle } du salarié créé, ou null. */
export async function fenetreSalarieNeuf({ nom = '', avecPoste = false } = {}) {
  const nomEntree = h('input', { type: 'text', class: 'champ', maxlength: '200', value: nom, 'aria-label': 'Nom', autocomplete: 'off', dataset: { cle: 'nom' } });
  const poste = h('input', { type: 'text', class: 'champ', maxlength: '80', 'aria-label': 'Poste', autocomplete: 'off', dataset: { cle: 'poste' } });
  const cNom = champ('Nom', nomEntree, { role: 'nom' });
  let bouton = null;
  let malgreTout = false;
  let cree = null;
  // Un doublon de nom n'est pas une erreur : c'est « attention » (orange), on peut créer quand même.
  const direNom = (t, doublon = false) => { cNom.dire(t); cNom.element.querySelector('.erreur').classList.toggle('ech-doublon', doublon); };
  const libelle = (t) => { if (bouton) bouton.textContent = t; };
  nomEntree.addEventListener('input', () => { if (malgreTout) { malgreTout = false; libelle('Créer'); direNom(''); } });
  const r = await dialogue({
    titre: 'Créer un salarié', classe: 'dialogue-formulaire', contenu: h('div', { class: 'pile' }, cNom.element, avecPoste ? champ('Poste (facultatif)', poste, { role: 'poste' }).element : null),
    auMontage: ({ boutons }) => { bouton = boutons[1]; },
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Créer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      direNom('');
      const n = nomEntree.value.trim();
      if (!n) { direNom('Donne un nom.'); return false; }
      let id;
      try { id = await creerSalarieAuRepertoire(n, { confirmerDoublon: malgreTout }); } catch (e) {
        if (estDoublon(e)) { malgreTout = true; libelle('Créer quand même'); }
        direNom(e?.message || messageRefus(e), estDoublon(e));
        return false;
      }
      cree = { id, libelle: n };
      // La personne existe : un poste en échec ne doit pas la faire recréer.
      if (poste.value.trim()) {
        try { await donnees.reglerDossier(id, { poste: poste.value.trim() }); } catch { toast('Le salarié est créé, mais le poste n’a pas été enregistré. Saisis-le sur sa fiche.', { type: 'erreur', duree: 8000 }); }
      }
      return true;
    } }],
  });
  return r === 'ok' ? cree : null;
}
