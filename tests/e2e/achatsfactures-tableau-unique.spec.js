// 27/12/2026, décision du propriétaire : « la facture doit avoir la même tête partout, comme dans le PDF ». UN seul tableau « Les lignes » (le gabarit de la fiche : examiner.js, blocLignes), le même à
// toutes les étapes ; chaque étape n'y ajoute que sa case. Un test par critère de la spec « Un seul tableau Les lignes » (le nom commence par son numéro, TU-1 à TU-14 ; le critère 15, « les tests
// existants passent, adaptés », ce sont les fichiers achatsfactures-etape-chantier, -affectation, -comptes, -categories-memoire, defilement-garde). L'étape « Bons de livraison » passe au gabarit dans
// la PR suivante (critères 16 à 27). Aucun réseau réel (_faux-affectation.js), données inventées (dépôt public). Ordinateur seulement.
import { test, expect, attendreCalme } from './outils.js';
import { A, B, ouvrirFiche, ronds, etape, caseFacture, caseBon, quoiBon, ouvrirEtape, choisir, affectations, suitLeDessus, ligneDuPdf, casesDeLigne, LIGNES, lignesDe, factures } from './_faux-affectation.js';
import { COMPTES, MATIERES, PETIT, LOCATIONS } from './_faux-comptes.js';

const DOSSIER = process.env.CAPTURES_TU; // captures seulement si un dossier est donné (jamais commitées)
const gabarit = (page) => page.locator('[data-gabarit="lignes"]');
const comptes = (page) => page.locator('[data-bloc="etape-comptes"]');
const compteLigne = (page, n) => comptes(page).locator(`[data-role="compte-ligne"][data-endroit="ligne:af1-l${n}"]`);
const menu = (page) => page.locator('[data-role="menu-case"]');
const deplier = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="detailler"]`);
const COMPTES_AF1 = { comptes: COMPTES, facture: { categorie: 'materiaux', habituel: MATIERES },
  lignes: { ...Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, { categorie: 'materiaux' }])), 8: { categorie: 'locations', raison: 'plusieurs' }, 9: { categorie: 'fournitures', lien: { compte_id: PETIT, validations_de_suite: 2 } } } };
const posee = (o) => ({ facture_id: 'af1', question: 'ou', bon_numero: null, ligne_id: null, ligne_position: null, chantier_id: null, parts: null, origine: 'personne', cree_par: 'personne@exemple.test', ...o });
const envoisComptes = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/affecter_compte').map((a) => a.corps));
const ouvrirComptes = async (page) => { await ronds(page).locator('[data-rond="comptes"]').click(); await expect(comptes(page)).toBeVisible(); };
async function ouvrir(page, id = 'af1', o = {}) {
  await ouvrirFiche(page, id, { agencesPosees: true, comptes: COMPTES_AF1, ...o });
  await page.setViewportSize({ width: 1400, height: 900 });
}
async function capturer(page, nom) {
  if (!DOSSIER) return;
  await attendreCalme(page, 300, 4000);
  await gabarit(page).screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' });
}
/** Ce que le tableau montre du PDF : ses titres de colonnes, ses titres de bons, et chaque ligne (réf., désignation, quantité, total HT), dans l'ordre. */
const tableau = (page) => gabarit(page).locator('table.tableau-lignes').evaluate((t) => {
  const texte = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return {
    colonnes: [...t.querySelectorAll('thead th')].map(texte),
    bons: [...t.querySelectorAll('tr.ligne-bon')].map((r) => texte(r.querySelector('[data-role="titre-bon"]') ?? r.querySelector('th'))),
    lignes: [...t.querySelectorAll('tbody tr[data-ligne]')].map((r) => ['Réf.', 'Désignation', 'Qté', 'Total HT'].map((c) => texte(r.querySelector(`td[data-libelle="${c}"]`)))),
    ordre: [...t.querySelectorAll('tbody tr.ligne-bon, tbody tr[data-ligne]')].map((r) => (r.dataset.ligne ? `ligne ${r.dataset.ligne}` : 'bon')),
  };
});

test('TU-1 TU-2 le même tableau partout : mêmes titres de colonnes, mêmes lignes dans le même ordre, mêmes titres de bons, à « Contrôles », à « Chantier », à « Comptes » et sans étape', async ({ page }) => {
  await ouvrir(page);
  const controles = await tableau(page); // « Contrôles » est ouverte à l'arrivée
  expect(controles.colonnes.join(' ')).toMatch(/Désignation/);
  expect(controles.lignes).toHaveLength(13);
  expect(controles.bons).toHaveLength(6); // 5 bons et « Autres lignes »
  expect(controles.bons[0]).toMatch(/^BL n° 8812/);
  await capturer(page, '1-controles');
  await ouvrirEtape(page);
  expect(await tableau(page)).toEqual(controles);
  await expect(page.locator('table.tableau-lignes')).toHaveCount(1); // un seul tableau : l'étape ne dessine plus le sien
  await capturer(page, '3-chantier');
  await ouvrirComptes(page);
  expect(await tableau(page)).toEqual(controles);
  await capturer(page, '4-comptes');
  await ronds(page).locator('[data-rond="comptes"]').click(); // l'étape se referme : aucune étape ouverte
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  expect(await tableau(page)).toEqual(controles);
});

test('TU-3 étape « Chantier » : la case « Chantier » d’un bon est sur la ligne du bon, à droite ; la case « Catégorie » dessous', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  const [rang, titre, chantier, categorie] = await Promise.all([etape(page).locator('tr[data-bon="8812"]'), etape(page).locator('tr[data-bon="8812"] [data-role="titre-bon"]'), caseBon(page, '8812'), quoiBon(page, '8812')].map((l) => l.boundingBox()));
  expect(chantier.y).toBeGreaterThanOrEqual(rang.y);
  expect(categorie.y + categorie.height).toBeLessThanOrEqual(rang.y + rang.height + 1); // les deux cases sont DANS la ligne du bon
  expect(Math.abs(chantier.y - titre.y)).toBeLessThan(12); // la case « Chantier » à la hauteur du titre « BL n° … »
  expect(chantier.x).toBeGreaterThan(titre.x + titre.width); // à droite
  expect(categorie.y).toBeGreaterThanOrEqual(chantier.y + chantier.height);
  expect(Math.abs(categorie.x - chantier.x)).toBeLessThan(1);
  await expect(etape(page).locator('tr[data-bon="8812"] .etape-rangee-nom')).toHaveText(['Chantier', 'Catégorie']);
});

test('TU-4 une ligne qui suit son bon n’a aucune case ; un clic dessus montre ses deux cases ET pose le cadre sur le PDF ; un second clic les cache', async ({ page }) => {
  const REPERE = { ligne_id: 'af1-l4', nature: 'ligne', page: 1, x: '0.100000', y: '0.300000', largeur: '0.600000', hauteur: '0.040000' };
  await ouvrir(page, 'af1', { reperes: { af1: [REPERE] } });
  await ouvrirEtape(page);
  await suitLeDessus(page, 'af1-l4');
  await expect(etape(page).locator('tr[data-role="rang-etape"]')).toHaveCount(0);
  await ligneDuPdf(page, 'af1-l4').locator('td[data-libelle="Désignation"]').click();
  await expect(casesDeLigne(page, 'af1-l4').locator('[data-role="case-ou"], [data-role="case-quoi"]')).toHaveCount(2);
  await expect(etape(page).locator('tr[data-role="rang-etape"]')).toHaveCount(1); // cette ligne seulement
  await expect(ligneDuPdf(page, 'af1-l4')).toHaveClass(/repere-actif/);
  const cadres = page.locator('[data-role="colonne-pdf"] .pdf-repere');
  await expect(cadres).toHaveCount(1);
  await expect(cadres).toHaveAttribute('data-role-repere', 'ligne');
  await capturer(page, '3-chantier-ligne-cliquee');
  // La case de la ligne marche : un clic dedans ne la referme pas.
  await choisir(page, casesDeLigne(page, 'af1-l4').locator('[data-role="case-ou"]'), 'chantier B');
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l4', reponse: 'chantier', chantier_id: B });
  await expect(casesDeLigne(page, 'af1-l4').locator('[data-role="case-ou"]')).toContainText('chantier B');
  // Une autre ligne, puis un second clic sur elle : ses cases se cachent (elle suit toujours son bon).
  await ligneDuPdf(page, 'af1-l6').locator('td[data-libelle="Désignation"]').click();
  await expect(casesDeLigne(page, 'af1-l6')).toHaveCount(1);
  await ligneDuPdf(page, 'af1-l6').locator('td[data-libelle="Désignation"]').click();
  await suitLeDessus(page, 'af1-l6');
});

test('TU-5 une ligne qui a son propre chantier montre sa case sans clic, bon replié', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l8', ligne_position: 8, ordre: 3, reponse: 'chantier', chantier_id: A })] });
  await ouvrirEtape(page);
  await expect(deplier(page, '8820')).toHaveAttribute('aria-expanded', 'false');
  await expect(casesDeLigne(page, 'af1-l8').locator('[data-role="case-ou"]')).toContainText('chantier A');
  await expect(casesDeLigne(page, 'af1-l8').locator('[data-role="chantier-propre"]')).toHaveText('chantier propre à cette ligne');
  await suitLeDessus(page, 'af1-l9');
  // Sa case est juste sous SA ligne.
  const [ligne, cases] = [await ligneDuPdf(page, 'af1-l8').boundingBox(), await casesDeLigne(page, 'af1-l8').boundingBox()];
  expect(Math.abs(cases.y - (ligne.y + ligne.height))).toBeLessThan(2);
});

test('TU-6 le bouton d’un bon s’écrit « Déplier » fermé et « Replier » ouvert, avec une flèche ; il montre les cases des lignes de CE bon seulement ; « Replier » ne perd aucun choix', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(deplier(page, '8812')).toHaveText('Déplier ▾');
  await expect(etape(page).locator('[data-role="detailler"]').filter({ hasText: '…' })).toHaveCount(0); // plus aucun bouton « … »
  await deplier(page, '8812').click();
  await expect(deplier(page, '8812')).toHaveText('Replier ▴');
  await expect(deplier(page, '8813')).toHaveText('Déplier ▾');
  for (const id of ['af1-l1', 'af1-l2', 'af1-l3']) await expect(casesDeLigne(page, id).locator('[data-role="case-ou"], [data-role="case-quoi"]')).toHaveCount(2);
  await expect(etape(page).locator('tr[data-role="rang-etape"]')).toHaveCount(3);
  await capturer(page, '3-chantier-deplie');
  await choisir(page, casesDeLigne(page, 'af1-l2').locator('[data-role="case-ou"]'), 'chantier B');
  await deplier(page, '8812').click();
  await expect(deplier(page, '8812')).toHaveText('Déplier ▾');
  await expect(casesDeLigne(page, 'af1-l2').locator('[data-role="case-ou"]')).toContainText('chantier B'); // le choix reste, et se voit
  await suitLeDessus(page, 'af1-l1');
  expect(await affectations(page)).toHaveLength(1);
});

test('TU-7 facture sans bon : « Déplier » est sur « Toute la facture » ; le tableau n’a aucune ligne de titre de plus qu’à l’étape « Contrôles »', async ({ page }) => {
  await ouvrir(page, 'af2', { comptes: null });
  const controles = await tableau(page);
  expect(controles.bons).toEqual([]);
  await ouvrirEtape(page);
  expect(await tableau(page)).toEqual(controles);
  const bouton = etape(page).locator('[data-role="toute-la-facture"] [data-role="detailler"]');
  await expect(bouton).toHaveText('Déplier ▾');
  await expect(etape(page).locator('[data-role="detailler"]')).toHaveCount(1);
  await bouton.click();
  await expect(bouton).toHaveText('Replier ▴');
  await expect(etape(page).locator('tr[data-role="rang-etape"]')).toHaveCount(controles.lignes.length);
  await capturer(page, '3-chantier-sans-bon');
});

test('TU-8 mêmes gestes qu’avant : un chantier sur un bon, sur une ligne, une proposition validée, « Valider les propositions (n) » envoient les mêmes corps', async ({ page }) => {
  const PROPOSES = { af1: [{ bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: A, source: 'nom' }, { bon_numero: '8813', chantier_lu: 'CHANTIER B', chantier_propose_id: B, source: 'nom' }] };
  await ouvrir(page, 'af1', { propositions: PROPOSES });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-action="valider-propositions"]')).toHaveText('✓ Valider les propositions (2)');
  await etape(page).locator('tr[data-bon="8812"] [data-action="valider-case"]').click();
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'ici');
  await choisir(page, caseBon(page, '8817'), 'Stock');
  await ligneDuPdf(page, 'af1-l8').locator('td[data-libelle="Désignation"]').click();
  await choisir(page, casesDeLigne(page, 'af1-l8').locator('[data-role="case-ou"]'), 'chantier A');
  await etape(page).locator('[data-action="valider-propositions"]').click();
  await expect(caseBon(page, '8813')).toHaveAttribute('data-style', 'ici');
  const gestes = (await affectations(page)).map((g) => [g.question, g.niveau, g.bon_numero ?? g.ligne_id ?? null, g.reponse, g.chantier_id ?? null]);
  expect(gestes).toEqual([['ou', 'bon', '8812', 'chantier', A], ['ou', 'bon', '8817', 'stock', null], ['ou', 'ligne', 'af1-l8', 'chantier', A], ['ou', 'bon', '8813', 'chantier', B]]);
});

test('TU-9 « Reste : … » descend à la case à faire et la surligne ; pour une ligne, sa case se montre sous elle', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 3, reponse: 'chantier', chantier_id: A })] });
  await ouvrirEtape(page);
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(etape(page).locator('.etape-surligne').first()).toBeVisible();
  await expect(etape(page).locator('.etape-surligne-case').first()).toBeInViewport();
});

test('TU-10 le crayon de correction est à l’étape « Chantier » et à l’étape « Comptes » comme à l’étape « Contrôles », sur les mêmes lignes', async ({ page }) => {
  await ouvrir(page);
  const crayons = () => gabarit(page).locator('table.tableau-lignes tbody tr[data-ligne] td.corr-cellule > *').count();
  await expect(gabarit(page).locator('table.tableau-lignes tbody tr[data-ligne] td.corr-cellule [data-ligne-corrigee]').first()).toBeVisible();
  const n = await crayons();
  expect(n).toBeGreaterThan(0);
  await ouvrirEtape(page);
  expect(await crayons()).toBe(n);
  await ouvrirComptes(page);
  expect(await crayons()).toBe(n);
});

test('TU-11 compte lecteur et facture rejetée : tout se lit dans le même tableau, aucune case ne s’ouvre', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [posee({ niveau: 'bon', bon_numero: '8812', ordre: 3, reponse: 'chantier', chantier_id: A })] });
  await ouvrirEtape(page);
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await deplier(page, '8812').click(); // un redessin : le compte est lecteur
  await expect(caseBon(page, '8812')).toContainText('chantier A');
  await expect(caseBon(page, '8812')).toBeDisabled();
  await expect(caseFacture(page)).toBeDisabled();
  await expect(casesDeLigne(page, 'af1-l1').locator('[data-role="case-ou"]')).toBeDisabled();
  await expect(etape(page).locator('[data-action="valider-propositions"], [data-action="valider-case"]')).toHaveCount(0);
  expect((await tableau(page)).lignes).toHaveLength(13);
  // Facture rejetée.
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'editeur' }); });
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af4'; });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await ouvrirEtape(page);
  await expect(caseFacture(page)).toBeDisabled();
  await expect(etape(page).locator('[data-role="affectation-bloquee"]')).toBeVisible();
});

// La mémoire d'étape (« l'écran tel que quitté ») vit dans les onglets de travail : son test est dans achatsfactures-pdf-onglets.spec.js (l'étape « Chantiers » retrouvée ouverte), complété le 27/12 :
// l'étape retrouvée montre le tableau unique.
test('TU-12 « Déplier » ne fait pas sauter la page (la mémoire d’étape : achatsfactures-pdf-onglets, « l’écran tel que quitté »)', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(etape(page).locator('table.tableau-lignes tbody tr[data-ligne]')).toHaveCount(13);
  const bouton = deplier(page, '8820');
  await bouton.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await attendreCalme(page, 200, 3000);
  const avant = await page.evaluate(() => Math.round(window.scrollY));
  const b = await bouton.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(bouton).toHaveText('Replier ▴');
  await attendreCalme(page, 300, 4000);
  expect(Math.abs(await page.evaluate(() => Math.round(window.scrollY)) - avant)).toBeLessThanOrEqual(2);
});

test('TU-13 étape « Comptes » : « Compte de la facture » au-dessus du tableau avec sa case ; le compte proposé d’une ligne sous cette ligne, avec sa coche ; une ligne qui suit n’a pas de case avant un clic ou « Déplier »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirComptes(page);
  const facture = comptes(page).locator('[data-role="compte-facture"]');
  await expect(facture).toContainText('Compte de la facture');
  await expect(facture.locator('[data-role="case-compte"]')).toContainText('601000');
  const [carte, table] = [await facture.boundingBox(), await comptes(page).locator('table.tableau-lignes').boundingBox()];
  expect(carte.y + carte.height).toBeLessThanOrEqual(table.y + 1);
  // Plus de bloc « Une ligne, seulement si elle diffère » : la désignation et le montant ne sont écrits qu'une fois, sur la ligne du tableau.
  await expect(comptes(page)).not.toContainText('Une ligne, seulement si elle diffère');
  await expect(comptes(page).locator('[data-role="compte-ligne"]')).toHaveCount(2); // la 8 (à choisir) et la 9 (proposée) ; les 11 autres suivent
  await expect(compteLigne(page, 9).locator('[data-role="case-compte"]')).toContainText('606300');
  await expect(compteLigne(page, 9).locator('[data-action="valider-case"]')).toHaveCount(1);
  const [ligne9, sous9] = [await comptes(page).locator('tr[data-ligne="9"]').boundingBox(), await comptes(page).locator('tr[data-role="rang-etape"][data-compte-endroit="ligne:af1-l9"]').boundingBox()];
  expect(Math.abs(sous9.y - (ligne9.y + ligne9.height))).toBeLessThan(2);
  await expect(compteLigne(page, 1)).toHaveCount(0);
  await comptes(page).locator('tr[data-ligne="1"] td[data-libelle="Désignation"]').click();
  await expect(compteLigne(page, 1)).toHaveAttribute('data-etat', 'herite');
  await expect(compteLigne(page, 2)).toHaveCount(0);
  const bouton = comptes(page).locator('[data-role="detailler"]');
  await expect(bouton).toHaveText('Déplier ▾');
  await bouton.click();
  await expect(bouton).toHaveText('Replier ▴');
  await expect(comptes(page).locator('[data-role="compte-ligne"]')).toHaveCount(13);
  await capturer(page, '4-comptes-deplie');
  await expect(comptes(page).locator('[data-role="legende-comptes"]')).toBeVisible();
});

test('TU-14 étape « Comptes », mêmes gestes qu’avant : un compte pour la facture, pour une ligne, « Comme toute la facture », la coche d’une proposition, « Valider les propositions (n) »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirComptes(page);
  await compteLigne(page, 9).locator('[data-action="valider-case"]').click();
  await expect(compteLigne(page, 9)).toHaveAttribute('data-etat', 'valide');
  await compteLigne(page, 8).locator('[data-role="case-compte"]').click();
  await menu(page).getByRole('option', { name: '613500 · Locations' }).click();
  await expect(compteLigne(page, 8)).toHaveAttribute('data-etat', 'valide');
  await comptes(page).locator('[data-action="valider-comptes"]').click();
  await expect(comptes(page).locator('[data-role="compte-facture"]')).toContainText('choisi par toi');
  await compteLigne(page, 9).locator('[data-role="case-compte"]').click();
  await menu(page).getByRole('option', { name: 'Comme toute la facture' }).click();
  await expect(compteLigne(page, 9)).toHaveCount(0); // elle suit de nouveau : plus rien sous elle
  expect((await envoisComptes(page)).map((x) => [x.niveau, x.ligne_id, x.reponse, x.compte_id])).toEqual([
    ['ligne', 'af1-l9', 'compte', PETIT], ['ligne', 'af1-l8', 'compte', LOCATIONS], ['facture', null, 'compte', MATIERES], ['ligne', 'af1-l9', 'comme_au_dessus', null]]);
});

test('TU-28 une ligne ajoutée à la main après le dernier bon : le titre « Autres lignes » est au-dessus d’elle à « Contrôles » comme à « Chantier », avec « Déplier » à l’étape « Chantier »', async ({ page }) => {
  // 12 lignes lues, toutes sous un bon ; la 13e est ajoutée à la main (elle n'est sur aucun bon).
  const lignes = [...lignesDe('af1', 12), { ...lignesDe('af1', 13)[12], designation: 'Ligne ajoutée', ajoutee_a_la_main: true }];
  const fs = factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, lignes_lues: Array(12).fill(100) } } : f));
  await ouvrir(page, 'af1', { lignes: { ...LIGNES, af1: lignes }, factures: fs });
  const controles = await tableau(page);
  expect(controles.bons).toHaveLength(6);
  expect(controles.bons.at(-1)).toBe('Autres lignes');
  expect(controles.ordre.slice(-2)).toEqual(['bon', 'ligne 13']);
  await ouvrirEtape(page);
  expect(await tableau(page)).toEqual(controles);
  const autres = etape(page).locator('tr.ligne-bon[data-groupe="autres"]');
  await expect(autres.locator('[data-role="titre-bon"]')).toHaveText('Autres lignes');
  await expect(autres.locator('[data-role="detailler"]')).toHaveText('Déplier ▾');
  await autres.locator('[data-role="detailler"]').click();
  await expect(casesDeLigne(page, 'af1-l13').locator('[data-role="case-ou"], [data-role="case-quoi"]')).toHaveCount(2);
  await capturer(page, '9-autres-lignes-a-la-main');
});

test('TU-31 au clavier : Entrée puis Espace sur une ligne en étape « Chantier » montrent puis cachent sa case, et le focus reste sur la ligne', async ({ page }) => {
  await ouvrir(page); // sans cadre sur le PDF
  await ouvrirEtape(page);
  const l = ligneDuPdf(page, 'af1-l4');
  await l.focus();
  await page.keyboard.press('Enter');
  await expect(casesDeLigne(page, 'af1-l4').locator('[data-role="case-ou"]')).toBeVisible();
  await expect(l).toBeFocused();
  await page.keyboard.press('Space');
  await expect(casesDeLigne(page, 'af1-l4').locator('[data-role="case-ou"]')).toHaveCount(0);
  await expect(l).toBeFocused();
});

test('TU-31 au clavier, ligne qui a son cadre sur le PDF, étape « Comptes » : le focus reste aussi', async ({ page }) => {
  const REPERE = { ligne_id: 'af1-l4', nature: 'ligne', page: 1, x: '0.100000', y: '0.300000', largeur: '0.600000', hauteur: '0.040000' };
  await ouvrir(page, 'af1', { reperes: { af1: [REPERE] } });
  await ouvrirComptes(page);
  const l = comptes(page).locator('tr[data-ligne="4"]');
  await l.focus();
  await page.keyboard.press('Enter');
  await expect(compteLigne(page, 4)).toBeVisible();
  await expect(l).toBeFocused();
});
