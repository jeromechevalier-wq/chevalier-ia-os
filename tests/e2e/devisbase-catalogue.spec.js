// Devis 0.2.0, PR 3a (28/11/2026) : module `devisbase`, écran Catalogue en lecture, export, direct. Aucun émulateur de fonctions : la réponse de `devisBase`
// est simulée (protocole « callable », préparation CORS comprise, modèle tests/e2e/pilotage.spec.js). Le module s'allume par le champ `modules` de
// reglages_maison/ecran (semé comme dans tests/e2e/maison-modules.spec.js). Le badge (mention `espace_base`) vient du crochet de test `window.__accesBase`.
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase/ (une par état, nommée avec le projet : ordinateur ou telephone).
// Données fictives : « Prise double », prix d'achat 100 €, marge 20 → 120,00 €.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, attendreCalme, estTelephone, ecrireDocument, allerA, ouvrirSectionReglages, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, montrerEntree } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/devisbase/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const erreurServeur = (status, code, message) => ({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: code, message } }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

// ---------------------------------------------------------------- données fictives
const FAMILLES = [
  { id: 'fam-1', nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'fournitures', actif: true, modifieLe: '2026-11-28T09:00:00Z' },
  { id: 'fam-1a', nom: 'Électricité', parentId: 'fam-1', type: null, cleDepart: null, actif: true, modifieLe: '2026-11-28T09:00:00Z' },
  { id: 'fam-2', nom: 'Main d’œuvre', parentId: null, type: 'type02', cleDepart: 'type02', actif: true, modifieLe: '2026-11-28T09:00:00Z' },
];
// PR 3b-1 : le prix de vente et la marge appliquée viennent du service (règle « une porte par action ») ; le faux serveur les calcule comme lui (marge vide = 20 %).
function prixDuService(a) {
  if (a.prixVenteForce !== null && a.prixVenteForce !== undefined) return { prixVente: Number(a.prixVenteForce), margeAppliquee: null };
  if (a.type === 'texte' || a.prixAchat === null || a.prixAchat === undefined) return { prixVente: null, margeAppliquee: null };
  const marge = a.marge === null || a.marge === undefined ? 20 : Number(a.marge);
  return { prixVente: Math.round(Number(a.prixAchat) * (100 + marge)) / 100, margeAppliquee: marge };
}
const article = (id, x = {}) => {
  const a = {
    id, libelle: `Article ${id}`, unite: 'u', prixAchat: '100.00', code: '', tauxTva: '20.00', type: 'type01', prixVenteForce: null, marge: null,
    reference: '', marque: '', familleId: null, urlSource: null, actif: true, creeLe: '2026-11-01T09:00:00Z', modifieLe: '2026-11-01T09:00:00Z', ...x,
  };
  return { ...a, ...prixDuService(a) };
};
const ARTICLES = [
  article('a1', { libelle: 'Prise double', code: 'PR-01', familleId: 'fam-1a', marque: 'Marque A', modifieLe: '2026-11-20T09:00:00Z' }),
  article('a2', { libelle: 'Câble souple', code: 'CA-02', familleId: 'fam-1', prixAchat: '50.00', marge: '50.00', modifieLe: '2026-11-25T09:00:00Z' }),
  article('a3', { libelle: 'Pose d’un interrupteur', code: 'MO-03', familleId: 'fam-2', type: 'type02', unite: 'h', prixAchat: '200.00', reference: 'REF-prise' }),
  article('a4', { libelle: 'Prisé murale ancienne', familleId: 'fam-1a', actif: false }),
  article('a5', { libelle: 'Mention sur le devis', type: 'texte', prixAchat: null, unite: null, tauxTva: null, familleId: null }),
];

/**
 * Faux serveur `devisBase` : `repondre(corps, numero)` rend la réponse (sinon : catalogue `articles` / `familles` paginé comme le vrai service).
 * Renvoie la liste des corps reçus.
 */
async function simulerServeur(page, { articles = ARTICLES, familles = FAMILLES, total = null, repondre = null } = {}) {
  const appels = [];
  await page.route('**/devisBase', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const corps = route.request().postDataJSON()?.data ?? {};
    appels.push(corps);
    const special = repondre?.(corps, appels.length);
    if (special) return route.fulfill(special);
    if (corps.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles }));
    const debut = corps.decalage ?? 0;
    return route.fulfill(ok({ ok: true, articles: articles.slice(debut, debut + (corps.limite ?? 500)), total: total ?? articles.length }));
  });
  return appels;
}
/** Badge simulé (mêmes mentions que le vrai) ; compte les lectures du badge dans window.__lecturesBadge. Sans `espace` : pas de mention espace_base. */
async function poserBadge(page, espace = 'espace-essai') {
  await page.addInitScript((e) => {
    window.__lecturesBadge = 0;
    window.__accesBase = { jeton: 'jeton-fictif', get claims() { window.__lecturesBadge += 1; return e ? { role: 'authenticated', espace_base: e } : { role: 'authenticated' }; } };
  }, espace);
}
async function ouvrirMenu(page) {
  if (estTelephone(page) && !(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
}
async function fermerMenu(page) {
  if (estTelephone(page) && (await page.locator('.coquille.menu-ouvert').count())) await page.keyboard.press('Escape');
}
/** Maison où seul Devis 0.2.0 est allumé ; le titulaire arrive sur le Catalogue. */
async function ouvrirCatalogue(page, { modules = ['devisbase'], email = JEROME } = {}) {
  await semerModules(modules);
  await connecter(page, email, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
}
const lignes = (page) => page.locator('.tableau-catalogue-base tbody tr');
const actionsRecues = (appels) => [...new Set(appels.map((a) => a.action))];
const verifierLectureSeule = (appels) => { for (const a of appels) expect(['lister_articles', 'lister_familles']).toContain(a.action); };

// ---------------------------------------------------------------- C2 à C4 : allumage

test('C2 sans champ `modules` (CRM de Jérôme) : aucune entrée « Devis 0.2.0 » au menu, la route ramène à l’accueil', async ({ page }, info) => {
  const appels = await simulerServeur(page);
  await connecter(page);
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-entree[data-chemin^="devisbase"]')).toHaveCount(0);
  await expect(page.locator('.menu .menu-groupe[data-bloc="devisbase"]')).toHaveCount(0);
  await expect(page.locator('.menu .menu-entree[data-chemin="devis/liste"]')).toHaveCount(1);
  await capturer(page, info, 'C2-menu-sans-devisbase');
  await fermerMenu(page);
  // Changement d'adresse dans la page (pas de rechargement : un rechargement coupe l'écoute Firestore en cours et le navigateur note un 400 sans lien avec l'écran).
  await page.evaluate(() => { location.hash = '#/devisbase/catalogue'; });
  // Chez Jérôme (sans champ `modules`), une route d'un module non monté ramène à l'accueil (comportement inchangé de js/main.js, ROUTE_DEFAUT) : jamais l'écran du catalogue.
  await expect(page).toHaveURL(/#\/crm\/accueil$/);
  await expect(page.locator('.grille-objectifs')).toBeVisible();
  await expect(page.locator('.page-devisbase')).toHaveCount(0);
  await capturer(page, info, 'C2-route-renvoyee-accueil');
  expect(appels).toEqual([]);
});

test('C3 réglage [devis, devisbase] : le menu montre « Devis », jamais « Devis 0.2.0 »', async ({ page }, info) => {
  const appels = await simulerServeur(page);
  await semerModules(['devis', 'devisbase']);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-entree[data-chemin="devis/liste"]')).toHaveCount(1);
  await expect(page.locator('.menu .menu-entree[data-chemin^="devisbase"]')).toHaveCount(0);
  await capturer(page, info, 'C3-devis-seul');
  await fermerMenu(page);
  expect(appels).toEqual([]);
});

test('C4 réglage [5 Achats, devisbase], compte non titulaire : bloc Achats et entrée « Devis 0.2.0 », arrivée sur Factures', async ({ page }, info) => {
  await simulerServeur(page);
  await poserBadge(page);
  await semerModules([...ACHATS, 'devisbase']);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  await ouvrirMenu(page);
  const blocs = await page.locator('.menu .menu-groupe').evaluateAll((els) => els.map((e) => e.dataset.bloc));
  expect(blocs).toContain('achats');
  expect(blocs).toContain('devisbase');
  expect(blocs).not.toContain('console');
  const entree = page.locator('.menu .menu-entree[data-chemin^="devisbase"]');
  await expect(entree).toHaveCount(1);
  await capturer(page, info, 'C4-menu-maison');
  await montrerEntree(page, 'devisbase/catalogue');
  await entree.click();
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await fermerMenu(page);
});

// ---------------------------------------------------------------- C5 à C7 : la liste

test('C5 liste : titre, compteur, colonnes, « Parent › Sous-famille », 120,00 € pour 100 € à 20 % (marge vide = défaut), « — » sans prix ; lecture seule', async ({ page }, info) => {
  const appels = await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await expect(lignes(page)).toHaveCount(4); // l'article désactivé est dans Archives
  await expect(page.locator('.page-devisbase .compteur-liste')).toHaveText('4 articles');
  if (!estTelephone(page)) await expect(page.locator('.tableau-catalogue-base thead th')).toHaveText(['Libellé', 'Code', 'Famille', 'Unité', 'Prix d’achat HT', 'Marge', 'Prix de vente HT', 'TVA']);
  const prise = page.locator('.tableau-catalogue-base tr[data-id="a1"]');
  await expect(prise.locator('[data-colonne="libelle"]')).toContainText('Prise double');
  await expect(prise.locator('[data-colonne="famille"]')).toContainText('Fournitures › Électricité');
  await expect(prise.locator('[data-colonne="prixAchat"]')).toHaveText(/100,00\s€/);
  await expect(prise.locator('[data-colonne="marge"]')).toHaveText('20 % (défaut)');
  await expect(prise.locator('[data-colonne="prixVente"]')).toHaveText(/120,00\s€/);
  await expect(prise.locator('[data-colonne="tauxTva"]')).toHaveText('20 %');
  await expect(page.locator('tr[data-id="a2"] [data-colonne="prixVente"]')).toHaveText(/75,00\s€/); // 50 € à 50 %
  await expect(page.locator('tr[data-id="a2"] [data-colonne="famille"]')).toContainText('Fournitures');
  const texte = page.locator('tr[data-id="a5"]');
  for (const c of ['prixAchat', 'marge', 'prixVente', 'unite', 'famille', 'tauxTva']) await expect(texte.locator(`[data-colonne="${c}"]`)).toHaveText('—');
  await expect(prise.locator('.texte-2-lignes').first()).toHaveAttribute('title', 'Prise double');
  // Bouton unique (25/12/2026) : plus de « + Article » dans la page, on crée par « + Nouveau » ; la liste reste lue sans rien écrire tant qu'on n'ouvre pas de fiche.
  await expect(page.locator('.page-devisbase .bouton-principal')).toHaveCount(0);
  await expect(page.locator('[data-role="bouton-plus"]')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'C5-liste');
  expect(actionsRecues(appels).sort()).toEqual(['lister_articles', 'lister_familles']);
  for (const a of appels.filter((x) => x.action === 'lister_articles')) expect(a).toEqual({ action: 'lister_articles', actif: 'tous', limite: 500, decalage: 0 });
  verifierLectureSeule(appels);
});

test('C6 plusieurs pages : 1 200 articles = 3 appels (0, 500, 1 000) ; plus de 5 000 = 10 appels au plus et « liste incomplète »', async ({ page }, info) => {
  const beaucoup = Array.from({ length: 1200 }, (_, i) => article(`p${String(i).padStart(4, '0')}`));
  const appels = await simulerServeur(page, { articles: beaucoup });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('.page-devisbase .compteur-liste')).toHaveText('1200 articles');
  expect(appels.filter((a) => a.action === 'lister_articles').map((a) => a.decalage)).toEqual([0, 500, 1000]);
  await expect(page.locator('[data-role="incomplet"]')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const trop = Array.from({ length: 5200 }, (_, i) => article(`q${String(i).padStart(4, '0')}`));
  const appels2 = await simulerServeur(page, { articles: trop });
  await page.reload();
  await expect(page.locator('.page-devisbase .compteur-liste')).toHaveText('5000 articles', { timeout: 20_000 });
  expect(appels2.filter((a) => a.action === 'lister_articles')).toHaveLength(10);
  await expect(page.locator('[data-role="incomplet"]')).toHaveText('Le catalogue a plus de 5 000 articles : la liste est incomplète.');
  await capturer(page, info, 'C6-liste-incomplete');
  verifierLectureSeule([...appels, ...appels2]);
});

test('C7 recherche sans accents, filtre Famille (sous-familles comprises, « ou »), Archives puis retour, tri par prix de vente', async ({ page }, info) => {
  const appels = await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un article' });
  await recherche.fill('prise'); // libellé « Prise double », référence « REF-prise » (l'article « Prisé » désactivé est dans Archives)
  await expect(lignes(page)).toHaveCount(2);
  await recherche.fill('MARQUE a');
  await expect(lignes(page)).toHaveCount(1);
  await recherche.fill('ca-02');
  await expect(lignes(page)).toHaveText([/Câble souple/]);
  await recherche.fill('');
  // Filtre « Famille » : Fournitures compte Électricité ; puis Fournitures OU Main d’œuvre.
  await page.locator('.page-devisbase [data-action="filtres"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('input[data-cle="familles"][data-valeur="fam-1"]').check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(page.locator('.page-devisbase [data-action="filtres"] .compteur-filtres')).toHaveText('1');
  await page.locator('.page-devisbase [data-action="filtres"]').click();
  await fenetre.locator('input[data-cle="familles"][data-valeur="fam-2"]').check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(page.locator('.page-devisbase [data-action="filtres"] .compteur-filtres')).toHaveText('2');
  await capturer(page, info, 'C7-filtre-famille');
  await page.locator('.page-devisbase [data-action="filtres"]').click();
  await fenetre.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(lignes(page)).toHaveCount(4);
  // Archives : les articles désactivés seulement, puis retour sur Liste.
  await page.locator('.page-devisbase .bascule-vue[data-vue="archives"]').click();
  await expect(lignes(page)).toHaveText([/Prisé murale ancienne/]);
  await expect(page.locator('.page-devisbase .compteur-liste')).toHaveText('1 article désactivé');
  await capturer(page, info, 'C7-archives');
  await page.locator('.page-devisbase .bascule-vue[data-vue="liste"]').click();
  await expect(lignes(page)).toHaveCount(4);
  // Tri par prix de vente (décroissant par défaut), l'article sans prix à la fin.
  await page.locator('.page-devisbase .champ-tri').selectOption('prixVente');
  await expect(lignes(page).locator('[data-colonne="libelle"]')).toHaveText([/Pose d’un interrupteur/, /Prise double/, /Câble souple/, /Mention sur le devis/]);
  await page.locator('.page-devisbase [data-action="inverser-tri"]').click();
  await expect(lignes(page).locator('[data-colonne="libelle"]')).toHaveText([/Câble souple/, /Prise double/, /Pose d’un interrupteur/, /Mention sur le devis/]);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  verifierLectureSeule(appels);
});

// ---------------------------------------------------------------- C8, C9 : cas vides et erreurs

test('C8 cas vides : catalogue vide, recherche sans résultat (« Tout effacer »), Archives vide, familles vides', async ({ page }, info) => {
  let articles = [];
  let familles = [];
  const appels = await simulerServeur(page, { repondre: (c) => (c.action === 'lister_familles' ? ok({ ok: true, familles }) : ok({ ok: true, articles, total: articles.length })) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const vide = page.locator('.page-devisbase [data-etat="vide"]');
  // PR 3b-1 : catalogue vide ET sans famille → une ligne d'aide (lien vers Réglages > Devis 0.2.0 > « Familles d'articles ») sous le message.
  await expect(vide.locator('p').first()).toHaveText('Ton catalogue est vide pour l\'instant.');
  await expect(vide.locator('[data-role="aide-familles"] a')).toHaveAttribute('href', '#/reglages/devisbase/reglages-familles-devisbase');
  await expect(vide.locator('button')).toHaveCount(1); // bouton unique : la liste vide garde son bouton au milieu
  await expect(vide.locator('button')).toHaveText('Article');
  await expect(page.locator('.page-devisbase [data-etat="erreur"]')).toHaveCount(0);
  await capturer(page, info, 'C8-catalogue-vide');
  // Articles présents, familles vides : colonne Famille « — », bouton « Filtres » caché (PR 3b-1 : sa fenêtre serait vide), pas de ligne d'aide.
  articles = [article('v1', { libelle: 'Prise double' })];
  familles = [];
  await page.reload();
  await expect(lignes(page)).toHaveCount(1);
  await expect(page.locator('tr[data-id="v1"] [data-colonne="famille"]')).toHaveText('—');
  await expect(page.locator('.page-devisbase [data-action="filtres"]')).toBeHidden();
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('zzz');
  await expect(vide).toContainText('Aucun article ne correspond à ta recherche.');
  await capturer(page, info, 'C8-aucun-resultat');
  await vide.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un article' })).toHaveValue('');
  await page.locator('.page-devisbase .bascule-vue[data-vue="archives"]').click();
  await expect(vide).toHaveText('Aucun article désactivé.');
  await capturer(page, info, 'C8-archives-vides');
  verifierLectureSeule(appels);
});

const ERREURS = [
  { nom: 'eteint', reponse: () => erreurServeur(403, 'PERMISSION_DENIED', 'Devis 0.2.0 n\'est pas allumé dans cet espace.'), message: 'Devis 0.2.0 n\'est pas allumé dans cet espace.', bouton: null },
  { nom: 'acces', reponse: () => erreurServeur(403, 'PERMISSION_DENIED', 'Accès à la base refusé.'), message: 'Ton accès à la base n\'est pas à jour.', bouton: 'reverifier' },
  { nom: 'session', reponse: () => erreurServeur(401, 'UNAUTHENTICATED', 'x'), message: 'Ta session a expiré : reconnecte-toi.', bouton: 'reessayer' },
  { nom: 'pas-branchee', reponse: () => erreurServeur(400, 'FAILED_PRECONDITION', 'La base n\'est pas encore branchée.'), message: 'La base n\'est pas encore branchée.', bouton: 'reessayer' },
  { nom: 'pas-installe', reponse: () => erreurServeur(400, 'FAILED_PRECONDITION', 'Le catalogue n\'est pas encore installé dans la base.'), message: 'Le catalogue n\'est pas encore installé dans la base.', bouton: 'reessayer' },
  { nom: 'precondition-inconnue', reponse: () => erreurServeur(400, 'FAILED_PRECONDITION', 'détail technique à ne pas montrer'), message: 'Le catalogue ne se charge pas.', bouton: 'reessayer' },
  { nom: 'souci', reponse: () => erreurServeur(503, 'UNAVAILABLE', 'x'), message: 'La base a un souci, réessaie dans un instant.', bouton: 'reessayer' },
  { nom: 'absente', reponse: () => erreurServeur(404, 'NOT_FOUND', 'x'), message: 'Le catalogue n\'est pas encore branché sur cet espace.', bouton: 'reessayer' },
  { nom: 'interne', reponse: () => erreurServeur(500, 'INTERNAL', 'x'), message: 'Le catalogue n\'est pas encore branché sur cet espace.', bouton: 'reessayer' },
  { nom: 'refus-ok-false', reponse: () => ok({ ok: false, erreurs: { actif: 'détail technique à ne pas montrer' } }), message: 'Le catalogue ne se charge pas.', bouton: 'reessayer' },
];

test('C9 chaque erreur de la fonction : message lisible dans la page, bouton qui convient, jamais de texte technique', ATTENDUES, async ({ page }, info) => {
  let courante = ERREURS[0];
  const appels = await simulerServeur(page, { repondre: () => courante.reponse() });
  await poserBadge(page);
  await semerModules(['devisbase']);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  for (const e of ERREURS) {
    courante = e;
    await page.reload();
    const zone = page.locator('.page-devisbase [data-etat="erreur"]');
    await expect(zone, e.nom).toContainText(e.message);
    await expect(zone).not.toContainText('détail technique');
    await expect(zone.locator('button')).toHaveCount(e.bouton ? 1 : 0);
    if (e.bouton) await expect(zone.locator(`[data-action="${e.bouton}"]`)).toHaveCount(1);
    if (['eteint', 'pas-installe', 'souci', 'acces'].includes(e.nom)) await capturer(page, info, `C9-${e.nom}`);
  }
  verifierLectureSeule(appels);
});

test('C9 « Réessayer » relance l\'appel ; « Revérifier » demande un badge neuf puis recharge', ATTENDUES, async ({ page }) => {
  let mode = 'souci';
  const appels = await simulerServeur(page, { repondre: () => (mode === 'souci' ? erreurServeur(503, 'UNAVAILABLE', 'x') : (mode === 'acces' ? erreurServeur(403, 'PERMISSION_DENIED', 'Accès à la base refusé.') : null)) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const zone = page.locator('.page-devisbase [data-etat="erreur"]');
  await expect(zone).toContainText('La base a un souci');
  mode = 'ok';
  const avant = appels.length;
  await zone.locator('[data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(4);
  expect(appels.length).toBeGreaterThan(avant);
  mode = 'acces';
  await page.reload();
  await expect(zone).toContainText('Ton accès à la base n\'est pas à jour.');
  mode = 'ok';
  const lectures = await page.evaluate(() => window.__lecturesBadge);
  const avant2 = appels.length;
  await zone.locator('[data-action="reverifier"]').click();
  await expect(lignes(page)).toHaveCount(4);
  expect(await page.evaluate(() => window.__lecturesBadge)).toBeGreaterThan(lectures);
  expect(appels.length).toBeGreaterThan(avant2);
  verifierLectureSeule(appels);
});

// ---------------------------------------------------------------- C10 : direct

test('C10 direct : le premier instantané ne recharge rien ; un signal = UN rechargement ; son contenu n\'est jamais affiché ; plus rien après avoir quitté l\'écran', async ({ page }, info) => {
  const appels = await simulerServeur(page);
  await poserBadge(page, 'espace-essai');
  await ouvrirCatalogue(page);
  await expect(lignes(page)).toHaveCount(4);
  const lectures = () => appels.filter((a) => a.action === 'lister_familles').length;
  await attendreCalme(page);
  await page.waitForTimeout(1500); // l'écoute est posée et son premier instantané reçu
  expect(lectures()).toBe(1);
  await ecrireDocument('devisbase_signaux/espace-essai', { compteur: 1, objet: '<b>x</b>' });
  await ecrireDocument('devisbase_signaux/espace-essai', { compteur: 2, objet: 42 });
  await expect.poll(lectures, { timeout: 10_000 }).toBe(2);
  await page.waitForTimeout(2000);
  expect(lectures()).toBe(2); // deux écritures rapprochées : un seul rechargement
  await expect(page.locator('#contenu')).not.toContainText('<b>');
  await expect(lignes(page)).toHaveCount(4); // la liste reste affichée
  await capturer(page, info, 'C10-apres-signal');
  // Quitter l'écran : plus d'écoute.
  await allerA(page, 'Réglages');
  await expect(page.locator('.page-devisbase')).toHaveCount(0);
  await ecrireDocument('devisbase_signaux/espace-essai', { compteur: 3, objet: 'articles' });
  await page.waitForTimeout(2500);
  expect(lectures()).toBe(2);
  verifierLectureSeule(appels);
});

test('C10 sans mention espace_base dans le badge : aucune écoute, l\'écran marche', async ({ page }) => {
  const appels = await simulerServeur(page);
  await poserBadge(page, null);
  await ouvrirCatalogue(page);
  await expect(lignes(page)).toHaveCount(4);
  await attendreCalme(page);
  await page.waitForTimeout(1000);
  await ecrireDocument('devisbase_signaux/espace-essai', { compteur: 1 });
  await page.waitForTimeout(2500);
  expect(appels.filter((a) => a.action === 'lister_familles')).toHaveLength(1);
});

// ---------------------------------------------------------------- C12 : export

test('C12 Réglages > Devis 0.2.0 > « Sauvegarde du catalogue » : deux fichiers (articles désactivés compris, aucun identifiant interne) ; erreur = toast', ATTENDUES, async ({ page }, info) => {
  let refuser = false;
  const appels = await simulerServeur(page, { repondre: () => (refuser ? erreurServeur(503, 'UNAVAILABLE', 'x') : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Devis 0.2.0');
  const section = page.locator('#reglages-export-devisbase');
  await expect(section.locator('h2')).toHaveText('Sauvegarde du catalogue');
  await expect(section.locator('.bouton-principal')).toHaveCount(0);
  await capturer(page, info, 'C12-section');
  const [dlA] = await Promise.all([page.waitForEvent('download'), section.locator('[data-action="exporter-articles"]').click()]);
  expect(dlA.suggestedFilename()).toMatch(/^catalogue-articles-\d{4}-\d{2}-\d{2}\.csv$/);
  const csvA = (await readFile(await dlA.path(), 'utf8')).replace(/^﻿/, '').split('\r\n');
  expect(csvA[0]).toBe('Libellé;Code;Famille;Sous-famille;Unité;Type;Prix d’achat HT;Marge;Prix de vente HT;TVA (%);Référence;Marque;Adresse de la page produit;Actif;Créé le;Modifié le');
  expect(csvA).toContain('Prise double;PR-01;Fournitures;Électricité;u;Fourniture;100,00;;120,00;20,00;;Marque A;;Oui;01/11/2026;20/11/2026');
  expect(csvA.some((l) => l.startsWith('Prisé murale ancienne;') && l.includes(';Non;'))).toBe(true);
  expect(csvA.join('\n')).not.toMatch(/fam-1|a1;|\ba4\b/);
  const [dlF] = await Promise.all([page.waitForEvent('download'), section.locator('[data-action="exporter-familles"]').click()]);
  expect(dlF.suggestedFilename()).toMatch(/^catalogue-familles-\d{4}-\d{2}-\d{2}\.csv$/);
  const csvF = (await readFile(await dlF.path(), 'utf8')).replace(/^﻿/, '').split('\r\n');
  expect(csvF.slice(0, 3)).toEqual(['Nom;Famille parente;Type;Actif', 'Fournitures;;Fourniture;Oui', 'Électricité;Fournitures;;Oui']);
  refuser = true;
  await section.locator('[data-action="exporter-articles"]').click();
  await expect(page.locator('.toast-erreur').filter({ hasText: 'La base a un souci, réessaie dans un instant.' })).toBeVisible();
  verifierLectureSeule(appels);
});

// ---------------------------------------------------------------- C14 : téléphone

test('C14 téléphone : aucun défilement horizontal, la barre passe en colonne, le tiroir du menu se referme', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'format téléphone seulement');
  await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await expect(lignes(page)).toHaveCount(4);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  const largeurs = await page.evaluate(() => {
    const barre = document.querySelector('.page-devisbase .barre-affaires').getBoundingClientRect();
    const champ = document.querySelector('.page-devisbase .champ-avec-icone').getBoundingClientRect();
    const tri = document.querySelector('.page-devisbase .selecteur-tri').getBoundingClientRect();
    return { barre: barre.width, champ: champ.width, triSous: tri.top >= champ.bottom - 1 };
  });
  expect(largeurs.champ).toBeGreaterThan(largeurs.barre * 0.6);
  expect(largeurs.triSous).toBe(true);
  await capturer(page, info, 'C14-telephone');
  await ouvrirMenu(page);
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(0);
});
