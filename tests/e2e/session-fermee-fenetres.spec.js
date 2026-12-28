// Déconnexion dans un autre onglet : les fenêtres posées au-dessus de l'écran (fiche, confirmation, menu, message qui reste, fiche latérale) se ferment avec la session.
// Rien de la session ne reste par-dessus la page de connexion.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, connecterCompte, creer, choisirDansMenuUtilisateur, ecrireDocument, attendreCalme, PROJET, FIRESTORE, URL_APP } from './outils.js';

const RESTES = '.voile-dialogue, .menu-pop, .nf-volet, #toasts .toast';

/** Le second onglet (même navigateur, même connexion) se déconnecte par son menu. */
async function deconnecterAilleurs(page) {
  const autre = await page.context().newPage();
  await autre.goto(page.url());
  await expect(autre.locator('.coquille')).toBeVisible();
  await choisirDansMenuUtilisateur(autre, 'Se déconnecter');
  await expect(autre.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  await autre.close();
}

/** Les autres sortes de fenêtres posées sur la page, ouvertes par les fichiers mêmes de l'appli. */
async function poserDesFenetres(page) {
  await page.evaluate(async () => {
    const charger = (chemin) => import(new URL(chemin, document.baseURI).href);
    const ui = await charger('js/os/ui.js');
    ui.dialogue({ titre: 'Fenêtre de la session', peutFermer: () => false }).then((v) => { globalThis.__reponse = v; });
    ui.toast('Message qui reste', { type: 'erreur', duree: 0 });
    const volet = await charger('js/modules/achatscommun/negociation-volet.js');
    volet.ouvrirVolet({ surFermeture: () => { globalThis.__voletFerme = true; } });
    const menu = await charger('js/modules/devis/menu-devis.js');
    menu.ouvrirFenetreMenu(document.querySelector('.coquille button'), () => document.createTextNode('Menu de la session'));
  });
  await expect(page.locator('.voile-dialogue')).not.toHaveCount(0);
  await expect(page.locator('.menu-pop')).toHaveCount(1);
  await expect(page.locator('.nf-volet')).toHaveCount(1);
  await expect(page.locator('#toasts .toast')).not.toHaveCount(0);
}

async function verifierPageDeConnexion(page) {
  await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  await expect(page.locator(RESTES)).toHaveCount(0);
  // La fenêtre refermée rend « abandon » à l'écran qui l'attendait, même si elle refusait la croix.
  await expect.poll(() => page.evaluate(() => [globalThis.__reponse, globalThis.__voletFerme])).toEqual([null, true]);
}

test('chez Jérôme : déconnexion dans un autre onglet, aucune fenêtre ne reste sur la page de connexion', async ({ page }) => {
  await connecter(page);
  await creer(page, 'Personne');
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await poserDesFenetres(page);
  await deconnecterAilleurs(page);
  await verifierPageDeConnexion(page);
});

test.describe('chez un client', () => {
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

  test('déconnexion dans un autre onglet, aucune fenêtre ne reste sur la page de connexion', async ({ page }) => {
    await ecrireDocument('marques/studio', { actif: true, nom: 'Client Exemple', couleur: '#336699', accueil: 'Bienvenue.' });
    await ecrireDocument('clients/studio', { modules: { affaires: true }, equipe: [{ email: ALICE, role: 'editeur' }] });
    await ecrireDocument(`clients/studio/membres/${ALICE}`, { role: 'editeur' });
    await page.goto(`${URL_APP}#/espace/studio`);
    await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
    await page.waitForFunction(() => !!window.__chevalierTest);
    await connecterCompte(page, ALICE);
    await expect(page.locator('.coquille')).toBeVisible();
    await attendreCalme(page);
    await poserDesFenetres(page);
    await deconnecterAilleurs(page);
    await verifierPageDeConnexion(page);
  });
});
