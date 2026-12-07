// Module Achats « Tableau de bord 2 » (négociation des hausses, partie 1, PR B1, 01/12/2026, dessin v2 2a-2b validé + date de fin et note, décisions Q23 et Q51) : la fenêtre
// « Résultat de la négociation », commune à la carte de Prix et hausses et à l'écran Négociations. L'écriture elle-même (la porte `noter_resultat_decision`) est dans hausses.js, seul fichier du module qui écrit : la fenêtre la reçoit en paramètre (`ecrire`). La personne qui note vient du jeton vérifié par la porte, jamais du corps.
// La fenêtre reste OUVERTE si la base refuse (la phrase de la porte est dite, la saisie est gardée) ; elle ne se ferme que si l'écriture a réussi.
import { h } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { LIBELLES_RESULTAT } from '../achatscommun/negociations.js';
import { jourParis } from './hausses-logique.js';
import { nomArticle } from './negociations-logique.js';
import { erreurResultat, corpsResultat, lignePrixAvant, TEXTE_PRINCIPE, TEXTE_DATE_FIN_INFORMATION } from './fenetre-resultat-logique.js';
import { libelleUniteAchat } from '../achatscommun/unite-achat.js';

export { erreurResultat, corpsResultat, lignePrixAvant, TEXTE_PAS_UNE_BAISSE, TEXTE_DATE_PASSEE, TEXTE_PRIX_MANQUANT, TEXTE_RESULTAT_MANQUANT, TEXTE_PRINCIPE, TEXTE_DATE_FIN_INFORMATION } from './fenetre-resultat-logique.js';

/**
 * Ouvre la fenêtre. `ligne` : la négociation (ligne de v_negociations : decision_id, article, fournisseur, prix_avant…). `initial` : { resultat, prix_obtenu, date_fin, note } pour corriger un
 * résultat (la fenêtre s'ouvre pré-remplie ; un nouveau résultat archive l'ancien). `ecrire` se remplace dans les tests. Rend { ok: true } après un enregistrement réussi, sinon null.
 */
export async function fenetreResultatNegociation({ ligne, initial = null, ecrire, aujourdhui = null }) {
  const jour = aujourdhui ?? jourParis(new Date().toISOString());
  const unite = libelleUniteAchat(ligne.unite_prix) ? ` / ${libelleUniteAchat(ligne.unite_prix)}` : '';
  const etat = { resultat: initial?.resultat ?? '', prix: initial?.prix_obtenu !== null && initial?.prix_obtenu !== undefined ? String(initial.prix_obtenu).replace('.', ',') : '', dateFin: initial?.date_fin ?? '', note: initial?.note ?? '' };
  const prixDecision = ligne.prix_avant;
  return fenetreAction({
    titre: 'Résultat de la négociation', classe: 'dialogue-formulaire dialogue-resultat-negociation',
    libelle: '✓ Enregistrer le résultat',
    pret: () => etat.resultat === 'refuse' || (etat.resultat === 'obtenu' && String(etat.prix).trim() !== ''),
    contenu: (majBouton, dire) => {
      const champPrix = h('input', { class: 'champ champ-court', type: 'text', inputMode: 'decimal', autocomplete: 'off', value: etat.prix, id: 'resultat-prix', dataset: { champ: 'prix-obtenu' },
        oninput: (e) => { etat.prix = e.target.value; dire(null); majBouton(); } });
      const champDate = h('input', { class: 'champ champ-court champ-date', type: 'date', value: etat.dateFin, id: 'resultat-date-fin', dataset: { champ: 'date-fin' }, min: jour, oninput: (e) => { etat.dateFin = e.target.value; dire(null); } });
      const champNote = h('textarea', { class: 'champ', rows: 3, id: 'resultat-note', dataset: { champ: 'note' }, 'aria-label': 'Note (facultatif)', oninput: (e) => { etat.note = e.target.value; } }, etat.note);
      const principe = h('p', { class: 'aide', dataset: { role: 'resultat-principe' }, hidden: etat.resultat !== 'obtenu' }, TEXTE_PRINCIPE);
      const blocObtenu = h('div', { class: 'pile resultat-obtenu', dataset: { role: 'bloc-obtenu' }, hidden: etat.resultat !== 'obtenu' },
        h('label', { class: 'bloc-champ', for: 'resultat-prix' }, h('span', { class: 'etiquette' }, `Prix obtenu (€ HT${unite})`), champPrix),
        h('label', { class: 'bloc-champ', for: 'resultat-date-fin' }, h('span', { class: 'etiquette' }, 'Accord valable jusqu’au (facultatif)'), champDate),
        h('p', { class: 'aide', dataset: { role: 'date-fin-information' } }, TEXTE_DATE_FIN_INFORMATION));
      const choix = (valeur) => h('label', { class: 'case', dataset: { choix: valeur } },
        h('input', { type: 'radio', name: 'resultat-negociation', value: valeur, checked: etat.resultat === valeur, dataset: { resultat: valeur },
          onchange: () => { etat.resultat = valeur; blocObtenu.hidden = valeur !== 'obtenu'; principe.hidden = valeur !== 'obtenu'; dire(null); majBouton(); if (valeur === 'obtenu') champPrix.focus(); } }),
        LIBELLES_RESULTAT[valeur]);
      // Dessin v2 2a : les deux choix l'un sous l'autre, le champ du prix (court) sous « J'ai obtenu un prix », pas de titre « Résultat ».
      return h('div', { class: 'pile' },
        h('p', { class: 'aide', dataset: { role: 'resultat-article' } }, h('strong', {}, nomArticle(ligne)), ligne.fournisseur ? ` · ${ligne.fournisseur}` : ''),
        h('p', { class: 'aide', dataset: { role: 'resultat-prix-avant' } }, lignePrixAvant(ligne)),
        h('div', { class: 'pile choix-resultat', role: 'radiogroup', 'aria-label': 'Résultat' }, choix('obtenu'), blocObtenu, choix('refuse')),
        h('label', { class: 'bloc-champ', for: 'resultat-note' }, h('span', { class: 'etiquette' }, 'Note (facultatif)'), champNote),
        principe);
    },
    executer: async () => {
      const e = erreurResultat({ resultat: etat.resultat, prix: etat.prix, dateFin: etat.dateFin, prixDecision, aujourdhui: jour });
      if (e) throw new Error(e);
      const corps = corpsResultat({ decisionId: ligne.decision_id, resultat: etat.resultat, prix: etat.prix, dateFin: etat.dateFin, note: etat.note });
      return ecrire(corps);
    },
  });
}
