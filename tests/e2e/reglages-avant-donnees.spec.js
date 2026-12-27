// Réglages ouverts AVANT l'arrivée des données : rien de ce qu'on y fait ne doit remplacer ce qui est enregistré par les valeurs par défaut (vides).
// Seule la lecture des réglages est retenue (le reste arrive normalement), puis lâchée. Données fictives.
import { test, expect, connecter, ecrireDocument, lireDocument, attendreCalme } from './outils.js';

/**
 * Le fichier de données du module est servi avec un `onSnapshot` qui attend le feu vert pour les chemins qui finissent par `chemins`.
 * Renvoie la fonction qui lâche.
 */
async function retenirLecture(page, fichier, chemins) {
  await page.addInitScript(() => { window.__verrou = new Promise((ok) => { window.__lacher = ok; }); });
  await page.route((u) => u.pathname.endsWith(fichier), async (route) => {
    const reponse = await route.fetch();
    const avant = await reponse.text();
    let corps = avant.replace(/\bonSnapshot,(?=[^;]*firebase-firestore)/, 'onSnapshot as lireEnDirect,');
    if (corps === avant) throw new Error(`retenue impossible : ${fichier}`);
    corps += `\nfunction onSnapshot(ref, ...suite) {
      if (!${JSON.stringify(chemins)}.some((c) => String(ref.path ?? '').endsWith(c))) return lireEnDirect(ref, ...suite);
      let arret = null; let fini = false;
      window.__verrou.then(() => { if (!fini) arret = lireEnDirect(ref, ...suite); });
      return () => { fini = true; arret?.(); };
    }\n`;
    await route.fulfill({ response: reponse, body: corps });
  });
  return () => page.evaluate(() => window.__lacher());
}

/** Ce qu'une personne tenterait : remplir un champ puis valider. Un écran qui attend ses données ne se laisse pas faire : on n'insiste pas. */
async function tenter(...gestes) {
  for (const geste of gestes) await geste().catch(() => {});
}
const COURT = { timeout: 1000 };
const ouvrir = (page, route) => connecter(page, undefined, { route, attendreAccueil: false });

test('1 Devis : enregistrer avant l’arrivée des réglages ne vide ni « Mon entreprise » ni les réglages', async ({ page }) => {
  await ecrireDocument('devis_parametres/reglages', { marge: 42, dureeValiditeJours: 45, entreprise: { nom: 'Atelier Exemple', siret: '12345678900012' } });
  const lacher = await retenirLecture(page, '/js/modules/devis/donnees.js', ['devis_parametres/reglages']);
  await ouvrir(page, 'reglages/devis');
  const delai = page.locator('#devis-delaiRelanceJours');
  const enregistrer = page.locator('[data-action="enregistrer-reglages-devis"]');
  await expect(delai).toBeAttached();
  await tenter(() => delai.fill('15', COURT), () => enregistrer.click(COURT));
  await page.waitForTimeout(800); // le temps qu'une écriture arrive
  await lacher();

  const nom = page.locator('[id="devis-entreprise.nom"]');
  await attendreCalme(page);
  const doc = await lireDocument('devis_parametres/reglages');
  expect(doc.entreprise?.nom).toBe('Atelier Exemple');
  expect(doc.marge).toBe(42);
  // Les données arrivées, l'écran les montre et s'utilise comme avant.
  await expect(nom).toHaveValue('Atelier Exemple');
  await delai.fill('12');
  await enregistrer.click();
  await expect.poll(async () => (await lireDocument('devis_parametres/reglages'))?.delaiRelanceJours).toBe(12);
  expect((await lireDocument('devis_parametres/reglages')).entreprise.nom).toBe('Atelier Exemple');
});

test('2 Devis : renommer une famille avant l’arrivée des familles ne remplace pas les tiennes par celles de départ', async ({ page }) => {
  await ecrireDocument('devis_parametres/familles', { liste: [{ id: 'maison', nom: 'Ma famille à moi', type: 'fourniture', parentId: '', actif: true }] });
  const lacher = await retenirLecture(page, '/js/modules/devis/donnees.js', ['devis_parametres/familles']);
  await ouvrir(page, 'reglages/devis');
  const champ = page.locator('#reglages-familles [data-famille] input').first();
  await expect(champ).toBeAttached();
  await tenter(() => champ.fill('Renommée trop tôt', COURT), () => champ.press('Enter', COURT), () => champ.blur(COURT));
  await page.waitForTimeout(800);
  await lacher();

  await attendreCalme(page);
  const doc = await lireDocument('devis_parametres/familles');
  expect(doc.liste.map((f) => f.nom)).toContain('Ma famille à moi');
});

test('3 Affaires et projets : ajouter une offre avant l’arrivée des réglages n’efface pas les offres', async ({ page }) => {
  await ecrireDocument('crm_parametres/offres', { items: [{ id: 'audit', nom: 'Offre déjà là', actif: true, ordre: 1 }] });
  const lacher = await retenirLecture(page, '/js/modules/crm/donnees.js', ['crm_parametres']);
  await ouvrir(page, 'reglages/crm');
  const champ = page.getByRole('textbox', { name: 'Nom de la nouvelle offre' });
  await expect(champ).toBeAttached();
  await tenter(() => champ.fill('Ajoutée trop tôt', COURT), () => champ.press('Enter', COURT));
  await page.waitForTimeout(800);
  await lacher();

  await attendreCalme(page);
  const noms = async () => (await lireDocument('crm_parametres/offres')).items.map((o) => o.nom);
  expect(await noms()).toContain('Offre déjà là');
  // Les données arrivées, on ajoute comme avant.
  await champ.fill('Ajoutée après');
  await champ.press('Enter');
  await expect.poll(noms).toEqual(['Offre déjà là', 'Ajoutée après']);
});

/**
 * Connexion coupée au moment où les réglages sont lus : la vraie base répond alors « rien » depuis son cache. Renvoie la fonction qui rétablit.
 */
async function couperLaConnexion(page) {
  await page.route((u) => u.pathname.endsWith('/js/modules/crm/donnees.js'), async (route) => {
    const reponse = await route.fetch();
    const avant = await reponse.text();
    let corps = avant.replace(/\bonSnapshot,(?=[^;]*firebase-firestore)/, 'onSnapshot as lireEnDirect, disableNetwork, enableNetwork,');
    if (corps === avant) throw new Error('coupure impossible');
    corps += `\nfunction onSnapshot(ref, ...suite) {
      if (ref.path !== 'crm_parametres') return lireEnDirect(ref, ...suite);
      let arret = null; let fini = false;
      window.__retablir = () => enableNetwork(db);
      disableNetwork(db).then(() => { if (!fini) arret = lireEnDirect(ref, ...suite); });
      return () => { fini = true; arret?.(); };
    }\n`;
    await route.fulfill({ response: reponse, body: corps });
  });
  return () => page.evaluate(() => window.__retablir());
}
/** La lecture venue du cache est arrivée (les réglages sont « prêts » à l'écran, sans rien dedans). */
// expect.poll et non waitForFunction : avec une fonction async, waitForFunction ne la joue qu'une fois (la promesse rendue est déjà « vraie ») et n'attend donc rien.
const lectureDuCache = (page) => expect.poll(() => page.evaluate(async () => (await import('/js/modules/crm/donnees.js')).etat.pret.parametres)).toBeTruthy();
const items = async (chemin) => (await lireDocument(chemin))?.items?.map((x) => x.nom);

test('4 Connexion coupée à l’ouverture : ajouter une étiquette ou un secteur depuis les Réglages n’efface rien', async ({ page }) => {
  await ecrireDocument('crm_parametres/etiquettes', { items: [{ id: 'vip', nom: 'Déjà là', couleur: '#b98ee0', ordre: 1 }] });
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Mon secteur'], sources: ['Ma source'] });
  const retablir = await couperLaConnexion(page);
  await ouvrir(page, 'reglages/crm');
  const etiquette = page.getByRole('textbox', { name: 'Nouvelle étiquette' });
  const secteur = page.getByRole('textbox', { name: 'Nouveau secteur' });
  await expect(etiquette).toBeAttached();
  await lectureDuCache(page);
  await tenter(() => etiquette.fill('Trop tôt', COURT), () => etiquette.press('Enter', COURT), () => secteur.fill('Trop tôt', COURT), () => secteur.press('Enter', COURT));
  await retablir();

  await attendreCalme(page);
  expect(await items('crm_parametres/etiquettes')).toContain('Déjà là');
  expect((await lireDocument('crm_parametres/listes')).secteurs).toContain('Mon secteur');
  // La connexion revenue, on ajoute comme avant.
  await etiquette.fill('Après');
  await etiquette.press('Enter');
  await expect.poll(() => items('crm_parametres/etiquettes')).toEqual(['Déjà là', 'Après']);
});

test('5 Connexion coupée : créer une étiquette ou un secteur « à la volée » (depuis une fiche) est refusé, rien n’est effacé', async ({ page }) => {
  await ecrireDocument('crm_parametres/etiquettes', { items: [{ id: 'vip', nom: 'Déjà là', couleur: '#b98ee0', ordre: 1 }] });
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Mon secteur'], sources: ['Ma source'] });
  const retablir = await couperLaConnexion(page);
  await ouvrir(page, 'reglages/crm');
  await lectureDuCache(page);
  // Les deux mêmes appels que les champs « Étiquettes » et « Secteur » des fiches. Sans réponse de la base, l'écriture resterait en attente : on ne l'attend pas.
  const refus = await page.evaluate(async () => {
    const D = await import('/js/modules/crm/donnees.js');
    const essai = (p) => Promise.race([p.then(() => 'écrit', () => 'refusé'), new Promise((r) => setTimeout(() => r('en attente d’écriture'), 1500))]);
    return [await essai(D.creerEtiquette('Trop tôt')), await essai(D.ajouterValeurListe('secteurs', 'Trop tôt'))];
  });
  expect(refus).toEqual(['refusé', 'refusé']);
  await retablir();

  await attendreCalme(page);
  expect(await items('crm_parametres/etiquettes')).toEqual(['Déjà là']);
  expect((await lireDocument('crm_parametres/listes')).secteurs).toEqual(['Mon secteur']);
});

test('6 Espace neuf ouvert connexion coupée : dès qu’elle revient, les réglages ne restent pas bloqués', async ({ page }) => {
  const retablir = await couperLaConnexion(page);
  await ouvrir(page, 'reglages/crm');
  const champ = page.getByRole('textbox', { name: 'Nouvelle étiquette' });
  await expect(champ).toBeAttached();
  await lectureDuCache(page);
  await retablir();
  // La base répond « rien » elle aussi : l'écran doit se débloquer tout seul (sans recharger la page).
  await expect(page.locator('#reglages-etiquettes')).not.toHaveAttribute('inert');

  await champ.fill('Première');
  await champ.press('Enter');
  await expect.poll(() => items('crm_parametres/etiquettes')).toContain('Première');
});
