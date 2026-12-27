// AF3b (16/12/2026) : l'étape « Chantiers » de la fiche d'une facture, Lot 1 (toute la facture et bon par bon) et Lot 2 (AF3b-2 : ligne par ligne, partage d'une ligne en
// quantités, bandeau « Partage retiré · Annuler »). Un test par critère (le nom commence par son numéro).
// Aucun réseau réel : la base et la porte sont un faux réseau posé par le crochet de test `window.__accesBase` (émulateurs seulement). Données inventées (dépôt public) :
// « Fournisseur A », « chantier A » à « chantier E », 100 € par ligne. Le faux réseau rend les deux vues à partir de ce qui est posé (petite règle du jeu d'essai seulement :
// la ligne, sinon son bon, sinon la facture, sinon le cadre ; un partage de ligne coupé au centime, la dernière part prend le reste), comme le ferait la vue
// v_affectation_lignes de la base.
// 24/12/2026 (dessin validé) : les étapes « Chantiers » et « Catégories » n'en font plus qu'une, « 3 · Chantier ». Les tests ci-dessous gardent leur numéro ; ce qui a changé suit les règles A1 à A14
// de cette étape unique (tests EC-… : achatsfactures-etape-chantier.spec.js).
// Captures dans tests/e2e/captures/achatsfactures-affectation/ (non commitées), 900 px de large, la barre latérale rognée.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, ecrireDocument, attendreCalme } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';
import { factures, CHANTIERS, A, B, BONS, LIGNES, AGENCE, ouvrirFiche, ronds, etape, caseFacture, caseBon, quoiBon, quoiFacture, ouvrirEtape, choisir, affectations, suitLeDessus, ligneDuPdf } from './_faux-affectation.js';
import { validerLAgence, attendreComptee, agencesChoisies, sansAccepter } from './_compter.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-affectation/', import.meta.url));
/** Capture de 900 px de large, à partir du bord gauche de la page (la barre latérale est rognée). */
async function capturer(page, nom, cible = null, bloc = 'start') {
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await attendreCalme(page, 300, 4000);
  if (cible) await cible.evaluate((el, b) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: b }); }, bloc);
  await attendreCalme(page, 200, 2000);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}

test('AF3b.1 quatre ronds sous l’en-tête ; « Chantiers » ouvre l’étape, un second clic rend le tableau des lignes d’aujourd’hui ; le PDF reste à côté', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-rond]')).toHaveCount(4); // « 1 · Contrôles » devant ; plus de « Catégories » (24/12/2026)
  await expect(ronds(page).locator('[data-rond="bons"]')).toContainText('2 · Bons de livraison');
  await expect(ronds(page).locator('[data-rond="bons"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantier 0 %');
  await expect(ronds(page).locator('[data-rond="categories"]')).toHaveCount(0);
  await expect(ronds(page).locator('[data-rond="comptes"]')).toContainText('Comptes plus tard');
  const avant = await page.locator('[data-bloc="lignes"] thead th').allTextContents(); // LF-d : titres en petites capitales par le CSS seulement (le texte du DOM ne change pas)
  await ouvrirEtape(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(etape(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] thead th')).toHaveText(avant);
  await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
});

// Le cadre du numéro de la facture (20/12/2026, migration 133). Décision du propriétaire du 22/12/2026 (9 h 40) : surligné PAR DÉFAUT à toutes les étapes tant que rien n'est choisi ;
// une rangée d'étape choisie le remplace (seul le choix est surligné). Test N7 de nouveau celui d'avant A9, avec ce dernier point en plus.
// Captures (900 px, barre latérale rognée) seulement si la variable CAPTURES_NUMERO donne un dossier (jamais écrites dans le dépôt).
test('N7 le cadre du numéro de la facture est affiché par défaut à TOUTES les étapes : tableau des lignes (bons de livraison), étape « Chantiers », et au retour ; une rangée choisie le remplace', async ({ page }) => {
  const NUMERO = { ligne_id: 'af1-l1', nature: 'facture', page: 1, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' };
  await ouvrirFiche(page, 'af1', { reperes: { af1: [NUMERO] } });
  const cadres = page.locator('[data-role="colonne-pdf"] .pdf-repere');
  const photo = async (nom) => {
    const dossier = process.env.CAPTURES_NUMERO;
    if (!dossier) return;
    mkdirSync(dossier, { recursive: true });
    const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
    if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
    await attendreCalme(page, 300, 4000);
    await expect(cadres).toHaveCount(1);
    await page.screenshot({ path: `${dossier}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
  };
  // Le tableau des lignes, groupé par bon de livraison (aucune ligne choisie) : le numéro est déjà entouré.
  await expect(cadres).toHaveCount(1);
  await expect(cadres).toHaveAttribute('aria-label', 'Numéro de la facture');
  await expect(cadres).toHaveAttribute('data-role-repere', 'facture');
  await expect(page.locator('[data-role="repere-phrase"]:visible')).toHaveCount(0);   // aucun message : rien n'est choisi
  await photo('1-etape-bons-de-livraison');
  // L'étape « Chantiers » : le tableau change, le cadre du numéro reste.
  await ouvrirEtape(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(cadres).toHaveCount(1);
  await expect(cadres).toHaveAttribute('aria-label', 'Numéro de la facture');
  await photo('2-etape-chantiers');
  // Le retour au tableau des lignes : toujours là.
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(1);
  await expect(cadres).toHaveCount(1);
  // Une rangée choisie à l'étape « Chantiers » : seul son cadre (ici aucun : la ligne n'en a pas), et plus celui du numéro.
  await ouvrirEtape(page);
  await etape(page).locator('tr.ligne-reperable').first().click();
  await expect(etape(page).locator('tr.ligne-reperable.repere-actif')).toHaveCount(1);
  await expect(cadres).toHaveCount(0);
});

test('AF3b.2 AF3b.3 le même tableau groupé par bon, 4 colonnes ; les deux cases sur « Toute la facture » et sur chaque bon, les lignes en petit gris ; clair et sombre (AF3b.24)', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  // 27/12/2026 : UN seul tableau « Les lignes » : l'étape n'a plus ses 4 colonnes, elle garde celles du PDF ; « Toute la facture » est au-dessus du tableau.
  await expect(etape(page).locator('[data-role="titres-colonnes"]')).toHaveCount(0);
  await expect(etape(page).locator('table.tableau-lignes thead')).toContainText('Désignation');
  const premier = etape(page).locator('[data-role="toute-la-facture"]');
  await expect(premier).toContainText('Toute la facture');
  await expect(premier).toContainText('la réponse descend sur tous les bons et lignes ; ce qui est posé plus bas reste');
  await expect(etape(page).locator('tr[data-role="bon"][data-bon]')).toHaveCount(5);
  await expect(etape(page).locator('tr[data-role="bon"]').first()).toContainText('BL n° 8812 · 02/12');
  await expect(etape(page).locator('tr[data-groupe="autres"]')).toContainText('Autres lignes');
  // 24/12/2026 (A3, A4) : les deux cases sur toute la facture et chaque bon ; aucune ligne n'en montre, « Autres lignes » comprises, tant qu'elle suit.
  await expect(etape(page).locator('[data-role="case-ou"]')).toHaveCount(6);
  await expect(etape(page).locator('[data-role="case-quoi"]')).toHaveCount(6);
  await expect(etape(page).locator('tr.etape-ligne')).toHaveCount(13);
  // 27/12/2026 (tableau unique) : une ligne qui suit n'a aucune rangée de cases sous elle.
  await expect(etape(page).locator('tr[data-role="rang-etape"]')).toHaveCount(0);
  await expect(caseFacture(page)).toHaveAttribute('data-style', 'afaire');
  await expect(caseFacture(page)).toContainText('À choisir');
  await capturer(page, 'AF3b-2-etape-depart', etape(page));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'AF3b-3-clair', etape(page));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF3b-3-sombre', etape(page));
});

test('B5 livraison sans numéro imprimé : l’étape « Chantiers » titre chaque bon « Livraison du jj/mm · Lieu : … », jamais le numéro fabriqué', async ({ page }) => {
  // Valeurs inventées : un fournisseur dont chaque rangée datée ouvre une livraison (type LIV, numéro fabriqué « jj/mm - LIEU »).
  const livraisons = BONS.map((b, k) => ({ ...b, type: 'LIV', numero: `${b.date.slice(8, 10)}/${b.date.slice(5, 7)} - LIEU ESSAI ${k + 1}`, chantier: `LIEU ESSAI ${k + 1}`, libelle_chantier: 'Lieu', commande: null }));
  await ouvrirFiche(page, 'af1', { factures: factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, regle_fournisseur: 'durance', bons: livraisons } } : f)) });
  await ouvrirEtape(page);
  await expect(etape(page).locator('tr[data-role="bon"][data-bon]')).toHaveCount(5);
  await expect(etape(page).locator('tr[data-role="bon"]').first()).toContainText('Livraison du 02/12 · Lieu : LIEU ESSAI 1');
  await expect(etape(page).locator('tr[data-role="bon"]').first()).not.toContainText('BL n°');
  await capturer(page, 'B5-etape-chantiers-livraisons', etape(page));
});

test('AF3b.4 le menu d’une case : chercher, « Comme la facture (…) », « Aucun chantier » en premier, « Stock », les chantiers ouverts ; « À choisir » et « Créer un chantier » sur toute la facture', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseBon(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-role="chercher-chantier"]')).toHaveAttribute('placeholder', 'Chercher un chantier');
  await expect(menu.getByRole('option')).toHaveText(['Comme la facture (à choisir)', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E terminé']); // AF5a : un chantier fermé est listé à la fin, barré, non choisissable
  await expect(menu).not.toContainText('null'); // relecture Fable : `replaceChildren` écrivait « null » à la place des absents
  await expect(menu.locator('[data-role="creer-chantier"]')).toHaveCount(0);
  // Clavier : flèche bas depuis la recherche, puis entre les entrées ; flèche haut revient à la recherche.
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(menu.locator('[data-role="chercher-chantier"]')).toBeFocused();
  await capturer(page, 'AF3b-4-menu-bon', etape(page).locator('tr[data-bon="8812"]'));
  await menu.locator('[data-role="chercher-chantier"]').fill('b');
  await expect(menu.getByRole('option')).toHaveText(['chantier B']);
  await expect(menu).not.toContainText('null');
  await menu.locator('[data-role="chercher-chantier"]').fill('zzz');
  await expect(menu).toContainText('Aucun chantier trouvé.');
  await expect(menu).not.toContainText('null');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await caseFacture(page).click();
  await expect(page.locator('[data-role="menu-case"]').getByRole('option')).toHaveText(['À choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E terminé']);
  await expect(page.locator('[data-role="menu-case"] [data-role="creer-chantier"]')).toHaveText('+ Créer un chantier');
  await expect(page.locator('[data-role="menu-case"]')).not.toContainText('null');
  expect(await affectations(page)).toEqual([]); // ouvrir un menu n'écrit rien
});

test('AF3b.5 AF3b.8 un chantier sur « Toute la facture » : bons et lignes l’affichent « comme au-dessus » ; même affichage après rechargement ; légende des trois styles', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(ronds(page).locator('[data-role="legende"]')).toHaveText(/choisie ici · .*comme au-dessus · .*à faire/);
  await choisir(page, caseFacture(page), 'chantier A');
  expect(await affectations(page)).toEqual([{ facture_id: 'af1', question: 'ou', niveau: 'facture', reponse: 'chantier', ordre_vu: null, chantier_id: A, chantier_id_vu: null }]);
  await expect(caseFacture(page)).toHaveAttribute('data-style', 'ici');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'dessus');
  await expect(caseBon(page, '8812')).toContainText('↳ chantier A');
  // 24/12/2026 (A4) : la ligne hors bon suit la facture ; (A9) les catégories manquent encore : 0 %.
  await suitLeDessus(page, 'af1-l13');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantier 0 %');
  await page.reload();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await ouvrirEtape(page);
  await expect(caseBon(page, '8824')).toHaveAttribute('data-style', 'dessus');
  await expect(caseBon(page, '8812')).toContainText('↳ chantier A');
  await suitLeDessus(page, 'af1-l1');
});

// A4 « fiche sans Rouvrir » (FS-4) : plus d'étiquette « À traiter » / « En cours » en tête ; l'état calculé est toujours relu après un geste (il sert ailleurs).
test('C8 FS-4 un geste de l’étape « Chantiers » relit l’état sans relire la page ; aucune étiquette d’état en tête', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { etatIa: true });
  const etiquette = page.locator('.page-examiner [data-role="statut"]');
  await expect(etiquette).toHaveCount(0);
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(etiquette).toHaveCount(0);
  // L'étape reste ouverte (pas de rechargement de la fiche) et l'état a bien été relu dans la vue.
  await expect(etape(page)).toBeVisible();
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_etat_ia').length)).toBeGreaterThanOrEqual(2);
});

test('AF3b.6 AF3b.7 un autre chantier sur un bon : ses lignes le suivent, « 1 choix fait plus bas, gardé » le surligne ; changer la facture ne change pas ce bon ; la même valeur qu’au-dessus ne crée pas de choix', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await choisir(page, caseBon(page, '8813'), 'chantier B');
  await suitLeDessus(page, 'af1-l4');
  await suitLeDessus(page, 'af1-l1');
  await expect(caseBon(page, '8812')).toContainText('↳ chantier A');
  const plusBas = etape(page).locator('[data-role="choix-plus-bas"]');
  await expect(plusBas).toHaveText('1 choix fait plus bas, gardé');
  await plusBas.click();
  await expect(etape(page).locator('tr[data-bon="8813"]')).toHaveClass(/etape-surligne/);
  await capturer(page, 'AF3b-6-choix-plus-bas', etape(page));
  await choisir(page, caseFacture(page), 'Stock');
  await expect(caseBon(page, '8813')).toContainText('chantier B');
  await expect(caseBon(page, '8812')).toContainText('↳ Stock');
  await suitLeDessus(page, 'af1-l1');
  // AF3b.7 : la même valeur qu'au-dessus sur un bon : la porte rend « comme_au_dessus », la case reste « comme au-dessus ».
  await choisir(page, caseBon(page, '8812'), 'Stock');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'dessus');
  expect(await page.evaluate(() => window.__faux.endroits.filter((e) => e.bon_numero === '8812').length)).toBe(0);
});

test('AF3b.9 AF3b.10 le rond « Chantier » en pourcentage du montant (chantier et catégorie faits) (99 % au plus) ; « Reste : N lignes à choisir » défile jusqu’à la case qui porte la première et la surligne', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await ouvrirEtape(page);
  await choisir(page, caseBon(page, '8812'), 'chantier B');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes'); // A9 : la catégorie manque encore
  await choisir(page, quoiBon(page, '8812'), 'Matériaux');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('23 %'); // 300 € sur 1 300 €
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 10 lignes');
  await page.evaluate(() => window.scrollTo(0, 0));
  await ronds(page).locator('[data-role="reste"]').click();
  // La première ligne à choisir (af1-l4) est dans le BL 8813 : c'est la rangée de ce bon (sa case) qui est surlignée, comme sur le dessin v2-2a.
  const bon = etape(page).locator('tr[data-bon="8813"]');
  await expect(bon).toHaveClass(/etape-surligne/);
  await expect(bon).toBeInViewport();
  await expect(etape(page).locator('tr[data-etape-cle="ligne:af1-l4"]')).not.toHaveClass(/etape-surligne/);
  await capturer(page, 'AF3b-10-reste-surligne', bon, 'center');
  for (const n of ['8813', '8817', '8820', '8824']) await choisir(page, caseBon(page, n), 'Aucun chantier');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('92 %'); // la ligne hors bon (100 €) reste à choisir
  // Elle n'a pas de bon et suit la facture (A4, A10) : la première case à faire est celle de « Toute la facture ».
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(etape(page).locator('[data-role="toute-la-facture"]')).toHaveClass(/etape-surligne/);
  await choisir(page, caseFacture(page), 'Stock');
  await choisir(page, quoiFacture(page), 'Autres');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantier 100 % ✓');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
});

// A4 « fiche sans Rouvrir » (brief §3.6, FS-10) : avec l'étape « Chantiers », le cadre « Chantier » du haut est retiré (la destination se lit à l'étape). 23/12/2026 : « Changer de chantier »
// est retiré aussi quand le chantier vient du cadre d'avant : on le change dans la liste.
test('AF3b.11 FS-10 plus de cadre « Chantier » avec l’étape ; ni « Relier » ni « Changer de chantier », même quand le chantier vient du cadre', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(page.locator('[data-cadre="chantier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="chantier-destination"]')).toHaveCount(0);
  await capturer(page, 'AF3b-11-sans-cadre-chantier', page.locator('[data-role="etape-ronds"]'));
  // Facture qui compte, chantier venu du cadre : il se lit et se change dans la liste, sans bouton.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af5'; });
  await ouvrirEtape(page);
  await expect(caseFacture(page)).toContainText('chantier A');
  await expect(page.locator('[data-action="changer-chantier"]')).toHaveCount(0);
  await choisir(page, caseFacture(page), 'chantier B');
  expect((await affectations(page)).at(-1)).toMatchObject({ facture_id: 'af5', niveau: 'facture', chantier_id: B, chantier_id_vu: A });
  await expect(page.locator('[data-action="changer-chantier"]')).toHaveCount(0);
  await expect(page.locator('[data-action="relier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="chantier-decide"]')).toHaveCount(0);
});

// 23/12/2026 (décision du propriétaire) : plus de « Relier à un chantier » ni de « Changer de chantier » là où les listes existent. La liste « Toute la facture » passe par la seule
// porte affecter_facture, et la base fait suivre le chantier de la facture (migration 167) : liste des factures, export et assistant restent alimentés.
const SANS_CHANTIER = (id) => ({ factures: factures().map((f) => (f.id === id ? { ...f, statut: 'acceptee', chantier_id: null, date_decision: '2026-12-10T09:00:00Z', decide_par: 'personne@exemple.test' } : f)) });
const chantierEnBase = (page, id) => page.evaluate((x) => window.__faux.factures.find((f) => f.id === x).chantier_id, id);
const boutonsRetires = async (page) => { for (const a of ['relier', 'changer-chantier']) await expect(page.locator(`[data-action="${a}"]`)).toHaveCount(0); };
for (const [id, cas] of [['af1', 'avec des bons'], ['af3', 'sans aucune ligne']]) {
  test(`RL.1 facture ${cas} : ni « Relier » ni « Changer de chantier » ; chaque choix de « Toute la facture » passe, l’un après l’autre, sans « a changé »`, async ({ page }) => {
    await ouvrirFiche(page, id, SANS_CHANTIER(id));
    await expect(ronds(page).locator('[data-role="reste"]')).toBeVisible();
    await boutonsRetires(page);
    await ouvrirEtape(page);
    await capturer(page, `RL-1-${id}-avant`);
    for (const [mot, attendu] of [['chantier A', A], ['chantier B', B], ['Stock', null], ['chantier A', A], ['Aucun chantier', null], ['chantier B', B]]) {
      await choisir(page, caseFacture(page), mot);
      await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveCount(0);
      await expect(caseFacture(page)).toContainText(mot);
      expect(await chantierEnBase(page, id)).toBe(attendu);
      await boutonsRetires(page);
    }
    expect((await affectations(page)).map((c) => c.chantier_id_vu ?? null), 'le chantier vu est relu après chaque choix').toEqual([null, A, B, null, A, null]);
    expect(await page.evaluate(() => window.__appels.filter((a) => /relier_chantier|changer_chantier/.test(a.chemin)).length)).toBe(0);
    await choisir(page, quoiFacture(page), 'Matériaux'); // A9 : le rond compte le chantier et la catégorie
    await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('100 %');
    await capturer(page, `RL-1-${id}-apres`);
  });
}

test('RL.2 un choix sur un bon ne touche pas au chantier de la facture', async ({ page }) => {
  await ouvrirFiche(page, 'af1', SANS_CHANTIER('af1'));
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier B');
  await choisir(page, caseBon(page, '8812'), 'chantier A');
  await expect(caseBon(page, '8812')).toContainText('chantier A');
  expect(await chantierEnBase(page, 'af1')).toBe(B);
});

test('RL.3 la facture a changé ailleurs : la phrase est dite, puis le même choix passe sans recharger la page', async ({ page }) => {
  await ouvrirFiche(page, 'af1', SANS_CHANTIER('af1'));
  await ouvrirEtape(page);
  await page.evaluate((x) => { window.__faux.factures.find((f) => f.id === 'af1').chantier_id = x; }, A);
  await choisir(page, caseFacture(page), 'chantier B');
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await choisir(page, caseFacture(page), 'chantier B');
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveCount(0);
  expect(await chantierEnBase(page, 'af1')).toBe(B);
});

test('RL.4 base sans les listes (sans la migration 100) : « Relier » et « Changer de chantier » restent', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { ...SANS_CHANTIER('af1'), vuesAbsentes: true });
  await expect(page.locator('[data-action="relier"]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af5'; });
  await expect(page.locator('[data-action="changer-chantier"]')).toBeVisible();
});

test('AF3b.12 cas vide : sans bon lisible, un seul groupe « Lignes de la facture » ; sans ligne, la phrase et « Toute la facture » seule', async ({ page }) => {
  await ouvrirFiche(page, 'af2');
  await ouvrirEtape(page);
  // 27/12/2026 : sans bon lisible, le tableau n'a aucune ligne de titre de plus qu'à l'étape « Contrôles » ; « Déplier » est à côté de « Toute la facture ».
  await expect(etape(page).locator('tr.ligne-bon')).toHaveCount(0);
  await expect(etape(page).locator('[data-role="toute-la-facture"] [data-role="detailler"]')).toHaveText(/^Déplier/);
  await expect(etape(page).locator('[data-role="case-ou"]')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 1 ligne');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-etat="lignes-vides"]')).toHaveText('Cette facture n\'a pas encore de lignes lues : l\'affectation se fait sur toute la facture.');
  await expect(etape(page).locator('[data-role="toute-la-facture"]')).toHaveCount(1);
  await expect(etape(page).locator('table.tableau-lignes')).toHaveCount(0); // aucune ligne lue : pas de tableau, « Toute la facture » seule
  await capturer(page, 'AF3b-12-cas-vide', etape(page));
});

test('AF3b.13 une facture rejetée : l’étape se lit, les cases sont grisées, la phrase est au-dessus du tableau', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="affectation-bloquee"]')).toHaveText('Cette facture est rejetée : son affectation ne se change plus.');
  for (const c of await etape(page).locator('[data-role="case-ou"]').all()) await expect(c).toBeDisabled();
  await capturer(page, 'AF3b-13-rejetee', etape(page));
});

test('AF3b.21 deux personnes sur la même facture : « Cette facture vient de changer : recharge la page. », rien n’est écrit, l’étape se relit', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  // Quelqu'un d'autre pose « Stock » sur toute la facture pendant que la page est ouverte.
  await page.evaluate(() => { window.__faux.endroits.push({ facture_id: 'af1', question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ordre: 500, reponse: 'stock', chantier_id: null, parts: null, origine: 'personne' }); });
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(caseFacture(page)).toContainText('Stock'); // relue
  expect(await page.evaluate(() => window.__faux.endroits.length)).toBe(1);
});

test('AF3b.23 reprise : après une réouverture, « Avant la réouverture : chantier A · Reprendre » sous « Toute la facture » enregistre ce chantier', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { reprises: { af1: { facture_id: 'af1', chantier_id: CHANTIERS[0].id, etablissement_id: null } } });
  // A4 (brief §3.6) : le cadre « Chantier » du haut est retiré avec l'étape ; sa répétition de la reprise part avec lui (la reprise reste dans l'étape).
  const haut = page.locator('[data-role="reprise-chantier-haut"]');
  await expect(haut).toHaveCount(0);
  await ouvrirEtape(page);
  const reprise = etape(page).locator('[data-role="reprise-chantier"]');
  await expect(reprise).toHaveText('Avant la réouverture : chantier A · Reprendre');
  await capturer(page, 'AF3b-23-reprise', etape(page).locator('[data-role="toute-la-facture"]'));
  await reprise.locator('[data-action="reprendre-chantier"]').click();
  await expect(caseFacture(page)).toContainText('chantier A');
  await expect(reprise).toHaveCount(0);
  await expect(haut).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: A });
});

test('AF3b cas d’erreur et repli : lecture en panne (« Réessayer », le reste de la fiche s’affiche) ; base sans la migration 100 : la fiche d’avant, sans message', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { vuesEnPanne: true });
  await expect(ronds(page).locator('[data-etat="affectation-illisible"]')).toContainText('L\'affectation de cette facture n\'a pas pu être lue.');
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  await capturer(page, 'AF3b-cas-erreur');
  await page.evaluate(() => { window.__faux.vuesEnPanne = false; });
  await ronds(page).locator('[data-action="relire-affectation"]').click();
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
  // Base sans 100 : aucun rond ; 23/12/2026 : l'ancien cadre « Chantier » est parti avec « Accepter », « Rejeter » reste.
  await page.evaluate(() => { window.__faux.vuesAbsentes = true; location.hash = '#/achatsfactures/examiner/af2'; });
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeVisible();
  await expect(page.locator('[data-cadre]')).toHaveCount(0);
  await expect(ronds(page)).toHaveCount(0);
});

test('AF3b.11b liste des chantiers illisible : le nom du chantier devient « – ⓘ » avec sa raison, jamais « Chantier inconnu »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [{ facture_id: 'af1', question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ordre: 3, reponse: 'chantier', chantier_id: A, parts: null, origine: 'personne' }], chantiersEnPanne: true });
  await ouvrirEtape(page);
  const manque = caseFacture(page).locator('[data-role="donnee-manquante"] [data-role="info"]');
  await expect(manque).toHaveAttribute('aria-label', /La liste des chantiers n'a pas pu être lue\./);
  await expect(etape(page)).not.toContainText('Chantier inconnu');
});

test('AF3b.2b menu de la facture sans ligne et du dernier bon : rien n’est rogné, la dernière entrée se voit', async ({ page }) => {
  await ouvrirFiche(page, 'af3');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-role="creer-chantier"]')).toBeInViewport({ ratio: 1 });
  await capturer(page, 'AF3b-2b-menu-sans-ligne', etape(page));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af1'; });
  await ouvrirEtape(page);
  await caseBon(page, '8824').click();
  await expect(menu.getByRole('option').last()).toBeInViewport({ ratio: 1 });
  await capturer(page, 'AF3b-2b-menu-dernier-bon', etape(page).locator('tr[data-bon="8824"]'));
});

test('AF3b.9b sans montant lu : le « – ⓘ » est À CÔTÉ du rond (un clic donne la raison, il n’ouvre pas l’étape)', async ({ page }) => {
  await ouvrirFiche(page, 'af6');
  const bouton = ronds(page).locator('[data-rond="chantiers"]');
  await expect(bouton.locator('[data-role="info"]')).toHaveCount(0); // jamais un bouton dans un bouton
  await expect(ronds(page).locator('.etape-rond-manque [data-role="info"]')).toHaveCount(1); // un seul rond en pourcentage (A1)
  const info = ronds(page).locator('.etape-rond-groupe').nth(1).locator('.etape-rond-manque [data-role="info"]'); // A4 : le premier groupe est « 1 · Contrôles »
  await expect(info).toHaveAttribute('aria-label', /Pas de montant lu sur cette facture/);
  await info.click();
  await expect(etape(page)).toHaveCount(0);
  await bouton.click();
  await expect(etape(page)).toBeVisible();
});

test('AF3b.4b « Créer un chantier » de bout en bout : la fenêtre crée le chantier, il est posé sur toute la facture', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await page.locator('[data-role="menu-case"] [data-role="creer-chantier"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Nouveau chantier' })).toBeVisible();
  await fenetre.locator('[data-champ="nom"]').fill('chantier F');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(caseFacture(page)).toContainText('chantier F');
  const creation = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/creer_chantier').map((a) => a.corps.nom));
  expect(creation).toEqual(['chantier F']);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: '00000009-0000-4000-8000-00000000000c' });
});

test('AF3b.23c (ancien 5.10) refus du serveur à la création d’un chantier : la fenêtre reste ouverte avec le message et la saisie, rien n’est choisi ni annoncé', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await page.evaluate(() => { window.__faux.refusCreationChantier = 'Création refusée : chantier en double.'; });
  await caseFacture(page).click();
  await page.locator('[data-role="menu-case"] [data-role="creer-chantier"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="nom"]').fill('Chantier refusé');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('Création refusée : chantier en double.');
  await expect(fenetre.locator('[data-champ="nom"]')).toHaveValue('Chantier refusé'); // la saisie est gardée
  await expect(page.locator('.toast')).toHaveCount(0);
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  expect(await affectations(page)).toEqual([]);
});

test('AF3b.23d (ancien 5.11) au clavier : Entrée sur « Créer un chantier » ouvre la fenêtre ; nom vide refusé ; clients déjà connus proposés dans « Client »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { chantiers: CHANTIERS.map((c, n) => (n ? c : { ...c, client: 'Client fictif' })) });
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await page.locator('[data-role="menu-case"] [data-role="creer-chantier"]').press('Enter');
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Nouveau chantier' })).toBeVisible();
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click(); // nom vide : refus de forme, la fenêtre reste
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('Le nom du chantier est obligatoire.');
  await fenetre.locator('[data-champ="client"]').fill('Client fic');
  await expect(fenetre.getByRole('option', { name: 'Client fictif' })).toBeVisible(); // client d'un chantier existant
});

test('AF3b.23b la facture qui compte (agence validée) : le geste n’envoie pas de chantier ; ensuite la destination reste celle de l’étape (plus de « Chantier : »)', async ({ page }) => {
  const siret = listeComplete().find((f) => f.id === 'a1').extraction?.fournisseur?.siret;
  await ouvrirFiche(page, 'af1', { allume: true, agences: [AGENCE(String(siret ?? '').replace(/\D/g, ''))] });
  await validerLAgence(page);
  await attendreComptee(page, 'af1');
  await sansAccepter(page);
  const corps = await agencesChoisies(page);
  expect(corps).toHaveLength(1);
  expect(Object.keys(corps[0]).sort()).toEqual(['agence_id', 'facture_id']);
  // Comptée : l'étape « Chantiers » s'ouvre, le chantier s'y choisit.
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier B');
  // A4 (FS-7) : plus de carte « Décision » ni de « Chantier : » ; la destination reste celle de l'étape.
  await expect(page.locator('[data-role="chantier-decide"]')).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: B });
});

// ------------------------------------------------------------------ Lot 2 (AF3b-2) : ligne par ligne, partage d'une ligne en quantités, bandeau « Partage retiré · Annuler »
const caseLigne = (page, id) => etape(page).locator(`tr[data-etape-cle="ligne:${id}"] [data-role="case-ou"]`);
const detailler = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="detailler"]`);
const posee = (o) => ({ facture_id: 'af1', question: 'ou', bon_numero: null, ligne_id: null, ligne_position: null, chantier_id: null, parts: null, origine: 'personne', ...o });
const PARTAGE_3_3_4 = [{ ou: 'chantier', chantier_id: '00000001-0000-4000-8000-00000000000c', quantite: 3 }, { ou: 'chantier', chantier_id: '00000002-0000-4000-8000-00000000000c', quantite: 3 }, { ou: 'stock', quantite: 4 }];

test('AF3b.14 « Déplier » (avant le 27/12/2026 : « … ») ouvre les deux cases de chaque ligne de CE bon ; il devient « Replier » ; replier ne perd rien', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(detailler(page, '8812')).toHaveText(/^Déplier/);
  await expect(detailler(page, '8812')).toHaveAttribute('aria-expanded', 'false');
  await expect(caseLigne(page, 'af1-l1')).toHaveCount(0);
  await detailler(page, '8812').click();
  for (const id of ['af1-l1', 'af1-l2', 'af1-l3']) await expect(caseLigne(page, id)).toHaveCount(1);
  await expect(caseLigne(page, 'af1-l4')).toHaveCount(0); // les autres bons restent repliés
  await expect(detailler(page, '8812')).toHaveText(/^Replier/);
  await expect(detailler(page, '8812')).toHaveAttribute('aria-expanded', 'true');
  await choisir(page, caseLigne(page, 'af1-l2'), 'chantier B');
  expect((await affectations(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'ou', niveau: 'ligne', reponse: 'chantier', ordre_vu: null, ligne_id: 'af1-l2', ligne_position: 2, chantier_id: B });
  await expect(caseLigne(page, 'af1-l2')).toHaveAttribute('data-style', 'ici');
  await expect(caseLigne(page, 'af1-l1')).toHaveAttribute('data-style', 'afaire');
  await capturer(page, 'AF3b-14-bon-detaille', etape(page).locator('tr[data-bon="8812"]'));
  await detailler(page, '8812').click();
  // Replié : rien n'est perdu ; la ligne différente garde sa liste (A4), les autres disent « comme le bon ».
  await expect(caseLigne(page, 'af1-l1')).toHaveCount(0);
  await expect(caseLigne(page, 'af1-l2')).toContainText('chantier B');
  await suitLeDessus(page, 'af1-l1');
  await expect(detailler(page, '8812')).toHaveText(/^Déplier/);
});

test('AF3b.15 un bon dont une ligne a son propre choix dit « 1 ligne différente » et ne montre que la liste de cette ligne (24/12/2026, A4) ; détaillé puis replié, il le dit encore', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l8', ligne_position: 8, ordre: 3, reponse: 'chantier', chantier_id: A })] });
  await ouvrirEtape(page);
  const bon = etape(page).locator('tr[data-bon="8820"]');
  await expect(bon.locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  await expect(caseLigne(page, 'af1-l8')).toHaveCount(1); // sa liste, sans ouvrir le bon
  await expect(caseLigne(page, 'af1-l9')).toHaveCount(0);
  await expect(detailler(page, '8820')).toHaveText(/^Déplier/);
  await expect(etape(page).locator('tr[data-bon="8817"] [data-role="lignes-differentes"]')).toHaveCount(0);
  await detailler(page, '8820').click();
  await expect(caseLigne(page, 'af1-l9')).toHaveCount(1);
  await detailler(page, '8820').click();
  await expect(caseLigne(page, 'af1-l9')).toHaveCount(0);
  await expect(bon.locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  await expect(caseLigne(page, 'af1-l8')).toContainText('chantier A');
  await capturer(page, 'AF3b-15-bon-replie-ligne-differente', bon);
});

test('AF3b.16 dernière entrée du menu d’une LIGNE : « Partager cette ligne en quantités… » (ou « Modifier le partage (N parts)… ») ; jamais sur un bon ni sur toute la facture ; sans quantité : grisée avec ⓘ', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l4', ligne_position: 4, ordre: 3, reponse: 'partage', parts: PARTAGE_3_3_4 })] });
  await ouvrirEtape(page);
  const menu = page.locator('[data-role="menu-case"]');
  await caseFacture(page).click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await caseBon(page, '8812').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await expect(menu.getByRole('option')).toHaveText(['Comme le bon (à choisir)', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E terminé']); // AF5a : un chantier fermé est listé à la fin, barré, non choisissable
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveText('Partager cette ligne en quantités…');
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeEnabled();
  await expect(menu).not.toContainText('null');
  await capturer(page, 'AF3b-16-menu-ligne', etape(page).locator('tr[data-etape-cle="ligne:af1-l1"]').first());
  await page.keyboard.press('Escape');
  await caseLigne(page, 'af1-l4').click(); // déjà partagée (elle a son propre choix : sa liste se voit)
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveText('Modifier le partage (3 parts)…');
  await page.keyboard.press('Escape');
  // Une ligne sans quantité : l'entrée est grisée, le ⓘ dit pourquoi.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af2'; });
  await ouvrirEtape(page);
  await etape(page).locator('[data-role="toute-la-facture"] [data-role="detailler"]').click();
  await caseLigne(page, 'af2-l13').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeDisabled();
  await expect(menu.locator('.etape-menu-partage [data-role="info"]')).toHaveAttribute('aria-label', /Pas de quantité : cette ligne ne peut pas se partager\./);
  await page.keyboard.press('Escape');
  // Une quantité lue à 0 : la raison est différente.
  await caseLigne(page, 'af2-l12').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeDisabled();
  await expect(menu.locator('.etape-menu-partage [data-role="info"]')).toHaveAttribute('aria-label', /Quantité négative ou nulle : cette ligne ne peut pas se partager\./);
  expect(await affectations(page)).toEqual([]);
});

test('AF3b.17 AF3b.18 la fenêtre de partage : 2 parts, la dernière suit le reste, 3 + 3 + 4, contrôles, ne se ferme que par ses boutons ; les parts s’affichent en retrait (30 €, 30 €, 40 €)', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog', { name: 'Partager « Sac de mortier 25 kg » en quantités' });
  await expect(fenetre).toBeVisible();
  const qte = fenetre.locator('[data-role="quantite-part"]');
  const ou = fenetre.locator('[data-role="destination-part"]');
  const valider = fenetre.locator('[data-action="valider-partage"]');
  await expect(qte).toHaveCount(2);
  await expect(qte.nth(0)).toHaveValue('5');
  await expect(qte.nth(1)).toHaveValue('5');
  await expect(ou.nth(0)).toHaveValue(`chantier:${A}`); // la destination actuelle de la ligne
  await expect(fenetre.locator('[data-role="le-reste"]').nth(1)).toHaveText('= le reste');
  await expect(valider).toBeDisabled(); // la 2e part n'a pas de destination
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Choisis où va chaque part.');
  // Le menu des parts : Aucun chantier, Stock, chantiers (pas de partage dans un partage).
  expect(await ou.nth(1).locator('option').allInnerTexts()).toEqual(['À choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D']);
  await qte.nth(0).fill('3');
  await expect(qte.nth(1)).toHaveValue('7');
  await fenetre.locator('[data-action="ajouter-part"]').click();
  await expect(qte).toHaveCount(3);
  await expect(qte.nth(1)).toHaveValue('3');
  await expect(qte.nth(2)).toHaveValue('4');
  await ou.nth(1).selectOption(`chantier:${B}`);
  await ou.nth(2).selectOption(`chantier:${B}`);
  await expect(valider).toBeDisabled();
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText(/Deux parts vont au même endroit/);
  await ou.nth(2).selectOption('stock');
  await expect(fenetre.locator('[data-role="total-partage"]')).toHaveText('Total : 10 sur 10 u ✓');
  await expect(valider).toBeEnabled();
  // Une part à 0, un total faux, une quantité à virgule.
  await qte.nth(2).fill('0');
  await expect(valider).toBeDisabled();
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Chaque part doit être plus grande que 0.');
  await qte.nth(2).fill('3,5');
  await expect(fenetre.locator('[data-role="total-partage"]')).toHaveText('Total : 9,5 sur 10 u');
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Il manque 0,5 u pour arriver à 10 u.');
  await qte.nth(2).fill('4');
  await expect(valider).toBeEnabled();
  // Ni Échap ni un clic à côté ne la ferment ; pas de croix.
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(fenetre).toBeVisible();
  await expect(fenetre.getByRole('button', { name: 'Fermer' })).toBeHidden();
  await capturer(page, 'AF3b-17-fenetre-partage');
  await valider.click();
  await expect(fenetre).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'ou', niveau: 'ligne', reponse: 'partage', ordre_vu: null, ligne_id: 'af1-l1', ligne_position: 1,
    parts: [{ ou: 'chantier', chantier_id: A, quantite: 3 }, { ou: 'chantier', chantier_id: B, quantite: 3 }, { ou: 'stock', quantite: 4 }] });
  // AF3b.18 : les parts en retrait, quantité, montant de la part (lu dans la vue), destination.
  const parts = etape(page).locator('[data-role="part-ligne"][data-ligne-id="af1-l1"]');
  await expect(parts).toHaveCount(3);
  await expect(parts.nth(0)).toContainText('↳ une part');
  await expect(parts.locator('> :nth-child(2)')).toHaveText(['3 u', '3 u', '4 u']);
  await expect(parts.locator('> :nth-child(3)')).toHaveText(['30,00 €', '30,00 €', '40,00 €']);
  await expect(parts.locator('> :nth-child(4)')).toHaveText(['chantier A', 'chantier B', 'Stock']);
  await expect(caseLigne(page, 'af1-l1')).toHaveText(/3 parts/);
  // 27/12/2026 : les parts sont sous LEUR ligne, dans la rangée de ses cases (avant : des rangées du tableau de l'étape, en retrait de 28 px).
  const [ligne1, part1] = [await ligneDuPdf(page, 'af1-l1').boundingBox(), await parts.nth(0).boundingBox()];
  expect(part1.y).toBeGreaterThanOrEqual(ligne1.y + ligne1.height - 1);
  await expect(etape(page).locator('tr[data-role="rang-etape"][data-etape-cle="ligne:af1-l1"] [data-role="part-ligne"]')).toHaveCount(3);
  await capturer(page, 'AF3b-18-parts-en-retrait', etape(page).locator('tr[data-bon="8812"]'));
  // « Annuler » de la fenêtre ne change rien.
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  await expect(page.getByRole('dialog').locator('[data-role="quantite-part"]')).toHaveCount(3); // « Modifier » rouvre les parts posées
  const n = (await affectations(page)).length;
  await page.getByRole('dialog').locator('[data-action="annuler-partage-fenetre"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await affectations(page)).length).toBe(n);
});

test('AF3b.19 une seule valeur sur une ligne partagée retire le partage : bandeau « Partage retiré · Annuler » ; « Annuler » le remet ; il part au geste suivant et après 6 secondes', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 3, reponse: 'partage', parts: PARTAGE_3_3_4 })] });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="part-ligne"]')).toHaveCount(3);
  await choisir(page, caseLigne(page, 'af1-l1'), 'Stock');
  const bandeau = page.locator('[data-role="bandeau-partage"]');
  await expect(bandeau).toContainText('Partage retiré · Ligne « Sac de mortier 25 kg »');
  await expect(etape(page).locator('[data-role="part-ligne"]')).toHaveCount(0);
  await expect(caseLigne(page, 'af1-l1')).toContainText('Stock');
  await capturer(page, 'AF3b-19-bandeau-annuler');
  await bandeau.locator('[data-action="annuler-retrait-partage"]').click();
  await expect(bandeau).toHaveCount(0);
  await expect(etape(page).locator('[data-role="part-ligne"]')).toHaveCount(3);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l1', reponse: 'partage', parts: PARTAGE_3_3_4 });
  // « Comme le bon » retire aussi le partage ; le geste suivant fait partir le bandeau (un seul niveau).
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="entree-comme_au_dessus"]').click();
  await expect(bandeau).toBeVisible();
  await choisir(page, caseBon(page, '8813'), 'chantier C');
  await expect(bandeau).toHaveCount(0);
  await detailler(page, '8812').click(); // la ligne suit de nouveau son bon : « … » remontre sa liste (A4)
  // Il part tout seul après 6 secondes.
  await choisir(page, caseLigne(page, 'af1-l1'), 'chantier D');
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-role="destination-part"]').nth(1).selectOption('stock');
  await fenetre.locator('[data-action="valider-partage"]').click();
  await choisir(page, caseLigne(page, 'af1-l1'), 'Aucun chantier');
  await expect(bandeau).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(bandeau).toBeVisible(); // encore là après 4 secondes
  // Un menu ouvert avant l'échéance reste ouvert quand le bandeau part (pas de nouveau dessin).
  await caseBon(page, '8817').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  await expect(bandeau).toHaveCount(0, { timeout: 5000 });
  await expect(menu).toBeVisible();
});

test('AF3b.17c deux personnes : la ligne change pendant que la fenêtre de partage est ouverte ; elle reste ouverte avec la phrase de la porte, la saisie gardée ; le second clic enregistre', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog');
  const qte = fenetre.locator('[data-role="quantite-part"]');
  const ou = fenetre.locator('[data-role="destination-part"]');
  await qte.nth(0).fill('3');
  await fenetre.locator('[data-action="ajouter-part"]').click();
  await ou.nth(0).selectOption(`chantier:${A}`);
  await ou.nth(1).selectOption(`chantier:${B}`);
  await ou.nth(2).selectOption('stock');
  // Quelqu'un d'autre pose « Stock » sur cette ligne pendant que la fenêtre est ouverte.
  await page.evaluate(() => { window.__faux.endroits.push({ facture_id: 'af1', question: 'ou', niveau: 'ligne', bon_numero: null, ligne_id: 'af1-l1', ligne_position: 1, ordre: 500, reponse: 'stock', chantier_id: null, parts: null, origine: 'personne' }); });
  await fenetre.locator('[data-action="valider-partage"]').click();
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(qte).toHaveCount(3);
  await expect(qte.nth(0)).toHaveValue('3');
  await expect(qte.nth(2)).toHaveValue('4');
  await expect(fenetre.locator('[data-action="annuler-partage-fenetre"]')).toBeEnabled();
  expect(await page.evaluate(() => window.__faux.endroits.filter((e) => e.ligne_id === 'af1-l1').map((e) => e.reponse))).toEqual(['stock']);
  // L'étape s'est relue : le second clic part avec le bon ordre et enregistre le partage.
  await fenetre.locator('[data-action="valider-partage"]').click();
  await expect(fenetre).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l1', reponse: 'partage', ordre_vu: 500 });
  await expect(etape(page).locator('[data-role="part-ligne"][data-ligne-id="af1-l1"]')).toHaveCount(3);
});

test('AF3b.20 un partage qui ne fait plus la quantité : « à choisir » avec « – ⓘ », compté dans « Reste »', async ({ page }) => {
  // 3 + 3 + 2 = 8 sur une ligne de 10 : la vue dit partage_a_revoir.
  const faux = PARTAGE_3_3_4.map((p, i) => (i === 2 ? { ...p, quantite: 2 } : p));
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'facture', ordre: 2, reponse: 'stock' }), posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 3, reponse: 'partage', parts: faux })] });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes'); // A9 : les catégories manquent aussi
  await ouvrirEtape(page);
  await choisir(page, quoiFacture(page), 'Autres');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 1 ligne');
  await expect(caseLigne(page, 'af1-l1')).toHaveAttribute('data-style', 'afaire');
  await expect(caseLigne(page, 'af1-l1')).toContainText('À choisir');
  const info = etape(page).locator('tr[data-etape-cle="ligne:af1-l1"] [data-role="donnee-manquante"] [data-role="info"]');
  await expect(info).toHaveAttribute('aria-label', /La quantité de cette ligne a changé : son partage est à refaire\./);
  await capturer(page, 'AF3b-20-partage-a-revoir', etape(page).locator('tr[data-bon="8812"]'));
  // « Modifier le partage » rouvre les parts posées ; la dernière suit le reste (4).
  await caseLigne(page, 'af1-l1').click();
  await expect(page.locator('[data-role="menu-case"] [data-role="partager-ligne"]')).toHaveText('Modifier le partage (3 parts)…');
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  await expect(page.getByRole('dialog').locator('[data-role="quantite-part"]').nth(2)).toHaveValue('4');
  await page.getByRole('dialog').locator('[data-action="annuler-partage-fenetre"]').click();
  // Retirer un partage déjà à refaire : le bandeau le dit, sans « Annuler » (on ne remet pas un partage faux).
  await choisir(page, caseLigne(page, 'af1-l1'), 'chantier A');
  const bandeau = page.locator('[data-role="bandeau-partage"]');
  await expect(bandeau).toContainText('Partage retiré');
  await expect(bandeau.locator('[data-action="annuler-retrait-partage"]')).toHaveCount(0);
});

// ------------------------------------------------------------ AF4 (18/12/2026) : la question « Quoi ? » (la catégorie). 24/12/2026 : elle se règle dans l'étape « 3 · Chantier », sous le chantier
// du même endroit (règles A1 à A10). Chaque test AF4 d'avant est gardé, sur l'étape unique.
const caseQuoi = (page, cle) => etape(page).locator(`[data-role="case-quoi"][data-cle="quoi:${cle}"]`);
const ligneEtape = (page, id) => etape(page).locator(`tr[data-role="rang-etape"][data-etape-cle="ligne:${id}"]`); // 27/12/2026 : les cases d'une ligne sont dans la rangée SOUS la ligne du PDF
const rond = (page, nom) => ronds(page).locator(`[data-rond="${nom}"]`);
const posees = (page) => affectations(page);
const FACTURE_SUR_A = posee({ niveau: 'facture', ordre: 2, reponse: 'chantier', chantier_id: A });
/** Le jeu de Q1 : la dernière ligne (« Port ») va sur « Aucun chantier » ; la ligne 8 est partagée entre un chantier et « Aucun chantier » ; la ligne 1 est sur un chantier. */
const DEPART_Q1 = [posee({ niveau: 'ligne', ligne_id: 'af1-l13', ligne_position: 13, ordre: 4, reponse: 'aucun' }), posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 5, reponse: 'chantier', chantier_id: A }),
  posee({ niveau: 'ligne', ligne_id: 'af1-l8', ligne_position: 8, ordre: 6, reponse: 'partage', parts: [{ ou: 'chantier', chantier_id: B, quantite: 5 }, { ou: 'aucun', quantite: 5 }] })];

test('AF4.2 AF4.3 AF4.10 Q1 : la catégorie est sous le chantier ; une case « À choisir » par endroit ; « – ⓘ » sur la ligne « Aucun chantier » ; une ligne partagée n’a qu’une case ; « Reste » défile', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: DEPART_Q1 });
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 7 %'); // 100 € sur 1 300 € sont faits (« Aucun chantier » n'a pas de catégorie à choisir), arrondis en dessous : 7 %
  await ouvrirEtape(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(rond(page, 'chantiers')).toHaveAttribute('aria-pressed', 'true');
  for (const n of ['8812', '8820']) await detailler(page, n).click();
  // Une case sur toute la facture, sur chaque bon (5) et sur chaque ligne des deux bons détaillés (3 et 3).
  await expect(etape(page).locator('[data-role="case-quoi"]')).toHaveCount(1 + 5 + await etape(page).locator('tr[data-role="rang-etape"] [data-role="case-ou"]').count() - 1); // « Port » a son chantier, pas de catégorie
  for (const c of await etape(page).locator('[data-role="case-quoi"]').all()) await expect(c).toContainText('À choisir');
  await expect(etape(page).locator('[data-role="case-quoi"][data-style="proposee"]')).toHaveCount(0);
  await expect(etape(page).locator('[data-action="valider-case"], [data-action="valider-propositions"]')).toHaveCount(0); // l'IA ne propose rien ici
  await expect(caseLigne(page, 'af1-l1')).toContainText('chantier A');
  // La ligne « Aucun chantier » : « – ⓘ », aucune case catégorie (Q3).
  const port = ligneEtape(page, 'af1-l13');
  await expect(port.locator('[data-role="case-quoi"]')).toHaveCount(0);
  await expect(port.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  // Une ligne dont une part va sur un chantier garde sa case, unique, ouverte ; ses parts disent où.
  await expect(ligneEtape(page, 'af1-l8').locator('[data-role="case-quoi"]')).toHaveCount(1);
  await expect(ligneEtape(page, 'af1-l8').locator('[data-role="case-quoi"]')).toBeEnabled();
  await expect(etape(page).locator('[data-role="part-ligne"][data-ligne-id="af1-l8"] > :nth-child(4)')).toHaveText(['chantier B', 'Aucun chantier']);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4-C1-depart-sombre', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  // « Reste : 12 lignes » (« Port » est fait) : la première case à faire est la catégorie de la ligne 1 (son chantier est déjà le sien, celui de son bon non).
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 12 lignes');
  await page.evaluate(() => window.scrollTo(0, 0));
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(ligneDuPdf(page, 'af1-l1')).toHaveClass(/etape-surligne/);
  await expect(ligneDuPdf(page, 'af1-l1')).toBeInViewport();
  // Le « – ⓘ » du « Port » dit pourquoi, mot pour mot (Q3), sans nom d'outil.
  await port.evaluate((el) => { el.style.scrollMarginTop = '300px'; el.scrollIntoView({ block: 'end' }); });
  await port.locator('[data-role="info"]').hover();
  await expect(port.locator('[data-role="bulle-info"]')).toHaveText('Sans catégorie : cette ligne va sur « Aucun chantier ». Elle n\'a pas de catégorie à choisir.');
  // Un second clic sur le rond remet le tableau « Les lignes » d'aujourd'hui (AF4.14).
  await rond(page, 'chantiers').click();
  await expect(etape(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
});

test('AF4.4 AF4.5 AF4.6 Q2 : le menu d’une catégorie (la première entrée puis les huit mots, rien d’autre) ; écrire par `affecter_facture` ; « ↳ Matériaux » descend sur les lignes sans choix propre', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [FACTURE_SUR_A] });
  await ouvrirEtape(page);
  await detailler(page, '8812').click();
  const HUIT = ['Matériaux', 'Fournitures', 'Outils', 'Équipements', 'Engins', 'Locations', 'Sous-traitants', 'Autres'];
  // Menu d'une ligne : « Comme le bon (à choisir) », les huit mots dans l'ordre, ni recherche ni partage ni « Aucun chantier ».
  await caseQuoi(page, 'ligne:af1-l1').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.getByRole('option')).toHaveText(['Comme le bon (à choisir)', ...HUIT]);
  await expect(menu.locator('input')).toHaveCount(0);
  await expect(menu).not.toContainText('Partager');
  await expect(menu).not.toContainText('Aucun chantier');
  await expect(menu.locator('.etape-radio')).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // Un clic ailleurs ferme aussi.
  await caseQuoi(page, 'ligne:af1-l1').click();
  await expect(menu).toBeVisible();
  await etape(page).locator('h2').click();
  await expect(menu).toHaveCount(0);
  // Toute la facture : « À choisir », puis les huit mots (A7).
  await caseQuoi(page, 'facture').click();
  await expect(menu.getByRole('option')).toHaveText(['À choisir', ...HUIT]);
  await menu.getByRole('option', { name: 'Matériaux' }).click();
  await expect(page.locator('[data-role="case-quoi"].en-cours')).toHaveCount(0);
  expect((await posees(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'quoi', niveau: 'facture', reponse: 'categorie', ordre_vu: null, categorie: 'materiaux' });
  // Les bons et les lignes sans choix propre l'affichent « ↳ Matériaux » (pointillé gris).
  await expect(caseQuoi(page, 'facture')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'bon:8812')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'bon:8812')).toContainText('↳ Matériaux');
  await expect(caseQuoi(page, 'ligne:af1-l1')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'ligne:af1-l1')).toContainText('↳ Matériaux');
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 100 % ✓');
  // Un bon : son choix propre (niveau « bon », son numéro) ; ses lignes le suivent.
  await choisir(page, caseQuoi(page, 'bon:8812'), 'Engins');
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'bon', bon_numero: '8812', reponse: 'categorie', categorie: 'engins', ordre_vu: null });
  await expect(caseQuoi(page, 'bon:8812')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('↳ Engins');
  await expect(caseQuoi(page, 'bon:8813')).toContainText('↳ Matériaux');
  // Une ligne : son propre choix (niveau « ligne », identifiant et position), `ordre_vu` vide ; « Comme le bon » la remet sous le bon.
  await choisir(page, caseQuoi(page, 'ligne:af1-l2'), 'Locations');
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'ligne', ligne_id: 'af1-l2', ligne_position: 2, reponse: 'categorie', categorie: 'locations', ordre_vu: null });
  await expect(caseQuoi(page, 'ligne:af1-l2')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('Locations');
  await caseQuoi(page, 'ligne:af1-l2').click();
  await expect(menu.getByRole('option').first()).toHaveText('Comme le bon (Engins)');
  await expect(menu.getByRole('option', { name: 'Locations' }).locator('.etape-radio')).toHaveClass(/coche/);
  await menu.getByRole('option').first().click();
  await expect(page.locator('[data-role="case-quoi"].en-cours')).toHaveCount(0);
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'ligne', ligne_id: 'af1-l2', reponse: 'comme_au_dessus', ordre_vu: expect.any(Number) });
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('↳ Engins');
  // Même après un rechargement de la page, les catégories sont celles de la vue.
  await page.reload();
  await expect(rond(page, 'chantiers')).toBeVisible();
  await ouvrirEtape(page);
  await expect(quoiBon(page, '8812')).toContainText('Engins');
  await expect(quoiBon(page, '8813')).toContainText('↳ Matériaux');
});

test('AF4.7 AF4.8 Q4 : une ligne « Aucun chantier » compte comme faite ; une ligne au chantier « à choisir » compte « à choisir », sa catégorie est grisée (24/12/2026, A5)', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l13', ligne_position: 13, ordre: 4, reponse: 'aucun' })] });
  await ouvrirEtape(page);
  // Exemple 2 : les quatre premiers bons ont leur chantier et leur catégorie ; le dernier bon (3 lignes) n'a rien ; « Port » (« – ⓘ ») est fait.
  for (const n of ['8812', '8813', '8817', '8820']) { await choisir(page, caseBon(page, n), 'chantier A'); await choisir(page, quoiBon(page, n), 'Matériaux'); }
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 3 lignes');
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 76 %'); // 1 000 € sur 1 300 € (les 9 premières lignes et « Port »)
  await detailler(page, '8824').click();
  await expect(caseQuoi(page, 'ligne:af1-l10')).toBeDisabled();
  await expect(caseLigne(page, 'af1-l10')).toHaveAttribute('data-style', 'afaire');
  // Exemple 1 et 3 : un chantier et une catégorie sur toute la facture : plus rien à choisir, le rond dit « 100 % ✓ » ; « Port » (« – ⓘ ») reste sans case.
  await choisir(page, caseFacture(page), 'chantier A');
  await choisir(page, quoiFacture(page), 'Matériaux');
  await expect(caseQuoi(page, 'ligne:af1-l10')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'ligne:af1-l10')).toContainText('↳ Matériaux');
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 100 % ✓');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
  await expect(ligneEtape(page, 'af1-l13').locator('[data-role="case-quoi"]')).toHaveCount(0);
  await expect(ligneEtape(page, 'af1-l13').locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(etape(page).locator('tr.etape-ligne[data-etape-cle^="ligne:"]')).toHaveCount(13); // aucune ligne ne disparaît
});

test('AF4.9 AF4.14 Q5 : sous les ronds, « Reste » puis « Tout est affecté ✓ » ; plus de « Suite » ni de « Retour » (24/12/2026, A10) ; les bons de livraison ne comptent pas', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(rond(page, 'bons')).toContainText('2 · Bons de livraison'); // rond sans pourcentage : il ne compte pas
  await ouvrirEtape(page);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveCount(0);
  // Les chantiers finis, pas les catégories : toujours « Reste », la même étape continue.
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveCount(0);
  await choisir(page, quoiFacture(page), 'Outils');
  const tout = ronds(page).locator('[data-role="etat-sous-ronds"]');
  await expect(tout).toHaveAttribute('data-etat', 'tout');
  await expect(tout).toHaveText('Tout est affecté ✓');
  await expect(tout.locator('button')).toHaveCount(0);
  // Refermer l'étape remet le tableau « Les lignes » tel quel.
  await rond(page, 'chantiers').click();
  await expect(etape(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
});

test('AF4.11 AF4.12 facture rejetée : catégories grisées, aucune écriture ; sans ligne : « Toute la facture » seule ; sans montant : « – ⓘ » sur le rond, « Reste » juste', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="affectation-bloquee"]')).toContainText('Cette facture est rejetée : son affectation ne se change plus.');
  const cases = etape(page).locator('[data-role="case-quoi"]');
  await expect(cases).toHaveCount(6); // la facture et ses 5 bons, aucun détail ouvert
  for (const c of await cases.all()) await expect(c).toBeDisabled();
  expect(await posees(page)).toEqual([]);
  // Sans ligne lue : la phrase de l'étape, « Toute la facture » active.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-etat="lignes-vides"]')).toContainText('Cette facture n\'a pas encore de lignes lues');
  await expect(etape(page).locator('[data-role="case-quoi"]')).toHaveCount(1);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 1 ligne');
  await choisir(page, caseFacture(page), 'Stock');
  await expect(quoiFacture(page)).toBeEnabled();
  await choisir(page, quoiFacture(page), 'Autres');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
  // Aucun montant lu : « – ⓘ » À CÔTÉ du rond (un clic donne la raison, il n'ouvre pas l'étape) ; le nombre de lignes reste juste.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af6'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 2 lignes');
  await expect(rond(page, 'chantiers')).not.toContainText('%');
  await expect(ronds(page).locator('.etape-rond-groupe', { has: page.locator('[data-rond="chantiers"]') }).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
});

test('AF4c.1 à 7 : sans ligne lue, le rond unique suit le chantier de toute la facture (24/12/2026, A9 : « 0 % » puis « 100 % ✓ », plus de « Aucune ligne lue ») ; sans montant : « – ⓘ » ; avec des lignes, un pourcentage', async ({ page }) => {
  const groupe = () => ronds(page).locator('.etape-rond-groupe', { has: page.locator('[data-rond="chantiers"]') });
  await ouvrirFiche(page, 'af3');
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 0 %');
  await expect(groupe().locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(rond(page, 'chantiers')).toBeEnabled();
  await ouvrirEtape(page);
  await expect(caseQuoi(page, 'facture')).toHaveCount(1);
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(rond(page, 'chantiers')).toContainText('100 % ✓');
  // AF4c.2 : sans ligne ET sans montant d'en-tête : « Pas de montant lu », jamais un faux pourcentage.
  await page.evaluate(() => { for (const f of window.__faux.factures) if (f.id === 'af3') { f.montant_ht = null; f.montant_tva = null; f.montant_ttc = null; f.extraction = { ...f.extraction, montant_ht: null, montant_tva: null, montant_ttc: null }; } location.hash = '#/achatsfactures/examiner/af1'; });
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantier 0 %'); // AF4c.5 : avec des lignes et des montants, un pourcentage
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(groupe().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas de montant lu sur cette facture/);
  await expect(rond(page, 'chantiers')).not.toContainText('%');
  // AF4c.4 : des lignes mais aucun montant lu : la même bulle.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af6'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 2 lignes');
  await expect(groupe().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas de montant lu sur cette facture/);
});

test('AF4c.7 facture rejetée sans ligne lue : le rond reste un bouton, les deux cases de « Toute la facture » sont grisées', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await page.evaluate(() => { window.__faux.lignes.af4 = []; location.hash = '#/achatsfactures/examiner/af1'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af4'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 1 ligne');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="case-quoi"]')).toHaveCount(1);
  await expect(quoiFacture(page)).toBeDisabled();
  await expect(caseFacture(page)).toBeDisabled();
});

test('AF4.12b liste des chantiers illisible : la ligne dit « – ⓘ » avec sa raison, jamais un nom inventé', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'bon', bon_numero: '8812', ordre: 5, reponse: 'chantier', chantier_id: A })], chantiersEnPanne: true });
  await ouvrirEtape(page);
  // 27/12/2026 : la ligne qui suit n'écrit plus rien ; dépliée, sa case le dit.
  await suitLeDessus(page, 'af1-l1');
  await detailler(page, '8812').click();
  await expect(etape(page).locator('tr[data-bon="8812"], tr[data-etape-cle="ligne:af1-l1"]').locator('[data-role="donnee-manquante"]').first()).toBeVisible();
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// AF5a (20/12/2026, migration 136) : le chantier lu sur le bon de livraison est PROPOSÉ (dessins validés : cas A, B, C). La base décide quoi proposer (vue
// v_chantiers_lus_bons, critères C1 à C10 dans outils/base/tests/AF5a_noms_chantiers_lus.sql) ; ici, ce que l'écran en montre. Captures : AF5a-*.png.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: CHANTIERS[0].id, source: 'nom' },
  { bon_numero: '8813', chantier_lu: 'Dépôt', chantier_propose_id: null, raison: 'depot' },
  { bon_numero: '8817', chantier_lu: 'Résidence inconnue', chantier_propose_id: null, raison: 'inconnu' },
  { bon_numero: '8820', chantier_lu: 'chantier b (lot 2)', chantier_propose_id: CHANTIERS[1].id, source: 'ecriture' },
  { bon_numero: '8824', chantier_lu: 'Double', chantier_propose_id: null, raison: 'ambigu' }] };
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);

// A10 (variante B du 22/12/2026) : plus de « ✓ Valider » par bon ; UN bouton en bas de l'étape, « ✓ Valider les propositions (n) », et « Proposé, lu sur le bon : « <texte lu> » ».
test('C13 cas A : le chantier lu sur le bon est proposé (« chantier A » en pointillés, « à valider », « Proposé, lu sur le bon : « … » ») ; RIEN n’est enregistré ni compté avant « Valider les propositions » ; « dépôt », inconnu, ambigu : « À choisir »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await expect(caseBon(page, '8812')).toHaveText(/chantier A/);
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  expect(await caseBon(page, '8812').evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
  await expect(rangBon(page, '8812').locator('[data-role="etiquette-etat"]')).toHaveText('à valider');
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur le bon : « CHANTIER A »');
  await expect(rangBon(page, '8812').locator('[data-action="valider-proposition"]')).toHaveCount(0); // plus de bouton par bon
  // Dépôt, nom inconnu, nom qui vise deux chantiers : jamais deviné.
  for (const n of ['8813', '8817', '8824']) {
    await expect(caseBon(page, n)).not.toHaveAttribute('data-style', 'proposee');
    await expect(rangBon(page, n).locator('[data-role="proposition-lue"], [data-role="proposition-rappel"]')).toHaveCount(0);
  }
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toHaveText('✓ Valider les propositions (2)'); // 8812 et 8820
  // Rien n'est enregistré, rien n'est compté : 0 % et les 13 lignes restent à choisir.
  expect(await affectations(page)).toEqual([]);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).not.toContainText('23 %');
  await capturer(page, 'AF5a-cas-A-propose', rangBon(page, '8812'));
  await etape(page).locator('[data-action="valider-propositions"]').click();
  await expect(caseBon(page, '8812')).toHaveText(/^\s*chantier A/);
  await expect(caseBon(page, '8820')).toHaveText(/^\s*chantier B/);
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveCount(0);
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toHaveCount(0); // plus rien à valider : plus de bouton
  const gestes = await affectations(page);
  expect(gestes).toHaveLength(2); // le geste ordinaire de l'étape, un par bon : même porte que l'assistant
  expect(gestes[0]).toMatchObject({ facture_id: 'af1', niveau: 'bon', bon_numero: '8812', reponse: 'chantier', chantier_id: CHANTIERS[0].id });
  expect(gestes[1]).toMatchObject({ facture_id: 'af1', niveau: 'bon', bon_numero: '8820', reponse: 'chantier', chantier_id: CHANTIERS[1].id });
  // 24/12/2026 (A9) : ces 5 lignes ont leur chantier ; elles sont faites une fois leur catégorie choisie.
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  for (const n of ['8812', '8820']) await choisir(page, quoiBon(page, n), 'Matériaux');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 8 lignes');
});

test('C14 cas B : un autre choix est fait ; la case montre ce choix et, dessous, « Proposé : chantier B · Reprendre » ; « Reprendre » pose le chantier proposé', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await choisir(page, caseBon(page, '8820'), 'chantier C');
  await expect(caseBon(page, '8820')).toHaveText(/chantier C/);
  await expect(caseBon(page, '8820')).not.toHaveAttribute('data-style', 'proposee');
  const rappel = rangBon(page, '8820').locator('[data-role="proposition-rappel"]');
  await expect(rappel).toHaveText('Proposé : chantier B · Reprendre');
  await expect(rangBon(page, '8820').locator('[data-action="valider-proposition"]')).toHaveCount(0);
  await capturer(page, 'AF5a-cas-B-autre-choix', rangBon(page, '8820'), 'center');
  await rappel.locator('[data-action="reprendre-proposition"]').click();
  await expect(caseBon(page, '8820')).toHaveText(/chantier B/);
  await expect(rangBon(page, '8820').locator('[data-role="proposition-rappel"]')).toHaveCount(0);
  expect((await affectations(page)).map((g) => [g.niveau, g.bon_numero, g.reponse, g.chantier_id])).toEqual([['bon', '8820', 'chantier', CHANTIERS[2].id], ['bon', '8820', 'chantier', CHANTIERS[1].id]]);
});

test('C15 cas C : la liste ouverte ; la proposition en premier des chantiers, marquée « (lu sur le bon) » ; un chantier fermé est barré, « terminé », non choisissable', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await caseBon(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  const proposee = menu.locator('[data-role="entree-proposee"]');
  await expect(proposee).toHaveCount(1);
  await expect(proposee).toContainText('chantier A');
  await expect(proposee.locator('[data-role="marque-lu-sur-le-bon"]')).toHaveText('(lu sur le bon)');
  const noms = await menu.getByRole('option').allTextContents();
  const rangDe = (motif) => noms.findIndex((t) => motif.test(t));
  expect(rangDe(/chantier A/)).toBeLessThan(rangDe(/chantier B/)); // la proposition avant les autres chantiers
  expect(noms.filter((t) => /chantier A/.test(t))).toHaveLength(1); // pas en double
  const fermee = menu.locator('[data-role="entree-fermee"]');
  await expect(fermee).toHaveCount(1);
  await expect(fermee).toBeDisabled();
  await expect(fermee.locator('s')).toHaveText('chantier E');
  await expect(fermee).toContainText('terminé');
  expect(rangDe(/chantier E/)).toBe(noms.length - 1); // les fermés à la fin
  await capturer(page, 'AF5a-cas-C-liste', rangBon(page, '8812'));
  await proposee.click();
  await expect(caseBon(page, '8812')).toHaveText(/^\s*chantier A/);
  // Un bon sans proposition : pas d'entrée marquée.
  await caseBon(page, '8813').click();
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-role="entree-proposee"]')).toHaveCount(0);
});

test('C16 un compte lecteur lit la proposition sans « Valider les propositions » ni « Reprendre »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS, endroits: [{ facture_id: 'af1', question: 'ou', niveau: 'bon', bon_numero: '8820', ligne_id: null, ordre: 50, reponse: 'chantier', chantier_id: CHANTIERS[2].id, origine: 'personne' }] });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toHaveText('✓ Valider les propositions (1)');
  // Le compte devient lecteur (la coque le dit à l'écran par `ctx.compte.role`) ; un redessin de l'étape (« … » d'un bon) le prend en compte.
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await rangBon(page, '8813').locator('[data-role="detailler"]').click();
  await expect(caseBon(page, '8812')).toHaveText(/chantier A/);
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur le bon : « CHANTIER A »');
  await expect(rangBon(page, '8820').locator('[data-role="proposition-rappel"]')).toHaveText('Proposé : chantier B');
  await expect(etape(page).locator('[data-action="valider-propositions"], [data-action="reprendre-proposition"]')).toHaveCount(0);
  expect(await affectations(page)).toEqual([]);
});

test('C16b une base sans la migration 136 (vue absente) : l’étape d’avant, sans proposition ni erreur, et elle marche', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(caseBon(page, '8812')).toBeVisible();
  await expect(etape(page).locator('[data-action="valider-propositions"], [data-role="proposition-lue"], [data-role="proposition-rappel"], [data-style="proposee"]')).toHaveCount(0);
  await expect(etape(page).locator('[role="alert"]:visible')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.some((a) => a.chemin === '/rest/v1/v_chantiers_lus_bons'))).toBe(true);
  await choisir(page, caseBon(page, '8812'), 'chantier B');
  await expect(caseBon(page, '8812')).toHaveText(/chantier B/);
});

// 166 (23/12/2026) : une facture SANS bon qui porte un nom de chantier en tête : il est proposé sur « Toute la facture ». La base décide (v_chantiers_lus_factures, critères TF-1 à TF-8).
const TETE = (o) => ({ af2: { chantier_lu: 'Chantier Les Oliviers', chantier_propose_id: CHANTIERS[1].id, source: 'ecriture', ...o } });
test('TF-9 facture sans bon : le chantier lu en tête est proposé sur « Toute la facture », rien n’est enregistré avant « Valider » ; un autre choix garde le texte lu et « Reprendre »', async ({ page }) => {
  await ouvrirFiche(page, 'af2', { propositionFacture: TETE() });
  await ouvrirEtape(page);
  const rang = etape(page).locator('[data-role="toute-la-facture"]');
  await expect(caseFacture(page)).toHaveText(/chantier B/);
  await expect(caseFacture(page)).toHaveAttribute('data-style', 'proposee');
  await expect(rang.locator('[data-role="etiquette-etat"]')).toHaveText('à valider');
  await expect(rang.locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur la facture : « Chantier Les Oliviers »');
  expect(await affectations(page)).toEqual([]);
  await capturer(page, 'TF9-propose', rang);
  await caseFacture(page).click();
  await expect(page.locator('[data-role="menu-case"] [data-role="entree-proposee"]')).toHaveText(/chantier B \(lu sur la facture\)/);
  await page.keyboard.press('Escape');
  await choisir(page, caseFacture(page), 'chantier C');
  await expect(rang.locator('[data-role="lu-sur-la-facture"]')).toHaveText('Lu sur la facture : « Chantier Les Oliviers »');
  await expect(rang.locator('[data-role="proposition-rappel"]')).toHaveText('Proposé : chantier B · Reprendre');
  await capturer(page, 'TF9-autre-choix', rang);
  await rang.locator('[data-action="reprendre-proposition"]').click();
  await expect(caseFacture(page)).toHaveText(/^\s*chantier B/);
  await expect(rang.locator('[data-role="proposition-rappel"]')).toHaveCount(0);
  expect((await affectations(page)).map((g) => [g.niveau, g.reponse, g.chantier_id])).toEqual([['facture', 'chantier', CHANTIERS[2].id], ['facture', 'chantier', CHANTIERS[1].id]]);
});
test('TF-9 « Valider les propositions (1) » pose le chantier sur toute la facture ; un seul geste, puis plus de bouton', async ({ page }) => {
  await ouvrirFiche(page, 'af2', { propositionFacture: TETE() });
  await ouvrirEtape(page);
  await etape(page).locator('[data-action="valider-propositions"]').click();
  await expect(caseFacture(page)).toHaveText(/^\s*chantier B/);
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toHaveCount(0);
  const gestes = await affectations(page);
  expect(gestes).toHaveLength(1);
  expect(gestes[0]).toMatchObject({ facture_id: 'af2', niveau: 'facture', reponse: 'chantier', chantier_id: CHANTIERS[1].id });
});
test('TF-9 nom inconnu : le texte lu est montré avec sa raison, sans proposition ; base sans 166 : rien, sans erreur', async ({ page }) => {
  await ouvrirFiche(page, 'af2', { propositionFacture: TETE({ chantier_propose_id: null, source: null, raison: 'inconnu' }) });
  await ouvrirEtape(page);
  const rang = etape(page).locator('[data-role="toute-la-facture"]');
  await expect(rang.locator('[data-role="lu-sur-la-facture"]')).toHaveText('Lu sur la facture : « Chantier Les Oliviers » (aucun chantier de ce nom)');
  await expect(etape(page).locator('[data-action="valider-propositions"], [data-style="proposee"]')).toHaveCount(0);
});
test('TF-9 base sans la migration 166 : l’étape d’avant, sans texte ni erreur', async ({ page }) => {
  await ouvrirFiche(page, 'af2');
  await ouvrirEtape(page);
  await expect(caseFacture(page)).toHaveText(/À choisir/);
  await expect(etape(page).locator('[data-role="lu-sur-la-facture"], [data-style="proposee"], [role="alert"]:visible')).toHaveCount(0);
});

// ------------------------------------------------------------------ A4 « fiche sans Rouvrir » (22/12/2026, brief FICHE-SANS-ROUVRIR, PR B1a ; dessins pages 02 à 09 validés)
// Un test par critère (FS-…), une capture de 900 px chacun. Données inventées : « Agence Nord », « Agence Sud », « ag-autre » (agence d'un autre fournisseur, refusée par la porte).
const SIRET_A = () => String(listeComplete().find((f) => f.id === 'a1').extraction?.fournisseur?.siret ?? '').replace(/\D/g, '');
const AGENCES_AB = () => [AGENCE(SIRET_A()), { ...AGENCE(SIRET_A()), id: 'ag2', nom_agence: 'Agence Sud' }, { ...AGENCE(SIRET_A()), id: 'ag-autre', nom_agence: 'Agence Ouest' }];
const avecAgence = (id = 'af5', agence = 'ag1') => factures().map((f) => (f.id === id ? { ...f, etablissement_id: agence } : f));
const boutonControles = (page) => ronds(page).locator('[data-rond="controles"]');
const carteControles = (page) => page.locator('[data-bloc="controles"]');
const caseAgence = (page) => page.locator('[data-bloc="champs"] [data-champ="agence"]');
/**
 * Les hauteurs de « Nos contrôles » et de « La facture », lues ENSEMBLE, au même instant. Le panneau de la fiche se redessine d'un bloc quand une lecture arrive après coup : une carte
 * trouvée puis remplacée avant sa mesure rend `boundingBox()` nul (deux mesures l'une après l'autre échouaient au hasard). Attend que les deux cartes soient là et affichées.
 */
const hauteursCartes = async (page) => (await page.waitForFunction(() => {
  const [carte, facture] = ['controles', 'champs'].map((b) => document.querySelector(`[data-bloc="${b}"]`)?.getBoundingClientRect());
  return carte?.height && facture?.height ? { carte: carte.y, facture: facture.y } : null;
})).jsonValue();

test('FS-1 la barre : « 1 · Contrôles » devant, puis « 2 · Bons de livraison », « 3 · Chantier »', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible(); // la barre est dessinée
  const noms = await ronds(page).locator('[data-rond]').evaluateAll((els) => els.map((e) => e.dataset.rond));
  expect(noms.slice(0, 3)).toEqual(['controles', 'bons', 'chantiers']);
  await expect(boutonControles(page)).toContainText('1 · Contrôles');
  await expect(ronds(page).locator('[data-rond="bons"]')).toContainText('2 · Bons de livraison');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantier');
  await expect(ronds(page)).not.toContainText('Catégories');
  await capturer(page, 'FS-1-barre-controles', ronds(page));
});

// Données inventées : « af1 » avec un TTC lu faux de 10 € (HT + TVA ≠ TTC) : un point à vérifier. SIREN de l'espace inventé (sinon les contrôles ne sont pas faits).
const IDENTITE_ESSAI = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const avecTotalFaux = () => factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, montant_ttc: Number(f.extraction?.montant_ttc ?? 0) + 10 } } : f));

test('FS-2 FS-3 « N à vérifier » : la carte « Nos contrôles » s’ouvre d’office s’il reste un point, sous la barre et avant « La facture » ; un second clic la range ; un lecteur peut l’ouvrir', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1', { factures: avecTotalFaux(), agences: [AGENCE('50000000500008')] }); // B1a : l'agence est proposée par le SIRET, le total reste le seul point
  const nombre = boutonControles(page).locator('[data-role="nombre-controles"]');
  await expect(nombre).toHaveAttribute('data-etat', 'points');
  await expect(nombre).toHaveText(/^\s*1 à vérifier$/); // l'icône triangle, puis le nombre
  await expect(nombre).toHaveClass(/a-verifier/);
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(carteControles(page)).toBeVisible();
  expect((await carteControles(page).boundingBox()).y).toBeLessThan((await page.locator('[data-bloc="champs"]').boundingBox()).y);
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible(); // « Contrôles » ne remplace pas le tableau des lignes
  await capturer(page, 'FS-2-controles-ouverts');
  // FS-3 : un second clic range la carte ; elle ne se rouvre pas d'office sur la même facture.
  await boutonControles(page).click();
  await expect(carteControles(page)).toHaveCount(0);
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'false');
  // Un lecteur ouvre l'étape (lire n'écrit rien).
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await boutonControles(page).click();
  await expect(carteControles(page)).toBeVisible();
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'true');
  // Ouvrir « Chantiers » range la carte (une seule étape ouverte à la fois).
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(carteControles(page)).toHaveCount(0);
  await expect(etape(page)).toBeVisible();
});

test('FS-2c tout va bien : « 0 à vérifier » en vert avec la coche, la carte reste fermée ; contrôles non faits : « – ⓘ » avec la raison', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1', { agences: [AGENCE('50000000500008')] }); // B1a : l'agence est obligatoire, ici proposée par le SIRET
  const nombre = boutonControles(page).locator('[data-role="nombre-controles"]');
  await expect(nombre).toHaveAttribute('data-etat', 'ok');
  await expect(nombre).toHaveText('0 à vérifier');
  await expect(nombre).toHaveClass(/tout-va-bien/);
  await expect(boutonControles(page).locator('.etape-coche')).toHaveCount(1);
  await expect(carteControles(page)).toHaveCount(0);
  await capturer(page, 'FS-2c-tout-va-bien', ronds(page));
  // Sans SIREN de l'espace, les contrôles ne sont pas faits : « – ⓘ » et la raison, jamais un faux « 0 ».
  await ecrireDocument('reglages_maison/identite', { ...IDENTITE_ESSAI, siren: '' });
  await page.reload();
  await expect(boutonControles(page)).toBeVisible();
  await expect(nombre).toHaveCount(0);
  const manque = ronds(page).locator('[data-role="controles-non-faits"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(1);
  await expect(manque.locator('[data-role="bulle-info"]')).toHaveText('SIREN à renseigner : Réglages > Mon espace > Identité légale');
  await capturer(page, 'FS-2c-controles-non-faits', ronds(page));
});

test('FS-2b base sans l’étape (vues absentes) : pas de barre, la carte « Nos contrôles » reste à sa place d’avant', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { vuesAbsentes: true });
  await expect(ronds(page)).toHaveCount(0);
  await expect(carteControles(page)).toBeVisible();
  const y = await hauteursCartes(page);
  expect(y.carte).toBeGreaterThan(y.facture);
});

// Relecture Fable (PR 1340) : même avec un point à vérifier, sans barre rien ne s'ouvre d'office : UNE seule carte, à sa place d'avant.
test('FS-2b avec un point à vérifier, base sans l’étape : rien ne s’ouvre d’office, une seule carte « Nos contrôles », à sa place d’avant', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1', { vuesAbsentes: true, factures: avecTotalFaux() });
  await expect(carteControles(page).locator('li.controle[data-controle="totaux"]')).toHaveAttribute('data-etat', /anomalie|alerte/);
  await expect(ronds(page)).toHaveCount(0);
  await expect(carteControles(page)).toHaveCount(1);
  const y = await hauteursCartes(page);
  expect(y.carte).toBeGreaterThan(y.facture);
});

test('FS-4 FS-7 FS-10 facture qui compte : ni étiquette d’état dans le titre, ni carte « Décision », ni « Rouvrir la facture », ni cadre « Chantier » ; « Rejetée » reste', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  await expect(page.locator('[data-role="statut"]')).toHaveCount(0);
  await expect(page.locator('[data-role="decision-prise"], [data-role="chantier-decide"], [data-action="rouvrir"]')).toHaveCount(0);
  await expect(page.locator('[data-cadre="chantier"], [data-cadre="agence"]')).toHaveCount(0);
  await expect(page.getByText('Rouvrir la facture')).toHaveCount(0);
  await capturer(page, 'FS-4-facture-qui-compte');
  await page.goto(page.url().replace('af5', 'af4'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="statut"]')).toHaveText('Rejetée');
});

test('FS-5 la case « Agence » d’une facture qui compte (liste de choix unique, 23/12/2026) : bord gris fin, l’avertissement dans la liste, choisir l’enregistre tout de suite par la porte changer_agence, « Agence changée. »', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  const laCase = caseAgence(page).locator('[data-role="case-agence"]');
  await expect(caseAgence(page)).toContainText('Agence');
  await expect(laCase).toHaveAttribute('data-style', 'ici');
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Nord');
  await laCase.click();
  await expect(caseAgence(page).locator('[data-role="avertissement-compte"]')).toHaveText(/Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés\./);
  await expect(page.getByRole('option', { name: /Agence Nord/ }).locator('[data-role="choix-actuel"]')).toHaveText('(choix actuel)');
  await capturer(page, 'FS-5-agence-en-saisie', caseAgence(page), 'center');
  await page.getByRole('option', { name: /Agence Sud/ }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Agence changée.' })).toBeVisible();
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Sud');
  const corps = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/changer_agence').map((a) => a.corps));
  expect(corps).toEqual([{ facture_id: 'af5', ancienne_agence_id: 'ag1', agence_id: 'ag2' }]);
  await capturer(page, 'FS-5-agence-changee', caseAgence(page), 'center');
});

test('FS-5b refus de la porte : la phrase sous la case, l’agence d’avant reste ; un compte qui ne change rien n’a pas de liste', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  await caseAgence(page).locator('[data-role="case-agence"]').click();
  await page.getByRole('option', { name: /Agence Ouest/ }).click();
  await expect(caseAgence(page).locator('[data-erreur="agence"]')).toHaveText('Cette agence est celle d’un autre fournisseur.');
  await capturer(page, 'FS-5b-refus-porte', caseAgence(page), 'center');
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Nord');
  await expect(caseAgence(page).locator('[data-role="case-agence"]')).toHaveCount(1);
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await boutonControles(page).click(); // un redessin de la fiche prend le rôle en compte
  await expect(caseAgence(page).locator('[data-role="case-agence"]')).toHaveCount(0);
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Nord');
});

test('FS-5c sans agence : « – ⓘ » « Aucune agence choisie pour ce fournisseur. » ; facture à traiter : la case à choisir, rien d’écrit à l’ouverture', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB() });
  const valeur = caseAgence(page).locator('.case-agence-ligne'); // liste de choix unique : le titre porte aussi l'étoile et son ⓘ (fournisseur pas reconnu)
  await expect(valeur.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await valeur.locator('[data-role="donnee-manquante"] button').click();
  await expect(page.getByText('Aucune agence choisie pour ce fournisseur.')).toBeVisible();
  await capturer(page, 'FS-5c-sans-agence', caseAgence(page), 'center');
  await page.goto(page.url().replace('af5', 'af1'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(caseAgence(page).locator('[data-role="case-agence"]')).toBeVisible();
  await expect(page.locator('[data-cadre="agence"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/changer_agence').length)).toBe(0);
});

test('FS-8 « compte depuis le … » : la date ; « ne compte pas encore » ; vue en panne ou absente : « Depuis le – ⓘ » et sa bulle', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { comptage: { af5: { comptee: true, comptee_le: '2026-12-10T09:00:00Z' }, af1: { comptee: false, comptee_le: null } } });
  await boutonControles(page).click();
  const phrase = carteControles(page).locator('[data-role="phrase-comptage"]');
  await expect(phrase).toHaveText('Cette facture compte dans les prix et les budgets depuis le 10/12/2026.');
  await capturer(page, 'FS-8-compte-depuis', carteControles(page));
  await page.goto(page.url().replace('af5', 'af1'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  if (!(await carteControles(page).isVisible())) await boutonControles(page).click();
  await expect(phrase).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets.');
});

test('FS-8b vue du comptage absente ou en panne : « Depuis le – ⓘ » et la bulle qui dit pourquoi', async ({ page }) => {
  await ouvrirFiche(page, 'af5');
  await boutonControles(page).click();
  const phrase = carteControles(page).locator('[data-role="phrase-comptage"]');
  await expect(phrase).toHaveAttribute('data-etat', 'manque');
  await phrase.locator('[data-role="donnee-manquante"] button').click();
  await expect(page.getByText('Cette information n’est pas encore installée dans la base de cette maison.')).toBeVisible();
  await capturer(page, 'FS-8b-vue-absente', carteControles(page));
  await page.evaluate(() => sessionStorage.clear());
});

// C7 (22/12/2026) : une facture SANS empreinte `lignes_lues` (ancienne facture, ou sans bons ni prix imprimés) dont chaque repère pointe une ligne lue : la rangée de l'étape « Chantiers »
// se clique comme celle du tableau « Les lignes » et pose LE MÊME cadre (même fonction d'état, examiner.js `etatReperes`). Captures seulement si CAPTURES_C7 donne un dossier.
test('C7-9 même facture sans lignes_lues : tableau « Les lignes » et étape « Chantiers » donnent la même rangée cliquable et le même cadre', async ({ page }) => {
  const sansEmpreinte = factures().map((f) => (f.id === 'af2' ? { ...f, extraction: { ...f.extraction, lignes_lues: undefined } } : f));
  const R = (n, y) => ({ ligne_id: `af2-l${n}`, nature: 'ligne', page: 1, x: '0.100000', y, largeur: '0.600000', hauteur: '0.040000' });
  await ouvrirFiche(page, 'af2', { factures: sansEmpreinte, reperes: { af2: [R(1, '0.200000'), R(2, '0.300000')] } });
  const cadres = page.locator('[data-role="colonne-pdf"] .pdf-repere');
  const position = () => cadres.first().evaluate((c) => { const b = c.closest('.pdf-page-bloc').getBoundingClientRect(); const r = c.getBoundingClientRect(); return Math.round(((r.top - b.top) / b.height) * 100) / 100; });
  await page.locator('[data-bloc="lignes"] tbody tr[data-ligne="2"]').click();
  await expect(cadres).toHaveCount(1);
  const dansLeTableau = await position();
  expect(dansLeTableau).toBe(0.3);
  await ouvrirEtape(page);
  const rangeeEtape = etape(page).locator('tr.ligne-reperable[data-ligne-id="af2-l2"]');
  await expect(rangeeEtape).toHaveCount(1);
  await rangeeEtape.click();
  await expect(cadres).toHaveCount(1);
  expect(await position()).toBe(dansLeTableau);
  await expect(page.locator('[data-role="repere-phrase"]:visible').first()).toHaveText('Ligne 2 : cadre posé sur la facture.');
  const dossier = process.env.CAPTURES_C7;
  if (dossier) {
    mkdirSync(dossier, { recursive: true });
    const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
    if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
    await attendreCalme(page, 300, 4000);
    await rangeeEtape.evaluate((el) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: 'start' }); });
    await attendreCalme(page, 200, 2000);
    await page.screenshot({ path: `${dossier}/6-etape-chantiers-meme-cadre.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
  }
});

// ------------------------------------------------------------ 220 (26/12/2026) : « Pris par » sur un bon : « Qui est-ce ? » et le chantier proposé d'après les heures (R2). Données inventées.
const [CA, CB, CC, , CE] = CHANTIERS.map((c) => c.id);
const P1 = { source: 'tiers', ref: 'p1', nom: 'Bruno Lefèvre' };
const P2 = { source: 'tiers', ref: 'p2', nom: 'Bruno Marchal' };
const P3 = { source: 'tiers', ref: 'p3', nom: 'Karim Benali' };
const bon = (numero, plus = {}) => ({ bon: numero, texte: 'PRIS PAR BRUNO', raison: 'personne_inconnue', lien_id: null, personne: null, candidats: [], chantier_propose_id: null, chantiers_du_jour: [], ...plus });
const connu = (numero, raison, plus = {}) => bon(numero, { raison, lien_id: 'lien-1', personne: P1, candidats: [P1], ...plus });
const lusDe = (numeros, texte = 'PRIS PAR BRUNO') => ({ af1: numeros.map((n) => ({ bon_numero: n, chantier_lu: texte, chantier_propose_id: null, raison: 'depot' })) });
const reponse = (bons, gens = [P1, P3]) => ({ af1: { personnes: gens, bons } });
const ligneBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const luPersonne = (page, n) => ligneBon(page, n).locator('[data-role="lu-personne"]');
const caseQui = (page, n) => ligneBon(page, n).locator('[data-role="case-qui"]');
const dits = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/dire_personne_lue').map((a) => a.corps));
const liensFaits = { af1: [] };
const ouvrirR2 = async (page, options) => { await ouvrirFiche(page, 'af1', { propositions: lusDe(['8812']), liensIa: liensFaits, ...options }); await ouvrirEtape(page); };

test('R2-1 « PRIS PAR BRUNO » jamais vu : « (une personne) », « Qui est-ce ? », chantier « À choisir » ; je valide la personne, elle est retenue et le chantier proposé', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([bon('8812', { personne: P1, candidats: [P1] })]), apresDire: reponse([connu('8812', 'personne_un_chantier', { chantier_propose_id: CA, chantiers_du_jour: [CA] })]) } });
  await expect(luPersonne(page, '8812')).toHaveText('Lu sur le bon : « PRIS PAR BRUNO » (une personne)');
  await expect(ligneBon(page, '8812')).not.toContainText('pas un chantier');
  await expect(ligneBon(page, '8812')).not.toContainText('rien de lu');
  await expect(ligneBon(page, '8812').locator('[data-role="rangee-qui"] .etape-rangee-nom')).toHaveText('Qui est-ce ?');
  await expect(caseBon(page, '8812')).toContainText('À choisir');
  await expect(caseQui(page, '8812')).toContainText('Bruno Lefèvre');
  await expect(caseQui(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await expect(ligneBon(page, '8812').locator('[data-role="personne-unique"]')).toContainText('une seule personne de l’équipe');
  await capturer(page, 'R2-1-qui-est-ce', etape(page));
  await ligneBon(page, '8812').locator('[data-role="rangee-qui"] [data-action="valider-case"]').click();
  await expect(caseQui(page, '8812')).toHaveCount(0);
  expect(await dits(page)).toEqual([{ facture_id: 'af1', endroit: 'bon:8812', source: 'tiers', ref: 'p1', lien_vu: null }]);
  await expect(luPersonne(page, '8812')).toContainText('(une personne : Bruno Lefèvre) · ce n’est pas lui');
});

test('R2-2 deux Bruno : rien de choisi, les deux en tête de la liste ; la recherche sans résultat le dit', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([bon('8812', { candidats: [P1, P2] })], [P3, P1, P2]) } });
  await expect(caseQui(page, '8812')).toContainText('À choisir');
  await caseQui(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.getByRole('option')).toHaveText(['Bruno Lefèvre', 'Bruno Marchal', 'Karim Benali']);
  await expect(menu.locator('[data-role="fin-candidats"]')).toHaveCount(1);
  await menu.locator('[data-role="chercher-personne"]').fill('zzz');
  await expect(menu).toContainText('Aucun résultat');
});

test('R2-4 un seul chantier ce jour-là : proposé avec la phrase jaune, compris par « Valider les propositions » ; « ce n’est pas lui » rouvre « Qui est-ce ? »', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([connu('8812', 'personne_un_chantier', { chantier_propose_id: CA, chantiers_du_jour: [CA] })]) } });
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await expect(caseBon(page, '8812')).toContainText('chantier A');
  await expect(ligneBon(page, '8812').locator('[data-role="raison-personne"]')).toHaveText('Bruno Lefèvre a des heures sur ce chantier le 02/12/2026.');
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toContainText('(1)');
  await capturer(page, 'R2-4-un-chantier', etape(page));
  await luPersonne(page, '8812').locator('[data-action="pas-lui"]').click();
  await expect(page.locator('[data-role="menu-case"] [data-role="entree-personne"]')).toHaveCount(2);
  await page.locator('[data-role="menu-case"]').getByRole('option', { name: 'Karim Benali' }).click();
  expect(await dits(page)).toEqual([{ facture_id: 'af1', endroit: 'bon:8812', source: 'tiers', ref: 'p3', lien_vu: 'lien-1' }]);
});

test('R2-6 deux chantiers : rien de choisi, les deux en haut sous leur titre, le plus d’heures d’abord ; aucun nombre (R2-12) ; un terminé reste barré (R2-8)', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([connu('8812', 'personne_plusieurs', { chantiers_du_jour: [CC, CB, CE] })]) } });
  await expect(caseBon(page, '8812')).toContainText('À choisir');
  await caseBon(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-role="titre-du-jour"]')).toHaveText('Bruno Lefèvre a des heures ici le 02/12/2026');
  await expect(menu.getByRole('option')).toHaveText(['chantier C le plus d’heures', 'chantier B', 'Comme la facture (à choisir)', 'Aucun chantier', 'Stock', 'chantier A', 'chantier D', 'chantier E terminé']);
  await expect(menu.locator('[data-role="titre-tous"]')).toHaveText('Tous les chantiers');
  await expect(menu).not.toContainText('€');
  await expect(menu).not.toContainText(/\d\s?h\b/);
  await expect(ligneBon(page, '8812').locator('[data-role="rangee-ou"]')).not.toContainText('€');
  await capturer(page, 'R2-6-plusieurs', ligneBon(page, '8812'), 'start');
});

test('R2-7 R2-13 R2-18 aucune proposition : chaque raison a sa phrase en petit gris, case « À choisir », pas de coche', async ({ page }) => {
  const cas = [
    ['8812', 'personne_sans_heure', 'aucune heure le 02/12/2026'],
    ['8813', 'personne_chantier_ferme', 'son chantier de ce jour-là est terminé'],
    ['8817', 'personne_sans_heures_connues', 'pas d’heures connues pour cette personne'],
    ['8820', 'personne_heures_pas_copiees', 'heures pas encore copiées pour ce jour'],
    ['8824', 'personne_chantier_non_relie', 'un de ses chantiers de ce jour-là n’est pas relié'],
  ];
  await ouvrirR2(page, { propositions: lusDe(cas.map((c) => c[0])), personnes: { lu: reponse(cas.map(([n, r]) => connu(n, r))) } });
  for (const [n, , phrase] of cas) {
    await expect(luPersonne(page, n)).toHaveText(`Lu sur le bon : « PRIS PAR BRUNO » (une personne : Bruno Lefèvre, ${phrase}) · ce n’est pas lui`);
    await expect(caseBon(page, n)).toContainText('À choisir');
    await expect(ligneBon(page, n).locator('[data-action="valider-case"]')).toHaveCount(0);
  }
  await capturer(page, 'R2-7-raisons', etape(page));
});

test('R2-7b bon sans date et facture sans bon : « pas de date de bon : aucun chantier proposé », « Qui est-ce ? » reste', async ({ page }) => {
  const tete = bon(null, { raison: 'personne_sans_date', personne: P1, candidats: [P1] });
  await ouvrirFiche(page, 'af2', { propositions: { af2: [] }, propositionFacture: { af2: { chantier_lu: 'PRIS PAR BRUNO', chantier_propose_id: null, raison: 'depot' } }, personnes: { lu: { af2: { personnes: [P1], bons: [], facture: tete } } } });
  await ouvrirEtape(page);
  const rang = etape(page).locator('[data-role="toute-la-facture"]');
  await expect(rang.locator('[data-role="lu-personne"]')).toHaveText('Lu sur la facture : « PRIS PAR BRUNO » (une personne, pas de date de bon : aucun chantier proposé)');
  await expect(rang.locator('[data-role="case-qui"]')).toContainText('Bruno Lefèvre');
  await expect(caseFacture(page)).toContainText('À choisir');
});

const ecranDAvant = async (page) => {
  await expect(ligneBon(page, '8812')).toContainText('(pas un chantier)');
  await expect(etape(page).locator('[data-role="case-qui"], [data-role="lu-personne"], [data-role="personnes-illisibles"]')).toHaveCount(0);
  await expect(etape(page)).not.toContainText('une personne');
  await expect(etape(page)).not.toContainText('Qui est-ce');
  await expect(etape(page)).not.toContainText('Bruno Lefèvre');
};
for (const [cas, personnes] of [['compte sans « Chantier » (403)', { reserve: true }], ['base ou porte sans 220 (404)', null], ['réponse vide (module éteint)', { lu: {} }],
  ['aucune personne dans les heures', { lu: { af1: { personnes: [], bons: [] } } }]]) {
  test(`R2-14 ${cas} : écran d’aujourd’hui, « (pas un chantier) », aucune case « Qui est-ce ? »`, async ({ page }) => {
    await ouvrirR2(page, { personnes });
    await ecranDAvant(page);
  });
}

test('R2-17 mot seul, les quatre lignes : chantier seul, personne seule, les deux (avec ou sans heures), aucun', async ({ page }) => {
  const rang = (n, chantier) => ({ bon_numero: n, chantier_lu: 'BRUNO', chantier_propose_id: chantier, raison: chantier ? null : 'depot' });
  const propositions = { af1: [rang('8812', CB), rang('8813', null), rang('8817', CB), rang('8820', CB), rang('8824', null)] };
  const seul = (n, plus) => connu(n, 'personne_un_chantier', { texte: 'BRUNO', ...plus });
  await ouvrirR2(page, { propositions, personnes: { lu: reponse([seul('8813', { chantier_propose_id: CA, chantiers_du_jour: [CA] }), seul('8817', { chantier_propose_id: CB, chantiers_du_jour: [CB] }),
    bon('8820', { texte: 'BRUNO', raison: 'personne_plusieurs', personne: P1, candidats: [P1], chantiers_du_jour: [CA] })]) } });
  // chantier oui, personne non : comme aujourd'hui.
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await expect(caseBon(page, '8812')).toContainText('chantier B');
  await expect(luPersonne(page, '8812')).toHaveCount(0);
  await expect(caseQui(page, '8812')).toHaveCount(0);
  // chantier non, personne oui : le chantier d'après les heures.
  await expect(caseBon(page, '8813')).toContainText('chantier A');
  await expect(luPersonne(page, '8813')).toContainText('une personne : Bruno Lefèvre');
  // les deux, la personne y avait des heures : proposé.
  await expect(caseBon(page, '8817')).toHaveAttribute('data-style', 'proposee');
  await expect(caseBon(page, '8817')).toContainText('chantier B');
  // les deux, pas d'heures sur ce chantier : rien de choisi, le chantier et « Qui est-ce ? » montrés.
  await expect(caseBon(page, '8820')).toContainText('À choisir');
  await expect(ligneBon(page, '8820').locator('[data-role="proposition-rappel"]')).toContainText('chantier B');
  await expect(caseQui(page, '8820')).toContainText('Bruno Lefèvre');
  // aucun des deux : comme aujourd'hui.
  await expect(caseBon(page, '8824')).toContainText('À choisir');
  await expect(caseQui(page, '8824')).toHaveCount(0);
  await expect(luPersonne(page, '8824')).toHaveCount(0);
});

test('R2-E lecture des personnes en panne : « – ⓘ », l’étape marche ; un refus de « Qui est-ce ? » est dit sous la case ; « sans IA » : le texte seul, l’étoile reste', async ({ page }) => {
  await ouvrirR2(page, { personnes: { panne: true } });
  await expect(etape(page).locator('[data-role="personnes-illisibles"]')).toContainText('–');
  await choisir(page, caseBon(page, '8812'), 'chantier A');
  await expect(caseBon(page, '8812')).toContainText('chantier A');
});

test('R2-E un refus de la porte sur « Qui est-ce ? » est dit sous la case, rien ne change', async ({ page }) => {
  await ouvrirR2(page, { personnes: { refus: 'Ce lien vient de changer. Recharge la page.', lu: reponse([bon('8812', { personne: P1, candidats: [P1] })]) } });
  await ligneBon(page, '8812').locator('[data-role="rangee-qui"] [data-action="valider-case"]').click();
  await expect(ligneBon(page, '8812').locator('[data-role="erreur-personne"]')).toHaveText('Ce lien vient de changer. Recharge la page.');
  await expect(caseQui(page, '8812')).toContainText('Bruno Lefèvre');
});

test('R2-9 lien « ne pas utiliser l’IA » : le texte seul, ni proposition ni « Qui est-ce ? » ; « automatique » est grisé', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([connu('8812', 'sans_ia', { personne: null })]) } });
  await expect(luPersonne(page, '8812')).toHaveText('Lu sur le bon : « PRIS PAR BRUNO »');
  await expect(caseQui(page, '8812')).toHaveCount(0);
  await expect(caseBon(page, '8812')).toContainText('À choisir');
  await ligneBon(page, '8812').locator('[data-role="rangee-ou"] [data-action="regler-ia"]').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-mode="auto"]')).toBeDisabled();
  await expect(menu.locator('[data-mode="auto"]')).toContainText('Pas encore');
  await capturer(page, 'R2-9-etoile', ligneBon(page, '8812'), 'start');
});

test('R2-12 aucun nombre d’heures, ni « h », ni « € » dans le bloc du bon et dans la liste, même avec 7,5 h et 3 h dans les données d’essai', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([connu('8812', 'personne_plusieurs', { chantiers_du_jour: [CC, CB], heures: { [CC]: 7.5, [CB]: 3 } })]) } });
  const sansNombre = async (cible) => {
    const texte = (await cible.innerText()).replace(/\d{2}\/\d{2}(\/\d{4})?/g, '').replace('8812', '');
    expect(texte).not.toMatch(/7[.,]5|\b3\b|\d\s?h\b|€/);
  };
  await sansNombre(ligneBon(page, '8812'));
  await caseBon(page, '8812').click();
  await sansNombre(page.locator('[data-role="menu-case"]'));
});

test('R2-E « sans IA » avec un refus possible : le texte seul, aucune personne nommée, l’étoile du lien reste', async ({ page }) => {
  await ouvrirR2(page, { personnes: { refus: 'Refusé.', lu: reponse([connu('8812', 'sans_ia', { personne: null })]) } });
  await expect(luPersonne(page, '8812')).toHaveText('Lu sur le bon : « PRIS PAR BRUNO »');
  await expect(ligneBon(page, '8812').locator('[data-role="rangee-ou"] [data-action="regler-ia"]')).toHaveCount(1);
  await expect(caseQui(page, '8812')).toHaveCount(0);
});

test('R2-E « ce n’est pas lui » refermé sans choisir : « annuler » revient au lien ; une seule étoile pour le lien', async ({ page }) => {
  await ouvrirR2(page, { personnes: { lu: reponse([connu('8812', 'personne_un_chantier', { chantier_propose_id: CA, chantiers_du_jour: [CA] })]) } });
  await luPersonne(page, '8812').locator('[data-action="pas-lui"]').click();
  await expect(page.locator('[data-role="menu-case"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(caseQui(page, '8812')).toHaveCount(1);
  await expect(ligneBon(page, '8812').locator('[data-role="rangee-qui"] [data-action="regler-ia"]')).toHaveCount(0);
  await expect(ligneBon(page, '8812').locator('[data-role="rangee-ou"] [data-action="regler-ia"]')).toHaveCount(1);
  await luPersonne(page, '8812').locator('[data-action="annuler-pas-lui"]').click();
  await expect(caseQui(page, '8812')).toHaveCount(0);
  await expect(luPersonne(page, '8812').locator('[data-action="pas-lui"]')).toHaveCount(1);
  expect(await dits(page)).toEqual([]);
});

test('R2-E compte lecteur : il lit, sans coche, ni « ce n’est pas lui », ni case à ouvrir', async ({ page }) => {
  await ouvrirR2(page, { propositions: lusDe(['8812', '8813']), personnes: { lu: reponse([connu('8812', 'personne_un_chantier', { chantier_propose_id: CA, chantiers_du_jour: [CA] }), bon('8813', { personne: P1, candidats: [P1] })]) } });
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await ligneBon(page, '8817').locator('[data-role="detailler"]').click();
  await expect(luPersonne(page, '8812')).toContainText('Bruno Lefèvre');
  await expect(etape(page).locator('[data-action="pas-lui"], [data-action="valider-case"], [data-action="valider-propositions"]')).toHaveCount(0);
  await expect(caseQui(page, '8813')).toBeDisabled();
});

test('R2-E facture rejetée : aucun geste sur la personne', async ({ page }) => {
  await ouvrirFiche(page, 'af4', { propositions: { af4: lusDe(['8812']).af1 }, liensIa: { af4: [] }, personnes: { lu: { af4: reponse([bon('8812', { personne: P1, candidats: [P1] })]).af1 } } });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="lu-personne"]').first()).toBeVisible();
  await expect(etape(page).locator('[data-action="pas-lui"], [data-action="valider-case"], [data-action="valider-propositions"]')).toHaveCount(0);
  await expect(etape(page).locator('[data-role="case-qui"]').first()).toBeDisabled();
});
