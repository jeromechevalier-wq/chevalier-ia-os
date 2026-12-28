// Logique pure du module Projets (version 2.1, voir docs/cadrage-projets.md) : phases, statuts, création, changements de phase,
// avancement, retard, intégrité des liens et plans d'écriture. Aucun accès à Firebase ni au navigateur : testé avec node --test.
// Même méthode que le CRM : l'écran (et plus tard le serveur MCP) ne contient AUCUNE règle métier, il exécute les plans d'ici.
// Les plans suivent la forme de ceux de crm/logique.js (écritures `creer` / `modifier` / `supprimer`), donc le même moteur d'écriture
// et le même audit s'appliquent.
import { correspondSaisie } from '../crm/recherche-texte.js';
import {
  COLLECTIONS_PLAN, MARQUES_CREATION, MARQUES_MODIFICATION,
  ecritureCreer, ecritureModifier, ecritureSupprimer, ecritureNoteDeDepart, evenements, modifierSiPatch, evenementCreation, evenementsDocuments,
  nettoyerEspaces, aujourdhuiParis, validerUrlGithub, validerUrlDossier, urlOuVide, normaliser, ajouterJours,
  planChangerEtape, planMarquerPerdue, formatEuros, configDe, TYPES_ACTIVITE, noteEpingleeAffaire, heriterTest,
  FILTRE_TESTS_DEFAUT, modeTestsValide, testsCorrespond, CALCULS, moisParis,
} from '../crm/logique.js';

const C = COLLECTIONS_PLAN;

// ---------------------------------------------------------------- référentiels
// Les phases se stockent par identifiant stable, jamais par libellé. Elles sont configurables (six emplacements fixes, voir crm/logique.js :
// `construireConfig`) : libellé, couleur, description et rôle « clôture » viennent de la configuration de l'espace, passée par `ctx.config`
// (ou `config` quand une fonction n'a pas de ctx). Sans configuration, le jeu neutre sert de repli.

export const STATUTS_PROJET = [
  { id: 'actif', libelle: 'Actif', couleur: '#b98ee0' },
  { id: 'termine', libelle: 'Terminé', couleur: '#3fbf7f' },
];

export const phasesActives = (config) => configDe(config).phases.filter((p) => p.actif);
export const phaseDe = (id, config) => configDe(config).phases.find((p) => p.id === id) ?? null;
export const phaseActive = (id, config) => phaseDe(id, config)?.actif === true;
export const libellePhase = (id, config) => phaseDe(id, config)?.libelle ?? id ?? '';
export const couleurPhase = (id, config) => phaseDe(id, config)?.couleur ?? '#8d8993';
/** Phase où commence un nouveau projet : la première active. */
export const phaseDeDepart = (config) => phasesActives(config)[0]?.id ?? configDe(config).phases[0].id;
/** Identifiant de la phase « clôture ». */
export const phaseCloture = (config) => configDe(config).roleCloture;
export const estPhaseCloture = (id, config) => !!id && id === phaseCloture(config);
/** Rang d'une phase parmi les six emplacements (pour trier) ; une phase inconnue passe en dernier. */
export const rangPhase = (id, config) => { const i = configDe(config).phases.findIndex((p) => p.id === id); return i < 0 ? 99 : i; };

/** Nombre de projets par phase (tous les projets, archivés compris) : { identifiant: nombre }. */
export function comptesParPhase(projets) {
  const comptes = {};
  for (const p of projets || []) if (p.phase) comptes[p.phase] = (comptes[p.phase] || 0) + 1;
  return comptes;
}

/** Nombre de projets ARCHIVÉS par phase (le sous-ensemble de `comptesParPhase`, qui reste inchangé) : { identifiant: nombre }. */
export function comptesArchivesParPhase(projets) {
  const comptes = {};
  for (const p of projets || []) if (p.phase && p.archive === true) comptes[p.phase] = (comptes[p.phase] || 0) + 1;
  return comptes;
}

/** Membres à qui une tâche peut être confiée : ceux de l'espace (`config.membres`). Un seul membre : pas de choix à proposer. */
export const membresAssignables = (config) => configDe(config).membres;
export const choixAssigneVisible = (config) => membresAssignables(config).length > 1;
/** Nom d'affichage de la personne à qui une tâche est confiée ; un membre retiré garde son nom suivi de « (ancien membre) ». */
export function libelleAssigne(id, config, nomMemorise = '') {
  if (!id) return '';
  const m = membresAssignables(config).find((x) => x.id === id);
  if (m) return m.libelle;
  const nom = nettoyerEspaces(nomMemorise) || (String(id).includes('@') ? String(id).split('@')[0] : String(id));
  return `${nom} (ancien membre)`;
}
/** Assigné par défaut d'une nouvelle tâche : l'auteur s'il est membre, sinon le premier membre, sinon personne. */
export function assigneParDefaut(config, auteur = '') {
  const membres = membresAssignables(config);
  const a = normaliser(auteur);
  return (membres.find((m) => normaliser(m.email) === a) ?? membres[0])?.id ?? '';
}

export const libelleStatutProjet = (id) => STATUTS_PROJET.find((s) => s.id === (id === 'en_pause' ? 'actif' : id))?.libelle ?? id ?? '';

/** Un jour « AAAA-MM-JJ » qui existe : le 30 février n'est pas accepté (le navigateur et le serveur le liraient comme le 2 mars). */
const estJour = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return false;
  const t = Date.parse(`${v}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
};

// ---------------------------------------------------------------- création

/** Seul le titre est obligatoire. Les dates, si elles sont données, sont des jours « AAAA-MM-JJ » et la fin ne précède pas le début. */
export function validerProjet(v = {}, config) {
  const erreurs = {};
  if (!nettoyerEspaces(v.titre)) erreurs.titre = 'Le titre est obligatoire.';
  if (v.phase && !phaseActive(v.phase, config)) erreurs.phase = 'Phase inconnue ou désactivée.';
  if (v.dateDebut && !estJour(v.dateDebut)) erreurs.dateDebut = 'La date de début doit être au format AAAA-MM-JJ.';
  if (v.dateFin && !estJour(v.dateFin)) erreurs.dateFin = 'La date de fin doit être au format AAAA-MM-JJ.';
  if (!erreurs.dateDebut && !erreurs.dateFin && v.dateDebut && v.dateFin && v.dateFin < v.dateDebut) erreurs.dateFin = 'La fin ne peut pas précéder le début.';
  return erreurs;
}

/** Document d'un nouveau projet : phase, statut et dates de départ posés automatiquement. */
export function nouveauProjet(valeurs, ctx) {
  const config = configDe(ctx);
  const phase = phaseActive(valeurs.phase, config) ? valeurs.phase : phaseDeDepart(config);
  return {
    titre: nettoyerEspaces(valeurs.titre),
    affaireId: valeurs.affaireId || null,
    personneId: valeurs.personneId || null,
    organisationId: valeurs.organisationId || null,
    phase,
    statut: 'actif',
    dateDebut: estJour(valeurs.dateDebut) ? valeurs.dateDebut : aujourdhuiParis(ctx.maintenant),
    dateFin: estJour(valeurs.dateFin) ? valeurs.dateFin : null,
    modeleId: valeurs.modeleId || null,
    offreId: valeurs.offreId || null,
    dateEntreePhase: ctx.maintenant,
    datesPhases: { [phase]: ctx.maintenant },
    documents: [],
    factures: [],
    urlGithub: urlOuVide(validerUrlGithub, valeurs.urlGithub),
    urlDossier: urlOuVide(validerUrlDossier, valeurs.urlDossier),
    archive: false,
    proprietaire: ctx.proprietaire ?? ctx.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

// ---------------------------------------------------------------- statut, phase, fin

function evenementProjet(type, texte, projet, ctx) {
  const liens = { personneId: projet.personneId ?? null, organisationId: projet.organisationId ?? null, affaireId: projet.affaireId ?? null };
  return { ...evenementCreation(type, texte, liens, ctx), projetId: projet.id ?? null };
}

const sansEffet = { erreurs: {}, patch: {}, evenements: [] };

export const estProjetTermine = (p) => p?.statut === 'termine';
/**
 * Statut à afficher et à compter. Il n'y a plus de pause (décision du 22/10/2026) : un projet ancien resté au statut « en_pause » dans une base non
 * migrée est traité comme « actif » (donnée ancienne tolérée : il ne disparaît d'aucune liste et s'ouvre normalement).
 */
export const statutProjetAffiche = (p) => (p?.statut === 'en_pause' ? 'actif' : p?.statut);
/** Projet « vivant » : ni archivé, ni terminé. */
export const estProjetActif = (p) => !!p && !p.archive && statutProjetAffiche(p) === 'actif';

/** Patch d'entrée dans une phase : la première date d'entrée de chaque phase est gardée (comme pour les étapes des affaires). */
function entreeDansPhase(projet, phase, ctx) {
  const datesPhases = { ...(projet.datesPhases || {}) };
  if (!datesPhases[phase]) datesPhases[phase] = ctx.maintenant;
  return { phase, dateEntreePhase: ctx.maintenant, datesPhases };
}

/**
 * Changement de phase, dans tous les sens (on peut revenir en arrière) : { erreurs, patch, evenements }.
 * Changer la phase d'un projet terminé le rouvre (actif, désarchivé), comme changer l'étape d'une affaire perdue la rouvre.
 */
export function changementPhase(projet, phase, ctx) {
  const config = configDe(ctx);
  if (!phaseActive(phase, config)) return { erreurs: { phase: 'Phase inconnue ou désactivée.' }, patch: {}, evenements: [] };
  const rouvre = estProjetTermine(projet);
  if (phase === projet.phase && !rouvre) return sansEffet;
  if (estPhaseCloture(phase, config) && !estProjetTermine(projet)) {
    const blocage = blocageCloture(projet, config);
    if (blocage) return blocage;
  }
  const patch = {};
  const faits = [];
  if (phase !== projet.phase) Object.assign(patch, entreeDansPhase(projet, phase, ctx));
  if (rouvre) {
    Object.assign(patch, { statut: 'actif', archive: false });
    faits.push(evenementProjet('projet_rouvert', `Projet rouvert : ${projet.titre}`, projet, ctx));
  }
  if (phase !== projet.phase) faits.push(evenementProjet('phase_changee', `Phase : ${libellePhase(projet.phase, config)} → ${libellePhase(phase, config)}`, projet, ctx));
  const suggestion = phase !== projet.phase ? suggestionPourPhase(phase, aujourdhuiParis(ctx.maintenant), config) : null;
  return { erreurs: {}, patch, evenements: faits, suggestion };
}

/**
 * Action suggérée par la phase où arrive un projet : { type: 'tache', titre, date } ou null (aucune par défaut). Jamais créée toute seule :
 * l'écran demande d'accepter ou de refuser ; si on accepte, c'est une tâche du projet, dans cette phase.
 */
export function suggestionPourPhase(phase, aujourdhui, config) {
  const a = phaseDe(phase, config)?.action;
  return a ? { type: 'tache', titre: a.titre, date: ajouterJours(aujourdhui, a.delaiJours || 0) } : null;
}

/**
 * Fin d'un projet : phase « clôture » (celle qui porte ce rôle), statut Terminé, archivé. Quand le suivi des paiements est allumé et que la règle
 * est active (réglage), la Clôture est BLOQUÉE tant qu'une facture du projet n'est pas payée (voir « facturation »). Deux sorties : marquer la facture payée, ou clôturer avec impayé (`options.impaye = { raison }` : chaque facture
 * restante passe à « Abandonnée »).
 */
export function terminerProjet(projet, ctx, options = {}) {
  if (estProjetTermine(projet)) return sansEffet;
  const config = configDe(ctx);
  const patch = { statut: 'termine', archive: true };
  const faits = [];
  if (clotureBloqueeParFactures(config) && facturesAPayer(projet).length) {
    if (!options.impaye) return blocageCloture(projet, config);
    const raison = nettoyerEspaces(options.impaye.raison);
    if (!raison) return { erreurs: { raison: 'Dis en quelques mots pourquoi la facture est abandonnée.' }, patch: {}, evenements: [] };
    Object.assign(patch, { factures: facturesDe(projet).map((f) => (f.statut === 'a_payer' ? { ...f, statut: 'abandonnee', raison, dateAbandon: aujourdhuiParis(ctx.maintenant) } : f)) });
    facturesAPayer(projet).forEach((f) => faits.push(evenementProjet('facture_abandonnee', `Facture abandonnée : ${libelleFacture(f)} (${raison})`, projet, ctx)));
  }
  if (projet.phase !== phaseCloture(config)) Object.assign(patch, entreeDansPhase(projet, phaseCloture(config), ctx));
  return { erreurs: {}, patch, evenements: [...faits, evenementProjet('projet_termine', `Projet terminé : ${projet.titre}`, projet, ctx)] };
}

/** Rouvre un projet terminé : il redevient actif et sort des archives, sans changer de phase. */
export function rouvrirProjet(projet, ctx) {
  if (!estProjetTermine(projet)) return sansEffet;
  return { erreurs: {}, patch: { statut: 'actif', archive: false }, evenements: [evenementProjet('projet_rouvert', `Projet rouvert : ${projet.titre}`, projet, ctx)] };
}

/** Archivage à la main (la voie normale pour ranger un projet, plutôt que le supprimer). */
export function archiverProjet(projet, archive, ctx) {
  if (!!projet.archive === !!archive) return sansEffet;
  const [type, texte] = archive ? ['projet_archive', 'Projet archivé'] : ['projet_desarchive', 'Projet sorti des archives'];
  return { erreurs: {}, patch: { archive: !!archive }, evenements: [evenementProjet(type, `${texte} : ${projet.titre}`, projet, ctx)] };
}

// ---------------------------------------------------------------- facturation (version 2.2, décisions du 06 et du 07/10/2026)
// Les factures vivent dans le projet (`factures`, une liste de { id, libelle, montant, dateEnvoi, datePaiement, statut }), une ligne par échéance :
// 30 % à la commande, 30 % en cours de projet, 40 % à la fin = trois lignes. Une facture est payée en entier ou pas. Statuts : À payer, Payée,
// Abandonnée (un seul statut pour l'impayé : « Abandonnée », avec sa raison). La Clôture est bloquée tant qu'une facture est À payer ; la sortie
// « clôturer avec impayé » abandonne les factures restantes. Une facture abandonnée ne compte jamais dans l'encaissé. Seules les factures PAYÉES comptent
// dans l'objectif « chiffre d'affaires encaissé » (`CALCULS.ca_encaisse`, qui lit aussi les projets).

/** Gris d'une facture abandonnée (décision de Jérôme du 16/12/2026 : « Abandonné » est gris partout, fiche projet comme écran Paiements). Une seule valeur. */
export const COULEUR_ABANDONNEE = '#8d8993';
export const STATUTS_FACTURE = [
  { id: 'a_payer', libelle: 'À payer', couleur: '#ecbc06' },
  { id: 'payee', libelle: 'Payée', couleur: '#3fbf7f' },
  { id: 'abandonnee', libelle: 'Abandonnée', couleur: COULEUR_ABANDONNEE },
];
export const libelleStatutFacture = (id) => STATUTS_FACTURE.find((s) => s.id === id)?.libelle ?? id;

const MONTANT_MAX = 10_000_000;

export const facturesDe = (projet) => (Array.isArray(projet?.factures) ? projet.factures : []);
export const facturesAPayer = (projet) => facturesDe(projet).filter((f) => f.statut === 'a_payer');
/** Un projet clôturé avec au moins une facture abandonnée garde une pastille « Impayé ». */
export const aUnImpaye = (projet) => facturesDe(projet).some((f) => f.statut === 'abandonnee');
export const libelleFacture = (f) => nettoyerEspaces(f?.libelle) || `Facture de ${formatEuros(f?.montant)}`;
const sommeFactures = (projet, statut) => facturesDe(projet).filter((f) => f.statut === statut).reduce((t, f) => t + (Number(f.montant) || 0), 0);
/** Totaux d'un projet : { facture (tout ce qui n'est pas abandonné), paye, aPayer, abandonne }. */
export function totauxFactures(projet) {
  const paye = sommeFactures(projet, 'payee');
  const aPayer = sommeFactures(projet, 'a_payer');
  return { facture: paye + aPayer, paye, aPayer, abandonne: sommeFactures(projet, 'abandonnee') };
}

/** Le suivi des paiements (factures des projets) est-il allumé ? Éteint : plus de factures, la Clôture n'est jamais bloquée. */
export const suiviPaiementsActif = (config) => configDe(config).options.suiviPaiements === true;
/** La Clôture est-elle bloquée par des factures à payer ? Il faut le suivi des paiements ET la règle « clôture bloquée » (réglable oui/non). */
export const clotureBloqueeParFactures = (config) => suiviPaiementsActif(config) && configDe(config).options.clotureBloquee !== false;

/** Refus de la Clôture : { erreurs: { factures }, facturesBloquantes } ou null quand rien ne bloque. */
export function blocageCloture(projet, config) {
  if (!clotureBloqueeParFactures(config)) return null;
  const bloquantes = facturesAPayer(projet);
  if (!bloquantes.length) return null;
  const liste = bloquantes.map((f) => `${libelleFacture(f)} (${formatEuros(f.montant)})`).join(', ');
  return {
    erreurs: { factures: `Clôture bloquée : ${bloquantes.length > 1 ? 'des factures ne sont pas payées' : 'une facture n’est pas payée'} (${liste}).` },
    facturesBloquantes: bloquantes, patch: {}, evenements: [],
  };
}

/** Montant lu dans un champ (virgule ou point, espaces ignorés) ; NaN quand illisible. */
export function lireMontant(v) {
  if (typeof v === 'number') return v;
  return Number(String(v ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.'));
}

export function validerFacture(v = {}) {
  const erreurs = {};
  const montant = lireMontant(v.montant);
  if (v.montant === undefined || v.montant === null || v.montant === '' || !(montant > 0)) erreurs.montant = 'Le montant doit être supérieur à zéro.';
  else if (montant > MONTANT_MAX) erreurs.montant = 'Ce montant est trop grand.';
  if (v.dateEnvoi && !estJour(v.dateEnvoi)) erreurs.dateEnvoi = 'La date d’envoi doit être au format AAAA-MM-JJ.';
  if (v.datePaiement && !estJour(v.datePaiement)) erreurs.datePaiement = 'La date de paiement doit être au format AAAA-MM-JJ.';
  if (v.dateDemande && !estJour(v.dateDemande)) erreurs.dateDemande = 'La date de demande doit être au format AAAA-MM-JJ.';
  if (!erreurs.dateEnvoi && !erreurs.datePaiement && v.dateEnvoi && v.datePaiement && v.datePaiement < v.dateEnvoi) erreurs.datePaiement = 'Le paiement ne peut pas précéder l’envoi.';
  if (!erreurs.dateEnvoi && !erreurs.dateDemande && v.dateEnvoi && v.dateDemande && v.dateEnvoi < v.dateDemande) erreurs.dateEnvoi = 'L’envoi au client ne peut pas précéder la demande de la facture.';
  // `sansFacture: true` = la ligne DEVIENT un paiement sans facture (à l'ajout, ou à la modification quand elle ne l'était pas) : impossible si elle est déjà envoyée au client.
  if (v.sansFacture === true && v.dateEnvoi) erreurs.sansFacture = MESSAGE_SANS_FACTURE_ENVOYEE;
  return erreurs;
}

const retour = (erreurs, extra = {}) => ({ erreurs, patch: {}, evenements: [], ...extra });
export const MESSAGE_SANS_FACTURE_ENVOYEE = 'Cette facture est déjà envoyée au client : elle ne peut pas devenir un paiement sans facture. Efface d’abord sa date d’envoi.';
export const MESSAGE_SUIVI_ETEINT = 'Le suivi des paiements est désactivé dans les réglages.';
export const MESSAGE_PROJET_TERMINE = 'Ce projet est terminé : rouvre-le d’abord.';
const suiviEteint = (ctx) => (suiviPaiementsActif(configDe(ctx)) ? null : retour({ factures: MESSAGE_SUIVI_ETEINT }));
const trouverFacture = (projet, id) => facturesDe(projet).find((f) => f.id === id) ?? null;
const remplacerFacture = (projet, facture) => facturesDe(projet).map((f) => (f.id === facture.id ? facture : f));

function evenementEncaissement(projet, facture, ctx) {
  return evenementProjet('encaissement', `Encaissement : ${formatEuros(facture.montant)} (${libelleFacture(facture)})`, projet, ctx);
}

/**
 * Étapes d'une facture (16/12/2026, accord de Jérôme) : deux champs FACULTATIFS, jamais écrits quand ils ne servent pas (une ancienne ligne reste telle quelle) :
 *  - `dateDemande` (AAAA-MM-JJ) : la facture a été demandée à la société qui facture (pour Jérôme : AssertPro) ; `dateEnvoi` = envoyée au client ;
 *  - `sansFacture: true` : un paiement sans facture (paiement direct, abonnement payé par le client) ; une telle ligne n'a pas de date de demande.
 * Rend la facture avec ces deux champs posés ou retirés selon `valeurs` (une clé absente de `valeurs` ne change rien).
 */
function avecEtapes(facture, valeurs) {
  const f = { ...facture };
  if ('dateDemande' in valeurs) { if (valeurs.dateDemande) f.dateDemande = valeurs.dateDemande; else delete f.dateDemande; }
  if ('sansFacture' in valeurs) { if (valeurs.sansFacture === true) f.sansFacture = true; else delete f.sansFacture; }
  if (f.sansFacture) delete f.dateDemande; // pas de facture : rien à demander
  return f;
}

/**
 * Ajoute une facture. `valeurs` : montant (obligatoire), libelle, dateEnvoi, datePaiement (une facture déjà payée : elle est créée « Payée »),
 * dateDemande et sansFacture (facultatifs, voir `avecEtapes`). Rend { erreurs, patch, evenements, facture }.
 */
export function ajouterFacture(projet, valeurs, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const erreurs = validerFacture(valeurs);
  if (Object.keys(erreurs).length) return retour(erreurs);
  const payee = !!valeurs.datePaiement;
  if (!payee && estProjetTermine(projet)) return retour({ projet: MESSAGE_PROJET_TERMINE }); // un impayé ne se cache pas dans un projet terminé
  const facture = avecEtapes({
    id: ctx.nouvelId('factures'),
    libelle: nettoyerEspaces(valeurs.libelle),
    montant: Math.round(lireMontant(valeurs.montant) * 100) / 100,
    dateEnvoi: valeurs.dateEnvoi || null,
    datePaiement: payee ? valeurs.datePaiement : null,
    statut: payee ? 'payee' : 'a_payer',
  }, valeurs);
  const faits = [evenementProjet('facture_ajoutee', `Facture ajoutée : ${libelleFacture(facture)} (${formatEuros(facture.montant)})`, projet, ctx)];
  if (payee) faits.push(evenementEncaissement(projet, facture, ctx));
  return { erreurs: {}, patch: { factures: [...facturesDe(projet), facture] }, evenements: faits, facture };
}

/** Modifie une facture (libellé, montant, date d'envoi, date de demande, « pas de facture » ; date de paiement si elle est payée). Une facture abandonnée ne se modifie pas. */
export function modifierFacture(projet, id, valeurs, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  if (f.statut === 'abandonnee') return retour({ facture: 'Une facture abandonnée ne se modifie pas.' });
  const suivante = { ...f, ...valeurs };
  const erreurs = validerFacture({ ...suivante, datePaiement: f.statut === 'payee' ? suivante.datePaiement : null, sansFacture: valeurs.sansFacture === true && !f.sansFacture });
  if (f.statut === 'payee' && !suivante.datePaiement) erreurs.datePaiement = 'Une facture payée garde sa date de paiement : pour l’enlever, remets-la à payer.'; // sans date, elle sortirait du chiffre d’affaires
  if (Object.keys(erreurs).length) return retour(erreurs);
  const nette = avecEtapes({
    ...f,
    libelle: nettoyerEspaces(suivante.libelle),
    montant: Math.round(lireMontant(suivante.montant) * 100) / 100,
    dateEnvoi: suivante.dateEnvoi || null,
    datePaiement: f.statut === 'payee' ? suivante.datePaiement : null,
  }, valeurs);
  if (JSON.stringify(nette) === JSON.stringify(f)) return sansEffet;
  return { erreurs: {}, patch: { factures: remplacerFacture(projet, nette) }, evenements: [evenementProjet('facture_modifiee', `Facture modifiée : ${libelleFacture(nette)} (${formatEuros(nette.montant)})`, projet, ctx)], facture: nette };
}

/** Marque une facture payée (date du jour par défaut). Une facture se paie en entier : `montant`, s'il est donné, doit être celui de la facture, sinon refus. Compte dans l'encaissé du mois du paiement. */
export function marquerFacturePayee(projet, id, { datePaiement = null, montant = null } = {}, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  if (f.statut === 'payee') return sansEffet;
  if (f.statut === 'abandonnee') return retour({ facture: 'Cette facture est abandonnée : remets-la d’abord à payer.' });
  const jour = datePaiement || aujourdhuiParis(ctx.maintenant);
  if (montant !== null && montant !== undefined && montant !== '') {
    const erreurMontant = validerFacture({ montant }).montant;
    if (erreurMontant) return retour({ montant: erreurMontant });
    if (Math.round(lireMontant(montant) * 100) !== Math.round(lireMontant(f.montant) * 100)) {
      return retour({ montant: `Le montant reçu (${formatEuros(lireMontant(montant))}) ne correspond pas à la facture (${formatEuros(f.montant)}) : une facture se paie en entier. Modifie son montant ou sépare-la en deux lignes.` });
    }
  }
  const erreurs = validerFacture({ montant: f.montant, dateEnvoi: f.dateEnvoi, datePaiement: jour });
  if (Object.keys(erreurs).length) return retour(erreurs);
  const payee = { ...f, montant: Math.round(lireMontant(f.montant) * 100) / 100, datePaiement: jour, statut: 'payee' };
  delete payee.raison;
  delete payee.dateAbandon;
  return { erreurs: {}, patch: { factures: remplacerFacture(projet, payee) }, evenements: [evenementEncaissement(projet, payee, ctx)], facture: payee };
}

/** Note qu'une facture à payer a été envoyée au client (date du jour par défaut) : son échéance part de cette date. Rend { erreurs, patch, evenements, facture }. */
export function noterFactureEnvoyee(projet, id, { dateEnvoi = null } = {}, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  if (f.statut !== 'a_payer') return retour({ facture: f.statut === 'payee' ? 'Cette facture est déjà payée.' : 'Cette facture est abandonnée : remets-la d’abord à payer.' });
  if (f.sansFacture) return retour({ facture: 'Ce paiement n’a pas de facture : il n’y a rien à envoyer.' });
  const jour = dateEnvoi || aujourdhuiParis(ctx.maintenant);
  const erreurs = validerFacture({ montant: f.montant, dateEnvoi: jour, dateDemande: f.dateDemande });
  if (Object.keys(erreurs).length) return retour(erreurs);
  if (f.dateEnvoi === jour) return sansEffet;
  const nette = { ...f, dateEnvoi: jour };
  return { erreurs: {}, patch: { factures: remplacerFacture(projet, nette) }, evenements: [evenementProjet('facture_envoyee', `Facture envoyée au client : ${libelleFacture(nette)} (${formatEuros(nette.montant)})`, projet, ctx)], facture: nette };
}

/** Remet à payer une facture payée (erreur de saisie) ou abandonnée (le client finit par payer). */
export function remettreFactureAPayer(projet, id, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  if (f.statut === 'a_payer') return sansEffet;
  if (estProjetTermine(projet)) return retour({ projet: MESSAGE_PROJET_TERMINE });
  const { raison, dateAbandon, ...reste } = f;
  const nette = { ...reste, datePaiement: null, statut: 'a_payer' };
  return { erreurs: {}, patch: { factures: remplacerFacture(projet, nette) }, evenements: [evenementProjet('facture_remise_a_payer', `Facture remise à payer : ${libelleFacture(nette)}`, projet, ctx)], facture: nette };
}

/** Abandonne une facture (impayé définitif, geste commercial) : la raison est obligatoire. */
export function abandonnerFacture(projet, id, raison, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  if (f.statut === 'abandonnee') return sansEffet;
  if (f.statut === 'payee') return retour({ facture: 'Une facture payée ne s’abandonne pas : remets-la d’abord à payer.' });
  const motif = nettoyerEspaces(raison);
  if (!motif) return retour({ raison: 'Dis en quelques mots pourquoi la facture est abandonnée.' });
  const nette = { ...f, statut: 'abandonnee', raison: motif, dateAbandon: aujourdhuiParis(ctx.maintenant) };
  return { erreurs: {}, patch: { factures: remplacerFacture(projet, nette) }, evenements: [evenementProjet('facture_abandonnee', `Facture abandonnée : ${libelleFacture(nette)} (${motif})`, projet, ctx)], facture: nette };
}

export function supprimerFacture(projet, id, ctx) {
  { const eteint = suiviEteint(ctx); if (eteint) return eteint; }
  const f = trouverFacture(projet, id);
  if (!f) return retour({ facture: 'Facture introuvable.' });
  return { erreurs: {}, patch: { factures: facturesDe(projet).filter((x) => x.id !== id) }, evenements: [evenementProjet('facture_supprimee', `Facture supprimée : ${libelleFacture(f)} (${formatEuros(f.montant)})`, projet, ctx)] };
}

// ---------------------------------------------------------------- écran « Paiements » (16/12/2026, dessin validé par Jérôme)
// Toutes les factures de tous les projets dans un seul tableau. Règles simples, rien n'est écrit :
//  - échéance = date d'envoi + délai de paiement (`reglages.delaiPaiementJours` s'il existe, 30 jours sinon : la valeur des conditions générales des devis) ;
//  - « En retard » = facture à payer dont l'échéance est passée (avant aujourd'hui) ; sans date d'envoi, l'échéance est inconnue : jamais en retard ;
//  - un mois montre les factures payées ce mois-là, les factures abandonnées ce mois-là, et les factures encore à payer envoyées ce mois-là ou avant
//    (une facture en retard d'octobre reste visible en décembre : c'est celle qu'il faut voir) ; « Tous les mois » montre tout ;
//  - les chiffres (cartes, total) ne comptent jamais les essais (`test: true`), comme tous les chiffres de l'appli (`sansTests`) ; les lignes d'essai restent visibles avec leur badge ;
//  - « Reçu » réutilise EXACTEMENT `CALCULS.ca_encaisse` (même chiffre que l'objectif « Chiffre d'affaires encaissé »).

export const DELAI_PAIEMENT_DEFAUT = 30;
/**
 * Société qui fait les factures (étape « Demandée à … », 16/12/2026) : réglage du CRM `societeFacturation` (Réglages > Affaires et projets > Options),
 * lu comme `delaiPaiementJours`. Absent ou vide : un texte neutre, « la société de facturation ». Rend le nom nettoyé (60 caractères au plus) ou null.
 */
export const SOCIETE_FACTURATION_MAX = 60;
export function societeFacturation(reglages) {
  const v = reglages?.societeFacturation;
  return typeof v === 'string' && nettoyerEspaces(v) ? nettoyerEspaces(v).slice(0, SOCIETE_FACTURATION_MAX) : null;
}
export const libelleDemande = (reglages) => `Demandée à ${societeFacturation(reglages) ?? 'la société de facturation'}`;
export const libelleDemandeLe = (reglages) => `${libelleDemande(reglages)} le`;
/** Bulle d'une ligne sans facture. */
export const texteSansFacture = (reglages) => (societeFacturation(reglages) ? `Pas de facture ${societeFacturation(reglages)} pour ce paiement.` : 'Pas de facture pour ce paiement.');
export const TOUS_LES_MOIS = 'tous';
export const SANS_CLIENT = '__sans__';

/** Délai de paiement en jours : `reglages.delaiPaiementJours` s'il est un entier de 0 à 365, sinon 30. */
export function delaiPaiementJours(reglages) {
  const v = reglages?.delaiPaiementJours;
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isInteger(n) && n >= 0 && n <= 365 ? n : DELAI_PAIEMENT_DEFAUT;
}

const jourValide = (j) => typeof j === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j);
const moisDe = (j) => (jourValide(j) ? j.slice(0, 7) : null);

/** Échéance d'une facture (« AAAA-MM-JJ ») ou null sans date d'envoi lisible. */
export const echeanceFacture = (f, delai = DELAI_PAIEMENT_DEFAUT) => (jourValide(f?.dateEnvoi) ? ajouterJours(f.dateEnvoi.slice(0, 10), delai) : null);

/**
 * État affiché d'une facture : 'payee', 'abandonnee', 'demandee' (à payer, demandée mais pas encore envoyée au client), 'retard' (à payer, échéance passée) ou 'a_payer'.
 */
export function etatPaiement(f, aujourdhui, delai = DELAI_PAIEMENT_DEFAUT) {
  if (f?.statut === 'payee') return 'payee';
  if (f?.statut === 'abandonnee') return 'abandonnee';
  if (!f?.sansFacture && jourValide(f?.dateDemande) && !jourValide(f?.dateEnvoi)) return 'demandee';
  const e = echeanceFacture(f, delai);
  return e && aujourdhui && e < aujourdhui ? 'retard' : 'a_payer';
}

/** Pastilles de l'écran (dessin du 16/12/2026), dans l'ordre de la vie d'une facture : toujours un mot avec la couleur. */
export const ETATS_PAIEMENT = Object.freeze([
  { id: 'demandee', libelle: 'Demandée', symbole: '', couleur: '#8d8993' },
  { id: 'a_payer', libelle: 'À payer', symbole: '⏱', couleur: '#ecbc06' },
  { id: 'retard', libelle: 'En retard', symbole: '⚠', couleur: '#fd6455' },
  { id: 'payee', libelle: 'Payé', symbole: '✓', couleur: '#3fbf7f' },
  { id: 'abandonnee', libelle: 'Abandonné', symbole: '', couleur: COULEUR_ABANDONNEE },
]);
export const etatPaiementDe = (id) => ETATS_PAIEMENT.find((e) => e.id === id) ?? ETATS_PAIEMENT[1];
/** Une ligne qui attend encore de l'argent (À recevoir) : demandée, à payer ou en retard. */
export const attendPaiement = (etat) => etat === 'a_payer' || etat === 'retard' || etat === 'demandee';

/**
 * Lignes du tableau : une par facture de chaque projet (archivés compris : leurs factures payées comptent aussi dans l'encaissé).
 * `client(projet)` rend { id, nom } (organisation, sinon personne) ou null.
 * Rend [{ projetId, projetTitre, test, facture, libelle, montant, echeance, etat, client }].
 */
export function lignesPaiements(projets = [], { aujourdhui, delai = DELAI_PAIEMENT_DEFAUT, client = () => null } = {}) {
  return (projets || []).flatMap((p) => facturesDe(p).map((f) => ({
    projetId: p.id, projetTitre: p.titre ?? '', test: p.test === true, facture: f,
    libelle: libelleFacture(f), montant: Number(f.montant) || 0,
    echeance: echeanceFacture(f, delai), etat: etatPaiement(f, aujourdhui, delai), client: client(p) ?? null,
  })));
}

/** La ligne appartient-elle au mois choisi (« AAAA-MM » ou TOUS_LES_MOIS) ? Voir la règle en tête de section. */
export function ligneDuMois(l, mois) {
  if (!mois || mois === TOUS_LES_MOIS) return true;
  const f = l.facture || {};
  // Une date manquante ne cache jamais une ligne (règle « on ne masque pas ») : payée sans date de paiement, abandonnée sans aucune date = visible dans tous les mois, avec « – » et ⓘ.
  if (l.etat === 'payee') { const m = moisDe(f.datePaiement); return !m || m === mois; }
  if (l.etat === 'abandonnee') { const m = moisDe(f.dateAbandon) ?? moisDe(f.dateEnvoi); return !m || m === mois; }
  const envoi = moisDe(f.dateEnvoi) ?? moisDe(f.dateDemande);
  return !envoi || envoi <= mois; // à payer : envoyée (ou demandée) ce mois-là ou avant ; sans aucune date, visible dans tous les mois (avec son ⓘ)
}

/** Filtre du tableau : mois et client (`clientId` vide = tous ; SANS_CLIENT = lignes sans client). */
export function filtrerPaiements(lignes, { mois = TOUS_LES_MOIS, clientId = '' } = {}) {
  return (lignes || []).filter((l) => ligneDuMois(l, mois)
    && (!clientId || (clientId === SANS_CLIENT ? !l.client : l.client?.id === clientId)));
}

const RANG_ETAT = { retard: 0, a_payer: 1, demandee: 2, payee: 3, abandonnee: 4 };
const dateDeTri = (l) => (l.etat === 'payee' ? l.facture?.datePaiement : l.etat === 'abandonnee' ? (l.facture?.dateAbandon || l.facture?.dateEnvoi) : l.etat === 'demandee' ? l.facture?.dateDemande : l.echeance) || '';
/** Tri : en retard d'abord, puis à payer (échéance la plus proche d'abord, sans échéance à la fin), puis demandées (pas encore envoyées), puis payées (les plus récentes d'abord), puis abandonnées. */
export function trierPaiements(lignes) {
  return [...(lignes || [])].sort((a, b) => {
    if (RANG_ETAT[a.etat] !== RANG_ETAT[b.etat]) return RANG_ETAT[a.etat] - RANG_ETAT[b.etat];
    const da = dateDeTri(a);
    const db = dateDeTri(b);
    if (da !== db) {
      if (!da) return 1;
      if (!db) return -1;
      const ordre = da < db ? -1 : 1;
      return a.etat === 'payee' || a.etat === 'abandonnee' ? -ordre : ordre;
    }
    return String(a.libelle).localeCompare(String(b.libelle), 'fr');
  });
}

const arrondi = (n) => Math.round(n * 100) / 100;
/** Totaux des lignes (essais exclus) : { recu (payées), aRecevoir (à payer, retards et demandées compris), enRetard, total (reçu + à recevoir) }. Abandonnées : jamais comptées. */
export function totauxPaiements(lignes, { mois = TOUS_LES_MOIS } = {}) {
  // Une ligne payée sans date de paiement est montrée dans chaque mois, mais n'est comptée que dans « Tous les mois » (sinon elle compterait douze fois).
  const reelles = (lignes || []).filter((l) => !l.test && !(l.etat === 'payee' && mois && mois !== TOUS_LES_MOIS && !moisDe(l.facture?.datePaiement)));
  const somme = (etats) => arrondi(reelles.filter((l) => etats.includes(l.etat)).reduce((t, l) => t + l.montant, 0));
  const recu = somme(['payee']);
  const aRecevoir = somme(['a_payer', 'retard', 'demandee']);
  return { recu, aRecevoir, enRetard: somme(['retard']), total: arrondi(recu + aRecevoir) };
}

/**
 * « Reçu » de la carte : `CALCULS.ca_encaisse` tel quel (essais exclus, anciens encaissements des affaires compris) pour le mois choisi ;
 * pour « Tous les mois », la somme de ce même calcul sur chaque mois où quelque chose a été encaissé.
 */
export function recuDuFiltre({ affaires = [], projets = [] } = {}, mois) {
  const calculer = (m) => CALCULS.ca_encaisse.calculer({ affaires, projets }, m);
  if (mois && mois !== TOUS_LES_MOIS) return arrondi(calculer(mois));
  const tous = new Set([
    ...(affaires || []).flatMap((a) => (a.encaissements || []).map((e) => (e.date ? moisParis(e.date) : null))), // une date d'encaissement d'affaire est un instant (Timestamp ou Date)
    ...(projets || []).flatMap((p) => facturesDe(p).filter((f) => f.statut === 'payee').map((f) => moisDe(f.datePaiement))),
  ].filter(Boolean));
  return arrondi([...tous].reduce((s, m) => s + calculer(m), 0));
}

/** Part de « Reçu » qui vient des anciens encaissements notés sur les affaires (avant la 2.2) : ils n'ont pas de ligne dans le tableau. */
export const recuHorsTableau = ({ affaires = [] } = {}, mois) => recuDuFiltre({ affaires, projets: [] }, mois);

const moisSuivant = (m, sens) => {
  let [a, n] = m.split('-').map(Number);
  n += sens;
  if (n === 0) { n = 12; a -= 1; } else if (n === 13) { n = 1; a += 1; }
  return `${a}-${String(n).padStart(2, '0')}`;
};
/** Mois proposés dans la liste, du plus récent au plus ancien : du mois courant (ou d'un mois à venir déjà saisi) au plus ancien mois où une facture a été envoyée, payée ou abandonnée. */
export function moisProposes(projets, moisCourant) {
  const vus = [moisCourant, ...(projets || []).flatMap((p) => facturesDe(p).flatMap((f) => [moisDe(f.dateDemande), moisDe(f.dateEnvoi), moisDe(f.datePaiement), moisDe(f.dateAbandon)]))].filter(Boolean).sort();
  const liste = [];
  for (let m = vus.at(-1); m >= vus[0] && liste.length < 600; m = moisSuivant(m, -1)) liste.push(m);
  return liste;
}

// ---------------------------------------------------------------- avancement et retard
// Les tâches sont [{ fait, date }] (collection projets_taches, étape 4) : ces fonctions ne dépendent que de ces deux champs.

/** Avancement : { faites, total, ratio } (ratio de 0 à 1 ; 0 quand il n'y a aucune tâche). */
export function progressionProjet(taches = []) {
  const total = taches.length;
  const faites = taches.filter((t) => t.fait).length;
  return { faites, total, ratio: total ? faites / total : 0 };
}

export const tacheEnRetard = (t, aujourdhui) => !t.fait && !!t.date && t.date < aujourdhui;

/** En retard : fin prévue dépassée sans être terminé, ou une tâche non faite dont la date est passée. Un projet terminé ou archivé n'est jamais en retard. */
export function estProjetEnRetard(projet, taches = [], aujourdhui) {
  if (!estProjetActif(projet)) return false;
  if (projet.dateFin && projet.dateFin < aujourdhui) return true;
  return taches.some((t) => tacheEnRetard(t, aujourdhui));
}

/** Pastille d'un projet, comme celle des affaires : rouge (en retard), verte (une tâche à faire), grise (rien à signaler ou projet à l'arrêt). */
export function pastilleProjet(projet, taches = [], aujourdhui) {
  if (!estProjetActif(projet)) return 'grise';
  if (estProjetEnRetard(projet, taches, aujourdhui)) return 'rouge';
  return taches.some((t) => !t.fait) ? 'verte' : 'grise';
}

// ---------------------------------------------------------------- tâches d'un projet (collection projets_taches)
// Une tâche appartient à un projet et à une phase ; `ordre` la place dans sa phase. Les tâches datées et non faites d'un projet vivant remontent
// dans « En retard » et « Aujourd'hui » de l'Accueil (collection séparée des activités du CRM, une seule liste du matin).

const estHeure = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '');

/** Titre obligatoire ; date « AAAA-MM-JJ » et heure « HH:MM » facultatives ; phase et assigné parmi les valeurs connues. */
export function validerTache(v = {}, config) {
  const erreurs = {};
  if (!nettoyerEspaces(v.titre)) erreurs.titre = 'Le titre est obligatoire.';
  if (v.phase && !phaseActive(v.phase, config)) erreurs.phase = 'Phase inconnue ou désactivée.';
  if (v.date && !estJour(v.date)) erreurs.date = 'La date doit être au format AAAA-MM-JJ.';
  if (v.heure && !estHeure(v.heure)) erreurs.heure = 'L’heure doit être au format HH:MM.';
  if (v.assigneA && !membresAssignables(config).some((a) => a.id === v.assigneA)) erreurs.assigneA = 'Personne inconnue : elle n’est pas membre de l’espace.';
  return erreurs;
}

/** Les tâches d'un projet par ordre d'affichage : phase (dans l'ordre des phases), puis `ordre`, puis titre. */
export function tachesDuProjet(taches, projetId, config) {
  const rang = (t) => rangPhase(t.phase, config);
  return (taches || []).filter((t) => t.projetId === projetId)
    .sort((a, b) => rang(a) - rang(b) || (a.ordre ?? 0) - (b.ordre ?? 0) || normaliser(a.titre).localeCompare(normaliser(b.titre)));
}

/**
 * Les phases actives avec leurs tâches (une phase sans tâche a une liste vide) : [{ phase, taches, faites }].
 * Une phase désactivée qui porte encore des tâches reste montrée, pour qu'aucune tâche ne disparaisse.
 */
export function tachesParPhase(taches, projetId, config) {
  const siennes = tachesDuProjet(taches, projetId, config);
  const montrees = configDe(config).phases.filter((p) => p.actif || siennes.some((t) => t.phase === p.id));
  return montrees.map((phase) => {
    const liste = siennes.filter((t) => t.phase === phase.id);
    return { phase, taches: liste, faites: liste.filter((t) => t.fait).length };
  });
}

/** Document d'une nouvelle tâche. `ordre` : sa place dans la phase (le plan le calcule). */
export function nouvelleTache(valeurs, ctx) {
  const config = configDe(ctx);
  const membre = membresAssignables(config).find((m) => m.id === valeurs.assigneA) ?? membresAssignables(config).find((m) => m.id === assigneParDefaut(config, ctx.auteur)) ?? null;
  return {
    titre: nettoyerEspaces(valeurs.titre),
    projetId: valeurs.projetId,
    phase: phaseActive(valeurs.phase, config) ? valeurs.phase : phaseDeDepart(config),
    ordre: valeurs.ordre ?? 1,
    date: estJour(valeurs.date) ? valeurs.date : null,
    heure: estHeure(valeurs.heure) ? valeurs.heure : '',
    fait: false,
    dateFait: null,
    assigneA: membre?.id ?? '',
    assigneNom: membre?.libelle ?? '',
    auteur: ctx.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

const prochainOrdre = (taches, projetId, phase) => 1 + Math.max(0, ...(taches || []).filter((t) => t.projetId === projetId && t.phase === phase).map((t) => t.ordre ?? 0));

/** Crée une tâche à la fin de sa phase. `valeurs.phase` : la phase du projet par défaut (c'est l'écran qui la donne). Refus : { erreurs, ecritures: [] }. */
export function planCreerTache({ projet, taches = [], valeurs }, ctx) {
  const config = configDe(ctx);
  const phase = phaseActive(valeurs.phase, config) ? valeurs.phase : (phaseActive(projet.phase, config) ? projet.phase : phaseDeDepart(config));
  const complet = { ...valeurs, phase, projetId: projet.id };
  const erreurs = validerTache(complet, config);
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const id = ctx.nouvelId(C.projetsTaches);
  return {
    erreurs: {},
    id,
    ecritures: [ecritureCreer(C.projetsTaches, id, nouvelleTache(heriterTest({ ...complet, ordre: prochainOrdre(taches, projet.id, phase) }, { projet }), ctx), { horodater: ['creeLe'] })],
  };
}

/**
 * Modifie une tâche (titre, date, heure, assigné, phase). Changer de phase la place à la fin de la nouvelle phase.
 * `patch` vide : rien à écrire. Refus : { erreurs, ecritures: [] }.
 */
export function planMajTache({ tache, patch, taches = [], config }) {
  const erreurs = validerTache({ titre: tache.titre, ...patch }, config);
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const net = { ...patch };
  if (net.assigneA) net.assigneNom = membresAssignables(config).find((m) => m.id === net.assigneA)?.libelle ?? '';
  if (net.titre !== undefined) net.titre = nettoyerEspaces(net.titre);
  if (net.date === '') net.date = null;
  if (net.phase && net.phase !== tache.phase) net.ordre = prochainOrdre(taches, tache.projetId, net.phase);
  const changes = Object.fromEntries(Object.entries(net).filter(([k, v]) => v !== tache[k]));
  return { erreurs: {}, patch: changes, ecritures: modifierSiPatch(C.projetsTaches, tache.id, changes) };
}

/** Coche une tâche : « fait » et sa date, avec un événement dans le fil du projet. Déjà faite : rien. */
export function planTacheFaite({ tache, projet = null }, ctx) {
  if (tache.fait) return { ecritures: [] };
  return {
    ecritures: [
      ...modifierSiPatch(C.projetsTaches, tache.id, { fait: true, dateFait: ctx.maintenant }),
      ...(projet ? evenements([evenementProjet('tache_faite', `Livrable fait : ${tache.titre}`, projet, ctx)], ctx) : []),
    ],
  };
}

/** Décoche une tâche (elle redevient à faire). */
export const planTacheNonFaite = ({ tache }) => ({ ecritures: tache.fait ? modifierSiPatch(C.projetsTaches, tache.id, { fait: false, dateFait: null }) : [] });

export const planSupprimerTache = (id) => ({ ecritures: [ecritureSupprimer(C.projetsTaches, id)] });

/**
 * Monte (`sens` = -1) ou descend (+1) une tâche dans sa phase : les tâches de la phase sont remises en ordre 1, 2, 3… et seules celles
 * dont la place change sont écrites. Au bord de la liste : rien.
 */
export function planDeplacerTache({ tache, taches = [], sens }) {
  const liste = tachesDuProjet(taches, tache.projetId).filter((t) => t.phase === tache.phase);
  const i = liste.findIndex((t) => t.id === tache.id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= liste.length) return { ecritures: [] };
  [liste[i], liste[j]] = [liste[j], liste[i]];
  return { ecritures: liste.flatMap((t, k) => (t.ordre === k + 1 ? [] : [ecritureModifier(C.projetsTaches, t.id, { ordre: k + 1 })])) };
}

/**
 * Tâches à montrer dans le bloc « À faire » de l'Accueil : non faites, datées, d'un projet vivant (ni terminé, ni archivé).
 * { enRetard, aujourdhui } triés par date puis heure ; chaque tâche est rendue avec son projet : { ...tache, projet }.
 */
export function tachesPointsCles(taches, projets, aujourdhui) {
  const vivants = new Map((projets || []).filter(estProjetActif).map((p) => [p.id, p]));
  const cle = (t) => `${t.date}T${t.heure || '00:00'}`;
  const ouvertes = (taches || []).filter((t) => !t.fait && t.date && vivants.has(t.projetId))
    .map((t) => ({ ...t, projet: vivants.get(t.projetId) }))
    .sort((a, b) => cle(a).localeCompare(cle(b)));
  return { enRetard: ouvertes.filter((t) => t.date < aujourdhui), aujourdhui: ouvertes.filter((t) => t.date === aujourdhui) };
}

// ---------------------------------------------------------------- modèles de projet (collection projets_modeles)
// Un modèle = un nom, une offre liée (facultative), une liste de tâches types (titre, phase, délai en jours après le début du projet).
// Créer un projet depuis un modèle crée ses tâches, avec leurs dates calculées. Les modèles de départ sont écrits ici ; les copies de la base
// sont modifiables (Réglages, « Modèles de projets »).

/** Modèles de Jérôme (03/10/2026), semés seulement dans sa base. Délai `null` : pas de date (elle se pose au fil de l'eau). */
export const MODELES_JEROME = [
  {
    id: 'audit', nom: 'Audit', offreId: 'audit', actif: true, ordre: 1,
    taches: [
      { id: 'audit-interview', titre: 'Interview', phase: 'decouverte', delaiJours: null, ordre: 1 },
      { id: 'audit-rapport', titre: 'Créer le rapport', phase: 'livraison', delaiJours: null, ordre: 1 },
      { id: 'audit-debriefing', titre: 'Débriefing avec le client', phase: 'livraison', delaiJours: null, ordre: 2 },
    ],
  },
  {
    id: 'accompagnement', nom: 'Accompagnement', offreId: 'accompagnement', actif: true, ordre: 2,
    taches: [{ id: 'accompagnement-lancement', titre: 'Rendez-vous de lancement', phase: 'lancement', delaiJours: null, ordre: 1 }],
  },
];

/** Jeu neutre d'un nouvel espace : un seul modèle générique, sur les trois premières phases du jeu neutre. */
export const MODELES_NEUTRES = [
  {
    id: 'projet-type', nom: 'Projet type', offreId: null, actif: true, ordre: 1,
    taches: [
      { id: 'projet-type-demarrage', titre: 'Réunion de démarrage', phase: 'phase_1', delaiJours: null, ordre: 1 },
      { id: 'projet-type-point', titre: 'Point d’avancement', phase: 'phase_2', delaiJours: null, ordre: 1 },
      { id: 'projet-type-livraison', titre: 'Livraison au client', phase: 'phase_3', delaiJours: null, ordre: 1 },
    ],
  },
];

const DELAI_MAX = 3650;

export function validerModele(v = {}) {
  const erreurs = {};
  if (!nettoyerEspaces(v.nom)) erreurs.nom = 'Le nom est obligatoire.';
  return erreurs;
}

/** Tâche type : titre obligatoire, phase connue, délai = nombre entier de jours après le début du projet (vide = pas de date). */
export function validerTacheModele(v = {}, config) {
  const erreurs = {};
  if (!nettoyerEspaces(v.titre)) erreurs.titre = 'Le titre est obligatoire.';
  if (v.phase && !phaseActive(v.phase, config)) erreurs.phase = 'Phase inconnue ou désactivée.';
  const d = v.delaiJours;
  if (d !== null && d !== undefined && d !== '' && !(Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= DELAI_MAX)) erreurs.delaiJours = `Le délai est un nombre de jours entre 0 et ${DELAI_MAX}.`;
  return erreurs;
}

const delaiNet = (d) => (d === null || d === undefined || d === '' ? null : Number(d));

/** Les tâches d'un modèle dans l'ordre d'affichage : phase, puis `ordre`. */
export function tachesDuModele(modele, config) {
  const rang = (t) => rangPhase(t.phase, config);
  return [...(modele?.taches || [])].sort((a, b) => rang(a) - rang(b) || (a.ordre ?? 0) - (b.ordre ?? 0));
}

/** Les phases actives (et celles, désactivées, qui portent encore des tâches types) avec leurs tâches types : [{ phase, taches }]. */
export function tachesModeleParPhase(modele, config) {
  const toutes = tachesDuModele(modele, config);
  return configDe(config).phases.filter((p) => p.actif || toutes.some((t) => t.phase === p.id)).map((phase) => ({ phase, taches: toutes.filter((t) => t.phase === phase.id) }));
}

export const modelesActifs = (modeles) => (modeles || []).filter((m) => m.actif !== false).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));

/** Le modèle proposé pour une offre : le premier modèle actif qui y est lié (null s'il n'y en a pas). */
export const modeleParOffre = (modeles, offreId) => (offreId ? modelesActifs(modeles).find((m) => m.offreId === offreId) ?? null : null);

/** Les tâches d'un modèle devenues vraies tâches d'un projet : date = début du projet + délai, ordre repris dans chaque phase. */
function ecrituresTachesModele(modele, { projetId, dateDebut, test = false }, ctx) {
  if (!modele) return [];
  const comptes = {};
  return tachesDuModele(modele, configDe(ctx)).map((t) => {
    comptes[t.phase] = (comptes[t.phase] || 0) + 1;
    const id = ctx.nouvelId(C.projetsTaches);
    const delai = delaiNet(t.delaiJours);
    return ecritureCreer(C.projetsTaches, id, nouvelleTache({
      titre: t.titre, projetId, phase: t.phase, ordre: comptes[t.phase], date: delai === null ? null : ajouterJours(dateDebut, delai),
      ...(test === true ? { test: true } : {}), // les tâches du modèle héritent du projet créé
    }, ctx), { horodater: ['creeLe'] });
  });
}

/** Document d'un nouveau modèle (sans tâche). */
export function nouveauModele(valeurs, ctx, ordre = 1) {
  return {
    nom: nettoyerEspaces(valeurs.nom),
    offreId: valeurs.offreId || null,
    taches: [],
    actif: true,
    ordre,
    proprietaire: ctx.proprietaire ?? ctx.auteur ?? '',
  };
}

export function planCreerModele({ valeurs, modeles = [] }, ctx) {
  const erreurs = validerModele(valeurs);
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const id = ctx.nouvelId(C.projetsModeles);
  const ordre = 1 + Math.max(0, ...modeles.map((m) => m.ordre ?? 0));
  return { erreurs: {}, id, ecritures: [ecritureCreer(C.projetsModeles, id, nouveauModele(valeurs, ctx, ordre), MARQUES_CREATION)] };
}

/** Modifie le nom, l'offre ou l'état (actif) d'un modèle. */
export function planMajModele({ modele, patch }) {
  const erreurs = validerModele({ nom: modele.nom, ...patch });
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const net = { ...patch };
  if (net.nom !== undefined) net.nom = nettoyerEspaces(net.nom);
  if ('offreId' in net) net.offreId = net.offreId || null;
  const changes = Object.fromEntries(Object.entries(net).filter(([k, v]) => v !== modele[k]));
  return { erreurs: {}, patch: changes, ecritures: modifierSiPatch(C.projetsModeles, modele.id, changes, MARQUES_MODIFICATION) };
}

/** Supprime un modèle. Les projets déjà créés le gardent comme « modèle d'origine » (information seulement). */
export const planSupprimerModele = (id) => ({ ecritures: [ecritureSupprimer(C.projetsModeles, id)] });

const ecrireTachesModele = (modele, taches) => ({ ecritures: modifierSiPatch(C.projetsModeles, modele.id, { taches }, MARQUES_MODIFICATION) });

/** Ajoute une tâche type à la fin de sa phase. */
export function planAjouterTacheModele({ modele, valeurs }, ctx) {
  const config = configDe(ctx);
  const phase = phaseActive(valeurs.phase, config) ? valeurs.phase : phaseDeDepart(config);
  const erreurs = validerTacheModele({ ...valeurs, phase }, config);
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const ordre = 1 + Math.max(0, ...(modele.taches || []).filter((t) => t.phase === phase).map((t) => t.ordre ?? 0));
  const tache = { id: ctx.nouvelId(C.projetsModeles), titre: nettoyerEspaces(valeurs.titre), phase, delaiJours: delaiNet(valeurs.delaiJours), ordre };
  return { erreurs: {}, ...ecrireTachesModele(modele, [...(modele.taches || []), tache]) };
}

/** Modifie une tâche type (titre, délai, phase). Changer de phase la place à la fin de la nouvelle phase. */
export function planMajTacheModele({ modele, tacheId, patch, config }) {
  const tache = (modele.taches || []).find((t) => t.id === tacheId);
  if (!tache) return { erreurs: { tache: 'Livrable introuvable.' }, ecritures: [] };
  const erreurs = validerTacheModele({ titre: tache.titre, ...patch }, config);
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const net = { ...patch };
  if (net.titre !== undefined) net.titre = nettoyerEspaces(net.titre);
  if ('delaiJours' in net) net.delaiJours = delaiNet(net.delaiJours);
  if (net.phase && net.phase !== tache.phase) net.ordre = 1 + Math.max(0, ...modele.taches.filter((t) => t.phase === net.phase).map((t) => t.ordre ?? 0));
  const changes = Object.fromEntries(Object.entries(net).filter(([k, v]) => v !== tache[k]));
  if (!Object.keys(changes).length) return { erreurs: {}, ecritures: [] };
  return { erreurs: {}, ...ecrireTachesModele(modele, modele.taches.map((t) => (t.id === tacheId ? { ...t, ...changes } : t))) };
}

export const planSupprimerTacheModele = ({ modele, tacheId }) => ecrireTachesModele(modele, (modele.taches || []).filter((t) => t.id !== tacheId));

/** Monte (`sens` = -1) ou descend (+1) une tâche type dans sa phase ; les tâches de la phase sont remises en ordre 1, 2, 3… Au bord : rien. */
export function planDeplacerTacheModele({ modele, tacheId, sens, config }) {
  const tache = (modele.taches || []).find((t) => t.id === tacheId);
  if (!tache) return { ecritures: [] };
  const liste = tachesDuModele(modele, config).filter((t) => t.phase === tache.phase);
  const i = liste.findIndex((t) => t.id === tacheId);
  const j = i + sens;
  if (j < 0 || j >= liste.length) return { ecritures: [] };
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const place = new Map(liste.map((t, k) => [t.id, k + 1]));
  return ecrireTachesModele(modele, modele.taches.map((t) => (place.has(t.id) ? { ...t, ordre: place.get(t.id) } : t)));
}

/** Création des modèles de départ (premier lancement) : les identifiants sont fixes, donc le même plan rejoué n'en fait jamais deux. */
export function planInitialiserModeles({ racine = false } = {}) {
  return { ecritures: (racine ? MODELES_JEROME : MODELES_NEUTRES).map(({ id, ...donnees }) => ecritureCreer(C.projetsModeles, id, structuredClone(donnees), MARQUES_CREATION)) };
}

// ---------------------------------------------------------------- liens

/** Le projet d'une affaire (au plus un). Les anciens projets d'extraction (nature `extraction`, supprimée le 18/10/2026) ne comptent pas comme « son projet » : ils restent lisibles dans la liste des projets, sans bloquer la création du vrai projet. */
export const projetDeAffaire = (projets, affaireId) => (projets || []).find((p) => affaireId && p.affaireId === affaireId && p.nature !== 'extraction') ?? null;

/** Projets liés à une fiche : { affaireId } | { personneId } | { organisationId }. */
export function projetsLies(projets, lien) {
  const [cle, id] = Object.entries(lien)[0];
  return (projets || []).filter((p) => id && p[cle] === id);
}

/** Liens à poser sur un élément du fil (note, événement) rattaché à un projet : le projet et tout ce que le projet relie. */
export function liensProjet(projet) {
  return {
    personneId: projet.personneId ?? null,
    organisationId: projet.organisationId ?? null,
    affaireId: projet.affaireId ?? null,
    projetId: projet.id ?? null,
    // Mode test : une note ou une activité d'un projet de test hérite du repère (ajouté seulement s'il est vrai : jamais `test: false`).
    ...(projet.test === true ? { test: true } : {}),
  };
}

// ---------------------------------------------------------------- affaire gagnée : créer ou lier un projet
// Décisions du 06/10/2026 : depuis la fiche d'une affaire GAGNÉE, on crée un projet ou on en lie un existant ; au plus un projet par affaire
// (`affaire.projetId` ↔ `projet.affaireId`, les deux côtés s'écrivent dans le même plan) ; une affaire gagnée peut rester sans projet.

/** Le projet d'une affaire : celui qui la cite, sinon celui que l'affaire cite. */
export function projetLieAAffaire(projets, affaire) {
  if (!affaire) return null;
  return projetDeAffaire(projets, affaire.id) ?? (affaire.projetId ? (projets || []).find((p) => p.id === affaire.projetId) ?? null : null);
}

/** Erreurs d'un lien affaire ↔ projet à créer ({} si tout va bien). `projet` : le projet à lier (absent pour une création). */
export function validerLienAffaire({ affaire, projet = null, projets = [] }) {
  if (affaire?.statut !== 'gagnee') return { affaire: 'Seule une affaire gagnée peut avoir un projet.' };
  if (projetLieAAffaire(projets, affaire)) return { affaire: 'Cette affaire a déjà un projet.' };
  if (projet?.affaireId) return { projet: 'Ce projet est déjà lié à une affaire.' };
  if (projet?.archive) return { projet: 'Ce projet est archivé : sors-le d’abord des archives.' };
  return {};
}

/** Projets qu'on peut lier à une affaire : sans affaire, pas archivés, par ordre alphabétique. */
export const projetsLiables = (projets) => (projets || []).filter((p) => !p.affaireId && !p.archive).sort((a, b) => normaliser(a.titre).localeCompare(normaliser(b.titre)));

/**
 * Crée le projet d'une affaire gagnée : il reprend le titre, la personne, l'organisation, l'offre, l'adresse GitHub et le dossier de l'affaire
 * (`valeurs` peut en changer). Même plan : l'affaire reçoit `projetId`. Refus : { erreurs, ecritures: [] }.
 * `notesAffaire` : les notes de l'affaire ; le texte de sa note épinglée est COPIÉ dans la note épinglée de départ du projet (I5).
 */
export function planCreerProjetDepuisAffaire({ affaire, projets = [], valeurs = {}, modele = null, notesAffaire = [], texteNote }, ctx) {
  const erreurs = validerLienAffaire({ affaire, projets });
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const id = ctx.nouvelId(C.projets);
  const fiche = nouveauProjet(heriterTest({
    titre: affaire.titre, personneId: affaire.personneId, organisationId: affaire.organisationId, offreId: affaire.offreId,
    urlGithub: affaire.urlGithub, urlDossier: affaire.urlDossier, ...valeurs, affaireId: affaire.id,
    ...(modele ? { modeleId: modele.id } : {}),
  }, { affaire }), ctx);
  // `texteNote` (ancien paramètre MCP `description`) l'emporte sur la copie de la note de l'affaire.
  const originale = texteNote ? null : noteEpingleeAffaire(notesAffaire, affaire.id); // chaîne vide = « non donné » : on copie
  const note = ecritureNoteDeDepart(liensProjet({ ...fiche, id }), ctx, originale?.texte ?? (texteNote || ''), { copieDeNoteId: originale?.id ?? null });
  return {
    erreurs: {},
    id,
    titre: fiche.titre,
    noteId: note.id,
    ecritures: [
      ecritureCreer(C.projets, id, fiche, MARQUES_CREATION),
      ...ecrituresTachesModele(modele, { projetId: id, dateDebut: fiche.dateDebut, test: fiche.test === true }, ctx),
      ...modifierSiPatch(C.affaires, affaire.id, { projetId: id }, MARQUES_MODIFICATION),
      ...evenements([evenementProjet('projet_cree', `Projet créé : ${fiche.titre}`, { ...fiche, id }, ctx)], ctx),
      note,
    ],
  };
}

/**
 * Lie un projet existant (sans affaire) à une affaire gagnée. Le projet garde ce qu'il a déjà ; ce qui lui manque (personne, organisation, offre,
 * adresse GitHub, dossier) est repris de l'affaire.
 */
export function planLierProjet({ affaire, projet, projets = [] }, ctx) {
  const erreurs = validerLienAffaire({ affaire, projet, projets });
  if (Object.keys(erreurs).length) return { erreurs, ecritures: [] };
  const patch = { affaireId: affaire.id };
  for (const champ of ['personneId', 'organisationId', 'offreId']) if (!projet[champ] && affaire[champ]) patch[champ] = affaire[champ];
  for (const champ of ['urlGithub', 'urlDossier']) if (!projet[champ] && affaire[champ]) patch[champ] = affaire[champ];
  return {
    erreurs: {},
    patch,
    ecritures: [
      ...modifierSiPatch(C.projets, projet.id, patch, MARQUES_MODIFICATION),
      ...modifierSiPatch(C.affaires, affaire.id, { projetId: projet.id }, MARQUES_MODIFICATION),
      ...evenements([evenementProjet('projet_lie', `Projet lié à l’affaire : ${affaire.titre}`, { ...projet, ...patch }, ctx)], ctx),
    ],
  };
}

/** Détache un projet de son affaire : le projet et l'affaire restent, seul le lien disparaît des deux côtés. `affaire` peut manquer (lien resté seul d'un côté). */
export function planDelierProjet({ projet, affaire = null }, ctx) {
  if (!projet?.affaireId) return { erreurs: { projet: 'Ce projet n’est lié à aucune affaire.' }, ecritures: [] };
  if (affaire && affaire.id !== projet.affaireId) return { erreurs: { projet: 'Ce projet n’est pas lié à cette affaire.' }, ecritures: [] };
  return {
    erreurs: {},
    ecritures: [
      ...modifierSiPatch(C.projets, projet.id, { affaireId: null }, MARQUES_MODIFICATION),
      ...(affaire?.projetId === projet.id ? modifierSiPatch(C.affaires, affaire.id, { projetId: null }, MARQUES_MODIFICATION) : []),
      ...evenements([evenementProjet('projet_delie', `Projet détaché de l’affaire${affaire ? ` : ${affaire.titre}` : ''}`, projet, ctx)], ctx),
    ],
  };
}

/**
 * Notes à montrer dans un projet : les siennes, plus celles de son affaire (montrées, pas déplacées : elles restent sur l'affaire et sont
 * marquées `deAffaire`, en lecture seule). Une note n'apparaît qu'une fois.
 */
export function notesDuProjet(notesProjet = [], notesAffaire = [], projetId) {
  const vues = new Set();
  const sorties = [];
  for (const n of [...notesProjet, ...notesAffaire]) {
    if (vues.has(n.id)) continue;
    vues.add(n.id);
    sorties.push(n.projetId === projetId ? n : { ...n, deAffaire: true });
  }
  return sorties;
}

// ---------------------------------------------------------------- filtres (écran Projets)

export const CRITERES_PROJETS_VIDES = Object.freeze({ recherche: '', phases: [], statuts: [], enRetard: false, tests: FILTRE_TESTS_DEFAUT });

/** Critères complets : les clés manquantes reprennent leur valeur vide (comme `criteresComplets` du CRM). */
export function criteresProjetsComplets(c = {}) {
  return {
    recherche: c.recherche ?? '',
    phases: [...(c.phases ?? [])],
    // un filtre enregistré avant la suppression de la pause peut contenir « en_pause » : il se lit comme « actif » (sans doublon)
    statuts: [...new Set((c.statuts ?? []).map((s) => (s === 'en_pause' ? 'actif' : s)))],
    enRetard: !!c.enRetard,
    tests: modeTestsValide(c.tests),
  };
}

/** Vrai quand il y a quelque chose à enregistrer : une recherche ou au moins un filtre. */
export const criteresProjetsActifs = (c = {}) => !!nettoyerEspaces(c.recherche) || filtresProjetsActifs(c) > 0;

/** Les filtres enregistrés qui concernent les projets (ils vivent avec ceux du CRM, dans crm_parametres/filtres, avec `liste: 'projets'`). */
export const filtresEnregistresProjets = (filtres = []) => filtres.filter((f) => f.liste === 'projets');

/**
 * Nouveau filtre enregistré : { id, nom, liste: 'projets', criteres, ordre }. `suffixe` rend l'identifiant unique (4 caractères au hasard).
 * Refus (`erreurs.nom`) si le nom est vide ou déjà pris par un autre filtre de projets.
 */
export function nouveauFiltreProjets(nom, criteres, filtres = [], suffixe = '') {
  const n = nettoyerEspaces(nom);
  if (!n) return { erreurs: { nom: 'Le nom du filtre est obligatoire.' }, filtre: null };
  if (filtresEnregistresProjets(filtres).some((f) => normaliser(f.nom) === normaliser(n))) return { erreurs: { nom: 'Un filtre porte déjà ce nom.' }, filtre: null };
  const id = `${normaliser(n).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'filtre'}_${suffixe}`;
  return { erreurs: {}, filtre: { id, nom: n, liste: 'projets', criteres: criteresProjetsComplets(criteres), ordre: filtres.length + 1 } };
}

/** Nombre de filtres posés (la recherche n'est pas un filtre : elle a son propre champ). */
export function filtresProjetsActifs(c = {}) {
  const k = criteresProjetsComplets(c);
  return [k.phases.length, k.statuts.length, k.enRetard ? 1 : 0, k.tests !== FILTRE_TESTS_DEFAUT ? 1 : 0].filter(Boolean).length;
}

/**
 * Projets qui répondent aux critères. `archives` : false = ceux du tableau, true = les projets archivés (terminés ou rangés).
 * La recherche (sans accents ni casse) porte sur le titre, la personne et l'organisation ; tous les mots doivent être trouvés.
 * contexte : { personnes, organisations, taches, aujourdhui } (les tâches servent au retard).
 */
export function filtrerProjets(projets, criteres, { personnes = [], organisations = [], taches = [], aujourdhui, archives = false } = {}) {
  const c = criteresProjetsComplets(criteres);
  const nomPersonne = new Map(personnes.map((p) => [p.id, p.nom]));
  const nomOrganisation = new Map(organisations.map((o) => [o.id, o.nom]));
  return (projets || []).filter((p) => {
    if (!!p.archive !== !!archives) return false;
    if (!testsCorrespond(c.tests, p)) return false;
    if (c.phases.length && !c.phases.includes(p.phase)) return false;
    if (c.statuts.length && !c.statuts.includes(statutProjetAffiche(p))) return false;
    if (c.enRetard && !estProjetEnRetard(p, taches.filter((t) => t.projetId === p.id), aujourdhui)) return false;
    return correspondSaisie(c.recherche, [p.titre, nomPersonne.get(p.personneId), nomOrganisation.get(p.organisationId)]);
  });
}

/** Projets d'une phase dans le tableau (les projets archivés n'y sont pas). */
export const projetsDePhase = (projets, phase) => (projets || []).filter((p) => p.phase === phase && !p.archive);

// ---------------------------------------------------------------- plans d'écriture (écran ET, plus tard, serveur MCP)

/**
 * `ctx.nouvelId(collection)` donne un identifiant frais. L'appelant valide d'abord (`validerProjet`).
 * `modele` (facultatif) : le projet part avec les tâches du modèle (dates calculées d'après le début du projet).
 */
export function planCreerProjet(valeurs, ctx, { modele = null, texteNote = '' } = {}) {
  const id = ctx.nouvelId(C.projets);
  const fiche = nouveauProjet(modele ? { ...valeurs, modeleId: modele.id } : valeurs, ctx);
  const note = ecritureNoteDeDepart(liensProjet({ ...fiche, id }), ctx, texteNote);
  return {
    id,
    titre: fiche.titre,
    noteId: note.id,
    ecritures: [
      ecritureCreer(C.projets, id, fiche, MARQUES_CREATION),
      ...ecrituresTachesModele(modele, { projetId: id, dateDebut: fiche.dateDebut, test: fiche.test === true }, ctx),
      ...evenements([evenementProjet('projet_cree', `Projet créé : ${fiche.titre}`, { ...fiche, id }, ctx)], ctx),
      note,
    ],
  };
}

/**
 * Factures et documents vivent dans le projet et la liste est réécrite EN ENTIER : le serveur ne l'écrit que si le projet n'a pas changé depuis
 * la lecture qui a servi au calcul (`exigerAvant`, voir coeur/ecriture.js), sinon un geste croisé serait effacé. L'écran ignore cette condition.
 */
const siProjetInchange = (ecritures, projet) => ecritures.map((e) => (e.type === 'modifier' && e.collection === C.projets && e.id === projet.id ? { ...e, exigerAvant: projet } : e));

/** `suite` (facultatif) : { avant: le projet avant, ctx } ; si le patch change les documents, le fil le dit (filtre « Documents »). */
export const planMajProjet = (id, patch, suite = null) => {
  const ecritures = modifierSiPatch(C.projets, id, patch, MARQUES_MODIFICATION);
  if (!suite?.avant || patch?.documents === undefined) return { ecritures };
  const faits = evenementsDocuments(suite.avant.documents, patch.documents, suite.avant, suite.ctx, (type, texte, projet, c) => evenementProjet(type, texte, projet, c));
  return { ecritures: [...siProjetInchange(ecritures, suite.avant), ...evenements(faits, suite.ctx)] };
};

/** Applique le résultat d'une règle de projet ({ erreurs?, patch, evenements }) : le patch sur le projet, puis les événements du fil. */
export function planResultatProjet(projetId, resultat, ctx) {
  if (resultat.erreurs && Object.keys(resultat.erreurs).length) return { ...resultat, ecritures: [] };
  return { ...resultat, ecritures: [...modifierSiPatch(C.projets, projetId, resultat.patch, MARQUES_MODIFICATION), ...evenements(resultat.evenements, ctx)] };
}
function planSurProjetLu(projet, resultat, ctx) {
  const plan = planResultatProjet(projet.id, resultat, ctx);
  return { ...plan, ecritures: siProjetInchange(plan.ecritures, projet) };
}
export const planChangerPhase = (projet, phase, ctx) => planResultatProjet(projet.id, changementPhase(projet, phase, ctx), ctx);
export const planTerminerProjet = (projet, ctx, options = {}) => planSurProjetLu(projet, terminerProjet(projet, ctx, options), ctx);
export const planRouvrirProjet = (projet, ctx) => planResultatProjet(projet.id, rouvrirProjet(projet, ctx), ctx);
export const planAjouterFacture = (projet, valeurs, ctx) => planSurProjetLu(projet, ajouterFacture(projet, valeurs, ctx), ctx);
export const planModifierFacture = (projet, id, valeurs, ctx) => planSurProjetLu(projet, modifierFacture(projet, id, valeurs, ctx), ctx);
export const planMarquerFacturePayee = (projet, id, options, ctx) => planSurProjetLu(projet, marquerFacturePayee(projet, id, options, ctx), ctx);
export const planNoterFactureEnvoyee = (projet, id, options, ctx) => planSurProjetLu(projet, noterFactureEnvoyee(projet, id, options, ctx), ctx);
export const planRemettreFactureAPayer = (projet, id, ctx) => planSurProjetLu(projet, remettreFactureAPayer(projet, id, ctx), ctx);
export const planAbandonnerFacture = (projet, id, raison, ctx) => planSurProjetLu(projet, abandonnerFacture(projet, id, raison, ctx), ctx);
export const planSupprimerFacture = (projet, id, ctx) => planSurProjetLu(projet, supprimerFacture(projet, id, ctx), ctx);
export const planArchiverProjet = (projet, archive, ctx) => planResultatProjet(projet.id, archiverProjet(projet, archive, ctx), ctx);

/**
 * Suppression définitive d'un projet (l'archivage est la voie normale). Sont supprimés : le projet, ses tâches et son fil.
 * Est gardée, avec son lien vidé : l'affaire d'origine (`projetId`). Aucun autre projet n'est modifié.
 * `taches` : projets_taches du projet ; `liens` : notes, événements et activités qui portent son `projetId` ([{ collection, id, projetId }]) ;
 * `affaire` : l'affaire liée (lue par l'appelant).
 * Même confirmation que le CRM : taper le titre (`confirmationValide`).
 */
export function planSupprimerProjet({ projet, taches = [], liens = [], affaire = null }) {
  const detachements = [
    ...(affaire && affaire.projetId === projet.id ? modifierSiPatch(C.affaires, affaire.id, { projetId: null }, MARQUES_MODIFICATION) : []),
  ];
  const siens = [...new Map(liens.filter((l) => l.projetId === projet.id).map((l) => [`${l.collection}/${l.id}`, l])).values()];
  return {
    ecritures: [
      ...detachements,
      ...siens.map((l) => ecritureSupprimer(l.collection, l.id)),
      ...taches.filter((t) => t.projetId === projet.id).map((t) => ecritureSupprimer(C.projetsTaches, t.id)),
      ecritureSupprimer(C.projets, projet.id),
    ],
  };
}

// ---------------------------------------------------------------- village de l'accueil (petites maisons « vue filtrée », 27/11/2026)

const ID_ELEMENT = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Les projets vus par le village de l'accueil : { id, nom, sousTitre, cible, automatique, archive } ; la cible ouvre la fiche du projet.
 * `automatique` (3c-bis, 27/11/2026) : projet actif (estProjetActif : non archivé, statut affiché « actif », un ancien « en_pause » compris).
 */
export function elementsVillage(projets) {
  return (Array.isArray(projets) ? projets : []).filter((p) => p && ID_ELEMENT.test(String(p.id ?? ''))).map((p) => ({
    id: String(p.id),
    nom: String(p.titre ?? '').trim() || String(p.id),
    sousTitre: libelleStatutProjet(statutProjetAffiche(p)),
    cible: `#/projets/projets/${p.id}`,
    automatique: estProjetActif(p),
    archive: p.archive === true,
  }));
}
