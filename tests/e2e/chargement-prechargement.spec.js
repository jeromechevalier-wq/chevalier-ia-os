// Solution 1 de docs/etude-lenteur-affichage.md (07/12/2026) : fichiers des modules ACTIFS préchargés, écrans préchargés au repos, repères de temps en console.
// Les autres parcours de chargement coupent le préchargement au repos (sansPrechargementEcrans, tests/e2e/outils.js) pour compter ce qui est demandé « avant l'ouverture d'un écran » ;
// celui-ci le rallume. Ordinateur seulement. Aucun réseau réel : on compte des demandes de fichiers du site de test.
//  S1 chez Jérôme : au repos, le fichier d'écrans de CHAQUE module allumé est demandé, une seule fois ; ouvrir un écran ensuite ne redemande rien et l'écran s'affiche.
//  S2 chez un client : seuls les modules allumés sont préchargés (aucun fichier d'un module éteint, ni son index.js ni son ecrans.js).
//  S3 repères : un seul résumé en console (étapes et millisecondes, rien de personnel) et les repères `performance.mark` existent.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, connecterCompte, ecrireDocument, attendreCalme, JEROME, PROJET, FIRESTORE, URL_APP } from './outils.js';

const ALICE = 'alice@exemple.test';
const rallumer = (page) => page.addInitScript(() => { window.__emulateurs = { ...window.__emulateurs, sansPrechargementEcrans: false }; });
const doubles = (liste) => [...new Set(liste.filter((s, i) => liste.indexOf(s) !== i))];
function suivreScripts(page) {
  const scripts = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/js/') && u.pathname.endsWith('.js')) scripts.push(u.pathname); });
  return scripts;
}
const ecrans = (m) => `/js/modules/${m}/ecrans.js`;
async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}

test.describe('chez Jérôme (racine)', () => {
  test('S1 au repos, le fichier d’écrans de chaque module allumé est demandé une seule fois ; ouvrir un écran ensuite ne redemande aucun fichier', async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'les écrans des Achats n’ont pas de base ici' });
    await rallumer(page);
    const scripts = suivreScripts(page);
    await connecter(page);
    for (const m of ['crm', 'projets', 'devis', 'veille', 'rdv']) await expect.poll(() => scripts.includes(ecrans(m)), { message: `${m} : écrans préchargés au repos`, timeout: 15000 }).toBe(true);
    await attendreCalme(page);
    expect(doubles(scripts), 'fichiers demandés deux fois (préchargement puis import)').toEqual([]);
    const avant = scripts.length;
    await page.evaluate(() => { location.hash = '#/devis/liste'; });
    await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
    await attendreCalme(page);
    expect(scripts.length, 'ouvrir Devis après le préchargement ne demande aucun nouveau fichier').toBe(avant);
  });

  test('S3 un seul résumé des repères en console : des étapes et des millisecondes, aucune donnée personnelle ; les repères performance existent', async ({ page }) => {
    const lignes = [];
    page.on('console', (m) => { if (m.text().startsWith('chargement :')) lignes.push(m.text()); });
    await connecter(page);
    await expect.poll(() => lignes.length, { timeout: 15000 }).toBe(1);
    await attendreCalme(page);
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).toMatch(/^chargement : noyau \d+ ms( · (connexion|modules|première lecture|écran affiché) \d+ ms \(\+\d+\)){4}$/); // les quatre autres étapes, dans l'ordre où elles sont arrivées
    expect(lignes[0]).not.toContain('@');
    expect(lignes[0]).not.toContain(JEROME.split('@')[0]);
    const marques = await page.evaluate(() => performance.getEntriesByType('mark').map((e) => e.name).filter((n) => n.startsWith('chevalier:')).sort());
    expect(marques).toEqual(['chevalier:connexion', 'chevalier:ecran', 'chevalier:lecture', 'chevalier:modules', 'chevalier:noyau']);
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

  test('S2 chez un client, seuls ses modules allumés sont préchargés : les liens posés par le code ne nomment aucun fichier d’un module éteint', async ({ page }) => {
    await rallumer(page);
    await page.goto(`${URL_APP}#/espace/studio`);
    await page.waitForFunction(() => !!window.__chevalierTest);
    await connecterCompte(page, ALICE);
    await expect(page.locator('.page-accueil')).toBeVisible();
    const liens = () => page.evaluate(() => [...document.head.querySelectorAll('link[rel="modulepreload"]')].map((l) => new URL(l.href).pathname).filter((p) => p.startsWith('/js/modules/')));
    await expect.poll(async () => (await liens()).includes(ecrans('projets')), { message: 'les écrans de Projets sont préchargés au repos', timeout: 15000 }).toBe(true);
    const posés = await liens();
    expect(posés).toContain(ecrans('crm'));
    expect(posés).toContain('/js/modules/crm/index.js');
    const noyau = await (await page.request.get('/index.html')).text(); // les fichiers du noyau, déjà dans la page (même chez un client) : seuls les liens posés par le code comptent
    const eteints = posés.filter((s) => !noyau.includes(`href="${s.slice(1)}"`) && !/^\/js\/modules\/(crm|projets|achatscommun)\//.test(s));
    expect(eteints, 'liens vers des fichiers d’un module éteint').toEqual([]);
    await attendreCalme(page);
    expect(doubles(await page.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.startsWith('/js/')))), 'un fichier téléchargé deux fois').toEqual([]);
  });
});
