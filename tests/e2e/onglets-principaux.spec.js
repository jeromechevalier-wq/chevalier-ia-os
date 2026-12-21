// Onglets PRINCIPAUX des listes (décisions de Jérôme du 16/12/2026) : chaque liste qui ouvre des onglets de fiches (Factures, Fournisseurs, Chantiers, Articles ; UN SEUL affiché à la fois, voir onglet-principal-seul.spec.js) a un onglet
// fixe, à gauche de la barre, à son nom, sans croix, surligné quand sa liste est affichée. Un test par critère (le nom commence par son numéro OPn), ordinateur seulement, captures dans
// captures/onglets-principaux/ (jamais commitées). Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js). Noms inventés ; aucun prénom, aucune vraie donnée.
// OP11 (module absent) et OP12 (chez un client) sont dans onglets-principaux-client.spec.js (règles de la plateforme chargées le temps du fichier).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, basculerThemeParMenu } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/onglets-principaux/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

const BARRE = '[data-role="barre-postes"]';
const PRINC = '[data-role="onglets-principaux"]';
const CADRE = '.barre-postes-cadre';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const principaux = (page) => page.locator(`${PRINC} [role="tab"]`);
const principal = (page, nom) => principaux(page).filter({ hasText: nom });
const surligne = (page) => page.locator(`${PRINC} [role="tab"][aria-selected="true"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const hash = (page) => page.evaluate(() => decodeURIComponent(location.hash));
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
const toutFermer = (page) => page.locator('[data-role="tout-fermer-postes"]');
const attendreFacture = (page) => expect(page.locator('[data-action="accepter"]')).toBeVisible();

async function demarrer(page, { largeur = 1280, hauteur = 800 } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page);
}
/** Clic sur une entrée du menu, puis attente que la coque ait fini d'activer la page. */
async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(href);
  await expect(lien).toHaveAttribute('aria-current', 'page');
}
async function versLaListe(page, chemin = 'achatsfactures/liste') {
  await clicMenu(page, chemin);
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
}
/** Ouvre la facture d'une ligne de la liste : l'onglet de son fournisseur, la facture en sous-onglet. */
async function ouvrirLigne(page, id) {
  await page.locator(`tr[data-facture="${id}"] td[data-role="date"]`).click();
  await attendreFacture(page);
}
/** Ouvre (ou retrouve) l'onglet d'un fournisseur connu par son nom lu. */
async function ouvrirFournisseur(page, nom) {
  await aller(page, `achatsfactures/fournisseur-sans-fiche/${encodeURIComponent(nom)}`);
  await expect(actif(page)).toHaveAttribute('title', nom);
}
const styleActif = (locator) => locator.evaluate((e) => { const s = getComputedStyle(e); return { trait: s.borderTopColor, epaisseur: s.borderTopWidth, fond: s.backgroundColor, couleur: s.color, graisse: s.fontWeight }; });

test.beforeEach(async ({ page }) => { await demarrer(page); });

test('OP1 menu « Factures » : à gauche seulement « Factures » (icône liste, sans croix ; un seul onglet principal, 16/12/2026), surligné ; les onglets de fournisseurs suivent ; la liste garde ses colonnes et ses boutons', async ({ page }) => {
  await versLaListe(page);
  const colonnesAvant = await page.locator('#contenu thead th').count();
  await ouvrirLigne(page, 'a1');
  await versLaListe(page);
  await ouvrirLigne(page, 'a12');
  await versLaListe(page);
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'true');
  await expect(actif(page)).toHaveCount(0);
  await expect(onglets(page)).toHaveCount(2);
  for (const o of await principaux(page).all()) {
    await expect(o.locator('svg')).toHaveCount(1); // l'icône « liste »
    await expect(o.locator('button')).toHaveCount(0); // pas de croix
  }
  await expect(page.locator(`${PRINC} [data-role="fermer-poste"]`)).toHaveCount(0);
  // à gauche, AVANT les onglets de travail, dans la même ligne
  const droitePrinc = await page.locator(PRINC).evaluate((e) => e.getBoundingClientRect().right);
  const gauchePoste = await onglets(page).first().evaluate((e) => e.getBoundingClientRect().left);
  expect(gauchePoste).toBeGreaterThanOrEqual(droitePrinc);
  // la liste ne change pas : mêmes colonnes, recherche, colonnes, exporter
  expect(await page.locator('#contenu thead th').count()).toBe(colonnesAvant);
  await expect(page.getByLabel('Rechercher une facture')).toBeVisible();
  await capture(page, 'OP1-factures-avec-onglets');
});

test('OP2 rien d’ouvert : la rangée est visible avec « Factures » seul, sans « Tout fermer » ni « ▾ N autres »', async ({ page }) => {
  await versLaListe(page);
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(page.locator('.coquille')).not.toHaveClass(/sans-postes/);
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(onglets(page)).toHaveCount(0);
  await expect(toutFermer(page)).toBeHidden();
  await expect(page.locator('[data-role="postes-autres"]')).toBeHidden();
});

test('OP3 une ligne ouvre l’onglet du fournisseur avec la facture en sous-onglet : « Factures » reste à gauche, non surligné ; l’onglet du fournisseur est surligné ; les sous-onglets ne changent pas', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a12');
  await expect(principaux(page)).toHaveText(['Factures']); // la liste d'où l'on vient
  await expect(surligne(page)).toHaveCount(0);
  await expect(actif(page)).toHaveCount(1);
  await expect(page.locator(`${SOUS} [role="tab"]:visible`)).toHaveCount(2); // « Fiche fournisseur » + la facture
  await capture(page, 'OP3-facture-dans-son-fournisseur');
});

test('OP4 depuis la facture, un clic sur « Factures » ramène à la liste (recherche retrouvée, en haut de page) sans fermer l’onglet du fournisseur ; son onglet rouvre la facture', async ({ page }) => {
  await versLaListe(page, 'achatsfactures/liste/a-examiner');
  await page.getByLabel('Rechercher une facture').fill('FA');
  await ouvrirLigne(page, 'a1');
  await principal(page, 'Factures').click();
  // la dernière liste vue ; la recherche tapée peut déjà figurer dans l'adresse (?tri=…&q=FA) selon le moment où la liste l'a écrite : même liste, même recherche retrouvée
  await expect.poll(() => hash(page)).toMatch(/^#\/achatsfactures\/liste\/a-examiner(\?.*)?$/);
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('FA');
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'true');
  await expect(onglets(page)).toHaveCount(1);
  await expect(actif(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  await onglets(page).first().click();
  await attendreFacture(page);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'false');
});

test('OP4 une facture ouverte seule (Examiner) puis « Factures » : une liste, jamais la facture ; un fournisseur ouvert depuis « Négociations » puis « Fournisseurs » : la liste complète, rangée toujours là', async ({ page }) => {
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreFacture(page);
  await principal(page, 'Factures').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await aller(page, 'achatsfournisseurs/liste/negociations');
  await expect(page.locator('.coquille')).toHaveClass(/sans-postes/); // « Négociations » : pas de rangée
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await principal(page, 'Fournisseurs').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfournisseurs/liste');
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(principal(page, 'Fournisseurs')).toHaveAttribute('aria-selected', 'true');
});

test('OP4 garde de sortie : facture modifiée, clic sur « Factures » puis « Rester » : rien ne change (adresse, onglet actif, onglet principal non surligné)', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a1');
  const avant = await hash(page);
  await page.evaluate(async () => { const r = await import('./js/os/router.js'); window.__retraitGarde = r.ajouterGardeSortie(() => true, { message: 'Des changements ne sont pas enregistrés.' }); });
  await principal(page, 'Factures').click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await page.locator('.voile-dialogue').getByRole('button', { name: /^(Rester|Annuler)$/ }).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await hash(page)).toBe(avant);
  await expect(actif(page)).toHaveCount(1);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'false');
  await expect(onglets(page)).toHaveCount(1);
  await page.evaluate(() => window.__retraitGarde?.());
});

test('OP12 vrai lien : Ctrl-clic sur « Fournisseurs » ouvre la liste dans un nouvel onglet du navigateur ; l’adresse et la barre de la page d’origine ne bougent pas', async ({ page, context }) => {
  await clicMenu(page, 'achatsfournisseurs/liste'); // un seul onglet principal : celui de la liste d'où l'on vient
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  const avant = await hash(page);
  await expect(principal(page, 'Fournisseurs')).toHaveAttribute('href', '#/achatsfournisseurs/liste');
  const [nouvelle] = await Promise.all([context.waitForEvent('page'), principal(page, 'Fournisseurs').click({ modifiers: ['ControlOrMeta'] })]);
  await nouvelle.close();
  expect(await hash(page)).toBe(avant);
  await expect(actif(page)).toHaveCount(1);
  await expect(onglets(page)).toHaveCount(1);
  await expect(surligne(page)).toHaveCount(0);
});

test('OP5 menu « Fournisseurs » : seulement « Fournisseurs », surligné ; le menu « Factures » ne montre ensuite que « Factures »', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await clicMenu(page, 'achatsfournisseurs/liste');
  await expect(principaux(page)).toHaveText(['Fournisseurs']);
  await expect(principal(page, 'Fournisseurs')).toHaveAttribute('aria-selected', 'true');
  await expect(onglets(page)).toHaveCount(2);
  await capture(page, 'OP5-fournisseurs-avec-onglets');
  await clicMenu(page, 'achatsfactures/liste');
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'true');
});

test('OP6 menu « Chantiers » : un seul onglet principal, surligné sur la liste, non surligné sur un chantier ; un clic ramène à la liste sans fermer le chantier', async ({ page }) => {
  await clicMenu(page, 'achatschantiers/liste');
  await expect(principaux(page)).toHaveText(['Chantiers']);
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'true');
  await aller(page, 'achatschantiers/chantier/c1');
  await expect(actif(page)).toHaveCount(1);
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'false');
  await principal(page, 'Chantiers').click();
  await expect.poll(() => hash(page)).toBe('#/achatschantiers/liste');
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'true');
  await expect(onglets(page)).toHaveCount(1);
  await capture(page, 'OP6-chantiers-avec-onglet');
});

test('OP7 menu « Articles » : un seul onglet principal, surligné sur la liste ET sur « Articles à rapprocher », non surligné sur un article ; un clic ramène à la dernière liste d’articles vue', async ({ page }) => {
  await clicMenu(page, 'achatsarticles/liste');
  await expect(principaux(page)).toHaveText(['Articles']);
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'true');
  await clicMenu(page, 'achatsarticles/liste/suggestions');
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'true');
  await aller(page, 'achatsarticles/article/r1');
  await expect(actif(page)).toHaveCount(1);
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'false');
  await aller(page, 'achatsarticles/rapprochement/ar1');
  await expect(actif(page)).toHaveCount(1);
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'false'); // « Nouvel article interne »
  await principal(page, 'Articles').click();
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste/suggestions');
  await expect(onglets(page)).toHaveCount(2);
  await clicMenu(page, 'achatsarticles/liste');
  await capture(page, 'OP7-articles-avec-onglets');
});

test('OP8 « Tout fermer » ferme les onglets de choses de la famille, jamais un onglet principal', async ({ page }) => {
  await clicMenu(page, 'achatsfournisseurs/liste'); // la dernière page affichée : « Tout fermer » y revient
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await ouvrirFournisseur(page, 'Beta Négoce');
  await toutFermer(page).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfournisseurs/liste');
  await expect(onglets(page)).toHaveCount(0);
  await expect(principaux(page)).toHaveText(['Fournisseurs']);
  await expect(toutFermer(page)).toBeHidden();
});

test('OP9 barre pleine (douze fournisseurs, 1280 px) : une ligne ; onglets principaux visibles, jamais dans « ▾ N autres » ; le N est juste ; l’actif visible ; « Tout fermer » à droite', async ({ page }) => {
  const nomsFournisseurs = ['Alpha Matériaux', 'Beta Négoce', 'Gamma Bois', 'Delta Fer', 'Epsilon Béton', 'Zeta Plâtre', 'Eta Tuiles', 'Theta Verre', 'Iota Sable', 'Kappa Carrelage', 'Lambda Peinture', 'Mu Isolation'];
  for (const n of nomsFournisseurs) await ouvrirFournisseur(page, n);
  await clicMenu(page, 'achatsfactures/liste');
  await aller(page, `achatsfactures/fournisseur-sans-fiche/${encodeURIComponent('Mu Isolation')}`);
  await expect(actif(page)).toHaveAttribute('title', 'Mu Isolation');
  const autres = page.locator('[data-role="postes-autres"]');
  await expect(autres).toBeVisible();
  const caches = await page.locator(`${BARRE} .poste-cadre[hidden]`).count();
  expect(caches).toBeGreaterThan(0);
  await expect(autres).toHaveText(`▾ ${caches} ${caches === 1 ? 'autre' : 'autres'}`);
  await expect(actif(page)).toBeVisible();
  for (const o of await principaux(page).all()) await expect(o).toBeVisible();
  const cadre = await page.locator(CADRE).boundingBox();
  for (const o of [...await principaux(page).all(), actif(page), autres, toutFermer(page)]) {
    const b = await o.boundingBox();
    expect(b.y).toBeGreaterThanOrEqual(cadre.y - 1);
    expect(b.y + b.height).toBeLessThanOrEqual(cadre.y + cadre.height + 1);
  }
  const tf = await toutFermer(page).boundingBox();
  expect(tf.x + tf.width).toBeGreaterThan(cadre.x + cadre.width - 40);
  await autres.click();
  const items = page.locator('#menu-postes-autres [role="menuitem"]');
  await expect(items).toHaveCount(caches);
  for (const t of await items.allTextContents()) expect(['Factures', 'Fournisseurs']).not.toContain(t.trim());
  await page.keyboard.press('Escape');
  await capture(page, 'OP9-barre-pleine');
});

test('OP10 pages sans rangée (Devis, Accueil, Prix en hausse, Négociations, Réglages, Tableau de bord) : aucun onglet principal, rangée masquée ; le menu s’allume comme avant', async ({ page }) => {
  for (const route of ['devis/liste', 'crm/accueil', 'tableauachats/prix-en-hausse', 'achatsfournisseurs/liste/negociations', 'reglages', 'tableauachats/tableau', 'crm/personnes', 'crm/affaires', 'projets/projets']) {
    await aller(page, route);
    await expect.poll(() => hash(page)).toBe(`#/${route}`);
    await expect(principaux(page)).toHaveCount(0);
    await expect(page.locator('.coquille')).toHaveClass(/sans-postes/);
  }
  await clicMenu(page, 'achatsfournisseurs/liste/negociations'); // l'entrée « Négociations » reste celle qui s'allume
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
});

test('OP13 une facture ouverte seule (Examiner) : la rangée Fournisseurs s’affiche avec « Factures » surligné', async ({ page }) => {
  await aller(page, 'achatsfactures/examiner/a12');
  await attendreFacture(page);
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'true');
  await expect(onglets(page)).toHaveCount(0);
  await capture(page, 'OP13-facture-seule');
});

test('OP14 lisible en clair et en sombre : même apparence que l’onglet de travail actif ; au clavier, l’onglet principal prend le focus, Entrée l’ouvre, contour de focus visible', async ({ page }) => {
  const fonds = []; // l'onglet du fournisseur est ouvert depuis « Factures » (son onglet principal sera « Factures », d'accord avec le menu)
  for (const theme of ['premier', 'second']) {
    await clicMenu(page, 'achatsfactures/liste');
    const sPrinc = await styleActif(principal(page, 'Factures'));
    expect(sPrinc.epaisseur).toBe('2px');
    await ouvrirFournisseur(page, 'Alpha Matériaux');
    const sNon = await styleActif(principal(page, 'Factures')); // un seul onglet principal : non surligné quand l'onglet de chose est actif
    expect(sPrinc.fond).not.toBe(sNon.fond); // fond plus clair
    expect(Number(sPrinc.graisse)).toBeGreaterThan(Number(sNon.graisse)); // texte plus marqué
    const sPoste = await styleActif(page.locator(`${BARRE} .poste-cadre.actif`));
    expect(sPrinc).toEqual(sPoste); // trait, fond, couleur du texte et graisse identiques à l'onglet de travail actif
    fonds.push(sPrinc.fond);
    await clicMenu(page, 'achatsfactures/liste');
    await capture(page, `OP14-theme-${theme}`);
    if (theme === 'premier') await basculerThemeParMenu(page);
  }
  expect(fonds[0]).not.toBe(fonds[1]); // le thème a bien changé entre les deux mesures
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await principal(page, 'Factures').focus();
  await page.keyboard.press('Shift+Tab'); // au clavier : Tab revient sur l'onglet principal (contour de focus du clavier)
  await page.keyboard.press('Tab');
  await expect(principal(page, 'Factures')).toBeFocused();
  expect(await principal(page, 'Factures').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
});

test('OP15 page « Résultats » de la recherche : aucun onglet principal ; une chose ouverte ensuite : l’onglet principal de sa famille à gauche, non surligné', async ({ page }) => {
  await aller(page, 'recherche/resultats/beton');
  await expect(actif(page)).toContainText('Résultats');
  await expect(principaux(page)).toHaveCount(0);
  await aller(page, 'achatschantiers/chantier/c1');
  await expect(principaux(page)).toHaveText(['Chantiers']);
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'false');
});

test('OP16 rechargement : aucun onglet de chose gardé, les onglets principaux de la page sont là ; rien dans le stockage du navigateur', async ({ page }) => {
  await ouvrirFournisseur(page, 'Alpha Matériaux');
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(onglets(page)).toHaveCount(0);
  const stockage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stockage).not.toContain('Alpha Matériaux');
  expect(stockage).not.toContain('achatsfactures/liste');
});
