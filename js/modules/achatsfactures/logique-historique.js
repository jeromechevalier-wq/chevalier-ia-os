// Module Achats « Factures », H2 (18/12/2026, dessin historique-4 validé comme EXEMPLE) : les MOTS de l'écran « Historique » (gabarit commun js/os/historique-gabarit.js). Logique PURE,
// testée sans navigateur (tests/achats-historique-logique.test.js). AUCUNE règle métier : « défait » vient du serveur (porte `historique_achats`). 22/12/2026 : plus de « Défaire » dans l'historique.
// 29/12/2026 : une seule action sur une ligne, « Remettre » une pièce supprimée (elle remplace la fenêtre « Supprimés » de la liste).
// Les mots RÉUTILISENT ceux de l'existant (même information, même mot) : champs et valeurs de corrections-logique.js, catégories et « Où ? » de affectation-mots.js, motifs de rejet
// de rejet-logique.js. Aucun des mots retirés le 12/12 (voir le test H2-26) ; « accepter » s'écrit « Agence choisie ».
import { canalDe } from '../../os/historique-gabarit-logique.js';
import { libelleDuChamp, afficherValeur, BULLE_NON_LU, BULLE_NON_CONSERVE, BULLE_AJOUTEE } from './corrections-logique.js';
import { motCategorie, MOTS_OU } from './affectation-mots.js';
import { euros } from './logique.js';

export const ROUTE_HISTORIQUE_ACHATS = 'achatsfactures/historique';
/** Le nom de l'action de lecture de la porte (route POST /action/historique_achats). Même chaîne que functions/src/base/historique-achats.js (un test les compare). */
export const ACTION_HISTORIQUE_ACHATS = 'historique_achats';

export const TEXTES_HISTORIQUE_ACHATS = Object.freeze({
  titre: 'Historique',
  recherche: 'Rechercher (fournisseur, n° de facture…)',
  chargement: 'Lecture de l’historique…',
  pasInstalle: 'L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.',
});
const T = TEXTES_HISTORIQUE_ACHATS;

// ————— Bulles (ⓘ) —————
export const BULLES_HISTORIQUE_ACHATS = Object.freeze({
  facture: 'La facture n’a pas pu être lue. À compléter dans la fiche de la facture.',
  factureIntrouvable: 'La facture de ce changement n’a pas été retrouvée.',
  chantier: 'Chantier introuvable : il a peut-être été retiré.',
  motif: 'Aucun motif n’a été noté pour cette décision.',
  piece: 'Le logiciel n’avait pas lu cette information sur la pièce supprimée.',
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
  if (e.question === 'tache') { // 245 : la tâche du logiciel de chantier
    if (e.reponse === 'tache') return `Tâche : ${e.tache ?? '–'}${fin}`;
    return e.reponse === 'comme_au_dessus' ? `Reprend la tâche du dessus${fin}` : `Sans tâche${fin}`;
  }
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
/** Les mots des points des contrôles : le titre de chaque contrôle (mêmes mots que « Nos contrôles », un test les compare) et son état d'origine. */
export const TITRES_CONTROLES = Object.freeze({ totaux: 'Total de la facture', siret: 'SIRET du fournisseur', destinataire: 'Destinataire', numero_date: 'Numéro et date', doublon: 'Doublon', doublon_contenu: 'Doublon probable (même contenu)', iban: 'IBAN', lignes: 'Lignes de la facture', document: 'Document', bons_deja_factures: 'Bons de livraison' });
const ETATS_POINT = Object.freeze({ alerte: 'À vérifier', anomalie: 'Anomalie' });
/** Le constat rangé garde les mots d'avant le 23/12/2026 (il sert à reconnaître un point acquitté) ; à l'écran, plus de « ≠ » ni d'« écart » : la même chose en toutes lettres. */
export const constatLisible = (t) => t
  .replace(/^Somme des lignes ≠ total HT/, 'L’addition des lignes ne donne pas le total hors taxe')
  .replace(/^\d+ lignes? = total HT/, 'L’addition des lignes donne le total hors taxe')
  .replace(/^(.+? \+ .+?) ≠ /, '$1 ne donnent pas ')
  .replace(/\(écart ([^)]+)\)/, '($1 de différence)');
function phraseAcquittement(e) {
  const titre = TITRES_CONTROLES[e.controle] ?? 'Point';
  const annule = e.action === 'annuler_acquittement';
  if (e.controle === 'document') return annule ? 'Acquittement annulé · Document' : 'Document : déclaré « c’est bien une facture »';
  const etat = ETATS_POINT[e.etat_constate];
  const constat = e.constat ? ` · ${etat ? `${etat} : ` : ''}« ${constatLisible(e.constat)} »` : '';
  return `${annule ? 'Acquittement annulé' : 'Point acquitté'} · ${titre}${constat}${!annule && e.raison_acquittement ? ` · raison : « ${e.raison_acquittement} »` : ''}`;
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
    case 'compter': phrase = 'Contrôles passés : la facture compte'; break; // 145 : chaque comptage ; les anciennes lignes ne changent pas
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
    // Acquitter 2 (142) : quel point, dans quel état, quel constat, quelle raison. La raison et le constat restent du TEXTE (la vue écrit des nœuds de texte).
    case 'acquitter_point': case 'annuler_acquittement': phrase = phraseAcquittement(e); break;
    // 206 : « Supprimer » (avec sa raison, facultative) et « Remettre », d'une facture ou d'un bon de livraison.
    case 'supprimer': phrase = avec(e.piece === 'bl' ? 'Bon de livraison supprimé' : 'Facture supprimée', e.motif); break;
    case 'remettre': phrase = e.piece === 'bl' ? 'Bon de livraison remis' : 'Facture remise'; break;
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
  if (e.source === 'suppression') return surQuoiSupprimee(e, manque);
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
/** 206 : la pièce supprimée ou remise, décrite par la trace ; la fiche d'une facture ne s'ouvre que remise (supprimée, elle ne se lit plus). */
function surQuoiSupprimee(e, manque) {
  const ou = (v, nom) => (v ? { texte: v } : manque(B.piece, nom));
  const nom = ou(e.fournisseur, 'Fournisseur');
  if (e.piece === 'bl') return { nom, details: [e.numero ? { texte: `BL ${e.numero}` } : ou(e.fichier, 'Numéro du bon')], ouvrir: null };
  const m = montantAffiche(e);
  return { nom, details: [ou(e.numero, 'Numéro'), ou(m, 'Montant')], ouvrir: e.facture_trouvee === true && e.defaisable !== true ? 'facture' : null };
}
/** Ce que lit la recherche : fournisseur, numéro, phrase, adresse e-mail, chantier. */
export const texteRechercheHistorique = (e) => [e.fournisseur, e.numero, e.fichier, motsHistorique(e).phrase, e.qui, e.chantier].filter(Boolean).join(' ');

// ————— Filtres (cases de la fenêtre « Filtres ») —————
export const TYPES_CHANGEMENT = Object.freeze([
  { valeur: 'decisions', libelle: 'Décisions', actions: ['accepter', 'compter', 'refuser', 'rouverte', 'rejet_annule'] },
  { valeur: 'corrections', libelle: 'Corrections', actions: ['correction', 'retour_lue', 'ajout_ligne', 'changer_agence'] }, // changer_agence : 143
  { valeur: 'affectations', libelle: 'Chantiers et catégories', actions: ['affecter'] },
  { valeur: 'acquittements', libelle: 'Points acquittés', actions: ['acquitter_point', 'annuler_acquittement'] }, // Acquitter 2
  { valeur: 'suppressions', libelle: 'Suppressions', actions: ['supprimer', 'remettre'] }, // 206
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
