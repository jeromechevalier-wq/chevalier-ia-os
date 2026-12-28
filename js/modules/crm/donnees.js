// Données du CRM (version 2.0) : écouteurs Firestore, écritures, intégrité des liens.
// Un écouteur onSnapshot par collection de listes pour toute la session (personnes, organisations, affaires,
// activités, paramètres) ; notes et événements se chargent à l'ouverture d'une fiche, par une requête sur son lien.
// Aucune requête composite : une seule condition par requête (égalité), le reste est fait dans le navigateur.
// Socle commun (05/11/2026) : `demarrer(compte, base, { noyau: true })` n'écoute que `crm_personnes` et `crm_organisations`.
// API du socle : `ctx`, `executer` (journal `crm_audit` + `crm_audit_avant`, ré-exporté depuis la coque : js/os/journal-donnees.js), `creerPersonne`, `majPersonne`, `lierPersonneOrganisation`,
// `emailEnvoye`, `marquerOppositionPersonne`, `creerOrganisation`, `majOrganisation`, `personne`, `organisation`, `surChangement`, `estPret`,
// `estNoyau`, `ecoutesDemarrees`, `cheminDeBase`, `compteCourant`, `nomDeLEspace`, `chemin`, `collectionsParNoms`, `lireJournal`, `lireCopieJournal`.
// Hors socle : tout ce qui lit affaires, activités, notes, paramètres, et les deux suppressions. Le CRM complet démarre par-dessus avec le
// même `demarrer` sans `noyau`. Le mode noyau est appelé par la coque (js/main.js, js/os/espace-modules.js) depuis la PR B ; PR C (Devis sur le socle seul) à venir.
import {
  collection, doc, onSnapshot, query, where, getDocs, setDoc, runTransaction, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { db } from '../../os/firebase.js';
import { repere } from '../../os/reperes.js';
import { normaliserBase, cheminCollection } from '../../os/chemins.js';
import { configurerCelebrations } from '../../os/celebrations.js';
import { configurationNeutre, personnesMaison } from '../../os/comptes-maison.js';
import { nomEspaceRacine } from '../../os/identite-maison.js';
import * as L from './logique.js';
import { avecModeTest } from '../../os/mode-test.js';
import { executer, lireJournal, lireCopieJournal } from '../../os/journal-donnees.js';
import { appliquerSourceExport } from '../../os/sources-export.js';

// Les collections des modules Projets, Devis, Veille et Réseaux sociaux sont dans la sauvegarde complète (l'export JSON), même si elles ne sont pas des collections du CRM.
export const COLLECTIONS_CRM = [
  'crm_personnes', 'crm_organisations', 'crm_affaires', 'crm_activites', 'crm_notes', 'crm_evenements', 'crm_parametres',
  'projets_projets', 'projets_taches', 'projets_modeles',
  // Devis : pas `devis_compteurs` (réservé au serveur, aucun navigateur ne le lit).
  'devis_articles', 'devis_parametres', 'devis_devis', 'devis_vocabulaire', 'devis_usage_articles',
  // Onglet « Documents » : les FICHES (nom, taille, date, qui) sont dans la sauvegarde, pas les fichiers eux-mêmes (ils restent dans le stockage).
  'documents_stockes',
  'veille_sources', 'veille_contenus', 'veille_resumes', 'veille_pages',
  'reseauxsociaux_posts', 'reseauxsociaux_imports', 'reseauxsociaux_idees', 'reseauxsociaux_inspirations', 'reseauxsociaux_exemples', 'reseauxsociaux_pistes',
  'rdv_rendezvous', 'rdv_participants', 'rdv_messages', 'rdv_parametres',
];

export const etat = {
  personnes: [],
  organisations: [],
  affaires: [],
  activites: [],
  offres: [],
  secteurs: [],
  sources: [],
  etiquettes: [],
  filtres: [],
  modelesAffaire: [],
  // Configuration de l'espace (étapes de vente, phases de projet, options, membres) : la même que lit le serveur MCP (logique.js : construireConfig).
  config: L.CONFIG_NEUTRE,
  reglages: { ...L.REGLAGES_NEUTRES },
  pret: { personnes: false, organisations: false, affaires: false, activites: false, parametres: false },
  // `pret.parametres` dit « on arrête d'attendre » (même connexion coupée) ; celui-ci dit « la base a répondu, on sait ce qui est enregistré » : sans lui, aucune liste ne se réécrit.
  parametresLus: false,
  // Même idée pour les contacts : `pret.personnes` passe vrai sur le cache vide (connexion coupée) ; `personnesLues` dit que la base a répondu, `personnesRefusees` qu'elle a refusé.
  personnesLues: false,
  personnesRefusees: false,
};

let compte = null;
// Chemin de base des données : '' pour le CRM de Jérôme (la racine), clients/<client> chez un client. Donné par la coque à demarrer().
let cheminBase = '';
// Membres de l'espace à qui une tâche peut être confiée (chez un client : la liste `equipe` de sa fiche, donnée par la coque) ; à la racine : Jérôme et Charles.
let equipe = null;
// Nom de l'espace (fiche de marque du client) : sert à nommer le dossier Google Drive créé tout seul au premier besoin.
let nomEspace = '';
/** Vrai à la racine : le CRM de Jérôme (ses valeurs historiques). Un espace client démarre sur un jeu neutre. */
const estRacine = () => cheminBase === '';
/**
 * Vrai si l'écran prend la configuration de Jérôme (ses étapes, phases, réglages, Jérôme et Charles comme membres, image de Charles) : à la racine,
 * SAUF si la maison demande la configuration neutre (reglages_maison/ecran.configuration_crm === 'neutre', maison d'un client). Sans ce champ : comme avant.
 */
const configJerome = () => estRacine() && !configurationNeutre();
/** Le même choix pour les autres modules qui écrivent des valeurs de départ (ex. modèles de projet) : vrai = valeurs de Jérôme. */
export const configHistorique = () => configJerome();
/** Membres à qui une tâche peut être confiée : chez un client de la plateforme, son équipe ; dans une maison neutre, les personnes de reglages_maison/ecran ; sinon Jérôme et Charles. */
const membresEspace = () => {
  if (!estRacine()) return membresDeEquipe(equipe);
  if (configurationNeutre()) return personnesMaison().map((p) => ({ id: p.email, libelle: p.nom, email: p.email }));
  return L.MEMBRES_JEROME;
};
/** Chemin complet d'une collection du module (préfixe de base compris). */
export const chemin = (nom) => cheminCollection(cheminBase, nom);
let desabonnements = [];
const abonnes = new Set();
let initialisation = false;
/** Change à chaque arrêt : un travail lancé tout seul avant (valeurs de départ) s'arrête au lieu de continuer après un changement de compte. */
let seance = 0;
export const seanceCourante = () => seance;

/** Écouteurs du socle commun (toujours présent, invisible) et du CRM complet (module Affaires). */
export const CLES_NOYAU = Object.freeze(['personnes', 'organisations']);
export const CLES_COMPLET = Object.freeze([...CLES_NOYAU, 'affaires', 'activites', 'parametres']);
const COLLECTIONS_ECOUTEES = { personnes: 'crm_personnes', organisations: 'crm_organisations', affaires: 'crm_affaires', activites: 'crm_activites' };
let ecoutes = []; // clés des écouteurs réellement démarrés, dans l'ordre de démarrage
export const ecoutesDemarrees = () => [...ecoutes];
/** Vrai quand seul le socle tourne (ni affaires, ni activités, ni paramètres). Faux si rien ne tourne. */
export const estNoyau = () => ecoutes.length > 0 && !ecoutes.includes('affaires');

/** Tout ce qui est démarré est prêt (faux si rien ne tourne). */
export function estPret() {
  return ecoutes.length > 0 && ecoutes.every((cle) => etat.pret[cle]);
}

export function surChangement(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

function notifier() {
  abonnes.forEach((f) => { try { f(); } catch (e) { console.warn(e); } });
  if (estPret() && parametresCrees && !migrationRolesLancee && compte?.ecrit !== false) { migrationRolesLancee = true; migrerRoles().catch((e) => console.warn('Conversion des anciennes données', e)); }
}

let migrationRolesLancee = false;
/** Vrai quand les listes et les étiquettes existent déjà (les valeurs de départ sont posées) : on ne convertit rien avant, sinon on les écraserait. */
let parametresCrees = false;

/**
 * Les rôles des personnes (Prospect, Partenaire, Interviewé JTBD) et la date d'interview JTBD n'existent plus. Une fois, à l'ouverture :
 * « Partenaire » devient l'étiquette Partenaire ; « Interviewé JTBD » devient l'étiquette « Interviewé JTBD » (date remplie) ou « À interviewer JTBD » (sans date) ;
 * l'ancienne vue enregistrée « Interviews JTBD à faire » filtre désormais sur « À interviewer JTBD ». Ces étiquettes ne sont créées que si un compte avait des données JTBD
 * (donc seulement chez Jérôme, jamais chez un client). « Prospect » n'a pas d'équivalent : il se déduit des affaires.
 * Sans rien à convertir, ne fait rien (peut donc rester sans risque).
 */
async function migrerRoles() {
  const aConvertir = etat.personnes.filter((p) => (p.roles || []).some((r) => r === 'partenaire' || r === 'interview_jtbd') || p.dateInterviewJtbd);
  const vue = etat.filtres.find((f) => f.criteres?.roles?.length || f.criteres?.jtbd);
  if (!aConvertir.length && !vue) return;
  const etiquettes = [...etat.etiquettes];
  const idPour = (nom, idSouhaite) => {
    const existante = etiquettes.find((e) => L.normaliserNom(e.nom) === L.normaliserNom(nom) || e.id === idSouhaite);
    if (existante) return existante.id;
    etiquettes.push({ id: idSouhaite, nom, couleur: L.COULEURS_ETIQUETTES[etiquettes.length % L.COULEURS_ETIQUETTES.length] });
    return idSouhaite;
  };
  const idAInterviewer = () => idPour('À interviewer JTBD', 'a_interviewer_jtbd');
  const idInterviewe = () => idPour('Interviewé JTBD', 'interviewe_jtbd');
  const ajouts = aConvertir.map((p) => {
    const ajout = [];
    if ((p.roles || []).includes('partenaire')) ajout.push(idPour('Partenaire', 'partenaire'));
    if (p.dateInterviewJtbd) ajout.push(idInterviewe());
    else if ((p.roles || []).includes('interview_jtbd')) ajout.push(idAInterviewer());
    return ajout;
  });
  const idVue = vue ? idAInterviewer() : null;
  if (etiquettes.length !== etat.etiquettes.length) await enregistrerEtiquettes(etiquettes);
  for (const [i, p] of aConvertir.entries()) {
    await majPersonne(p.id, { etiquettes: [...new Set([...(p.etiquettes || []), ...ajouts[i]])], roles: [], dateInterviewJtbd: null });
  }
  if (vue) {
    await enregistrerFiltres(etat.filtres.map((f) => {
      if (!f.criteres?.roles?.length && !f.criteres?.jtbd) return f;
      const { roles, jtbd, ...reste } = f.criteres;
      return { ...f, criteres: { ...reste, etiquettes: [...new Set([...(reste.etiquettes || []), idVue])] } };
    }));
  }
}

export function cheminDeBase() {
  return cheminBase;
}

/** Nom de l'espace : « Chevalier IA OS » à la racine (CRM de Jérôme), le nom de la marque chez un client. */
export function nomDeLEspace() {
  return estRacine() ? nomEspaceRacine('Chevalier IA OS') : (nomEspace || 'Mon espace');
}

export function compteCourant() {
  return compte;
}

/** Contexte des patchs de la logique métier. */
export function ctx() {
  const maintenant = new Date();
  return {
    maintenant,
    auteur: compte?.email || '',
    aujourdhui: L.aujourdhuiParis(maintenant),
    config: etat.config,
    nouvelId: (nom) => doc(collection(db, chemin(nom))).id,
  };
}

export const personne = (id) => etat.personnes.find((x) => x.id === id) || null;
export const organisation = (id) => etat.organisations.find((x) => x.id === id) || null;
export const affaire = (id) => etat.affaires.find((x) => x.id === id) || null;

/** Fiches liées d'une activité ou d'une note (mode test : le repère est hérité à la création). Un projet de test passe `test: true` par l'appelant (ce module ne voit pas les projets). */
const parentsDe = (liens = {}) => ({ personne: personne(liens.personneId), organisation: organisation(liens.organisationId), affaire: affaire(liens.affaireId) });

/** Activités rattachées à une personne, une organisation ou une affaire ({ personneId } | { organisationId } | { affaireId }). */
export function activitesDe(lien) {
  const [cle, id] = Object.entries(lien)[0];
  return etat.activites.filter((a) => a[cle] === id);
}

const signatures = {};
const CHAMPS_VOLATILS = new Set(['modifieLe', 'modifiePar', 'creeLe']);

/** Empreinte des données affichables : sans les horodatages serveur qui se précisent après coup. */
function signature(docs) {
  return JSON.stringify(docs, (cle, valeur) => (CHAMPS_VOLATILS.has(cle) ? undefined : valeur));
}

function lireDocs(snap) {
  return snap.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }));
}

/** Membres assignables d'un espace client d'après la liste `equipe` de sa fiche : les éditeurs, identifiés par leur adresse. */
export function membresDeEquipe(liste) {
  const nom = (email) => { const t = String(email).split('@')[0].replace(/[._-]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : String(email); };
  return (Array.isArray(liste) ? liste : []).filter((m) => m?.role === 'editeur' && m.email)
    .map((m) => ({ id: String(m.email).toLowerCase(), libelle: nom(m.email), email: String(m.email).toLowerCase() }));
}

// Quand seul un horodatage serveur se précise (modifieLe, creeLe), les données affichées ne changent pas :
// on met l'état à jour sans prévenir les écrans (pas de nouveau rendu, donc pas de glisser déposer interrompu).
function ecouterListe(nom, cle) {
  // `includeMetadataChanges` pour les contacts : sans lui, une liste vide confirmée par le serveur après le « rien » du cache n'arriverait jamais.
  desabonnements.push(onSnapshot(collection(db, chemin(nom)), { includeMetadataChanges: cle === 'personnes' }, (snap) => {
    const nouvelleLecture = cle === 'personnes' && !etat.personnesLues && !snap.metadata.fromCache;
    if (nouvelleLecture) etat.personnesLues = true;
    const docs = lireDocs(snap);
    const sig = signature(docs);
    const inchange = etat.pret[cle] && signatures[cle] === sig;
    etat[cle] = docs;
    signatures[cle] = sig;
    etat.pret[cle] = true;
    repere('lecture'); // première lecture de données de la session (repères du chargement : js/os/reperes.js)
    if (!inchange || nouvelleLecture) notifier();
  }, (e) => {
    console.warn(`${nom} indisponible`, e.code);
    if (cle === 'personnes') { etat.personnesRefusees = true; notifier(); }
  }));
}

function ecouterParametres() {
  // `includeMetadataChanges` : un espace neuf ouvert connexion coupée reçoit d'abord « rien » du cache, puis « rien » du serveur ; sans lui, ce second « rien » n'arriverait jamais.
  desabonnements.push(onSnapshot(collection(db, chemin('crm_parametres')), { includeMetadataChanges: true }, (snap) => {
    const docs = Object.fromEntries(snap.docs.map((d) => [d.id, d.data({ serverTimestamps: 'estimate' })]));
    const nouvelleLecture = !etat.parametresLus && !snap.metadata.fromCache;
    if (nouvelleLecture) etat.parametresLus = true;
    const sig = JSON.stringify(docs);
    if (!nouvelleLecture && etat.pret.parametres && signatures.parametres === sig) return; // seules les métadonnées ont changé
    signatures.parametres = sig;
    const tri = (items) => [...(items || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
    etat.offres = tri(docs.offres?.items);
    etat.secteurs = docs.listes?.secteurs || [];
    etat.sources = docs.listes?.sources || [];
    etat.etiquettes = tri(docs.etiquettes?.items);
    // Les filtres enregistrés de la version 1.0.0 (sans "version: 2") ne servent plus : ignorés.
    etat.filtres = docs.filtres?.version === 2 ? tri(docs.filtres.items) : [];
    etat.modelesAffaire = tri(docs.modeles_affaire?.items);
    etat.reglages = { ...reglagesDepart(), ...(docs.reglages || {}) };
    etat.config = L.construireConfig({ ...docs, reglages: etat.reglages }, { racine: configJerome(), membres: membresEspace() });
    // Chez un client (plateforme ou maison neutre) : jamais l'image de Charles (réservée à Jérôme) ; le logo de l'espace sert d'image tant que la case n'est pas décochée (2.8.0).
    const imageCharles = !configJerome() && etat.reglages.imageCelebration === L.IMAGE_CELEBRATION_JEROME;
    configurerCelebrations({
      actif: etat.config.options.celebrations, prenom: etat.reglages.prenomCelebration,
      image: imageCharles ? '' : etat.reglages.imageCelebration, logo: !estRacine() && etat.reglages.logoCelebration !== false,
    });
    parametresCrees = etat.parametresLus && !!docs.listes && !!docs.etiquettes && !!docs.filtres;
    etat.pret.parametres = true;
    // Un lecteur d'un client (compte.ecrit === false, chantier 7) ne crée pas les paramètres de départ : les règles le refuseraient. Le CRM de Jérôme n'a pas ce champ.
    if (!snap.metadata.fromCache && compte?.ecrit !== false) initialiserParametres(docs);
    notifier();
  }, (e) => console.warn('Paramètres indisponibles', e.code)));
}

export function demarrer(compteConnecte, base = '', options = {}) {
  const voulues = options.noyau ? CLES_NOYAU : CLES_COMPLET;
  const nouvelleBase = normaliserBase(base);
  // Jamais deux jeux d'écouteurs : un autre espace ou un autre compte arrête tout avant de repartir.
  if (ecoutes.length && (cheminBase !== nouvelleBase || compte?.email !== compteConnecte?.email)) arreter();
  compte = compteConnecte;
  cheminBase = nouvelleBase;
  // Une option absente (null, undefined ou '') garde la valeur en place : après arreter() elles valent null et '', comme avant le socle.
  equipe = options.equipe || equipe;
  nomEspace = options.nomEspace || nomEspace;
  for (const cle of voulues) {
    if (ecoutes.includes(cle)) continue; // déjà démarré
    ecoutes.push(cle);
    if (cle === 'parametres') ecouterParametres(); else ecouterListe(COLLECTIONS_ECOUTEES[cle], cle);
  }
}

export function arreter() {
  desabonnements.forEach((f) => f());
  desabonnements = [];
  ecoutes = [];
  for (const cle of ['personnes', 'organisations', 'affaires', 'activites']) etat[cle] = [];
  for (const cle of Object.keys(etat.pret)) etat.pret[cle] = false;
  etat.parametresLus = false;
  etat.personnesLues = false;
  etat.personnesRefusees = false;
  for (const cle of Object.keys(signatures)) delete signatures[cle];
  initialisation = false;
  seance += 1;
  migrationRolesLancee = false;
  parametresCrees = false;
  compte = null;
  cheminBase = '';
  equipe = null;
  nomEspace = '';
  etat.config = L.CONFIG_NEUTRE;
  etat.modelesAffaire = [];
  // Décision prise seul : les paramètres de l'espace précédent ne survivent pas à l'arrêt (sinon le socle seul afficherait les offres d'un autre compte).
  etat.offres = []; etat.secteurs = []; etat.sources = []; etat.etiquettes = []; etat.filtres = [];
  etat.reglages = { ...L.REGLAGES_NEUTRES };
}

/**
 * Réglages de départ : à la racine, ceux de Jérôme ; chez un client, un jeu neutre (pas de compte GitHub ni de dossier, options éteintes,
 * début d'activité = ce mois-ci).
 */
const reglagesDepart = () => (configJerome() ? L.REGLAGES_JEROME : { ...L.REGLAGES_NEUTRES, debutActivite: L.moisCourant() });

/** Valeurs de départ de tous les documents de paramètres de cet espace. */
const parametresDepart = () => L.parametresDepart({ racine: configJerome(), moisCourant: L.moisCourant() });

/**
 * Premier lancement : crée les documents de paramètres manquants (ou périmés) avec les valeurs de départ de l'espace (Jérôme à la racine, jeu neutre
 * chez un client). Les nouveaux documents (étapes, phases, modèles d'affaire) sont créés de la même façon dans la base de Jérôme, qui n'a rien à faire :
 * ses étapes et phases gardent leurs identifiants et leurs noms. Les interrupteurs absents du document « reglages » y sont ajoutés (sans toucher au reste).
 */
async function initialiserParametres(existants) {
  const depart = parametresDepart();
  const manquants = Object.keys(depart).filter((id) => {
    if (!existants[id]) return true;
    return id === 'filtres' && existants[id].version !== 2;
  });
  const reglagesIncomplets = existants.reglages && L.CLES_OPTIONS.some((k) => typeof existants.reglages[k] !== 'boolean');
  if ((!manquants.length && !reglagesIncomplets) || initialisation) return;
  initialisation = true;
  // Déconnexion ou changement de compte en cours de route : arreter() vide le chemin de base, chemin() viserait alors la racine (refusée chez un client).
  // Les documents sont donc désignés au départ, avant toute attente, et tout s'arrête dès que la séance est close (rien n'est écrit après).
  const maSeance = seance;
  const refs = new Map(manquants.map((id) => [id, doc(db, chemin('crm_parametres'), id)]));
  const refReglages = doc(db, chemin('crm_parametres'), 'reglages');
  for (const id of manquants) {
    if (maSeance !== seance) return;
    const ref = refs.get(id);
    await runTransaction(db, async (t) => {
      const s = await t.get(ref);
      if (maSeance !== seance) throw new Error('Séance close'); // pas de validation après la déconnexion
      if (!s.exists() || (id === 'filtres' && s.data().version !== 2)) t.set(ref, depart[id]);
    }).catch((e) => console.warn('Initialisation des paramètres', e.code ?? e.message));
  }
  if (maSeance !== seance) return;
  if (reglagesIncomplets) {
    const manque = Object.fromEntries(Object.entries({ ...Object.fromEntries(L.CLES_OPTIONS.map((k) => [k, depart.reglages[k]])), prenomCelebration: depart.reglages.prenomCelebration, imageCelebration: depart.reglages.imageCelebration })
      .filter(([k]) => existants.reglages[k] === undefined));
    if (Object.keys(manque).length) await setDoc(refReglages, manque, { merge: true }).catch((e) => console.warn('Initialisation des options', e.code));
  }
}

// ---------------------------------------------------------------- outils d'écriture
// Les règles (quoi écrire) sont dans logique.js (plans, partagés avec le serveur MCP) ; ici : exécuter un plan et lire ce qu'il faut.

// `executer`, `lireJournal` et `lireCopieJournal` vivent dans la coque (js/os/journal-donnees.js) depuis le 11/11/2026 : un seul journal pour tous les modules.
// Ils sont ré-exportés ici sous les mêmes noms, donc les appels `executer(...)` de ce fichier, de Devis et de Projets (`CRM.executer`) ne changent pas.
export { executer, lireJournal, lireCopieJournal };

/** Activités, notes et événements qui portent un lien `champ` = id : [{ collection, id, personneId, organisationId, affaireId }]. */
async function liensDe(champ, id) {
  const noms = ['crm_activites', 'crm_notes', 'crm_evenements'];
  const reponses = await Promise.all(noms.map((nom) => getDocs(query(collection(db, chemin(nom)), where(champ, '==', id)))));
  return reponses.flatMap((r, i) => r.docs.map((d) => ({
    collection: noms[i], id: d.id, personneId: d.data().personneId ?? null, organisationId: d.data().organisationId ?? null, affaireId: d.data().affaireId ?? null,
    projetId: d.data().projetId ?? null,
  })));
}

/** Projets liés à une fiche (`champ` = personneId, organisationId ou affaireId) : gardés quand la fiche disparaît, seul leur lien est vidé. */
async function projetsLies(champ, id) {
  const r = await getDocs(query(collection(db, chemin('projets_projets')), where(champ, '==', id)));
  return r.docs.map((d) => ({ id: d.id, affaireId: d.data().affaireId ?? null, personneId: d.data().personneId ?? null, organisationId: d.data().organisationId ?? null }));
}

// ---------------------------------------------------------------- fil d'une fiche (notes et événements)

/**
 * Écoute les notes et les événements liés à une fiche. lien : { personneId } | { organisationId } | { affaireId }.
 * Une seule condition (égalité) par requête ; rappel({ notes, evenements }) à chaque changement.
 */
export function ecouterFil(lien, rappel) {
  const [cle, id] = Object.entries(lien)[0];
  const donnees = { notes: [], evenements: [] };
  const abonner = (nom, champ) => onSnapshot(query(collection(db, chemin(nom)), where(cle, '==', id)), (snap) => {
    donnees[champ] = lireDocs(snap);
    rappel({ ...donnees });
  }, (e) => console.warn(`${nom} indisponible`, e.code));
  const arrets = [abonner('crm_notes', 'notes'), abonner('crm_evenements', 'evenements')];
  return () => arrets.forEach((f) => f());
}

// ---------------------------------------------------------------- personnes

export async function creerPersonne(valeurs) {
  const plan = L.planCreerPersonne(L.heriterTest(avecModeTest(valeurs), { organisation: organisation(valeurs.organisationId) }), ctx());
  await executer(plan.ecritures, 'creerPersonne');
  return plan.id;
}

export async function majPersonne(id, patch) {
  await executer(L.planMajPersonne(id, patch).ecritures, 'majPersonne');
}

/** Change l'organisation d'une personne ; ses affaires gardent leur propre organisation. */
export async function lierPersonneOrganisation(personneId, organisationId) {
  await majPersonne(personneId, { organisationId: organisationId || null });
}

export async function emailEnvoye(personneId) {
  const p = personne(personneId);
  if (!p) return;
  await executer(L.planEmailEnvoye(p, ctx()).ecritures, 'emailEnvoye');
}

export async function marquerOppositionPersonne(personneId, coche) {
  const p = personne(personneId) || { id: personneId, organisationId: null };
  await executer(L.planOppositionPersonne(p, coche, ctx()).ecritures, 'marquerOppositionPersonne');
}

/**
 * Supprime définitivement une personne. choix : "affaires" (supprime aussi ses affaires) ou "conserver"
 * (ses affaires restent, rattachées à leur organisation seule). Ses activités, notes et événements suivent.
 */
export async function supprimerPersonne(id, choix) {
  if (estNoyau()) throw new Error('Supprimer une fiche demande le module Affaires : ses affaires, activités et notes sont à traiter en même temps.');
  const liens = await liensDe('personneId', id);
  const projets = await projetsLies('personneId', id);
  if (choix === 'affaires') {
    for (const a of etat.affaires.filter((x) => x.personneId === id)) {
      liens.push(...await liensDe('affaireId', a.id));
      projets.push(...await projetsLies('affaireId', a.id));
    }
  }
  await executer(L.planSupprimerPersonne({ personneId: id, choix, affaires: etat.affaires, liens, projets }).ecritures, 'supprimerPersonne');
}

// ---------------------------------------------------------------- organisations

export async function creerOrganisation(valeurs) {
  const plan = L.planCreerOrganisation(avecModeTest(valeurs), ctx());
  await executer(plan.ecritures, 'creerOrganisation');
  return plan.id;
}

export async function majOrganisation(id, patch) {
  await executer(L.planMajOrganisation(id, patch).ecritures, 'majOrganisation');
}

/** Refus (Error) tant que l'organisation a des personnes ou des affaires. */
export async function supprimerOrganisation(id) {
  if (estNoyau()) throw new Error('Supprimer une fiche demande le module Affaires : ses affaires, activités et notes sont à traiter en même temps.');
  const plan = L.planSupprimerOrganisation({
    organisationId: id, personnes: etat.personnes, affaires: etat.affaires, liens: await liensDe('organisationId', id), projets: await projetsLies('organisationId', id),
  });
  if (plan.refus) throw new Error(plan.refus);
  await executer(plan.ecritures, 'supprimerOrganisation');
}

// ---------------------------------------------------------------- affaires

/** `modeleId` (facultatif) : un modèle d'affaire des Réglages ; il préremplit l'affaire et crée ses activités types. */
export async function creerAffaire(valeurs, { modeleId = null } = {}) {
  const modele = modeleId ? etat.modelesAffaire.find((m) => m.id === modeleId) ?? null : null;
  const plan = L.planCreerAffaire(avecModeTest(valeurs), { personnes: etat.personnes, organisations: etat.organisations, modele }, ctx());
  await executer(plan.ecritures, 'creerAffaire');
  return plan.id;
}

export async function majAffaire(id, patch) {
  await executer(L.planMajAffaire(id, patch, { avant: affaire(id), ctx: ctx() }).ecritures, 'majAffaire');
}

async function appliquer(plan, outil) {
  await executer(plan.ecritures, outil);
  return plan;
}

/** Changement d'étape ; renvoie { erreurs, patch, evenements, suggestion }. */
export async function changerEtapeAffaire(id, etape, options = {}) {
  const a = affaire(id);
  if (!a) throw new Error('Affaire introuvable');
  return appliquer(L.planChangerEtape(a, etape, ctx(), options), 'changerEtape');
}

/** Affaire perdue ; renvoie { erreurs, patch, evenements }. */
export async function marquerAffairePerdue(id, saisie) {
  const a = affaire(id);
  if (!a) throw new Error('Affaire introuvable');
  return appliquer(L.planMarquerPerdue(a, saisie, ctx()), 'marquerAffairePerdue');
}

export async function rouvrir(id) {
  return appliquer(L.planRouvrirAffaire(affaire(id), ctx()), 'rouvrir');
}


export async function archiverAffaire(id, archive = true) {
  await majAffaire(id, { archive });
}

export async function supprimerAffaire(id) {
  await executer(L.planSupprimerAffaire({ affaireId: id, liens: await liensDe('affaireId', id), projets: await projetsLies('affaireId', id) }).ecritures, 'supprimerAffaire');
}

// ---------------------------------------------------------------- activités

export async function creerActivite(valeurs) {
  const plan = L.planCreerActivite(L.heriterTest(avecModeTest(valeurs), parentsDe(valeurs)), ctx());
  await executer(plan.ecritures, 'creerActivite');
  return plan.id;
}

/** « J'ai relancé » (Accueil) : une activité email déjà faite sur la personne ou l'affaire de la ligne. */
export async function enregistrerRelance(ligne) {
  const test = L.heriterTest(avecModeTest({}), parentsDe(ligne)).test === true;
  const plan = L.planRelanceFaite(ligne, ctx(), { test });
  await executer(plan.ecritures, 'enregistrerRelance');
  return plan.id;
}

export async function marquerActiviteFaite(id) {
  const a = etat.activites.find((x) => x.id === id);
  if (!a) return null;
  await executer(L.planActiviteFaite(a, ctx()).ecritures, 'marquerActiviteFaite');
  return a;
}

export async function majActivite(id, patch) {
  await executer(L.planMajActivite(id, patch).ecritures, 'majActivite');
}

export async function supprimerActivite(id) {
  await executer(L.planSupprimerActivite(id).ecritures, 'supprimerActivite');
}

// ---------------------------------------------------------------- notes

export async function creerNote(texte, liens) {
  const plan = L.planCreerNote(texte, L.heriterTest(avecModeTest(liens), parentsDe(liens)), ctx());
  await executer(plan.ecritures, 'creerNote');
  return plan.id;
}

export async function majNote(id, texte) {
  await executer(L.planMajNote(id, texte).ecritures, 'majNote');
}

export async function epinglerNote(id, epinglee) {
  await executer(L.planEpinglerNote(id, epinglee).ecritures, 'epinglerNote');
}

/** « Annuler » après une suppression : la fiche supprimée revient telle qu'elle était (même identifiant). */
export async function restaurerActivite(a) { const { etat: _calcule, ...activite } = a; await executer(L.planRestaurerDocument(L.COLLECTIONS_PLAN.activites, activite).ecritures, 'restaurerActivite'); } // `etat` est calculé à l'affichage : il n'est pas rangé dans la base
export async function restaurerNote(n) { const { deAffaire, ...note } = n; await executer(L.planRestaurerDocument(L.COLLECTIONS_PLAN.notes, note).ecritures, 'restaurerNote'); }

export async function supprimerNote(id) {
  await executer(L.planSupprimerNote(id).ecritures, 'supprimerNote');
}

// ---------------------------------------------------------------- paramètres

/** Une liste se réécrit en entier à partir de ce qu'on a en mémoire : tant que la base n'a pas répondu, ce vide remplacerait ce qui est enregistré. */
function exigerParametresLus() {
  if (!etat.parametresLus) throw new Error('Réglages pas encore lus : rien n’est écrit');
}

export async function majParametre(id, donnees) {
  // « reglages » : seuls les champs donnés changent ; la liste des sous-dossiers, elle, est réécrite en entier comme les autres documents.
  if (id !== 'reglages' || 'sousDossiersDrive' in donnees) exigerParametresLus();
  await setDoc(doc(db, chemin('crm_parametres'), id), donnees, { merge: true });
}

export async function enregistrerOffres(items) {
  await majParametre('offres', { items: items.map((o, i) => ({ ...o, ordre: i + 1 })) });
}

export async function enregistrerListes(listes) {
  await majParametre('listes', { secteurs: etat.secteurs, sources: etat.sources, ...listes });
}

/** Ajoute une valeur à la liste des secteurs ou des sources (création à la volée depuis un champ intelligent). */
export async function ajouterValeurListe(nomListe, valeur) {
  const v = L.nettoyerEspaces(valeur);
  const existante = etat[nomListe] || [];
  if (!v || existante.some((x) => L.normaliserNom(x) === L.normaliserNom(v))) return v;
  await enregistrerListes({ [nomListe]: [...existante, v] });
  return v;
}

export async function enregistrerEtiquettes(items) {
  await majParametre('etiquettes', { items: items.map((e, i) => ({ ...e, ordre: i + 1 })) });
}

/** Crée une étiquette à la volée ; renvoie son identifiant. */
export async function creerEtiquette(nom) {
  const n = L.nettoyerEspaces(nom);
  const existante = etat.etiquettes.find((e) => L.normaliserNom(e.nom) === L.normaliserNom(n));
  if (existante) return existante.id;
  const base = L.normaliser(n).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'etiquette';
  let id = base;
  for (let i = 2; etat.etiquettes.some((e) => e.id === id); i++) id = `${base}_${i}`;
  await enregistrerEtiquettes([...etat.etiquettes, { id, nom: n, couleur: L.couleurEtiquetteSuivante(etat.etiquettes) }]);
  return id;
}

export async function enregistrerFiltres(items) {
  await majParametre('filtres', { items, version: 2 });
}

export async function enregistrerReglages(patch) {
  await majParametre('reglages', patch);
}

/** Étapes de vente / phases de projet : le contrôle (validerEmplacements) se fait avant, dans l'écran des Réglages. */
export async function enregistrerEtapes(items, roleGagnee) {
  exigerParametresLus();
  await setDoc(doc(db, chemin('crm_parametres'), 'etapes'), L.documentEmplacements(items, roleGagnee, 'etape'));
}
export async function enregistrerPhases(items, roleCloture) {
  exigerParametresLus();
  await setDoc(doc(db, chemin('crm_parametres'), 'phases'), L.documentEmplacements(items, roleCloture, 'phase'));
}
export async function enregistrerModelesAffaire(items) {
  await majParametre('modeles_affaire', { items: items.map((m, i) => ({ ...m, ordre: i + 1 })) });
}

export async function noterExportComplet() {
  await majParametre('reglages', { dernierExport: serverTimestamp() });
}

export async function noterExportContacts() {
  await majParametre('reglages', { dernierExportContacts: serverTimestamp() });
}

/** Lit toutes les collections du CRM (sauvegarde complète) : { nom: [documents avec id] }. `avertissements` : voir collectionsParNoms. */
export async function toutesLesCollections({ avertissements } = {}) {
  // Les relevés hebdomadaires des posts ne sont pas une table déclarée du module (écrits par le serveur seul) : Buffer ne les redonne pas, ils partent quand même.
  return collectionsParNoms([...COLLECTIONS_CRM, 'reseauxsociaux_mesures'], { avertissements });
}

/**
 * Lit les collections nommées (chemin de l'espace compris) : { nom: [documents avec id] }. Sert aux exports par module.
 * Une collection rangée ailleurs que dans Firestore (source déclarée par son module, os/sources-export.js : le catalogue de Devis en mode base) est remplacée
 * par ce que rend sa source ; une source en échec fait échouer l'export. `avertissements` (tableau) reçoit les messages d'un fichier incomplet.
 */
export async function collectionsParNoms(noms, { avertissements = [] } = {}) {
  const sortie = {};
  const partage = new Map(); // une lecture de la base par fichier, même pour deux collections d'une même source
  for (const nom of noms) {
    const snap = await getDocs(collection(db, chemin(nom)));
    sortie[nom] = await appliquerSourceExport(nom, snap.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })), avertissements, partage);
  }
  return sortie;
}
