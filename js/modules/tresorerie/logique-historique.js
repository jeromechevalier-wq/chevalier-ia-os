// Module Trésorerie, H1 (17/12/2026) : les MOTS de l'écran « Historique » (gabarit commun js/os/historique-gabarit.js). Logique pure, testée sans navigateur
// (tests/tresorerie-historique-logique.test.js). AUCUNE règle métier : « défaisable » et sa raison viennent du serveur (porte `tresorerie_lire_historique_global`).
// La phrase d'un changement est celle de la fenêtre « Modifier une facture » (resumeHistorique, la même partout) ; le montant signé s'écrit comme dans « Lignes retirées ».
import { BULLES } from './logique.js';
import { canalDe } from '../../os/historique-gabarit-logique.js';
import { resumeHistorique, montantRetiree, eurosChamp } from './logique-fenetres.js';

export const ROUTE_HISTORIQUE = 'tresorerie/historique';

export const TEXTES_HISTORIQUE_TRESO = Object.freeze({
  titre: 'Historique',
  recherche: 'Rechercher (société, n° de facture…)',
  chargement: 'Lecture de l’historique…',
  soldeBanque: 'Solde de la banque',
  reglage: 'Réglage du tableau',
  pasInstalle: 'L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.',
  rienDefait: 'Rien n’a été défait.',
  reessaieInstant: 'Réessaie dans un instant.',
  reserve: 'Cet écran est réservé aux personnes autorisées.',
  colonnes: Object.freeze({ qui: 'Qui', societe: 'Société', numero: 'N° de facture', montant: 'Montant', surQuoi: 'Sur quoi' }),
});
const T = TEXTES_HISTORIQUE_TRESO;

/** Les bulles « – ⓘ » de l'écran (textes du dessin 3 et de la spec). */
export const BULLES_HISTORIQUE = Object.freeze({
  numero: 'Aucun numéro de facture n’a été saisi sur cette ligne.',
  montant: 'Le montant n’est pas encore connu : il est à confirmer sur la ligne.',
  nom: BULLES.nom,
  nonLue: BULLES.nonLue,
  ligneIntrouvable: 'La ligne de ce changement n’a pas été retrouvée.',
  montantSolde: BULLES.montant,
  plusRecent: 'Un changement plus récent existe sur cette ligne : défais-le d’abord.',
  plusRecentFixe: 'Un changement plus récent existe sur cette ligne ; il ne se défait pas d’ici.',
  pasIci: 'Ce changement ne se défait pas d’ici.',
  suiteCreer: 'Pour enlever la ligne, ouvre-la et choisis « Retirer ».',
  suiteDecouper: 'Pour changer les parts, ouvre la ligne et choisis « Redécouper le reste ».',
  suiteEcran: 'Il se corrige dans son écran.',
  suiteDefaire: 'Pour revenir en arrière, refais le geste depuis l’Échéancier.',
  suiteLogiciel: 'Il a été fait par le logiciel.',
});

// ————— Qui —————
/** Le canal, en un mot : « Appli », « Assistant », « Automatique », « Installation » ; sinon null. H2 : la fonction est maintenant COMMUNE à tous les écrans Historique (gabarit : `canalDe`). */
export const canalHistorique = canalDe;
/** { personne : l'adresse e-mail (sinon null : « – ⓘ »), canal }. */
export const quiHistorique = (e) => ({ personne: typeof e.qui === 'string' && e.qui.includes('@') ? e.qui : null, canal: canalHistorique(e.par_ou) });
const parLeLogiciel = (e) => ['Automatique', 'Installation'].includes(canalHistorique(e.par_ou));

// ————— Ce qui s'est passé —————
/** La phrase : celle de la fenêtre d'une ligne ; un « défaire » de la liste dit ce qu'il a défait. `barre` : le changement a été défait. */
export function motsHistorique(e) {
  const phrase = e.action === 'defaire' && e.defait_de ? `Défait : ${resumeHistorique(e.defait_de)}` : resumeHistorique(e);
  return { phrase, barre: e.defait === true };
}

// ————— Sur quoi —————
/** Le montant signé, comme « Lignes retirées » : « -100,00 € » / « +100,00 € » ; null sans montant. */
export const montantSigne = (e) => { const m = montantRetiree({ montant: e.montant, signe: e.signe }); return m === null ? null : `${m} €`; };
/**
 * Ce que l'écran montre dans « Sur quoi » (sans aucun nœud : la vue fabrique les « – ⓘ ») : { nom, details, ouvrir }.
 * `nom` et chaque détail : { texte } ou { manque: bulle, nom: libellé de la case }. `ouvrir` : 'retirees' (ligne retirée), 'ligne' (échéance à ouvrir) ou null.
 */
export function surQuoi(e) {
  const manque = (bulle, nom) => ({ manque: bulle, nom });
  const achats = e.origine === 'achats';
  if (e.objet === 'ligne') {
    const ouvrir = e.retiree ? 'retirees' : e.echeance_ouvrir ? 'ligne' : null;
    // Ligne introuvable seulement si la ligne elle-même n'a pas été lue (`origine` vide) ; une facture des Achats non lue garde la bulle « nonLue » (relecture Opus du 17/12).
    if (!e.origine && !e.societe && !e.numero && !Number.isInteger(e.montant)) return { nom: manque(BULLES_HISTORIQUE.ligneIntrouvable, T.colonnes.surQuoi), details: [], ouvrir };
    const montant = montantSigne(e);
    return {
      nom: e.societe ? { texte: e.societe } : manque(achats ? BULLES_HISTORIQUE.nonLue : BULLES_HISTORIQUE.nom, T.colonnes.societe),
      details: [
        e.numero ? { texte: e.numero } : manque(achats ? BULLES_HISTORIQUE.nonLue : BULLES_HISTORIQUE.numero, T.colonnes.numero),
        montant ? { texte: montant } : manque(achats ? BULLES_HISTORIQUE.nonLue : BULLES_HISTORIQUE.montant, T.colonnes.montant),
      ],
      ouvrir,
    };
  }
  if (e.objet === 'solde') return { nom: { texte: T.soldeBanque }, details: [Number.isInteger(e.montant) ? { texte: `${eurosChamp(e.montant)} €` } : manque(BULLES_HISTORIQUE.montantSolde, T.colonnes.montant)], ouvrir: null };
  if (e.objet === 'societe' || e.objet === 'repetition') return { nom: e.societe ? { texte: e.societe } : manque(BULLES_HISTORIQUE.nom, T.colonnes.societe), details: [], ouvrir: null };
  return { nom: { texte: T.reglage }, details: [], ouvrir: null };
}

/** Ce que lit la recherche : société, numéro, phrase, adresse e-mail. */
export const texteRechercheHistorique = (e) => [e.societe, e.numero, motsHistorique(e).phrase, e.qui].filter(Boolean).join(' ');

// ————— Défaire —————
/** « Défaire : <phrase>, <société>, <numéro>, <montant signé> ? » en sautant ce qui manque. */
export function phraseDefaireHistorique(e) {
  const morceaux = [resumeHistorique(e), e.societe, e.numero, montantSigne(e)].filter(Boolean);
  return `Défaire : ${morceaux.join(', ')} ?`;
}
const ACTIONS_CREER = ['creer_ligne', 'generer_ligne', 'reprise'];
const ACTIONS_DECOUPER = ['decouper', 'redecouper'];
const ACTIONS_ECRAN = ['creer_societe', 'modifier_societe', 'fusionner_societes', 'repetition', 'arreter_repetition', 'modifier_repetition', 'solde', 'regler_depart'];
/** La bulle du ⓘ de la dernière colonne (textes du dessin 3) ; null si le changement se défait ou s'il est déjà défait (phrase barrée). */
export function bulleNonDefaisableHistorique(e) {
  if (e.defaisable === true || e.defait === true || e.raison === 'deja_defait') return null;
  if (e.raison === 'plus_recent') return BULLES_HISTORIQUE.plusRecent;
  if (e.raison === 'plus_recent_fixe') return BULLES_HISTORIQUE.plusRecentFixe;
  let suite = '';
  if (ACTIONS_CREER.includes(e.action)) suite = BULLES_HISTORIQUE.suiteCreer;
  else if (ACTIONS_DECOUPER.includes(e.action)) suite = BULLES_HISTORIQUE.suiteDecouper;
  else if (ACTIONS_ECRAN.includes(e.action)) suite = BULLES_HISTORIQUE.suiteEcran;
  else if (e.action === 'defaire') suite = BULLES_HISTORIQUE.suiteDefaire;
  else if (parLeLogiciel(e)) suite = BULLES_HISTORIQUE.suiteLogiciel;
  return suite ? `${BULLES_HISTORIQUE.pasIci} ${suite}` : BULLES_HISTORIQUE.pasIci;
}
/** Le refus de « Défaire » : « Rien n'a été défait. » + la raison de la porte (même lecture que messageEcriture). */
export function refusDefaireHistorique(erreur) {
  if (erreur?.codeServeur === 'tresorerie_droit_refuse') return T.reserve;
  const raison = erreur?.code === 'refus' && typeof erreur?.message === 'string' && erreur.message ? erreur.message : T.reessaieInstant;
  return `${T.rienDefait} ${raison}`;
}

// ————— Filtres (cases de la fenêtre « Filtres ») —————
export const TYPES_CHANGEMENT = Object.freeze([
  { valeur: 'ajouts', libelle: 'Ajouts', actions: ['creer_ligne', 'generer_ligne', 'reprise'] },
  { valeur: 'paiements', libelle: 'Paiements', actions: ['regler', 'remettre_a_payer', 'decouper', 'redecouper', 'delegation', 'delegation_payee'] },
  { valeur: 'dates', libelle: 'Dates', actions: ['changer_date', 'date_lue'] },
  { valeur: 'corrections', libelle: 'Corrections', actions: ['corriger', 'urgent'] },
  { valeur: 'retraits', libelle: 'Retraits et remises', actions: ['retirer', 'remettre', 'retrait_auto', 'remise_auto', 'relier', 'pas_doublon'] },
  { valeur: 'societes', libelle: 'Sociétés et dépenses qui reviennent', actions: ['creer_societe', 'modifier_societe', 'fusionner_societes', 'repetition', 'arreter_repetition', 'modifier_repetition'] },
  { valeur: 'automatique', libelle: 'Automatique', actions: [] },
  { valeur: 'autres', libelle: 'Autres', actions: [] },
].map((t) => Object.freeze({ ...t, actions: Object.freeze(t.actions) })));
const CONNUES = new Set(TYPES_CHANGEMENT.flatMap((t) => t.actions));
/** Les types d'une entrée (une entrée automatique est aussi de son type d'action) ; « Autres » : défaire, solde, réglage et toute action inconnue. */
export function typesDe(e) {
  const types = TYPES_CHANGEMENT.filter((t) => t.actions.includes(e.action)).map((t) => t.valeur);
  if (!CONNUES.has(e.action)) types.push('autres');
  if (parLeLogiciel(e)) types.push('automatique');
  return types;
}
export const LOGICIEL = '__logiciel';
export const LIBELLE_LOGICIEL = 'Le logiciel';
const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
/** Les deux filtres de l'écran : « Type de changement » et « Qui » (les adresses chargées, triées, plus « Le logiciel »). */
export const FILTRES_HISTORIQUE = Object.freeze([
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
/** Codes qui veulent dire « la porte n'existe pas encore sur le serveur de la maison » (serveur pas mis à jour). */
const PORTE_ABSENTE = ['action_inconnue', 'introuvable'];
/**
 * La lecture a échoué : null (texte d'erreur du gabarit avec « Réessayer ») ou { texte, reessayer, acces }. `messageErreur` : celui de l'Échéancier (logique.js), donné par l'écran.
 */
export function erreurHistorique(erreur, messageErreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  if (PORTE_ABSENTE.includes(code) && (erreur?.statut === 404 || erreur?.code === 'refus')) return { texte: T.pasInstalle, reessayer: false, acces: false };
  const m = messageErreur(erreur);
  if (m.acces) return { texte: '', reessayer: false, acces: true };
  if (['tresorerie_droit_refuse', 'non_installe', 'trop_de_lignes', 'porte_non_branchee', 'base_injoignable'].includes(m.code)) return { texte: m.texte, reessayer: m.reessayer, acces: false };
  return null;
}
