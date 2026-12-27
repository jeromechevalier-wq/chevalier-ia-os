// Étape 4A du temps de chargement (04/12/2026) : préchargement du noyau (index.html, scripts/prechargement.js) et montage parallèle des modules (js/os/montage.js).
// Un test par critère de la spec (le nom commence par son numéro). Ordinateur seulement. Données d'exemple neutres, aucun réseau réel.
// Étape 4B (05/12/2026) : les écrans de chaque module sont chargés à l'ouverture (js/os/ecrans-differes.js) : les plafonds de C1 sont abaissés ici ; C2, C3, C6 à C8 des écrans
// sont dans chargement-ecrans.spec.js.
//  C1 nombre de fichiers JS de l'appli demandés entre l'ouverture de la page et l'accueil affiché, gardé par un plafond. La PR A n'en retirait aucun (elle les fait demander
//     plus tôt et en même temps) ; la PR B les fait baisser d'au moins 35 % chez Jérôme (398 mesurés avant elle : au plus 258).
//  C4 dans le navigateur : chaque fichier du noyau est demandé une seule fois (le préchargement ne double aucune demande), avant toute connexion.
//  C6 un module dont le fichier ne se charge pas : message et « Réessayer », jamais de page blanche ni de session à moitié ouverte.
//  C7 clic rapide : écran A puis tout de suite écran B n'affiche que B.
//  C9 même code chez un client de la plateforme : mêmes C1 (plafond propre) et C6.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, connecterCompte, ecrireDocument, creerPersonne, JEROME, PROJET, FIRESTORE, URL_APP } from './outils.js';

// Plafonds = valeur mesurée le 05/12/2026 (PR B, compte d'essai, accueil #/crm/accueil) + une marge d'une vingtaine de fichiers (une vraie dérive fait échouer le test).
// Mesuré avant la PR B (main du 05/12/2026) : 398 fichiers chez Jérôme (tous les modules de la racine), 181 chez un client (Affaires + Projets).
// Mesuré après : 206 chez Jérôme (moins 48 % ; le critère C1 demande au plus 258, soit moins 35 %), 164 chez un client, compté jusqu'à l'accueil AFFICHÉ comme chez Jérôme
// (moins 9 % : son accueil EST un écran du module Affaires, dont les fiches importent les écrans des Projets ; chez lui, seule la page Réglages et quelques fichiers quittent
// le démarrage). Le plafond de Jérôme reste sous 258 ; celui du client reste sous les 181 d'avant (marge courte, 8 fichiers : un chantier qui en ajoute le dit dans sa PR).
const PLAFOND_JEROME = 231; // + 2 : js/os/formats-communs.js et js/os/outils-ecran.js, la boîte à outils commune (PR 1627, 27/12/2026) : les fiches CRM et Projets, chargées au démarrage, s'en servent ; les retirer obligerait à recopier leur code ; avant, 229 : + 1 : js/os/menu-modules.js (la colonne des modules, 23/12/2026) ; avant, 228
const PLAFOND_CLIENT = 180; // + 2 : la même boîte à outils commune (PR 1627, voir ci-dessus) ; avant, 178 : + 3 : connexion-moyens.js, connexion-logique.js, connexion-ecrans.js (se connecter sans compte Google, 11/12/2026) ; avant, 175 : 172 avant la solution 1 de docs/etude-lenteur-affichage.md (07/12/2026) : + 3 petits fichiers du noyau (reperes.js, prechargement-modules.js, prechargement-liste.js)
const ALICE = 'alice@exemple.test';
const MESSAGE = 'Impossible de charger cette partie de l’application.';
// Le noyau = l'entrée et les fichiers préchargés par index.html (liste tenue à jour par scripts/prechargement.js, vérifiée par tests/prechargement.test.js).
const NOYAU = ['/js/main.js', ...[...readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8').matchAll(/<link rel="modulepreload" href="(js\/[^"]+)">/g)].map((m) => `/${m[1]}`)];
const LIENS_SDK = 3; // les trois fichiers du SDK Firebase (autre site), préchargés eux aussi par index.html

/** Note chaque fichier JS de l'appli demandé par la page (adresse sans le site). */
function suivreScripts(page) {
  const scripts = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/js/') && u.pathname.endsWith('.js')) scripts.push(u.pathname); });
  return scripts;
}
const doubles = (liste) => [...new Set(liste.filter((s, i) => liste.indexOf(s) !== i))];

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}

test.describe('chez Jérôme (racine)', () => {
  test('C4 avant toute connexion, chaque fichier du noyau est demandé une seule fois : le préchargement ne double aucune demande', async ({ page }) => {
    const scripts = suivreScripts(page);
    await page.goto(`${URL_APP}#/crm/accueil`);
    await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
    await page.waitForFunction(() => !!window.__chevalierTest);
    expect(await page.locator('link[rel="modulepreload"]').count()).toBe(NOYAU.length - 1 + LIENS_SDK);
    expect(NOYAU.filter((f) => !scripts.includes(f)), 'fichiers du noyau non demandés').toEqual([]);
    expect(doubles(scripts), 'fichiers demandés deux fois').toEqual([]);
  });

  test('C1 nombre de fichiers JS demandés jusqu’à l’accueil affiché : sous le plafond, aucun demandé deux fois', async ({ page }, info) => {
    const scripts = suivreScripts(page);
    await connecter(page); // ouvre #/crm/accueil, connecte le compte d'essai et attend l'accueil (les 5 objectifs)
    info.annotations.push({ type: 'mesure', description: `${scripts.length} fichiers JS jusqu'à l'accueil` });
    console.log(`@@MESURE chargement-accueil racine : ${scripts.length} fichiers JS`);
    expect(doubles(scripts), 'fichiers demandés deux fois').toEqual([]);
    expect(scripts.length).toBeGreaterThan(NOYAU.length); // le noyau puis les modules
    expect(scripts.length, `plafond ${PLAFOND_JEROME} : si un chantier ajoute des fichiers au démarrage, le dire dans sa PR avant de relever le plafond`).toBeLessThanOrEqual(PLAFOND_JEROME);
  });

  test('C6 un module dont le fichier ne se charge pas : message et « Réessayer » ; aucune session à moitié ouverte ; « Réessayer » ouvre la session quand le fichier revient', async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le fichier d’un module est bloqué exprès' });
    let bloque = true;
    await page.route('**/js/modules/rdv/index.js', (route) => (bloque ? route.abort('failed') : route.continue()));
    await connecter(page, JEROME, { attendreAccueil: false });
    const echec = page.locator('[data-role="echec-montage"]');
    await expect(echec).toBeVisible();
    await expect(echec).toHaveAttribute('role', 'alert');
    await expect(echec.locator('p')).toHaveText(MESSAGE);
    await expect(page.locator('.coquille')).toHaveCount(0); // ni menu ni écran d'une session à moitié montée
    await expect(page.locator('#app > .chargement')).toHaveCount(0); // plus de rond qui tourne sans fin
    // Toujours bloqué : « Réessayer » recharge la page (même adresse, compte toujours connecté) et retombe sur le même message (jamais de page blanche).
    await echec.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('[data-role="echec-montage"]')).toBeVisible();
    await expect(page.locator('.coquille')).toHaveCount(0);
    // Le fichier revient : « Réessayer » ouvre la session, accueil complet.
    bloque = false;
    await page.locator('[data-role="echec-montage"]').getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(page).toHaveURL(/#\/crm\/accueil$/); // même écran qu'avant l'échec
    await expect(page.locator('.grille-objectifs .objectif')).toHaveCount(5);
    await expect(page.locator('[data-role="echec-montage"]')).toHaveCount(0);
    await expect(page.locator('.menu-nav').getByRole('link', { name: 'Personnes', exact: true })).toBeVisible();
  });

  test('C7 clic rapide : ouvrir Devis puis tout de suite Personnes n’affiche que Personnes', async ({ page }) => {
    await creerPersonne('p1', { nom: 'Camille Exemple' });
    await connecter(page);
    await page.evaluate(() => { location.hash = '#/devis/liste'; location.hash = '#/crm/personnes'; });
    await expect(page.locator('.tableau-personnes')).toContainText('Camille Exemple');
    await expect(page).toHaveURL(/#\/crm\/personnes$/);
    await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toHaveCount(0);
    // Et dans l'autre sens, par deux clics de menu à la suite.
    await page.locator('.menu-nav').getByRole('link', { name: 'Personnes', exact: true }).click();
    await page.evaluate(() => { location.hash = '#/crm/personnes'; location.hash = '#/devis/liste'; });
    await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
    await expect(page.locator('.tableau-personnes')).toHaveCount(0);
  });
});

test.describe('chez un client de la plateforme', () => {
  test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
  test.afterAll(() => chargerRegles('firestore.rules'));
  test.beforeEach(async () => {
    await ecrireDocument('marques/studio', { actif: true, nom: 'Studio Exemple', couleur: '#336699', accueil: 'Bienvenue.' });
    await ecrireDocument(`clients/studio/membres/${ALICE}`, { role: 'editeur' });
    await ecrireDocument('clients/studio', { modules: { affaires: true, projets: true }, equipe: [{ email: ALICE, role: 'editeur' }] });
  });
  const ouvrir = async (page, avantConnexion) => {
    await page.goto(`${URL_APP}#/espace/studio`);
    await page.waitForFunction(() => !!window.__chevalierTest);
    await avantConnexion?.();
    await connecterCompte(page, ALICE);
  };

  // La page de connexion d'un client charge en arrière-plan les modules dont elle « oublie les filtres » (js/os/espace.js, compte déconnecté), et les écrans des réseaux
  // sociaux arrivent l'un après l'autre. Se connecter avant la fin de cette chaîne faisait varier le compte d'un lancement à l'autre (180, 174, 155 sur le même code) : un plafond
  // dépassé passait à la reprise (« flaky »). On attend donc la fin de la chaîne AVANT de se connecter : l'application l'a lancée (demande vue), puis on redemande les
  // mêmes modules et le même « oublier » (mêmes instances : la promesse se résout quand leurs fichiers sont là). Si l'application ne les charge plus, la première attente échoue.
  const attendreFondDeConnexion = async (page, scripts) => {
    await expect.poll(() => scripts.includes('/js/modules/reseauxsociaux/index.js'), { message: 'la page de connexion charge les modules dont elle oublie les filtres' }).toBe(true);
    await page.evaluate(async () => {
      const charger = (f) => import(`/js/${f}`);
      await Promise.all(['modules/crm/activites.js', 'os/journal.js', 'os/sources-export.js', 'modules/veille/ecran.js', 'modules/rdv/liste.js', 'modules/automatisations/ecran.js'].map(charger));
      await (await charger('modules/reseauxsociaux/index.js')).oublierFiltres();
    });
  };

  test('C9 même code chez un client : l’accueil s’affiche, fichiers JS sous le plafond du client, aucun demandé deux fois', async ({ page }, info) => {
    const scripts = suivreScripts(page);
    await ouvrir(page, () => attendreFondDeConnexion(page, scripts));
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(page.locator('.menu-nav').getByRole('link', { name: 'Personnes', exact: true })).toBeVisible();
    await expect(page.locator('.menu-nav').getByRole('link', { name: 'Projets', exact: true })).toBeVisible();
    await expect(page.locator('.page-accueil')).toBeVisible(); // comme chez Jérôme : on compte jusqu'à l'accueil AFFICHÉ (son fichier d'écrans est arrivé), pas jusqu'au menu
    info.annotations.push({ type: 'mesure', description: `${scripts.length} fichiers JS jusqu'à l'accueil du client` });
    console.log(`@@MESURE chargement-accueil client : ${scripts.length} fichiers JS`);
    expect(doubles(scripts), 'fichiers demandés deux fois').toEqual([]);
    expect(scripts.length).toBeLessThanOrEqual(PLAFOND_CLIENT);
  });

  test('C9 chez un client aussi, un module qui ne se charge pas affiche le message et « Réessayer », puis l’espace s’ouvre quand le fichier revient', async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le fichier d’un module est bloqué exprès' });
    let bloque = true;
    await page.route('**/js/modules/projets/index.js', (route) => (bloque ? route.abort('failed') : route.continue()));
    await ouvrir(page);
    const echec = page.locator('[data-role="echec-montage"]');
    await expect(echec).toBeVisible();
    await expect(echec.locator('p')).toHaveText(MESSAGE);
    await expect(page.locator('.coquille')).toHaveCount(0);
    bloque = false;
    await echec.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(page.locator('.menu-nav').getByRole('link', { name: 'Projets', exact: true })).toBeVisible();
    await expect(page.locator('[data-role="echec-montage"]')).toHaveCount(0);
  });
});
