// L'étape « 4 · Comptes » de la fiche d'une facture (23/12/2026, maquette validée par le propriétaire, migration 181). Un test par point (CO-E1…). Ordinateur seulement. Données et numéros de compte
// INVENTÉS (dépôt public). Captures (claires et sombres) seulement si CAPTURES_CO est donné (dossier hors du dépôt).
import { test, expect, attendreCalme } from './outils.js';
import { ouvrirFiche, ronds, ouvrirEtape } from './_faux-affectation.js';
import { COMPTES, MATIERES, PETIT, LOCATIONS, ENERGIE } from './_faux-comptes.js';

const DOSSIER = process.env.CAPTURES_CO;
// af1 : 13 lignes à 100 €. Proposé pour toute la facture (catégorie), différent sur la 9 (carnet), à choisir sur la 8 (plusieurs comptes).
const DEPART = { comptes: COMPTES, facture: { categorie: 'materiaux', habituel: MATIERES },
  lignes: { ...Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, { categorie: 'materiaux' }])), 8: { categorie: 'locations', raison: 'plusieurs' }, 9: { categorie: 'fournitures', lien: { compte_id: PETIT, validations_de_suite: 2 } } } };
const ouvrir = (page, plus = {}, options = {}) => ouvrirFiche(page, 'af1', { comptes: { ...DEPART, ...plus }, agencesPosees: true, ...options });
const rond = (page) => ronds(page).locator('[data-rond="comptes"]');
const etape = (page) => page.locator('[data-bloc="etape-comptes"]');
const facture = (page) => etape(page).locator('[data-role="compte-facture"]');
const ligne = (page, n) => etape(page).locator(`[data-role="compte-ligne"][data-endroit="ligne:af1-l${n}"]`);
/** 27/12/2026 (tableau unique) : une ligne qui suit le compte de la facture n'a rien sous elle ; « Déplier » (à côté de « Compte de la facture ») montre le compte de chaque ligne. */
const deplier = async (page) => { const b = etape(page).locator('[data-role="detailler"]'); if (await b.getAttribute('aria-expanded') === 'false') await b.click(); };
const laCase = (carte) => carte.locator('[data-role="case-compte"]');
const menu = (page) => page.locator('[data-role="menu-case"]');
const envois = (page, chemin = '/action/affecter_compte') => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
const entrer = async (page) => { await rond(page).click(); await expect(etape(page)).toBeVisible(); };
async function capturer(page, nom, cible) {
  if (!DOSSIER) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await cible.first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await attendreCalme(page, 200, 2000);
    await page.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('CO-E1 un compte proposé pour toute la facture ; la ligne qui diffère montre le sien, celle qui hésite est à choisir, les autres suivent', async ({ page }) => {
  await ouvrir(page);
  await expect(rond(page)).toContainText('4 · Comptes 0 %');
  await entrer(page);
  await expect(facture(page)).toHaveAttribute('data-etat', 'propose');
  await expect(laCase(facture(page))).toContainText('601000 · Achats de matières');
  await expect(facture(page)).toContainText('Catégorie : Matériaux · d’après la catégorie');
  await expect(ligne(page, 9)).toContainText('retenu du dernier choix');
  await expect(laCase(ligne(page, 9))).toContainText('606300');
  await expect(ligne(page, 8)).toContainText('plusieurs comptes possibles');
  await expect(laCase(ligne(page, 8))).toHaveText(/À choisir/);
  await expect(ligne(page, 1)).toHaveCount(0); // elle suit : rien sous elle avant « Déplier »
  await expect(etape(page).locator('[data-role="compte-ligne"]')).toHaveCount(2);
  await deplier(page);
  await expect(etape(page).locator('[data-role="compte-ligne"]')).toHaveCount(13);
  await expect(ligne(page, 1)).toHaveAttribute('data-etat', 'herite');
  await expect(ligne(page, 1)).toContainText('comme toute la facture');
  await expect(etape(page).locator('[data-role="reste-comptes"]')).toHaveText('Reste : 1 ligne à choisir');
  await expect(etape(page).locator('[data-action="valider-comptes"]')).toHaveText('✓ Valider les propositions (2)');
  expect(await envois(page)).toEqual([]); // rien n'est enregistré tant que personne ne valide
  await expect(facture(page).locator('[data-role="etoile-lien"] [data-role="etoile-ia"]')).toHaveCount(1); // 24/12/2026 (186) : l'étoile du fournisseur
  await capturer(page, 'CO-E1-etape', etape(page));
});

test('CO-E2 « Valider les propositions » : la facture d’abord, puis la ligne ; le rond compte seulement ce qui est choisi', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: 'materiaux', habituel: MATIERES, retenable: false } }); // sans lien du fournisseur (186) : la ligne d'une autre catégorie reste à choisir ; avec : CF-E3b
  await entrer(page);
  await etape(page).locator('[data-action="valider-comptes"]').click();
  await expect(facture(page)).toContainText('choisi par toi');
  await expect(ligne(page, 9)).toHaveAttribute('data-etat', 'valide');
  expect(await envois(page)).toEqual([
    { facture_id: 'af1', niveau: 'facture', ligne_id: null, reponse: 'compte', compte_id: MATIERES, ordre_vu: null },
    { facture_id: 'af1', niveau: 'ligne', ligne_id: 'af1-l9', reponse: 'compte', compte_id: PETIT, ordre_vu: null }]);
  await expect(rond(page)).toContainText('92 %');
  await expect(etape(page).locator('[data-action="valider-comptes"]')).toHaveCount(0);
  await laCase(ligne(page, 8)).click();
  await menu(page).getByRole('option', { name: '613500 · Locations' }).click();
  await expect(rond(page)).toContainText('100 % ✓');
  await expect(etape(page).locator('[data-role="reste-comptes"]')).toHaveText('Toutes les lignes ont un compte');
  await capturer(page, 'CO-E2-complet', etape(page));
});

test('CO-E3 la liste : la proposition, « Comme toute la facture », les comptes utiles ; « Voir tous les comptes » ; la recherche cherche partout ; un compte retiré n’y est jamais', async ({ page }) => {
  await ouvrir(page);
  await entrer(page);
  await laCase(ligne(page, 9)).click();
  const textes = () => menu(page).getByRole('option').allInnerTexts();
  expect((await textes()).map((t) => t.replace(/\s+/g, ' ').trim())).toEqual(['606300 · Petit équipement (retenu du dernier choix)', 'Comme toute la facture', '601000 · Achats de matières', '613500 · Locations', '624100 · Transports sur achats']);
  await capturer(page, 'CO-E3-liste', ligne(page, 7));
  await menu(page).locator('[data-action="tous-les-comptes"]').click();
  await expect(menu(page).getByRole('option', { name: '606100 · Énergie et eau' })).toBeVisible();
  await expect(menu(page)).not.toContainText('Ancien compte');
  await menu(page).locator('[data-action="tous-les-comptes"]').click();
  await expect(menu(page).getByRole('option', { name: '606100 · Énergie et eau' })).toHaveCount(0);
  await menu(page).locator('[data-role="chercher-compte"]').fill('energie');
  await menu(page).getByRole('option', { name: '606100 · Énergie et eau' }).click();
  await expect(ligne(page, 9)).toContainText('606100');
  expect((await envois(page)).map((x) => x.compte_id)).toEqual([ENERGIE]);
});

test('CO-E4 changer le compte de la facture ne change pas la ligne qui a le sien ; « Comme toute la facture » la remet dessous', async ({ page }) => {
  await ouvrir(page);
  await entrer(page);
  await laCase(ligne(page, 9)).locator('xpath=ancestor::*[@data-role="compte-ligne"]').locator('[data-action="valider-case"]').click();
  await expect(ligne(page, 9)).toHaveAttribute('data-etat', 'valide');
  await laCase(facture(page)).click();
  await menu(page).getByRole('option', { name: '613500 · Locations' }).click();
  await expect(laCase(facture(page))).toContainText('613500');
  await expect(laCase(ligne(page, 9))).toContainText('606300');
  await deplier(page);
  await expect(laCase(ligne(page, 1))).toContainText('613500');
  await laCase(ligne(page, 9)).click();
  await menu(page).getByRole('option', { name: 'Comme toute la facture' }).click();
  await expect(ligne(page, 9)).toHaveAttribute('data-etat', 'herite');
  await expect(laCase(ligne(page, 9))).toContainText('613500');
  expect((await envois(page)).at(-1)).toEqual({ facture_id: 'af1', niveau: 'ligne', ligne_id: 'af1-l9', reponse: 'comme_au_dessus', compte_id: null, ordre_vu: 1 });
  expect((await envois(page))[1].compte_id).toBe(LOCATIONS);
});

test('CO-E5 l’étoile d’une ligne est celle des autres listes : après trois mêmes choix, une question ; « Oui » règle le lien', async ({ page }) => {
  await ouvrir(page);
  await entrer(page);
  await expect(ligne(page, 9).locator('[data-role="etoile-lien"] [data-role="etoile-ia"]')).toHaveCount(1);
  await ligne(page, 9).locator('[data-action="valider-case"]').click();
  await expect(ligne(page, 9)).toHaveAttribute('data-etat', 'valide');
  await expect(ligne(page, 9).locator('[data-role="question-auto"]')).toContainText('Disque 125');
  await capturer(page, 'CO-E5-question', ligne(page, 8));
  await ligne(page, 9).locator('[data-action="auto-oui"]').click();
  await expect.poll(() => envois(page, '/action/regler_mode_compte')).toEqual([{ id: 'lien-9', mode: 'auto', mode_vu: 'manuel' }]);
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(0);
});

test('CO-E6 un refus s’écrit en haut de l’étape et rien n’est marqué choisi', async ({ page }) => {
  await ouvrir(page, { refus: { code: 'a_change', message: 'Ce choix vient de changer. Recharge la page.' } });
  await entrer(page);
  await etape(page).locator('[data-action="valider-comptes"]').click();
  await expect(etape(page).locator('[data-role="erreur-compte"]')).toHaveText('Ce choix vient de changer. Recharge la page.');
  await expect(facture(page)).toHaveAttribute('data-etat', 'propose');
  expect(await envois(page)).toHaveLength(1); // le premier refus arrête la suite
  await capturer(page, 'CO-E6-refus', etape(page));
});

test('CO-E7 sans la migration : « plus tard » comme avant ; sans liste de comptes : gris avec la raison ; lecture en panne : les autres étapes marchent', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { agencesPosees: true });
  await expect(rond(page)).toContainText('plus tard');
  await expect(rond(page)).toHaveClass(/eteint/);
});
test('CO-E7b liste de comptes vide : le rond est gris avec un ⓘ', async ({ page }) => {
  await ouvrir(page, { comptes: [] });
  await expect(rond(page)).toHaveClass(/eteint/);
  await expect(rond(page)).not.toContainText('plus tard');
  await expect(rond(page).locator('button')).toHaveCount(1);
});
test('CO-E7c lecture en panne : « Comptes » le dit, « Chantiers » s’ouvre', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await entrer(page);
  await expect(etape(page)).toContainText('n’ont pas pu être lus');
  await ouvrirEtape(page);
});

test('CO-E8 une facture rejetée : les comptes se lisent, rien ne se change', async ({ page }) => {
  await ouvrirFiche(page, 'af4', { comptes: DEPART, agencesPosees: true });
  await entrer(page);
  await expect(laCase(facture(page))).toBeDisabled();
  await expect(etape(page).locator('[data-action="valider-comptes"], [data-action="valider-case"]')).toHaveCount(0);
});

// ------------------------------------------------------------ l'étoile de « Compte de la facture » (24/12/2026, migration 186) : le lien « ce fournisseur → ce compte »
const etoile = (carte) => carte.locator('[data-role="etoile-lien"] [data-role="etoile-ia"]');
const question = (page) => etape(page).locator('[data-role="question-auto"]');
const REGLE = { compte_id: LOCATIONS, validations_de_suite: 0 };
const avecRegle = (plus = {}, facturePlus = {}) => ({ facture: { categorie: 'materiaux', habituel: MATIERES, lien: { ...REGLE, ...plus }, ...facturePlus } });

test('CF-E1 aucun lien : l’étoile de la facture est en pointillés, alignée avec celles des lignes ; son menu parle du fournisseur, celui d’une ligne du texte lu', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: null } });
  await entrer(page);
  await expect(laCase(facture(page))).toHaveText(/À choisir/);
  await expect(etoile(facture(page))).toHaveClass(/etoile-ia-contour/);
  const boites = [await etoile(facture(page)).boundingBox(), await etoile(ligne(page, 9)).boundingBox()];
  expect(Math.abs(boites[0].x - boites[1].x)).toBeLessThan(2);
  await capturer(page, 'CF-E1-aucun-lien', etape(page));
  await etoile(facture(page)).click();
  await expect(page.locator('.menu-etoile-titre')).toHaveText(/^Pour les prochaines factures (de |d’).+, le compte de la facture :$/);
  await expect(page.locator('[data-role="choix-etoile"]')).toHaveCount(3);
  await capturer(page, 'CF-E1-menu', etape(page));
  await page.keyboard.press('Escape');
  await etoile(ligne(page, 9)).click();
  await expect(page.locator('.menu-etoile-titre')).toHaveText(/^Les prochaines fois qu(e |’).+ facture «\s.+\s», pour le compte :$/);
});

test('CF-E2 le premier choix est retenu pour le fournisseur, et le dit', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: null } });
  await entrer(page);
  await laCase(facture(page)).click();
  await menu(page).getByRole('option', { name: '613500 · Locations' }).click();
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('choisi par toi · retenu pour ce fournisseur');
  await expect(facture(page).locator('[data-role="compte-habitude"]')).toHaveCount(0);
  await expect(facture(page).locator('[data-action="valider-case"]')).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
  await capturer(page, 'CF-E2-retenu', etape(page));
});

test('CF-E3 facture suivante : le compte de la règle est proposé, la ligne d’une autre catégorie suit, l’article qui a son lien garde le sien', async ({ page }) => {
  await ouvrir(page, avecRegle());
  await entrer(page);
  await expect(facture(page)).toHaveAttribute('data-etat', 'propose');
  await expect(laCase(facture(page))).toContainText('613500');
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('proposé, à valider');
  await expect(facture(page).locator('[data-action="valider-case"]')).toHaveCount(1);
  await deplier(page);
  await expect(ligne(page, 8)).toHaveAttribute('data-etat', 'herite');
  await expect(laCase(ligne(page, 9))).toContainText('606300');
  await expect(etape(page).locator('[data-action="valider-comptes"]')).toHaveText('✓ Valider les propositions (2)');
  await laCase(facture(page)).click();
  await expect(menu(page).getByRole('option').first()).toHaveText(/613500 · Locations\s*\(toujours pour ce fournisseur\)/);
});

test('CF-E3b le lien qui vient de naître vaut tout de suite : la ligne d’une autre catégorie suit la facture, plus rien à choisir', async ({ page }) => {
  await ouvrir(page);
  await entrer(page);
  await expect(ligne(page, 8)).toHaveAttribute('data-etat', 'a_choisir');
  await etape(page).locator('[data-action="valider-comptes"]').click();
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('choisi par toi · retenu pour ce fournisseur');
  await deplier(page);
  await expect(ligne(page, 8)).toHaveAttribute('data-etat', 'herite');
  await expect(rond(page)).toContainText('100 % ✓');
});

test('CF-E4 trois validations de suite : la question sous la facture, une seule dans l’étape ; « Oui » passe le lien en automatique', async ({ page }) => {
  await ouvrir(page, { ...avecRegle({ validations_de_suite: 2 }) });
  await entrer(page);
  await expect(question(page)).toHaveCount(0);
  await etape(page).locator('[data-action="valider-comptes"]').click();
  await expect(facture(page).locator('[data-role="question-auto"]')).toHaveText('Validé 3 fois de suite pour ce fournisseur. Toujours automatiquement ? Oui · Non');
  await expect(question(page)).toHaveCount(1); // la ligne 9 en est aussi à trois : elle attend son tour
  await facture(page).locator('[data-action="auto-oui"]').click();
  await expect.poll(() => envois(page, '/action/regler_mode_compte')).toEqual([{ id: 'lien-facture', mode: 'auto', mode_vu: 'manuel' }]);
  await expect(etoile(facture(page))).not.toHaveClass(/etoile-ia-contour/);
  await expect(question(page)).toContainText('Disque 125');
});
test('CF-E4b la question se pose aussi quand le compte est seulement proposé (dessin, page 3) ; « Non » remet la suite à zéro', async ({ page }) => {
  await ouvrir(page, avecRegle({ validations_de_suite: 3 }));
  await entrer(page);
  await expect(facture(page)).toHaveAttribute('data-etat', 'propose');
  await expect(facture(page).locator('[data-role="question-auto"]')).toBeVisible();
  await capturer(page, 'CF-E4-question', etape(page));
  await facture(page).locator('[data-action="auto-non"]').click();
  await expect.poll(() => envois(page, '/action/regler_mode_compte')).toEqual([{ id: 'lien-facture', mode: 'manuel', mode_vu: 'manuel' }]);
});

test('CF-E5 un autre compte vaut pour cette facture : « choisi par toi », et « D’habitude : … » sous la liste', async ({ page }) => {
  await ouvrir(page, avecRegle({ validations_de_suite: 3 }));
  await entrer(page);
  await laCase(facture(page)).click();
  await menu(page).getByRole('option', { name: '606300 · Petit équipement' }).click();
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('choisi par toi');
  await expect(facture(page).locator('[data-role="compte-habitude"]')).toHaveText('D’habitude : 613500 · Locations');
  await expect(facture(page).locator('[data-role="question-auto"]')).toHaveCount(0);
  await capturer(page, 'CF-E5-habitude', etape(page));
});

test('CF-E6 étoile grise : rien de proposé pour la facture, les lignes comme sans règle ; un choix n’est ni retenu ni rappelé', async ({ page }) => {
  await ouvrir(page, avecRegle({ mode_ia: 'sans_ia' }));
  await entrer(page);
  await expect(laCase(facture(page))).toHaveText(/À choisir/);
  await expect(facture(page)).toContainText('pas de remplissage');
  await expect(ligne(page, 8)).toContainText('plusieurs comptes possibles');
  await capturer(page, 'CF-E6-grise', etape(page));
  await laCase(facture(page)).click();
  await menu(page).getByRole('option', { name: '606300 · Petit équipement' }).click();
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('choisi par toi');
  await expect(facture(page).locator('[data-role="compte-habitude"]')).toHaveCount(0);
});

for (const [nom, geste] of [['la liste', async (page) => { await laCase(facture(page)).click(); await menu(page).getByRole('option', { name: '601000 · Achats de matières' }).click(); }],
  ['« Valider les propositions »', async (page) => { await etape(page).locator('[data-action="valider-comptes"]').click(); }]]) {
  test(`CF-E7 étoile pleine avant le premier choix : elle attend, puis le lien naît en automatique (par ${nom})`, async ({ page }) => {
    await ouvrir(page);
    await entrer(page);
    await etoile(facture(page)).click();
    await page.locator('[data-role="choix-etoile"][data-mode="auto"]').click();
    await expect(facture(page).locator('[data-role="etoile-en-attente"]')).toHaveText('Ton prochain choix sera retenu en automatique.');
    await expect(etape(page).locator('[data-role="etoile-en-attente"]')).toHaveCount(1); // aucune ligne ne le prend pour elle
    expect(await envois(page, '/action/regler_mode_compte')).toEqual([]);
    await geste(page);
    await expect.poll(() => envois(page, '/action/regler_mode_compte')).toEqual([{ id: 'lien-facture-neuf', mode: 'auto', mode_vu: 'manuel' }]);
    await expect(etape(page).locator('[data-role="etoile-en-attente"]')).toHaveCount(0);
  });
}
test('CF-E7b posé par l’automatique : « validée automatiquement », étoile pleine, la ligne garde sa proposition', async ({ page }) => {
  await ouvrir(page, { ...avecRegle({ mode_ia: 'auto' }), choix: { facture: { reponse: 'compte', compte: LOCATIONS, ordre: 1, origine: 'automatique', par: 'robot:regles' } }, ordre: 1 });
  await entrer(page);
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('validée automatiquement');
  await deplier(page);
  await expect(ligne(page, 1)).toHaveAttribute('data-etat', 'herite');
  await expect(ligne(page, 9)).toHaveAttribute('data-etat', 'propose');
  await capturer(page, 'CF-E7-automatique', etape(page));
});

test('CF-E8 une facture rejetée : l’étoile se voit, sans menu ni question', async ({ page }) => {
  await ouvrirFiche(page, 'af4', { comptes: { ...DEPART, ...avecRegle({ validations_de_suite: 3 }) }, agencesPosees: true });
  await entrer(page);
  await expect(etoile(facture(page))).toHaveCount(1);
  await expect(facture(page).locator('[data-role="etoile-lien"] button')).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
});

test('CF-E9 fournisseur non reconnu, ou base avec 181 seule : étoile grise sans menu ; choisir marche comme avant', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: 'materiaux', habituel: MATIERES, retenable: false } });
  await entrer(page);
  await expect(etoile(facture(page))).toHaveCount(1);
  await expect(etoile(facture(page))).not.toHaveClass(/etoile-ia-contour/);
  await expect(facture(page).locator('[data-role="etoile-lien"] button')).toHaveCount(0);
  await facture(page).locator('[data-action="valider-case"]').click();
  await expect(facture(page).locator('[data-role="compte-etat"]')).toHaveText('choisi par toi');
  await expect(etape(page).locator('[data-role="erreur-compte"]')).toHaveCount(0);
});

// 232 : un compte SUGGÉRÉ par la passe en service (source « suggestion ») : une proposition comme les autres, jamais enregistrée sans clic.
test('PC-E3 une ligne dont le compte vient de la suggestion : proposée, « suggéré » ; la coche l’enregistre (« choisi par toi ») et rien d’autre', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: null, habituel: null, raison: 'aucun' }, lignes: { 2: { suggere: PETIT }, 5: { suggere: LOCATIONS } } });
  await entrer(page);
  await expect(facture(page)).toHaveAttribute('data-etat', 'a_choisir');
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'propose');
  await expect(laCase(ligne(page, 2))).toContainText('606300 · Petit équipement');
  await expect(ligne(page, 2)).toContainText('suggéré');
  await expect(ligne(page, 5)).toContainText('suggéré');
  await deplier(page);
  await expect(ligne(page, 1)).not.toContainText('suggéré');
  await expect(etape(page).locator('[data-action="valider-comptes"]')).toHaveText('✓ Valider les propositions (2)');
  expect(await envois(page)).toEqual([]);
  await laCase(ligne(page, 2)).click();
  expect((await menu(page).getByRole('option').allTextContents())[0]).toBe('606300 · Petit équipement (suggéré)');
  await page.keyboard.press('Escape');
  await capturer(page, 'PC-E3-compte-suggere', etape(page));
  await ligne(page, 2).locator('.coche-valider').click();
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'valide');
  await expect(ligne(page, 2)).toContainText('choisi par toi');
  expect(await envois(page)).toEqual([{ facture_id: 'af1', niveau: 'ligne', ligne_id: 'af1-l2', reponse: 'compte', compte_id: PETIT, ordre_vu: null }]);
  await expect(ligne(page, 5)).toHaveAttribute('data-etat', 'propose'); // l'autre suggestion attend son clic
  await expect(etape(page).locator('.etape-case-rouge, .rouge')).toHaveCount(0);
});

test('PC-E4 « Valider les propositions » avec une suggestion sur une ligne : la facture d’abord, puis CHAQUE ligne affichée en proposition, la suggestion comprise (elle est validée avec son compte)', async ({ page }) => {
  await ouvrir(page, { facture: { categorie: 'materiaux', habituel: MATIERES, retenable: false }, lignes: { 8: { categorie: 'locations', suggere: LOCATIONS } } });
  await entrer(page);
  await expect(facture(page)).toHaveAttribute('data-etat', 'propose');
  await expect(ligne(page, 8)).toHaveAttribute('data-etat', 'propose');
  await expect(ligne(page, 8)).toContainText('suggéré');
  await expect(etape(page).locator('[data-action="valider-comptes"]')).toHaveText('✓ Valider les propositions (2)');
  await etape(page).locator('[data-action="valider-comptes"]').click();
  await expect(facture(page)).toContainText('choisi par toi');
  expect(await envois(page)).toEqual([
    { facture_id: 'af1', niveau: 'facture', ligne_id: null, reponse: 'compte', compte_id: MATIERES, ordre_vu: null },
    { facture_id: 'af1', niveau: 'ligne', ligne_id: 'af1-l8', reponse: 'compte', compte_id: LOCATIONS, ordre_vu: null }]);
  await expect(ligne(page, 8)).toHaveAttribute('data-etat', 'valide');
  await deplier(page);
  await expect(ligne(page, 1)).toHaveAttribute('data-etat', 'herite');
  await expect(rond(page)).toContainText('100 % ✓');
});

test('CO-L1 à 1280 px les listes de comptes font 360 px, alignées à droite, étoile visible ; dans une zone étroite elles rétrécissent sans rien déborder (28/12/2026)', async ({ page }) => {
  await ouvrir(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrer(page);
  const mesures = () => etape(page).evaluate((bloc) => {
    const droites = [...bloc.querySelectorAll('.compte-droite')].map((d) => d.getBoundingClientRect());
    const horsCarte = [...bloc.querySelectorAll('.compte-droite [data-role="etoile-lien"]')].some((e) => e.getBoundingClientRect().right > e.closest('.compte-carte').getBoundingClientRect().right + 0.5);
    return { largeurs: droites.map((d) => Math.round(d.width)), bords: [...new Set(droites.map((d) => Math.round(d.right)))], deborde: bloc.scrollWidth > bloc.clientWidth, horsCarte };
  });
  await expect.poll(async () => (await mesures()).largeurs).toEqual([360, 360, 360]);
  const large = await mesures();
  expect(large.bords.length, 'la facture et les lignes au même bord droit (à 2 px près : la carte de la facture a une bordure)').toBeLessThanOrEqual(2);
  expect(Math.max(...large.bords) - Math.min(...large.bords)).toBeLessThanOrEqual(2);
  expect(large).toMatchObject({ deborde: false, horsCarte: false });
  await laCase(facture(page)).click();
  await expect.poll(async () => Math.round((await page.locator('[data-role="menu-case"]').boundingBox()).width)).toBe(360);
  await page.keyboard.press('Escape');
  await etape(page).evaluate((bloc) => { bloc.style.width = '420px'; });
  await expect.poll(async () => Math.max(...(await mesures()).largeurs)).toBeLessThan(360);
  await expect.poll(mesures).toMatchObject({ deborde: false, horsCarte: false });
});

// ------------------------------------------------------------ « Revenir à la proposition » (28/12/2026, migration 248) : un test par critère de la spec (les critères de la base : outils/base/tests/248).
const entreeRevenir = (page) => menu(page).locator('[data-role="entree-revenir"]');
const entreeVider = (page) => menu(page).locator('[data-role="entree-a_choisir"]');
const optionsMenu = async (page) => (await menu(page).getByRole('option').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const SUGGERE = { facture: { categorie: null, habituel: null, raison: 'aucun' }, lignes: { 2: { suggere: PETIT } }, revenir: true };
const choisirDans = async (page, carte, nom) => { await laCase(carte).click(); await menu(page).getByRole('option', { name: nom }).click(); };

test('248 C1 un mauvais compte choisi, puis « Revenir » : « suggéré » revient, en pointillés, avec sa coche', async ({ page }) => {
  await ouvrir(page, SUGGERE);
  await entrer(page);
  await choisirDans(page, ligne(page, 2), '613500 · Locations');
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'valide');
  await laCase(ligne(page, 2)).click();
  await expect(entreeRevenir(page)).toHaveText('↺ Revenir à la proposition');
  await expect(entreeVider(page)).toHaveCount(0); // elle remplace « À choisir »
  expect((await optionsMenu(page))[0]).toBe('↺ Revenir à la proposition');
  await capturer(page, '248-C1-liste', ligne(page, 1).or(ligne(page, 2)));
  await entreeRevenir(page).click();
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'propose');
  await expect(laCase(ligne(page, 2))).toContainText('606300');
  await expect(ligne(page, 2)).toContainText('suggéré');
  await expect(ligne(page, 2).locator('[data-action="valider-case"]')).toBeVisible();
  expect((await envois(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l2', reponse: 'revenir', compte_id: null, ordre_vu: 1 });
  await capturer(page, '248-C1-apres', etape(page));
});

test('248 C3 un article déjà retenu : après une erreur, « Revenir » remet le compte « retenu du dernier choix » ; une recherche cache l’entrée', async ({ page }) => {
  await ouvrir(page, { revenir: true });
  await entrer(page);
  await choisirDans(page, ligne(page, 9), '613500 · Locations');
  await laCase(ligne(page, 9)).click();
  await menu(page).locator('[data-role="chercher-compte"]').fill('loca');
  await expect(entreeRevenir(page)).toHaveCount(0);
  await menu(page).locator('[data-role="chercher-compte"]').fill('');
  await entreeRevenir(page).click();
  await expect(laCase(ligne(page, 9))).toContainText('606300');
  await expect(ligne(page, 9)).toContainText('retenu du dernier choix');
  await laCase(ligne(page, 9)).click();
  expect((await optionsMenu(page)).slice(0, 2)).toEqual(['606300 · Petit équipement (retenu du dernier choix)', '↺ Revenir à la proposition']);
  await capturer(page, '248-C3-retenu', ligne(page, 9));
});

test('248 C5 une case vidée avant ce changement par « À choisir » propose « Revenir », et la suggestion revient', async ({ page }) => {
  await ouvrir(page, { ...SUGGERE, choix: { 'af1-l2': { reponse: 'a_choisir', ordre: 1, origine: 'personne', par: 'personne@exemple.test' } } });
  await entrer(page);
  await deplier(page);
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'a_choisir');
  await laCase(ligne(page, 2)).click();
  await capturer(page, '248-C5-liste', ligne(page, 2));
  await entreeRevenir(page).click();
  await expect(ligne(page, 2)).toHaveAttribute('data-etat', 'propose');
  await expect(ligne(page, 2)).toContainText('suggéré');
});

test('248 C8 rien à proposer après « Revenir » : la case dit « À choisir », sans erreur', async ({ page }) => {
  await ouvrir(page, { ...SUGGERE, lignes: {} });
  await entrer(page);
  await choisirDans(page, facture(page), '613500 · Locations');
  await laCase(facture(page)).click();
  await entreeRevenir(page).click();
  await expect(laCase(facture(page))).toHaveText(/À choisir/);
  await expect(etape(page).locator('[data-role="erreur-compte"]')).toHaveCount(0);
  await capturer(page, '248-C8-a-choisir', etape(page));
});

test('248 C9 jamais touché : ni « Revenir » ni « À choisir »', async ({ page }) => {
  await ouvrir(page, SUGGERE);
  await entrer(page);
  await laCase(ligne(page, 2)).click();
  await expect(menu(page).getByRole('option').first()).toBeVisible();
  await expect(entreeRevenir(page)).toHaveCount(0);
  await expect(entreeVider(page)).toHaveCount(0);
  await capturer(page, '248-C9-jamais-touche', ligne(page, 2));
});

test('248 C9 bis facture rejetée : rien ne se change, avec la base à jour', async ({ page }) => {
  await ouvrirFiche(page, 'af4', { comptes: { ...DEPART, revenir: true }, agencesPosees: true });
  await entrer(page);
  await expect(laCase(facture(page))).toBeDisabled();
});

test('248 C10 base pas à jour : la liste reste comme aujourd’hui, « À choisir » compris, sans message', async ({ page }) => {
  await ouvrir(page, { ...SUGGERE, revenir: false });
  await entrer(page);
  await choisirDans(page, ligne(page, 2), '613500 · Locations');
  await laCase(ligne(page, 2)).click();
  await expect(entreeVider(page)).toHaveText('À choisir');
  await expect(entreeRevenir(page)).toHaveCount(0);
  await expect(etape(page).locator('[data-role="erreur-compte"]')).toHaveCount(0);
  await capturer(page, '248-C10-avant', ligne(page, 2));
});

test('248 C14 les autres listes gardent « À choisir » : chantier, avec la base à jour', async ({ page }) => {
  await ouvrir(page, SUGGERE);
  await ouvrirEtape(page);
  await page.locator('[data-bloc="etape-chantiers"] [data-role="case-ou"]').first().click();
  await expect(entreeVider(page)).toHaveText('À choisir');
  await expect(entreeRevenir(page)).toHaveCount(0);
  await capturer(page, '248-C14-chantiers', menu(page));
});
