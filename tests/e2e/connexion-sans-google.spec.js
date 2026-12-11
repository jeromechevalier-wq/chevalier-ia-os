// Se connecter sans compte Google (11/12/2026) : parcours dans le navigateur, sur les émulateurs. Un test par critère (numéro en tête du nom),
// captures dans tests/e2e/captures/connexion-sans-google/. Partie sans navigateur : tests/connexion-sans-google.test.js. Mode d'emploi : docs/connexion-sans-google.md.
// La page OAuth est servie par le vrai routeur (SDK Firebase remplacé par une doublure, comme dans oauth.spec.js).
// Le compte Microsoft est un faux jeton de l'émulateur Auth ; l'e-mail du lien n'est pas envoyé : l'émulateur donne l'adresse du lien.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { test, expect, ecrireDocument, connecter, connecterCompte, URL_APP, JEROME, PROJET, FIRESTORE, AUTH } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { creerRouteurOauth } from '../../functions/src/oauth/routeur.js';
import { creerAccesMemoire } from '../../functions/src/coeur/donnees.js';

const DOSSIER = fileURLToPath(new URL('./captures/connexion-sans-google/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: true, animations: 'disabled' });
const ALLUME = ['microsoft', 'lienEmail'];
const NOM = 'Chevalier IA - Maison Exemple';
const ENVOYE = 'Lien envoyé. Ouvrez votre boîte mail et cliquez dessus. Pensez aux courriers indésirables.';
const UTILISER_LIEN = 'Pour des raisons de sécurité, utilisez le lien de connexion par e-mail.';
const REFUS = "Accès refusé : ce compte n'est pas autorisé";
const REFUS_ESPACE = "Ce compte n'a pas accès à cet espace.";
// L'émulateur Auth range tout ce qui vient du navigateur dans son projet par défaut (partagé entre workers) : des adresses uniques évitent les mélanges.
const adresseNeuve = (nom) => `${nom}-${randomBytes(5).toString('hex')}@exemple.test`;
const PROJET_AUTH = 'demo-chevalier-ia-os';

const semerPublic = (extra) => semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'public', fiche: { mode_crm: true, ...extra } });
const google = (page) => page.getByRole('button', { name: 'Se connecter avec Google' });
const microsoft = (page) => page.getByRole('button', { name: 'Se connecter avec Microsoft' });
const champ = (page) => page.getByRole('textbox', { name: 'Votre adresse e-mail' });
const recevoir = (page) => page.getByRole('button', { name: 'Recevoir le lien' });

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}

/** Page d'un client de la plateforme (règles de la plateforme le temps du parcours). `moyens` : interrupteur de test (la plateforme n'en a pas en vrai). */
async function pageClient(page, moyens, membres, parcours) {
  await chargerRegles('firestore.plateforme.rules');
  try {
    await ecrireDocument('marques/atelier', { actif: true, nom: 'Atelier Exemple', couleur: '#ffe56c', accueil: 'Bienvenue dans votre espace.' });
    for (const email of membres) await ecrireDocument(`clients/atelier/membres/${email}`, { role: 'editeur' });
    if (moyens) await page.addInitScript((m) => { window.__emulateurs = { ...window.__emulateurs, connexion: m }; }, moyens);
    await page.goto(`${URL_APP}#/espace/atelier`);
    await expect(google(page)).toBeVisible();
    await parcours();
  } finally {
    await chargerRegles('firestore.rules');
  }
}

/** Les codes envoyés par l'émulateur à une adresse (liens de connexion, ou e-mails de vérification qu'on ne doit JAMAIS voir). */
async function envois(email) {
  const { oobCodes } = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJET_AUTH}/oobCodes`)).json();
  return oobCodes.filter((c) => c.email === email.toLowerCase());
}

/** Demande un lien depuis l'écran affiché, puis rend l'adresse que la personne aurait reçue. */
async function demanderLien(page, email) {
  await champ(page).fill(email);
  await recevoir(page).click();
  await expect(page.getByRole('status').filter({ hasText: 'Lien envoyé' })).toHaveText(ENVOYE);
  const liens = (await envois(email)).filter((c) => c.requestType === 'EMAIL_SIGNIN');
  expect(liens.length).toBeGreaterThan(0);
  return liens.at(-1).oobLink;
}

const finaliser = (page) => page.getByRole('button', { name: 'Me connecter' }).click();

// ---------------------------------------------------------------- page OAuth

const APPLI = 'https://chevalier-ia-os.web.app';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const FAUX_APP = 'export const initializeApp = (c) => ({ c });';
const FAUX_AUTH = `
const ecouteurs = [];
let user = null;
const prevenir = () => ecouteurs.forEach((f) => f(user));
const faire = (c) => ({ email: c.email, emailVerified: c.verifie, getIdToken: async () => 'jeton', getIdTokenResult: async () => ({ signInProvider: c.fournisseur }) });
export const getAuth = () => ({});
export class GoogleAuthProvider { setCustomParameters() {} }
export class OAuthProvider { setCustomParameters() {} }
export const onAuthStateChanged = (a, f) => { ecouteurs.push(f); setTimeout(() => f(user), 0); return () => {}; };
const connecter = async () => { user = faire(window.__compte); prevenir(); };
export const signInWithPopup = connecter;
export const signInWithRedirect = connecter;
export const getRedirectResult = async () => null;
export const signOut = async () => { window.__deconnexions = (window.__deconnexions || 0) + 1; user = null; prevenir(); };`;

/** Ouvre la page d'autorisation servie par le vrai routeur, avec les moyens donnés. */
async function pageOauth(page, moyens, compte = null) {
  const avant = process.env.GCLOUD_PROJECT;
  process.env.GCLOUD_PROJECT = 'chevalier-ia-os';
  const routeur = creerRouteurOauth({ donnees: creerAccesMemoire({}), verifierIdToken: async () => { throw new Error('non'); }, lireMoyens: async () => moyens });
  const serveur = createServer(async (req, res) => { if (!(await routeur.traiter(req, res, {}))) { res.writeHead(404); res.end(); } });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  const demande = new URLSearchParams({ response_type: 'code', client_id: 'cli_navigateur', redirect_uri: CALLBACK, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' });
  const r = await fetch(`http://127.0.0.1:${serveur.address().port}/oauth/authorize?${demande}`);
  const html = await r.text();
  const entetes = Object.fromEntries(r.headers);
  serveur.close();
  if (avant === undefined) delete process.env.GCLOUD_PROJECT; else process.env.GCLOUD_PROJECT = avant;
  await page.addInitScript((c) => { window.__compte = c; }, compte);
  await page.route(`${APPLI}/oauth/authorize**`, (route) => route.fulfill({ status: 200, body: html, headers: { 'content-type': entetes['content-type'], 'content-security-policy': entetes['content-security-policy'] ?? '' } }));
  await page.route(`${APPLI}/__/firebase/init.json`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projectId: 'chevalier-ia-os', apiKey: 'cle-factice', appId: 'app-factice' }) }));
  await page.route(`${APPLI}/favicon.ico`, (route) => route.fulfill({ status: 204 }));
  await page.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: route.request().url().endsWith('firebase-app.js') ? FAUX_APP : FAUX_AUTH }));
  await page.goto(`${APPLI}/oauth/authorize?${demande}`);
  await expect(google(page)).toBeVisible();
}

// ---------------------------------------------------------------- 1. éteint

async function rienDeNouveau(page) {
  await expect(google(page)).toBeVisible();
  await expect(microsoft(page)).toHaveCount(0);
  await expect(recevoir(page)).toHaveCount(0);
  await expect(page.locator('input[type="email"], .connexion-autres')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Microsoft');
}

test('1 éteint : l’écran de connexion de la maison n’a que Google', async ({ page }) => {
  await page.goto(`${URL_APP}#/crm/accueil`);
  await rienDeNouveau(page);
  await capturer(page, '1-eteint-maison');
});

test('1 éteint : l’écran de connexion neutre n’a que Google, même avec un champ mal formé', async ({ page }) => {
  await semerPublic({ nom_espace: NOM, connexion: 'microsoft' });
  await page.goto(`${URL_APP}#/crm/accueil`);
  await expect(page.locator('.connexion[data-connexion="neutre"]')).toBeVisible();
  await rienDeNouveau(page);
  await capturer(page, '1-eteint-neutre');
});

test('1 éteint : la page d’un client n’a que Google', async ({ page }) => {
  await pageClient(page, null, [], async () => {
    await rienDeNouveau(page);
    await capturer(page, '1-eteint-client');
  });
});

test('1 éteint : la page d’autorisation des assistants n’a que Google', async ({ page }) => {
  await pageOauth(page, undefined);
  await rienDeNouveau(page);
  await capturer(page, '1-eteint-oauth');
});

// ---------------------------------------------------------------- 2. allumé

async function lesTroisMoyens(page) {
  await expect(google(page)).toBeVisible();
  await expect(microsoft(page)).toBeVisible();
  await expect(page.getByText('ou recevoir un lien de connexion par e-mail')).toBeVisible();
  await expect(champ(page)).toBeVisible();
  await expect(recevoir(page)).toBeVisible();
  const tailles = await Promise.all([google(page), microsoft(page), recevoir(page)].map(async (b) => (await b.boundingBox()).height));
  for (const t of tailles) expect(t).toBeGreaterThanOrEqual(44);
}

test('2 allumé : les trois moyens sur l’écran de la maison', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await page.goto(`${URL_APP}#/crm/accueil`);
  await lesTroisMoyens(page);
  await capturer(page, '2-allume-maison');
  await page.emulateMedia({ colorScheme: 'light' });
  await capturer(page, '2-allume-maison-systeme-clair');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capturer(page, '2-allume-maison-systeme-sombre');
  await champ(page).fill('pas-une-adresse');
  await recevoir(page).click();
  await expect(page.getByRole('status').filter({ hasText: 'adresse' })).toHaveText('Cette adresse n’est pas valide. Écrivez votre adresse e-mail complète.');
});

test('2 allumé : les trois moyens sur l’écran neutre', async ({ page }) => {
  await semerPublic({ nom_espace: NOM, connexion: ALLUME });
  await page.goto(`${URL_APP}#/crm/accueil`);
  await lesTroisMoyens(page);
  await capturer(page, '2-allume-neutre');
});

test('2 allumé : les trois moyens sur la page d’un client', async ({ page }) => {
  await pageClient(page, ALLUME, [], async () => {
    await lesTroisMoyens(page);
    await capturer(page, '2-allume-client');
  });
});

test('2 allumé : page d’autorisation avec Microsoft et la phrase d’aide, sans champ d’adresse', async ({ page }) => {
  await pageOauth(page, ALLUME);
  await expect(microsoft(page)).toBeVisible();
  await expect(page.getByText('Pas de compte Google ou Microsoft ?', { exact: false })).toBeVisible();
  await expect(page.locator('input, form')).toHaveCount(0);
  await expect(recevoir(page)).toHaveCount(0);
  await capturer(page, '2-allume-oauth');
});

// ---------------------------------------------------------------- 3. lien par e-mail

test('3 lien e-mail : un membre entre, sur un clic, et le code disparaît de l’adresse', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await page.goto(`${URL_APP}#/crm/accueil`);
  const lien = await demanderLien(page, JEROME);
  await capturer(page, '3-lien-envoye');
  const retour = new URL(new URL(lien).searchParams.get('continueUrl'));
  expect(retour.pathname).toBe('/');
  expect([...retour.searchParams.keys()]).toEqual(['emulateurs']);
  await page.goto(lien);
  await expect(champ(page)).toHaveValue(JEROME);
  await expect(page.locator('.coquille'), 'rien ne se passe sans clic').toHaveCount(0);
  await capturer(page, '3-lien-confirmer');
  await finaliser(page);
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.getByText('déjà connecté avec'), 'la connexion normale par le lien n’affiche aucun avertissement').toHaveCount(0);
  expect(page.url()).not.toContain('oobCode');
  expect(await page.evaluate(() => window.__chevalierTest.fournisseurDeSession())).toBe('password');
  expect(await page.evaluate(() => localStorage.getItem('chevalier-os.connexion-lien'))).toBeNull();
  await capturer(page, '3-lien-membre-entre');
});

test('3 lien e-mail : un non-membre est refusé, après le même message d’envoi', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await page.goto(`${URL_APP}#/crm/accueil`);
  await page.goto(await demanderLien(page, adresseNeuve('intrus')));
  await finaliser(page);
  await expect(page.getByText(REFUS)).toBeVisible();
  await expect(page.locator('.coquille')).toHaveCount(0);
  await capturer(page, '3-lien-non-membre-refuse');
});

test('3 lien ouvert alors qu’un autre compte est déjà connecté : message clair, on reste sur ce compte', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await page.goto(`${URL_APP}#/crm/accueil`);
  const autre = adresseNeuve('autre');
  const lien = await demanderLien(page, autre);
  await pret(page);
  await connecterCompte(page, JEROME);
  await expect(page.locator('.coquille')).toBeVisible();
  await page.goto(lien);
  await expect(page.locator('.toast')).toContainText(`Vous êtes déjà connecté avec ${JEROME} : le lien reçu par e-mail n’a pas été utilisé.`);
  await expect(page.locator('.coquille')).toBeVisible();
  expect(page.url()).not.toContain('oobCode');
  expect(await page.evaluate(() => window.__chevalierTest.fournisseurDeSession())).toBe('google.com');
  await capturer(page, '3-lien-autre-compte-deja-connecte');
});

test('3 lien e-mail d’un client : retour sur son espace ; autre navigateur, adresse fausse, puis lien déjà utilisé', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // adresse fausse et lien réutilisé : l'émulateur répond 400
  const membre = adresseNeuve('membre');
  await pageClient(page, ALLUME, [membre], async () => {
    const lien = await demanderLien(page, membre);
    expect(new URL(new URL(lien).searchParams.get('continueUrl')).searchParams.get('espace')).toBe('atelier');
    await page.evaluate(() => localStorage.clear()); // comme dans un autre navigateur : l'adresse n'est pas connue
    await page.goto(lien);
    await expect(page).toHaveURL(/#\/espace\/atelier$/);
    await expect(champ(page)).toHaveValue('');
    await champ(page).fill(adresseNeuve('autre'));
    await finaliser(page);
    await expect(page.getByRole('status').filter({ hasText: 'adresse' })).toHaveText('Cette adresse n’est pas celle qui a reçu le lien. Vérifiez-la.');
    await champ(page).fill(membre);
    await finaliser(page);
    await expect(page.getByText(`${membre} · éditeur`)).toBeVisible();
    expect(page.url()).not.toContain('oobCode');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(google(page)).toBeVisible();
    await page.goto('about:blank');
    await page.goto(lien); // le même lien, une seconde fois
    await champ(page).fill(membre);
    await finaliser(page);
    await expect(page.getByRole('alert').filter({ hasText: 'lien' })).toHaveText('Ce lien a déjà été utilisé ou n’est plus valable. Demandez un nouveau lien.');
    await expect(recevoir(page)).toBeVisible();
    expect(page.url()).not.toContain('oobCode');
    await capturer(page, '3-lien-deja-utilise');
  });
});

// ---------------------------------------------------------------- 4. Microsoft à l'adresse non prouvée

const microsoftSimule = (page, email, verifie = false) => page.evaluate(([e, v]) => window.__chevalierTest.connecterMicrosoft(e, v), [email, verifie]);

async function pret(page) {
  await page.waitForFunction(() => window.__chevalierTest && !document.querySelector('#app > .chargement'));
}

test('4 Microsoft non vérifié : refusé, orienté vers le lien, aucun e-mail de vérification', async ({ page }) => {
  const email = adresseNeuve('societe');
  await pageClient(page, ALLUME, [email], async () => { // membre de l'espace, et refusé quand même
    await pret(page);
    await microsoftSimule(page, email);
    await expect(page.getByRole('alert')).toHaveText(UTILISER_LIEN);
    await expect(page.locator('.connexion-lien.en-avant')).toBeVisible();
    await expect(page.getByText(`${email} · éditeur`)).toHaveCount(0);
    expect(await page.evaluate(() => window.__chevalierTest.fournisseurDeSession())).toBeNull();
    await capturer(page, '4-microsoft-non-verifie');
    expect(await envois(email)).toEqual([]);
  });
});

test('4 Microsoft non vérifié quand le lien est éteint : refus normal', async ({ page }) => {
  const email = adresseNeuve('societe');
  await semerPublic({ connexion: ['microsoft'] });
  await page.goto(`${URL_APP}#/crm/accueil`);
  await pret(page);
  await microsoftSimule(page, email);
  await expect(page.getByText(REFUS)).toBeVisible();
  await expect(recevoir(page)).toHaveCount(0);
  expect(await envois(email)).toEqual([]);
  await capturer(page, '4-microsoft-non-verifie-lien-eteint');
});

test('4 page d’autorisation : Microsoft non vérifié est déconnecté avec l’explication, sans écran de consentement', async ({ page }) => {
  await pageOauth(page, ALLUME, { email: 'personne@exemple.test', verifie: false, fournisseur: 'microsoft.com' });
  await microsoft(page).click();
  await expect(page.getByRole('alert')).toContainText('Pour des raisons de sécurité');
  await expect(page.getByRole('button', { name: 'Autoriser', exact: true })).toBeHidden();
  expect(await page.evaluate(() => window.__deconnexions)).toBe(1);
  await capturer(page, '4-oauth-microsoft-non-verifie');
});

test('4 bis comportement de l’émulateur, différent du vrai Firebase d’après la doc : après « Microsoft non vérifié puis lien », Microsoft est gardé et entre', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' });
  const email = adresseNeuve('societe');
  const fournisseurs = async () => {
    const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJET_AUTH}/accounts:lookup`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: [email] }) });
    const u = (await r.json()).users?.[0];
    return { verifie: u?.emailVerified === true, moyens: (u?.providerUserInfo ?? []).map((p) => p.providerId).sort() };
  };
  await pageClient(page, ALLUME, [email], async () => {
    await pret(page);
    await microsoftSimule(page, email);
    await expect(page.getByRole('alert')).toHaveText(UTILISER_LIEN);
    const apres1 = await fournisseurs();
    await page.goto(await demanderLien(page, email));
    await finaliser(page);
    await expect(page.getByText(`${email} · éditeur`)).toBeVisible();
    const apres2 = await fournisseurs();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(google(page)).toBeVisible();
    const essai = await page.evaluate((e) => window.__chevalierTest.connecterMicrosoft(e, false).then(() => 'connecte', (x) => x.code), email);
    const apres3 = await fournisseurs();
    console.log('4 bis (émulateur) :', JSON.stringify({ apresMicrosoft: apres1, apresLien: apres2, microsoftEnsuite: essai, apres: apres3 }));
    expect(apres1).toEqual({ verifie: false, moyens: ['microsoft.com'] });
    // CE QUE FAIT L'ÉMULATEUR : le lien rend le compte « vérifié » sans retirer Microsoft, et celui qui détient ce compte Microsoft entre ensuite.
    // D'après la documentation, le vrai Firebase retire au contraire les moyens non vérifiés et coupe les sessions (pas essayé en réel :
    // https://firebase.google.com/docs/auth/web/email-link-auth ; docs/connexion-sans-google.md, « À faire AVANT d'allumer »).
    expect(apres2).toEqual({ verifie: true, moyens: ['microsoft.com', 'password'] });
    expect(essai).toBe('connecte');
    await expect(page.getByText(`${email} · éditeur`)).toBeVisible();
  });
});

// ---------------------------------------------------------------- 6. Google inchangé

test('6 moyens allumés : Google ouvre toujours l’application', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await connecter(page, JEROME);
});

test('6 moyens allumés : Réglages et « Connecter mon ChatGPT » ne parlent plus de compte Google', async ({ page }) => {
  await semerPublic({ connexion: ALLUME });
  await connecter(page, JEROME, { attendreAccueil: false, route: 'mcp/infos' });
  await expect(page.locator('.mcp-etapes')).toContainText('Une page de connexion s\'ouvre');
  await expect(page.locator('.mcp-etapes')).not.toContainText('Google');
});

