// Code partagé des modules Achats (« À négocier ») : la fenêtre « Résultat », UNE SEULE pour tout (page d'une facture, table des négociations, carte de Prix et hausses, fiche du fournisseur).
// Décision du 06/12/2026 : UNE question, « À quel prix la négociation a-t-elle abouti ? » (pré-remplie avec le prix actuel), et une note facultative. Plus de choix « accord / refus », plus de
// somme remboursée ni de date de fin saisies ; celles déjà notées sont RENVOYÉES telles quelles quand on corrige un prix (rien n'est effacé). L'avertissement « plus haut » ne refuse jamais.
// Aucune écriture ici : `ecrire(corps)` est fourni par la page (porte). La fenêtre reste OUVERTE si la porte refuse. Note seule (053) : « Garder la note, on négocie encore », `ecrireSuivi(corps)` ; la ligne garde son état.
import { h, icone } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';
import { feuilleCommune } from './feuille-commune.js';
import { lireHausseArticle } from './a-negocier-donnees.js';
import { formater } from './formats-prix.js';
import { TEXTES, contexteResultat, controlerResultat, corpsResultat, corpsSuivi, modeNoteSeule, lireSaisie, francais, MESSAGES_CHAMPS } from './a-negocier.js';
import { libelleUniteAchat } from './unite-achat.js';

/**
 * `discussion` : la négociation (enDiscussion) ; `alarme` : l'alarme de l'article si on l'a (unité, noms, écart) ; `ecrire(corps)` : l'action `noter_resultat_decision` ; `ecrireSuivi(corps)` : l'action `noter_suivi_decision` (la note seule).
 * `complement` : une ligne sous l'en-tête, « Dernier prix : … · prix moyen sur N mois : … ».
 * Corriger un résultat : la fenêtre s'ouvre pré-remplie avec le prix et la note en cours. Rend { ok: true, resultat } après un enregistrement réussi (`resultat.suivi` vaut true pour une note seule), sinon null (aussi quand la note n'a pas changé).
 */
let enOuverture = false; // un double clic pendant la lecture du dernier prix n'ouvre qu'une fenêtre
export async function fenetreResultat({ discussion, alarme = null, ecrire, ecrireSuivi = null, factureId = '', details = null, detailsErreur = '', complement = '' }) {
  feuilleCommune();
  if (enOuverture) return null;
  enOuverture = true;
  // Le dernier prix PAYÉ (v_hausses_etat) : proposé dans la case et écrit « Dernier prix » ; illisible : le prix du jour de la décision.
  let hausse = null;
  try { hausse = await lireHausseArticle(discussion.article_fournisseur_id); } finally { enOuverture = false; }
  const dernierPaye = hausse?.prix_dernier === null || hausse?.prix_dernier === undefined || !Number.isFinite(Number(hausse.prix_dernier)) ? null : Number(hausse.prix_dernier);
  const ctx = contexteResultat(discussion, alarme, factureId, details, dernierPaye);
  if (dernierPaye !== null) {
    const u = libelleUniteAchat(alarme?.unite_prix) ? ` / ${libelleUniteAchat(alarme.unite_prix)}` : '';
    const jour = String(hausse.date_dernier ?? '').match(/^\d{4}-(\d\d)-(\d\d)/);
    complement = [`Dernier prix : ${formater(dernierPaye, 'prix')}${u}${jour ? ` le ${jour[2]}/${jour[1]}` : ''}`, ...(complement ? complement.split(' · ').slice(1) : [])].join(' · ');
  }
  const en = ctx.resultatEnCours;
  const etat = { resultat: 'obtenu', prix: en?.resultat === 'obtenu' && en.prix ? en.prix : ctx.prixPropose, somme: en?.somme ?? '', dateFin: en?.dateFin ?? '', note: en ? en.note ?? '' : ctx.noteSuivi };
  let verifier = () => ({ erreurs: {} });
  let direNoteVide = () => {};
  // Clore est toujours un geste explicite : le bouton principal dit le prix, et reste grisé tant que le prix est vide ou illisible. La touche Entrée n'écrit rien (aucun formulaire).
  const prixValide = () => !controlerResultat(etat, ctx).erreurs.prix;
  const libelleDe = () => {
    // Le montant écrit est celui qui part (4 décimales au plus), avec la règle de la case.
    const montant = prixValide() ? `${francais(Math.round(lireSaisie(etat.prix) * 10000) / 10000)}\u00a0€` : '';
    if (en) return montant ? `${TEXTES.corrigerPrix} : ${montant}` : TEXTES.corrigerPrix;
    return montant ? `${TEXTES.clore} à ${montant}` : TEXTES.clore;
  };
  const refusSurCase = (message) => { const e = new Error(message); e.surCase = true; return e; };
  // « Garder la note, on négocie encore » : seulement tant que la négociation est ouverte (jamais en correction d'un prix). La note seule, le prix n'est pas enregistré.
  const garderNote = !en && ctx.noteSeule && ecrireSuivi
    ? { libelle: TEXTES.garderNote, executer: async () => {
      if (detailsErreur) throw refusSurCase(detailsErreur);
      if (!modeNoteSeule({ ...etat, resultat: '' }, ctx)) { direNoteVide(); throw refusSurCase(MESSAGES_CHAMPS.noteVide); }
      if (etat.note.trim() === ctx.noteSuivi.trim()) return { inchange: true }; // note relue, pas touchée : rien à écrire, rien à annoncer
      await ecrireSuivi(corpsSuivi({ decisionId: discussion.decision_id, note: etat.note }));
      return { suivi: true };
    } }
    : null;
  const fait = await fenetreAction({
    titre: TEXTES.titreResultat, classe: 'dialogue-formulaire dialogue-resultat', libelle: libelleDe(), libelleDe, autre: garderNote, pret: () => !detailsErreur && prixValide(),
    // Un refus de saisie est dit UNE fois, sous la case concernée (jamais en plus en bas de la fenêtre).
    messageErreur: (e) => (e?.surCase ? '' : undefined),
    contenu: (majBouton, dire) => {
      const sous = (cle) => h('p', { class: 'erreur ct-erreur-champ', role: 'alert', hidden: true, dataset: { erreurChamp: cle } });
      // D1 : l'avertissement est bien visible (icône de triangle + texte en gras moyen, couleur « attention » de l'appli) ; il ne bloque jamais.
      const avert = h('p', { class: 'ct-avertissement', role: 'status', hidden: true, dataset: { avertissement: 'prix' } }, icone('triangle-alert', { taille: 16 }), h('span', { class: 'ct-avertissement-texte' }));
      const erreurPrix = sous('prix');
      const erreurNote = sous('note');
      const poser = (p, texte) => { (p.querySelector('.ct-avertissement-texte') ?? p).textContent = texte ?? ''; p.hidden = !texte; };
      const maj = (montrerErreurs = false) => {
        const c = controlerResultat(etat, ctx);
        poser(erreurPrix, montrerErreurs ? c.erreurs.prix : '');
        poser(erreurNote, '');
        poser(avert, c.avertissements.prix);
        return c;
      };
      // Le bouton principal étant grisé sur un prix refusé, la raison se dit sous la case dès la frappe.
      const champPrix = h('input', { class: 'champ champ-court', type: 'text', inputMode: 'decimal', autocomplete: 'off', id: 'res-prix-convenu', value: etat.prix, dataset: { champ: 'prix-convenu' }, oninput: (e) => { etat.prix = e.target.value; dire(null); maj(true); majBouton(); } });
      const champNote = h('textarea', { class: 'champ', rows: 3, id: 'res-note', dataset: { champ: 'note' }, 'aria-label': 'Note (facultatif)', oninput: (e) => { etat.note = e.target.value; dire(null); poser(erreurNote, ''); } });
      champNote.value = etat.note;
      maj(false);
      verifier = () => maj(true);
      direNoteVide = () => poser(erreurNote, MESSAGES_CHAMPS.noteVide);
      return h('div', { class: 'pile' },
        detailsErreur ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'lecture-impossible' } }, detailsErreur) : null,
        ctx.entete ? h('p', { class: 'ct-entete', dataset: { role: 'resultat-entete' } }, h('strong', {}, ctx.entete)) : null,
        complement ? h('p', { class: 'aide', dataset: { role: 'resultat-prix-avant' } }, complement) : null,
        ctx.rappel ? h('p', { class: 'aide', dataset: { role: 'ecart-rappel' } }, ctx.rappel) : null,
        h('div', { class: 'pile' },
          h('label', { class: 'bloc-champ', for: 'res-prix-convenu' }, h('span', { class: 'etiquette' }, `${TEXTES.questionPrix} (€ HT / ${ctx.unite})`), champPrix), erreurPrix, avert),
        h('label', { class: 'bloc-champ', for: 'res-note' }, h('span', { class: 'etiquette' }, 'Note (facultatif)'), champNote),
        erreurNote);
    },
    executer: async () => {
      const c = verifier();
      if (c.erreurs.prix) throw refusSurCase(c.erreurs.prix);
      if (detailsErreur) throw refusSurCase(detailsErreur);
      return ecrire(corpsResultat({ decisionId: discussion.decision_id, resultat: 'obtenu', prix: etat.prix, somme: etat.somme, dateFin: etat.dateFin, note: etat.note }));
    },
  });
  return fait?.resultat?.inchange ? null : fait;
}
