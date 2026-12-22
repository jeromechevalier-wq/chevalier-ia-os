// Règles métier pures du module CRM (version 2.0) : aucune dépendance à Firebase ni au navigateur.
// Conventions :
//  - les champs "date" (date d'une activité) sont des chaînes "AAAA-MM-JJ"
//    (jour civil, sans fuseau) ; les heures sont "HH:MM" ; les mois "AAAA-MM" ;
//  - les champs "timestamp" sont des Timestamp Firestore (ou des Date côté tests) : versDate() lit les deux ;
//  - les fonctions qui modifient un document renvoient un "patch" (champs à écrire) et, quand il y a lieu,
//    la liste des événements du journal à ajouter ; c'est donnees.js qui écrit.

export const FUSEAU = 'Europe/Paris';
export const JOURS_RAPPEL_EXPORT = 30;
export const MAX_HISTORIQUE = 500;
export const MAX_SUGGESTIONS = 8;
export const MIN_LETTRES = 2;
export const VERSION_EXPORT = '2.0.0';

// ---------------------------------------------------------------- référentiels fixes

export const STATUTS = [
  { id: 'ouverte', libelle: 'Ouverte', couleur: '#b98ee0' },
  { id: 'gagnee', libelle: 'Gagnée', couleur: '#ecbc06' },
  { id: 'perdue', libelle: 'Perdue', couleur: '#8d8993' },
];

/**
 * Statut à afficher et à compter. Il n'y a plus de pause (décision du 22/10/2026) : une affaire ancienne restée au statut « en_pause » dans une
 * base non migrée est traitée comme « ouverte » (donnée ancienne tolérée : elle ne disparaît d'aucune liste et s'ouvre normalement).
 */
export function statutAffiche(affaire) {
  const s = affaire?.statut;
  return s === 'en_pause' ? 'ouverte' : s;
}

export const TYPES_CONTACT = [
  { id: 'travail', libelle: 'Travail' },
  { id: 'perso', libelle: 'Perso' },
  { id: 'autre', libelle: 'Autre' },
];

/** Nombre maximal d'emails (et de téléphones) sur une fiche : le même à l'écran et pour l'assistant (MCP). */
export const MAX_CONTACTS = 10;

/** Seuils du bloc « À relancer » de l'Accueil, en jours (plus tard, un réglage de l'espace). */
export const SEUIL_AFFAIRE_QUI_DORT = 7;
export const SEUIL_DEVIS_SANS_REPONSE = 7;
export const SEUIL_PERSONNE_SANS_ACTIVITE = 14;
/** Nombre de lignes visibles du bloc « À relancer » avant « Voir tout ». */
export const LIGNES_A_RELANCER = 10;

export const TYPES_ACTIVITE = [
  { id: 'appel', libelle: 'Appel', titre: 'Appel' },
  { id: 'rendez_vous', libelle: 'Rendez vous', titre: 'Rendez vous' },
  { id: 'email', libelle: 'Email', titre: 'Email' },
  { id: 'tache', libelle: 'Tâche', titre: 'Tâche' },
  // En dernier : le type par défaut des boutons reste « Appel ».
  { id: 'linkedin', libelle: 'LinkedIn', titre: 'Échange LinkedIn' },
];

export const TAILLES = ['Solo', '2 à 10', '11 à 50', 'Plus de 50'];

export const PRIORITES = [
  { id: 'chaud', libelle: 'Chaud' },
  { id: 'tiede', libelle: 'Tiède' },
  { id: 'froid', libelle: 'Froid' },
];

export const RAISONS_PERDUE = ['Prix', 'Pas le moment', 'Pas de besoin', 'Concurrent', 'Sans réponse', 'Autre'];

export const DATES_RAPIDES = [
  { id: 'demain', libelle: 'Demain', jours: 1 },
  { id: '3j', libelle: '+3 jours', jours: 3 },
  { id: '1sem', libelle: '+1 semaine', jours: 7 },
  { id: '2sem', libelle: '+2 semaines', jours: 14 },
];

export function libelleStatut(id) {
  if (id === 'en_pause') id = 'ouverte'; // donnée ancienne tolérée
  return STATUTS.find((s) => s.id === id)?.libelle ?? id ?? '';
}
export function libellePriorite(id) {
  return PRIORITES.find((p) => p.id === id)?.libelle ?? id ?? '';
}
export function libelleTypeActivite(id) {
  return TYPES_ACTIVITE.find((t) => t.id === id)?.libelle ?? id ?? '';
}
export function libelleTypeContact(id) {
  return TYPES_CONTACT.find((t) => t.id === id)?.libelle ?? id ?? '';
}
export function libelleOffre(offres, id) {
  if (!id) return '';
  const o = (offres || []).find((x) => x.id === id);
  return o ? o.nom : id;
}
export function libelleEtiquette(etiquettes, id) {
  const e = (etiquettes || []).find((x) => x.id === id);
  return e ? e.nom : id;
}

// ---------------------------------------------------------------- configuration de l'espace : étapes de vente, phases de projet, options
//
// Les étapes de vente (affaires) et les phases de projet (projets) sont des EMPLACEMENTS FIXES : six, jamais plus, jamais moins. Chacun a un
// identifiant de stockage qui ne change jamais (c'est lui qui est écrit sur les fiches), un nom, une description (l'icône « i »), une couleur,
// et un état actif / désactivé. L'ordre est celui des emplacements. Un emplacement ne se désactive que s'il ne contient aucune fiche ; au moins
// MIN_ACTIFS restent actifs. Deux rôles sont portés par un emplacement actif au choix : « vente gagnée » (étapes) et « clôture » (phases).
// Chaque emplacement peut porter une « action suggérée » (jamais créée toute seule : l'écran demande d'accepter ou de refuser).
//
// Deux jeux de départ : NEUTRE (tout nouvel espace client) et JÉROME (la racine, dont les identifiants historiques restent valides : les fiches
// existantes gardent `premier_contact`, `gagne`, `lancement`, `cloture`…). Rien du jeu de Jérôme ne sert de défaut ailleurs.
// Écran ET serveur MCP lisent la même configuration (`construireConfig`) et la passent aux plans par `ctx.config`.

export const NB_EMPLACEMENTS = 6;
export const MIN_ACTIFS = 3;
export const COULEUR_NEUTRE = '#8d8993';
const LONGUEUR_MAX_NOM_EMPLACEMENT = 40;
const LONGUEUR_MAX_DESCRIPTION = 300;
const LONGUEUR_MAX_TITRE_ACTION = 120;
const DELAI_MAX_ACTION = 365;

const emplacement = (id, libelle, couleur, actif = true) => ({ id, libelle, description: '', couleur, actif, action: null });

export const ETAPES_NEUTRES = [
  emplacement('etape_1', 'Nouveau contact', '#8a9bb4'),
  emplacement('etape_2', 'Échange en cours', '#6aa6d8'),
  emplacement('etape_3', 'Proposition', '#b98ee0'),
  emplacement('etape_4', 'Négociation', '#fd6455'),
  emplacement('etape_5', 'Gagné', '#3fbf7f'),
  emplacement('etape_6', 'Étape 6', '#ecbc06', false),
];
export const PHASES_NEUTRES = [
  emplacement('phase_1', 'À démarrer', '#8a9bb4'),
  emplacement('phase_2', 'En cours', '#6aa6d8'),
  emplacement('phase_3', 'À valider', '#ecbc06'),
  emplacement('phase_4', 'Terminé', '#3fbf7f'),
  emplacement('phase_5', 'Phase 5', '#b98ee0', false),
  emplacement('phase_6', 'Phase 6', '#fd6455', false),
];

/** Valeurs historiques de Jérôme (version 2.3) : seulement pour la racine, jamais ailleurs. */
export const ETAPES_JEROME = [
  emplacement('premier_contact', 'Premier contact', '#b9adc9'),
  emplacement('rdv_fixe', 'Rendez vous fixé', '#e3cdee'),
  emplacement('proposition_envoyee', 'Proposition envoyée', '#b98ee0'),
  emplacement('gagne', 'Gagné', '#ecbc06'),
  emplacement('etape_5', 'Étape 5', '#8a9bb4', false),
  emplacement('etape_6', 'Étape 6', '#3fbf7f', false),
];
export const PHASES_JEROME = [
  emplacement('lancement', 'Lancement', '#b9adc9'),
  emplacement('decouverte', 'Découverte', '#b98ee0'),
  emplacement('livraison', 'Livraison', '#ecbc06'),
  emplacement('cloture', 'Clôture', '#3fbf7f'),
  emplacement('phase_5', 'Phase 5', '#8a9bb4', false),
  emplacement('phase_6', 'Phase 6', '#fd6455', false),
];

/** Options du CRM d'un espace (interrupteurs, stockés dans `crm_parametres/reglages`). */
export const OPTIONS_NEUTRES = Object.freeze({ suiviPaiements: false, clotureBloquee: true, boutonsDepot: true, celebrations: true });
export const OPTIONS_JEROME = Object.freeze({ suiviPaiements: true, clotureBloquee: true, boutonsDepot: true, celebrations: true });
export const CLES_OPTIONS = Object.freeze(Object.keys(OPTIONS_NEUTRES));

/** Membres auxquels une tâche peut être confiée à la racine (le CRM de Jérôme n'a pas de liste de membres : c'est Jérôme et Charles). */
export const MEMBRES_JEROME = Object.freeze([
  Object.freeze({ id: 'jerome', libelle: 'Jérôme', email: 'jerome.chevalier@gmail.com' }),
  Object.freeze({ id: 'charles', libelle: 'Charles', email: 'jeromebot.chevalierbot@gmail.com' }),
]);

/** Anciens réglages « Compte GitHub » et « Dossier Projets du Mac » : gardés tels quels dans la base (aucune perte), plus affichés ni utilisés depuis le chantier « Liens et documents ». */
export const PROPRIETAIRE_GITHUB_JEROME = 'jeromechevalier-wq';
export const CHEMIN_PROJETS_JEROME = '~/Library/CloudStorage/GoogleDrive-jerome.chevalier@gmail.com/Mon Drive/Chevalier-AI/Projets';
export const IMAGE_CELEBRATION_JEROME = 'assets/charles-portrait.png';

export const REGLAGES_NEUTRES = Object.freeze({
  debutActivite: null,
  dernierExport: null,
  dernierExportContacts: null,
  proprietaireGithub: '',
  cheminProjets: '',
  dossierParentDrive: null, // { id, nom } : le dossier Google Drive où « Créer un dossier dans Google Drive » range les dossiers de projets (choisi avec la fenêtre Google)
  sousDossiersDrive: [], // noms des sous-dossiers créés dans chaque dossier de projet
  ...OPTIONS_NEUTRES,
  prenomCelebration: '',
  imageCelebration: '',
});
export const REGLAGES_JEROME = Object.freeze({
  ...REGLAGES_NEUTRES,
  debutActivite: '2026-10',
  proprietaireGithub: PROPRIETAIRE_GITHUB_JEROME,
  cheminProjets: CHEMIN_PROJETS_JEROME,
  ...OPTIONS_JEROME,
  prenomCelebration: 'Jérôme',
  imageCelebration: IMAGE_CELEBRATION_JEROME,
});

export const CONFIG_NEUTRE = Object.freeze({
  etapes: ETAPES_NEUTRES, roleGagnee: 'etape_5', phases: PHASES_NEUTRES, roleCloture: 'phase_4',
  options: OPTIONS_NEUTRES, debutActivite: null, membres: Object.freeze([]),
});
export const CONFIG_JEROME = Object.freeze({
  etapes: ETAPES_JEROME, roleGagnee: 'gagne', phases: PHASES_JEROME, roleCloture: 'cloture',
  options: OPTIONS_JEROME, debutActivite: '2026-10', membres: MEMBRES_JEROME,
});

export const configDe = (x) => x?.config ?? (x?.etapes ? x : CONFIG_NEUTRE);

const texteBorne = (v, max) => nettoyerEspaces(v).slice(0, max);
const couleurValide = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c ?? '')) ? c : null);

function actionNormalisee(a, genre) {
  if (!a || typeof a !== 'object') return null;
  const titre = texteBorne(a.titre, LONGUEUR_MAX_TITRE_ACTION);
  if (!titre) return null;
  const delai = Number(a.delaiJours);
  const action = { titre, delaiJours: Number.isInteger(delai) && delai >= 0 && delai <= DELAI_MAX_ACTION ? delai : 0 };
  if (genre === 'etape') action.type = TYPES_ACTIVITE.some((t) => t.id === a.type) ? a.type : 'tache';
  return action;
}

/**
 * Les six emplacements d'une liste enregistrée, complétés par ceux de départ : toujours six, avec les identifiants fixes.
 * L'ORDRE est celui de la liste enregistrée (l'utilisateur peut monter ou descendre une étape) : chaque emplacement est retrouvé par son identifiant,
 * donc les fiches (qui portent cet identifiant) suivent leur étape. Une liste ancienne sans identifiants, ou dont les identifiants ne sont pas
 * exactement les six de départ, garde l'ancienne lecture par position : aucune donnée n'est réécrite pour autant.
 */
function emplacementsNormalises(stockes, depart, genre) {
  const liste = Array.isArray(stockes) ? stockes : [];
  const ids = liste.map((s) => (s && typeof s === 'object' ? s.id : undefined));
  const parId = ids.length === depart.length && new Set(ids).size === ids.length && ids.every((id) => depart.some((d) => d.id === id));
  const construire = (d, s) => ({
    id: d.id,
    libelle: texteBorne(s.libelle, LONGUEUR_MAX_NOM_EMPLACEMENT) || d.libelle,
    description: texteBorne(s.description, LONGUEUR_MAX_DESCRIPTION),
    couleur: couleurValide(s.couleur) ?? d.couleur,
    actif: typeof s.actif === 'boolean' ? s.actif : d.actif,
    action: actionNormalisee(s.action, genre),
  });
  if (parId) return liste.map((s) => construire(depart.find((d) => d.id === s.id), s));
  return depart.map((d, i) => construire(d, liste[i] && typeof liste[i] === 'object' ? liste[i] : {}));
}

/**
 * Échange l'emplacement `index` avec son voisin (`sens` : -1 monter, +1 descendre). Rend une NOUVELLE liste : l'emplacement part avec son nom, sa couleur,
 * son explication, son état « utilisé », son action suggérée et son identifiant (donc ses fiches). Au bord de la liste, rend la liste inchangée.
 */
export function deplacerEmplacement(items, index, sens) {
  const copie = [...items];
  const j = index + sens;
  if (!Number.isInteger(index) || (sens !== -1 && sens !== 1) || index < 0 || j < 0 || index >= copie.length || j >= copie.length) return copie;
  [copie[index], copie[j]] = [copie[j], copie[index]];
  return copie;
}

/** Identifiants de départ des six emplacements d'étapes / de phases pour la racine ou un espace client. */
const departEtapes = (racine) => (racine ? ETAPES_JEROME : ETAPES_NEUTRES);
const departPhases = (racine) => (racine ? PHASES_JEROME : PHASES_NEUTRES);

function roleValide(role, items, defaut) {
  if (items.some((e) => e.id === role && e.actif)) return role;
  if (items.some((e) => e.id === defaut && e.actif)) return defaut;
  return [...items].reverse().find((e) => e.actif)?.id ?? items[0].id;
}

/**
 * Configuration effective d'un espace, lue dans ses documents de paramètres.
 *  docs : { etapes, phases, reglages } (les documents de crm_parametres, ou rien) ; racine : true pour le CRM de Jérôme (valeurs historiques),
 *  false pour un espace client (valeurs neutres) ; membres : [{ id, libelle, email }] des membres à qui une tâche peut être confiée.
 * Un document absent ou incomplet se complète par les valeurs de départ de l'espace : l'écran et le serveur MCP obtiennent la même chose.
 */
export function construireConfig(docs = {}, { racine = false, membres = null } = {}) {
  const base = racine ? CONFIG_JEROME : CONFIG_NEUTRE;
  const etapes = emplacementsNormalises(docs.etapes?.items, departEtapes(racine), 'etape');
  const phases = emplacementsNormalises(docs.phases?.items, departPhases(racine), 'phase');
  const options = { ...base.options };
  for (const cle of CLES_OPTIONS) if (typeof docs.reglages?.[cle] === 'boolean') options[cle] = docs.reglages[cle];
  return {
    etapes, roleGagnee: roleValide(docs.etapes?.roleGagnee, etapes, base.roleGagnee),
    phases, roleCloture: roleValide(docs.phases?.roleCloture, phases, base.roleCloture),
    options,
    debutActivite: /^\d{4}-\d{2}$/.test(docs.reglages?.debutActivite || '') ? docs.reglages.debutActivite : base.debutActivite,
    membres: membres ?? base.membres,
  };
}

/** Réglages effectifs (fusion des valeurs de départ de l'espace et du document enregistré). */
export function reglagesEffectifs(doc = {}, { racine = false } = {}) {
  return { ...(racine ? REGLAGES_JEROME : REGLAGES_NEUTRES), ...(doc || {}) };
}

// ---- étapes de vente

export const etapesActives = (config) => configDe(config).etapes.filter((e) => e.actif);
export const etapeDe = (id, config) => configDe(config).etapes.find((e) => e.id === id) ?? null;
export const etapeActive = (id, config) => etapeDe(id, config)?.actif === true;
export const libelleEtape = (id, config) => etapeDe(id, config)?.libelle ?? id ?? '';
export const couleurEtape = (id, config) => etapeDe(id, config)?.couleur ?? COULEUR_NEUTRE;
export const estEtapeGagnee = (id, config) => !!id && id === configDe(config).roleGagnee;
/** Étape où commence une nouvelle affaire : la première active. */
export const etapeDeDepart = (config) => etapesActives(config)[0]?.id ?? configDe(config).etapes[0].id;
/** Identifiant de l'étape « vente gagnée ». */
export const etapeGagnee = (config) => configDe(config).roleGagnee;

export function statutPourEtape(etape, config) {
  return estEtapeGagnee(etape, config) ? 'gagnee' : 'ouverte';
}

// ---- validation de la configuration (enregistrement dans les Réglages)

/**
 * Début du message « cette étape contient … » (sans la fin « avant de la désactiver ») : `n` fiches au total dont `archivees` archivées (0 = texte d'origine).
 * Une fiche archivée n'est pas dans le kanban : le message le dit, et propose de la désarchiver ou de la déplacer.
 */
export function texteFichesBloquantes(n, archivees = 0) {
  const fiches = `${n} fiche${n > 1 ? 's' : ''}`;
  if (!(archivees > 0)) return `${fiches} : déplace-les`;
  if (archivees >= n) return n > 1 ? `${fiches} (archivées) : désarchive-les ou déplace-les` : `${fiches} (archivée) : désarchive-la ou déplace-la`;
  return `${fiches} (dont ${archivees} archivée${archivees > 1 ? 's' : ''}) : déplace-les, ou désarchive celles qui le sont,`;
}

/**
 * Contrôle une liste de six emplacements avant de l'enregistrer. `genre` : 'etape' ou 'phase' ; `role` : identifiant de l'emplacement qui porte
 * le rôle (vente gagnée / clôture) ; `comptes` : { identifiant: nombre de fiches } (toutes les fiches, archivées comprises) ; `comptesArchives` : { identifiant: nombre de fiches archivées parmi elles } (sert au message).
 * Rend { erreurs } : un message par emplacement fautif (clé = identifiant) ou général (clé `general`).
 */
export function validerEmplacements(items, role, { genre = 'etape', comptes = {}, comptesArchives = {} } = {}) {
  const erreurs = {};
  const mot = genre === 'phase' ? 'phase' : 'étape';
  if (!Array.isArray(items) || items.length !== NB_EMPLACEMENTS) return { erreurs: { general: `Il faut exactement ${NB_EMPLACEMENTS} emplacements.` } };
  if (new Set(items.map((e) => e.id)).size !== items.length) return { erreurs: { general: 'Deux emplacements portent le même identifiant.' } };
  const noms = new Set();
  for (const e of items) {
    const nom = nettoyerEspaces(e.libelle);
    if (e.actif && !nom) erreurs[e.id] = `Donne un nom à cette ${mot}.`;
    else if (nom.length > LONGUEUR_MAX_NOM_EMPLACEMENT) erreurs[e.id] = `Le nom est trop long (${LONGUEUR_MAX_NOM_EMPLACEMENT} caractères au plus).`;
    else if (e.actif && noms.has(normaliserNom(nom))) erreurs[e.id] = `Deux ${mot}s actives portent le même nom.`;
    else if (e.description && nettoyerEspaces(e.description).length > LONGUEUR_MAX_DESCRIPTION) erreurs[e.id] = `La description est trop longue (${LONGUEUR_MAX_DESCRIPTION} caractères au plus).`;
    else if (e.couleur && !couleurValide(e.couleur)) erreurs[e.id] = 'La couleur est invalide.';
    if (e.actif) noms.add(normaliserNom(nom));
    if (!e.actif && !erreurs[e.id] && (comptes[e.id] || 0) > 0) {
      erreurs[e.id] = `Cette ${mot} contient ${texteFichesBloquantes(comptes[e.id], comptesArchives[e.id] || 0)} avant de la désactiver.`;
    }
    if (e.action) {
      const a = e.action;
      if (!nettoyerEspaces(a.titre)) erreurs[e.id] = erreurs[e.id] || 'Donne un titre à l’action suggérée (ou retire-la).';
      else if (!(Number.isInteger(Number(a.delaiJours)) && Number(a.delaiJours) >= 0 && Number(a.delaiJours) <= DELAI_MAX_ACTION)) erreurs[e.id] = erreurs[e.id] || `Le délai de l’action suggérée est un nombre de jours entre 0 et ${DELAI_MAX_ACTION}.`;
      else if (genre === 'etape' && !TYPES_ACTIVITE.some((t) => t.id === a.type)) erreurs[e.id] = erreurs[e.id] || 'Type d’action inconnu.';
    }
  }
  const actifs = items.filter((e) => e.actif);
  if (actifs.length < MIN_ACTIFS) erreurs.general = `Garde au moins ${MIN_ACTIFS} ${mot}s actives.`;
  const porteur = items.find((e) => e.id === role);
  if (!porteur) erreurs.role = `Choisis la ${mot} qui porte le rôle.`;
  else if (!porteur.actif) erreurs.role = `La ${mot} « ${porteur.libelle} » porte le rôle ${genre === 'phase' ? '« clôture »' : '« vente gagnée »'} : elle ne peut pas être désactivée.`;
  return { erreurs };
}

/** Nombre de fiches par étape (toutes les affaires, archivées, perdues ou en pause comprises) : { identifiant: nombre }. */
export function comptesParEtape(affaires) {
  const comptes = {};
  for (const a of affaires || []) if (a.etape) comptes[a.etape] = (comptes[a.etape] || 0) + 1;
  return comptes;
}

/** Nombre de fiches ARCHIVÉES par étape (le sous-ensemble de `comptesParEtape`, qui reste inchangé) : { identifiant: nombre }. */
export function comptesArchivesParEtape(affaires) {
  const comptes = {};
  for (const a of affaires || []) if (a.etape && a.archive === true) comptes[a.etape] = (comptes[a.etape] || 0) + 1;
  return comptes;
}

/** Document à enregistrer pour une liste d'emplacements : `crm_parametres/etapes` ou `crm_parametres/phases`. */
export function documentEmplacements(items, role, genre = 'etape') {
  return {
    items: items.map((e) => ({
      id: e.id, libelle: nettoyerEspaces(e.libelle), description: nettoyerEspaces(e.description), couleur: couleurValide(e.couleur) ?? COULEUR_NEUTRE, actif: e.actif === true,
      action: actionNormalisee(e.action, genre),
    })),
    [genre === 'phase' ? 'roleCloture' : 'roleGagnee']: role,
  };
}

// ---- action suggérée à l'arrivée d'une fiche dans une étape

/**
 * Action suggérée par l'étape où arrive une affaire : { titre, type, date } ou null. Aucune règle écrite en dur : seule la configuration de l'étape
 * décide (aucune par défaut). La suggestion n'est jamais créée toute seule : l'écran demande d'accepter ou de refuser ; le serveur MCP la rend telle quelle.
 */
export function suggestionPourEtape(etape, aujourdhui, config) {
  const a = etapeDe(etape, config)?.action;
  if (!a) return null;
  return { type: a.type || 'tache', titre: a.titre, date: ajouterJours(aujourdhui, a.delaiJours || 0) };
}

// ---------------------------------------------------------------- valeurs de départ des listes (nouvel espace client : neutres)

export const SECTEURS_NEUTRES = ['Commerce', 'Industrie', 'Services', 'Associatif', 'Autre'];
export const SOURCES_NEUTRES = ['Réseau personnel', 'Recommandation', 'Site internet', 'Événement', 'Autre'];
export const OFFRES_NEUTRES = [];
export const ETIQUETTES_NEUTRES = [
  { id: 'prioritaire', nom: 'Prioritaire', couleur: '#fd6455', ordre: 1 },
  { id: 'partenaire', nom: 'Partenaire', couleur: '#3fbf7f', ordre: 2 },
];
export const FILTRES_NEUTRES = [
  { id: 'relancer_semaine', nom: 'À relancer cette semaine', liste: 'affaires', criteres: { semaine: true }, ordre: 1 },
  { id: 'chaudes', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 2 },
];

/** Valeurs de Jérôme (version 2.3), semées seulement dans sa base. */
export const SECTEURS_JEROME = ['Commerce local', 'Artisanat', 'Services', 'Bien être', 'Conseil', 'Associatif', 'Autre'];
export const SOURCES_JEROME = [
  'Réseau personnel', 'Réseau entrepreneuses', 'Commerçant local', 'LinkedIn',
  'Recommandation', 'Événement', 'Flyer', 'Autre',
];
export const OFFRES_JEROME = [
  { id: 'audit', nom: 'Audit', actif: true, ordre: 1 },
  { id: 'accompagnement', nom: 'Accompagnement', actif: true, ordre: 2 },
];
export const ETIQUETTES_JEROME = [
  { id: 'prospect_chaud', nom: 'Prospect chaud', couleur: '#fd6455', ordre: 1 },
  { id: 'reseau_entrepreneuses', nom: 'Réseau entrepreneuses', couleur: '#b98ee0', ordre: 2 },
  { id: 'commercant_local', nom: 'Commerçant local', couleur: '#ecbc06', ordre: 3 },
  { id: 'partenaire', nom: 'Partenaire', couleur: '#3fbf7f', ordre: 4 },
];
export const FILTRES_JEROME = [
  { id: 'relancer_semaine', nom: 'À relancer cette semaine', liste: 'affaires', criteres: { semaine: true }, ordre: 1 },
  { id: 'chaudes', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 2 },
  { id: 'reseau_entrepreneuses', nom: 'Réseau entrepreneuses', liste: 'affaires', criteres: { sources: ['Réseau entrepreneuses'] }, ordre: 3 },
];

/** Modèles d'affaire de départ d'un nouvel espace (ceux de Jérôme : aucun, c'est une fonction nouvelle). */
export const MODELES_AFFAIRE_NEUTRES = [
  {
    id: 'affaire-type', nom: 'Affaire type', offreId: null, etape: null, priorite: 'tiede', montant: null, besoin: '', actif: true, ordre: 1,
    activites: [
      { id: 'affaire-type-rdv', type: 'rendez_vous', titre: 'Premier rendez-vous', delaiJours: 7 },
      { id: 'affaire-type-proposition', type: 'tache', titre: 'Envoyer la proposition', delaiJours: 14 },
    ],
  },
];

/**
 * Documents de `crm_parametres` créés au premier lancement d'un espace. Racine : les valeurs de Jérôme ; espace client : un petit jeu neutre.
 * `moisCourant` ("AAAA-MM") fixe le début d'activité d'un nouvel espace.
 */
export function parametresDepart({ racine = false, moisCourant = null } = {}) {
  const config = racine ? CONFIG_JEROME : CONFIG_NEUTRE;
  const reglages = { ...(racine ? REGLAGES_JEROME : REGLAGES_NEUTRES), ...(!racine && moisCourant ? { debutActivite: moisCourant } : {}) };
  return {
    offres: { items: structuredClone(racine ? OFFRES_JEROME : OFFRES_NEUTRES) },
    listes: { secteurs: [...(racine ? SECTEURS_JEROME : SECTEURS_NEUTRES)], sources: [...(racine ? SOURCES_JEROME : SOURCES_NEUTRES)] },
    etiquettes: { items: structuredClone(racine ? ETIQUETTES_JEROME : ETIQUETTES_NEUTRES) },
    filtres: { items: structuredClone(racine ? FILTRES_JEROME : FILTRES_NEUTRES), version: 2 },
    reglages,
    etapes: documentEmplacements(config.etapes, config.roleGagnee, 'etape'),
    phases: documentEmplacements(config.phases, config.roleCloture, 'phase'),
    modeles_affaire: { items: structuredClone(racine ? [] : MODELES_AFFAIRE_NEUTRES) },
  };
}

// ---------------------------------------------------------------- dates

/** Convertit un Timestamp Firestore, une Date, un nombre ou une chaîne en Date (ou null). */
export function versDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v) ? null : v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return new Date(v.seconds * 1000 + Math.round((v.nanoseconds || 0) / 1e6));
  }
  if (typeof v === 'number') return new Date(v);
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return dateHeureParisVersDate(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return dateHeureParisVersDate(`${v}T12:00`);
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }
  return null;
}

const formateurParis = new Intl.DateTimeFormat('en-GB', {
  timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function partiesParis(date) {
  const p = {};
  for (const { type, value } of formateurParis.formatToParts(date)) p[type] = value;
  return p;
}

/** Jour civil à Paris, "AAAA-MM-JJ". */
export function jourParis(dateLike) {
  const d = versDate(dateLike);
  if (!d) return null;
  const p = partiesParis(d);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Aujourd'hui à Paris, "AAAA-MM-JJ". */
export function aujourdhuiParis(maintenant = new Date()) {
  return jourParis(maintenant);
}

/** Mois civil à Paris, "AAAA-MM". Accepte aussi une chaîne "AAAA-MM-JJ". */
export function moisParis(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !v.includes('Z')) return v.slice(0, 7);
  const j = jourParis(v);
  return j ? j.slice(0, 7) : null;
}

export function moisCourant(maintenant = new Date()) {
  return moisParis(maintenant);
}

/** "2026-10-12T14:30" (heure de Paris) vers l'instant correspondant. */
export function dateHeureParisVersDate(texte) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(texte || '');
  if (!m) return null;
  const [, a, mo, j, h, mi] = m.map(Number);
  const suppose = Date.UTC(a, mo - 1, j, h, mi);
  // Décalage de Paris à cet instant (itéré deux fois pour les changements d'heure).
  let instant = suppose;
  for (let i = 0; i < 2; i++) {
    const p = partiesParis(new Date(instant));
    const vuParis = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    instant = suppose - (vuParis - instant);
  }
  return new Date(instant);
}

/** Ajoute n jours à un jour civil "AAAA-MM-JJ". */
export function ajouterJours(jour, n) {
  const [a, m, j] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return d.toISOString().slice(0, 10);
}

/** Ajoute n mois à un jour civil "AAAA-MM-JJ" ; le jour est ramené à la fin du mois si besoin (2026-08-31 + 6 mois = 2027-02-28). */
export function ajouterMois(jour, n) {
  const [a, m, j] = jour.split('-').map(Number);
  const mois = decalerMois(`${a}-${String(m).padStart(2, '0')}`, n);
  const [a2, m2] = mois.split('-').map(Number);
  const dernier = new Date(Date.UTC(a2, m2, 0)).getUTCDate();
  return `${mois}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
}

/** Écart en jours entre deux jours civils (b - a). */
export function ecartJours(a, b) {
  const t = (s) => { const [x, y, z] = s.split('-').map(Number); return Date.UTC(x, y - 1, z); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** Date d'un bouton de date rapide ("demain", "3j", "1sem", "2sem"). */
export function dateRapide(code, aujourdhui) {
  const b = DATES_RAPIDES.find((x) => x.id === code);
  if (!b) throw new Error(`Bouton de date inconnu : ${code}`);
  return ajouterJours(aujourdhui, b.jours);
}

/** Dimanche de la semaine en cours (lundi à dimanche), "AAAA-MM-JJ". */
export function dimancheDeLaSemaine(aujourdhui) {
  const [a, m, j] = aujourdhui.split('-').map(Number);
  const jourSemaine = new Date(Date.UTC(a, m - 1, j)).getUTCDay(); // 0 = dimanche
  return ajouterJours(aujourdhui, (7 - jourSemaine) % 7);
}

export function decalerMois(mois, n) {
  const [a, m] = mois.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const NOMS_MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function libelleMois(mois, court = false) {
  const [a, m] = mois.split('-').map(Number);
  return court ? `${NOMS_MOIS_COURTS[m - 1]}` : `${NOMS_MOIS[m - 1]} ${a}`;
}

export function formatJour(jour) {
  if (!jour) return '';
  const [a, m, j] = jour.slice(0, 10).split('-');
  return `${j}/${m}/${a}`;
}

export function formatJourCourt(jour, aujourdhui) {
  if (!jour) return '';
  if (aujourdhui) {
    const e = ecartJours(aujourdhui, jour);
    if (e === 0) return "Aujourd'hui";
    if (e === 1) return 'Demain';
    if (e === -1) return 'Hier';
  }
  const [a, m, j] = jour.slice(0, 10).split('-').map(Number);
  const suffixe = aujourdhui && aujourdhui.slice(0, 4) !== String(a) ? ` ${a}` : '';
  return `${j} ${NOMS_MOIS_COURTS[m - 1]}${suffixe}`;
}

export function formatDateHeure(v) {
  const d = versDate(v);
  if (!d) return '';
  const p = partiesParis(d);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/**
 * LE montant d'une affaire, pour tous les écrans (fiche, Kanban, liste, cartes, total de colonne, chiffre d'affaires du mois) et pour l'assistant.
 * Avec le module Devis, le serveur écrit dans l'affaire le montant calculé d'après les devis (`montantDevisHt`, avec sa nature `montantDevisNature` « accepte » ou « propose »
 * et son détail `montantDevisDetail`) : il passe avant tout. Sinon (module absent, ou aucun devis finalisé), c'est le montant saisi à la main (`montant`), jamais effacé.
 * Règles complètes : docs/montant-affaire.md.
 */
export function montantAffaire(a) {
  if (montantVientDesDevis(a)) return a.montantDevisHt;
  return a?.montant === null || a?.montant === undefined || a.montant === '' ? null : Number(a.montant);
}

/** Vrai si le montant affiché est calculé d'après les devis (et non saisi à la main). */
export const montantVientDesDevis = (a) => typeof a?.montantDevisHt === 'number' && Number.isFinite(a.montantDevisHt) && a.montantDevisHt >= 0;

/** D'où vient le chiffre affiché : « accepte » (devis acceptés), « propose » (devis proposé le plus récent) ou « estime » (saisi à la main). */
export const natureMontant = (a) => (!montantVientDesDevis(a) ? 'estime' : a.montantDevisNature === 'propose' ? 'propose' : 'accepte');

/** Les mots de l'écran pour chaque nature : libellé de la fiche, suffixe des cartes. */
export const LIBELLES_MONTANT = Object.freeze({ accepte: 'Montant accepté HT', propose: 'Montant proposé HT', estime: 'Montant estimé' });

/**
 * Le texte de l'infobulle du montant : les VRAIS chiffres de ce qui est affiché (devis, numéros, additions), jamais une explication générale.
 * Exemples : « Devis acceptés : DEV-2026-10-27-011 : 2 148,80 € HT + DEV-… : 600 € HT = 2 748,80 € HT. » ;
 * « Devis proposé le plus récent : DEV-… v2 : 1 200 € HT. Non compté (devis plus ancien) : DEV-… v1 : 900 € HT. »
 * Retourne '' pour un montant saisi à la main (rien à détailler).
 */
export function detailMontant(a) {
  if (!montantVientDesDevis(a)) return '';
  const lignes = Array.isArray(a.montantDevisDetail) ? a.montantDevisDetail.filter((l) => l && Number.isFinite(l.ht)) : [];
  const nom = (l) => `${l.numero || 'Devis'}${(l.version ?? 1) > 1 ? ` v${l.version}` : ''}`;
  const compte = lignes.filter((l) => l.compte);
  const ignore = lignes.filter((l) => !l.compte);
  const estimeSaisi = a.montant === null || a.montant === undefined || a.montant === '' ? null : Number(a.montant);
  const phrases = [];
  const somme = compte.reduce((s, l) => s + Math.round(l.ht * 100), 0) / 100;
  if (!compte.length) {
    phrases.push(`Montant calculé d’après les devis : ${formatEuros(a.montantDevisHt)} HT (le détail n’est pas disponible).`);
  } else if (natureMontant(a) === 'accepte') {
    // Le total affiché est celui du serveur ; si le détail ne l'explique pas entièrement (plus de 20 devis, donnée modifiée à la main), on le dit au lieu d'afficher une addition fausse.
    const complet = Math.abs(somme - a.montantDevisHt) < 0.005;
    phrases.push(`Devis acceptés : ${compte.map((l) => `${nom(l)} : ${formatEuros(l.ht)} HT`).join(' + ')}${complet ? (compte.length > 1 ? ` = ${formatEuros(a.montantDevisHt)} HT` : '') : ` (détail incomplet) ; total : ${formatEuros(a.montantDevisHt)} HT`}.`);
  } else {
    phrases.push(`Devis proposé le plus récent : ${compte.map((l) => `${nom(l)} : ${formatEuros(l.ht)} HT`).join('')}.`);
    if (ignore.length) phrases.push(`Non compté (devis proposé plus ancien) : ${ignore.map((l) => `${nom(l)} : ${formatEuros(l.ht)} HT`).join(' ; ')}.`);
    phrases.push('Aucun devis n’est encore accepté.');
  }
  if (estimeSaisi !== null) phrases.push(`Ton montant estimé (${formatEuros(estimeSaisi)}) est gardé : il revient si plus aucun devis ne compte.`);
  return phrases.join('\n'); // une phrase par ligne (la bulle de l'en-tête garde les retours à la ligne)
}

/** Nombre maximal de devis dans le détail écrit par le serveur (même valeur que `MAX_LIGNES_DETAIL` du module Devis). */
const MAX_DETAIL_DEVIS = 20;

/**
 * La ligne « d'où vient le chiffre » sous le montant de la fiche (jamais un numéro inventé). `etatDe(numero, version)` rend { mot, archive } ou null (module Devis éteint ou devis introuvable) :
 * le mot se rabat alors sur la nature (« proposé » / « signé ») ; `{ pret: false }` (module inscrit, devis pas encore lus) : aucun mot, jamais un mot deviné. Rend '' pour un montant saisi à la main.
 * Exemples : « Devis DEV-…-004, finalisé, archivé » ; « Devis signés : DEV-… + DEV-… v2 » ; « D'après les devis » (détail absent).
 */
export function origineMontant(a, etatDe = () => null) {
  if (!montantVientDesDevis(a)) return '';
  const compte = (Array.isArray(a.montantDevisDetail) ? a.montantDevisDetail : []).filter((l) => l && l.compte === true && l.numero);
  if (!compte.length) return 'D’après les devis';
  const nom = (l) => `${l.numero}${(l.version ?? 1) > 1 ? ` v${l.version}` : ''}`;
  const nature = natureMontant(a);
  if (compte.length === 1) {
    let etat = null;
    try { etat = etatDe(compte[0].numero, compte[0].version ?? 1); } catch { etat = null; }
    if (etat?.pret === false) return `Devis ${nom(compte[0])}`; // devis pas encore lus : on n'écrit aucun mot d'état (il apparaît quand les devis sont lus)
    const mot = etat?.mot || (nature === 'accepte' ? 'signé' : 'proposé');
    return `Devis ${nom(compte[0])}, ${mot}${etat?.archive ? ', archivé' : ''}`;
  }
  const somme = compte.reduce((s, l) => s + Math.round((Number(l.ht) || 0) * 100), 0) / 100;
  if (compte.length >= MAX_DETAIL_DEVIS || Math.abs(somme - a.montantDevisHt) >= 0.005) return 'Plusieurs devis signés (détail dans le i)'; // détail tronqué ou qui n'explique pas le total : aucun chiffre faux
  if (compte.length <= 3) return `Devis signés : ${compte.map(nom).join(' + ')}`;
  return `${compte.length} devis signés (détail dans le i)`;
}

export function formatEuros(n) {
  const v = Number(n) || 0;
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency', currency: 'EUR',
    maximumFractionDigits: Number.isInteger(v) ? 0 : 2,
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
  }).format(v).replace(/[\u00a0\u202f]/g, ' ');
}

export function formatNombre(n) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(n) || 0).replace(/[\u00a0\u202f]/g, ' ');
}

export function idAleatoire() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------------------------------------------------------------- texte : normalisation, noms, emails

/** Minuscules, sans accents, sans espaces aux bords. */
export function normaliser(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Comme normaliser, mais les espaces multiples deviennent un seul espace (comparaison de noms). */
export function normaliserNom(texte) {
  return normaliser(texte).replace(/\s+/g, ' ');
}

/** Clé de regroupement d'une ville : minuscules, accents retirés, espaces réduits (« Manosque  » = « manosque » = « Mánosque »). */
export const cleVille = (ville) => normaliserNom(ville);

/**
 * Villes regroupées par clé normalisée, pour le filtre et les suggestions : [{ cle, libelle }] triées par libellé.
 * Le libellé est la forme (espaces nettoyés) la plus fréquente ; à égalité, la première par ordre alphabétique.
 */
export function regrouperVilles(valeurs) {
  const groupes = new Map();
  for (const v of valeurs || []) {
    const propre = String(v ?? '').replace(/\s+/g, ' ').trim();
    const cle = cleVille(propre);
    if (!cle) continue;
    if (!groupes.has(cle)) groupes.set(cle, new Map());
    const formes = groupes.get(cle);
    formes.set(propre, (formes.get(propre) || 0) + 1);
  }
  return [...groupes].map(([cle, formes]) => {
    const [libelle] = [...formes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]; // à égalité : ordre des caractères (la majuscule d'abord)
    return { cle, libelle };
  }).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
}

/** Vrai si la ville d'une fiche correspond à l'une des villes cochées (clés normalisées ; une ancienne valeur enregistrée telle quelle marche aussi). */
export const villeCorrespond = (cochees, ville) => !cochees.length || cochees.some((v) => cleVille(v) === cleVille(ville));

/** Mode test (PR 1a-1) : le repère `test: true` marque un essai ; absent ou `false` = réel. */
export const estTest = (fiche) => fiche?.test === true;

/**
 * Mode test (PR 1b) : la liste sans les essais. Appliquée à l'ENTRÉE de chaque calcul de chiffre (jamais à l'affichage : les essais restent visibles
 * dans les listes, avec leur badge). `undefined` ou `null` → liste vide. Fonction pure, copiée au serveur.
 */
export const sansTests = (liste) => (liste || []).filter((x) => !estTest(x));

/** Filtre « Tests » des listes (PR 1c, 06/11/2026) : même vocabulaire que le paramètre `tests` des outils de l'assistant. Fonctions pures. */
export const FILTRE_TESTS_DEFAUT = 'inclure';
export const OPTIONS_FILTRE_TESTS = Object.freeze([
  { valeur: 'inclure', libelle: 'Tout' },
  { valeur: 'exclure', libelle: 'Sans les tests' },
  { valeur: 'seulement', libelle: 'Seulement les tests' },
]);
/** Une valeur inconnue (ancien filtre enregistré, faute de frappe) se lit « Tout ». */
export const modeTestsValide = (mode) => (OPTIONS_FILTRE_TESTS.some((o) => o.valeur === mode) ? mode : FILTRE_TESTS_DEFAUT);
/** Vrai si la fiche passe le filtre : « exclure » garde les réels, « seulement » garde les essais, le reste garde tout. */
export const testsCorrespond = (mode, fiche) => (mode === 'exclure' ? !estTest(fiche) : mode === 'seulement' ? estTest(fiche) : true);
/** La liste selon le filtre (même règle que `selonTests` du serveur, functions/src/coeur/lecture.js l.33). */
export const selonTests = (liste, mode) => (liste || []).filter((x) => testsCorrespond(mode, x));
export const libelleFiltreTests = (mode) => OPTIONS_FILTRE_TESTS.find((o) => o.valeur === mode)?.libelle ?? '';
/** Le groupe « Tests » n'est proposé que s'il existe un essai dans les données de la liste, ou si un choix autre que celui de départ est posé (il doit rester retirable). */
export const proposerFiltreTests = (liste, mode, defaut = FILTRE_TESTS_DEFAUT) => (Boolean(mode) && mode !== defaut) || (liste || []).some(estTest);

/**
 * Mode test (PR 1a-2b-1) : héritage du repère À LA CRÉATION (jamais de cascade après coup). `parents` : les fiches liées à ce qu'on crée
 * (objet de fiches, par ex. { personne, organisation, affaire, projet, client }, chacune facultative). Si l'une porte `test: true`, la nouvelle fiche aussi. N'écrit JAMAIS `test: false` :
 * un élément réel sous parent réel reste sans champ. Un `test: true` déjà posé (mode allumé) n'est jamais retiré. Fonction pure, copiée au serveur.
 */
export function heriterTest(valeurs, parents = {}) {
  if (valeurs?.test === true) return valeurs;
  return Object.values(parents || {}).some((p) => p?.test === true) ? { ...valeurs, test: true } : valeurs;
}

/** Texte de la pastille d'un élément de test (une seule source pour les listes, les fiches et l'éditeur de devis). */
export const BADGE_TEST = '[TEST]';

/** « [TEST] Nom » pour un essai, le nom tel quel sinon. Calculé à l'affichage : le repère ne s'écrit JAMAIS dans le nom stocké. */
export function libelleAvecTest(nom, test) {
  const n = String(nom ?? '');
  return test === true ? `${BADGE_TEST} ${n}` : n;
}

/** Espaces en trop retirés, casse conservée. */
export function nettoyerEspaces(texte) {
  return String(texte ?? '').replace(/\s+/g, ' ').trim();
}

/** "Marie Durand" -> { prenom: "Marie", nomFamille: "Durand" } ; un seul mot -> nom de famille seul. */
export function decouperNom(nom) {
  const t = nettoyerEspaces(nom);
  if (!t) return { prenom: '', nomFamille: '' };
  const i = t.indexOf(' ');
  if (i === -1) return { prenom: '', nomFamille: t };
  return { prenom: t.slice(0, i), nomFamille: t.slice(i + 1) };
}

export function assemblerNom(prenom, nomFamille) {
  return nettoyerEspaces(`${prenom ?? ''} ${nomFamille ?? ''}`);
}

export function normaliserEmail(email) {
  return String(email ?? '').replace(/\s+/g, '').toLowerCase();
}

export function emailValide(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email ?? '').trim());
}

/** Lien `mailto:` d'une adresse valide, sinon null (jamais de paramètres `?subject=` ou `&bcc=` venus d'une valeur enregistrée). */
export function lienEmail(email) {
  const e = normaliserEmail(email);
  return emailValide(e) && !/[?&#%]/.test(e) ? `mailto:${e}` : null;
}

/** Lien `tel:` : seuls les chiffres et le + sont gardés ; null s'il n'en reste aucun. */
export function lienTel(tel) {
  const t = String(tel ?? '').replace(/[^\d+]/g, '');
  return t ? `tel:${t}` : null;
}

/** Liste des emails normalisés, sans doublon ni valeur vide. */
export function emailsNormalises(emails) {
  const vus = new Set();
  for (const e of emails || []) {
    const v = normaliserEmail(typeof e === 'string' ? e : e?.valeur);
    if (v) vus.add(v);
  }
  return [...vus];
}

// ---------------------------------------------------------------- recherche intelligente et doublons

// Des lettres SEULES séparées par des points ou des espaces : « x.y.z. », « x. y. z. », « x y z ».
const SIGLE = /(^|[^\p{L}\p{N}])(\p{L}(?:(?:\.\s*|\s+)\p{L})+)(?![\p{L}\p{N}])/gu; // sans « (?<! » : un Safari ancien ne lirait plus ce fichier
const SIGLE_POINTE = /(^|[^\p{L}\p{N}])(\p{L}(?:\.\p{L})+)(?![\p{L}\p{N}])/gu;
// Un point ne s'enlève que s'il touche une lettre : « 1.50 » et « 12. » restent des nombres.
const POINT_DE_LETTRE = /(\p{L})\.|\.(?=\p{L})/gu;
const enlever = (texte, sigle) => normaliser(texte).split(/(\S*@\S*)/) // un e-mail garde ses points
  .map((m) => (m.includes('@') ? m : m.replace(sigle, (x, avant, lettres) => avant + lettres.replace(/[.\s]+/g, '')).replace(POINT_DE_LETTRE, '$1'))).join('').replace(/\s+/g, ' ').trim();

/** Un nom sans les points de ses sigles (22/12/2026) : « X.Y.Z. Négoce », « X. Y. Z. Négoce » et « X Y Z Négoce » deviennent « xyz negoce ». Nombres et e-mails gardent leurs points. */
export const sansPoints = (texte) => enlever(texte, SIGLE);

/**
 * Les écritures d'une saisie à essayer, la sienne d'abord : une recherche trouve si UNE d'elles correspond, donc jamais moins de résultats qu'avant.
 * La troisième garde les espaces : « x.y.z. n » (le mot suivant à peine commencé) reste « xyz n » ; elle ne sert pas si elle n'a que des lettres seules (elle trouverait tout).
 */
export function formesDeSaisie(saisie, min = MIN_LETTRES) {
  const q = normaliserNom(saisie);
  const espaces = enlever(q, SIGLE_POINTE);
  const autres = [sansPoints(q), ...(espaces.split(' ').some((m) => m.length > 1) ? [espaces] : [])].filter((f) => f.length >= min);
  return [...new Set([q, ...autres])];
}

function normaliserAvecIndex(texte) {
  let norm = '';
  const index = [];
  const s = String(texte ?? '');
  for (let i = 0; i < s.length; i++) {
    const n = s[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const c of n) { norm += c; index.push(i); }
  }
  return { norm, index };
}

/** Découpe un libellé en segments { texte, fort } : les lettres trouvées sont "fort". */
export function surligner(libelle, saisie) {
  const original = String(libelle ?? '');
  const mots = [...new Set(formesDeSaisie(saisie, 1).flatMap((f) => f.split(' ')))].filter(Boolean);
  const { norm, index } = normaliserAvecIndex(original);
  const nu = sansPoints(original);
  let plages = [];
  for (const mot of mots) {
    let pos = norm.indexOf(mot);
    let longueur = mot.length;
    if (pos === -1 && nu.includes(mot)) { // « xyz » dans « X.Y.Z. » : les points et les espaces du sigle sont pris avec
      const m = new RegExp([...mot].map((c) => c.replace(/[^\p{L}\p{N}]/u, '\\$&')).join('[.\\s]*')).exec(norm);
      if (m) { pos = m.index; longueur = m[0].length; }
    }
    if (pos === -1) continue;
    plages.push([index[pos], index[pos + longueur - 1] + 1]);
  }
  plages.sort((a, b) => a[0] - b[0]);
  const fusion = [];
  for (const p of plages) {
    const dernier = fusion[fusion.length - 1];
    if (dernier && p[0] <= dernier[1]) dernier[1] = Math.max(dernier[1], p[1]);
    else fusion.push([...p]);
  }
  const segments = [];
  let curseur = 0;
  for (const [debut, fin] of fusion) {
    if (debut > curseur) segments.push({ texte: original.slice(curseur, debut), fort: false });
    segments.push({ texte: original.slice(debut, fin), fort: true });
    curseur = fin;
  }
  if (curseur < original.length) segments.push({ texte: original.slice(curseur), fort: false });
  return segments.length ? segments : [{ texte: original, fort: false }];
}

/**
 * Suggestions d'un champ intelligent.
 * elements : [{ id, libelle, sousTitre?, extra?: [string] }]
 * Dès `min` lettres : valeurs qui CONTIENNENT la saisie (accents, casse et points des sigles ignorés), débuts de mot d'abord,
 * `max` résultats au plus. `creer` : texte à créer ("Créer « … »") s'il n'existe pas de valeur identique.
 */
export function rechercherSuggestions(saisie, elements, { min = MIN_LETTRES, max = MAX_SUGGESTIONS, creer = false } = {}) {
  const q = normaliserNom(saisie);
  if (q.length < min) return { resultats: [], creer: null, total: 0 };
  const formes = formesDeSaisie(q, min);
  const classes = [];
  /** Le score d'une écriture de la saisie, ou null si un de ses mots manque. */
  const noter = (forme, lib, botte) => {
    const mots = forme.split(' ');
    if (!mots.every((m) => botte.includes(m))) return null;
    if (lib.startsWith(forme)) return 0;
    if (!mots.every((m) => lib.includes(m))) return 3;
    return lib.split(/[\s'’\-]+/).some((w) => w.startsWith(mots[0])) ? 1 : 2;
  };
  for (const el of elements || []) {
    const textes = [el.libelle, ...(el.extra || [])];
    const lib = normaliserNom(el.libelle);
    const botte = normaliserNom(textes.join(' '));
    const libNu = sansPoints(el.libelle);
    const botteNue = `${botte} ${textes.map(sansPoints).join(' ')}`; // champ par champ : deux champs voisins ne font pas un sigle
    const scores = formes.flatMap((f) => [noter(f, lib, botte), noter(f, libNu, botteNue)]).filter((x) => x !== null);
    if (scores.length) classes.push({ el, score: Math.min(...scores) });
  }
  classes.sort((a, b) => a.score - b.score || String(a.el.libelle).localeCompare(String(b.el.libelle), 'fr'));
  const resultats = classes.slice(0, max).map(({ el }) => ({ ...el, segments: surligner(el.libelle, saisie) }));
  const identique = (elements || []).some((el) => normaliserNom(el.libelle) === q);
  return { resultats, creer: creer && !identique ? nettoyerEspaces(saisie) : null, total: classes.length };
}

/** Personnes qui ressemblent à la saisie : même nom (accents, casse, espaces ignorés) ou email partagé. */
export function trouverDoublonsPersonne(personnes, { nom, emails = [] }, { sauf = null } = {}) {
  const n = normaliserNom(nom);
  const mails = new Set(emailsNormalises(emails));
  return (personnes || []).filter((p) => {
    if (sauf && p.id === sauf) return false;
    if (p.archive) return false;
    if (n && normaliserNom(p.nom) === n) return true;
    const siens = p.emailsNormalises?.length ? p.emailsNormalises : emailsNormalises(p.emails);
    return siens.some((m) => mails.has(m));
  });
}

export function trouverDoublonsOrganisation(organisations, nom, { sauf = null } = {}) {
  const n = normaliserNom(nom);
  if (!n) return [];
  return (organisations || []).filter((o) => o.id !== sauf && !o.archive && normaliserNom(o.nom) === n);
}

// ---------------------------------------------------------------- personnes et organisations

export function validerPersonne(v) {
  const erreurs = {};
  if (!nettoyerEspaces(v.nom)) erreurs.nom = 'Le nom est obligatoire.';
  for (const e of v.emails || []) {
    if (e.valeur && !emailValide(e.valeur)) erreurs.emails = "Cette adresse email n'est pas valide.";
  }
  if (v.adresses !== undefined) { const { erreur } = patchAdresses(v.adresses); if (erreur) erreurs.adresses = erreur; }
  return erreurs;
}

export function validerOrganisation(v) {
  const erreurs = nettoyerEspaces(v.nom) ? {} : { nom: 'Le nom est obligatoire.' };
  for (const e of v.emails || []) {
    if (nettoyerEspaces(e.valeur) && !emailValide(e.valeur)) erreurs.emails = "Cette adresse email n'est pas valide."; // une valeur blanche est ignorée, comme à l'écran
  }
  if (v.adresses !== undefined) { const { erreur } = patchAdresses(v.adresses); if (erreur) erreurs.adresses = erreur; }
  Object.assign(erreurs, erreursIdentifiantsOrganisation(v));
  return erreurs;
}

// ---------------------------------------------------------------- SIRET, SIREN et n° de TVA d'une organisation (décision de Jérôme du 26/11/2026)

export const MESSAGE_SIRET_INVALIDE = 'Le SIRET doit faire 14 chiffres.';
export const MESSAGE_TVA_INVALIDE = 'Le numéro de TVA commence par 2 lettres (le pays), suivies de 2 à 13 lettres ou chiffres (ex. FR12345678901).';
export const MESSAGE_TVA_FR_INVALIDE = 'Un numéro de TVA français fait 13 caractères : FR, 2 caractères, puis les 9 chiffres du SIREN (ex. FR12345678901).';

const erreurSaisie = (message, champ) => Object.assign(new Error(message), { saisie: true, champ });

/**
 * SIRET, SIREN et n° de TVA prêts à enregistrer (écran ET serveur). Seuls les champs donnés sont rendus :
 * `siret` donné → `siret` (14 chiffres, ou '') ET `siren` (9 premiers chiffres, ou '') ; `numeroTva` donné → majuscules sans espaces ni points, ou ''.
 * Le SIREN n'est jamais saisi : il est toujours déduit du SIRET. Saisie refusée → erreur marquée `saisie` (message affiché tel quel), `champ` = siret ou numeroTva.
 */
export function identifiantsOrganisation({ siret, numeroTva } = {}) {
  const sortie = {};
  if (siret !== undefined && siret !== null) {
    const s = String(siret).replace(/[\s.-]/g, '');
    if (s && !/^\d{14}$/.test(s)) throw erreurSaisie(MESSAGE_SIRET_INVALIDE, 'siret');
    sortie.siret = s;
    sortie.siren = s.slice(0, 9);
  }
  if (numeroTva !== undefined && numeroTva !== null) {
    const t = String(numeroTva).replace(/[\s.-]/g, '').toUpperCase();
    if (t && !/^[A-Z]{2}[0-9A-Z]{2,13}$/.test(t)) throw erreurSaisie(MESSAGE_TVA_INVALIDE, 'numeroTva');
    if (t.startsWith('FR') && !/^FR[0-9A-Z]{2}\d{9}$/.test(t)) throw erreurSaisie(MESSAGE_TVA_FR_INVALIDE, 'numeroTva');
    sortie.numeroTva = t;
  }
  return sortie;
}

/** Erreurs de saisie du SIRET et du n° de TVA, au format de validerOrganisation ({ siret?, numeroTva? }). */
export function erreursIdentifiantsOrganisation(v) {
  const erreurs = {};
  for (const champ of ['siret', 'numeroTva']) {
    try { identifiantsOrganisation({ [champ]: v?.[champ] }); } catch (e) { if (!e.saisie) throw e; erreurs[champ] = e.message; }
  }
  return erreurs;
}

/** Affichage : SIRET « 123 456 789 00012 », SIREN « 123 456 789 ». Une valeur qui n'a pas la bonne longueur est rendue telle quelle. */
export function formaterSiret(v) {
  const s = String(v ?? '').replace(/[\s.-]/g, '');
  return /^\d{14}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)} ${s.slice(9)}` : String(v ?? '');
}
export function formaterSiren(v) {
  const s = String(v ?? '').replace(/[\s.-]/g, '');
  return /^\d{9}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6)}` : String(v ?? '');
}

function contactsPropres(liste) {
  return (liste || [])
    .map((c) => ({ valeur: nettoyerEspaces(c.valeur), type: TYPES_CONTACT.some((t) => t.id === c.type) ? c.type : 'travail' }))
    .filter((c) => c.valeur);
}
function contactsNettoyes(liste) {
  return contactsPropres(liste).slice(0, MAX_CONTACTS);
}

/** Emails (même adresse sans la casse) ou téléphones (mêmes chiffres) : la première occurrence est gardée. Pas de limite ici (voir MAX_CONTACTS). */
export function sansDoublonsContacts(genre, contacts) {
  const vus = new Set();
  return contactsPropres(contacts).filter((c) => {
    const k = genre === 'telephones' ? c.valeur.replace(/[^\d+]/g, '') || c.valeur : normaliserEmail(c.valeur);
    if (vus.has(k)) return false;
    vus.add(k);
    return true;
  });
}

/** Document d'une nouvelle personne. Seul le nom est requis. */
export function nouvellePersonne(valeurs, ctx) {
  const nom = nettoyerEspaces(valeurs.nom);
  const { prenom, nomFamille } = decouperNom(nom);
  const emails = contactsNettoyes(valeurs.emails);
  return {
    nom,
    prenom,
    nomFamille,
    organisationId: valeurs.organisationId || null,
    telephones: contactsNettoyes(valeurs.telephones),
    emails,
    emailsNormalises: emailsNormalises(emails),
    ...(valeurs.adresses?.length ? patchAdresses(valeurs.adresses).patch : {}),
    etiquettes: [...(valeurs.etiquettes || [])],
    ville: nettoyerEspaces(valeurs.ville),
    linkedin: '',
    siteWeb: '',
    source: valeurs.source || '',
    oppositionProspection: false,
    dateOpposition: null,
    archive: false,
    proprietaire: ctx?.proprietaire ?? ctx?.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

export function nouvelleOrganisation(valeurs, ctx) {
  return {
    nom: nettoyerEspaces(valeurs.nom),
    adresse: nettoyerEspaces(valeurs.adresse),
    ville: nettoyerEspaces(valeurs.ville),
    siteWeb: '',
    telephones: sansDoublonsContacts('telephones', valeurs.telephones).slice(0, MAX_CONTACTS),
    emails: sansDoublonsContacts('emails', valeurs.emails).slice(0, MAX_CONTACTS),
    ...(valeurs.adresses?.length ? patchAdresses(valeurs.adresses).patch : {}),
    secteur: valeurs.secteur || '',
    taille: '',
    ...identifiantsOrganisation({ siret: valeurs.siret ?? '', numeroTva: valeurs.numeroTva ?? '' }), // siret, siren (déduit), numeroTva ; une saisie invalide est refusée avant (validerOrganisation)
    etiquettes: [...(valeurs.etiquettes || [])],
    archive: false,
    proprietaire: ctx?.proprietaire ?? ctx?.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

/** Patch après modification du prénom ou du nom de famille : `nom` est recalculé. */
export function patchNomDetaille(prenom, nomFamille) {
  const p = nettoyerEspaces(prenom);
  const f = nettoyerEspaces(nomFamille);
  return { prenom: p, nomFamille: f, nom: assemblerNom(p, f) };
}

/** Patch après modification du nom affiché : prénom et nom de famille sont redécoupés. */
export function patchNomAffiche(nom) {
  const n = nettoyerEspaces(nom);
  return { nom: n, ...decouperNom(n) };
}

/**
 * Emails ou téléphones d'une organisation : la liste `emails` / `telephones`. Les anciennes fiches n'ont qu'un champ texte `email` / `telephone` :
 * il est lu comme une première valeur (type Travail) tant qu'il n'a pas été converti (la première écriture de la liste le vide).
 */
export function contactsOrganisation(organisation, genre) {
  const cle = genre === 'telephones' ? 'telephones' : 'emails';
  const ancien = nettoyerEspaces(organisation?.[cle === 'emails' ? 'email' : 'telephone']);
  const liste = Array.isArray(organisation?.[cle]) ? organisation[cle].map((c) => ({ valeur: c.valeur, type: c.type })) : [];
  const dejaLa = (v) => liste.some((c) => (cle === 'emails' ? normaliserEmail(c.valeur) === normaliserEmail(v) : String(c.valeur).replace(/[^\d+]/g, '') === String(v).replace(/[^\d+]/g, '')));
  return ancien && !dejaLa(ancien) ? [{ valeur: ancien, type: 'travail' }, ...liste] : liste;
}

/** Patch d'une organisation après modification de sa liste d'emails ou de téléphones : la liste est écrite, l'ancien champ texte est vidé. */
export function patchContactsOrganisation(genre, contacts) {
  const propres = sansDoublonsContacts(genre, contacts).slice(0, MAX_CONTACTS);
  return genre === 'telephones' ? { telephones: propres, telephone: '' } : { emails: propres, email: '' };
}

/** Patch après modification des emails : la liste normalisée suit. */
export function patchEmails(emails) {
  const propres = contactsNettoyes(emails);
  return { emails: propres, emailsNormalises: emailsNormalises(propres) };
}

/** Patch après modification des téléphones. */
export function patchTelephones(telephones) {
  return { telephones: contactsNettoyes(telephones) };
}

// ---------------------------------------------------------------- adresses enregistrées (personnes et organisations)

/** Nombre maximal d'adresses enregistrées sur une fiche : le même à l'écran et pour l'assistant (MCP). */
export const MAX_ADRESSES = 10;
export const LIBELLE_ADRESSE = 'Adresse';
export const LIBELLE_ADRESSE_PRINCIPALE = 'Principale';

/** Une adresse sur une ou plusieurs lignes : espaces nettoyés ligne par ligne, lignes vides retirées. */
export function nettoyerAdresse(texte) {
  return String(texte ?? '').split(/\r?\n/).map(nettoyerEspaces).filter(Boolean).join('\n');
}
const cleAdresse = (a) => nettoyerEspaces(a).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); // même adresse à la casse, aux accents et aux retours à la ligne près = un doublon

/** Court identifiant stable d'une ligne d'adresse. */
export function nouvelIdAdresse() {
  return `ad${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Liste nettoyée, sans rien refuser : adresses vides retirées, libellé par défaut, identifiant posé, un seul « par défaut » (le premier). */
function adressesPropres(liste) {
  let defautPris = false;
  const idsVus = new Set(); // deux lignes de même id feraient disparaître les deux d'un coup à la croix
  const idUnique = (brut, i) => {
    let id = nettoyerEspaces(brut) || `ad${i + 1}`;
    while (idsVus.has(id)) id = nouvelIdAdresse();
    idsVus.add(id);
    return id;
  };
  return (Array.isArray(liste) ? liste : []).map((a, i) => ({
    id: idUnique(a?.id, i),
    libelle: nettoyerEspaces(a?.libelle) || LIBELLE_ADRESSE,
    adresse: nettoyerAdresse(a?.adresse),
    parDefaut: !!a?.parDefaut,
  })).filter((a) => a.adresse).map((a) => {
    if (a.parDefaut && defautPris) return { ...a, parDefaut: false };
    if (a.parDefaut) defautPris = true;
    return a;
  });
}

/**
 * Adresses enregistrées d'une personne ou d'une organisation : la liste `adresses`. Une ancienne organisation n'a que les champs `adresse`
 * (et `ville`) : elle est lue comme une première ligne « Principale », sans rien écrire (les anciens champs ne sont jamais modifiés).
 */
export function adressesDe(fiche) {
  if (Array.isArray(fiche?.adresses)) return adressesPropres(fiche.adresses);
  const ancienne = nettoyerAdresse(fiche?.adresse);
  if (!ancienne) return [];
  const ville = nettoyerEspaces(fiche?.ville);
  const texte = ville && !cleAdresse(ancienne).includes(cleAdresse(ville)) ? `${ancienne}\n${ville}` : ancienne;
  return [{ id: 'principale', libelle: LIBELLE_ADRESSE_PRINCIPALE, adresse: texte, parDefaut: true }];
}

/** Texte de toutes les adresses d'une fiche (pour la recherche). */
export function texteAdresses(fiche) {
  return adressesDe(fiche).map((a) => `${a.libelle} ${a.adresse}`).join(' \u0001 ');
}

/**
 * Enregistrement de la liste d'adresses : { erreur, patch }. `erreur` (texte qui dit quoi faire) est vide si tout va bien ; sinon rien ne doit être écrit.
 * Refus : adresse vide, doublon exact, plus de MAX_ADRESSES. Un seul « par défaut » : si plusieurs sont cochés, le dernier coché l'emporte
 * (c'est celui que l'utilisateur vient de choisir). Les anciens champs `adresse` et `ville` ne sont jamais dans le patch.
 */
export function patchAdresses(liste) {
  const brutes = Array.isArray(liste) ? liste : [];
  if (brutes.some((a) => !nettoyerAdresse(a?.adresse))) return { erreur: 'Écrivez l’adresse (rue, code postal, ville), ou retirez cette ligne.', patch: {} };
  const vues = new Set();
  for (const a of brutes) {
    const k = cleAdresse(nettoyerAdresse(a.adresse));
    if (vues.has(k)) return { erreur: 'Cette adresse est déjà dans la liste : modifiez-la ou retirez le doublon.', patch: {} };
    vues.add(k);
  }
  if (brutes.length > MAX_ADRESSES) return { erreur: `Au plus ${MAX_ADRESSES} adresses par fiche : retirez-en une avant d’en ajouter.`, patch: {} };
  const coches = brutes.map((a, i) => (a.parDefaut ? i : -1)).filter((i) => i >= 0);
  const garde = coches.length ? coches[coches.length - 1] : -1;
  const propres = adressesPropres(brutes.map((a, i) => ({ ...a, id: a.id || nouvelIdAdresse(), parDefaut: i === garde })));
  return { erreur: '', patch: { adresses: propres } };
}

export function emailActif(personne) {
  return !personne.oppositionProspection && (personne.emails || []).some((e) => emailValide(e.valeur));
}

export function premierEmail(personne) {
  return (personne.emails || []).find((e) => emailValide(e.valeur))?.valeur ?? '';
}

export function marquerOpposition(coche, ctx) {
  return coche
    ? { oppositionProspection: true, dateOpposition: ctx.maintenant }
    : { oppositionProspection: false, dateOpposition: null };
}

// ---------------------------------------------------------------- affaires : création, statut, étapes

/** Titre proposé quand on n'en tape pas : « Affaire » + nom de l'organisation, sinon de la personne (31/10/2026 : pour ne pas confondre affaire et organisation). Vide si ni l'une ni l'autre. Les affaires existantes ne sont pas renommées. */
export function titreParDefaut({ organisation, personne } = {}) {
  const nom = nettoyerEspaces(organisation?.nom) || nettoyerEspaces(personne?.nom);
  if (!nom) return '';
  return /^affaire\s/i.test(nom) ? nom : `Affaire ${nom}`; // pas de double préfixe si le nom commence déjà par « Affaire »
}

export function validerAffaire(v) {
  return nettoyerEspaces(v.titre) ? {} : { titre: 'Le titre est obligatoire.' };
}

/** Document d'une nouvelle affaire (étape, priorité et statut posés automatiquement). L'étape de départ est la première étape active de la configuration (`ctx.config`). */
export function nouvelleAffaire(valeurs, ctx) {
  const config = configDe(ctx);
  const etape = valeurs.etape && etapeActive(valeurs.etape, config) ? valeurs.etape : etapeDeDepart(config);
  const montant = valeurs.montant === '' || valeurs.montant === null || valeurs.montant === undefined ? null : Number(valeurs.montant);
  return {
    titre: nettoyerEspaces(valeurs.titre),
    personneId: valeurs.personneId || null,
    organisationId: valeurs.organisationId || null,
    etape,
    statut: statutPourEtape(etape, config),
    priorite: PRIORITES.some((p) => p.id === valeurs.priorite) ? valeurs.priorite : 'tiede',
    montant: Number.isFinite(montant) ? montant : null,
    offreId: valeurs.offreId || null,
    dureeJours: valeurs.dureeJours ?? null,
    source: valeurs.source || '',
    besoin: valeurs.besoin || '',
    dateEntreeEtape: ctx.maintenant,
    datesEtapes: { [etape]: ctx.maintenant },
    raisonPerdue: '',
    raisonPerdueDetail: '',
    documents: [],
    projetId: null,
    urlGithub: urlOuVide(validerUrlGithub, valeurs.urlGithub),
    urlDossier: urlOuVide(validerUrlDossier, valeurs.urlDossier),
    archive: false,
    proprietaire: ctx.proprietaire ?? ctx.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

/** Une affaire ne peut arriver que dans une étape ACTIVE de la configuration. */
export function validerChangementEtape(etape, config) {
  return etapeActive(etape, config) ? {} : { etape: 'Étape inconnue ou désactivée.' };
}

function evenement(type, texte, liens, ctx) {
  return {
    type,
    texte,
    personneId: liens?.personneId ?? null,
    organisationId: liens?.organisationId ?? null,
    affaireId: liens?.affaireId ?? null,
    auteur: ctx.auteur ?? '',
    date: ctx.maintenant,
  };
}

/** Liens à poser sur un élément du fil (activité, note, événement) rattaché à une affaire. */
export function liensAffaire(affaire) {
  return {
    personneId: affaire.personneId ?? null,
    organisationId: affaire.organisationId ?? null,
    affaireId: affaire.id ?? null,
  };
}

/**
 * Changement d'étape : renvoie { patch, evenements, suggestion } (la suggestion vient de la configuration de l'étape : aucune par défaut).
 * Changer d'étape rouvre une affaire perdue (la raison est effacée ; une ancienne affaire « en pause » est aussi rouverte : donnée ancienne tolérée).
 */
export function changementEtape(affaire, etape, ctx, options = {}) {
  const config = configDe(ctx);
  const erreurs = validerChangementEtape(etape, config);
  if (Object.keys(erreurs).length) return { erreurs, patch: {}, evenements: [], suggestion: null };
  const liens = liensAffaire(affaire);
  const rouvre = affaire.statut === 'perdue' || affaire.statut === 'en_pause'; // « en_pause » : donnée ancienne tolérée
  if (etape === affaire.etape && !rouvre) return { erreurs: {}, patch: {}, evenements: [], suggestion: null };

  // La date d'entrée dans chaque étape est celle du PREMIER passage, sauf l'étape « vente gagnée » : elle porte la date de la signature
  // (dernier passage), pour que le chiffre d'affaires signé tombe dans le bon mois si une affaire est rouverte puis regagnée.
  const datesEtapes = { ...(affaire.datesEtapes || {}) };
  if (!datesEtapes[etape] || estEtapeGagnee(etape, config)) datesEtapes[etape] = ctx.maintenant;
  const patch = {
    etape,
    statut: statutPourEtape(etape, config),
    dateEntreeEtape: ctx.maintenant,
    datesEtapes,
    raisonPerdue: '',
    raisonPerdueDetail: '',
    dateReveil: null,
    archive: false,
  };
  const evenements = [];
  if (rouvre) evenements.push(evenement('affaire_rouverte', `Affaire rouverte : ${affaire.titre}`, liens, ctx));
  if (etape !== affaire.etape) {
    evenements.push(evenement('etape_changee', `Étape : ${libelleEtape(affaire.etape, config)} → ${libelleEtape(etape, config)}`, liens, ctx));
  }
  if (estEtapeGagnee(etape, config) && affaire.etape !== etape && !affaire.datesEtapes?.[etape]) {
    evenements.push(evenement('affaire_gagnee', `Affaire gagnée : ${affaire.titre}`, liens, ctx));
  }
  const suggestion = etape !== affaire.etape ? suggestionPourEtape(etape, aujourdhuiParis(ctx.maintenant), config) : null;
  return { erreurs: {}, patch, evenements, suggestion };
}

export function validerPerdue(raison) {
  return RAISONS_PERDUE.includes(raison) ? {} : { raison: 'La raison est obligatoire.' };
}

export function marquerPerdue(affaire, { raison, detail = '' }, ctx) {
  const erreurs = validerPerdue(raison);
  if (Object.keys(erreurs).length) return { erreurs, patch: {}, evenements: [] };
  return {
    erreurs: {},
    patch: { statut: 'perdue', raisonPerdue: raison, raisonPerdueDetail: nettoyerEspaces(detail), dateReveil: null },
    evenements: [evenement('affaire_perdue', `Affaire perdue (${raison}) : ${affaire.titre}`, liensAffaire(affaire), ctx)],
  };
}

export function rouvrirAffaire(affaire, ctx) {
  // « en_pause » : donnée ancienne tolérée (plus de pause depuis le 22/10/2026)
  if (affaire.statut !== 'perdue' && affaire.statut !== 'en_pause') return { patch: {}, evenements: [] };
  return {
    patch: { statut: statutPourEtape(affaire.etape, configDe(ctx)), raisonPerdue: '', raisonPerdueDetail: '', dateReveil: null },
    evenements: [evenement('affaire_rouverte', `Affaire rouverte : ${affaire.titre}`, liensAffaire(affaire), ctx)],
  };
}

export function estArchivee(x) {
  return x.archive === true;
}

/** Statut ouvert ou gagné (une ancienne « en pause » compte comme ouverte). */
export function estVivante(a) {
  const s = statutAffiche(a);
  return s === 'ouverte' || s === 'gagnee';
}

/** Affaire "vivante" : ni archivée, ni perdue. */
export function estAffaireActive(a) {
  return !estArchivee(a) && estVivante(a);
}

export const LONGUEUR_MAX_NOTE = 300;

/**
 * Lien web saisi à la main : on complète ce qui manque. « www.monsite.fr » ou « monsite.fr » reçoivent le début « https » ; « http:www.monsite.fr » (deux-points sans les deux barres) est corrigé.
 * Tout ce qui n'a pas la forme d'une adresse reste tel quel (il sera refusé avec un message clair).
 */
export function normaliserLienWeb(url) {
  const u = nettoyerEspaces(url);
  if (/^https?:\/\/\S+$/i.test(u)) return u;
  const m = /^(https?):\/{0,2}([^\s/][^\s]*)$/i.exec(u);
  if (m) return `${m[1].toLowerCase()}://${m[2]}`;
  if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i.test(u)) return `https://${u}`;
  return u;
}

/** Lien web sûr : l'adresse telle quelle si elle commence par http:// ou https:// et ne contient aucun espace, sinon null (« javascript: », « data: », vide). Ne complète rien : voir normaliserLienWeb. */
export function lienWebSur(valeur) {
  if (typeof valeur !== 'string') return null;
  return /^https?:\/\/\S+$/i.test(valeur) ? valeur : null;
}

/** Saisie d'un champ lien (site web, LinkedIn) prête à enregistrer : '' si vide, l'adresse complétée si elle est sûre, null si elle est refusée. */
export function lienWebAEnregistrer(valeur) {
  const u = nettoyerEspaces(valeur);
  if (!u) return '';
  return lienWebSur(normaliserLienWeb(u));
}

export const MESSAGE_LIEN_WEB_INVALIDE = 'Adresse invalide : elle doit commencer par http:// ou https://';

/** Pour l'écran : la saisie prête à enregistrer, ou une erreur de saisie (message affiché tel quel par champPropriete). */
export function lienWebOuErreur(valeur) {
  const v = lienWebAEnregistrer(valeur);
  if (v === null) throw Object.assign(new Error(MESSAGE_LIEN_WEB_INVALIDE), { saisie: true });
  return v;
}

/** Nom court d'un lien sans nom : le nom du site (sans « www. »), sinon l'adresse elle-même. */
export function nomCourtLien(url) {
  const u = nettoyerEspaces(url);
  try { return new URL(u).hostname.replace(/^www\./, '') || u; } catch { return u; }
}

/** Note facultative d'un lien ou d'un document : texte court, une seule ligne, 300 caractères au plus. */
export const nettoyerNote = (note) => nettoyerEspaces(note).slice(0, LONGUEUR_MAX_NOTE);

/** `ajouteLe` (facultatif) : date et heure de l'ajout (texte ISO), gardées avec le document ; les anciens documents n'en ont pas. */
export function ajouterDocument(affaire, libelle, url, favori = false, note = '', ajouteLe = '') {
  const u = nettoyerEspaces(url);
  if (!/^https?:\/\//i.test(u)) return { erreurs: { url: "L'adresse doit commencer par http:// ou https://" }, patch: {} };
  const doc = { libelle: nettoyerEspaces(libelle) || nomCourtLien(u), url: u };
  if (nettoyerNote(note)) doc.note = nettoyerNote(note);
  if (favori === true) doc.favori = true;
  if (typeof ajouteLe === 'string' && versDate(ajouteLe)) doc.ajouteLe = ajouteLe;
  return { erreurs: {}, patch: { documents: [...(affaire.documents || []), doc] } };
}

export function supprimerDocument(affaire, index) {
  return { documents: (affaire.documents || []).filter((_, i) => i !== index) };
}

/** Met le document d'index `index` en favori (ou l'en retire) : l'étoile. Une étoile retirée efface le champ `favori`. */
export function basculerFavoriDocument(entite, index) {
  const documents = entite.documents || [];
  return {
    documents: documents.map((d, i) => {
      if (i !== index) return d;
      const { favori, ...reste } = d;
      return favori === true ? reste : { ...reste, favori: true };
    }),
  };
}

/**
 * Tous les documents en favori des affaires et des projets (un projet archivé ou une affaire archivée ne comptent pas),
 * par ordre alphabétique de libellé : [{ libelle, url, source: { type: 'affaire' | 'projet', id, titre }, index }].
 * `index` est la place du document dans la liste de sa source : il sert à retirer l'étoile.
 */
export function documentsFavoris(affaires = [], projets = []) {
  const depuis = (type, liste) => liste.filter((x) => !estArchivee(x)).flatMap((x) => (x.documents || []).flatMap((d, index) => (
    d.favori === true ? [{ libelle: d.libelle || d.url, url: d.url, source: { type, id: x.id, titre: x.titre || x.nom || '' }, index }] : [])));
  return [...depuis('affaire', affaires), ...depuis('projet', projets)].sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr', { sensitivity: 'base' }));
}

// ---------------------------------------------------------------- liens et documents, dossier de travail
// (Google Drive, serveur, NAS, site : n'importe quel lien ; le dépôt GitHub n'est plus un champ à part, c'est un lien comme un autre)

const MOTIF_URL_GITHUB = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9._-]+)(\/\S*)?$/;

/** Ancien champ « Adresse GitHub » (toujours lu et écrit par les outils MCP, plus affiché comme champ à part). */
export function validerUrlGithub(url) {
  const u = nettoyerEspaces(url);
  if (!u || MOTIF_URL_GITHUB.test(u)) return {};
  return { url: "L'adresse doit commencer par https://github.com/ et indiquer un dépôt (https://github.com/compte/nom)." };
}

/** Schémas acceptés pour un dossier de travail : le web et les partages de fichiers courants (serveur, NAS). Jamais javascript:, data:, etc. */
const MOTIF_URL_DOSSIER = /^(?:https?|ftps?|sftp|smb|afp|nfs|file):\/\/[^\s<>"]+$/i;

/** Dossier de travail : n'importe quel lien (Drive, serveur, NAS, site…). Vide = effacer. */
export function validerUrlDossier(url) {
  const u = nettoyerEspaces(url);
  if (!u || MOTIF_URL_DOSSIER.test(u)) return {};
  return { url: "L'adresse doit être un lien complet (commençant par https, ou par smb pour un serveur ou un NAS)." };
}

export function urlOuVide(valider, url) {
  return Object.keys(valider(url)).length ? '' : nettoyerEspaces(url);
}

/** Enregistrement de l'adresse GitHub d'une affaire (ou d'un projet) : { erreurs, patch }. Vide = effacer. */
export function majUrlGithub(url) {
  const erreurs = validerUrlGithub(url);
  return Object.keys(erreurs).length ? { erreurs, patch: {} } : { erreurs: {}, patch: { urlGithub: nettoyerEspaces(url) } };
}

export function majUrlDossier(url) {
  const erreurs = validerUrlDossier(url);
  return Object.keys(erreurs).length ? { erreurs, patch: {} } : { erreurs: {}, patch: { urlDossier: nettoyerEspaces(url) } };
}

/**
 * La liste « Liens et documents » d'une affaire ou d'un projet : ses documents, puis l'ancienne adresse GitHub (libellé « GitHub ») si elle existe
 * et n'est pas déjà dans la liste. Rien n'est écrit : la donnée `urlGithub` reste telle quelle (aucune perte), seulement montrée comme un lien.
 * Chaque ligne : { libelle, url, favori, index } ; `index` = place dans `documents`, ou -1 pour l'ancienne adresse GitHub.
 */
export function liensEtDocuments(entite) {
  const documents = entite?.documents || [];
  const liens = documents.map((d, index) => ({ libelle: d.libelle || nomCourtLien(d.url), url: d.url, note: d.note || '', favori: d.favori === true, ajouteLe: typeof d.ajouteLe === 'string' ? d.ajouteLe : '', index }));
  const github = nettoyerEspaces(entite?.urlGithub);
  if (github && !Object.keys(validerUrlGithub(github)).length && !documents.some((d) => d.url === github)) liens.push({ libelle: 'GitHub', url: github, note: '', favori: false, ajouteLe: '', index: -1 });
  return liens;
}

/** Retire une ligne de la liste (document, ou ancienne adresse GitHub) : { patch }. */
export function retirerLien(entite, lien) {
  return lien.index === -1 ? { urlGithub: '' } : supprimerDocument(entite, lien.index);
}

/**
 * Modifie le nom et la note d'une ligne de « Liens et documents ». Un nom vide redevient le nom court du lien ; une note vide efface le champ.
 * L'ancienne adresse GitHub entre dans la liste des documents (même lien) et le champ ancien est vidé : { patch }.
 */
export function modifierLien(entite, lien, { libelle, note }) {
  const nom = nettoyerEspaces(libelle) || nomCourtLien(lien.url);
  const n = nettoyerNote(note);
  const refaire = (d) => { const { note: _ancienne, ...reste } = d; return { ...reste, libelle: nom, ...(n ? { note: n } : {}) }; };
  if (lien.index === -1) return { documents: [...(entite.documents || []), refaire({ url: lien.url })], urlGithub: '' };
  return { documents: (entite.documents || []).map((d, i) => (i === lien.index ? refaire(d) : d)) };
}

/** Étoile sur une ligne. Pour l'ancienne adresse GitHub, elle entre dans la liste des documents (en favori) et le champ ancien est vidé : même lien, même libellé. */
export function basculerFavoriLien(entite, lien) {
  if (lien.index !== -1) return basculerFavoriDocument(entite, lien.index);
  return { documents: [...(entite.documents || []), { libelle: lien.libelle, url: lien.url, favori: true }], urlGithub: '' };
}

// ---------------------------------------------------------------- activités

export function titreActiviteParDefaut(type) {
  return TYPES_ACTIVITE.find((t) => t.id === type)?.titre ?? 'Tâche';
}

export function validerActivite(v) {
  const erreurs = {};
  if (!TYPES_ACTIVITE.some((t) => t.id === v.type)) erreurs.type = 'Le type est obligatoire.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date || '')) erreurs.date = 'La date est obligatoire.';
  return erreurs;
}

/**
 * Saisie d'une activité à la main dans l'interface : en plus du type et de la date, le titre doit contenir au moins un caractère visible.
 * (`validerActivite` reste tel quel : les modèles, le serveur MCP et la configuration gardent leur titre par défaut.)
 */
export function validerSaisieActivite(v) {
  const erreurs = validerActivite(v);
  if (!nettoyerEspaces(v.titre)) erreurs.titre = 'Écris au moins un mot pour l\'activité.';
  return erreurs;
}

/**
 * Champs propres au type « linkedin » (tous facultatifs ; absents ou invalides = ignorés, jamais d'erreur) :
 * sens du dernier message résumé (« envoye » ou « recu »), nombre de voix (2 = les deux ont écrit), clé anti-doublon d'import (80 caractères au plus),
 * et « fait » (avec sa date, par défaut maintenant) : un échange LinkedIn résumé est déjà passé. Les autres types ignorent ces champs.
 */
function champsLinkedin(valeurs, ctx) {
  const extra = {};
  if (valeurs.sens === 'envoye' || valeurs.sens === 'recu') extra.sens = valeurs.sens;
  if (valeurs.voix === 1 || valeurs.voix === 2) extra.voix = valeurs.voix;
  if (typeof valeurs.cleImport === 'string' && valeurs.cleImport.length > 0 && valeurs.cleImport.length <= 80) extra.cleImport = valeurs.cleImport;
  const fait = valeurs.fait === true;
  return { extra, fait, dateFait: fait ? (valeurs.dateFait ?? ctx.maintenant) : null };
}

export function nouvelleActivite(valeurs, ctx) {
  const type = TYPES_ACTIVITE.some((t) => t.id === valeurs.type) ? valeurs.type : 'tache';
  const li = type === 'linkedin' ? champsLinkedin(valeurs, ctx) : { extra: {}, fait: false, dateFait: null };
  return {
    type,
    titre: nettoyerEspaces(valeurs.titre) || titreActiviteParDefaut(type),
    date: valeurs.date || aujourdhuiParis(ctx.maintenant),
    heure: valeurs.heure || '',
    fait: li.fait,
    dateFait: li.dateFait,
    ...li.extra,
    personneId: valeurs.personneId ?? null,
    organisationId: valeurs.organisationId ?? null,
    affaireId: valeurs.affaireId ?? null,
    // Une activité de projet (appel, rendez vous, email, tâche saisis depuis la fiche projet) porte aussi son projet : le champ n'existe que sur elles.
    ...(valeurs.projetId ? { projetId: valeurs.projetId } : {}),
    auteur: ctx.auteur ?? '',
    ...(valeurs.test === true ? { test: true } : {}),
  };
}

/**
 * À quoi une activité est rattachée, pour l'accueil : un seul lien, dans l'ordre affaire, personne, organisation.
 * trouver : { affaire, personne, organisation }, fonctions id → fiche ou null (un lien vers une fiche supprimée est ignoré).
 * Renvoie { type, fiche } ou null si l'activité n'est rattachée à rien.
 */
export function rattachementActivite(activite, trouver) {
  for (const type of ['affaire', 'personne', 'organisation']) {
    const id = activite?.[`${type}Id`];
    const fiche = id ? trouver[type]?.(id) : null;
    if (fiche) return { type, fiche };
  }
  return null;
}

export function activiteFaite(activite, ctx) {
  if (activite.fait) return { patch: {}, evenements: [] };
  return {
    patch: { fait: true, dateFait: ctx.maintenant },
    evenements: [evenement('activite_faite', `${libelleTypeActivite(activite.type)} fait : ${activite.titre}`, activite, ctx)],
  };
}

export function activiteNonFaite(activite) {
  return { fait: false, dateFait: null };
}

export function estActiviteEnRetard(a, aujourdhui) {
  return !a.fait && !!a.date && a.date < aujourdhui;
}

export function activitesAVenir(activites) {
  return (activites || []).filter((a) => !a.fait);
}

function cleTri(a) {
  return `${a.date || '9999-99-99'}T${a.heure || '00:00'}`;
}

export function trierActivites(activites) {
  return [...activites].sort((a, b) => cleTri(a).localeCompare(cleTri(b)));
}

export function prochaineActivite(activites) {
  return trierActivites(activitesAVenir(activites))[0] ?? null;
}

/** Pastille d'une affaire : rouge (activité en retard), verte (activité prévue), grise (aucune). */
export function pastilleActivite(activitesDeLAffaire, aujourdhui) {
  const prevues = activitesAVenir(activitesDeLAffaire);
  if (!prevues.length) return 'grise';
  return prevues.some((a) => estActiviteEnRetard(a, aujourdhui)) ? 'rouge' : 'verte';
}

/**
 * Après un « Fait » : faut-il proposer la prochaine activité ? Seulement si la fiche (projet, sinon affaire) est vivante
 * et qu'il n'y reste plus rien à faire : ni autre activité non faite, ni tâche de projet non faite (`tachesRestantes`).
 * Une activité rattachée seulement à une personne ou une organisation ne propose rien.
 */
export function doitProposerProchaineActivite(activite, activites, { ficheActive = false, tachesRestantes = 0 } = {}) {
  const cle = activite?.projetId ? 'projetId' : activite?.affaireId ? 'affaireId' : null;
  if (!cle || !ficheActive || tachesRestantes > 0) return false;
  return !activitesAVenir(activites).some((a) => a.id !== activite.id && a[cle] === activite[cle]);
}

export function activitesDeAffaire(activites, affaireId) {
  return (activites || []).filter((a) => a.affaireId === affaireId);
}

/** Affaire active sans aucune activité à venir. */
export function estSansAction(affaire, activites) {
  return estAffaireActive(affaire) && !activitesDeAffaire(activitesAVenir(activites), affaire.id).length;
}

/**
 * Bloc « À faire » de l'Accueil : activités non faites (en retard, aujourd'hui), affaires sans action.
 * Les activités rattachées à une affaire perdue ou archivée sont ignorées.
 */
export function pointsCles({ activites = [], affaires = [] }, aujourdhui) {
  const vivantes = new Set(affaires.filter(estAffaireActive).map((a) => a.id));
  const garde = (a) => !a.affaireId || vivantes.has(a.affaireId);
  const ouvertes = trierActivites(activitesAVenir(activites).filter(garde));
  return {
    enRetard: ouvertes.filter((a) => estActiviteEnRetard(a, aujourdhui)),
    aujourdhui: ouvertes.filter((a) => a.date === aujourdhui),
    sansAction: affaires.filter((a) => estSansAction(a, activites)),
  };
}

// ---------------------------------------------------------------- bloc « À relancer » de l'Accueil

/** Motifs du bloc « À relancer » du plus fort au plus faible : B devis envoyé sans réponse, A affaire qui dort, C personne sans activité. */
export const MOTIFS_RELANCE = {
  B: 'Devis envoyé, sans réponse',
  A: 'Affaire sans nouvelle',
  C: 'Personne sans activité récente',
};

/** « il y a 12 jours » (jamais négatif). */
export function texteAnciennete(jours) {
  const n = Math.max(0, jours | 0);
  if (n === 0) return 'aujourd’hui';
  return `il y a ${n} jour${n > 1 ? 's' : ''}`;
}

/** Dernière date connue parmi des valeurs (Timestamp, Date, nombre ou « AAAA-MM-JJ ») : un jour « AAAA-MM-JJ » à Paris, ou null. */
function dernierJour(valeurs) {
  let meilleur = null;
  for (const v of valeurs) {
    if (v === null || v === undefined || v === '') continue;
    const j = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : jourParis(versDate(v));
    if (j && (meilleur === null || j > meilleur)) meilleur = j;
  }
  return meilleur;
}

/** Jour d'une activité déjà faite : la date où elle a été faite, sinon sa date prévue. */
const jourActiviteFaite = (a) => dernierJour([a.dateFait ?? a.date]);

/**
 * Ce qui dort et mérite une relance (bloc « À relancer » de l'Accueil, lecture seule). `aujourdhui` : « AAAA-MM-JJ ».
 * Motifs : B devis « envoyé » depuis 7 jours ou plus (ni accepté, ni refusé) ; A affaire ouverte sans mouvement depuis 7 jours ou plus et sans activité prévue ;
 * C personne d'une affaire ouverte sans aucune activité depuis 14 jours ou plus. Une affaire ou une personne n'apparaît qu'une fois (B, puis A, puis C).
 * Écartés : archivés, éléments de test, personnes opposées à la prospection. Le plus ancien d'abord.
 * `devis` : les devis lus par le module Devis (vide si le module est éteint). Renvoie des lignes
 * { cle, motif, type, id, titre, personneId, organisationId, affaireId, devisId, jours, libelle, nomPersonne } (`jours` : depuis le dernier mouvement ; `joursEnvoi` en plus pour un devis).
 */
export function aRelancer({ personnes = [], affaires = [], activites = [], devis = [] }, aujourdhui) {
  const personneDe = new Map(personnes.map((p) => [p.id, p]));
  const affaireDe = new Map(affaires.map((a) => [a.id, a]));
  const ecart = (jour) => ecartJours(jour, aujourdhui);
  const opposee = (id) => !!id && personneDe.get(id)?.oppositionProspection === true;
  const jeLaisse = (x) => !!x && !estArchivee(x) && !estTest(x);
  const nomPersonne = (id) => personneDe.get(id)?.nom ?? '';
  const lignes = [];
  const affairesVues = new Set();
  const personnesVues = new Set();

  // B : devis envoyés sans réponse
  const envoyes = devis.filter((d) => d?.statut === 'envoye' && jeLaisse(d)).map((d) => ({ d, jourEnvoi: dernierJour([d.envoyeLe ?? d.finaliseLe]) }))
    .sort((x, y) => (x.jourEnvoi ?? '9').localeCompare(y.jourEnvoi ?? '9')); // le plus ancien d'abord : s'il y a deux devis sur une affaire, c'est lui qui est montré
  for (const { d, jourEnvoi } of envoyes) {
    const affaire = d.affaireId ? affaireDe.get(d.affaireId) : null;
    if (affaire && (!estAffaireActive(affaire) || estTest(affaire))) continue;
    if (opposee(d.personneId ?? affaire?.personneId)) continue;
    if (!jourEnvoi || d.expire === true || (d.affaireId && affairesVues.has(d.affaireId))) continue; // `expire` : posé par le module Devis (un devis expiré n'est plus à relancer)
    const personneId = d.personneId ?? affaire?.personneId ?? null;
    const organisationId = d.organisationId ?? affaire?.organisationId ?? null;
    // Une relance faite depuis l'envoi repart de zéro : une activité déjà faite sur l'affaire du devis, sur sa personne ou, à défaut, son organisation ; ou un envoi noté dans Devis (`dernierContactMs`).
    const contacts = activites.filter((x) => x.fait && ((d.affaireId && x.affaireId === d.affaireId) || (personneId && x.personneId === personneId) || (!personneId && !d.affaireId && organisationId && x.organisationId === organisationId))).map(jourActiviteFaite);
    const dernier = dernierJour([jourEnvoi, ...contacts, d.dernierContactMs]);
    if (ecart(dernier) < SEUIL_DEVIS_SANS_REPONSE) continue;
    lignes.push({
      motif: 'B', type: 'devis', id: d.id, devisId: d.id, titre: d.numero ? `Devis ${d.numero}` : 'Devis',
      personneId, organisationId, affaireId: d.affaireId ?? null, lien: d.lien ?? null,
      jours: ecart(dernier), joursEnvoi: ecart(jourEnvoi), libelle: MOTIFS_RELANCE.B,
    });
    if (d.affaireId) affairesVues.add(d.affaireId);
    if (personneId) personnesVues.add(personneId);
  }

  // A : affaires ouvertes qui dorment
  const envoisParAffaire = new Map();
  for (const d of devis) if (d?.affaireId && ['envoye', 'accepte', 'refuse'].includes(d.statut)) { const j = dernierJour([d.envoyeLe]); if (j) envoisParAffaire.set(d.affaireId, [...(envoisParAffaire.get(d.affaireId) || []), j]); }
  for (const a of affaires) {
    if (!jeLaisse(a) || !estAffaireActive(a) || statutAffiche(a) !== 'ouverte' || affairesVues.has(a.id) || opposee(a.personneId)) continue;
    const siennes = activites.filter((x) => x.affaireId === a.id);
    if (siennes.some((x) => !x.fait) || (a.personneId && activites.some((x) => !x.fait && x.personneId === a.personneId))) continue; // une activité est prévue : elle est déjà dans « À faire »
    const dernier = dernierJour([a.dateEntreeEtape, ...Object.values(a.datesEtapes || {}), ...siennes.map(jourActiviteFaite), ...(envoisParAffaire.get(a.id) || []), a.creeLe]);
    if (!dernier || ecart(dernier) < SEUIL_AFFAIRE_QUI_DORT) continue;
    lignes.push({
      motif: 'A', type: 'affaire', id: a.id, titre: a.titre, personneId: a.personneId ?? null, organisationId: a.organisationId ?? null,
      affaireId: a.id, devisId: null, jours: ecart(dernier), libelle: MOTIFS_RELANCE.A,
    });
    affairesVues.add(a.id);
    if (a.personneId) personnesVues.add(a.personneId);
  }

  // C : personnes d'une affaire ouverte, sans activité depuis longtemps
  const affairesOuvertes = affaires.filter((a) => jeLaisse(a) && estAffaireActive(a) && statutAffiche(a) === 'ouverte');
  for (const p of personnes) {
    if (!jeLaisse(p) || p.oppositionProspection === true || personnesVues.has(p.id)) continue;
    const sesAffaires = affairesOuvertes.filter((a) => a.personneId === p.id);
    if (!sesAffaires.length) continue;
    const ids = new Set(sesAffaires.map((a) => a.id));
    const siennes = activites.filter((x) => x.personneId === p.id || (x.affaireId && ids.has(x.affaireId)));
    if (siennes.some((x) => !x.fait)) continue;
    const dernier = dernierJour([...siennes.map(jourActiviteFaite), p.creeLe]);
    if (!dernier || ecart(dernier) < SEUIL_PERSONNE_SANS_ACTIVITE) continue;
    lignes.push({
      motif: 'C', type: 'personne', id: p.id, titre: p.nom, personneId: p.id, organisationId: p.organisationId ?? null,
      affaireId: null, devisId: null, jours: ecart(dernier), libelle: MOTIFS_RELANCE.C,
    });
  }

  return lignes
    .map((l) => ({ ...l, cle: `${l.type}/${l.id}`, nomPersonne: nomPersonne(l.personneId) }))
    .sort((x, y) => y.jours - x.jours || x.cle.localeCompare(y.cle));
}

/** Adresse LinkedIn sûre : seulement en https, sur le site linkedin.com (avec ou sans « www. »), sans identifiant ni mot de passe dans l'adresse, sinon null. */
export function lienLinkedinStrict(url) {
  try {
    const u = new URL(String(url ?? '').trim());
    if (u.protocol !== 'https:' || !['www.linkedin.com', 'linkedin.com'].includes(u.hostname) || u.username || u.password || u.port) return null;
    return u.href;
  } catch { return null; }
}

/** Objet du courriel d'une relance (ouvre seulement le brouillon : aucun corps, rien ne part). */
export function sujetRelance(ligne) {
  const texte = sujetBrut(ligne);
  return nettoyerEspaces(typeof texte.toWellFormed === 'function' ? texte.toWellFormed() : texte); // un titre coupé au milieu d'un emoji ne fait pas planter encodeURIComponent ; pas de retour à la ligne dans l'objet
}
function sujetBrut(ligne) {
  return ligne.motif === 'B' ? `Votre devis ${ligne.titre.replace(/^Devis\s+/, '')}`.trim() : ligne.motif === 'A' ? ligne.titre : 'Prendre de vos nouvelles';
}

/**
 * Liens utiles d'une ligne de « À relancer », le canal le plus pertinent d'abord (LinkedIn si le dernier échange était sur LinkedIn, sinon e-mail) :
 * [{ id: 'linkedin' | 'email' | 'appeler' | 'devis', libelle, href, externe }]. Un lien sans donnée valide n'existe pas (jamais de lien cassé).
 */
export function liensUtilesRelance(ligne, personne = null, activites = []) {
  const liens = [];
  const li = lienLinkedinStrict(personne?.linkedin);
  if (li) liens.push({ id: 'linkedin', libelle: 'Ouvrir LinkedIn', href: li, externe: true });
  for (const e of personne?.emails || []) {
    const m = lienEmail(e?.valeur);
    if (m) { liens.push({ id: 'email', libelle: 'E-mail', href: `${m}?subject=${encodeURIComponent(sujetRelance(ligne))}`, externe: false }); break; }
  }
  for (const t of personne?.telephones || []) {
    const m = lienTel(t?.valeur);
    if (m) { liens.push({ id: 'appeler', libelle: 'Appeler', href: m, externe: false }); break; }
  }
  if (ligne.type === 'devis' && /^devis\/(voir|editeur)\/[\w-]+$/.test(ligne.lien ?? '')) liens.push({ id: 'devis', libelle: 'Ouvrir le devis', href: `#/${ligne.lien}`, externe: false }); // la route vient du module Devis, avec chaque devis
  const lies = activites.filter((x) => x.fait && ((ligne.personneId && x.personneId === ligne.personneId) || (ligne.affaireId && x.affaireId === ligne.affaireId)));
  const dernier = lies.sort((x, y) => (jourActiviteFaite(y) ?? '').localeCompare(jourActiviteFaite(x) ?? ''))[0];
  const prioritaire = dernier?.type === 'linkedin' ? 'linkedin' : 'email';
  return liens.sort((x, y) => (y.id === prioritaire) - (x.id === prioritaire));
}

/**
 * Brouillon de relance (modèle de texte, sans IA), à relire et copier : vouvoiement par défaut.
 * `ligne` vient de `aRelancer`, `prenom` : celui de la personne (vide = « Bonjour, »), `signature` : le nom de celui qui écrit.
 */
export function brouillonRelance(ligne, { prenom = '', signature = '' } = {}) {
  const bonjour = nettoyerEspaces(prenom) ? `Bonjour ${nettoyerEspaces(prenom)},` : 'Bonjour,';
  const fin = `\n\nBien cordialement,\n${nettoyerEspaces(signature)}`.replace(/\n$/, '');
  if (ligne.motif === 'B') {
    return `${bonjour}\n\nJe me permets de revenir vers vous au sujet du devis que je vous ai envoyé${(ligne.joursEnvoi ?? 0) > 0 ? ` il y a ${ligne.joursEnvoi} jour${ligne.joursEnvoi > 1 ? 's' : ''}` : ''}. Avez-vous pu en prendre connaissance ? Je reste disponible pour répondre à vos questions ou ajuster la proposition si besoin.${fin}`;
  }
  if (ligne.motif === 'A') {
    return `${bonjour}\n\nJe reviens vers vous au sujet de « ${ligne.titre} ». Où en est votre réflexion ? Si vous avez des questions ou si le calendrier a changé, dites-le-moi : nous pourrons en reparler à votre convenance.${fin}`;
  }
  return `${bonjour}\n\nCela fait un moment que nous n’avons pas échangé. Je voulais prendre de vos nouvelles et savoir si votre projet avance. Souhaitez-vous que nous fassions un point rapide ?${fin}`;
}

/** Activité « email » déjà faite, créée par « J'ai relancé » : la ligne sort du bloc, le journal garde la trace. */
export function planRelanceFaite(ligne, ctx, { test = false } = {}) {
  const id = ctx.nouvelId(C.activites);
  const liens = { personneId: ligne.personneId ?? null, organisationId: ligne.organisationId ?? null, affaireId: ligne.affaireId ?? null };
  const base = nouvelleActivite({ type: 'email', titre: `Relance : ${ligne.titre}`, date: ctx.aujourdhui ?? aujourdhuiParis(ctx.maintenant), ...liens, ...(test ? { test: true } : {}) }, ctx);
  const faite = { ...base, fait: true, dateFait: ctx.maintenant };
  return {
    id,
    ecritures: [
      ecritureCreer(C.activites, id, faite, { horodater: ['creeLe'] }),
      ...evenements([evenement('activite_faite', `${libelleTypeActivite('email')} fait : ${faite.titre}`, liens, ctx)], ctx),
    ],
  };
}

/** Bloc « À faire » d'une fiche : ses activités non faites, les plus proches d'abord. */
export function pointsClesFiche(activites, aujourdhui) {
  return trierActivites(activitesAVenir(activites)).map((a) => ({
    ...a,
    etat: estActiviteEnRetard(a, aujourdhui) ? 'retard' : a.date === aujourdhui ? 'aujourdhui' : 'avenir',
  }));
}

// ---------------------------------------------------------------- notes et historique

export function validerNote(texte) {
  return nettoyerEspaces(texte) ? {} : { texte: 'La note est vide.' };
}

export function nouvelleNote(texte, liens, ctx) {
  return {
    texte: String(texte ?? '').trim(),
    personneId: liens?.personneId ?? null,
    organisationId: liens?.organisationId ?? null,
    affaireId: liens?.affaireId ?? null,
    // Une note de projet porte aussi son projet (le champ n'existe que sur ces notes : les autres restent comme avant).
    ...(liens?.projetId ? { projetId: liens.projetId } : {}),
    auteur: ctx.auteur ?? '',
    ...(liens?.test === true ? { test: true } : {}),
  };
}

/** Textes d'invitation (grisés) de la note épinglée de départ, tant qu'elle est vide (I5). */
export const INVITATION_NOTE_AFFAIRE = 'Cette affaire concerne… (le besoin du client, ce qu’on lui propose, où on en est)';
export const INVITATION_NOTE_PROJET = 'Ce projet concerne… (ce qu’on construit, pour qui, où on en est)';

/** Une note sans texte : la note épinglée de départ d'une affaire ou d'un projet tant qu'on n'y a rien écrit (I5). */
export const estNoteVide = (n) => !nettoyerEspaces(n?.texte);

/**
 * La note appartient-elle à la fiche ouverte (`lien` : { affaireId } ou { projetId }) ? Une note de projet porte aussi l'affaire du projet :
 * sur la fiche affaire, elle n'est pas « à elle ». Sur une personne ou une organisation, aucune note n'est « à elle » au sens de I5.
 */
export function estNoteDeLaFiche(n, lien = {}) {
  if (lien?.projetId) return n.projetId === lien.projetId;
  if (lien?.affaireId) return n.affaireId === lien.affaireId && !n.projetId;
  return false;
}

/**
 * Notes épinglées d'une fiche, les plus récentes d'abord. Une note vide (note de départ, I5) n'apparaît que sur SA fiche (`lien`), jamais sur la personne,
 * l'organisation ou le projet lié. (Le doublon « note de l'affaire / sa copie dans le projet » est retiré avant, par `sansCopiesDeNote`.)
 */
export function notesEpinglees(notes, lien = null) {
  return notes.filter((n) => n.epinglee && (!estNoteVide(n) || estNoteDeLaFiche(n, lien)))
    .sort((a, b) => (versDate(b.creeLe)?.getTime() ?? 0) - (versDate(a.creeLe)?.getTime() ?? 0));
}

/**
 * Note épinglée de départ, créée vide avec chaque nouvelle affaire ou chaque nouveau projet (I5, remplace l'ancien champ « description ») : même collection,
 * mêmes liens et même moteur d'écriture que les autres notes. `texte` : celui de l'affaire quand un projet est créé depuis elle (copie), sinon vide.
 */
export function ecritureNoteDeDepart(liens, ctx, texte = '', { copieDeNoteId = null } = {}) {
  return ecritureCreer(C.notes, ctx.nouvelId(C.notes), {
    ...nouvelleNote(texte, liens, ctx), epinglee: true,
    // Copie de la note de l'affaire (projet créé depuis elle) : on garde l'identifiant de l'originale, pour ne pas afficher les deux en double.
    ...(copieDeNoteId ? { copieDeNoteId } : {}),
  }, { horodater: ['creeLe', 'modifieLe'] });
}

/** Note à copier dans la note de départ d'un projet créé depuis une affaire : la note épinglée de l'affaire (la plus ANCIENNE qui a un texte), sinon null. */
export function noteEpingleeAffaire(notesAffaire = [], affaireId) {
  return notesEpinglees(notesAffaire, { affaireId }).filter((x) => estNoteDeLaFiche(x, { affaireId }) && !estNoteVide(x)).at(-1) ?? null;
}
export function texteNoteEpingleeAffaire(notesAffaire = [], affaireId) {
  const n = noteEpingleeAffaire(notesAffaire, affaireId);
  return n ? String(n.texte).trim() : '';
}

/**
 * Notes d'une fiche sans le doublon visible (I5) : la note épinglée d'un projet créé depuis une affaire est une COPIE de celle de l'affaire (`copieDeNoteId`).
 * Tant que la copie et l'originale sont épinglées et ont le même texte, une seule s'affiche (Notes épinglées et Historique) : celle de la fiche ouverte (`lien`),
 * sinon l'originale. Deux vraies notes au même texte (sans lien de copie) restent toutes les deux.
 */
export function sansCopiesDeNote(notes = [], lien = null) {
  const parId = new Map(notes.map((n) => [n.id, n]));
  const masquees = new Set();
  for (const copie of notes) {
    const originale = copie.copieDeNoteId ? parId.get(copie.copieDeNoteId) : null;
    if (!originale || !copie.epinglee || !originale.epinglee || estNoteVide(copie) || String(copie.texte).trim() !== String(originale.texte).trim()) continue;
    masquees.add(estNoteDeLaFiche(copie, lien) && !estNoteDeLaFiche(originale, lien) ? originale.id : copie.id);
  }
  return notes.filter((n) => !masquees.has(n.id));
}

/** Mention du canal à la suite de l'auteur dans le fil : « · via MCP » pour ce qu'un agent a créé par le serveur MCP, sinon rien. */
export function mentionCanal(element) {
  return element?.via === 'mcp' ? ' · via MCP' : '';
}

export const FILTRES_HISTORIQUE = [
  { id: 'tous', libelle: 'Tous' },
  { id: 'activites', libelle: 'Activités' },
  { id: 'notes', libelle: 'Notes' },
  { id: 'documents', libelle: 'Documents' },
  { id: 'affaires', libelle: 'Affaires' },
  { id: 'evenements', libelle: 'Événements' },
];

const TYPES_EVENEMENT_AFFAIRE = new Set([
  'affaire_creee', 'etape_changee', 'affaire_gagnee', 'affaire_perdue', 'affaire_en_pause' /* anciens événements, encore affichés */, 'affaire_rouverte', 'encaissement',
]);

/** Types cochables dans la fenêtre « Filtres » de l'historique (« Tous » n'est pas une case : rien de coché = tout). */
export const TYPES_FILTRE_HISTORIQUE = FILTRES_HISTORIQUE.filter((f) => f.id !== 'tous');

/** Une entrée du fil correspond-elle à ce type de filtre ? */
function entreeDuType(e, type) {
  if (type === 'activites') return e.genre === 'activite';
  if (type === 'notes') return e.genre === 'note';
  if (type === 'documents') return e.genre === 'evenement' && e.element.type === 'document';
  if (type === 'affaires') return e.genre === 'evenement' && TYPES_EVENEMENT_AFFAIRE.has(e.element.type);
  if (type === 'evenements') return e.genre === 'evenement' && e.element.type !== 'document' && !TYPES_EVENEMENT_AFFAIRE.has(e.element.type);
  return false;
}

/** Types de filtre valides, dans l'ordre de la fenêtre. Accepte un tableau ou une chaîne (« tous » ou un type) ; inconnu, vide ou « tous » = []. */
export function typesHistoriqueValides(filtre) {
  const liste = Array.isArray(filtre) ? filtre : [filtre];
  return TYPES_FILTRE_HISTORIQUE.map((f) => f.id).filter((id) => liste.includes(id));
}

/**
 * Fil d'historique : activités faites, notes et événements, du plus récent au plus ancien.
 * `filtre` : une chaîne (« tous », « notes »…) ou un tableau de types (logique OU : au moins un type coché) ; [], undefined et « tous » = tout.
 */
export function entreesHistorique({ activites = [], notes = [], evenements = [] }, filtre = 'tous') {
  const types = typesHistoriqueValides(filtre);
  const entrees = [
    ...activites.filter((a) => a.fait).map((a) => ({ genre: 'activite', date: versDate(a.dateFait) ?? versDate(a.date), element: a })),
    // Une note vide (note épinglée de départ pas encore écrite, I5) n'est pas une entrée de l'historique (ni à l'écran, ni dans la lecture du serveur MCP).
    ...notes.filter((n) => !estNoteVide(n)).map((n) => ({ genre: 'note', date: versDate(n.creeLe), element: n })),
    ...evenements.map((e) => ({ genre: 'evenement', date: versDate(e.date), element: e })),
  ];
  const gardees = types.length ? entrees.filter((e) => types.some((t) => entreeDuType(e, t))) : entrees;
  gardees.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  return gardees.slice(0, MAX_HISTORIQUE);
}

export function evenementCreation(type, texte, liens, ctx) {
  return evenement(type, texte, liens, ctx);
}

export function evenementEmailEnvoye(personne, ctx) {
  return evenement('email_envoye', `Email envoyé à ${personne.nom}`, { personneId: personne.id, organisationId: personne.organisationId }, ctx);
}

// ---------------------------------------------------------------- objectifs mensuels

function dansLeMois(valeur, mois) {
  return !!valeur && moisParis(valeur) === mois;
}

/**
 * Chaque calcul reçoit `donnees` ({ personnes, affaires, activites, projets, config }), un mois "AAAA-MM" et l'objectif (pour ses paramètres).
 *  - `explication` : texte en lecture seule qui dit comment l'indicateur est calculé (Réglages, un par indicateur) ;
 *  - `exige` : option du CRM dont dépend l'indicateur (`suiviPaiements` : factures des projets) ; sans elle, il n'est pas proposé ;
 *  - `etape: true` : l'indicateur porte le choix d'une étape (champ `etapeId` de l'objectif).
 */
const euros = (n) => Number(n) || 0;
const etapeDeLObjectif = (objectif) => objectif?.etapeId ?? null;
const avantDebut = (mois, config) => !!config?.debutActivite && mois < config.debutActivite;

export const CALCULS = {
  nouveaux_contacts: {
    libelle: 'Nouveaux contacts',
    unite: '',
    explication: 'Nombre de personnes créées dans ton espace pendant le mois.',
    calculer: ({ personnes = [] }, mois) => sansTests(personnes).filter((p) => dansLeMois(p.creeLe, mois)).length,
  },
  rdv_tenus: {
    libelle: 'Rendez vous tenus',
    unite: '',
    explication: 'Nombre d’activités de type « Rendez vous » cochées comme faites pendant le mois (selon la date où on les coche).',
    calculer: ({ activites = [] }, mois) => sansTests(activites).filter((a) => a.type === 'rendez_vous' && a.fait && dansLeMois(a.dateFait, mois)).length,
  },
  passages_etape: {
    libelle: 'Passages à l’étape',
    unite: '',
    etape: true,
    explication: 'Nombre d’affaires qui sont entrées dans l’étape choisie pendant le mois (date du premier passage dans cette étape). Si l’étape est désactivée, l’objectif l’est aussi.',
    calculer: ({ affaires = [] }, mois, objectif) => {
      const etape = etapeDeLObjectif(objectif);
      return etape ? sansTests(affaires).filter((a) => dansLeMois(a.datesEtapes?.[etape], mois)).length : 0;
    },
  },
  ca_signe: {
    libelle: 'Chiffre d’affaires signé',
    unite: '€',
    explication: 'Total du contrat (montant de l’affaire) compté une seule fois, le mois où l’affaire passe à l’étape « vente gagnée ». Une affaire gagnée puis perdue ou rouverte n’est plus comptée ; une affaire sans montant ne compte pas ; avant le début d’activité, rien n’est compté.',
    calculer: ({ affaires = [], config }, mois) => {
      if (avantDebut(mois, config)) return 0;
      const gagnee = configDe(config).roleGagnee;
      return sansTests(affaires).filter((a) => a.etape === gagnee && a.statut === 'gagnee' && dansLeMois(a.datesEtapes?.[gagnee], mois)).reduce((t, a) => t + euros(montantAffaire(a)), 0);
    },
  },
  ca_facture: {
    libelle: 'Chiffre d’affaires facturé',
    unite: '€',
    exige: 'suiviPaiements',
    explication: 'Total des factures des projets qui ne sont pas abandonnées (à payer ou payées), compté le mois de leur date d’envoi.',
    calculer: ({ projets = [] }, mois) => sansTests(projets).reduce(
      (s, p) => s + (Array.isArray(p.factures) ? p.factures : []).filter((f) => f.statut !== 'abandonnee' && String(f.dateEnvoi || '').slice(0, 7) === mois)
        .reduce((t, f) => t + euros(f.montant), 0),
      0,
    ),
  },
  ca_encaisse: {
    libelle: "Chiffre d'affaires encaissé",
    unite: '€',
    exige: 'suiviPaiements',
    explication: 'Total des factures des projets marquées payées, compté le mois du paiement. Les factures abandonnées et celles à payer ne comptent pas.',
    // Les factures PAYÉES des projets (jamais les abandonnées ni les à payer) et, pour l'historique, les anciens encaissements saisis sur les affaires avant la 2.2.
    calculer: ({ affaires = [], projets = [] }, mois) => sansTests(affaires).reduce(
      (s, a) => s + (a.encaissements || []).filter((e) => dansLeMois(e.date, mois)).reduce((t, e) => t + euros(e.montant), 0),
      0,
    ) + sansTests(projets).reduce(
      (s, p) => s + (Array.isArray(p.factures) ? p.factures : []).filter((f) => f.statut === 'payee' && String(f.datePaiement || '').slice(0, 7) === mois)
        .reduce((t, f) => t + euros(f.montant), 0),
      0,
    ),
  },
  // Ancien indicateur de Jérôme (« Propositions envoyées ») : conservé pour son historique, il compte les passages à l'étape `proposition_envoyee`.
  propositions_envoyees: {
    libelle: 'Propositions envoyées',
    unite: '',
    heritage: true,
    explication: 'Nombre d’affaires entrées dans l’étape « Proposition envoyée » pendant le mois (indicateur historique : « Passages à l’étape » le remplace).',
    calculer: ({ affaires = [] }, mois) => sansTests(affaires).filter((a) => dansLeMois(a.datesEtapes?.proposition_envoyee, mois)).length,
  },
};

/** Libellé d'un objectif : celui qu'on lui a donné, sauf « Passages à l'étape » qui suit le nom actuel de l'étape choisie. */
export function libelleObjectif(objectif, config) {
  if (objectif?.calcul === 'passages_etape') return `Passages à l’étape : ${libelleEtape(etapeDeLObjectif(objectif), config) || '…'}`;
  return objectif?.libelle ?? '';
}

/** Un objectif calculé est-il utilisable ? Faux si l'option dont il dépend est éteinte ou si l'étape choisie est désactivée. */
export function objectifDisponible(objectif, config) {
  if (!objectif || objectif.type === 'manuel') return true;
  const c = CALCULS[objectif.calcul];
  if (!c) return false;
  if (c.exige && configDe(config).options[c.exige] !== true) return false;
  if (c.etape && !etapeActive(etapeDeLObjectif(objectif), config)) return false;
  return true;
}

/** Indicateurs calculés qu'on peut ajouter : ceux dont l'option est allumée, sans l'historique ; chaque indicateur une fois (sauf « passages à l'étape », une fois par étape). */
export function calculsProposables(config, objectifs = []) {
  return Object.entries(CALCULS).filter(([id, c]) => !c.heritage && (!c.exige || configDe(config).options[c.exige] === true)
    && (c.etape || !objectifs.some((o) => o.calcul === id))).map(([id, c]) => ({ id, libelle: c.libelle, unite: c.unite, explication: c.explication, etape: !!c.etape }));
}

/** Objectifs de départ d'un nouvel espace : nouveaux contacts, rendez-vous tenus, passages à une étape (la troisième étape active par défaut). Les chiffres d'affaires s'ajoutent au choix. */
export function objectifsDepart(config) {
  const etape = etapesActives(config)[2]?.id ?? etapesActives(config).at(-1)?.id ?? null;
  return [
    { id: 'nouveaux_contacts', libelle: 'Nouveaux contacts', type: 'calcule', calcul: 'nouveaux_contacts', cible: 5, unite: '', couleur: '#b98ee0', ordre: 1, actif: true },
    { id: 'rdv_tenus', libelle: 'Rendez vous tenus', type: 'calcule', calcul: 'rdv_tenus', cible: 2, unite: '', couleur: '#ecbc06', ordre: 2, actif: true },
    { id: 'passages_etape', libelle: 'Passages à l’étape', type: 'calcule', calcul: 'passages_etape', etapeId: etape, cible: 2, unite: '', couleur: '#fd6455', ordre: 3, actif: true },
  ];
}

/** Objectifs de Jérôme (déjà enregistrés dans sa base : cette liste ne sert qu'à recréer sa base à zéro). « Flyers » est à lui seul. */
export const OBJECTIFS_JEROME = [
  { id: 'nouveaux_contacts', libelle: 'Nouveaux contacts', type: 'calcule', calcul: 'nouveaux_contacts', cible: 10, unite: '', couleur: '#b98ee0', ordre: 2, actif: true },
  { id: 'rdv_tenus', libelle: 'Rendez vous tenus', type: 'calcule', calcul: 'rdv_tenus', cible: 4, unite: '', couleur: '#ecbc06', ordre: 3, actif: true },
  { id: 'propositions_envoyees', libelle: 'Propositions envoyées', type: 'calcule', calcul: 'propositions_envoyees', cible: 3, unite: '', couleur: '#fd6455', ordre: 4, actif: true },
  { id: 'ca_encaisse', libelle: "Chiffre d'affaires encaissé", type: 'calcule', calcul: 'ca_encaisse', cible: 1000, unite: '€', couleur: '#3fbf7f', ordre: 5, actif: true },
  { id: 'flyers', libelle: 'Flyers distribués', type: 'manuel', calcul: null, cible: 100, unite: '', couleur: '#ffe56c', ordre: 6, actif: true },
];

export function idSaisie(objectifId, mois) {
  return `${objectifId}_${mois}`;
}

export function valeurObjectif(objectif, { donnees = {}, saisies = [], mois }) {
  if (objectif.type === 'manuel') {
    const s = saisies.find((x) => x.objectifId === objectif.id && x.mois === mois);
    return Number(s?.valeur) || 0;
  }
  const c = CALCULS[objectif.calcul];
  return c ? c.calculer(donnees, mois, objectif) : 0;
}

export function progression(valeur, cible) {
  const c = Number(cible) || 0;
  if (c <= 0) return valeur > 0 ? 100 : 0;
  return Math.round((Number(valeur) / c) * 100);
}

/** Objectifs qui viennent de franchir 100 % (sous puis au dessus) entre deux relevés. */
export function objectifsFranchis(avant, apres, objectifs) {
  return objectifs.filter((o) => {
    if (!(o.id in avant) || !(o.id in apres)) return false;
    return progression(avant[o.id], o.cible) < 100 && progression(apres[o.id], o.cible) >= 100;
  });
}

export function objectifsActifsTries(objectifs, config) {
  return [...(objectifs || [])].filter((o) => o.actif !== false && (config === undefined || objectifDisponible(o, config))).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
}

// ---------------------------------------------------------------- statistiques et graphique

/** Affaires par étape active, dans l'ordre des étapes (une étape vide compte zéro). */
export function compterParEtape(affaires, config) {
  return etapesActives(config).map((e) => ({ ...e, nombre: sansTests(affaires).filter((a) => a.etape === e.id).length }));
}

/**
 * Mois du graphique du chiffre d'affaires : de max(début d'activité, mois courant - (n-1)) au mois courant.
 * Aucun mois antérieur au début d'activité n'apparaît jamais ; avant le début, un seul mois (le début).
 */
export function fenetreCa(debutActivite, moisActuel, n = 6) {
  const debut = /^\d{4}-\d{2}$/.test(debutActivite || '') ? debutActivite : moisActuel;
  const fin = moisActuel < debut ? debut : moisActuel;
  const plancher = decalerMois(fin, -(n - 1));
  let depart = debut > plancher ? debut : plancher;
  const mois = [];
  while (depart <= fin) {
    mois.push(depart);
    depart = decalerMois(depart, 1);
  }
  return mois;
}

export function caParMois(affaires, moisListe, projets = []) { // chiffre d'affaires ENCAISSÉ
  return moisListe.map((mois) => ({
    mois,
    libelle: libelleMois(mois, true),
    montant: CALCULS.ca_encaisse.calculer({ affaires, projets }, mois),
  }));
}

export function totauxColonne(affaires) {
  const tests = (affaires || []).filter(estTest);
  const somme = (liste) => liste.reduce((s, a) => s + (montantAffaire(a) || 0), 0);
  return { nombre: affaires.length, montant: somme(sansTests(affaires)), nombreTests: tests.length, montantTests: somme(tests) }; // le NOMBRE compte les cartes affichées ; le MONTANT exclut les tests, qui ont leur propre total
}

/** Textes de l'en-tête d'une colonne de Kanban (Affaires et Devis) : « 14 affaires · 552,47 € » puis, s'il y a des tests, « 2 affaires [TEST] · 500 € » (l'écran pose le badge entre le nombre et le montant). mot : « affaire » (pluriel en s) ou « devis » (invariable). Jamais « 0 € », jamais « 1 affaires ». */
export function texteEnteteColonne(totaux, mot) {
  const libelle = (n) => `${n} ${n > 1 && mot !== 'devis' ? `${mot}s` : mot}`;
  const principal = totaux.montant ? `${libelle(totaux.nombre)} · ${formatEuros(totaux.montant)}` : libelle(totaux.nombre);
  const tests = totaux.nombreTests
    ? { nombre: libelle(totaux.nombreTests), montant: totaux.montantTests ? formatEuros(totaux.montantTests) : null }
    : null;
  return { principal, tests };
}

// ---------------------------------------------------------------- filtres

export const CRITERES_PERSONNES_VIDES = Object.freeze({
  recherche: '', etiquettes: [], organisations: [], sources: [], villes: [], archives: false, tests: FILTRE_TESTS_DEFAUT,
});
export const CRITERES_ORGANISATIONS_VIDES = Object.freeze({
  recherche: '', etiquettes: [], secteurs: [], villes: [], archives: false, tests: FILTRE_TESTS_DEFAUT,
});
export const CRITERES_AFFAIRES_VIDES = Object.freeze({
  recherche: '', etapes: [], statuts: [], priorites: [], offres: [], sources: [], personnes: [], organisations: [],
  enRetard: false, sansAction: false, semaine: false, archives: false, tests: FILTRE_TESTS_DEFAUT,
});

const VIDES = { personnes: CRITERES_PERSONNES_VIDES, organisations: CRITERES_ORGANISATIONS_VIDES, affaires: CRITERES_AFFAIRES_VIDES };

export function criteresComplets(liste, c = {}) {
  const base = VIDES[liste];
  const complet = {};
  for (const [cle, valeur] of Object.entries(base)) {
    complet[cle] = Array.isArray(valeur) ? [...(c[cle] || [])] : (c[cle] ?? valeur);
  }
  // Un filtre enregistré avant la suppression de la pause peut contenir « en_pause » : il se lit comme « ouverte » (sans doublon).
  if (liste === 'affaires') complet.statuts = [...new Set(complet.statuts.map((s) => (s === 'en_pause' ? 'ouverte' : s)))];
  complet.tests = modeTestsValide(complet.tests);
  return complet;
}

export function criteresActifs(liste, c) {
  const complet = criteresComplets(liste, c);
  return Object.entries(complet).some(([cle, v]) => (Array.isArray(v) ? v.length > 0 : v !== VIDES[liste][cle]));
}

const inter = (liste, valeur) => !liste.length || liste.includes(valeur);
const interAvec = (liste, valeurs) => !liste.length || (valeurs || []).some((v) => liste.includes(v));

function recherchePersonne(p, orgNom) {
  return normaliser([p.nom, orgNom, p.ville, texteAdresses(p), ...(p.emails || []).map((e) => e.valeur), ...(p.telephones || []).map((t) => t.valeur)].join(' \u0001 '));
}

function correspond(botte, recherche) {
  const q = normaliser(recherche);
  return !q || q.split(/\s+/).every((mot) => botte.includes(mot));
}

export function filtrerPersonnes(personnes, criteres, { organisations = [] } = {}) {
  const c = criteresComplets('personnes', criteres);
  const orgs = new Map(organisations.map((o) => [o.id, o]));
  return personnes.filter((p) => {
    if (c.archives ? !estArchivee(p) : estArchivee(p)) return false;
    if (!testsCorrespond(c.tests, p)) return false;
    if (!correspond(recherchePersonne(p, orgs.get(p.organisationId)?.nom), c.recherche)) return false;
    if (!interAvec(c.etiquettes, p.etiquettes)) return false;
    if (!inter(c.organisations, p.organisationId)) return false;
    if (!inter(c.sources, p.source)) return false;
    if (!villeCorrespond(c.villes, p.ville)) return false;
    return true;
  });
}

export function filtrerOrganisations(organisations, criteres) {
  const c = criteresComplets('organisations', criteres);
  return organisations.filter((o) => {
    if (c.archives ? !estArchivee(o) : estArchivee(o)) return false;
    if (!testsCorrespond(c.tests, o)) return false;
    if (!correspond(normaliser([o.nom, o.ville, o.adresse, texteAdresses(o)].join(' \u0001 ')), c.recherche)) return false;
    if (!interAvec(c.etiquettes, o.etiquettes)) return false;
    if (!inter(c.secteurs, o.secteur)) return false;
    if (!villeCorrespond(c.villes, o.ville)) return false;
    return true;
  });
}

/** contexte : { activites, personnes, organisations, aujourdhui } */
export function filtrerAffaires(affaires, criteres, { activites = [], personnes = [], organisations = [], aujourdhui } = {}) {
  const c = criteresComplets('affaires', criteres);
  const pers = new Map(personnes.map((p) => [p.id, p]));
  const orgs = new Map(organisations.map((o) => [o.id, o]));
  const dimanche = aujourdhui ? dimancheDeLaSemaine(aujourdhui) : null;
  return affaires.filter((a) => {
    if (c.archives ? !estArchivee(a) : estArchivee(a)) return false;
    if (!testsCorrespond(c.tests, a)) return false;
    const botte = normaliser([a.titre, pers.get(a.personneId)?.nom, orgs.get(a.organisationId)?.nom].join(' \u0001 '));
    if (!correspond(botte, c.recherche)) return false;
    if (!inter(c.etapes, a.etape)) return false;
    if (!inter(c.statuts, statutAffiche(a))) return false;
    if (!inter(c.priorites, a.priorite)) return false;
    if (!inter(c.offres, a.offreId)) return false;
    if (!inter(c.sources, a.source)) return false;
    if (!inter(c.personnes, a.personneId)) return false;
    if (!inter(c.organisations, a.organisationId)) return false;
    const siennes = activitesAVenir(activitesDeAffaire(activites, a.id));
    if (c.enRetard && !(aujourdhui && siennes.some((x) => estActiviteEnRetard(x, aujourdhui)))) return false;
    if (c.sansAction && !(estAffaireActive(a) && !siennes.length)) return false;
    if (c.semaine && !(dimanche && estAffaireActive(a) && siennes.some((x) => x.date <= dimanche))) return false;
    return true;
  });
}

export function pastillesFiltres(liste, criteres, { offres = [], etiquettes = [], personnes = [], organisations = [], villes = [], config } = {}) {
  const c = criteresComplets(liste, criteres);
  const p = [];
  const nomPersonne = (id) => personnes.find((x) => x.id === id)?.nom ?? id;
  const nomOrg = (id) => organisations.find((x) => x.id === id)?.nom ?? id;
  if (c.recherche) p.push({ cle: 'recherche', valeur: c.recherche, libelle: `Recherche : ${c.recherche}` });
  (c.etiquettes || []).forEach((v) => p.push({ cle: 'etiquettes', valeur: v, libelle: `Étiquette : ${libelleEtiquette(etiquettes, v)}` }));
  (c.organisations || []).forEach((v) => p.push({ cle: 'organisations', valeur: v, libelle: `Organisation : ${nomOrg(v)}` }));
  (c.sources || []).forEach((v) => p.push({ cle: 'sources', valeur: v, libelle: `Source : ${v}` }));
  (c.secteurs || []).forEach((v) => p.push({ cle: 'secteurs', valeur: v, libelle: `Secteur : ${v}` }));
  (c.villes || []).forEach((v) => p.push({ cle: 'villes', valeur: v, libelle: `Ville : ${villes.find((x) => x.cle === cleVille(v))?.libelle ?? v}` }));
  (c.etapes || []).forEach((v) => p.push({ cle: 'etapes', valeur: v, libelle: `Étape : ${libelleEtape(v, config)}` }));
  (c.statuts || []).forEach((v) => p.push({ cle: 'statuts', valeur: v, libelle: `Statut : ${libelleStatut(v)}` }));
  (c.priorites || []).forEach((v) => p.push({ cle: 'priorites', valeur: v, libelle: `Priorité : ${libellePriorite(v)}` }));
  (c.offres || []).forEach((v) => p.push({ cle: 'offres', valeur: v, libelle: `Offre : ${libelleOffre(offres, v)}` }));
  (c.personnes || []).forEach((v) => p.push({ cle: 'personnes', valeur: v, libelle: `Personne : ${nomPersonne(v)}` }));
  if (c.enRetard) p.push({ cle: 'enRetard', valeur: true, libelle: 'En retard' });
  if (c.sansAction) p.push({ cle: 'sansAction', valeur: true, libelle: 'Sans action prévue' });
  if (c.semaine) p.push({ cle: 'semaine', valeur: true, libelle: 'À relancer cette semaine' });
  if (c.tests && c.tests !== FILTRE_TESTS_DEFAUT) p.push({ cle: 'tests', valeur: c.tests, libelle: libelleFiltreTests(c.tests) });
  if (c.archives) p.push({ cle: 'archives', valeur: true, libelle: 'Archivées' });
  return p;
}

/** Retire une pastille des critères. */
export function retirerCritere(liste, criteres, cle, valeur) {
  const c = criteresComplets(liste, criteres);
  if (Array.isArray(c[cle])) c[cle] = c[cle].filter((v) => v !== valeur);
  else c[cle] = VIDES[liste][cle];
  return c;
}

// ---------------------------------------------------------------- tri des listes

export function trier(lignes, cle, sens = 'asc') {
  const s = sens === 'desc' ? -1 : 1;
  return [...lignes].sort((a, b) => {
    const va = cle(a);
    const vb = cle(b);
    const videA = va === null || va === '' || va === undefined;
    const videB = vb === null || vb === '' || vb === undefined;
    if (videA && videB) return 0;
    if (videA) return 1; // les valeurs vides toujours à la fin
    if (videB) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * s;
    return String(va).localeCompare(String(vb), 'fr') * s;
  });
}

// ---------------------------------------------------------------- intégrité des liens

export function affairesDeLaPersonne(affaires, personneId) {
  return (affaires || []).filter((a) => a.personneId === personneId);
}

export function personnesDeLOrganisation(personnes, organisationId) {
  return (personnes || []).filter((p) => p.organisationId === organisationId);
}

/** Suppression d'une organisation : refusée tant qu'elle a des personnes ou des affaires. */
export function verifierSuppressionOrganisation(organisationId, { personnes = [], affaires = [] }) {
  const np = personnesDeLOrganisation(personnes, organisationId).length;
  const na = (affaires || []).filter((a) => a.organisationId === organisationId).length;
  if (!np && !na) return { ok: true, personnes: 0, affaires: 0, raison: '' };
  const morceaux = [];
  if (np) morceaux.push(`${np} personne${np > 1 ? 's' : ''}`);
  if (na) morceaux.push(`${na} affaire${na > 1 ? 's' : ''}`);
  return {
    ok: false,
    personnes: np,
    affaires: na,
    raison: `Cette organisation a encore ${morceaux.join(' et ')}. Archive-la, ou détache d'abord ses personnes et ses affaires.`,
  };
}

/**
 * Suppression d'une personne. choix : "affaires" (supprime aussi ses affaires et leurs activités, notes
 * et événements) ou "conserver" (les affaires restent, rattachées à leur organisation seule).
 * Renvoie ce que donnees.js doit faire : { supprimerAffaires, detacherAffaires }.
 */
export function planSuppressionPersonne(personneId, affaires, choix) {
  const siennes = affairesDeLaPersonne(affaires, personneId);
  if (!siennes.length) return { supprimerAffaires: [], detacherAffaires: [] };
  if (choix === 'affaires') return { supprimerAffaires: siennes.map((a) => a.id), detacherAffaires: [] };
  if (choix === 'conserver') return { supprimerAffaires: [], detacherAffaires: siennes.map((a) => a.id) };
  throw new Error('Choisis ce que deviennent ses affaires.');
}

/** Confirmation de suppression définitive : le nom tapé est comparé sans accents ni casse. */
export function confirmationValide(saisie, nom) {
  const n = normaliserNom(nom);
  return n !== '' && normaliserNom(saisie) === n;
}

// ---------------------------------------------------------------- enchaînements d'écriture (écran ET serveur MCP)
//
// Chaque « plan » calcule, sans rien écrire, la liste des écritures d'une action (documents créés, champs changés, documents supprimés,
// événements du fil). L'écran (donnees.js) et le serveur MCP (functions/) exécutent EXACTEMENT les mêmes plans : une règle ne s'écrit
// qu'ici. Les lectures (liens à supprimer, étape actuelle…) restent à la charge de l'appelant, qui passe ce qu'il a lu.
// Une écriture : { type: 'creer' | 'modifier' | 'supprimer', collection, id, donnees | patch, horodater?: [champs], signer?: [champs] }.
// `horodater` : champs qui reçoivent l'heure du serveur ; `signer` : champs qui reçoivent l'acteur (e-mail à l'écran, nom du jeton côté MCP).
// ctx : le contexte habituel + `nouvelId(collection)` (identifiant frais) ; `proprietaire` (facultatif) remplace `auteur` comme propriétaire d'une fiche créée.

export const COLLECTIONS_PLAN = {
  personnes: 'crm_personnes',
  organisations: 'crm_organisations',
  affaires: 'crm_affaires',
  activites: 'crm_activites',
  notes: 'crm_notes',
  evenements: 'crm_evenements',
  // Module Projets (cadrage-projets.md) : mêmes plans, mêmes règles d'écriture, un seul code pour l'écran et le serveur MCP.
  projets: 'projets_projets',
  projetsTaches: 'projets_taches',
  projetsModeles: 'projets_modeles',
};
const C = COLLECTIONS_PLAN;
export const MARQUES_CREATION = { horodater: ['creeLe', 'modifieLe'], signer: ['creePar', 'modifiePar'] };
export const MARQUES_MODIFICATION = { horodater: ['modifieLe'], signer: ['modifiePar'] };

export const ecritureCreer = (collection, id, donnees, marques = {}) => ({ type: 'creer', collection, id, donnees, ...marques });
export const ecritureModifier = (collection, id, patch, marques = {}) => ({ type: 'modifier', collection, id, patch, ...marques });
export const ecritureSupprimer = (collection, id) => ({ type: 'supprimer', collection, id });
/** Écritures de création des événements du fil (un identifiant frais par événement). */
export const evenements = (liste, ctx) => (liste || []).map((e) => ecritureCreer(C.evenements, ctx.nouvelId(C.evenements), e));
export const modifierSiPatch = (collection, id, patch, marques) => (Object.keys(patch || {}).length ? [ecritureModifier(collection, id, patch, marques)] : []);

/**
 * Projets gardés quand une fiche du CRM disparaît : le projet reste, seul le lien vers la fiche supprimée est vidé
 * (cadrage-projets.md 6.3). Une seule écriture par projet, même si deux liens tombent en même temps.
 * `projets` : [{ id, affaireId, personneId, organisationId }] lus par l'appelant.
 */
function detacherProjets(projets, { affaireIds = new Set(), personneId = null, organisationId = null }) {
  const uniques = [...new Map((projets || []).map((p) => [p.id, p])).values()];
  return uniques.flatMap((p) => {
    const patch = {};
    if (p.affaireId && affaireIds.has(p.affaireId)) patch.affaireId = null;
    if (personneId && p.personneId === personneId) patch.personneId = null;
    if (organisationId && p.organisationId === organisationId) patch.organisationId = null;
    return modifierSiPatch(C.projets, p.id, patch, MARQUES_MODIFICATION);
  });
}

/** Un élément du fil qui appartient à un projet (`projetId`) n'est jamais supprimé avec une fiche du CRM : on vide seulement ses liens. */
function liensVides(lien, { affaireIds = new Set(), personneId = null, organisationId = null }) {
  const patch = {};
  if (lien.affaireId && affaireIds.has(lien.affaireId)) patch.affaireId = null;
  if (personneId && lien.personneId === personneId) patch.personneId = null;
  if (organisationId && lien.organisationId === organisationId) patch.organisationId = null;
  return patch;
}

// ---- personnes

export function planCreerPersonne(valeurs, ctx) {
  const id = ctx.nouvelId(C.personnes);
  return {
    id,
    ecritures: [
      ecritureCreer(C.personnes, id, nouvellePersonne(valeurs, ctx), MARQUES_CREATION),
      ...evenements([evenementCreation('personne_creee', `Personne créée : ${nettoyerEspaces(valeurs.nom)}`, { personneId: id, organisationId: valeurs.organisationId || null }, ctx)], ctx),
    ],
  };
}

export const planMajPersonne = (id, patch) => ({ ecritures: modifierSiPatch(C.personnes, id, patch, MARQUES_MODIFICATION) });

export function planEmailEnvoye(personne, ctx) {
  return { ecritures: evenements([evenementEmailEnvoye(personne, ctx)], ctx) };
}

export function planOppositionPersonne(personne, coche, ctx) {
  const liens = { personneId: personne.id, organisationId: personne.organisationId ?? null };
  return {
    ecritures: [
      ecritureModifier(C.personnes, personne.id, marquerOpposition(coche, ctx), MARQUES_MODIFICATION),
      ...(coche ? evenements([evenementCreation('opposition', 'Opposition à la prospection enregistrée', liens, ctx)], ctx) : []),
    ],
  };
}

/**
 * Suppression définitive d'une personne (voir planSuppressionPersonne pour `choix`). `liens` : les activités, notes et événements
 * lus par l'appelant qui portent un lien vers la personne OU vers l'une de ses affaires : [{ collection, id, personneId, affaireId, projetId }].
 * `projets` : les projets liés à la personne ou à l'une de ses affaires : ils sont gardés, leur lien est vidé.
 * D'abord les détachements, puis les suppressions (affaires supprimées avec leur fil, fil de la personne, la personne).
 */
export function planSupprimerPersonne({ personneId, choix, affaires, liens = [], projets = [] }) {
  const plan = planSuppressionPersonne(personneId, affaires, choix);
  const supprimees = new Set(plan.supprimerAffaires);
  const gardees = new Set(plan.detacherAffaires);
  const uniques = [...new Map(liens.map((l) => [`${l.collection}/${l.id}`, l])).values()];
  const detachements = [];
  const suppressions = [];
  for (const aid of gardees) detachements.push(ecritureModifier(C.affaires, aid, { personneId: null }, MARQUES_MODIFICATION));
  detachements.push(...detacherProjets(projets, { affaireIds: supprimees, personneId }));
  for (const l of uniques) {
    if (l.projetId) { // fil d'un projet : gardé, ses liens vers ce qui disparaît sont vidés
      detachements.push(...modifierSiPatch(l.collection, l.id, liensVides(l, { affaireIds: supprimees, personneId })));
    } else if (supprimees.has(l.affaireId)) suppressions.push(ecritureSupprimer(l.collection, l.id)); // fil d'une affaire supprimée
    else if (l.personneId === personneId && l.affaireId) detachements.push(ecritureModifier(l.collection, l.id, { personneId: null })); // fil d'une affaire qui reste (même réattribuée à quelqu'un d'autre) : gardé
    else if (l.personneId === personneId) suppressions.push(ecritureSupprimer(l.collection, l.id)); // fil de la personne seule
  }
  for (const aid of supprimees) suppressions.push(ecritureSupprimer(C.affaires, aid));
  suppressions.push(ecritureSupprimer(C.personnes, personneId));
  return { ...plan, ecritures: [...detachements, ...suppressions] };
}

// ---- organisations

export function planCreerOrganisation(valeurs, ctx) {
  const id = ctx.nouvelId(C.organisations);
  return {
    id,
    ecritures: [
      ecritureCreer(C.organisations, id, nouvelleOrganisation(valeurs, ctx), MARQUES_CREATION),
      ...evenements([evenementCreation('organisation_creee', `Organisation créée : ${nettoyerEspaces(valeurs.nom)}`, { organisationId: id }, ctx)], ctx),
    ],
  };
}

export const planMajOrganisation = (id, patch) => ({ ecritures: modifierSiPatch(C.organisations, id, patch, MARQUES_MODIFICATION) });

/** Refus (`refus` = message) tant que l'organisation a des personnes ou des affaires. `liens` : documents portant son organisationId ; `projets` : projets gardés, leur lien est vidé. */
export function planSupprimerOrganisation({ organisationId, personnes, affaires, liens = [], projets = [] }) {
  const verif = verifierSuppressionOrganisation(organisationId, { personnes, affaires });
  if (!verif.ok) return { refus: verif.raison, ecritures: [] };
  const siens = [...new Map(liens.filter((l) => l.organisationId === organisationId).map((l) => [`${l.collection}/${l.id}`, l])).values()]; // un document trouvé par deux requêtes n'est traité qu'une fois
  const detachements = [
    ...detacherProjets(projets, { organisationId }),
    ...siens.filter((l) => l.projetId).flatMap((l) => modifierSiPatch(l.collection, l.id, liensVides(l, { organisationId }))),
  ];
  // Ce qui porte encore une personne ou une affaire (qui ont quitté l'organisation) est gardé : on le détache ; seul le fil de l'organisation seule est supprimé.
  const sansProjet = siens.filter((l) => !l.projetId);
  detachements.push(...sansProjet.filter((l) => l.personneId || l.affaireId).map((l) => ecritureModifier(l.collection, l.id, { organisationId: null })));
  const suppressions = sansProjet.filter((l) => !l.personneId && !l.affaireId).map((l) => ecritureSupprimer(l.collection, l.id));
  return { ecritures: [...detachements, ...suppressions, ecritureSupprimer(C.organisations, organisationId)] };
}

// ---- affaires

/**
 * Valeurs d'une nouvelle affaire d'après un modèle d'affaire : le modèle donne l'offre, l'étape, la priorité, le montant et le besoin de départ ;
 * ce que l'appelant renseigne (non vide) l'emporte toujours. Un modèle désactivé ou une étape devenue inactive ne posent rien.
 */
export function valeursDepuisModeleAffaire(modele, valeurs = {}, config) {
  if (!modele) return valeurs;
  const vide = (v) => v === undefined || v === null || v === '';
  const du = { offreId: modele.offreId, priorite: modele.priorite, montant: modele.montant, besoin: modele.besoin };
  if (modele.etape && etapeActive(modele.etape, config)) du.etape = modele.etape;
  const fusion = { ...valeurs };
  for (const [cle, valeur] of Object.entries(du)) if (vide(fusion[cle]) && !vide(valeur)) fusion[cle] = valeur;
  return fusion;
}

/** Activités à créer avec une affaire née d'un modèle : la date est celle d'aujourd'hui plus le délai du modèle. */
function ecrituresActivitesModeleAffaire(modele, liens, ctx) {
  if (!modele) return [];
  const aujourdhui = aujourdhuiParis(ctx.maintenant);
  return (modele.activites || []).map((a) => {
    const id = ctx.nouvelId(C.activites);
    const delai = Number.isInteger(Number(a.delaiJours)) ? Number(a.delaiJours) : 0;
    return ecritureCreer(C.activites, id, nouvelleActivite({ type: a.type, titre: a.titre, date: ajouterJours(aujourdhui, delai), ...liens }, ctx), { horodater: ['creeLe'] });
  });
}

/**
 * `personnes` et `organisations` : les fiches connues de l'appelant (l'organisation de la personne est héritée si aucune n'est donnée).
 * `modele` (facultatif) : un modèle d'affaire ; il préremplit l'affaire et en crée les activités types.
 * `texteNote` (facultatif) : texte de la note épinglée de départ (vide par défaut ; l'ancien paramètre MCP `description` y est versé).
 */
export function planCreerAffaire(valeurs, { personnes = [], organisations = [], modele = null, texteNote = '' } = {}, ctx) {
  const plein = valeursDepuisModeleAffaire(modele, valeurs, configDe(ctx));
  const p = plein.personneId ? personnes.find((x) => x.id === plein.personneId) || null : null;
  const organisationId = plein.organisationId || p?.organisationId || null;
  const org = organisationId ? organisations.find((x) => x.id === organisationId) || null : null;
  const titre = nettoyerEspaces(plein.titre) || titreParDefaut({ organisation: org, personne: p });
  const fiche = nouvelleAffaire(heriterTest({ ...plein, titre, organisationId }, { personne: p, organisation: org }), ctx);
  const id = ctx.nouvelId(C.affaires);
  const reperage = fiche.test === true ? { test: true } : {}; // la note de départ et les activités du modèle héritent de l'affaire créée
  const note = ecritureNoteDeDepart({ personneId: fiche.personneId, organisationId, affaireId: id, ...reperage }, ctx, texteNote);
  return {
    id,
    titre,
    noteId: note.id,
    ecritures: [
      ecritureCreer(C.affaires, id, fiche, MARQUES_CREATION),
      ...evenements([evenementCreation('affaire_creee', `Affaire créée : ${titre}`, { personneId: fiche.personneId, organisationId, affaireId: id }, ctx)], ctx),
      ...ecrituresActivitesModeleAffaire(modele, { personneId: fiche.personneId, organisationId, affaireId: id, ...reperage }, ctx),
      note,
    ],
  };
}

// ---- modèles d'affaire (réglages : `crm_parametres/modeles_affaire`, liste `items`)
// Un modèle d'affaire = un nom, une offre, une étape de départ, une priorité, un montant, un besoin et des activités types (type, titre, délai en jours).

export function validerModeleAffaire(v = {}, config) {
  const erreurs = {};
  if (!nettoyerEspaces(v.nom)) erreurs.nom = 'Le nom est obligatoire.';
  if (v.priorite && !PRIORITES.some((p) => p.id === v.priorite)) erreurs.priorite = 'Priorité inconnue.';
  if (v.etape && !etapeActive(v.etape, config)) erreurs.etape = 'Étape inconnue ou désactivée.';
  const m = v.montant;
  if (m !== null && m !== undefined && m !== '' && !(Number.isFinite(Number(m)) && Number(m) >= 0)) erreurs.montant = 'Le montant doit être un nombre positif.';
  return erreurs;
}

export function validerActiviteModele(v = {}) {
  const erreurs = {};
  if (!nettoyerEspaces(v.titre)) erreurs.titre = 'Le titre est obligatoire.';
  if (!TYPES_ACTIVITE.some((t) => t.id === v.type)) erreurs.type = 'Le type est obligatoire.';
  const d = v.delaiJours;
  if (d !== null && d !== undefined && d !== '' && !(Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= 3650)) erreurs.delaiJours = 'Le délai est un nombre de jours entre 0 et 3650.';
  return erreurs;
}

/** Modèle d'affaire propre à enregistrer (identifiant, ordre et activités conservées ou vides). */
export function nouveauModeleAffaire(valeurs, { id, ordre = 1 } = {}) {
  const montant = valeurs.montant === '' || valeurs.montant === null || valeurs.montant === undefined ? null : Number(valeurs.montant);
  return {
    id, nom: nettoyerEspaces(valeurs.nom), offreId: valeurs.offreId || null, etape: valeurs.etape || null,
    priorite: PRIORITES.some((p) => p.id === valeurs.priorite) ? valeurs.priorite : 'tiede',
    montant: Number.isFinite(montant) ? montant : null, besoin: String(valeurs.besoin ?? '').trim(),
    activites: (valeurs.activites || []).map((a) => ({
      id: a.id, type: TYPES_ACTIVITE.some((t) => t.id === a.type) ? a.type : 'tache', titre: nettoyerEspaces(a.titre),
      delaiJours: a.delaiJours === '' || a.delaiJours === null || a.delaiJours === undefined ? 0 : Number(a.delaiJours),
    })),
    actif: valeurs.actif !== false, ordre,
  };
}

export const modelesAffaireActifs = (modeles) => (modeles || []).filter((m) => m.actif !== false).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));

/**
 * Documents joints ou retirés : une ligne « Document joint : Devis » / « Document retiré : Devis » dans le fil (filtre « Documents »).
 * Les favoris ne laissent pas de trace dans le fil (ils sont dans le Journal des modifications).
 */
export function evenementsDocuments(avant, apres, liens, ctx, fabrique = evenement) {
  return changementsDocumentsJournal(avant, apres).filter((phrase) => !phrase.startsWith('Favori')).map((phrase) => fabrique('document', phrase, liens, ctx));
}
/** `suite` (facultatif) : { avant: l'affaire avant, ctx } ; si le patch change les documents, le fil le dit. */
export const planMajAffaire = (id, patch, suite = null) => ({
  ecritures: [
    ...modifierSiPatch(C.affaires, id, patch, MARQUES_MODIFICATION),
    ...(suite?.avant && patch?.documents !== undefined ? evenements(evenementsDocuments(suite.avant.documents, patch.documents, liensAffaire(suite.avant), suite.ctx), suite.ctx) : []),
  ],
});

/** Applique le résultat d'une règle d'affaire ({ erreurs?, patch, evenements }) : le patch sur l'affaire puis les événements du fil. */
export function planResultatAffaire(affaireId, resultat, ctx) {
  if (resultat.erreurs && Object.keys(resultat.erreurs).length) return { ...resultat, ecritures: [] };
  return { ...resultat, ecritures: [...modifierSiPatch(C.affaires, affaireId, resultat.patch, MARQUES_MODIFICATION), ...evenements(resultat.evenements, ctx)] };
}
export const planChangerEtape = (affaire, etape, ctx, options = {}) => planResultatAffaire(affaire.id, changementEtape(affaire, etape, ctx, options), ctx);
export const planMarquerPerdue = (affaire, saisie, ctx) => planResultatAffaire(affaire.id, marquerPerdue(affaire, saisie, ctx), ctx);
export const planRouvrirAffaire = (affaire, ctx) => planResultatAffaire(affaire.id, rouvrirAffaire(affaire, ctx), ctx);

/**
 * Suppression définitive d'une affaire et de son fil. `liens` : documents portant son affaireId ; `projets` : projets liés à l'affaire,
 * gardés avec leur fil (leur `affaireId` est vidé).
 */
export function planSupprimerAffaire({ affaireId, liens = [], projets = [] }) {
  const siens = [...new Map(liens.filter((l) => l.affaireId === affaireId).map((l) => [`${l.collection}/${l.id}`, l])).values()];
  const affaireIds = new Set([affaireId]);
  const detachements = [
    ...detacherProjets(projets, { affaireIds }),
    ...siens.filter((l) => l.projetId).flatMap((l) => modifierSiPatch(l.collection, l.id, liensVides(l, { affaireIds }))),
  ];
  const suppressions = siens.filter((l) => !l.projetId).map((l) => ecritureSupprimer(l.collection, l.id));
  return { ecritures: [...detachements, ...suppressions, ecritureSupprimer(C.affaires, affaireId)] };
}

// ---- activités

export function planCreerActivite(valeurs, ctx) {
  const id = ctx.nouvelId(C.activites);
  return { id, ecritures: [ecritureCreer(C.activites, id, nouvelleActivite(valeurs, ctx), { horodater: ['creeLe'] })] };
}

export function planActiviteFaite(activite, ctx) {
  const r = activiteFaite(activite, ctx);
  return { ...r, ecritures: [...modifierSiPatch(C.activites, activite.id, r.patch), ...evenements(r.evenements, ctx)] };
}

export const planMajActivite = (id, patch) => ({ ecritures: modifierSiPatch(C.activites, id, patch) });
/** Remet un document supprimé, à l'identique (même identifiant, mêmes champs) : sert au bouton « Annuler » après une suppression confirmée. */
export const planRestaurerDocument = (collection, doc) => { const { id, ...donnees } = doc; return { ecritures: [ecritureCreer(collection, id, donnees)] }; };

export const planSupprimerActivite = (id) => ({ ecritures: [ecritureSupprimer(C.activites, id)] });

// ---- notes

export function planCreerNote(texte, liens, ctx) {
  const id = ctx.nouvelId(C.notes);
  return { id, ecritures: [ecritureCreer(C.notes, id, nouvelleNote(texte, liens, ctx), { horodater: ['creeLe', 'modifieLe'] })] };
}

export const planMajNote = (id, texte) => ({ ecritures: [ecritureModifier(C.notes, id, { texte: String(texte).trim() }, { horodater: ['modifieLe'] })] });
/** Épingler ou désépingler une note : une note épinglée reste en haut, dans la section « Notes épinglées » de la fiche. */
export const planEpinglerNote = (id, epinglee) => ({ ecritures: [ecritureModifier(C.notes, id, { epinglee: !!epinglee }, { horodater: ['modifieLe'] })] });
export const planSupprimerNote = (id) => ({ ecritures: [ecritureSupprimer(C.notes, id)] });

// ---- mode test : « Supprimer tous mes tests » (cadrage-mode-test.md §9)

const COLLECTION_DEVIS_TESTS = 'devis_devis';
const NOMS_TESTS_APERCU = 10;
const numeroEstTest = (numero) => typeof numero === 'string' && numero.startsWith('TEST-');
const libelleTest = (doc, collection) => {
  const brut = ['nom', 'titre', 'objet', 'libelle', 'texte', 'type'].map((k) => doc?.[k]).find((v) => typeof v === 'string' && v.trim());
  return `${collection} : « ${brut ? brut.replace(/\s+/g, ' ').trim().slice(0, 60) : doc?.id} »`;
};
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

/**
 * « Supprimer tous mes tests ». Fonction pure : l'appelant lit les collections ENTIÈRES (devis compris) et passe ce qu'il a lu.
 * Seul le repère `test: true` décide (jamais `donneesDemo`). Rend :
 * { devisFinalises: [écritures] (devis TEST-, jamais restaurables), reste: [écritures] (modifications de liens puis suppressions, restaurables),
 *   comptes, total, noms (10 premiers puis « et N autres »), relies: [{ collection, id, libelle, raison }] (réels gardés), compteurTestAVider }.
 * Gardés et listés : un devis DEV- marqué test (il a consommé un vrai numéro), une racine de devis dont une version n'est pas marquée test,
 * une organisation de test qui garde une personne ou une affaire réelle ; les éléments réels reliés à un test supprimé gardent leur fiche (lien vidé).
 */
export function planSupprimerTests({ personnes = [], organisations = [], affaires = [], projets = [], taches = [], activites = [], notes = [], evenements = [], devis = [] } = {}) {
  const relies = [];
  const dejaRelies = new Set();
  const relier = (collection, doc, raison) => {
    if (dejaRelies.has(`${collection}/${doc.id}`)) return; // un élément n'est listé qu'une fois (une racine de devis gardée : une seule ligne)
    dejaRelies.add(`${collection}/${doc.id}`);
    relies.push({ collection, id: doc.id, libelle: libelleTest(doc, collection), raison });
  };

  // Devis : par racine. Tout ou rien.
  const racines = new Map();
  for (const d of devis) racines.set(d.racineId ?? d.id, [...(racines.get(d.racineId ?? d.id) || []), d]);
  const devisPartis = [];
  const devisGardes = [];
  for (const versions of racines.values()) {
    if (!versions.some(estTest)) continue;
    if (versions.some((v) => !estTest(v))) {
      for (const v of versions) devisGardes.push(v);
      relier(COLLECTION_DEVIS_TESTS, { ...versions[0], id: versions[0].racineId ?? versions[0].id }, 'devis gardé : une de ses versions n’est pas marquée test');
    } else if (versions.some((v) => v.numero && !numeroEstTest(v.numero))) {
      for (const v of versions) devisGardes.push(v);
      relier(COLLECTION_DEVIS_TESTS, { ...versions[0], id: versions[0].racineId ?? versions[0].id }, `devis ${versions.find((v) => v.numero)?.numero} gardé : il a consommé un vrai numéro (à supprimer à part)`);
    } else devisPartis.push(...versions);
  }
  const partisDevis = new Set(devisPartis.map((d) => d.id));
  const finalisesRacines = new Set(devisPartis.filter((d) => numeroEstTest(d.numero)).map((d) => d.racineId ?? d.id));
  const devisA = devisPartis.filter((d) => finalisesRacines.has(d.racineId ?? d.id));
  const devisB = devisPartis.filter((d) => !finalisesRacines.has(d.racineId ?? d.id));

  // Fiches de test. Une organisation de test qui garde du réel est gardée.
  const supp = { personneId: new Set(personnes.filter(estTest).map((x) => x.id)), affaireId: new Set(affaires.filter(estTest).map((x) => x.id)), projetId: new Set(projets.filter(estTest).map((x) => x.id)), organisationId: new Set() };
  for (const o of organisations.filter(estTest)) {
    const personnesReelles = personnes.filter((p) => p.organisationId === o.id && !estTest(p)).length;
    const affairesReelles = affaires.filter((a) => a.organisationId === o.id && !estTest(a)).length;
    if (personnesReelles || affairesReelles) {
      const morceaux = [personnesReelles && pluriel(personnesReelles, 'personne', 'personnes'), affairesReelles && pluriel(affairesReelles, 'affaire', 'affaires')].filter(Boolean).join(' et ');
      relier(C.organisations, o, `organisation gardée : elle garde ${morceaux} réelles`);
    } else supp.organisationId.add(o.id);
  }
  const touche = (doc) => Object.keys(supp).filter((champ) => doc[champ] && supp[champ].has(doc[champ]));
  const patchLiens = (doc) => Object.fromEntries(touche(doc).map((champ) => [champ, null]));

  const modifications = [];
  const modifier = (collection, doc, marques) => {
    const patch = patchLiens(doc);
    if (Object.keys(patch).length) modifications.push(ecritureModifier(collection, doc.id, patch, marques));
    return patch;
  };
  const suppressions = [];
  const supprimer = (collection, doc) => suppressions.push({ collection, doc, ecriture: ecritureSupprimer(collection, doc.id) });
  const comptes = { devis: 0, taches: 0, projets: 0, activites: 0, notes: 0, evenements: 0, affaires: 0, personnes: 0, organisations: 0 };

  // Tâches : celles d'un projet de test, et les tâches marquées test.
  for (const t of taches) if (estTest(t) || supp.projetId.has(t.projetId)) { supprimer(C.projetsTaches, t); comptes.taches += 1; }
  for (const p of projets.filter(estTest)) { supprimer(C.projets, p); comptes.projets += 1; }
  for (const [champ, liste, collection] of [['activites', activites, C.activites], ['notes', notes, C.notes]]) {
    for (const x of liste) {
      if (estTest(x)) { supprimer(collection, x); comptes[champ] += 1; continue; }
      const patch = modifier(collection, x, MARQUES_MODIFICATION);
      if (Object.keys(patch).length) relier(collection, x, 'élément réel gardé : son lien vers un test supprimé est vidé');
    }
  }
  for (const e of evenements) {
    const liens = touche(e);
    const restants = ['affaireId', 'personneId', 'organisationId', 'projetId'].filter((champ) => e[champ] && !supp[champ]?.has(e[champ]));
    const projetVivant = Boolean(e.projetId) && !supp.projetId.has(e.projetId); // fil d'un projet réel : gardé, ses liens vers un test sont vidés (comme planSupprimerAffaire)
    if (estTest(e) || (liens.length && !projetVivant && (!restants.length || liens.some((champ) => ['affaireId', 'projetId'].includes(champ))))) { supprimer(C.evenements, e); comptes.evenements += 1; } else modifier(C.evenements, e);
  }
  for (const a of affaires) {
    if (estTest(a)) { supprimer(C.affaires, a); comptes.affaires += 1; continue; }
    if (Object.keys(modifier(C.affaires, a, MARQUES_MODIFICATION)).length) relier(C.affaires, a, 'affaire réelle gardée : sa personne ou son organisation de test est supprimée, son lien est vidé');
  }
  for (const p of projets.filter((x) => !estTest(x))) {
    if (Object.keys(modifier(C.projets, p, MARQUES_MODIFICATION)).length) relier(C.projets, p, 'projet réel gardé : son lien vers un test supprimé est vidé');
  }
  for (const p of personnes.filter(estTest)) { supprimer(C.personnes, p); comptes.personnes += 1; }
  for (const o of organisations.filter((x) => supp.organisationId.has(x.id))) { supprimer(C.organisations, o); comptes.organisations += 1; }
  for (const d of [...devisGardes, ...devis.filter((x) => !estTest(x) && !partisDevis.has(x.id))]) {
    const liensDevis = ['affaireId', 'personneId', 'organisationId'].filter((champ) => d[champ] && supp[champ].has(d[champ]));
    if (liensDevis.length) relier(COLLECTION_DEVIS_TESTS, { ...d, id: d.racineId ?? d.id }, `devis gardé, non modifié : ${liensDevis.map((c) => ({ affaireId: 'son affaire', personneId: 'sa personne', organisationId: 'son organisation' })[c]).join(' et ')} de test ${liensDevis.length > 1 ? 'sont supprimées' : 'est supprimée'}, il reste sans ce lien`);
  }
  comptes.devis = devisA.length + devisB.length;

  const lotDevisA = devisA.map((d) => ecritureSupprimer(COLLECTION_DEVIS_TESTS, d.id));
  const lotDevisB = devisB.map((d) => ecritureSupprimer(COLLECTION_DEVIS_TESTS, d.id));
  // Ordre des suppressions : devis, tâches, projets, activités/notes/événements, affaires, personnes, organisations.
  const rang = [C.projetsTaches, C.projets, C.activites, C.notes, C.evenements, C.affaires, C.personnes, C.organisations];
  const triees = [...suppressions].sort((x, y) => rang.indexOf(x.collection) - rang.indexOf(y.collection));
  const reste = [...modifications, ...lotDevisB, ...triees.map((s) => s.ecriture)];
  const designes = [...devisA.map((d) => [COLLECTION_DEVIS_TESTS, d]), ...devisB.map((d) => [COLLECTION_DEVIS_TESTS, d]), ...triees.map((s) => [s.collection, s.doc])];
  const noms = designes.slice(0, NOMS_TESTS_APERCU).map(([collection, doc]) => libelleTest(doc, collection));
  if (designes.length > NOMS_TESTS_APERCU) noms.push(`et ${designes.length - NOMS_TESTS_APERCU} autres`);
  const restants = devis.filter((d) => !partisDevis.has(d.id));
  return { devisFinalises: lotDevisA, reste, comptes, total: designes.length, noms, relies, compteurTestAVider: !restants.some((d) => numeroEstTest(d.numero)) };
}

// ---------------------------------------------------------------- audit des écritures faites à l'écran
//
// Chaque action de l'écran écrit, DANS LE MÊME LOT que les données, une ligne dans crm_audit (qui, quand, quoi, quel document) et une
// copie « avant / après » dans crm_audit_avant (gardée sans limite de durée). Même schéma que le serveur MCP : lire_audit et
// restaurer_depuis_audit comprennent aussi les actions de l'écran. Les fonctions ci-dessous sont pures : l'écran leur donne
// ses valeurs « serveur » (horodatage Firebase, e-mail du compte), les tests des dates ordinaires.

// Date exigée par les règles, inerte : aucune règle d'effacement n'existe (décision de Jérôme du 04/10/2026).
export const JOURS_COPIES_AUDIT = 90;
/**
 * Écrit `total` actions par lots de `tailleLot` (chaque lot est atomique, mais pas l'ensemble). `ecrireLot(debut, fin)` écrit un lot ;
 * si un lot échoue APRÈS d'autres lots déjà écrits, `signalerEchec(faites, erreur)` laisse une trace dans le Journal et l'erreur rendue dit
 * que l'opération est à moitié faite (`saisie` : le message est fait pour être montré). Si le tout premier lot échoue, rien n'est écrit : l'erreur est rendue telle quelle.
 */
export async function ecrireParLots(total, tailleLot, ecrireLot, signalerEchec) {
  for (let debut = 0; debut < total; debut += tailleLot) {
    try {
      await ecrireLot(debut, Math.min(debut + tailleLot, total));
    } catch (e) {
      if (debut === 0) throw e;
      try { await signalerEchec(debut, e); } catch (e2) { console.warn(e2); } // la trace est un plus : l'erreur d'origine compte davantage
      const incomplete = new Error(`L’opération s’est arrêtée en cours de route : ${debut} éléments sur ${total} ont été traités. Recommence-la pour la terminer.`, { cause: e });
      incomplete.saisie = true;
      throw incomplete;
    }
  }
}

export const CANAL_ECRAN = 'ecran';

/** Document « après » d'une écriture : null pour une suppression ; `avant` sert pour une modification (champs fusionnés, comme Firestore). */
export function documentApres(op, avant, { horodatage, acteur }) {
  const marques = {};
  for (const champ of op.horodater || []) marques[champ] = horodatage;
  for (const champ of op.signer || []) marques[champ] = acteur;
  if (op.type === 'creer') return { ...op.donnees, ...marques };
  if (op.type === 'modifier') return { ...(avant || {}), ...op.patch, ...marques };
  return null;
}

/**
 * Écritures d'audit d'une action : un tableau par écriture de données, [ligne d'audit, copie avant/après], au même ordre que `ecritures`.
 * `avants` : { 'collection/id': document avant | null } (les créations n'en ont pas).
 * `contexte` : { acteur, outil, operationId, maintenant (Date), horodatage (valeur « heure du serveur »), nouvelId(collection) }.
 */
export function construireAudit(ecritures, avants, { acteur, outil, operationId, maintenant, horodatage, nouvelId }) {
  const expireAt = new Date(maintenant.getTime() + JOURS_COPIES_AUDIT * 86_400_000);
  const action = { creer: 'creer', modifier: 'modifier', supprimer: 'supprimer' };
  return ecritures.map((op, i) => {
    const avant = avants?.[`${op.collection}/${op.id}`] ?? null;
    const apres = documentApres(op, avant, { horodatage, acteur });
    const champs = op.type === 'modifier' ? [...new Set([...Object.keys(op.patch || {}), ...(op.horodater || []), ...(op.signer || [])])]
      : op.type === 'creer' ? Object.keys(apres) : [];
    const id = nouvelId('crm_audit');
    return [
      {
        type: 'creer', collection: 'crm_audit', id, horodater: ['date'],
        donnees: {
          operationId, ordre: i + 1, acteur, jeton: CANAL_ECRAN, via: CANAL_ECRAN, outil, collection: op.collection, docId: op.id,
          action: action[op.type], statut: 'succes', champsModifies: champs, parametresRecus: [],
        },
      },
      { type: 'creer', collection: 'crm_audit_avant', id, donnees: { operationId, collection: op.collection, docId: op.id, avant, apres, expireAt } },
    ];
  });
}

// ---------------------------------------------------------------- écran Journal (lecture seule)
// Les lignes du journal (une par document touché) sont regroupées par opération : une action de l'écran ou un appel d'outil du serveur.

const NOMS_DOCUMENTS = {
  crm_personnes: ['personne', 'personnes'], crm_organisations: ['organisation', 'organisations'], crm_affaires: ['affaire', 'affaires'],
  crm_activites: ['activité', 'activités'], crm_notes: ['note', 'notes'], crm_evenements: ['événement', 'événements'],
  crm_audit: ['opération', 'opérations'], projets_projets: ['projet', 'projets'], projets_taches: ['livrable de projet', 'livrables de projet'], projets_modeles: ['modèle de projet', 'modèles de projet'],
  console_filet: ['vérification du filet', 'vérifications du filet'],
  devis_articles: ['article du catalogue', 'articles du catalogue'],
  devis_devis: ['devis', 'devis'],
  devis_vocabulaire: ['mot appris', 'mots appris'],
  devis_parametres: ['réglages des devis', 'réglages des devis'],
  reglages_maison: ['identité de l’espace', 'identités de l’espace'], // Réglages > Mon espace : nom et logo d'une maison (27/11/2026), identité légale (30/11/2026)
};
// desactiver / reactiver : lignes du journal du catalogue de la base (limite 9, 30/11/2026), où rien ne se supprime ; Firebase ne les écrit jamais.
const ACTIONS_JOURNAL = { creer: 'Création', modifier: 'Modification', desactiver: 'Désactivation', reactiver: 'Réactivation', supprimer: 'Suppression', restaurer: 'Restauration', echec: 'Échec' };
/** Ordre des actions dans le résumé d'une opération. */
export const ORDRE_ACTIONS_JOURNAL = Object.freeze(['creer', 'modifier', 'desactiver', 'reactiver', 'supprimer', 'restaurer']);

export function libelleDocumentJournal(collection, pluriel = false) {
  const n = NOMS_DOCUMENTS[collection];
  return n ? n[pluriel ? 1 : 0] : String(collection ?? 'document');
}

export const libelleActionJournal = (action) => ACTIONS_JOURNAL[action] ?? String(action ?? '');

/** Qui a fait l'opération : les deux comptes par leur prénom, un jeton du serveur par son nom (ex. claude-code-jerome). */
export function libelleActeurJournal(ligne) {
  const acteur = String(ligne?.acteur ?? '');
  if (ligne?.via !== 'ecran') return acteur;
  return { 'jerome.chevalier@gmail.com': 'Jérôme', 'jeromebot.chevalierbot@gmail.com': 'Charles' }[acteur] ?? acteur;
}

// Limite 9 : une ligne d'une autre source peut porter son propre canal (ex. « Migration » pour le journal de la base).
export const libelleCanalJournal = (ligne) => (typeof ligne?.canal === 'string' && ligne.canal ? ligne.canal : ligne?.via === 'mcp' ? 'MCP' : 'Appli');

/** « Suppression de 1 affaire, 1 événement · Modification de 2 activités » (actions dans l'ordre création, modification, suppression, restauration). */
export function resumeOperationJournal(lignes) {
  const parAction = new Map();
  for (const l of lignes) {
    const m = parAction.get(l.action) ?? new Map();
    m.set(l.collection, (m.get(l.collection) ?? 0) + 1);
    parAction.set(l.action, m);
  }
  return ORDRE_ACTIONS_JOURNAL.filter((a) => parAction.has(a)).map((a) => {
    const docs = [...parAction.get(a)].map(([c, n]) => `${n} ${libelleDocumentJournal(c, n > 1)}`).join(', ');
    return `${libelleActionJournal(a)} de ${docs}`;
  }).join(' · ');
}

/** « succes » (rien à signaler), « averifier » (opération restée en cours : peut-être incomplète) ou « echec ». */
export function statutOperationJournal(lignes) {
  if (lignes.some((l) => l.statut === 'echec')) return 'echec';
  if (lignes.some((l) => l.statut === 'en_cours')) return 'averifier';
  return 'succes';
}

/** Lignes du journal → opérations, la plus récente d'abord ; les lignes d'une opération suivent leur ordre d'écriture. */
export function grouperJournal(lignes) {
  const groupes = new Map();
  for (const l of lignes) {
    const cle = l.operationId || l.id;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(l);
  }
  const ms = (l) => versDate(l.date)?.getTime() ?? 0;
  return [...groupes].map(([operationId, liste]) => {
    liste.sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || ms(a) - ms(b));
    const premiere = liste[0];
    return {
      operationId, lignes: liste, date: liste.reduce((m, l) => Math.max(m, ms(l)), 0), acteur: libelleActeurJournal(premiere), canal: libelleCanalJournal(premiere),
      outil: premiere.outil ?? '', statut: statutOperationJournal(liste), resume: resumeOperationJournal(liste),
    };
  }).sort((a, b) => b.date - a.date);
}

/** criteres : { canaux: ['ecran', 'mcp'] (tableau, OU entre les valeurs, vide = tous) ou, ancienne forme, canal: 'tous' | 'ecran' | 'mcp', aVerifier: bool, depuis: 'AAAA-MM-JJ', texte } ; le texte cherche dans qui, quel outil, quel type de fiche */
export function filtrerJournal(operations, { canal = 'tous', canaux = [], aVerifier = false, depuis = '', texte = '' } = {}) {
  // `canaux` : tableau de cases cochées (OU entre elles, vide = tous) ; `canal` (une chaîne) reste accepté.
  const choisis = canaux.length ? canaux : (canal === 'ecran' || canal === 'mcp' ? [canal] : []);
  const seuil = depuis ? versDate(`${depuis}T00:00`)?.getTime() ?? 0 : 0;
  const mots = normaliser(texte).split(/\s+/).filter(Boolean);
  return operations.filter((o) => {
    if (choisis.length && !choisis.some((c) => (c === 'ecran' && o.canal === 'Appli') || (c === 'mcp' && o.canal === 'MCP'))) return false;
    if (aVerifier && o.statut === 'succes') return false;
    if (seuil && o.date < seuil) return false;
    if (!mots.length) return true;
    const foin = normaliser([o.acteur, o.outil, o.canal, o.resume, o.operationId, ...o.lignes.flatMap((l) => [l.docId, l.collection, l.outil])].join(' '));
    return mots.every((m) => foin.includes(m));
  });
}

/** Valeur rendue comparable : dates en millisecondes, clés triées. */
function formeComparable(v) {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Date || typeof v.toDate === 'function' || typeof v.seconds === 'number') return { t: versDate(v)?.getTime() ?? null };
  if (Array.isArray(v)) return v.map(formeComparable);
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, formeComparable(v[k])]));
}

/** Champs qui diffèrent entre la copie « avant » et la copie « après » (null = document absent) : [{ champ, avant, apres }], par ordre alphabétique. */
export function differencesJournal(avant, apres) {
  const a = avant ?? {};
  const b = apres ?? {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
    .filter((champ) => JSON.stringify(formeComparable(a[champ])) !== JSON.stringify(formeComparable(b[champ])))
    .map((champ) => ({ champ, avant: a[champ], apres: b[champ] }));
}

/**
 * Ce qui a changé dans la liste des documents d'une affaire ou d'un projet, en phrases : « Favori ajouté : Suivi », « Document joint : Devis »,
 * « Document retiré : Devis ». Les documents sont reconnus par leur adresse. `avant` et `apres` : les listes (ou rien).
 */
export function changementsDocumentsJournal(avant, apres) {
  const liste = (v) => (Array.isArray(v) ? v.filter((d) => d && typeof d === 'object') : []);
  const nom = (d) => d.libelle || d.url || 'sans nom';
  const avants = new Map(liste(avant).map((d) => [d.url, d]));
  const apresMap = new Map(liste(apres).map((d) => [d.url, d]));
  const phrases = [];
  for (const [url, d] of apresMap) {
    const ancien = avants.get(url);
    if (!ancien) phrases.push(`Document joint${d.favori === true ? ' (en favori)' : ''} : ${nom(d)}`);
    else if (d.favori === true && ancien.favori !== true) phrases.push(`Favori ajouté : ${nom(d)}`);
    else if (d.favori !== true && ancien.favori === true) phrases.push(`Favori retiré : ${nom(d)}`);
  }
  for (const [url, d] of avants) if (!apresMap.has(url)) phrases.push(`Document retiré : ${nom(d)}`);
  return phrases;
}

/** Texte lisible d'une valeur de copie (date, liste, objet), tronqué pour ne pas noyer l'écran. */
export function formaterValeurJournal(v, max = 300) {
  if (v === undefined || v === null || v === '') return '—';
  if (v instanceof Date || (typeof v === 'object' && (typeof v.toDate === 'function' || typeof v.seconds === 'number'))) return formatDateHeure(v) || '—';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  const t = typeof v === 'object' ? JSON.stringify(formeComparable(v)) : String(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

// ---------------------------------------------------------------- export JSON et contacts

function versSerialisable(v) {
  if (v === null || v === undefined) return null;
  const d = typeof v === 'object' && !Array.isArray(v) ? versDateStricte(v) : null;
  if (d) return d.toISOString();
  if (Array.isArray(v)) return v.map(versSerialisable);
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, versSerialisable(x)]));
  return v;
}

function versDateStricte(v) {
  if (v instanceof Date) return v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v.seconds === 'number' && 'nanoseconds' in v) return versDate(v);
  return null;
}

/** Sauvegarde complète : { version, exporteLe, collections: { nom: [documents avec id] } }, en texte JSON. */
export function exportJson(collections, maintenant = new Date()) {
  const sortie = {};
  for (const [nom, docs] of Object.entries(collections)) sortie[nom] = (docs || []).map((d) => versSerialisable(d));
  return JSON.stringify({ version: VERSION_EXPORT, exporteLe: maintenant.toISOString(), collections: sortie }, null, 2);
}

export function nomFichierExport(maintenant = new Date(), type = 'complet') {
  const jour = aujourdhuiParis(maintenant);
  const bases = {
    complet: ['chevalier-ia-os', 'json'],
    devis: ['chevalier-ia-devis', 'json'],
    projets: ['chevalier-ia-projets', 'json'],
    maintenance: ['chevalier-ia-maintenance', 'json'],
    automatisations: ['chevalier-ia-automatisations', 'json'],
    veille: ['chevalier-ia-veille', 'json'],
    console: ['chevalier-ia-console', 'json'],
    pilotage: ['chevalier-ia-pilotage', 'json'],
    contacts: ['chevalier-ia-contacts', 'vcf'],
    vocabulaire: ['chevalier-ia-vocabulaire', 'csv'],
  };
  const [base, ext] = bases[type] || bases.complet;
  return `${base}-${jour}.${ext}`;
}

// ---------------------------------------------------------------- export des contacts vers le téléphone (.vcf)

/**
 * Personnes à envoyer au téléphone, non archivées : { nouvelles, modifiees }.
 * nouvelles = créées après le dernier export des contacts (toutes s'il n'y en a pas eu) ;
 * modifiees = déjà exportées (créées avant) mais modifiées depuis.
 */
export const personnesExportables = (personnes) => (personnes || []).filter((p) => !p.archive && String(p.nom || '').trim());

export function personnesAExporterVcf(personnes, dernierExportContacts) {
  const depuis = versDate(dernierExportContacts);
  const nouvelles = [];
  const modifiees = [];
  for (const p of personnesExportables(personnes)) {
    if (!depuis) { nouvelles.push(p); continue; }
    const cree = versDate(p.creeLe);
    const modifie = versDate(p.modifieLe);
    if (!cree || cree.getTime() > depuis.getTime()) nouvelles.push(p);
    else if (modifie && modifie.getTime() > depuis.getTime()) modifiees.push(p);
  }
  return { nouvelles, modifiees };
}

/**
 * Phrase claire sur le dernier export des contacts (fenêtre d'export de la liste Personnes).
 * Jamais exporté : « Tu n'as encore jamais exporté. » ; sinon « Ton dernier export date du 13 octobre à 18 h 19 (il y a 17 jours). »
 */
export function phraseDernierExport(dernier, maintenant = new Date()) {
  const d = versDate(dernier);
  if (!d) return "Tu n'as encore jamais exporté.";
  const p = partiesParis(d);
  const jourExport = `${p.year}-${p.month}-${p.day}`;
  const ecart = ecartJours(jourExport, jourParis(maintenant));
  const annee = String(p.year) === String(partiesParis(maintenant).year) ? '' : ` ${p.year}`;
  // Une date dans le futur (réglage saisi à la main, horloge déréglée) n'a pas d'ancienneté à dire.
  const quand = ecart < 0 ? '' : ecart === 0 ? "aujourd'hui" : ecart === 1 ? 'hier' : ecart < 60 ? `il y a ${ecart} jours` : ecart < 365 ? `il y a ${Math.floor(ecart / 30)} mois` : `il y a ${Math.floor(ecart / 365)} an${ecart >= 730 ? 's' : ''}`;
  const jour = Number(p.day) === 1 ? '1er' : String(Number(p.day));
  return `Ton dernier export date du ${jour} ${NOMS_MOIS[Number(p.month) - 1]}${annee} à ${Number(p.hour)} h ${p.minute}${quand ? ` (${quand})` : ''}.`;
}

/**
 * Ce que propose la fenêtre d'export des contacts : { phrase, nombreTout, nombreModifs, peutTout, peutModifs, detailModifs }.
 * « Modifications seulement » n'est possible que s'il y a eu un export et que quelque chose a changé depuis.
 */
export function choixExportContacts(personnes, dernierExportContacts, maintenant = new Date()) {
  const jamais = !versDate(dernierExportContacts);
  const { nouvelles, modifiees } = personnesAExporterVcf(personnes, dernierExportContacts);
  const nombreTout = personnesExportables(personnes).length;
  const nombreModifs = nouvelles.length + modifiees.length;
  let phrase = phraseDernierExport(dernierExportContacts, maintenant);
  let detailModifs;
  if (jamais) detailModifs = "Disponible après un premier export.";
  else if (!nombreModifs) { phrase = `Rien n'a changé depuis ${phrase.replace(/^Ton dernier export date du\s/, 'ton dernier export du ').replace(/\.$/, '')}.`; detailModifs = 'Aucun contact nouveau ni modifié.'; }
  else {
    const morceaux = [];
    if (nouvelles.length) morceaux.push(`${nouvelles.length} nouveau${nouvelles.length > 1 ? 'x' : ''}`);
    if (modifiees.length) morceaux.push(`${modifiees.length} modifié${modifiees.length > 1 ? 's' : ''}`);
    detailModifs = morceaux.join(', ');
  }
  return { phrase, nombreTout, nombreModifs, peutTout: nombreTout > 0, peutModifs: !jamais && nombreModifs > 0, detailModifs };
}

function echapperVcf(valeur) {
  return String(valeur ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

const TYPE_VCF = { travail: 'WORK', perso: 'HOME' };

/** Fichier de contacts vCard 3.0 (lu par Google Contacts et par les téléphones). Fins de ligne CRLF. */
export function vcardPersonnes(personnes, { organisations = [] } = {}) {
  const orgs = new Map(organisations.map((o) => [o.id, o.nom]));
  const cartes = personnes.map((p) => {
    const nom = String(p.nom || '').trim();
    const l = ['BEGIN:VCARD', 'VERSION:3.0'];
    if (p.id) l.push(`UID:chevalier-ia-os-${p.id}`);
    l.push(`N:${echapperVcf(p.nomFamille || '')};${echapperVcf(p.prenom || '')};;;`);
    l.push(`FN:${echapperVcf(nom)}`);
    const org = orgs.get(p.organisationId);
    if (org) l.push(`ORG:${echapperVcf(org)}`);
    for (const t of p.telephones || []) if (t.valeur) l.push(`TEL;TYPE=${TYPE_VCF[t.type] || 'OTHER'}:${echapperVcf(t.valeur)}`);
    for (const e of p.emails || []) if (e.valeur) l.push(`EMAIL;TYPE=${TYPE_VCF[e.type] || 'OTHER'}:${echapperVcf(e.valeur)}`);
    if (p.ville) l.push(`ADR;TYPE=HOME:;;;${echapperVcf(p.ville)};;;`);
    if (p.siteWeb) l.push(`URL:${echapperVcf(p.siteWeb)}`);
    l.push('END:VCARD');
    return l.join('\r\n');
  });
  return cartes.length ? `${cartes.join('\r\n')}\r\n` : '';
}

/** Rappel d'export : affiché si aucun export, ou si le dernier date de plus de 30 jours. */
export function rappelExportVisible(dernierExport, maintenant = new Date()) {
  const d = versDate(dernierExport);
  if (!d) return true;
  return maintenant.getTime() - d.getTime() > JOURS_RAPPEL_EXPORT * 86400000;
}

// ---------------------------------------------------------------- étiquettes à cocher

/** Couleurs proposées aux étiquettes créées depuis une fiche ou l'import (dans cet ordre). */
export const COULEURS_ETIQUETTES = ['#b98ee0', '#fd6455', '#ecbc06', '#3fbf7f', '#8a9bb4', '#e3cdee'];

/** Couleur d'une nouvelle étiquette : la première de la palette pas encore utilisée, sinon on repart du début de la palette. */
export function couleurEtiquetteSuivante(etiquettes) {
  const liste = etiquettes || [];
  const utilisees = new Set(liste.map((e) => String(e.couleur || '').toLowerCase()));
  return COULEURS_ETIQUETTES.find((c) => !utilisees.has(c)) || COULEURS_ETIQUETTES[liste.length % COULEURS_ETIQUETTES.length];
}

/** L'étiquette qui porte déjà ce nom (casse, accents et espaces ignorés), ou undefined. */
export function etiquetteEnDoublon(nom, etiquettes) {
  const cle = normaliserNom(nom);
  if (!cle) return undefined;
  return (etiquettes || []).find((e) => normaliserNom(e.nom) === cle);
}
