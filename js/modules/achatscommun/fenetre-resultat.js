// Code partagé des modules Achats (« À négocier », PR 2, 03/12/2026) : la fenêtre « Résultat », UNE SEULE pour tout (page d'une facture ; table des négociations à la PR 3).
// Spec § 8 : choix « Accord obtenu » / « Le fournisseur refuse » ; prix convenu (pré-rempli) ; somme remboursée (facultative, vide au départ, l'écart rappelé à côté) ; date de fin ;
// note. Les avertissements ne refusent jamais (affichés sous la case, « Enregistrer » enregistre sans clic de plus) ; seuls refus : case illisible, prix nul ou négatif, somme négative
// (message à côté de la case, rien n'est envoyé). Aucune écriture ici : `ecrire(corps)` est fourni par la page (porte). La fenêtre reste OUVERTE si la porte refuse.
// Note seule (053, 03/12/2026) : sans résultat choisi et avec une note, le même bouton « ✓ Enregistrer » enregistre LA NOTE SEULE (`ecrireSuivi(corps)`, porte noter_suivi_decision) ; la ligne garde son état.
import { h, icone } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';
import { feuilleCommune } from './fenetre-iban.js';
import { TEXTES, CHOIX_RESULTAT, TEXTE_DATE_FIN_INFORMATION, LIBELLE_ACCORD_VALABLE, contexteResultat, libelleSomme, libellePrixConvenu, controlerResultat, corpsResultat, corpsSuivi, modeNoteSeule } from './a-negocier.js';

/**
 * `discussion` : la négociation (enDiscussion) ; `alarme` : l'alarme de l'article si on l'a (unité, noms, écart) ; `ecrire(corps)` : l'action `noter_resultat_decision` ; `ecrireSuivi(corps)` : l'action `noter_suivi_decision` (la note seule).
 * `complement` (facultatif, PR 3a) : une ligne sous l'en-tête, « Dernier prix : … · prix moyen sur N mois : … » ; quand il est donné (table des négociations, carte de Prix et hausses), la phrase
 * La phrase grise « Pour mémoire seulement… » est sous la case « Accord valable jusqu'au » dans tous les cas.
 * Corriger un résultat (lien « changer ») : la fenêtre s'ouvre pré-remplie avec le résultat en cours. Rend { ok: true, resultat } après un enregistrement réussi (`resultat.suivi` vaut true pour une note seule), sinon null.
 */
export function fenetreResultat({ discussion, alarme = null, ecrire, ecrireSuivi = null, factureId = '', details = null, detailsErreur = '', complement = '' }) {
  feuilleCommune();
  const ctx = contexteResultat(discussion, alarme, factureId, details);
  const en = ctx.resultatEnCours;
  // Première saisie : AUCUN choix coché (la personne choisit) ; « changer » : le résultat en cours est coché, avec sa date de fin et sa note (lues dans v_negociations par la page).
  const etat = { resultat: en?.resultat ?? '', prix: en?.resultat === 'obtenu' && en.prix ? en.prix : ctx.prixPropose, somme: en?.somme ?? '', dateFin: en?.dateFin ?? '', note: en ? en.note ?? '' : ctx.noteSuivi };
  let verifier = () => ({ erreurs: {}, avertissements: {} });
  return fenetreAction({
    titre: TEXTES.titreResultat, classe: 'dialogue-formulaire dialogue-resultat', libelle: TEXTES.enregistrer, pret: () => !detailsErreur,
    // Un refus de saisie est dit UNE fois, sous la case concernée (jamais en plus en bas de la fenêtre).
    messageErreur: (e) => (e?.surCase ? '' : undefined),
    contenu: (majBouton, dire) => {
      const sous = (cle) => h('p', { class: 'erreur ct-erreur-champ', role: 'alert', hidden: true, dataset: { erreurChamp: cle } });
      // D1 : l'avertissement est bien visible (icône de triangle + texte en gras moyen, couleur « attention » de l'appli) ; il ne bloque jamais.
      const avert = (cle) => h('p', { class: 'ct-avertissement', role: 'status', hidden: true, dataset: { avertissement: cle } }, icone('triangle-alert', { taille: 16 }), h('span', { class: 'ct-avertissement-texte' }));
      const zones = { choix: [sous('choix')], prix: [sous('prix'), avert('prix')], somme: [sous('somme'), avert('somme')], date: [null, avert('date')] };
      const poser = (p, texte) => { if (p) { (p.querySelector('.ct-avertissement-texte') ?? p).textContent = texte ?? ''; p.hidden = !texte; } };
      const maj = (montrerErreurs = false) => {
        const c = controlerResultat(etat, ctx);
        for (const cle of ['choix', 'prix', 'somme']) { poser(zones[cle][0], montrerErreurs ? c.erreurs[cle] : ''); poser(zones[cle][1], c.avertissements[cle]); }
        poser(zones.date[1], c.avertissements.date);
        return c;
      };
      const champ = (cle, extra) => h('input', { class: 'champ champ-court', type: 'text', inputMode: 'decimal', autocomplete: 'off', id: `res-${cle}`, dataset: { champ: cle }, ...extra });
      const champPrix = champ('prix-convenu', { value: etat.prix, oninput: (e) => { etat.prix = e.target.value; dire(null); maj(false); } });
      const champSomme = champ('somme-remboursee', { value: etat.somme, oninput: (e) => { etat.somme = e.target.value; dire(null); maj(false); } });
      const champDate = h('input', { class: 'champ champ-court champ-date', type: 'date', id: 'res-date-fin', value: etat.dateFin, dataset: { champ: 'date-fin' }, oninput: (e) => { etat.dateFin = e.target.value; dire(null); maj(false); } });
      const champNote = h('textarea', { class: 'champ', rows: 3, id: 'res-note', dataset: { champ: 'note' }, 'aria-label': 'Note (facultatif)', oninput: (e) => { etat.note = e.target.value; dire(null); maj(false); } });
      champNote.value = etat.note;
      const bloc = h('div', { class: 'pile ct-montant', dataset: { role: 'bloc-accord' }, hidden: etat.resultat !== 'obtenu' },
        h('label', { class: 'bloc-champ', for: 'res-prix-convenu' }, h('span', { class: 'etiquette' }, libellePrixConvenu(ctx.unite)), champPrix), zones.prix,
        h('label', { class: 'bloc-champ', for: 'res-somme-remboursee' }, h('span', { class: 'etiquette' }, libelleSomme(ctx.avecFacture)),
          h('span', { class: 'ct-somme' }, champSomme,
            ctx.rappel ? h('span', { class: 'aide', dataset: { role: 'ecart-rappel' } }, ctx.rappel) : null)), zones.somme,
        h('label', { class: 'bloc-champ', for: 'res-date-fin' }, h('span', { class: 'etiquette' }, `${LIBELLE_ACCORD_VALABLE} (facultatif)`), champDate), h('p', { class: 'aide', dataset: { role: 'date-fin-information' } }, TEXTE_DATE_FIN_INFORMATION), zones.date[1]);
      const choix = (valeur) => h('label', { class: 'case', dataset: { choix: valeur } },
        h('input', { type: 'radio', name: 'resultat-negociation', value: valeur, checked: etat.resultat === valeur, dataset: { resultat: valeur },
          onchange: () => { etat.resultat = valeur; bloc.hidden = valeur !== 'obtenu'; dire(null); maj(false); majBouton(); } }),
        CHOIX_RESULTAT[valeur]);
      maj(false);
      verifier = () => maj(true);
      return h('div', { class: 'pile' },
        detailsErreur ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'lecture-impossible' } }, detailsErreur) : null,
        ctx.entete ? h('p', { class: 'ct-entete', dataset: { role: 'resultat-entete' } }, h('strong', {}, ctx.entete)) : null,
        complement ? h('p', { class: 'aide', dataset: { role: 'resultat-prix-avant' } }, complement) : null,
        h('div', { class: 'pile ct-choix', role: 'radiogroup', 'aria-label': 'Résultat' }, choix('obtenu'), bloc, choix('refuse'), zones.choix),
        h('label', { class: 'bloc-champ', for: 'res-note' }, h('span', { class: 'etiquette' }, 'Note (facultatif)'), champNote));
    },
    executer: async () => {
      const c = verifier();
      const premiere = Object.values(c.erreurs)[0];
      if (premiere) { const e = new Error(premiere); e.surCase = true; throw e; }
      if (detailsErreur) { const e = new Error(detailsErreur); e.surCase = true; throw e; }
      if (modeNoteSeule(etat, ctx)) {
        if (!ecrireSuivi) throw new Error('La note seule n’est pas disponible ici : choisis un résultat.');
        await ecrireSuivi(corpsSuivi({ decisionId: discussion.decision_id, note: etat.note }));
        return { suivi: true };
      }
      return ecrire(corpsResultat({ decisionId: discussion.decision_id, resultat: etat.resultat, prix: etat.prix, somme: etat.somme, dateFin: etat.dateFin, note: etat.note }));
    },
  });
}
