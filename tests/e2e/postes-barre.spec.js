// P5 « Onglets PR2 » (spec vues-listes-onglets) : la barre des onglets de travail dans la coque, chez Jérôme. RÉÉCRIT le 06/12/2026 (décisions de Jérôme, dessin « onglets-avant-apres ») :
// LE MENU = UNE PAGE (un clic du menu, du logo ou du menu du compte n'ajoute jamais d'onglet), UNE BARRE PAR FAMILLE, rangée masquée quand il n'y a rien à montrer. Chaque test garde son numéro
// d'avant (P5.x) et affirme désormais « la barre n'a pas bougé » là où il attendait un onglet de liste. Les onglets sont ouverts par des adresses de CHOSE (fournisseur connu par son nom lu :
// achatsfactures/fournisseur-sans-fiche/<nom>, titre = le nom) : aucun appel réseau réel, les écrans d'Achats montrent leur message d'attente. UNE capture par critère dans captures/postes-barre/.
// P5.13 (chez un client) est dans postes-barre-client.spec.js. Les captures du dessin (1 à 8) sont dans onglets-familles.spec.js.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, basculerThemeParMenu, choisirDansMenuUtilisateur } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/postes-barre/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const CADRE = '.barre-postes-cadre';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const fermer = (page, nom) => page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const toutFermer = (page) => page.locator('[data-role="tout-fermer-postes"]');
const hash = (page) => page.evaluate(() => location.hash);
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
/** Ouvre (ou retrouve) l'onglet d'un fournisseur connu par son nom lu : une chose de la famille « fournisseurs », titre = le nom. */
async function ouvrirFournisseur(page, nom) {
  await aller(page, `achatsfactures/fournisseur-sans-fiche/${encodeURIComponent(nom)}`);
  await expect(actif(page)).toHaveAttribute('title', nom);
}
/** Clic sur une entrée du menu : la page s'affiche, AUCUN onglet n'est créé (le menu = une page). */
async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href);
  await expect(lien).toHaveAttribute('aria-current', 'page'); // la coque a fini d'activer la page (sa barre est redessinée)
  await expect(actif(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page);
});

test('P5.1 premier affichage : AUCUN onglet (plus d’onglet « Accueil »), rangée masquée ; dès qu’une chose s’ouvre, la barre apparaît au-dessus du titre et l’actif se distingue par trait, fond et graisse', async ({ page }) => {
  await expect(onglets(page)).toHaveCount(0);
  await expect(page.locator(CADRE)).toBeHidden();
  await expect(page.locator('.coquille')).toHaveClass(/sans-postes/);
  await capture(page, 'P5.1-barre-vide');
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await expect(page.locator(BARRE)).toHaveAttribute('aria-label', 'Onglets de travail');
  await expect(page.locator(CADRE)).toBeVisible();
  const haut = await page.locator(CADRE).boundingBox();
  const contenu = await page.locator('#contenu').boundingBox();
  expect(haut.y + haut.height).toBeLessThanOrEqual(contenu.y + 1);
  const styles = await page.evaluate(() => [...document.querySelectorAll('.poste-cadre')].map((c) => { const s = getComputedStyle(c); return { actif: c.classList.contains('actif'), trait: s.borderTopColor, fond: s.backgroundColor, poids: s.fontWeight }; }));
  const [a, i] = [styles.find((x) => x.actif), styles.find((x) => !x.actif)];
  expect(a.trait).not.toBe(i.trait);
  expect(a.fond).not.toBe(i.fond);
  expect(a.poids).not.toBe(i.poids);
  // dessin 6 : l'onglet actif est plus CLAIR que la barre, dans les deux thèmes
  const plusClair = () => page.evaluate(() => {
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    return lum(getComputedStyle(document.querySelector('.poste-cadre.actif')).backgroundColor) > lum(getComputedStyle(document.querySelector('.barre-postes-cadre')).backgroundColor);
  });
  expect(await plusClair(), 'thème de départ').toBe(true);
  await basculerThemeParMenu(page);
  expect(await plusClair(), 'autre thème').toBe(true);
});

test('P5.2 un clic sur « Prix en hausse » (page hors famille) puis sur « Affaires » affiche la page SANS créer d’onglet ; la barre n’a pas bougé @smoke', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  expect(await noms(page)).toEqual([]); // page hors famille : aucune barre
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  await clicMenu(page, 'crm/affaires');
  expect(await noms(page)).toEqual([]);
  await clicMenu(page, 'achatsfactures/liste');
  await expect.poll(() => noms(page)).toEqual(['Alpha Matéri…fiche à créer']); // l'onglet de la famille est toujours là, jamais un onglet de liste
  await capture(page, 'P5.2-menu-sans-onglet');
});

test('P5.3 « Factures » et « Nouvelles factures » : la même page, aucun onglet', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  expect(await noms(page)).toEqual([]);
  await clicMenu(page, 'achatsfactures/liste');
  expect(await noms(page)).toEqual([]);
  // 16/12/2026 (onglet principal fixe, décision de Jérôme) : la rangée n'est plus masquée sur la liste des factures ; seuls les onglets principaux « Factures » et « Fournisseurs » y sont, sans « Tout fermer ».
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(page.locator('[data-role="onglets-principaux"] [role="tab"]')).toHaveText(['Factures', 'Fournisseurs']);
  await expect(toutFermer(page)).toBeHidden();
  await capture(page, 'P5.3-aucun-onglet-factures');
});

test('P5.4 nom limité à 12 caractères suivis de « … », nom complet au survol ; les noms courts restent entiers', async ({ page }) => {
  await ouvrirFournisseur(page, 'Ferronnerie du Verdon');
  await ouvrirFournisseur(page, 'Bois Sud');
  expect(await noms(page)).toEqual(['Ferronnerie …fiche à créer', 'Bois Sudfiche à créer']);
  await expect(onglets(page).nth(0)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(onglets(page).nth(1)).not.toContainText('…');
  await expect(fermer(page, 'Ferronnerie du Verdon')).toHaveCount(1); // le nom accessible de la croix donne le nom complet
  await capture(page, 'P5.4-noms');
});

test('P5.5 fermer l’onglet actif active son voisin de gauche (ou de droite pour le premier) DANS SA FAMILLE ; fermer un onglet non actif ne change rien', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await ouvrirFournisseur(page, 'Gamma Bois');
  expect(await noms(page)).toEqual(['Alpha Matéri…fiche à créer', 'Beta Négocefiche à créer', 'Gamma Boisfiche à créer']);
  // fermer un onglet non actif : l'actif et l'adresse restent
  const avant = await hash(page);
  await fermer(page, 'Beta Négoce').click();
  expect(await noms(page)).toEqual(['Alpha Matéri…fiche à créer', 'Gamma Boisfiche à créer']);
  await expect(actif(page)).toHaveAttribute('title', 'Gamma Bois');
  expect(await hash(page)).toBe(avant);
  // fermer l'actif (le dernier) : le voisin de gauche devient actif et l'adresse devient la sienne
  await fermer(page, 'Gamma Bois').click();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  expect(decodeURIComponent(await hash(page))).toBe('#/achatsfactures/fournisseur-sans-fiche/Alpha Matériaux');
  await capture(page, 'P5.5-fermer-actif');
  // le premier, actif, avec un voisin à droite : c'est lui qui devient actif
  await ouvrirFournisseur(page, 'Delta Fer');
  await onglets(page).first().click();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  await fermer(page, 'Alpha Matériaux').click();
  await expect(actif(page)).toHaveAttribute('title', 'Delta Fer');
});

test('P5.6 fermer le dernier onglet ramène à la DERNIÈRE PAGE affichée (jamais un onglet « Accueil ») : plus aucun onglet de travail, l’onglet principal surligné', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await fermer(page, 'Alpha Matériaux').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste/a-examiner');
  await expect(onglets(page)).toHaveCount(0);
  // 16/12/2026 (onglet principal fixe) : sur « Nouvelles factures », la rangée reste visible avec ses onglets principaux, « Factures » surligné ; aucun onglet de travail.
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(page.locator('[data-role="onglets-principaux"] [aria-selected="true"]')).toHaveText('Factures');
  await capture(page, 'P5.6-retour-derniere-page');
});

test('P5.7 barre pleine : une seule ligne, « ▾ N autres » avec le vrai N, l’actif toujours visible ; « Tout fermer » reste à droite ; tout tient = pas de bouton', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  const nomsLongs = ['Alpha Matériaux', 'Beta Négoce Sud', 'Gamma Bois Est', 'Delta Fer Ouest', 'Epsilon Béton', 'Zeta Plâtre', 'Eta Tuiles', 'Theta Verre'];
  await ouvrirFournisseur(page, nomsLongs[0]);
  await expect(page.locator('[data-role="postes-autres"]')).toBeHidden();
  const hauteurAvant = (await page.locator(CADRE).boundingBox()).height;
  for (const n of nomsLongs.slice(1)) await ouvrirFournisseur(page, n);
  const total = await onglets(page).count();
  expect(total).toBe(nomsLongs.length);
  const visibles = await page.locator('.poste-cadre:not([hidden])').count();
  const bouton = page.locator('[data-role="postes-autres"]');
  await expect(bouton).toBeVisible();
  expect(visibles).toBeLessThan(total);
  await expect(bouton).toHaveText(`▾ ${total - visibles} autres`);
  expect((await page.locator(CADRE).boundingBox()).height).toBe(hauteurAvant); // une seule ligne : la hauteur ne change pas
  await expect(page.locator('.poste-cadre.actif')).toBeVisible();
  await expect(toutFermer(page)).toBeVisible(); // jamais replié dans « ▾ N autres »
  const [b, t] = [await bouton.boundingBox(), await toutFermer(page).boundingBox()];
  expect(t.x).toBeGreaterThan(b.x);
  await capture(page, 'P5.7-barre-pleine');
  await bouton.click();
  const items = page.locator('.menu-pop [role="menuitem"]');
  expect(await items.count()).toBe(total - visibles);
  const premier = (await items.first().textContent()).trim();
  await items.first().click();
  await expect(actif(page)).toHaveAttribute('title', premier);
  await expect(page.locator('.poste-cadre.actif')).toBeVisible();
  const reste = await page.locator('.poste-cadre[hidden]').count();
  await expect(bouton).toHaveText(`▾ ${reste} ${reste === 1 ? 'autre' : 'autres'}`); // le vrai N après le choix d'un onglet caché
  await page.setViewportSize({ width: 2600, height: 800 });
  await expect(bouton).toBeHidden();
  await expect(page.locator('.poste-cadre[hidden]')).toHaveCount(0);
});

test('P5.8 Retour (O10) : le bouton Retour du navigateur ramène l’adresse d’avant (un onglet ou une page), sans créer ni supprimer d’onglet', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await page.goBack();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  expect(await onglets(page).count()).toBe(2);
  await clicMenu(page, 'achatsfactures/liste');
  await page.goBack();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  expect(await onglets(page).count()).toBe(2);
  await capture(page, 'P5.8-retour');
});

test('P5.9 Retour vers l’adresse d’un onglet fermé : l’onglet de la chose est rouvert (jamais un onglet de liste)', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await clicMenu(page, 'achatsfactures/liste');
  await fermer(page, 'Alpha Matériaux').click();
  await expect(onglets(page)).toHaveCount(0);
  await page.goBack();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  expect(await onglets(page).count()).toBe(1);
  await capture(page, 'P5.9-retour-onglet-ferme');
});

test('P5.10 rechargement (O12) : rien n’est gardé (aucun onglet sur une page), rien dans localStorage ni sessionStorage ; un signet de chose marche', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(onglets(page)).toHaveCount(0);
  const gardes = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(gardes.filter((k) => /poste|onglet/i.test(k))).toEqual([]);
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur-sans-fiche/Beta%20N%C3%A9goce');
  await page.reload();
  await expect(actif(page)).toHaveAttribute('title', 'Beta Négoce');
  await expect(onglets(page)).toHaveCount(1);
  await capture(page, 'P5.10-rechargement');
});

test('P5.11 écran non converti (O13) : « Affaires » s’affiche sans onglet et se remonte de zéro au retour, comme avant', async ({ page }) => {
  await clicMenu(page, 'crm/affaires');
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  await page.evaluate(() => document.querySelector('#contenu h1')?.setAttribute('data-marque', 'oui'));
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  await clicMenu(page, 'crm/affaires');
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('#contenu h1')?.getAttribute('data-marque') ?? null)).toBeNull();
  expect(await noms(page)).toEqual([]);
  await capture(page, 'P5.11-affaires');
});

test('P5.12 lien dans un écran vers une page : aucun onglet créé ni remplacé ; l’onglet actif est quitté, pas fermé', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await aller(page, 'crm/affaires');
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  expect(await noms(page)).toEqual([]); // page hors famille : aucune barre
  await aller(page, 'achatsfactures/liste');
  await expect.poll(() => noms(page)).toEqual(['Alpha Matéri…fiche à créer']); // l'onglet était gardé
  await expect(actif(page)).toHaveCount(0); // la page affichée : aucun onglet surligné
  await capture(page, 'P5.12-lien-dans-ecran');
});

test('P5.14 garde de sortie : « Rester » laisse la barre inchangée (croix et « Tout fermer ») ; « Quitter » ferme pour de bon', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await page.evaluate(async () => { const r = await import('./js/os/router.js'); window.__retraitGarde = r.ajouterGardeSortie(() => true, { message: 'Des changements ne sont pas enregistrés.' }); });
  await fermer(page, 'Beta Négoce').click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await capture(page, 'P5.14-fenetre-quitter');
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await expect(actif(page)).toHaveAttribute('title', 'Beta Négoce');
  expect(await onglets(page).count()).toBe(2);
  // un clic sur un AUTRE onglet puis « Rester » : la barre ne bouge pas
  await onglets(page).filter({ hasText: 'Alpha' }).click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await expect(actif(page)).toHaveAttribute('title', 'Beta Négoce');
  expect(await onglets(page).count()).toBe(2);
  // la ✕ de l'actif puis « Quitter » : il est fermé pour de bon, son voisin devient actif
  await fermer(page, 'Beta Négoce').click();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^Quitter/ }).click();
  await expect(actif(page)).toHaveAttribute('title', 'Alpha Matériaux');
  expect(await onglets(page).count()).toBe(1);
  // « Tout fermer » puis « Rester » : rien n'est fermé
  await toutFermer(page).click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await onglets(page).count()).toBe(1);
  // « Tout fermer » puis « Quitter » : la famille est vidée, la dernière page s'affiche
  await toutFermer(page).click();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^Quitter/ }).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await expect(onglets(page)).toHaveCount(0);
});

test('P5.15 texte brut : un titre qui ressemble à du HTML s’affiche en texte, sans image ni alerte', async ({ page }) => {
  let alerte = false;
  page.on('dialog', async (d) => { alerte = true; await d.dismiss(); });
  await page.evaluate(async () => {
    const { creerBarrePostes } = await import('./js/os/barre-postes.js');
    const barre = creerBarrePostes({ surFermer() {}, surChoixCache() {} });
    barre.element.id = 'barre-essai';
    document.body.append(barre.element);
    barre.maj([{ cle: 'chose:x:1', type: 'x', titre: '<img src=x onerror=alert(1)>', adresse: '#/x', etat: {} }], 'chose:x:1');
  });
  await expect(page.locator('#barre-essai [role="tab"]')).toContainText('<img src=x');
  await expect(page.locator('#barre-essai img')).toHaveCount(0);
  expect(alerte).toBe(false);
  await capture(page, 'P5.15-texte-brut');
});

test('P5.18 deux thèmes : la barre et « Tout fermer » se lisent en thème clair ET en thème sombre', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const premier = await theme();
  await capture(page, `P5.18-theme-${premier}`, { clip: { x: 64, y: 0, width: 1216, height: 120 } });
  await basculerThemeParMenu(page);
  const second = await theme();
  expect(second).not.toBe(premier);
  await capture(page, `P5.18-theme-${second}`, { clip: { x: 64, y: 0, width: 1216, height: 120 } });
});

test('P5.20 non-régression : le menu s’allume sur la bonne entrée, la recherche du haut et les raccourcis marchent, la barre d’onglets d’un module reste dans l’écran', async ({ page }) => {
  await clicMenu(page, 'crm/personnes');
  await expect(entree(page, 'crm/personnes')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-role="recherche-globale"]')).toBeVisible();
  await expect(page.locator('[data-role="bouton-plus"]')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('[data-role="recherche-globale"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await clicMenu(page, 'tableauachats/tableau');
  await expect(entree(page, 'tableauachats/tableau')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'crm/personnes')).not.toHaveAttribute('aria-current', 'page');
  // la barre d'onglets du module (js/os/onglets.js) n'est pas touchée : elle reste dans l'écran
  await page.locator('.menu a.menu-entree[data-chemin^="veille"]').first().click();
  await expect(page.locator('#contenu nav.onglets').first()).toBeVisible();
  await expect(page.locator(CADRE)).toBeHidden(); // aucune chose ouverte : rangée masquée
});

test('P5.21 application de module (mode-appli) : la barre est cachée ; elle revient sur la liste des factures (famille des fournisseurs)', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await page.evaluate(() => { window.__pileFactures = true; location.hash = '#/achatsfactures/pile'; });
  await expect(page.locator('.coquille')).toHaveClass(/mode-appli/);
  await expect(page.locator(CADRE)).toBeHidden();
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('.coquille')).not.toHaveClass(/mode-appli/);
  await expect(page.locator(CADRE)).toBeVisible();
  expect(await noms(page)).toEqual(['Alpha Matéri…fiche à créer']);
  await capture(page, 'P5.21-mode-appli-puis-liste');
});

test('P5.17 e2e : ni le Ctrl-clic, ni le clic simple, ni le logo, ni « Réglages » du menu du compte n’ajoutent d’onglet', async ({ page, context }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  const nouvelle = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await entree(page, 'crm/organisations').click({ modifiers: ['Control'] });
  const autre = await nouvelle;
  await autre?.close();
  await clicMenu(page, 'crm/personnes');
  await choisirDansMenuUtilisateur(page, 'Réglages');
  await expect.poll(() => hash(page)).toMatch(/^#\/reglages/);
  expect(await noms(page)).toEqual([]);
  await page.locator('[data-role="marque-accueil"]').click();
  await expect.poll(() => hash(page)).toBe('#/crm/accueil');
  expect(await noms(page)).toEqual([]);
  await clicMenu(page, 'achatsfactures/liste');
  await expect.poll(() => noms(page)).toEqual(['Alpha Matéri…fiche à créer']); // l'onglet de la chose a survécu à tout cela
});
