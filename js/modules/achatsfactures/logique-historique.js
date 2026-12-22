// Module Achats « Factures », H2 (18/12/2026, dessin historique-4 validé comme EXEMPLE) : les MOTS de l'écran « Historique » (gabarit commun js/os/historique-gabarit.js). Logique PURE,
// testée sans navigateur (tests/achats-historique-logique.test.js). AUCUNE règle métier : « défaisable », « défait » et leur raison viennent du serveur (porte `historique_achats`).
// Les mots RÉUTILISENT ceux de l'existant (même information, même mot) : champs et valeurs de corrections-logique.js, catégories et « Où ? » de affectation-mots.js, motifs de rejet
// de rejet-logique.js. Aucun des mots retirés le 12/12 (voir le test H2-26) ; « accepter » s'écrit « Agence choisie ».
import { canalDe } from '../../os/historique-gabarit-logique.js';
import { libelleDuChamp, afficherValeur, BULLE_NON_LU, BULLE_NON_CONSERVE, BULLE_AJOUTEE } from './corrections-logique.js';
import { motCategorie, MOTS_OU } from './affectation-mots.js';
import { euros } from './logique.js';
import { TEXTES_FICHE_REJETEE } from './fiche-rejetee-logique.js';

export const ROUTE_HISTORIQUE_ACHATS = 'achatsfactures/historique';
/** Le nom de l'action de lecture de la porte (route POST /action/historique_achats). Même chaîne que functions/src/base/historique-achats.js (un test les compare). */
export const ACTION_HISTORIQUE_ACHATS = 'historique_achats';

export const TEXTES_HISTORIQUE_ACHATS = Object.freeze({
  titre: 'Historique',
  recherche: 'Rechercher (fournisseur, n° de facture…)',
  chargement: 'Lecture de l’historique…',
  pasInstalle: 'L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.',
  rienDefait: 'Rien n’a été défait.',
  rejetAnnule: 'Rejet annulé',
  titreRemettre: 'Remettre la valeur lue ?',
  remettre: 'Remettre la valeur lue',
  aucuneValeurLue: 'aucune valeur lue',
  celleLigneSeulement: 'Cette ligne seulement.',
  reessaieInstant: 'Réessaie dans un instant.',
});
const T = TEXTES_HISTORIQUE_ACHATS;

// ————— Bulles (ⓘ) —————
export const BULLES_HISTORIQUE_ACHATS = Object.freeze({
  facture: 'La facture n’a pas pu être lue. À compléter dans la fiche de la facture.',
  factureIntrouvable: 'La facture de ce changement n’a pas été retrouvée.',
  chantier: 'Chantier introuvable : il a peut-être été retiré.',
  motif: 'Aucun motif n’a été noté pour cette décision.',
  remplacee: 'Une correction plus récente a remplacé celle-ci sur le même champ.',
  pasIci: 'Ce changement ne se défait pas d’ici.',
  suiteAccepter: 'Pour revenir en arrière, rouvre la facture dans sa fiche.',
  suiteRouverte: 'Pour décider à nouveau, ouvre la facture dans sa fiche.',
  suiteRejetAnnule: 'Pour rejeter à nouveau, ouvre la facture dans sa fiche.',
  suiteAffecter: 'Pour changer l’affectation, ouvre la facture, étape « Chantiers ».',
  suiteCorriger: 'Pour corriger à nouveau, ouvre la facture dans sa fiche.',
  suiteLogiciel: 'Il a été fait par le logiciel.',
});
const B = BULLES_HISTORIQUE_ACHATS;

// ————— Qui —————
/** { personne : l'adresse e-mail (sinon null : « – ⓘ »), canal }. */
export const quiHistorique = (e) => ({ personne: typeof e.qui === 'string' && e.qui.includes('@') ? e.qui : null, canal: canalDe(e.par_ou) });
const parLeLogiciel = (e) => ['Automatique', 'Installation'].includes(canalDe(e.par_ou));

// ————— Ce qui s'est passé —————
/** Les champs dont le mot s'accorde au féminin : « Date corrigée », « Ligne 3 · quantité corrigée » (liste fermée, testée). */
export const CHAMPS_FEMININS = Object.freeze(['date_facture', 'montant_tva', 'ligne_designation', 'ligne_quantite', 'ligne_unite', 'ligne_remise_pct', 'ligne_taux_tva']);
const lignesDe = (e) => (e.ligne_id && Number.isInteger(e.ligne_position) ? [{ id: e.ligne_id, position: e.ligne_position }] : []);
const champDe = (e) => libelleDuChamp({ champ: e.champ, ligne_id: e.ligne_id, genre: e.action }, lignesDe(e));
const accord = (e) => (CHAMPS_FEMININS.includes(e.champ) ? 'corrigée' : 'corrigé');
const avec = (debut, motif) => (motif ? `${debut} : ${motif}` : debut);
/** Le suffixe d'une affectation : niveau, reprise du chantier de la fiche. */
function suffixeAffectation(e) {
  let s = '';
  if (e.niveau === 'bon' && e.bon_numero) s += ` (bon ${e.bon_numero})`;
  else if (e.niveau === 'ligne' && Number.isInteger(e.ligne_position)) s += ` (ligne ${e.ligne_position})`;
  if (e.origine === 'cadre_chantier') s += ' (reprise du chantier de la fiche)';
  return s;
}
function phraseAffectation(e) {
  const fin = suffixeAffectation(e);
  if (e.reponse === 'comme_au_dessus') return `Reprend l’affectation du dessus${fin}`;
  if (e.reponse === 'a_choisir') return `Remise à choisir${fin}`;
  if (e.question === 'quoi') {
    const mot = motCategorie(e.categorie);
    return `Catégorie : ${mot ?? '–'}${fin}`;
  }
  if (e.reponse === 'chantier') return e.chantier ? `Affectée au chantier « ${e.chantier} »${fin}` : `Affectée à un chantier${fin}`;
  if (e.reponse === 'stock') return `Affectée au ${MOTS_OU.stock.toLowerCase()}${fin}`;
  if (e.reponse === 'aucun') return `Affectée à aucun chantier${fin}`;
  if (e.reponse === 'partage') return `Partagée entre ${Number.isInteger(e.parts) ? e.parts : 'plusieurs'} chantiers${fin}`;
  return `Modifiée${fin}`;
}
/** La bulle quand la valeur lue manque (mêmes mots que l'écran « Corrections ») ; ligne ajoutée à la main : rien n'a été lu. */
const bulleValeurLue = (e) => (e.action === 'ajout_ligne' ? BULLE_AJOUTEE : !e.par_ou ? BULLE_NON_CONSERVE : BULLE_NON_LU);
/**
 * La phrase d'un changement. Rend { phrase, barre, manque } : `manque` = { intro, bulle, nom } quand une information attendue manque (la valeur lue d'une correction, le motif d'une décision) :
 * la vue écrit alors `intro` puis « – ⓘ » (bulle = pourquoi) APRÈS la phrase ; sinon null.
 */
export function motsHistorique(e) {
  const barre = e.defait === true;
  let phrase;
  let manque = null;
  const sansMotif = () => ({ intro: ' : ', bulle: B.motif, nom: 'Motif' });
  switch (e.action) {
    case 'accepter': phrase = e.malgre_alerte ? avec('Agence choisie malgré une alerte', e.motif) : 'Agence choisie'; break;
    case 'refuser':
      phrase = avec('Facture rejetée', e.motif);
      if (e.original_numero) phrase += ` (original : facture ${e.original_numero})`;
      if (!e.motif) manque = sansMotif();
      break;
    case 'rouverte': phrase = avec('Facture rouverte', e.motif); if (!e.motif) manque = sansMotif(); break;
    case 'rejet_annule': phrase = avec('Rejet annulé', e.motif); if (!e.motif) manque = sansMotif(); break;
    case 'correction': {
      const champ = champDe(e);
      const nouvelle = afficherValeur(e.champ, e.valeur) ?? 'effacé';
      const lue = afficherValeur(e.champ, e.valeur_lue);
      phrase = lue !== null ? `${champ} ${accord(e)} : ${lue} → ${nouvelle}` : `${champ} ${accord(e)} : ${nouvelle}`;
      if (lue === null) manque = { intro: ' · valeur lue : ', bulle: bulleValeurLue(e), nom: 'Valeur lue' };
      break;
    }
    case 'retour_lue': phrase = `${champDe(e)} remis à la valeur lue`; break;
    case 'ajout_ligne': phrase = 'Ligne ajoutée à la main'; break;
    case 'affecter': phrase = phraseAffectation(e); break;
    // 143 (garde-fou G4) : « Agence changée : <ancienne agence> → <nouvelle agence> » ; un nom absent s'écrit « – ».
    case 'changer_agence': phrase = `Agence changée : ${e.valeur_lue || '–'} → ${e.valeur || '–'}`; break;
    default: phrase = 'Modifiée';
  }
  return { phrase, barre, manque };
}

// ————— Sur quoi —————
/** Le montant : « 250,00 € » ; un avoir s'écrit avec le trait court « -100,00 € » (U+002D, jamais le vrai signe moins que `toLocaleString` pourrait rendre) ; null sans montant. */
export function montantAffiche(e) {
  if (!Number.isInteger(e.montant)) return null;
  const abs = euros(Math.abs(e.montant) / 100);
  return (e.avoir === true || e.montant < 0) && e.montant !== 0 ? `-${abs}` : abs;
}
/**
 * Ce que l'écran montre dans « Sur quoi » (sans aucun nœud : la vue fabrique les « – ⓘ ») : { nom, details, ouvrir }.
 * `nom` et chaque détail : { texte } ou { manque: bulle, nom: libellé de la case }. `ouvrir` : 'facture' (la fiche de la facture) ou null (facture non retrouvée).
 */
export function surQuoi(e) {
  const manque = (bulle, nom) => ({ manque: bulle, nom });
  if (!e.facture_id || e.facture_trouvee === false) {
    // La facture n'est plus lisible : le nom est « – ⓘ », le reste (chantier d'une affectation) reste visible.
    return { nom: manque(B.factureIntrouvable, 'Fournisseur'), details: [], ouvrir: null };
  }
  const nom = e.fournisseur ? { texte: e.fournisseur } : manque(B.facture, 'Fournisseur');
  const numero = e.numero ? { texte: e.numero } : manque(B.facture, 'Numéro');
  const m = montantAffiche(e);
  const montant = m !== null ? { texte: m } : manque(B.facture, 'Montant');
  const details = [numero, montant];
  if (e.action === 'affecter' && e.question === 'ou' && e.reponse === 'chantier' && !e.chantier) details.push(manque(B.chantier, 'Chantier'));
  return { nom, details, ouvrir: 'facture' };
}
/** Ce que lit la recherche : fournisseur, numéro, phrase, adresse e-mail, chantier. */
export const texteRechercheHistorique = (e) => [e.fournisseur, e.numero, motsHistorique(e).phrase, e.qui, e.chantier].filter(Boolean).join(' ');

// ————— Défaire —————
/** « Remettre la valeur lue : <champ>, <fournisseur>, <numéro> ? La valeur lue sur la facture (<…>) sera remise ; la correction reste dans l'historique. » (+ « Cette ligne seulement. » dans un lot). */
export function phraseRemettreValeurLue(e) {
  const morceaux = [champDe(e), e.fournisseur, e.numero].filter(Boolean).join(', ');
  const lue = afficherValeur(e.champ, e.valeur_lue) ?? T.aucuneValeurLue;
  const lot = e.lot_id ? ` ${T.celleLigneSeulement}` : '';
  return `Remettre la valeur lue : ${morceaux} ? La valeur lue sur la facture (${lue}) sera remise ; la correction reste dans l’historique.${lot}`;
}
/** La bulle du ⓘ de la dernière colonne ; null si le changement se défait ou s'il est déjà défait (phrase barrée). */
export function bulleNonDefaisableHistorique(e) {
  if (e.defaisable === true || e.defait === true || e.raison === 'deja_defait') return null;
  if (e.raison === 'remplacee') return B.remplacee;
  let suite = '';
  if (e.action === 'accepter') suite = B.suiteAccepter;
  else if (e.action === 'rouverte') suite = B.suiteRouverte;
  else if (e.action === 'rejet_annule') suite = B.suiteRejetAnnule;
  else if (e.action === 'affecter') suite = B.suiteAffecter;
  else if (['retour_lue', 'ajout_ligne'].includes(e.action)) suite = B.suiteCorriger;
  else if (parLeLogiciel(e)) suite = B.suiteLogiciel;
  return suite ? `${B.pasIci} ${suite}` : B.pasIci;
}
/** Le refus de « Défaire » une correction : « Rien n'a été défait. » + la raison de la porte. */
export function refusDefaireHistorique(erreur) {
  // Les gestes passent par la couche des actions (ErreurAction) : un refus de la porte porte son code (`defaire_impossible`, `a_change`…) et sa phrase ; une panne de réseau ou une erreur sans code : « Réessaie ».
  const raison = typeof erreur?.code === 'string' && !['reseau', 'reponse_inattendue', 'delai'].includes(erreur.code) && typeof erreur?.message === 'string' && erreur.message ? erreur.message : T.reessaieInstant;
  return `${T.rienDefait} ${raison}`;
}
/** Le texte du toast après une annulation de rejet réussie : la phrase de la porte si elle a une `raison`, sinon « Rejet annulé » tout court (jamais le mot d'état de la fiche, qu'on n'a pas). */
export const texteToastRejetAnnule = (reponse, texteFin) => (reponse && typeof reponse === 'object' && reponse.raison ? texteFin(reponse, null) : T.rejetAnnule);
export { TEXTES_FICHE_REJETEE };

// ————— Filtres (cases de la fenêtre « Filtres ») —————
export const TYPES_CHANGEMENT = Object.freeze([
  { valeur: 'decisions', libelle: 'Décisions', actions: ['accepter', 'refuser', 'rouverte', 'rejet_annule'] },
  { valeur: 'corrections', libelle: 'Corrections', actions: ['correction', 'retour_lue', 'ajout_ligne', 'changer_agence'] }, // changer_agence : 143
  { valeur: 'affectations', libelle: 'Chantiers et catégories', actions: ['affecter'] },
  { valeur: 'automatique', libelle: 'Automatique', actions: [] },
].map((t) => Object.freeze({ ...t, actions: Object.freeze(t.actions) })));
/** Les types d'une entrée (une entrée automatique est aussi de son type d'action). Une action inconnue n'a que, éventuellement, « Automatique ». */
export function typesDe(e) {
  const types = TYPES_CHANGEMENT.filter((t) => t.actions.includes(e.action)).map((t) => t.valeur);
  if (parLeLogiciel(e)) types.push('automatique');
  return types;
}
export const LOGICIEL = '__logiciel';
export const LIBELLE_LOGICIEL = 'Le logiciel';
const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
/** Les deux filtres de l'écran : « Type de changement » et « Qui » (les adresses chargées, triées, plus « Le logiciel »). */
export const FILTRES_HISTORIQUE_ACHATS = Object.freeze([
  Object.freeze({
    cle: 'types', libelle: 'Type de changement',
    options: () => TYPES_CHANGEMENT.map((t) => ({ valeur: t.valeur, libelle: t.libelle })),
    garde: (e, cochees) => typesDe(e).some((t) => cochees.includes(t)),
  }),
  Object.freeze({
    cle: 'qui', libelle: 'Qui',
    options: (entrees) => {
      const adresses = [...new Set((entrees ?? []).map((e) => quiHistorique(e).personne).filter(Boolean))].sort(collateur.compare);
      const logiciel = (entrees ?? []).some((e) => !quiHistorique(e).personne);
      return [...adresses.map((a) => ({ valeur: a, libelle: a })), ...(logiciel ? [{ valeur: LOGICIEL, libelle: LIBELLE_LOGICIEL }] : [])];
    },
    garde: (e, cochees) => cochees.includes(quiHistorique(e).personne ?? LOGICIEL),
  }),
]);

// ————— Erreurs de lecture —————
const PORTE_ABSENTE = ['action_inconnue', 'introuvable'];
/** La lecture a échoué : null (texte d'erreur du gabarit avec « Réessayer ») ou { texte, reessayer, acces }. Porte absente (serveur pas à jour) : pas de « Réessayer ». */
export function erreurHistorique(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  if (PORTE_ABSENTE.includes(code) && (erreur?.statut === 404 || erreur?.code === 'refus')) return { texte: T.pasInstalle, reessayer: false, acces: false };
  if (erreur?.statut === 401 || erreur?.statut === 403 || ['jeton_absent', 'jeton_expire', 'jeton_invalide'].includes(erreur?.code)) return { texte: '', reessayer: false, acces: true };
  if (code === 'trop_de_lignes') return { texte: 'Trop de lignes à lire pour dire ce qui se défait : réduis la période.', reessayer: false, acces: false };
  if (code === 'porte_non_branchee') return { texte: 'La base n’est pas encore branchée pour cette maison.', reessayer: false, acces: false };
  return null;
}
