// Liste des factures : avancement, trois vues, bouton « Rejeter la facture » (brief du 20/12/2026, lignes 72 et 66). Un test par point (L1 à L9), ordinateur seulement.
// Faux réseau : _faux-reseau-factures-onglets.js (la vue v_factures_avancement de la migration 135 y est servie depuis window.__faux.avancement). Données inventées, exemples à 100 €.
// Captures (non commitées) : 900 px de large, barre latérale rognée, dans captures/achatsfactures-avancement/ ou le dossier DOSSIER_CAPTURES.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/achatsfactures-avancement/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
async function capturer(page, nom, hauteur = 860) {
  const bord = () => page.evaluate(() => { const m = document.querySelector('.menu, nav.menu, #menu'); return m ? Math.round(m.getBoundingClientRect().right) : 0; });
  // La fenêtre est réduite le temps de la photo pour que TOUTE la largeur utile (les colonnes de droite, le bouton à droite des étapes) tienne dans 900 px.
  await page.setViewportSize({ width: (await bord()) + 900, height: hauteur + 40 });
  const gauche = await bord();
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: gauche, y: 40, width: 900, height: hauteur } });
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Les sommes d'une facture comme la vue 135 les rend : `ch` et `cat` sont les montants faits sur 100 € (null : aucun montant ; 'sans_ligne' : facture sans ligne). */
function sommes(id, ch, cat) {
  const sansLigne = cat === 'sans_ligne';
  return { facture_id: id, rangees: 2, chantiers_reste: ch === 100 ? 0 : 1, chantiers_montants: ch === null ? 0 : 2, chantiers_total_ht: ch === null ? null : '100.00', chantiers_fait_ht: ch === null ? null : ch.toFixed(2),
    lignes: sansLigne ? 0 : 2, categories_morceaux: sansLigne ? 0 : 2, categories_reste: sansLigne || cat === 100 ? 0 : 1, categories_montants: sansLigne || cat === null ? 0 : 2,
    categories_total_ht: sansLigne || cat === null ? null : '100.00', categories_fait_ht: sansLigne || cat === null ? null : cat.toFixed(2) };
}
// 14 factures : 8 à valider (a…), 3 acceptées (h1, h8, h9), 3 rejetées (h2, h11, h12). h1 et h9 sont finies ; h8 : chantiers finis, pas de ligne à catégoriser (ne compte pas) : pas en cours.
const AVANCEMENT = [sommes('a1', 58, 42), sommes('a2', 0, 0), sommes('a3', 50, 100), sommes('a4', 100, 99.5), sommes('a5', null, null), sommes('a12', 0, 0), sommes('a13', 33.33, 0), /* a14 : pas rendue par la base */
  sommes('h1', 100, 100), sommes('h8', 100, 'sans_ligne'), sommes('h9', 100, 100), sommes('h2', 0, 0), sommes('h11', 0, 0), sommes('h12', 100, 100)];

async function ouvrir(page, { route = 'achatsfactures/liste', avancement = AVANCEMENT, options = {} } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, affectation: true, ...options });
  await page.addInitScript((a) => { window.__faux.avancement = a; }, avancement);
  await connecter(page, undefined, { route });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
const titre = (page) => page.getByRole('heading', { level: 1 });
const lignes = (page) => page.locator('tbody tr[data-facture]');
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const caseDe = (page, id, colonne) => ligne(page, id).locator(`[data-role="avancement-${colonne}"]`);
const colonnes = (page) => page.locator('table.tableau-factures thead th[data-colonne]').evaluateAll((ths) => ths.map((th) => th.dataset.colonne));
const idsAffiches = (page) => lignes(page).evaluateAll((trs) => trs.map((tr) => tr.dataset.facture));
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const bulles = (loc) => loc.locator('[role="tooltip"]').allTextContents();

test('L1 la colonne « Statut » a disparu ; « BL », « Chantiers », « Catégories » suivent « Montant TTC » ; la pastille dit le même nombre que la fiche (58 %, 99 %, 100 % ✓)', async ({ page }) => {
  await ouvrir(page);
  await expect(titre(page)).toContainText('Toutes les factures');
  expect(await colonnes(page)).toEqual(['fournisseur', 'numero', 'date', 'chantier', 'montant', 'avbl', 'avchantiers', 'avcategories', 'controles']);
  await expect(page.locator('thead th[data-colonne="avbl"]')).toContainText('BL');
  await expect(page.locator('thead th[data-colonne="avchantiers"]')).toContainText('Chantiers');
  await expect(page.locator('thead th[data-colonne="avcategories"]')).toContainText('Catégories');
  await expect(lignes(page)).toHaveCount(14);
  expect(await texteDe(caseDe(page, 'a1', 'chantiers'))).toBe('58 %');
  expect(await texteDe(caseDe(page, 'a1', 'categories'))).toBe('42 %');
  expect(await texteDe(caseDe(page, 'a2', 'chantiers'))).toBe('0 %');
  expect(await texteDe(caseDe(page, 'a13', 'chantiers'))).toBe('33 %');
  expect(await texteDe(caseDe(page, 'a4', 'categories'))).toBe('99 %');   // 99,50 sur 100 : arrondi en dessous, jamais 100 tant qu'il reste quelque chose
  expect(await texteDe(caseDe(page, 'h1', 'chantiers'))).toBe('100 % ✓');
  await expect(caseDe(page, 'h1', 'chantiers').locator('.badge-succes')).toBeVisible();
  await expect(caseDe(page, 'a1', 'chantiers').locator('.badge-succes')).toHaveCount(0);
  await capturer(page, 'L1-toutes-les-factures', 1180);   // plus haute : la liste entière, factures rejetées comprises
});

test('L2 « – ⓘ » quand la fiche montre « – ⓘ » ; bug 3 (25/12) : la case « BL » ne dit plus « pas encore suivis » (bons, aucun montant, aucune ligne, facture non rendue) : la bulle dit pourquoi, jamais de case vide', async ({ page }) => {
  await ouvrir(page);
  for (const id of ['a1', 'h1', 'a5']) expect(await bulles(caseDe(page, id, 'bl'))).toEqual(['La liste n’affiche pas encore l’avancement des bons : ouvre la facture pour le voir.']);
  expect((await bulles(caseDe(page, 'a5', 'chantiers')))[0]).toMatch(/montant/i);
  expect((await bulles(caseDe(page, 'h8', 'categories')))[0]).toMatch(/ligne/i);
  expect((await bulles(caseDe(page, 'a14', 'chantiers'))).length).toBe(1);
  for (const id of await idsAffiches(page)) for (const c of ['bl', 'chantiers', 'categories']) expect((await texteDe(caseDe(page, id, c))).length, `${id} ${c}`).toBeGreaterThan(0);
});

test('L3 une facture rejetée reste dans « Toutes les factures » : ligne grise, pastille « Rejetée » près du fournisseur, tirets dans les trois colonnes', async ({ page }) => {
  await ouvrir(page);
  for (const id of ['h2', 'h11', 'h12']) {
    await expect(ligne(page, id)).toHaveClass(/ligne-rejetee/);
    await expect(ligne(page, id).locator('[data-role="rejetee"]')).toHaveText('Rejetée');
    for (const c of ['bl', 'chantiers', 'categories']) { expect(await texteDe(caseDe(page, id, c))).toBe('–'); await expect(caseDe(page, id, c).locator('[role="tooltip"]')).toHaveCount(0); }
  }
  await expect(ligne(page, 'a1')).not.toHaveClass(/ligne-rejetee/);
  await expect(ligne(page, 'a1').locator('[data-role="rejetee"]')).toHaveCount(0);
  await expect(page.locator('table.tableau-factures')).not.toContainText(/À valider|Comptée malgré|Refusée/);
});

test('L4 trois vues : « Toutes les factures », « Factures en cours » (pas rejetée, une colonne mesurable sous 100 %), « Rejetées » ; le menu compte pareil ; les anciennes adresses s’ouvrent', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste/a-examiner' });
  await expect(titre(page)).toContainText('Factures en cours');
  // 8 à valider (a14 non rendue et a5 sans montant : rien de mesurable = en cours) ; h1, h9 finies et h8 (catégories « – ») n'y sont pas ; aucune rejetée.
  expect((await idsAffiches(page)).sort()).toEqual(['a1', 'a12', 'a13', 'a14', 'a2', 'a3', 'a4', 'a5']);
  await expect(page.locator('.menu [data-compteur="achats.factures-a-examiner"], .menu [data-cle="achats.factures-a-examiner"]').first()).toContainText('8');
  await capturer(page, 'L4-factures-en-cours');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('.menu-pop').getByRole('menuitem')).toHaveText(['Toutes les factures', 'Factures en cours', 'Rejetées', 'Enregistrer comme nouvelle vue…']);
  await page.keyboard.press('Escape');
  await aller(page, 'achatsfactures/liste/rejetees');
  await expect(titre(page)).toContainText('Rejetées');
  expect((await idsAffiches(page)).sort()).toEqual(['h11', 'h12', 'h2']);
  await capturer(page, 'L4-rejetees');
  // Une adresse gardée en favori vers la vue retirée s'ouvre encore, sans erreur.
  await aller(page, 'achatsfactures/liste/acceptees-malgre-alerte');
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  await expect(titre(page)).toBeVisible();
});

test('L5 les trois colonnes se trient et se filtrent ; « Décidée le/par » est cachée par défaut et revient par « Colonnes »', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste?chantiers_faits=fini' });
  expect((await idsAffiches(page)).sort()).toEqual(['a4', 'h1', 'h8', 'h9']);
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('+ ton filtre : Chantiers = 100 %');
  await aller(page, 'achatsfactures/liste?tri=avchantiers&sens=asc');
  await expect(lignes(page)).toHaveCount(14);
  expect((await idsAffiches(page)).slice(0, 2).sort()).toEqual(['a12', 'a2']);
  expect((await idsAffiches(page)).slice(2, 5)).toEqual(['a13', 'a3', 'a1']);
  expect(await colonnes(page)).not.toContain('decision');
  await page.locator('[data-action="colonnes"]').click();
  const boite = page.getByRole('dialog');
  await expect(boite.getByRole('checkbox', { name: 'Décidée le/par' })).not.toBeChecked();
  for (const nom of ['BL', 'Chantiers', 'Catégories']) await expect(boite.getByRole('checkbox', { name: nom, exact: true })).toBeChecked();
  await boite.getByRole('checkbox', { name: 'Décidée le/par' }).check();
  await boite.getByRole('button', { name: 'Appliquer' }).click();
  expect(await colonnes(page)).toContain('decision');
});

test('L6 cas vides : « Tout est rangé : aucune facture en cours. », « Aucune facture rejetée. »', async ({ page }) => {
  const toutFini = ['a1', 'a2', 'a3', 'a4', 'a5', 'a12', 'a13', 'a14', 'h1', 'h8', 'h9', 'h2', 'h11', 'h12'].map((id) => sommes(id, 100, 100));
  await ouvrir(page, { route: 'achatsfactures/liste/a-examiner', avancement: toutFini, options: { retouches: { h2: { statut: 'acceptee' }, h11: { statut: 'acceptee' }, h12: { statut: 'acceptee' } } } });
  await expect(lignes(page)).toHaveCount(0);
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('Tout est rangé : aucune facture en cours.');
  await aller(page, 'achatsfactures/liste/rejetees');
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('Aucune facture rejetée.');
});

test('L6 (suite) base sans la migration 135 (la vue répond 404) : la liste s’ouvre sans erreur, les colonnes disent « – ⓘ », « Factures en cours » retombe sur les factures à valider', async ({ page }) => {
  await ouvrir(page, { avancement: null });
  await expect(lignes(page)).toHaveCount(14);
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  expect((await bulles(caseDe(page, 'a1', 'chantiers'))).length).toBe(1);
  await aller(page, 'achatsfactures/liste/a-examiner');
  await expect(titre(page)).toContainText('Factures en cours');
  expect((await idsAffiches(page)).sort()).toEqual(['a1', 'a12', 'a13', 'a14', 'a2', 'a3', 'a4', 'a5']);
});

test('L6b panne de la vue 135 (21/12/2026, « la liste reste ouverte ») : la liste reste, Chantiers et Catégories « – ⓘ » « Avancement indisponible pour l’instant », « Factures en cours » = toutes les non rejetées', async ({ page }) => {
  await ouvrir(page, { avancement: 'panne' });
  await expect(lignes(page)).toHaveCount(14);
  await expect(page.getByText('Impossible de charger les factures')).toHaveCount(0);
  for (const id of ['a1', 'h1', 'a14']) for (const c of ['chantiers', 'categories']) {
    expect(await texteDe(caseDe(page, id, c)), `${id} ${c}`).toMatch(/^–/);
    expect(await bulles(caseDe(page, id, c)), `${id} ${c}`).toEqual(['Avancement indisponible pour l’instant']);
  }
  await capturer(page, 'L6b-avancement-en-panne');
  await aller(page, 'achatsfactures/liste/a-examiner');
  await expect(titre(page)).toContainText('Factures en cours');
  expect((await idsAffiches(page)).sort()).toEqual(['a1', 'a12', 'a13', 'a14', 'a2', 'a3', 'a4', 'a5', 'h1', 'h8', 'h9']);
});

test('L7 la fiche : « Rejeter la facture », bouton normal à droite de la ligne des étapes, ouvre la même fenêtre ; aucune carte « Ta décision »', async ({ page }) => {
  await ouvrir(page);
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  const bouton = page.locator('[data-role="etape-ronds"] [data-role="action-fiche"] [data-action="rejeter"]');
  await expect(bouton).toHaveText('Rejeter la facture');
  await expect(bouton).toHaveClass(/bouton-secondaire/);
  await expect(bouton).not.toHaveClass(/bouton-principal/);
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(1);
  const [b, r] = await Promise.all([bouton.boundingBox(), page.locator('[data-role="etape-ronds"] [data-rond="comptes"]').boundingBox()]);
  expect(b.x).toBeGreaterThan(r.x + r.width);   // à droite du dernier rond
  await capturer(page, 'L7-fiche-bouton-rejeter');
  await bouton.click();
  await expect(page.getByRole('dialog')).toContainText('Rejeter la facture');
});

test('L8 la fiche d’une facture rejetée : « Annuler le rejet » sur la ligne des étapes (une seule fois dans la page), même fenêtre', async ({ page }) => {
  await ouvrir(page);
  await aller(page, 'achatsfactures/examiner/h2');
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  const bouton = page.locator('[data-role="etape-ronds"] [data-role="action-fiche"] [data-action="annuler-rejet"]');
  await expect(bouton).toHaveText('Annuler le rejet');
  await expect(page.locator('[data-action="annuler-rejet"]')).toHaveCount(1);
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(0);
  await bouton.click();
  await expect(page.getByRole('dialog')).toContainText('Annuler le rejet');
});
