// Outils communs aux parcours : émulateurs, SDK Firebase servi localement, connexion, journal de la console.
import { test as base, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { portsCourants } from '../ports.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { ERREUR_SESSION_EMULATEUR } from './_erreurs-console.js';

// Un projet Firebase par worker Playwright (sur le même émulateur) : deux workers ne voient jamais les données l'un de l'autre.
// Hors Playwright (TEST_PARALLEL_INDEX absent), le projet d'avant.
const PORTS = portsCourants();
const INDEX_WORKER = process.env.TEST_PARALLEL_INDEX;
const PROJET_DE_BASE = 'demo-chevalier-ia-os';
export const PROJET = INDEX_WORKER === undefined ? PROJET_DE_BASE : `${PROJET_DE_BASE}-w${INDEX_WORKER}`;
const HOTE_FIRESTORE = process.env.FIRESTORE_EMULATOR_HOST || `127.0.0.1:${PORTS.firestore}`;
const HOTE_AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || `127.0.0.1:${PORTS.auth}`;
export const FIRESTORE = `http://${HOTE_FIRESTORE}`;
export const AUTH = `http://${HOTE_AUTH}`;
const separer = (h) => ({ hote: h.slice(0, h.lastIndexOf(':')), port: Number(h.slice(h.lastIndexOf(':') + 1)) });
/** Ce que l'appli lit (window.__emulateurs) en mode test pour parler au bon projet et aux bons ports. */
export const EMULATEURS_APPLI = { projet: PROJET, auth: separer(HOTE_AUTH), firestore: separer(HOTE_FIRESTORE), sansPrechargementEcrans: true }; // sansPrechargementEcrans : crochet lu par js/main.js et js/os/espace-modules.js (chargement-prechargement.spec.js le rallume)
export const JEROME = 'jerome.chevalier@gmail.com';
/** Le compte d'essai du titulaire, sous un nom neutre (à préférer dans les nouveaux tests). */
export const COMPTE_TITULAIRE = JEROME;
export const CHARLES = 'jeromebot.chevalierbot@gmail.com';
export const URL_APP = '/?emulateurs=1';
/** Fiche reglages_maison/maison des parcours (chantier 0) : les mêmes comptes qu'avant (Jérôme et Charles ; Jérôme seul pour la Console et la base). */
const FICHE_PARCOURS = Object.freeze({
  comptes_autorises: [JEROME, CHARLES], comptes_jerome_seul: [JEROME], super_admins: [JEROME, CHARLES], comptes_oauth_autorises: [JEROME, CHARLES],
  proprietaire_par_defaut: JEROME, n8n_url: `https://${['n8n', 'chevalier-ia', 'fr'].join('.')}`, projet_plateforme_lie: '',
});

/** reglages_maison/ecran des parcours : les noms et portraits d'avant le chantier 0. */
export const ECRAN_PARCOURS = Object.freeze({
  personnes: [{ email: JEROME, nom: 'Jérôme', portrait: 'assets/jerome-portrait.png' }, { email: CHARLES, nom: 'Charles', portrait: 'assets/charles-portrait.png' }],
  comptes_jerome_seul: [JEROME],
});

const DOSSIER_FIREBASE = fileURLToPath(new URL('../node_modules/firebase/', import.meta.url));

// ---------------------------------------------------------------- émulateurs

/**
 * Vide les données du projet de CE worker. Les comptes Auth sont vidés seulement quand un seul worker travaille :
 * l'émulateur Auth range toujours les connexions du navigateur dans son projet par défaut, partagé entre workers
 * (les vider en plein test d'un autre worker le déconnecterait). Les comptes de test sont identiques d'un test à l'autre.
 */
export async function reinitialiser({ viderAuth = true } = {}) {
  const r1 = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}/databases/(default)/documents`, { method: 'DELETE' });
  const r2 = viderAuth ? await fetch(`${AUTH}/emulator/v1/projects/${PROJET_DE_BASE}/accounts`, { method: 'DELETE' }) : { ok: true };
  if (!r1.ok || !r2.ok) throw new Error('Réinitialisation des émulateurs impossible');
  // Chantier 0 (25/11/2026) : les règles lisent les comptes dans reglages_maison/maison ; sans elle, tout est refusé. Recréée tout de suite après l'effacement.
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE_FIRESTORE, fiche: FICHE_PARCOURS });
  // Partie navigateur (26/11/2026) : l'écran lit « public » avant la connexion et « ecran » (noms, portraits, Jérôme seul) après.
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE_FIRESTORE, document: 'ecran', fiche: ECRAN_PARCOURS });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE_FIRESTORE, document: 'public', fiche: { mode_crm: true } });
}

function versValeur(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(versValeur) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, versValeur(x)])) } };
  return { stringValue: String(v) };
}

function depuisValeur(v) {
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(depuisValeur);
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, depuisValeur(x)]));
  return v.stringValue;
}

const ENTETES_ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

/** Écrit un document en contournant les règles (compte "owner" de l'émulateur). */
export async function ecrireDocument(chemin, donnees) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJET}/databases/(default)/documents/${chemin}`, {
    method: 'PATCH',
    headers: ENTETES_ADMIN,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(donnees).map(([k, v]) => [k, versValeur(v)])) }),
  });
  if (!r.ok) throw new Error(`Écriture impossible : ${chemin} ${await r.text()}`);
}

export async function lireDocument(chemin) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJET}/databases/(default)/documents/${chemin}`, { headers: ENTETES_ADMIN });
  if (r.status === 404) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, depuisValeur(v)]));
}

export async function listerDocuments(collection) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJET}/databases/(default)/documents/${collection}?pageSize=300`, { headers: ENTETES_ADMIN });
  const d = await r.json();
  return (d.documents || []).map((doc) => ({
    id: doc.name.split('/').pop(),
    ...Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, depuisValeur(v)])),
  }));
}

/** Jour civil à Paris décalé de n jours ("AAAA-MM-JJ"). */
export function jour(n = 0) {
  const d = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Crée une personne directement dans l'émulateur (contourne l'interface). */
export async function creerPersonne(id, valeurs = {}) {
  const maintenant = new Date();
  const emails = valeurs.emails || [];
  const nom = (valeurs.nom || 'Personne test').trim();
  const espace = nom.indexOf(' ');
  const doc = {
    nom, prenom: espace === -1 ? '' : nom.slice(0, espace), nomFamille: espace === -1 ? nom : nom.slice(espace + 1), organisationId: null, telephones: [], emails,
    emailsNormalises: emails.map((e) => e.valeur.toLowerCase()), etiquettes: [],
    ville: '', linkedin: '', siteWeb: '', source: '', oppositionProspection: false, dateOpposition: null, archive: false,
    proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME, ...valeurs,
  };
  await ecrireDocument(`crm_personnes/${id}`, doc);
  return doc;
}

export async function creerOrganisation(id, valeurs = {}) {
  const maintenant = new Date();
  const doc = {
    nom: 'Organisation test', adresse: '', ville: '', siteWeb: '', secteur: '', taille: '', etiquettes: [], archive: false,
    proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME, ...valeurs,
  };
  await ecrireDocument(`crm_organisations/${id}`, doc);
  return doc;
}

export async function creerAffaire(id, valeurs = {}) {
  const maintenant = new Date();
  const etape = valeurs.etape || 'premier_contact';
  const doc = {
    titre: 'Affaire test', personneId: null, organisationId: null, etape,
    statut: ['gagne', 'facture_envoyee', 'facture_payee'].includes(etape) ? 'gagnee' : 'ouverte', priorite: 'tiede', montant: null, offreId: null,
    dureeJours: null, source: '', besoin: '', dateEntreeEtape: maintenant, datesEtapes: { [etape]: maintenant }, raisonPerdue: '',
    raisonPerdueDetail: '', dateReveil: null, encaissements: [], documents: [], projetId: null, archive: false,
    proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME, ...valeurs,
  };
  await ecrireDocument(`crm_affaires/${id}`, doc);
  return doc;
}

export async function creerProjet(id, valeurs = {}) {
  const maintenant = new Date();
  const phase = valeurs.phase || 'lancement';
  const doc = {
    titre: 'Projet test', affaireId: null, personneId: null, organisationId: null, phase, statut: 'actif', dateDebut: jour(0), dateFin: null,
    modeleId: null, offreId: null, dateEntreePhase: maintenant, datesPhases: { [phase]: maintenant }, documents: [], factures: [], urlGithub: '', urlDossier: '',
    archive: false,
    proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME, ...valeurs,
  };
  await ecrireDocument(`projets_projets/${id}`, doc);
  return doc;
}

export async function creerTacheProjet(id, valeurs = {}) {
  const doc = {
    titre: 'Tâche test', projetId: 'pr1', phase: 'lancement', ordre: 1, date: null, heure: '', fait: false, dateFait: null, assigneA: 'jerome',
    auteur: JEROME, creeLe: new Date(), ...valeurs,
  };
  await ecrireDocument(`projets_taches/${id}`, doc);
  return doc;
}

export async function creerActivite(id, valeurs = {}) {
  const doc = {
    type: 'tache', titre: 'Activité test', date: jour(0), heure: '', fait: false, dateFait: null,
    personneId: null, organisationId: null, affaireId: null, auteur: JEROME, creeLe: new Date(), ...valeurs,
  };
  await ecrireDocument(`crm_activites/${id}`, doc);
  return doc;
}

// ---------------------------------------------------------------- connexion (vrai parcours Google via l'émulateur Auth)

/** Ouvre l'onglet « G-Drive » (id technique « documents ») du panneau de droite (fiche affaire ou projet) : liste, boutons d'ajout et dossier de travail y sont. */
export async function ouvrirDocuments(page) {
  const onglet = page.locator('.compositeur [data-onglet="documents"]');
  if ((await onglet.getAttribute('aria-selected')) !== 'true') await onglet.click();
  await expect(page.locator('.compositeur [role="tabpanel"][aria-label="G-Drive"]')).toBeVisible();
}

/** Sur une fiche affaire ou projet : ouvre l'onglet « Documents » s'il existe (les autres fiches n'en ont pas). */
export async function ouvrirDocumentsSiPresent(page) {
  if (await page.locator('.compositeur [data-onglet="documents"]').count()) await ouvrirDocuments(page);
}

export function estTelephone(page) {
  return (page.viewportSize()?.width || 1440) < 768;
}

/**
 * Connecte un compte Google fictif (émulateur Auth) sur la page déjà ouverte, sans attendre la promesse de connexion DANS page.evaluate.
 * Pourquoi : Chrome rend parfois « Promise was collected » pour une promesse attendue par page.evaluate, même quand elle s'est bien
 * résolue ; Playwright traduit ce refus par « Execution context was destroyed, most likely because of a navigation » alors qu'aucune
 * navigation n'a eu lieu (tests instables de la nuit du 27/11/2026 : R6, 4c, M14, M20…). On lance donc la connexion sans l'attendre,
 * puis on lit son état par de petites lectures synchrones. Une connexion refusée échoue toujours, avec son message.
 */
/**
 * Crochets de test ajoutés à window.__chevalierTest (émulateurs seulement), à poser AVANT d'ouvrir la page (valables à chaque chargement). `window.__chevalierTest` est créé
 * par js/os/auth.js au chargement : on attend cette affectation pour y ajouter `champs` (jamais un objet posé plus tôt, que la connexion de test prendrait pour le sien).
 */
export async function poserCrochetsDeTest(page, champs) {
  // Plusieurs appels se cumulent (ex. accueilParDefaut posé par un beforeEach, puis une panne posée par le test) : le dernier posé gagne champ par champ.
  await page.addInitScript((c) => {
    const enAttente = window.__crochetsEnAttente || (window.__crochetsEnAttente = {});
    Object.assign(enAttente, structuredClone(c));
    if (window.__crochetsPoses) return;
    window.__crochetsPoses = true;
    Object.defineProperty(window, '__chevalierTest', {
      configurable: true,
      get: () => undefined,
      set: (v) => { Object.defineProperty(window, '__chevalierTest', { value: Object.assign(v, window.__crochetsEnAttente), writable: true, configurable: true }); },
    });
  }, champs);
}

/**
 * Parcours du village : l'accueil par défaut (document « Mon accueil » absent) redevient le village, comme avant le 28/11/2026 (crochet accueilParDefaut de
 * js/os/village-preferences.js). La lecture du vrai document et le jeu par défaut (allumé chez Jérôme, éteint chez un client) ne changent pas.
 */
export async function villageParDefaut(page) {
  await poserCrochetsDeTest(page, { accueilParDefaut: 'village' });
}

/** Interrupteurs « Mon accueil » imposés pour un parcours (crochet preferencesAccueil, js/os/village-preferences.js) : remplace la lecture du document. */
export async function imposerPreferencesAccueil(page, preferences) {
  await poserCrochetsDeTest(page, { preferencesAccueil: preferences });
}

export async function connecterCompte(page, email, emailVerifie = true, reglages = null) {
  // Attendre la fin du démarrage de la page : une connexion lancée pendant le chargement (surtout en téléphone) peut être perdue.
  await page.waitForFunction(() => window.__chevalierTest && !document.querySelector('#app > .chargement'));
  await page.evaluate(([e, v, r]) => {
    const T = window.__chevalierTest;
    if (r) Object.assign(T, r);
    T.etatConnexion = 'en cours';
    T.connecter(e, v).then(() => { T.etatConnexion = 'ok'; }, (x) => { T.etatConnexion = `refusée : ${x?.message ?? x}`; });
  }, [email, emailVerifie, reglages]);
  await expect.poll(() => page.evaluate(() => window.__chevalierTest?.etatConnexion), { message: `connexion de test de ${email}` }).not.toBe('en cours');
  const etat = await page.evaluate(() => window.__chevalierTest?.etatConnexion);
  if (etat !== 'ok') throw new Error(`Connexion de test de ${email} : ${etat ?? 'page rechargée pendant la connexion'}`);
}

/**
 * Ouvre l'appli et connecte un compte Google fictif sur l'émulateur Auth.
 * (La fenêtre Google elle même a besoin d'apis.google.com : le bouton est testé à part.)
 */
export async function connecter(page, email = JEROME, { attendreAccueil = true, emailVerifie = true, route = 'crm/accueil' } = {}) {
  await page.goto(`${URL_APP}#/${route}`);
  await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, email, emailVerifie);
  if (attendreAccueil) {
    await expect(page.locator('.coquille')).toBeVisible();
    if (route === 'crm/accueil') await expect(page.locator('.grille-objectifs .objectif')).toHaveCount(5);
  }
}

/**
 * Attend que la page soit « posée » : plus aucun changement dans l'écran pendant `calmeMs` (au plus `maxMs`). Une fiche est redessinée à chaque lot de données
 * qui arrive de la base ; agir avant la fin de ces redessins, c'est cliquer sur un élément qui va être remplacé. On attend un ÉTAT (le calme), pas un délai fixe.
 */
export async function attendreCalme(page, calmeMs = 400, maxMs = 8000) {
  await page.evaluate(([calme, max]) => new Promise((resoudre) => {
    let minuteur = setTimeout(fin, calme);
    const limite = setTimeout(fin, max);
    const observateur = new MutationObserver(() => { clearTimeout(minuteur); minuteur = setTimeout(fin, calme); });
    observateur.observe(document.body, { childList: true, subtree: true, characterData: true });
    function fin() { observateur.disconnect(); clearTimeout(minuteur); clearTimeout(limite); resoudre(); }
  }), [calmeMs, maxMs]);
}

/** Ouvre le menu sur téléphone si nécessaire (il peut déjà l'être). */
export async function ouvrirMenuTelephone(page) {
  if (estTelephone(page) && !(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
}

/** Menu utilisateur (clic sur le nom, en bas à gauche) : l'ouvre, sur téléphone après avoir ouvert le menu. */
export async function ouvrirMenuUtilisateur(page) {
  await ouvrirMenuTelephone(page);
  await page.locator('.menu-compte').click();
  await expect(page.locator('.menu-pop')).toBeVisible();
}

/** Choisit une entrée du menu utilisateur par son nom (« Réglages », « Se déconnecter »…). */
export async function choisirDansMenuUtilisateur(page, nom) {
  await ouvrirMenuUtilisateur(page);
  await page.locator('.menu-pop').getByRole('menuitem', { name: nom, exact: true }).click();
}

/** Bascule le thème clair / sombre par le menu utilisateur (le menu reste ouvert, puis on le ferme avec Échap). */
export async function basculerThemeParMenu(page) {
  await ouvrirMenuUtilisateur(page);
  await page.locator('.menu-pop [data-role="bascule-theme"]').click();
  await page.keyboard.press('Escape');
}

const ENTREES_MENU_UTILISATEUR = { 'Réglages': 'Réglages', 'Journal des modifications': 'Voir le journal des modifications', 'Connecter mon ChatGPT': 'Connecter mon ChatGPT' };

/** Ouvre le menu sur téléphone si nécessaire, puis clique sur une entrée. Réglages, Journal et « Connecter mon ChatGPT » sont dans le menu utilisateur (PR B, 18/10/2026). */
export async function allerA(page, libelle) {
  if (ENTREES_MENU_UTILISATEUR[libelle]) { await choisirDansMenuUtilisateur(page, ENTREES_MENU_UTILISATEUR[libelle]); return; }
  await ouvrirMenuTelephone(page);
  const entree = page.locator('.menu-nav').getByRole('link', { name: libelle, exact: true, includeHidden: true });
  await montrerModule(page, await entree.locator('xpath=ancestor::*[@data-bloc]').getAttribute('data-bloc'));
  await entree.click();
}

/** Masque le menu du module (il est montré au premier lancement depuis le 23/12/2026) : pour une mesure faite à la largeur de page d'avant, quand le menu était replié d'office. */
export async function masquerMenu(page) {
  if (estTelephone(page) || await page.locator('.coquille[data-menu="replie"]').count()) return;
  await page.getByRole('button', { name: 'Masquer le menu' }).click();
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'replie');
  await expect.poll(() => page.evaluate(() => { const m = document.querySelector('.menu').getBoundingClientRect().right; return m < 100 && Math.abs(document.querySelector('.zone').getBoundingClientRect().left - m) < 1; })).toBe(true); // le glissement est fini
}

/** Montre l'entrée d'une adresse (« crm/personnes ») : le menu de son module, s'il n'est pas déjà affiché. */
export async function montrerEntree(page, chemin) {
  await montrerModule(page, await page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`).locator('xpath=ancestor::*[@data-bloc]').getAttribute('data-bloc'));
}

/** Montre le menu d'un module (23/12/2026 : un seul module à la fois, choisi dans la colonne de gauche) : un clic sur son bouton, ou un survol quand le menu est masqué. Rien si son menu est déjà là. */
export async function montrerModule(page, bloc) {
  if (estTelephone(page)) return; // tiroir : tous les modules à la suite
  const bouton = page.locator(`.menu-module[data-colonne-module="${bloc}"]`);
  const groupe = page.locator(`.menu-groupe[data-bloc="${bloc}"]`);
  if (!(await groupe.count()) || await groupe.isVisible()) return; // module absent de l'espace : rien à montrer, le test le dit lui-même
  if (await page.locator('.coquille[data-menu="replie"]').count()) await bouton.hover();
  else await bouton.click();
  await groupe.waitFor({ state: 'visible' });
}

/** Ouvre une section de la page Réglages par le menu de gauche (« Mon espace », « CRM »…). Sur téléphone, le menu replié s'ouvre d'abord. */
export async function ouvrirSectionReglages(page, nom) {
  const menu = page.locator('.reglages-menu');
  if (estTelephone(page)) await menu.locator('.reglages-menu-bouton').click();
  await menu.getByRole('link', { name: nom, exact: true }).click();
}

/** Les exports ont quitté les écrans (lot C) : va dans Réglages > `nom`, ouvre « Sauvegardes séparées » s'il le faut, clique le bouton `action` et rend le fichier téléchargé. */
export async function exporterDepuisReglages(page, nom, action) {
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, nom);
  const bouton = page.locator(`[data-action="${action}"]`);
  await expect(bouton).toBeAttached();
  if (!(await bouton.isVisible())) await page.locator('[data-role="sauvegardes-separees"]').click();
  const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  return fichier;
}

/** Réglages du CRM : menu principal « Réglages », puis « CRM » dans le menu de gauche (tout ce que le CRM règle est dans cette page). */
export async function allerAuxReglagesCrm(page) {
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Affaires et projets');
}

export async function valeurObjectif(page, id) {
  return Number(await page.locator(`.objectif[data-objectif="${id}"]`).getAttribute('data-valeur'));
}

// ---------------------------------------------------------------- fixture : SDK local, console, émulateurs propres

/**
 * Éditeur de devis : tape quelques lettres dans le champ « Affaire » ou « Client » et clique la suggestion dont le texte contient `texte` (par défaut la saisie).
 * (Ces champs ne sont plus des listes : on retrouve la valeur en tapant, comme dans la recherche.)
 */
export async function choisirDansChampDevis(page, champ, saisie, texte = saisie) {
  const entree = page.locator(`[data-champ="${champ}"]`);
  await entree.click();
  await entree.fill(saisie);
  await page.locator('.entete-droite .suggestions:not([hidden]) .suggestion', { hasText: texte }).first().click();
}

export const test = base.extend({
  erreursConsole: [async ({ page, context }, use, testInfo) => {
    // Avant le chargement de l'appli : projet et ports de ce worker (lus par js/os/firebase.js en mode test).
    await context.addInitScript((e) => { window.__emulateurs = e; }, EMULATEURS_APPLI);
    // Blocs repliables (05/12/2026) : « À négocier » et « Coût de la hausse » de la fiche d'un fournisseur démarrent REPLIÉS pour une vraie personne. Les parcours qui lisent leur contenu les
    // trouvent ouverts : la mémoire locale est préparée comme si la personne les avait ouverts (seulement si rien n'est retenu). fiche-corrections-blocs.spec.js la vide pour tester le départ.
    await context.addInitScript(() => {
      try { if (localStorage.getItem('blocs-repliables:v1') === null) localStorage.setItem('blocs-repliables:v1', JSON.stringify({ 'fiche-fournisseur': { negociation: true, surcout: true } })); } catch { /* pas de mémoire locale : les blocs démarrent repliés */ }
    });
    // Le SDK Firebase 12.19.0 est chargé depuis gstatic dans l'appli ; pendant les tests, il est servi
    // depuis node_modules (même version) pour ne pas dépendre du réseau.
    await context.route('https://www.gstatic.com/firebasejs/12.19.0/**', async (route) => {
      const nom = new URL(route.request().url()).pathname.split('/').pop();
      try {
        const corps = await readFile(`${DOSSIER_FIREBASE}${nom}`);
        await route.fulfill({ status: 200, body: corps, headers: { 'Content-Type': nom.endsWith('.map') ? 'application/json' : 'text/javascript', 'Access-Control-Allow-Origin': '*' } });
      } catch {
        await route.fulfill({ status: 404, body: '' });
      }
    });
    // L'éditeur d'un devis demande au serveur si « Préparer l'e-mail » est branché (fonction devisPreparerEmailEtat) : aucune fonction n'existe dans le navigateur de test, donc réponse par défaut
    // « pas branché » (avec les en-têtes CORS, sinon le navigateur note une erreur dans la console). Un parcours qui veut le contraire pose sa propre route sur la page (elle passe avant celle-ci).
    const corsDefaut = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
    await context.route('**/devisPreparerEmailEtat', (route) => (route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsDefaut })
      : route.fulfill({ status: 200, headers: corsDefaut, body: JSON.stringify({ result: { branche: false } }) })));
    // Or du village (interrupteurs « Mon accueil », 27/11/2026) : l'or est branché à CHAQUE session (hors portail devis), même sans village ; toute bonne nouvelle annoncée
    // par un module appelle donc la fonction `villageOr`, qui n'existe pas dans le navigateur de test. Réponse par défaut « déjà compté » (avec CORS) ; les parcours de l'or
    // posent leur propre route sur la page (elle passe avant celle-ci).
    await context.route(/cloudfunctions\.net\/villageOr$/, (route) => (route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsDefaut })
      : route.fulfill({ status: 200, headers: corsDefaut, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, gagne: 0, raison: 'deja' } }) })));
    // Console > Conformité (28/11/2026) : l'onglet appelle `consoleConformite`, absente du navigateur de test. Réponse par défaut « aucun passage », avec CORS ;
    // tests/e2e/console-conformite.spec.js pose sa propre route sur la page (elle passe avant celle-ci).
    await context.route(/\/consoleConformite$/, (route) => (route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsDefaut })
      : route.fulfill({ status: 200, headers: corsDefaut, contentType: 'application/json', body: JSON.stringify({ result: { passage: null, lignes: [], motifs: [] } }) })));
    // Console (registre des bâtiments, 28/11/2026) : la Vue d'ensemble appelle `consoleBatiments`, qui n'existe pas dans le navigateur de test. Réponse par défaut « vide »
    // (0 appartement, registre vide : le schéma figé reste tel quel), avec CORS ; tests/e2e/console.spec.js pose sa propre route sur la page (elle passe avant celle-ci).
    await context.route(/\/consoleBatiments$/, (route) => (route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsDefaut })
      : route.fulfill({ status: 200, headers: corsDefaut, contentType: 'application/json', body: JSON.stringify({ result: { os: { projets: [] }, immeuble: { projets: [], appartements: [], total_appartements: 0 }, maisons: [], releves: {}, motifs: [] } }) })));
    // Photos de la page de connexion d'une maison (js/os/connexion-photos.js) : le dépôt n'en a jamais (maison/ est ignoré par git). Réponse par défaut :
    // le vrai 404 d'une maison sans photo (le navigateur le note dans sa console : seule exception admise par le contrôle C20 ci-dessous, ERREUR_PHOTO_ABSENTE).
    // Un parcours qui veut des photos pose sa propre route sur la page (elle passe avant celle-ci).
    await context.route(/\/maison\/connexion-\d+\.jpg(\?.*)?$/, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }));
    // La page de connexion de l'émulateur Auth charge des styles externes facultatifs.
    await context.route(/https:\/\/(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (route) =>
      route.fulfill({ status: 200, body: '', headers: { 'Content-Type': route.request().url().endsWith('.js') ? 'text/javascript' : 'text/css' } }));
    const erreurs = [];
    page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${m.text()}${m.location()?.url ? ` (${m.location().url})` : ''}`); });
    page.on('pageerror', (e) => erreurs.push(`pageerror: ${e.message}`));
    await reinitialiser({ viderAuth: testInfo.config.workers === 1 });
    await use(erreurs);
  }, { auto: true }],
});

/** 404 d'une photo de connexion absente : « Failed to load resource … 404 … (http://hôte/maison/connexion-N.jpg) », rien d'autre. */
export const ERREUR_PHOTO_ABSENTE = /status of 404 \(Not Found\) \(https?:\/\/[^/\s]+\/maison\/connexion-\d+\.jpg(\?[^)\s]*)?\)$/;

/**
 * Aléa de l'émulateur Firestore, surtout quand le Mac est chargé : il refuse (400) la PREMIÈRE lecture du canal d'écoute qu'il vient lui-même d'ouvrir (AID=0, CI=0) ;
 * le SDK rouvre un canal aussitôt et la page marche. Ce motif ne vise que cette adresse ; le contrôle, lui, excepte aussi toute session perdue (ERREUR_SESSION_EMULATEUR, _erreurs-console.js).
 * Prouvé par outils-canal-ecoute.spec.js (le refus y est provoqué exprès).
 */
export const ERREUR_ECOUTE_OUVERTURE = /status of 400 \(Bad Request\) \(http:\/\/127\.0\.0\.1:\d+\/google\.firestore\.v1\.Firestore\/Listen\/channel\?(?=\S*&RID=rpc&)(?=\S*&AID=0&CI=0&)\S*\)$/;

/** C20 : aucune erreur dans la console du navigateur pendant le parcours. */
test.afterEach(async ({ erreursConsole }, info) => {
  if (info.annotations.some((a) => a.type === 'erreurs-reseau-attendues')) return;
  // Une transaction Firestore refusée (409) pendant une écriture directe du test est rejouée par le SDK : le navigateur la note dans sa console,
  // mais ce n'est pas une erreur de l'appli (cause des échecs au hasard « 409 Conflict », voir docs/acceleration-tests-mesures.md). Toute autre erreur reste signalée.
  // Le 404 d'une photo de connexion absente (/maison/connexion-N.jpg, maison sans photo) est le fonctionnement normal : seule cette adresse est exceptée.
  // Le 400 « session perdue » du canal temps réel est un raté de l'émulateur sous charge (voir _erreurs-console.js).
  // ERREUR_ECOUTE_OUVERTURE en est un cas particulier, déjà couvert : la garder n'excepte rien de plus.
  const reelles = erreursConsole.filter((m) => !/status of 409 \(Conflict\).*documents:commit/.test(String(m)) && !ERREUR_PHOTO_ABSENTE.test(String(m)) && !ERREUR_SESSION_EMULATEUR.test(String(m)) && !ERREUR_ECOUTE_OUVERTURE.test(String(m)));
  expect(reelles, 'Erreurs dans la console du navigateur').toEqual([]);
});

/**
 * Historique d'une fiche : ouvre le bouton « Filtres », « Tout effacer » (le choix est mémorisé jusqu'au rechargement, J1), coche les types donnés, « Appliquer ».
 * `'tous'` (ou aucun type) = « Tout effacer » seul.
 */
export async function filtrerHistorique(page, ...ids) {
  const dialogue = page.getByRole('dialog');
  await page.locator('.historique [data-action="filtres"]').click();
  await dialogue.getByRole('button', { name: 'Tout effacer' }).click();
  const types = ids.filter((id) => id !== 'tous');
  if (!types.length) return;
  await page.locator('.historique [data-action="filtres"]').click();
  for (const id of types) await cocherFiltre(dialogue.locator(`input[data-cle="types"][data-valeur="${id}"]`));
  await dialogue.getByRole('button', { name: 'Appliquer' }).click();
}

/**
 * Finaliser un devis exige (31/10/2026) « Mon entreprise » complète (nom, adresse, SIRET, assurance sans crochet) et, sur le devis, un client, le début et la durée des travaux.
 * `ecrireEntrepriseComplete` pose l'entreprise (fictive) dans les réglages du module Devis ; `CHANTIER_ESSAI` se range dans le devis d'essai (`chantier`).
 */
export const CHANTIER_ESSAI = { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } };
export async function ecrireEntrepriseComplete(extra = {}) {
  await ecrireDocument('devis_parametres/reglages', {
    regimeTva: 'assujetti',
    entreprise: { nom: 'Atelier Exemple', siret: '123 456 789 00012', adresse: { ligne1: '3 rue de l’Atelier', codePostal: '75001', ville: 'Paris' }, assuranceTexte: 'Assurance décennale : Assureur Exemple, contrat numéro : 123, territorialité : France métropolitaine.' },
    ...extra,
  });
}

/** Dans l'éditeur de devis : saisit le début (2 novembre 2026) et la durée (3 semaines) des travaux sur place, comme un utilisateur (« définir », puis on quitte le champ). */
export async function poserDebutEtDuree(page) {
  await page.locator('[data-definir="debutTravaux"]').click();
  await page.locator('[data-champ="debutTravaux"]').fill('2026-11-02');
  await page.locator('.titre-document').click(); // on quitte le champ : la date remplace le mot « définir »
  await expect(page.locator('[data-definir="debutTravaux"]')).toHaveText('02/11/2026');
  await page.locator('[data-definir="duree"]').click();
  await page.locator('[data-champ="duree"]').fill('3');
  await page.locator('[data-champ="duree-unite"]').selectOption('semaine');
  await page.locator('[data-champ="duree-unite"]').press('Enter'); // Entrée referme la saisie
  await expect(page.locator('[data-definir="duree"]')).toHaveText('3 semaines');
}

export { expect };

/**
 * Coche (ou décoche, `etat = false`) une case de la fenêtre « Filtres » : si la case est dans une liste déroulante à cases encore fermée (plus de 3 choix, règle du 01/12/2026),
 * la liste est d'abord ouverte, comme le ferait l'utilisateur. Une case déjà visible (cases en ligne, liste ouverte) est cochée directement.
 */
export async function cocherFiltre(case_, etat = true) {
  if (!(await case_.isVisible())) {
    // Les listes encore fermées de la fenêtre ouverte : on les ouvre une à une jusqu'à voir la case (un getByRole ne trouve pas une case cachée, d'où la recherche par fenêtre).
    const fermees = case_.page().locator('[role="dialog"], .voile-dialogue, .dialogue-filtres').locator('[data-action="ouvrir-liste-a-cases"][aria-expanded="false"]');
    for (let n = await fermees.count(); n > 0 && !(await case_.isVisible()); n -= 1) await fermees.first().click();
  }
  if (etat) await case_.check(); else await case_.uncheck();
}

/** NG2 (17/12/2026) : « Résumé » et « Détails » de la fiche fournisseur sont REPLIÉS au départ ; ce raccourci simule une personne qui les a déjà ouverts (son choix est retenu par écran) : à poser AVANT `connecter`. */
export async function retenirResumeEtDetailsOuverts(page) {
  await page.addInitScript(() => {
    try {
      const cle = 'blocs-repliables:v1';
      const m = JSON.parse(localStorage.getItem(cle) || '{}');
      m['fiche-fournisseur'] = { ...(m['fiche-fournisseur'] || {}), resume: true, details: true };
      localStorage.setItem(cle, JSON.stringify(m));
    } catch { /* sans mémoire locale */ }
  });
}

/**
 * Règle commune des fiches (20/12/2026) : plus de gros bouton « Modifier », un petit stylo par champ modifiable. Clique le stylo du champ `champ` de la fiche `racine`
 * (un locator qui contient la fiche) ; ouvre d'abord le bloc « Résumé » s'il est replié (le stylo est dans le bloc).
 */
export async function cliquerStylo(racine, champ) {
  await ouvrirResumeFiche(racine, `[data-action="modifier-champ"][data-champ="${champ}"]`);
  await racine.locator(`[data-action="modifier-champ"][data-champ="${champ}"]`).click();
}
/** Ouvre le bloc « Résumé » de la fiche `racine` s'il est replié, une fois `selecteur` (un élément du bloc) posé dans la page. */
export async function ouvrirResumeFiche(racine, selecteur = '[data-action="modifier-champ"], [data-role="crayon-grise"]') {
  await racine.locator(selecteur).first().waitFor({ state: 'attached' });
  const bloc = racine.locator('section[data-role="fiche-bloc-resume"]');
  if (await bloc.count() && (await bloc.first().getAttribute('data-ouvert')) === '0') await bloc.first().locator('[data-action="basculer-bloc"]').click();
}

/** « + Nouveau » (25/12/2026, « bouton unique ») : la seule porte pour créer. Ouvre le menu du module affiché et choisit `libelle` ; une seule entrée : le bouton l'ouvre tout de suite. */
export async function creer(page, libelle) {
  const bouton = page.locator('[data-role="bouton-plus"], .bouton-plus-mobile').filter({ visible: true }).first();
  await bouton.click();
  if (await bouton.getAttribute('aria-haspopup') === null) return; // une seule entrée : déjà ouverte
  const menu = page.locator('.menu-pop');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: libelle, exact: true }).click();
}
