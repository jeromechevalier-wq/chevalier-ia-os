// Gabarit A13 (recherche au-dessus des onglets, onglets collés, hauteur retenue). Un test par critère (le nom commence par son numéro), ordinateur seulement, captures dans
// captures/gabarit-onglets/. Le critère 9 (première ligne visible) a aussi ses tests dans articles-onglets et chantiers-onglets. Faux réseau : celui de Factures. Noms inventés.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, creerAffaire, creerPersonne, creerOrganisation, attendreCalme, JEROME } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/gabarit-onglets/', import.meta.url));
const capture = (page, nom, hauteur = 460) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 900, height: hauteur } });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const CADRE = '.barres-collantes';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const sousOnglets = (page) => page.locator(`${SOUS} [role="tab"]:visible`);
const recherche = (page) => page.locator('[data-role="recherche-globale"]');
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const aller = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const y = (page) => page.evaluate(() => Math.round(window.scrollY));
const defiler = async (page, cible) => { await page.evaluate((c) => window.scrollTo(0, c), cible); await expect.poll(() => y(page)).toBe(cible); };
const proche = (page, cible) => expect.poll(async () => Math.abs((await y(page)) - cible), { timeout: 8000 }).toBeLessThanOrEqual(5);
const boite = (page, selecteur) => page.locator(selecteur).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { haut: Math.round(r.top), bas: Math.round(r.bottom), h: Math.round(r.height) }; });
/** Au milieu de l'élément, c'est bien lui (ou son contenu) qui est au-dessus : rien ne le recouvre. */
const auDessus = (locator) => locator.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });

/** Connecte avec le faux réseau de Factures ; `window.__retard` (ms) retarde chaque réponse de la base. */
async function demarrer(page, { hauteur = 460, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: hauteur });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(() => {
    window.__facturesVues = true;
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init) => { if (window.__retard) await new Promise((r) => setTimeout(r, window.__retard)); return f(url, init); };
  });
  await connecter(page, undefined, options.route ? { route: options.route } : undefined);
}
async function versLaListe(page) {
  await entree(page, 'achatsfactures/liste/a-examiner').click();
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
}
const attendreFacture = (page) => expect(page.locator('[data-action="accepter"]')).toBeVisible();
/**
 * Tests 7 (contenu en retard) : chaque lecture factice dure 2 s et, depuis PERF1 · P4, au plus 3 lectures partent en même temps (LECTURES_SIMULTANEES_MAX,
 * `js/os/supabase.js`). La fiche facture fait 16 lectures puis un lien de PDF : 16 / 3 places = 6 tours × 2 s = 12 s, + 2 s pour le PDF = 14 s ; marge comprise : 20 s.
 * Ces tests vérifient le RETOUR À LA HAUTEUR à l'arrivée du contenu, pas la vitesse (les 10 s par défaut étaient un artefact des lectures factices de 2 s).
 */
const ATTENTE_CONTENU_EN_RETARD = 20000;
const attendreFactureEnRetard = (page) => expect(page.locator('[data-action="accepter"]')).toBeVisible({ timeout: ATTENTE_CONTENU_EN_RETARD });
/** Clic sur un onglet ou un sous-onglet, puis attente qu'il soit l'actif (sinon le contenu d'avant, encore là, ferait croire que c'est arrivé). */
const choisir = async (onglet) => { await onglet.click(); await expect(onglet).toHaveAttribute('aria-selected', 'true'); };
/** Retour arrière (ou avant) du navigateur, puis attente que l'onglet voulu soit l'actif : c'est lui qui rend la hauteur (un clic sur un onglet arrive en haut). */
const retourArriere = async (page, onglet) => { await page.goBack(); await expect(onglet).toHaveAttribute('aria-selected', 'true'); };
const retourAvant = async (page, onglet) => { await page.goForward(); await expect(onglet).toHaveAttribute('aria-selected', 'true'); };
const attendreFiche = (page) => expect(page.locator('[data-role="onglet-fournisseur-fiche"] [data-role="fiche"]')).toBeVisible();
/** Deux onglets du haut : A (fournisseur connu, facture a1 en sous-onglet) et B (facture a12, fournisseur lu sans fiche) ; A est affiché, sur sa facture. */
async function deuxOnglets(page) {
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFacture(page);
  await versLaListe(page);
  await page.locator('tr[data-facture="a12"] td[data-role="date"]').click();
  await attendreFacture(page);
  await choisir(onglets(page).first());
  await attendreFacture(page);
  await expect.poll(() => y(page)).toBe(0);
}

test('1 en haut de page : la recherche, puis les onglets, puis les sous-onglets', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  const [outils, barre, sous, contenu] = [await boite(page, '.barre-outils'), await boite(page, '.barre-postes-cadre'), await boite(page, '.barre-sous-postes-cadre'), await boite(page, '#contenu')];
  expect(outils.haut).toBe(0);
  expect(barre.haut).toBe(outils.bas);
  expect(sous.haut).toBe(barre.bas);
  expect(contenu.haut).toBeGreaterThanOrEqual(sous.bas);
  await capture(page, '1-en-haut');
});

test('2 après défilement : la recherche est partie, onglets et sous-onglets restent collés et cliquables', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 200);
  await expect(recherche(page)).not.toBeInViewport();
  expect((await boite(page, '.barre-postes-cadre')).haut).toBe(0);
  expect((await boite(page, '.barre-sous-postes-cadre')).haut).toBe((await boite(page, '.barre-postes-cadre')).bas);
  for (const o of [onglets(page).nth(1), sousOnglets(page).first()]) expect(await auDessus(o)).toBe(true);
  await capture(page, '2-defile');
  await choisir(sousOnglets(page).first());
  await attendreFiche(page);
});

test('3 page sans onglet : la recherche défile avec la page, aucune bande vide', async ({ page }) => {
  await demarrer(page, { hauteur: 360 });
  // 16/12/2026 (onglet principal fixe) : la liste des factures a maintenant sa rangée (onglets principaux) ; une page HORS famille (Devis) n'a toujours aucune bande.
  await entree(page, 'devis/liste').click();
  await expect(entree(page, 'devis/liste')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.coquille')).toHaveClass(/sans-postes/);
  expect((await boite(page, CADRE)).h).toBe(0);
  expect((await boite(page, '#contenu')).haut).toBe((await boite(page, '.barre-outils')).bas);
  await capture(page, '3-sans-onglet', 360);
  await defiler(page, 80);
  expect((await boite(page, '.barre-outils')).haut).toBe(-80);
  // Liste des factures : rangée visible (« Factures » surligné), le contenu juste dessous, pas de trou.
  await defiler(page, 0);
  await versLaListe(page);
  await expect(page.locator('[data-role="onglets-principaux"] [aria-selected="true"]')).toHaveText('Factures');
  const cadre = await boite(page, CADRE);
  expect(cadre.h).toBe((await boite(page, '.barre-postes-cadre')).h);
  expect(cadre.h).toBeGreaterThan(0);
  expect(cadre.haut).toBe((await boite(page, '.barre-outils')).bas);
  expect((await boite(page, '#contenu')).haut).toBe(cadre.bas);
  await capture(page, '3-liste-onglets-principaux', 360);
});

test('4 avec le bandeau du serveur de test : les onglets se collent juste dessous, rien n’est recouvert', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(() => {
    const b = document.createElement('div');
    b.className = 'bandeau-serveur-test';
    b.textContent = 'Serveur de test';
    document.body.prepend(b);
    document.documentElement.classList.add('avec-bandeau-serveur-test');
  });
  await deuxOnglets(page);
  await defiler(page, 200);
  const bandeau = await boite(page, '.bandeau-serveur-test');
  expect((await boite(page, '.barre-postes-cadre')).haut).toBe(bandeau.bas);
  for (const o of [onglets(page).first(), sousOnglets(page).first()]) expect(await auDessus(o)).toBe(true);
  await capture(page, '4-bandeau');
});

// Bug du 09/12/2026 : après un changement d'onglet, la barre du haut (recherche et « + ») reste visible et la page est en haut.
test('BUG-1 onglet A descendu, onglet B, clic sur A : la page est en haut, la recherche et le « + » restent visibles', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  await choisir(onglets(page).first());
  await attendreFacture(page);
  await page.waitForTimeout(600); // le temps qu'une ancienne hauteur soit rendue
  expect(await y(page)).toBe(0);
  await expect(recherche(page)).toBeInViewport();
  await expect(page.locator('.barre-outils .bouton-plus')).toBeInViewport();
  await page.screenshot({ path: fileURLToPath(new URL('./captures/bugs-barre-onglets/1-apres-changement-d-onglet.png', import.meta.url)), animations: 'disabled' });
  // La ✕ de l'onglet affiché montre son voisin : en haut aussi, même s'il avait été descendu.
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  await page.locator(`${BARRE} [data-role="fermer-poste"]`).nth(1).click();
  await expect(onglets(page)).toHaveCount(1);
  await attendreFacture(page);
  await page.waitForTimeout(600);
  expect(await y(page)).toBe(0);
});

test('5 onglet A descendu, onglet B, retour arrière : même hauteur ; par un lien vers la même chose aussi', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  await expect.poll(() => y(page)).toBe(0); // B n'a jamais été descendu
  await defiler(page, 90);
  await retourArriere(page, onglets(page).first());
  await proche(page, 180);
  await capture(page, '5-retour-onglet');
  await retourAvant(page, onglets(page).nth(1));
  await proche(page, 90);
  await retourArriere(page, onglets(page).first());
  await proche(page, 180);
  // Par le menu puis un lien vers la même chose (une ligne de la liste) : la hauteur est retrouvée aussi.
  await versLaListe(page);
  await expect.poll(() => y(page)).toBe(0);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await proche(page, 180);
});

test('6 entre deux sous-onglets : un clic arrive en haut, le retour arrière rend la hauteur de chacun ; un sous-onglet fermé puis rouvert repart en haut', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 160);
  await choisir(sousOnglets(page).first());
  await attendreFiche(page);
  await expect.poll(() => y(page)).toBe(0);
  await defiler(page, 60);
  await retourArriere(page, sousOnglets(page).nth(1));
  await proche(page, 160);
  await capture(page, '6-retour-sous-onglet');
  await retourAvant(page, sousOnglets(page).first());
  await proche(page, 60);
  await choisir(sousOnglets(page).nth(1)); // un clic sur le sous-onglet : en haut, recherche visible
  await attendreFacture(page);
  await page.waitForTimeout(600);
  expect(await y(page)).toBe(0);
  await expect(recherche(page)).toBeInViewport();
  await choisir(sousOnglets(page).first());
  await attendreFiche(page);
  await page.locator(`${SOUS} [data-role="fermer-sous-poste"]`).first().click();
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFacture(page);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(0);
});

test('7 contenu en retard de 2 s : la hauteur est rendue à son arrivée', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  // PERF1 · P5 : la facture a1, déjà vue, se réafficherait tout de suite (instantané) : il est oublié pour garder le cas « contenu en retard ».
  await page.evaluate(async () => { (await import('/js/modules/achatsfactures/memoire.js')).memoireFactures.vider(); window.__retard = 2000; });
  await retourArriere(page, onglets(page).first());
  await page.waitForTimeout(500);
  expect(await y(page)).toBeLessThan(100); // pas encore arrivé
  await attendreFactureEnRetard(page);
  await proche(page, 180);
  await capture(page, '7-contenu-en-retard');
});

test('7 (suite) un coup de molette pendant l’attente : la page ne bouge plus ensuite', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  // PERF1 · P5 : la facture a1, déjà vue, se réafficherait tout de suite (instantané) : il est oublié pour garder le cas « contenu en retard ».
  await page.evaluate(async () => { (await import('/js/modules/achatsfactures/memoire.js')).memoireFactures.vider(); window.__retard = 2000; });
  await retourArriere(page, onglets(page).first());
  await page.waitForTimeout(500);
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 20);
  await page.waitForTimeout(200);
  const avant = await y(page);
  await attendreFactureEnRetard(page);
  await page.waitForTimeout(600);
  expect(await y(page)).toBe(avant);
  await capture(page, '7-molette');
});

test('8 un nouvel onglet, ou un onglet fermé puis rouvert, s’ouvre en haut ; rien n’est retenu après rechargement', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFacture(page);
  await defiler(page, 180);
  await versLaListe(page);
  await page.locator('tr[data-facture="a12"] td[data-role="date"]').click();
  await attendreFacture(page);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(0);
  await capture(page, '8-nouvel-onglet');
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await proche(page, 180);
  await page.locator(`${BARRE} [data-role="fermer-poste"]`).first().click();
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFacture(page);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(0);
  await defiler(page, 150);
  await page.reload();
  await attendreFacture(page);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(0);
});

test('9 après défilement, un tableau à « overflow: visible » : son en-tête se colle sous les onglets, la première ligne reste visible', async ({ page }) => {
  const maintenant = new Date();
  for (let i = 1; i <= 25; i += 1) {
    await ecrireDocument(`devis_articles/a${i}`, { code: '', libelle: `Article ${String(i).padStart(2, '0')}`, unite: 'u', prixAchat: 100, tauxTva: null, actif: true, type: 'fourniture', familleId: 'famille-1-7',
      proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME });
  }
  await demarrer(page, { hauteur: 460 });
  await aller(page, '#/recherche/resultats/point'); // un onglet « Résultats » : la barre reste visible sur les pages hors famille
  await expect(onglets(page)).toHaveCount(1);
  await aller(page, '#/devis/bordereau');
  const cellule = page.locator('.ligne-article[data-id="a1"] [data-colonne="famille"]');
  await cellule.locator('button').click();
  const table = page.locator('table.tableau-articles');
  await expect(page.locator('.champ-famille-cellule')).toBeVisible();
  expect(await page.locator('.zone-tableau').first().evaluate((e) => getComputedStyle(e).overflow)).toBe('visible');
  await page.evaluate(() => window.scrollTo(0, window.scrollY + document.querySelector('table.tableau-articles').getBoundingClientRect().top + 100));
  const barres = await boite(page, CADRE);
  await expect.poll(async () => (await boite(page, 'table.tableau-articles thead th:nth-child(2)')).haut).toBe(barres.bas);
  expect(await auDessus(table.locator('thead th').nth(4))).toBe(true);
  await capture(page, '9-overflow-visible');
});

test('10 raccourci « / » après défilement : la page remonte et le curseur est dans la recherche ; « n » marche toujours', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'Point Q Matériaux', ville: 'Manosque' });
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 200);
  await page.keyboard.press('/');
  await expect.poll(() => y(page)).toBe(0);
  await expect(recherche(page)).toBeFocused();
  await recherche(page).fill('point q');
  const liste = page.locator('ul.suggestions[aria-label="Suggestions : Rechercher"]');
  await expect(liste).toBeVisible();
  const premiere = liste.locator('.suggestion').first();
  await expect(premiere).toBeVisible();
  expect(await auDessus(liste)).toBe(true); // la liste passe au-dessus des onglets
  await capture(page, '10-raccourci');
  await recherche(page).fill('');
  await page.evaluate(() => document.activeElement.blur());
  await defiler(page, 200);
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('11 « Examiner » : le PDF se colle sous les onglets, sans être recouvert', async ({ page }) => {
  await demarrer(page, { hauteur: 700 });
  await deuxOnglets(page);
  await defiler(page, 300);
  const sous = await boite(page, '.barre-sous-postes-cadre');
  const pdf = await boite(page, '.examiner-pdf');
  expect(pdf.haut).toBeGreaterThanOrEqual(sous.bas);
  expect(pdf.haut).toBeLessThanOrEqual(sous.bas + 12);
  await capture(page, '11-examiner', 700);
});

test('11 (suite) menu des Réglages et Kanban : rien de recouvert ni de trou', async ({ page }) => {
  await creerPersonne('p1', { nom: 'Contact Essai' });
  await creerAffaire('a1', { titre: 'Affaire d’essai', personneId: 'p1' });
  await demarrer(page, { hauteur: 700 });
  await aller(page, '#/recherche/resultats/point'); // un onglet ouvert : il reste affiché sur les pages hors famille
  await expect(onglets(page)).toHaveCount(1);
  await aller(page, '#/reglages');
  await expect(page.locator('.reglages-menu')).toBeVisible();
  await attendreCalme(page);
  await page.evaluate(() => window.scrollTo(0, 400));
  const barres = await boite(page, CADRE);
  expect(barres.h).toBeGreaterThan(0);
  expect(barres.haut).toBe(0);
  await expect.poll(async () => (await boite(page, '.reglages-menu')).haut).toBe(barres.bas + 16);
  await capture(page, '11-reglages', 700);
  await aller(page, '#/crm/affaires');
  await expect(page.locator('.colonne').first()).toBeVisible();
  await attendreCalme(page);
  expect((await boite(page, CADRE)).h).toBeGreaterThan(0);
  expect((await boite(page, '.colonne')).haut).toBeGreaterThanOrEqual((await boite(page, CADRE)).bas);
  expect((await boite(page, '.colonne')).bas).toBeLessThanOrEqual(700);
  await capture(page, '11-kanban', 700);
});

test('11 (suite) éditeur de devis défilé avec des onglets : la barre d’actions se colle sous eux, avec son titre', async ({ page }) => {
  const maintenant = new Date();
  await ecrireDocument('devis_devis/long', { racineId: 'long', version: 1, numero: null, statut: 'brouillon', affaireId: null, organisationId: null, personneId: null, modeMarge: 'majoration', marge: 0, tauxTvaDefaut: 20,
    regimeTva: 'assujetti', autoliquidation: false, archive: false, expireLe: '2026-11-23', destinataires: [], objet: 'Rénovation essai',
    sections: [{ id: 's1', titre: 'Cuisine', lignes: Array.from({ length: 16 }, (_, i) => ({ id: `k${i}`, libelle: `Ligne ${i + 1}`, quantite: 1, unite: 'u', prixAchat: 100, marge: 0 })) }],
    notesBasDePage: '', creePar: JEROME, proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant });
  await demarrer(page, { hauteur: 700 });
  await aller(page, '#/recherche/resultats/point');
  await expect(onglets(page)).toHaveCount(1);
  await aller(page, '#/devis/editeur/long');
  await expect(page.locator('.page-editeur-devis[data-devis]')).toBeVisible();
  await attendreCalme(page);
  await defiler(page, 500);
  const barres = await boite(page, CADRE);
  expect(barres.h).toBeGreaterThan(0);
  expect((await boite(page, '.barre-devis')).haut).toBe(barres.bas);
  await expect(page.locator('.barre-devis.epinglee .titre-compact')).toBeVisible();
  await capture(page, '11-editeur-devis', 700);
});

test('11 (suite) application des factures (débranchée, crochet de test) : ni onglets ni bande vide', async ({ page }) => {
  await page.addInitScript(() => { window.__pileFactures = true; });
  await demarrer(page, { hauteur: 700 });
  await aller(page, '#/recherche/resultats/point'); // un onglet ouvert : il reste affiché sur les pages hors famille
  await expect(onglets(page)).toHaveCount(1);
  await aller(page, '#/achatsfactures/pile');
  await expect(page.locator('[data-role="appli-factures"]')).toBeVisible();
  await attendreCalme(page);
  expect((await boite(page, CADRE)).h).toBe(0);
  expect((await boite(page, '[data-role="appli-entete"]')).haut).toBe(0);
  await capture(page, '11-appli-factures', 700);
});

test('8 (suite) un onglet fermé sans être affiché, puis rouvert : en haut', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  await page.locator(`${BARRE} [data-role="fermer-poste"]`).first().click();
  await expect(onglets(page)).toHaveCount(1);
  await versLaListe(page);
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFacture(page);
  await page.waitForTimeout(300);
  expect(await y(page)).toBe(0);
});

test('7 (suite) une touche de modification ou un raccourci pendant l’attente n’annule pas le retour à la hauteur', async ({ page }) => {
  await demarrer(page);
  await deuxOnglets(page);
  await defiler(page, 180);
  await choisir(onglets(page).nth(1));
  await attendreFacture(page);
  // PERF1 · P5 : la facture a1, déjà vue, se réafficherait tout de suite (instantané) : il est oublié pour garder le cas « contenu en retard ».
  await page.evaluate(async () => { (await import('/js/modules/achatsfactures/memoire.js')).memoireFactures.vider(); window.__retard = 2000; });
  await retourArriere(page, onglets(page).first());
  await page.waitForTimeout(300);
  await page.keyboard.press('Shift');
  await page.keyboard.press('Control+a');
  await attendreFactureEnRetard(page);
  await proche(page, 180);
});

test('11 (suite) saut automatique dans les Réglages : la section s’arrête sous les onglets collés', async ({ page }) => {
  await demarrer(page, { hauteur: 700 });
  await aller(page, '#/recherche/resultats/point');
  await expect(onglets(page)).toHaveCount(1);
  await aller(page, '#/reglages');
  await expect(page.locator('.reglages-menu')).toBeVisible();
  await attendreCalme(page);
  const m = await page.locator('.coquille .carte-section').nth(1).evaluate((e) => { e.scrollIntoView({ block: 'start' }); return { y: window.scrollY, cible: e.getBoundingClientRect().top, bas: document.querySelector('.barres-collantes').getBoundingClientRect().bottom }; });
  expect(m.y).toBeGreaterThan(0);
  expect(m.cible).toBeGreaterThanOrEqual(m.bas);
});
