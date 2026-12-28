// Page d'un client de la plateforme (js/os/espace.js) : connexion ratée, déconnexion pendant le chargement, mémoire d'un espace à l'autre. Émulateurs, règles de la plateforme.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, ecrireDocument, attendreCalme, connecterCompte, reinitialiser, PROJET, FIRESTORE, URL_APP } from './outils.js';

const ALICE = 'alice@exemple.test';

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}

test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
test.afterAll(() => chargerRegles('firestore.rules'));
test.beforeEach(() => reinitialiser());

async function creerEspace(client, modules) {
  await ecrireDocument(`marques/${client}`, { actif: true, nom: 'Client Exemple', couleur: '#336699', accueil: 'Bienvenue.' });
  await ecrireDocument(`clients/${client}`, { modules, equipe: [{ email: ALICE, role: 'editeur' }] });
  await ecrireDocument(`clients/${client}/membres/${ALICE}`, { role: 'editeur' });
}
const boutonGoogle = (page) => page.getByRole('button', { name: 'Se connecter avec Google' });

test('une connexion Google qui échoue est dite à la personne', async ({ page }) => {
  await creerEspace('echec', {});
  await page.addInitScript(() => { window.open = () => { throw new Error('fenêtre refusée (essai)'); }; });
  await page.goto(`${URL_APP}#/espace/echec`);
  await boutonGoogle(page).click();
  await expect(page.getByText('La connexion a échoué, réessaie.')).toBeVisible();
  await expect(boutonGoogle(page)).toBeEnabled();
});

test('déconnexion pendant le chargement des modules : la page de connexion reste affichée', async ({ page }) => {
  await creerEspace('lent', { veille: true });
  let lacher;
  const retenue = new Promise((r) => { lacher = r; });
  let demande = false;
  await page.route((u) => u.pathname === '/js/modules/veille/index.js', async (route) => { demande = true; await retenue; await route.continue(); });
  await page.goto(`${URL_APP}#/espace/lent`);
  await expect(boutonGoogle(page)).toBeVisible();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, ALICE);
  await expect.poll(() => demande).toBe(true);
  await page.evaluate(async () => (await import('/js/os/auth.js')).deconnecter()); // comme une déconnexion faite dans un autre onglet
  await expect(boutonGoogle(page)).toBeVisible();
  const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/js/modules/veille/index.js');
  lacher();
  await reponse;
  await attendreCalme(page);
  await expect(boutonGoogle(page)).toBeVisible();
  await expect(page.locator('.coquille')).toHaveCount(0);
});

test('le devis « en cours » d’un espace n’est pas proposé dans un autre espace du même onglet', async ({ page }) => {
  await creerEspace('premier', { devis: true });
  await creerEspace('second', { devis: true });
  const reprise = page.getByRole('button', { name: 'Reprendre le devis en cours' });
  await page.goto(`${URL_APP}#/espace/premier`);
  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, ALICE);
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(async () => (await import('/js/modules/devis/memoire.js')).retenirDevis('devis-du-premier'));
  await page.evaluate(() => { location.hash = '#/espace/premier/devis/bordereau'; });
  await expect(reprise).toBeVisible();
  await page.evaluate(() => { location.hash = '#/espace/second/devis/bordereau'; }); // changer d'espace recharge la page
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.lien-retour')).toBeVisible();
  await expect(reprise).toHaveCount(0);
});
