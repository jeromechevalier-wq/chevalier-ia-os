// P5 « Onglets PR2 » (spec vues-listes-onglets) : la barre des onglets de travail dans la coque, chez Jérôme. Un test par critère (le nom commence par son numéro), ordinateur seulement.
// UNE capture par critère dans tests/e2e/captures/postes-barre/. P5.13 (chez un client) est dans postes-barre-client.spec.js (autres règles Firestore).
// Aucun appel réseau réel ; les écrans d'Achats s'ouvrent sans base (ils montrent leur message d'attente) : seule la barre et les adresses sont observées ici.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, basculerThemeParMenu, choisirDansMenuUtilisateur } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/postes-barre/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const fermer = (page, nom) => page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const hash = (page) => page.evaluate(() => location.hash);
/** Clic sur une entrée du menu, puis attente de l'onglet actif sur son adresse (la navigation est asynchrone). */
async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect(actif(page)).toHaveAttribute('href', href);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page);
});

test('P5.1 premier affichage : un seul onglet Accueil sans croix, actif, au-dessus du titre ; l’actif se distingue par trait, fond et graisse', async ({ page }) => {
  await expect(page.locator(BARRE)).toHaveAttribute('aria-label', 'Onglets de travail');
  await expect(onglets(page)).toHaveCount(1);
  await expect(actif(page)).toHaveText('Accueil');
  await expect(page.locator(`${BARRE} [data-role="fermer-poste"]`)).toHaveCount(0);
  const haut = await page.locator('.barre-postes-cadre').boundingBox();
  const contenu = await page.locator('#contenu').boundingBox();
  expect(haut.y + haut.height).toBeLessThanOrEqual(contenu.y + 1);
  await capture(page, 'P5.1-barre'); // un seul onglet Accueil, sans croix
  // l'actif d'un côté, un onglet inactif de l'autre : trait, fond et graisse différents (la couleur n'est jamais seule)
  await clicMenu(page, 'crm/personnes');
  await expect(onglets(page)).toHaveCount(2);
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

test('P5.2 un clic sur « Négociations » ouvre et active un onglet ; un second clic ne le double pas ; un retour sur un onglet ouvert le retrouve sans remplacer l’actif @smoke', async ({ page }) => {
  await clicMenu(page, 'tableauachats/negociations');
  await expect(actif(page)).toHaveText('Négociations');
  expect(await noms(page)).toEqual(['Accueil', 'Négociations']);
  await clicMenu(page, 'tableauachats/negociations');
  expect(await noms(page)).toEqual(['Accueil', 'Négociations']);
  await clicMenu(page, 'tableauachats/tableau/hausses');
  await expect(actif(page)).toHaveAttribute('title', 'Hausses de prix');
  expect(await noms(page)).toEqual(['Accueil', 'Négociations', 'Hausses de p…']);
  await clicMenu(page, 'tableauachats/negociations');
  await expect(actif(page)).toHaveText('Négociations');
  expect(await noms(page)).toEqual(['Accueil', 'Négociations', 'Hausses de p…']);
  await capture(page, 'P5.2-trois-onglets');
});

test('P5.3 « Toutes les factures » et « Factures à contrôler » n’ouvrent qu’un seul onglet « Factures »', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  await expect(actif(page)).toHaveText('Factures');
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  expect(await noms(page)).toEqual(['Accueil', 'Factures']);
  expect(await hash(page)).toBe('#/achatsfactures/liste/a-examiner');
  await expect(actif(page)).toHaveAttribute('href', '#/achatsfactures/liste/a-examiner');
  await clicMenu(page, 'achatsfactures/liste');
  expect(await noms(page)).toEqual(['Accueil', 'Factures']);
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  await capture(page, 'P5.3-un-seul-onglet-factures');
});

test('P5.4 nom limité à 12 caractères suivis de « … », nom complet au survol ; les noms courts restent entiers', async ({ page }) => {
  await clicMenu(page, 'tableauachats/tableau');
  await clicMenu(page, 'tableauachats/negociations');
  await clicMenu(page, 'achatsfactures/liste');
  expect(await noms(page)).toEqual(['Accueil', 'Tableau de b…', 'Négociations', 'Factures']);
  await expect(page.locator(`${BARRE} [role="tab"]`).nth(1)).toHaveAttribute('title', 'Tableau de bord des achats');
  await expect(page.locator(`${BARRE} [role="tab"]`).nth(2)).not.toContainText('…');
  await expect(fermer(page, 'Tableau de bord des achats')).toHaveCount(1); // le nom accessible de la croix donne le nom complet
  await capture(page, 'P5.4-noms');
});

test('P5.5 fermer l’onglet actif active son voisin de gauche (ou de droite pour le premier) ; fermer un onglet non actif ne change rien', async ({ page }) => {
  await clicMenu(page, 'tableauachats/negociations');
  await clicMenu(page, 'achatsfactures/liste');
  await clicMenu(page, 'tableauachats/tableau/hausses');
  expect(await noms(page)).toEqual(['Accueil', 'Négociations', 'Factures', 'Hausses de p…']);
  // fermer un onglet non actif (Négociations) : l'actif et l'adresse restent
  await fermer(page, 'Négociations').click();
  expect(await noms(page)).toEqual(['Accueil', 'Factures', 'Hausses de p…']);
  await expect(actif(page)).toHaveAttribute('title', 'Hausses de prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  // fermer l'actif (le dernier) : le voisin de gauche devient actif et l'adresse devient la sienne
  await fermer(page, 'Hausses de prix').click();
  await expect(actif(page)).toHaveText('Factures');
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  expect(await noms(page)).toEqual(['Accueil', 'Factures']);
  await capture(page, 'P5.5-fermer-actif');
  // fermer l'onglet tout à gauche quand il est actif : son voisin de droite
  await page.locator(`${BARRE} [role="tab"]`).first().click();
  await expect(actif(page)).toHaveText('Accueil');
  await fermer(page, 'Accueil').click();
  await expect(actif(page)).toHaveText('Factures');
  expect(await noms(page)).toEqual(['Factures']);
});

test('P5.6 fermer le dernier onglet ramène à l’accueil : onglet « Accueil » seul, actif, sans croix', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  await fermer(page, 'Accueil').click();
  await expect(actif(page)).toHaveText('Factures');
  await fermer(page, 'Factures').click();
  await expect(onglets(page)).toHaveCount(1);
  await expect(actif(page)).toHaveText('Accueil');
  await expect(page.locator(`${BARRE} [data-role="fermer-poste"]`)).toHaveCount(0);
  expect(await hash(page)).toBe('#/crm/accueil');
  await capture(page, 'P5.6-retour-accueil');
});

test('P5.7 barre pleine : une seule ligne, « ▾ N autres » avec le vrai N, l’actif toujours visible ; tout tient = pas de bouton', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.locator('[data-role="postes-autres"]')).toBeHidden();
  const hauteurAvant = (await page.locator('.barre-postes-cadre').boundingBox()).height;
  const chemins = ['crm/personnes', 'crm/organisations', 'crm/affaires', 'tableauachats/negociations', 'tableauachats/tableau/hausses', 'achatsfactures/liste', 'tableauachats/tableau', 'achatsfournisseurs/liste'];
  for (const c of chemins) await clicMenu(page, c);
  const total = await onglets(page).count();
  expect(total).toBe(chemins.length + 1);
  const visibles = await page.locator('.poste-cadre:not([hidden])').count();
  const bouton = page.locator('[data-role="postes-autres"]');
  await expect(bouton).toBeVisible();
  expect(visibles).toBeLessThan(total);
  await expect(bouton).toHaveText(`▾ ${total - visibles} autres`);
  expect((await page.locator('.barre-postes-cadre').boundingBox()).height).toBe(hauteurAvant); // une seule ligne : la hauteur ne change pas
  await expect(page.locator('.poste-cadre.actif')).toBeVisible(); // l'actif (le dernier ouvert) est visible
  await capture(page, 'P5.7-barre-pleine');
  // un clic sur un onglet caché l'active et change l'adresse ; il est alors visible
  await bouton.click();
  const entrees = page.locator('.menu-pop [role="menuitem"]');
  expect(await entrees.count()).toBe(total - visibles);
  const premier = (await entrees.first().textContent()).trim();
  await entrees.first().click();
  await expect(actif(page)).toHaveAttribute('title', premier);
  await expect(page.locator('.poste-cadre.actif')).toBeVisible();
  const reste = await page.locator('.poste-cadre[hidden]').count();
  await expect(bouton).toHaveText(`▾ ${reste} ${reste === 1 ? 'autre' : 'autres'}`);
  // tout tient de nouveau (fenêtre large) : plus de bouton
  await page.setViewportSize({ width: 1800, height: 800 });
  await expect(bouton).toBeHidden();
  await expect(page.locator('.poste-cadre[hidden]')).toHaveCount(0);
});

test('P5.8 Retour (O10) : le bouton Retour du navigateur réactive l’onglet de l’adresse, sans en créer ni en supprimer', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  await clicMenu(page, 'tableauachats/negociations');
  expect(await noms(page)).toEqual(['Accueil', 'Factures', 'Négociations']);
  await page.goBack();
  await expect(actif(page)).toHaveText('Factures');
  expect(await noms(page)).toEqual(['Accueil', 'Factures', 'Négociations']);
  await capture(page, 'P5.8-retour');
});

test('P5.9 Retour vers une adresse sans onglet (dessin 10) : l’onglet actif prend l’adresse et le nom, à la même place, sans nouvel onglet', async ({ page }) => {
  await clicMenu(page, 'achatsfactures/liste');
  await clicMenu(page, 'tableauachats/negociations');
  await fermer(page, 'Factures').click();
  expect(await noms(page)).toEqual(['Accueil', 'Négociations']);
  await page.goBack();
  await expect(actif(page)).toHaveText('Factures');
  expect(await noms(page)).toEqual(['Accueil', 'Factures']);
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  await capture(page, 'P5.9-retour-sans-onglet');
});

test('P5.10 rechargement (O12) : un seul onglet, rien dans localStorage ni sessionStorage ; un signet marche', async ({ page }) => {
  await clicMenu(page, 'tableauachats/negociations');
  await clicMenu(page, 'achatsfactures/liste');
  await page.goto('/?emulateurs=1#/tableauachats/negociations');
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(onglets(page)).toHaveCount(1);
  await expect(actif(page)).toHaveText('Négociations');
  const gardes = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(gardes.filter((k) => /poste|onglet/i.test(k))).toEqual([]);
  await capture(page, 'P5.10-rechargement');
});

test('P5.11 écran non converti (O13) : « Affaires » a son onglet, et l’écran est remonté de zéro au retour comme avant', async ({ page }) => {
  await clicMenu(page, 'crm/affaires');
  await expect(actif(page)).toHaveText('Affaires');
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  await page.evaluate(() => document.querySelector('#contenu h1')?.setAttribute('data-marque', 'oui'));
  await clicMenu(page, 'tableauachats/negociations');
  await expect(actif(page)).toHaveText('Négociations');
  await page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Affaires' }).click();
  await expect(actif(page)).toHaveText('Affaires');
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('#contenu h1')?.getAttribute('data-marque') ?? null)).toBeNull();
  await capture(page, 'P5.11-affaires');
});

test('P5.12 lien dans un écran : l’adresse s’ouvre dans l’onglet ACTIF, sans nouvel onglet ; si un onglet porte déjà la clé, c’est lui qui s’active', async ({ page }) => {
  await clicMenu(page, 'crm/personnes');
  await clicMenu(page, 'crm/organisations');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Organisation…']);
  // un lien dans l'écran vers une autre adresse (ici : la liste des affaires) change l'onglet actif sur place
  await page.evaluate(() => { location.hash = '#/crm/affaires'; });
  await expect(page.getByRole('heading', { name: 'Affaires', level: 1 })).toBeVisible();
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Affaires']); // « Organisations » est devenu « Affaires », même place
  await expect(actif(page)).toHaveText('Affaires');
  // collision : l'adresse d'un autre onglet (Personnes) s'active, l'onglet actif d'avant reste tel quel
  await page.evaluate(() => { location.hash = '#/crm/personnes'; });
  await expect(actif(page)).toHaveText('Personnes');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Affaires']);
  // sous-adresse sans onglet (fiche inventée) depuis l'onglet Affaires : Personnes (même entrée du menu) s'active et prend cette adresse, Affaires reste
  await page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Affaires' }).click();
  await expect(actif(page)).toHaveText('Affaires');
  await page.evaluate(() => { location.hash = '#/crm/personnes/fiche-inventee'; });
  await expect(actif(page)).toHaveText('Personnes');
  await expect(actif(page)).toHaveAttribute('href', '#/crm/personnes/fiche-inventee');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Affaires']);
  await capture(page, 'P5.12-lien-dans-ecran');
});

test('P5.14 garde de sortie : « Rester » laisse la barre inchangée, « Quitter » active l’autre onglet ; la croix de l’actif sous garde ne ferme rien tant qu’on reste', async ({ page }) => {
  await clicMenu(page, 'crm/personnes');
  await choisirDansMenuUtilisateur(page, 'Réglages');
  await expect(actif(page)).toHaveText('Réglages');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Réglages']);
  // un brouillon modifié dans Réglages : on pose la garde comme le fait la page (module du routeur)
  await page.evaluate(async () => { const r = await import('./js/os/router.js'); window.__retraitGarde = r.ajouterGardeSortie(() => true, { message: 'Des changements ne sont pas enregistrés.' }); });
  await page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Personnes' }).click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await capture(page, 'P5.14-fenetre-quitter');
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await expect(actif(page)).toHaveText('Réglages');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Réglages']);
  // P5.14 bis : la croix de l'actif, puis « Rester » : barre inchangée, onglet toujours là et actif
  await fermer(page, 'Réglages').click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await expect(actif(page)).toHaveText('Réglages');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Réglages']);
  // « Quitter » : on va sur l'autre onglet (le bouton réel de la fenêtre, sans supposer son libellé)
  await page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Personnes' }).click();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^Quitter/ }).click();
  await expect(actif(page)).toHaveText('Personnes');
});

test('P5.15 texte brut : un titre qui ressemble à du HTML s’affiche en texte, sans image ni alerte', async ({ page }) => {
  let alerte = false;
  page.on('dialog', async (d) => { alerte = true; await d.dismiss(); });
  await page.evaluate(async () => {
    const { creerBarrePostes } = await import('./js/os/barre-postes.js');
    const barre = creerBarrePostes({ surFermer() {}, surChoixCache() {} });
    barre.element.id = 'barre-essai';
    document.body.append(barre.element);
    barre.maj([{ cle: 'liste:x', type: 'x', titre: '<img src=x onerror=alert(1)>', adresse: '#/x', etat: {} }], 'liste:x');
  });
  await expect(page.locator('#barre-essai [role="tab"]')).toContainText('<img src=x');
  await expect(page.locator('#barre-essai img')).toHaveCount(0);
  expect(alerte).toBe(false);
  await capture(page, 'P5.15-texte-brut');
});

test('P5.18 deux thèmes : la barre se lit en thème clair ET en thème sombre', async ({ page }) => {
  await clicMenu(page, 'crm/personnes');
  await clicMenu(page, 'crm/organisations');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const premier = await theme();
  await capture(page, `P5.18-theme-${premier}`, { clip: { x: 64, y: 0, width: 800, height: 120 } });
  await basculerThemeParMenu(page);
  const second = await theme();
  expect(second).not.toBe(premier);
  await capture(page, `P5.18-theme-${second}`, { clip: { x: 64, y: 0, width: 800, height: 120 } });
});

test('P5.20 non-régression : le menu s’allume sur la bonne entrée, la recherche du haut et les raccourcis marchent, la barre d’onglets d’un module reste à côté', async ({ page }) => {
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
  // la barre d'onglets du module (js/os/onglets.js) n'est pas touchée : elle reste dans l'écran, à côté de la barre des onglets de travail
  await page.locator('.menu a.menu-entree[data-chemin^="veille"]').first().click();
  await expect(page.locator('#contenu nav.onglets').first()).toBeVisible();
  await expect(page.locator(BARRE)).toBeVisible();
});

test('P5.21 application de module (mode-appli) : la barre est cachée ; elle revient sur la liste des factures', async ({ page }) => {
  await page.evaluate(() => { window.__pileFactures = true; location.hash = '#/achatsfactures/pile'; });
  await expect(page.locator('.coquille')).toHaveClass(/mode-appli/);
  await expect(page.locator('.barre-postes-cadre')).toBeHidden();
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('.coquille')).not.toHaveClass(/mode-appli/);
  await expect(page.locator('.barre-postes-cadre')).toBeVisible();
  await capture(page, 'P5.21-mode-appli-puis-liste');
});

test('P5.17 e2e : un Ctrl-clic sur une entrée du menu ne laisse pas de drapeau (le lien suivant remplace l’onglet actif) ; « Réglages » par le menu du compte ouvre un onglet sans remplacer l’actif', async ({ page, context }) => {
  await clicMenu(page, 'crm/personnes');
  const nouvelle = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await entree(page, 'crm/organisations').click({ modifiers: ['Control'] });
  const autre = await nouvelle;
  await autre?.close();
  expect(await noms(page)).toEqual(['Accueil', 'Personnes']);
  await page.evaluate(() => { location.hash = '#/crm/affaires'; }); // un lien dans l'écran : remplace l'actif, ne crée rien
  await expect(actif(page)).toHaveText('Affaires');
  expect(await noms(page)).toEqual(['Accueil', 'Affaires']);
  await choisirDansMenuUtilisateur(page, 'Réglages');
  await expect(actif(page)).toHaveText('Réglages');
  expect(await noms(page)).toEqual(['Accueil', 'Affaires', 'Réglages']);
});
