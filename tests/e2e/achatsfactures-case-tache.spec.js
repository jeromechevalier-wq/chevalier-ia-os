// 245 : la case « Tâche » de la fiche d'une facture, sous « Catégorie » (toute la facture, un bon, une ligne). Un test par critère (CT-1 à CT-9).
// Aucun réseau réel : faux réseau de l'étape (_faux-affectation.js). Données inventées (dépôt public). Ordinateur seulement, 1 400 px de large.
// Captures seulement si CAPTURES_DOSSIER est donné (jamais commitées).
import { test, expect, attendreCalme } from './outils.js';
import { factures, CHANTIERS, A, B, ouvrirFiche, etape, ouvrirEtape, choisir, caseBon, ligneDuPdf, casesDeLigne } from './_faux-affectation.js';

const DOSSIER = process.env.CAPTURES_DOSSIER;
async function capturer(page, nom, { haut = null, hauteur = 900 } = {}) {
  if (!DOSSIER) return;
  await page.setViewportSize({ width: 1400, height: hauteur });
  if (haut) await haut.evaluate((el) => { el.style.scrollMarginTop = '190px'; el.scrollIntoView({ block: 'start' }); });
  await attendreCalme(page, 300, 4000);
  await page.screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' });
}
const [, , C, D] = CHANTIERS.map((c) => c.id);
const T = (chantier_id, tache_ref, nom, statut_origine = 'En cours') => ({ chantier_id, tache_ref, nom, statut_origine });
const LISTE = [T(A, 'a1', 'Cloisons du rez-de-chaussée'), T(A, 'a2', 'Électricité', 'Terminée'), T(A, 'a3', 'Peinture'), T(B, 'b1', 'Toiture')];
const taches = (o = {}) => ({ mode: 'relie', liste: LISTE, sansLien: [D], posees: [], ...o });
let ordre = 10;
const ou = (niveau, cle, reponse, chantier_id = null) => ({ facture_id: 'af1', question: 'ou', niveau, bon_numero: niveau === 'bon' ? cle : null, ligne_id: niveau === 'ligne' ? cle : null, ordre: (ordre += 1), reponse, chantier_id, origine: 'personne', cree_par: 'personne@exemple.test' });
const pose = (niveau, cle, reponse, ref, nom, chantier) => ({ facture_id: 'af1', niveau, bon_numero: niveau === 'bon' ? cle : null, ligne_id: niveau === 'ligne' ? cle : null, ordre: (ordre += 1), reponse, tache_ref: ref ?? null, tache_nom: nom ?? null, tache_chantier_id: chantier ?? null, cree_par: 'personne@exemple.test' });
/** Toute la facture sur A ; BL 8813 sur B, 8817 sur C (aucune tâche), 8820 sur D (pas relié), 8824 au stock. */
const ENDROITS = () => [ou('facture', null, 'chantier', A), ou('bon', '8813', 'chantier', B), ou('bon', '8817', 'chantier', C), ou('bon', '8820', 'chantier', D), ou('bon', '8824', 'stock')];

async function ouvrir(page, o = {}, id = 'af1') {
  await ouvrirFiche(page, id, { agencesPosees: true, endroits: ENDROITS(), taches: taches(), ...o });
  await page.setViewportSize({ width: 1400, height: 900 });
  await ouvrirEtape(page);
}
const toute = (page) => etape(page).locator('[data-role="toute-la-facture"]');
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const tache = (endroit) => endroit.locator('[data-role="case-tache"]');
const menu = (page) => page.locator('[data-role="menu-case"]');
const gestes = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/affecter_tache').map((a) => a.corps));
async function choisirTache(page, laCase, nom) {
  await laCase.click();
  await menu(page).getByRole('option', { name: nom }).click();
  await expect(page.locator('[data-role="case-tache"].en-cours')).toHaveCount(0);
}

for (const [quand, o] of [['mode autonome', { mode: 'autonome' }], ['base sans la migration', { vueAbsente: true }]]) {
  test(`CT-1 ${quand} : aucune trace du mot « tâche » dans la fiche`, async ({ page }) => {
    await ouvrir(page, { taches: taches(o) });
    await expect(caseBon(page, '8813')).toBeVisible();
    await attendreCalme(page, 300, 4000);
    await expect(page.locator('[data-role="case-tache"]')).toHaveCount(0);
    expect(await page.locator('[data-role="examiner"]').innerText()).not.toMatch(/t[âa]che/i);
  });
}

test('CT-2 toute la facture : la case sous « Catégorie » ; la liste du seul chantier choisi, « Sans tâche » en premier, « terminée » marquée, la recherche ; le choix s’enregistre', async ({ page }) => {
  await ouvrir(page);
  const laCase = tache(toute(page));
  await expect(laCase).toHaveText(/Sans tâche/);
  const [categorie, boite] = [await toute(page).locator('[data-role="case-quoi"]').boundingBox(), await laCase.boundingBox()];
  expect(boite.y).toBeGreaterThanOrEqual(categorie.y + categorie.height);
  expect(Math.abs(boite.x - categorie.x)).toBeLessThan(1);
  await laCase.click();
  await expect(menu(page).getByRole('option')).toHaveText([/^Sans tâche$/, /Cloisons du rez-de-chaussée/, /Électricité\s*terminée/, /Peinture/]);
  await capturer(page, '01-liste-des-taches', { haut: toute(page) });
  await menu(page).locator('[data-role="chercher-tache"]').fill('elec');
  await expect(menu(page).getByRole('option')).toHaveText([/Électricité/]);
  await menu(page).getByRole('option', { name: /Électricité/ }).click();
  await expect(laCase).toHaveText(/Électricité · terminée/);
  await expect(toute(page).locator('[data-role="rangee-tache"]')).toContainText(/validée par/);
  expect(await gestes(page)).toEqual([{ facture_id: 'af1', niveau: 'facture', reponse: 'tache', ordre_vu: null, tache_ref: 'a2' }]);
});

test('CT-3 un bon reprend la tâche de la facture (même chantier seulement), peut en choisir une autre ou « Sans tâche »', async ({ page }) => {
  await ouvrir(page);
  await choisirTache(page, tache(toute(page)), /Peinture/);
  const bon = tache(rangBon(page, '8812'));
  await expect(bon).toHaveText(/↳ Peinture/);
  await expect(tache(rangBon(page, '8813'))).toHaveText(/Sans tâche/); // un autre chantier : rien n'est repris
  await bon.click();
  await expect(menu(page).getByRole('option').first()).toHaveText('Comme la facture (Peinture)');
  await menu(page).getByRole('option', { name: 'Sans tâche', exact: true }).click();
  await expect(bon).toHaveText(/Sans tâche/);
  await choisirTache(page, bon, /Cloisons/);
  await expect(bon).toHaveText(/^Cloisons/);
  expect((await gestes(page)).map((x) => [x.niveau, x.bon_numero ?? null, x.reponse, x.tache_ref ?? null])).toEqual([
    ['facture', null, 'tache', 'a3'], ['bon', '8812', 'sans_tache', null], ['bon', '8812', 'tache', 'a1']]);
});

test('CT-4 une ligne : cliquée, elle montre chantier, catégorie et tâche ; avec sa propre tâche, elle se montre seule et compte comme différente', async ({ page }) => {
  await ouvrir(page);
  await choisirTache(page, tache(toute(page)), /Peinture/);
  await ligneDuPdf(page, 'af1-l1').locator('td').nth(1).click();
  const ligne = casesDeLigne(page, 'af1-l1');
  await expect(tache(ligne)).toHaveText(/↳ Peinture/);
  await choisirTache(page, tache(ligne), /Électricité/);
  await ligneDuPdf(page, 'af1-l1').locator('td').nth(1).click(); // on referme : la ligne reste visible avec sa tâche
  await expect(tache(casesDeLigne(page, 'af1-l1'))).toHaveText(/Électricité/);
  await expect(rangBon(page, '8812').locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  expect((await gestes(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, reponse: 'tache', tache_ref: 'a2' });
  await capturer(page, '02-facture-bon-ligne', { haut: toute(page), hauteur: 1200 });
});

test('CT-5 grisée avec sa raison : aucune tâche, pas relié, stock ; pas de case sur « Aucun chantier » ; « Choisis d’abord le chantier » sans chantier', async ({ page }) => {
  await ouvrir(page);
  for (const [bon, phrase] of [['8817', 'Aucune tâche sur ce chantier.'], ['8820', 'Ce chantier n’est pas relié au logiciel de chantier.'], ['8824', 'Pas de tâche pour le stock.']]) {
    await expect(tache(rangBon(page, bon))).toBeDisabled();
    await expect(rangBon(page, bon).locator('[data-role="tache-grisee"]')).toHaveText(phrase.replace('’', "'"));
  }
  await capturer(page, '03-cases-grisees', { haut: rangBon(page, '8817'), hauteur: 1200 });
  await choisir(page, caseBon(page, '8817'), 'Aucun chantier');
  await expect(caseBon(page, '8817')).toContainText('Aucun chantier');
  await expect(tache(rangBon(page, '8817'))).toHaveCount(0);
  await expect(rangBon(page, '8817').locator('[data-role="rangee-tache"]')).toHaveCount(0);
});

test('CT-6 sans chantier choisi : grisée « Choisis d’abord le chantier. » (aussi quand un chantier est seulement proposé)', async ({ page }) => {
  await ouvrir(page, { endroits: [], propositions: { af1: [{ bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: A, source: 'nom' }] } });
  for (const endroit of [toute(page), rangBon(page, '8812')]) {
    await expect(tache(endroit)).toBeDisabled();
    await expect(endroit.locator('[data-role="tache-grisee"]')).toHaveText("Choisis d'abord le chantier.");
  }
});

test('CT-7 une tâche retirée là-bas reste affichée « tâche retirée » et n’est plus proposée ; une tâche d’un ancien chantier ne se montre pas', async ({ page }) => {
  await ouvrir(page, { taches: taches({ posees: [pose('facture', null, 'tache', 'a9', 'Démolition', A), pose('bon', '8813', 'tache', 'a1', 'Cloisons', A)] }) });
  await expect(tache(toute(page))).toHaveText(/Démolition \(tâche retirée\)/);
  await expect(tache(rangBon(page, '8813'))).toHaveText(/Sans tâche/); // posée sur A, le bon est sur B
  await tache(toute(page)).click();
  await expect(menu(page)).not.toContainText('Démolition');
  await capturer(page, '04-tache-retiree', { haut: toute(page) });
});

test('CT-8 une facture rejetée : la case se lit, elle ne s’ouvre pas', async ({ page }) => {
  await ouvrir(page, { endroits: [{ ...ou('facture', null, 'chantier', A), facture_id: 'af4' }], factures: factures() }, 'af4');
  await expect(tache(toute(page))).toBeDisabled();
});

test('CT-9 un refus de la base s’écrit au-dessus du tableau ; rien ne change', async ({ page }) => {
  await ouvrir(page, { taches: taches({ refus: 'Cette tâche n’est pas sur ce chantier : recharge la page.' }) });
  await choisirTache(page, tache(toute(page)), /Peinture/);
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveText('Cette tâche n’est pas sur ce chantier : recharge la page.');
  await expect(tache(toute(page))).toHaveText(/Sans tâche/);
});
