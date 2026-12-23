// Étape 4B du temps de chargement (05/12/2026) : « un écran = un fichier chargé quand on l'ouvre ». Chaque module a un index.js léger (monté à l'ouverture de la session)
// et un ecrans.js (tout ce qui dessine) que js/os/ecrans-differes.js fait venir au premier affichage. Un test par critère de la spec (le nom commence par son numéro).
// Ordinateur seulement. Données d'exemple neutres, aucun réseau réel. Les plafonds de C1 (nombre de fichiers) sont dans chargement-accueil.spec.js.
//  C2 à l'accueil, aucun fichier d'écran d'un autre module que celui affiché n'est demandé.
//  C3 chaque entrée principale charge son fichier d'écrans à l'ouverture et affiche son écran (les tests de chaque module, non modifiés, vérifient le contenu).
//  C6 un fichier d'écrans qui ne se charge pas : message et « Réessayer » dans la zone de l'écran ; le menu et les autres écrans restent utilisables.
//  C7 clic rapide pendant que le fichier arrive : seul le dernier écran demandé s'affiche.
//  C8 lien profond : la page rechargée sur l'adresse d'un écran l'ouvre.
//  R  la page Réglages d'un module attend son fichier d'écrans puis range les sections dans l'ordre du registre (le même qu'au second passage, sans attente).
//  P  le « + » de la barre du haut fait venir les écrans du module avant d'agir.
import { test, expect, connecter, creerPersonne, creerAffaire, ecrireDocument, lireDocument, attendreCalme, JEROME, montrerEntree } from './outils.js';


const MODULES = ['crm', 'projets', 'devis', 'veille', 'reseauxsociaux', 'rdv', 'automatisations', 'pilotage', 'tableaudebord', 'mcp', 'console', 'achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];
// Gros fichiers d'écran qui ne doivent jamais partir avant l'ouverture de leur écran (liste fixée : spec, critère C2).
const ECRANS_LOURDS = ['devis/editeur-ecran.js', 'devis/liste-ecran.js', 'devis/bordereau.js', 'rdv/liste.js', 'rdv/reglages.js', 'achatsfactures/ecran.js', 'achatsfactures/examiner.js',
  'tableauachats/ecran.js', 'achatsfournisseurs/ecran.js', 'achatsarticles/ecran.js', 'achatschantiers/ecran.js', 'pilotage/ecran.js', 'veille/ecran.js', 'console/ecran.js'];
// Une adresse par module (entrée de menu) : le fichier d'écrans du module ne part qu'à son ouverture.
const ROUTES = [['crm', 'crm/personnes'], ['projets', 'projets/projets'], ['devis', 'devis/liste'], ['veille', 'veille/contenus'], ['reseauxsociaux', 'reseauxsociaux/aujourdhui'],
  ['rdv', 'rdv/liste'], ['automatisations', 'automatisations/historique'], ['pilotage', 'pilotage/pilotage'], ['tableaudebord', 'tableaudebord/general'], ['mcp', 'mcp/infos'],
  ['console', 'console/vue'], ['achatsfournisseurs', 'achatsfournisseurs/liste'], ['achatschantiers', 'achatschantiers/liste'], ['achatsarticles', 'achatsarticles/liste'],
  ['achatsfactures', 'achatsfactures/liste'], ['tableauachats', 'tableauachats/tableau']];

/** Note chaque fichier JS de l'appli demandé par la page (adresse sans le site). */
function suivreScripts(page) {
  const scripts = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/js/') && u.pathname.endsWith('.js')) scripts.push(u.pathname); });
  return scripts;
}
const fichierEcrans = (m) => `/js/modules/${m}/ecrans.js`;
const attente = (page) => page.locator('[data-role="chargement-ecran"]');
const echec = (page) => page.locator('[data-role="echec-ecran"]');

test('C2 à l’accueil, seul le fichier d’écrans du module affiché est demandé : aucun écran des autres modules', async ({ page }) => {
  const scripts = suivreScripts(page);
  await connecter(page); // #/crm/accueil : un écran du module Affaires
  await attendreCalme(page);
  expect(scripts).toContain(fichierEcrans('crm'));
  expect(MODULES.filter((m) => m !== 'crm').map(fichierEcrans).filter((f) => scripts.includes(f)), 'fichiers d’écrans demandés sans ouvrir leur écran').toEqual([]);
  expect(ECRANS_LOURDS.map((f) => `/js/modules/${f}`).filter((f) => scripts.includes(f)), 'écrans d’un autre module demandés à l’accueil').toEqual([]);
});

test('C3 chaque entrée principale charge son fichier d’écrans à l’ouverture et affiche son écran', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'les écrans des Achats n’ont pas de base ici : ils affichent leur propre message, pas celui du chargement' });
  const scripts = suivreScripts(page);
  await connecter(page, JEROME, { route: 'mcp/infos', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  for (const [module, route] of ROUTES.filter(([m]) => m !== 'mcp')) {
    expect(scripts, `${module} : écrans demandés avant l’ouverture`).not.toContain(fichierEcrans(module));
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await expect.poll(() => scripts.includes(fichierEcrans(module)), { message: `${module} : fichier d’écrans demandé à l’ouverture` }).toBe(true);
    await expect(attente(page), `${module} : le rond de chargement disparaît`).toHaveCount(0);
    await expect(echec(page), `${module} : pas de message d’échec`).toHaveCount(0);
    await expect(page.locator('#contenu > *').first(), `${module} : l’écran est monté`).toBeVisible();
    await expect(page, `${module} : l’adresse reste celle de l’écran`).toHaveURL(new RegExp(`#/${route.split('/')[0]}/`));
  }
});

test('C6 un fichier d’écrans qui ne se charge pas : message et « Réessayer » dans la zone de l’écran ; le menu et les autres écrans marchent ; « Réessayer » ouvre l’écran quand le fichier revient', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le fichier d’écrans d’un module est bloqué exprès' });
  await creerPersonne('p1', { nom: 'Camille Exemple' });
  let bloque = true;
  await page.route('**/js/modules/devis/ecrans.js', (route) => (bloque ? route.abort('failed') : route.continue()));
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/devis/liste'; });
  await expect(echec(page)).toBeVisible();
  await expect(echec(page)).toHaveAttribute('role', 'alert');
  await expect(echec(page).locator('p')).toHaveText('Cet écran n’a pas pu se charger.');
  await expect(attente(page)).toHaveCount(0); // plus de rond qui tourne sans fin
  await expect(page.locator('.coquille')).toBeVisible(); // jamais de page blanche : le menu est là
  // Le menu et les autres écrans restent utilisables.
  await montrerEntree(page, 'crm/personnes');
  await page.locator('.menu-nav').getByRole('link', { name: 'Personnes', exact: true }).click();
  await expect(page.locator('.tableau-personnes')).toContainText('Camille Exemple');
  await expect(echec(page)).toHaveCount(0);
  // Le fichier revient : « Réessayer » (qui recharge la page, à la même adresse) ouvre l'écran.
  await page.evaluate(() => { location.hash = '#/devis/liste'; });
  await expect(echec(page)).toBeVisible();
  bloque = false;
  await echec(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/devis\/liste$/);
  await expect(echec(page)).toHaveCount(0);
});

test('C7 clic rapide pendant que le fichier d’écrans arrive : Devis puis tout de suite Personnes n’affiche que Personnes, même une fois le fichier arrivé', async ({ page }) => {
  await creerPersonne('p1', { nom: 'Camille Exemple' });
  let arrive = false;
  await page.route('**/js/modules/devis/ecrans.js', async (route) => { await new Promise((r) => { setTimeout(r, 700); }); arrive = true; await route.continue(); });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/devis/liste'; });
  await expect(attente(page)).toBeVisible(); // le rond, dans la zone de l'écran
  await page.evaluate(() => { location.hash = '#/crm/personnes'; });
  await expect(page.locator('.tableau-personnes')).toContainText('Camille Exemple');
  await expect.poll(() => arrive).toBe(true);
  await attendreCalme(page);
  await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toHaveCount(0);
  await expect(page.locator('.tableau-personnes')).toContainText('Camille Exemple');
  await expect(page).toHaveURL(/#\/crm\/personnes$/);
});

test('C8 lien profond : la page ouverte puis rechargée sur l’adresse d’un écran l’affiche', async ({ page }) => {
  await connecter(page, JEROME, { route: 'devis/liste', attendreAccueil: false });
  await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/devis\/liste$/);
  await expect(attente(page)).toHaveCount(0);
});

test('R la page Réglages d’un module attend son fichier d’écrans : mêmes sections, dans le même ordre, à la première ouverture (fichier pas encore là) et à la seconde', async ({ page }) => {
  const scripts = suivreScripts(page);
  await connecter(page, JEROME, { route: 'mcp/infos', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  expect(scripts).not.toContain(fichierEcrans('devis'));
  const sections = () => page.locator('.reglages-sections section.carte-section[id]').evaluateAll((els) => els.map((el) => el.id));
  const releve = {};
  for (const bloc of ['crm', 'devis']) {
    await page.evaluate((b) => { location.hash = `#/reglages/${b}`; }, bloc);
    await expect(page.locator(`[data-reglages="module:${bloc}"] .reglages-sections section.carte-section[id]`).first()).toBeVisible();
    await expect(attente(page)).toHaveCount(0);
    releve[bloc] = await sections();
    expect(releve[bloc].length, `${bloc} : au moins une section`).toBeGreaterThan(0);
  }
  expect(scripts).toContain(fichierEcrans('devis'));
  // Second passage : les fichiers sont là, la page se dessine tout de suite ; l'ordre est le même.
  for (const bloc of ['crm', 'devis']) {
    await page.evaluate((b) => { location.hash = `#/reglages/${b}`; }, bloc);
    await expect(page.locator(`[data-reglages="module:${bloc}"] .reglages-sections section.carte-section[id]`).first()).toBeVisible();
    expect(await sections(), `${bloc} : même ordre au second passage`).toEqual(releve[bloc]);
  }
});

test('P le « + » de la barre du haut fait venir les écrans du module : « Personne » ouvre la fenêtre de création depuis un écran d’un autre module', async ({ page }) => {
  const scripts = suivreScripts(page);
  await connecter(page, JEROME, { route: 'projets/projets', attendreAccueil: false }); // un écran qui montre le « + », hors du module Affaires
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(attente(page)).toHaveCount(0);
  await attendreCalme(page);
  expect(scripts).not.toContain(fichierEcrans('crm'));
  await page.locator('[data-role="bouton-plus"]').click();
  await page.getByRole('menuitem', { name: 'Personne', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(scripts).toContain(fichierEcrans('crm'));
});

// ---------------------------------------------------------------- correctifs de la relecture (05/12/2026)

test('U un menu ouvert pendant que l’écran arrive (menu du compte) reste ouvert quand l’écran se monte ; le rond porte data-etat="chargement"', async ({ page }) => {
  let arrive = false;
  await page.route('**/js/modules/crm/ecrans.js', async (route) => { await new Promise((r) => { setTimeout(r, 900); }); arrive = true; await route.continue(); });
  await connecter(page, JEROME, { attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]', { hasText: 'Chargement' }).first()).toBeVisible(); // l'indicateur, dès le menu affiché
  await page.locator('.menu-compte').click();
  await expect(page.locator('.menu-pop')).toBeVisible();
  expect(arrive, 'le menu est ouvert avant l’arrivée du fichier').toBe(false);
  await expect(page.locator('.grille-objectifs .objectif')).toHaveCount(5); // l'accueil s'est monté
  await expect(page.locator('.menu-pop')).toBeVisible();
  await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Réglages' })).toBeVisible();
});

test('P2 double déclenchement pendant que le fichier arrive : deux fois « n » de suite n’ouvrent qu’UNE fenêtre « Personne »', async ({ page }) => {
  let arrive = false;
  await page.route('**/js/modules/crm/ecrans.js', async (route) => { await new Promise((r) => { setTimeout(r, 700); }); arrive = true; await route.continue(); });
  await connecter(page, JEROME, { route: 'projets/projets', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(attente(page)).toHaveCount(0);
  await attendreCalme(page);
  await page.locator('#contenu').click({ position: { x: 5, y: 5 } }); // le focus hors de tout champ : le raccourci « n » est écouté
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  expect(arrive, 'les deux frappes partent avant l’arrivée du fichier').toBe(false);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(() => arrive).toBe(true);
  await attendreCalme(page);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  // Une fois la fenêtre fermée, l'action marche de nouveau (le drapeau « en attente » est retombé).
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('M un écran qui plante pendant son montage différé : le message d’échec et « Réessayer », jamais une zone vide ; le menu reste utilisable', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le fichier d’écrans est remplacé exprès par un écran qui plante' });
  await creerPersonne('p1', { nom: 'Camille Exemple' });
  await page.route('**/js/modules/veille/ecrans.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'export function afficher() { throw new Error("écran en panne (essai)"); }\nexport function arreterEcrans() {}\n' }));
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/veille/contenus'; });
  await expect(echec(page)).toBeVisible();
  await expect(echec(page).locator('p')).toHaveText('Cet écran n’a pas pu se charger.');
  await expect(echec(page).getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await expect(attente(page)).toHaveCount(0);
  await montrerEntree(page, 'crm/personnes');
  await page.locator('.menu-nav').getByRole('link', { name: 'Personnes', exact: true }).click();
  await expect(page.locator('.tableau-personnes')).toContainText('Camille Exemple');
});

test('O l’onglet « Devis » d’une affaire quand le fichier d’écrans n’arrive pas : le message et « Réessayer » à la place du rond, jamais un rond sans fin', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le fichier d’écrans du module Devis est bloqué exprès' });
  await creerAffaire('a1', { titre: 'Affaire exemple' });
  await page.route('**/js/modules/devis/ecrans.js', (route) => route.abort('failed'));
  await connecter(page, JEROME, { route: 'crm/affaires/a1', attendreAccueil: false });
  await page.locator('[role="tab"][data-onglet="devis"]').click();
  const onglet = page.locator('.onglet-devis');
  await expect(onglet.locator('[data-role="echec-ecran"]')).toBeVisible();
  await expect(onglet.locator('[data-role="echec-ecran"] p')).toHaveText('Cet écran n’a pas pu se charger.');
  await expect(onglet.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await expect(onglet.locator('[data-etat="chargement"]')).toHaveCount(0);
  // La fiche redessinée (une donnée change) garde le message : pas de retour au rond.
  await ecrireDocument('crm_affaires/a1', { ...(await lireDocument('crm_affaires/a1')), titre: 'Affaire exemple modifiée' });
  await expect.poll(() => page.evaluate(() => document.body.innerText.includes('Affaire exemple modifiée') || [...document.querySelectorAll('input, textarea')].some((c) => c.value === 'Affaire exemple modifiée')), { message: 'la fiche a été redessinée avec le nouveau titre' }).toBe(true);
  await attendreCalme(page);
  await expect(page.locator('.onglet-devis [data-role="echec-ecran"]')).toBeVisible();
  await expect(page.locator('.onglet-devis [data-etat="chargement"]')).toHaveCount(0);
});

// Un ancien lien ouvert à froid : l'écran redirige pendant son montage, qui arrive maintenant APRÈS l'activation de la coque sur l'ancienne adresse.
for (const cas of [
  { nom: 'devis/fiche/<id>', route: 'devis/fiche/inconnu', arrivee: /#\/devis\/voir\/inconnu$/ },
  { nom: '#/crm', route: 'crm', arrivee: /#\/crm\/accueil$/ },
  { nom: 'achatsfactures/pile', route: 'achatsfactures/pile', arrivee: /#\/achatsfactures\/liste$/, principaux: ['Factures'] }, // 16/12/2026 : la liste des factures a son onglet principal (un seul à la fois)
]) {
  test(`L ancien lien ouvert à froid (${cas.nom}) : l’adresse d’arrivée, AUCUN onglet de travail (une page, le menu = une page, 06/12/2026)`, async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'l’écran des Factures n’a pas de base ici : il affiche son propre message' });
    await connecter(page, JEROME, { route: cas.route, attendreAccueil: false });
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(page).toHaveURL(cas.arrivee);
    await expect(attente(page)).toHaveCount(0);
    await attendreCalme(page);
    const onglets = page.locator('[data-role="barre-postes"] .poste');
    console.log(`@@ONGLETS ${cas.nom} : ${JSON.stringify(await onglets.allTextContents())}`);
    await expect(onglets).toHaveCount(0);
    if (cas.principaux) { // une page d'une famille (onglet principal fixe, 16/12/2026) : la rangée montre ses onglets principaux, aucun onglet de travail
      await expect(page.locator('.coquille')).not.toHaveClass(/sans-postes/);
      await expect(page.locator('[data-role="onglets-principaux"] [role="tab"]')).toHaveText(cas.principaux);
    } else await expect(page.locator('.coquille')).toHaveClass(/sans-postes/); // la rangée est masquée, pas de bande vide
  });
}
