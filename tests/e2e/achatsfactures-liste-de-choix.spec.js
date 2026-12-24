// La liste de choix unique (23/12/2026, spec et dessin validés par le propriétaire), d'abord sur la fiche facture : cases « Agence », « Chantiers » et « Catégories ». Un test par point
// (LC-E1…). Ordinateur seulement. Données INVENTÉES (dépôt public) : « Fournisseur A », « Agence Nord », « chantier A ». Faux réseau : _faux-affectation.js, option `agencesPosees`
// (base AVEC la migration 175) ; sans l'option, la base d'avant. Règles pures : tests/achatsfactures-liste-de-choix.test.js.
// Captures (claires et sombres) seulement si CAPTURES_LC est donné (dossier hors du dépôt).
import { test, expect, attendreCalme } from './outils.js';
import { factures, CHANTIERS, AGENCE, ouvrirFiche, etape, caseBon, ouvrirEtape, affectations } from './_faux-affectation.js';

const DOSSIER = process.env.CAPTURES_LC;
const SIRET = '50000000500008';
const SIREN = '900000001';
const FICHES = [{ id: '0000000a-0000-4000-8000-0000000000f1', nom: 'Fournisseur A', siren: SIREN, nom_court: null, statut: 'actif' }];
const AGENCES = [AGENCE(SIRET), { ...AGENCE('50000000500016'), id: 'ag2', nom_agence: 'Agence Sud' }, { ...AGENCE('50000000500024'), id: 'ag3', nom_agence: 'Agence Ouest' }];
const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: CHANTIERS[0].id, source: 'nom' },
  { bon_numero: '8820', chantier_lu: 'chantier b (lot 2)', chantier_propose_id: CHANTIERS[1].id, source: 'ecriture' }] };
const avecFiche = () => factures().map((f) => ({ ...f, fournisseur_siren: SIREN }));
const ouvrir = (page, o = {}, id = 'af1') => ouvrirFiche(page, id, { factures: avecFiche(), fiches: FICHES, agences: AGENCES, propositions: LUS, reglesIa: { mode: null }, agencesPosees: true, ...o });

const zone = (page) => page.locator('[data-bloc="champs"] [data-champ="agence"]');
const laCase = (page) => zone(page).locator('[data-role="case-agence"]');
const coche = (page) => zone(page).locator('[data-action="valider-case"]');
const etat = (page) => zone(page).locator('[data-role="etiquette-etat"]');
const menu = (page) => page.locator('[data-role="menu-case"]');
const appels = (page, nom) => page.evaluate((n) => window.__appels.filter((a) => a.chemin === `/action/${n}`).map((a) => a.corps), nom);
const bord = (l) => l.evaluate((e) => { const c = getComputedStyle(e); return { trait: c.borderTopStyle, couleur: c.borderTopColor, largeur: c.borderTopWidth }; });
const relire = async (page) => { await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; }); await expect(page).not.toHaveURL(/examiner/); await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af1'; }); await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0); };
async function capturer(page, nom, cible = zone(page)) {
  if (!DOSSIER) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await cible.first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await attendreCalme(page, 200, 2000);
    await page.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('LC-E1 proposé : pointillés, ✨, « à valider » et la coche verte ; rien n’est enregistré tant que personne n’a cliqué', async ({ page }) => {
  await ouvrir(page);
  await expect(laCase(page)).toContainText('✨ ');
  await expect(laCase(page)).toContainText('Agence Nord');
  await expect(laCase(page)).toHaveAttribute('data-style', 'proposee');
  expect((await bord(laCase(page))).trait).toBe('dashed');
  await expect(etat(page)).toHaveText('à valider');
  await expect(coche(page)).toBeVisible();
  await expect(coche(page)).toHaveAttribute('title', 'Valider');
  expect(await appels(page, 'poser_agence')).toEqual([]);
  // L'agence proposée se lit en entier (jamais « Fournisseur in… ») : on valide ce qu'on a lu.
  expect(await laCase(page).locator('.etape-case-texte').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await capturer(page, 'LC-E1-agence-proposee');
});

test('LC-E2 la coche verte enregistre l’agence tout de suite, sans « Accepter » : bord gris fin, « validée par toi », et elle est encore là quand on revient', async ({ page }) => {
  await ouvrir(page);
  await coche(page).click();
  await expect(laCase(page)).toHaveAttribute('data-style', 'ici');
  await expect(laCase(page)).not.toContainText('✨');
  await expect(coche(page)).toHaveCount(0);
  await expect(etat(page)).toHaveText('validée par toi');
  const b = await bord(laCase(page));
  expect([b.trait, b.largeur]).toEqual(['solid', '1px']);
  expect(await appels(page, 'poser_agence')).toEqual([{ facture_id: 'af1', agence_vue: null, agence_id: 'ag1' }]);
  expect(await appels(page, 'accepter_facture')).toEqual([]);
  await capturer(page, 'LC-E2-agence-validee');
  await relire(page);
  await expect(laCase(page)).toHaveAttribute('data-style', 'ici');
  await expect(laCase(page)).toContainText('Agence Nord');
});

test('LC-E3 un autre choix dans la liste s’enregistre tout de suite ; la liste : recherche sans loupe, la proposition en premier, « + Créer une agence » en bas', async ({ page }) => {
  await ouvrir(page);
  await laCase(page).click();
  await expect(menu(page).getByRole('searchbox')).toBeFocused();
  await expect(menu(page).locator('svg.icone-search, [data-icone="search"]')).toHaveCount(0);
  await expect(menu(page).getByRole('option').first()).toContainText('Agence Nord');
  await expect(menu(page).getByRole('option').first().locator('[data-role="marque-proposee"]')).toBeVisible();
  await expect(menu(page).locator('.etape-menu-entree').last()).toHaveText('+ Créer une agence');
  await capturer(page, 'LC-E3-liste-ouverte');
  await menu(page).getByRole('option', { name: /Agence Sud/ }).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(laCase(page)).toContainText('Agence Sud');
  await expect(etat(page)).toHaveText('validée par toi');
  expect(await appels(page, 'poser_agence')).toEqual([{ facture_id: 'af1', agence_vue: null, agence_id: 'ag2' }]);
  // Changer d'avis : la base reçoit l'agence que l'écran montrait.
  await laCase(page).click();
  await menu(page).getByRole('option', { name: /Agence Ouest/ }).click();
  await expect(laCase(page)).toContainText('Agence Ouest');
  expect((await appels(page, 'poser_agence')).at(-1)).toEqual({ facture_id: 'af1', agence_vue: 'ag2', agence_id: 'ag3' });
});

test('LC-E4 une seule liste ouverte à la fois ; Échap la ferme et rend le focus à la case ; les flèches vont d’une entrée à l’autre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await laCase(page).click();
  await expect(menu(page)).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).locator('.etape-menu-entree').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(laCase(page)).toBeFocused();
  await laCase(page).click();
  await caseBon(page, '8812').click();
  await expect(menu(page)).toHaveCount(1);
  await expect(etape(page).locator('[data-role="menu-case"]')).toHaveCount(1);
  expect(await appels(page, 'poser_agence')).toEqual([]);
});

test('LC-E5 « Chantiers » : la coche verte d’un bon valide ce bon seulement', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  const bon = etape(page).locator('tr[data-bon="8812"]');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await capturer(page, 'LC-E5-chantiers-proposes', etape(page));
  await bon.locator('[data-action="valider-case"]').click();
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'ici');
  await expect(bon.locator('[data-action="valider-case"]')).toHaveCount(0);
  await expect(caseBon(page, '8820')).toHaveAttribute('data-style', 'proposee');
  expect(await affectations(page)).toHaveLength(1);
});

test('LC-E6 « Valider les propositions (n) » compte l’agence et les chantiers, et les enregistre tous', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  const bouton = etape(page).locator('[data-action="valider-propositions"]');
  await expect(bouton).toHaveText('✓ Valider les propositions (3)');
  await coche(page).click();
  await expect(bouton).toHaveText('✓ Valider les propositions (2)'); // l'agence validée seule : une de moins
  await relire(page);
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'af1').etablissement_id = null; window.__faux.agencePar = {}; });
  await relire(page);
  await ouvrirEtape(page);
  await expect(bouton).toHaveText('✓ Valider les propositions (3)');
  await bouton.click();
  await expect(bouton).toHaveCount(0);
  await expect(laCase(page)).toHaveAttribute('data-style', 'ici');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'ici');
  await expect(caseBon(page, '8820')).toHaveAttribute('data-style', 'ici');
  expect(await affectations(page)).toHaveLength(2);
  await capturer(page, 'LC-E6-tout-valide', etape(page));
});

test('LC-E7 l’étoile de la case « Agence » : les trois réglages, « automatique » visible et grisé, « sans IA » retire la proposition', async ({ page }) => {
  await ouvrir(page);
  await zone(page).locator('[data-role="etoile-ia"]').click();
  const cadre = page.locator('[data-role="cadre-reglage"]');
  await expect(cadre).toContainText('l’agence');
  await expect(cadre.locator('input[type="radio"]')).toHaveCount(3);
  await expect(cadre.locator('input[value="auto"]')).toBeDisabled();
  await expect.poll(async () => (await cadre.boundingBox())?.width ?? 0).toBeGreaterThan(350); // le cadre n'est pas écrasé dans une colonne
  await capturer(page, 'LC-E7-trois-reglages');
  await cadre.locator('input[value="sans_ia"]').check();
  await cadre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(laCase(page)).toHaveAttribute('data-style', 'afaire');
  await expect(laCase(page)).toContainText('À choisir');
  await expect(coche(page)).toHaveCount(0);
  expect(await appels(page, 'regles_regler')).toEqual([expect.objectContaining({ case_code: 'agence', mode: 'sans_ia', mode_attendu: 'manuel' })]);
  await capturer(page, 'LC-E7-sans-ia');
});

test('LC-E8 la base refuse : son message sous la case, la proposition revient, rien n’est annoncé comme validé', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__faux.refusAgence = { code: 'agence_inactive', message: 'Cette agence n’est plus active.' }; });
  await coche(page).click();
  await expect(zone(page).locator('[data-erreur="agence"]')).toHaveText('Cette agence n’est plus active.');
  await expect(laCase(page)).toHaveAttribute('data-style', 'proposee');
  await expect(coche(page)).toBeEnabled();
  await capturer(page, 'LC-E8-refus');
});

test('LC-E9 base SANS la migration 175 : le choix est gardé à l’écran et la case dit qu’il n’est pas encore enregistré ; « Accepter » l’envoie, comme avant', async ({ page }) => {
  await ouvrir(page, { agencesPosees: false });
  await coche(page).click();
  await expect(laCase(page)).toHaveAttribute('data-style', 'ici');
  await expect(zone(page).locator('[data-role="agence-en-attente"]')).toHaveText('Choisie, pas encore enregistrée : elle le sera avec la facture.');
  await expect(etat(page)).toHaveCount(0); // jamais « validée » pour un choix qui n'est pas dans la base
  await capturer(page, 'LC-E9-base-sans-175');
});

test('LC-E10 rien n’est proposé : « À choisir » et son ⓘ, ni étincelle ni coche', async ({ page }) => {
  await ouvrir(page, { agences: [AGENCES[1], AGENCES[2]].map((a) => ({ ...a, siret: a.siret.replace('5000', '7000') })), propositions: {} });
  await expect(laCase(page)).toHaveAttribute('data-style', 'afaire');
  await expect(laCase(page)).toHaveText(/À choisir/);
  await expect(laCase(page)).not.toContainText('✨');
  await expect(coche(page)).toHaveCount(0);
  await expect(zone(page).locator('.case-agence-ligne [data-role="info"]')).toBeVisible();
  await capturer(page, 'LC-E10-a-choisir');
});

test('LC-E11 la case « Catégorie » (étape Chantier, 24/12/2026) : la même liste ; ni coche ni menu d’étoile (l’IA n’y propose rien encore)', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="etape-ronds"] [data-rond="chantiers"]').click();
  const cat = page.locator('[data-bloc="etape-chantiers"] [data-role="toute-la-facture"]');
  await expect(cat).toBeVisible();
  await cat.locator('[data-role="case-ou"]').click();
  await menu(page).getByRole('option', { name: 'Stock', exact: true }).click();
  await cat.locator('[data-role="case-quoi"]').click();
  await expect(menu(page)).toHaveCount(1);
  await expect(menu(page).getByRole('option')).toHaveCount(9); // « À choisir » et les huit mots
  const rangee = cat.locator('[data-role="rangee-quoi"]');
  await expect(rangee.locator('[data-action="valider-case"], [data-role="etoile-categorie"] button[data-action]')).toHaveCount(0);
  await capturer(page, 'LC-E11-categories', cat);
});

test('LC-E13 « À choisir » dans la liste, comme sur « Chantiers » : la case se vide, c’est enregistré tout de suite, et on peut choisir de nouveau', async ({ page }) => {
  await ouvrir(page);
  await coche(page).click();
  await expect(etat(page)).toHaveText('validée par toi');
  await laCase(page).click();
  const entree = menu(page).getByRole('option', { name: 'À choisir', exact: true });
  await expect(menu(page).getByRole('option').first()).toHaveText('À choisir'); // rien n'est proposé : en premier
  await expect(zone(page).locator('.etape-case-zone > button')).toHaveCount(1); // pas de croix
  await menu(page).getByRole('searchbox').fill('Sud');
  await expect(entree).toHaveCount(0);
  await menu(page).getByRole('searchbox').fill('');
  await capturer(page, 'LC-E13-liste-a-choisir');
  await entree.click();
  await expect(laCase(page)).toHaveAttribute('data-style', 'afaire');
  await expect(laCase(page)).toHaveText(/À choisir/);
  await expect(etat(page)).toHaveCount(0);
  await expect(coche(page)).toHaveCount(0);
  expect(await appels(page, 'retirer_agence')).toEqual([{ facture_id: 'af1', agence_vue: 'ag1' }]);
  await capturer(page, 'LC-E13-remise-a-choisir');
  // En revenant : l'agence n'est plus enregistrée ; celle que la facture laisse deviner est de nouveau PROPOSÉE, jamais posée.
  await relire(page);
  await expect(laCase(page)).toHaveAttribute('data-style', 'proposee');
  // Une proposition s'écarte de la même façon, sans rien écrire (rien n'est enregistré).
  await laCase(page).click();
  await expect(menu(page).getByRole('option').nth(1)).toHaveText('À choisir'); // sous la proposition
  await entree.click();
  await expect(laCase(page)).toHaveAttribute('data-style', 'afaire');
  expect(await appels(page, 'retirer_agence')).toHaveLength(1);
  await laCase(page).click();
  await menu(page).getByRole('option', { name: /Agence Sud/ }).click();
  await expect(etat(page)).toHaveText('validée par toi');
  expect((await appels(page, 'poser_agence')).at(-1)).toEqual({ facture_id: 'af1', agence_vue: null, agence_id: 'ag2' });
});

test('LC-E14 « À choisir » : même libellé et même place sur « Chantiers » ; refus de la base dit sous la case ; absent quand la case ne peut pas être vidée', async ({ page }) => {
  await ouvrir(page);
  await coche(page).click();
  await expect(etat(page)).toHaveText('validée par toi');
  await page.evaluate(() => { window.__faux.refusAgence = { code: 'refus', message: 'Phrase de refus.' }; });
  await laCase(page).click();
  await menu(page).locator('[data-role="entree-a_choisir"]').click();
  await expect(zone(page).locator('[data-erreur="agence"]')).toHaveText('Phrase de refus.');
  await expect(laCase(page)).toContainText('Agence Nord');
  await ouvrirEtape(page);
  await etape(page).locator('[data-role="case-ou"]').first().click(); // toute la facture
  await expect(menu(page).locator('[data-role="entree-a_choisir"]')).toHaveText('À choisir');
  await capturer(page, 'LC-E14-chantiers-a-choisir', etape(page));
  await page.keyboard.press('Escape');
  await caseBon(page, '8812').click(); // un bon : « Comme au-dessus » à la place
  await expect(menu(page).locator('[data-role="entree-a_choisir"]')).toHaveCount(0);
});

test('LC-E15 facture qui compte, ou base sans 175 qui a déjà l’agence : pas d’entrée « À choisir »', async ({ page }) => {
  await ouvrir(page, { agencesPosees: false, factures: avecFiche().map((f) => (f.id === 'af1' ? { ...f, etablissement_id: 'ag1' } : f)) });
  await laCase(page).click();
  await expect(menu(page).getByRole('option', { name: /Agence Sud/ })).toBeVisible();
  await expect(menu(page).locator('[data-role="entree-a_choisir"]')).toHaveCount(0);
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'af5').etablissement_id = 'ag1'; location.hash = '#/achatsfactures/examiner/af5'; });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(etat(page)).toBeVisible();
  await laCase(page).click();
  await expect(menu(page).getByRole('option', { name: /Agence Sud/ })).toBeVisible();
  await expect(menu(page).locator('[data-role="entree-a_choisir"]')).toHaveCount(0);
});

// ------------------------------------------------------------ 177 : la mémoire de l'agence
const DEPOT = '12 rue du Dépôt 99001 Villessai';
test('MC-17 l’agence déjà choisie pour ce dépôt passe avant la déduction ; un autre choix dit à la porte ce qui était proposé', async ({ page }) => {
  await ouvrir(page, { agencesLues: { af1: { texte_lu: DEPOT, agence_proposee_id: 'ag2', raison: null } } });
  await expect(laCase(page)).toContainText('Agence Sud');
  await expect(laCase(page)).toHaveAttribute('data-style', 'proposee');
  await laCase(page).click();
  await menu(page).getByRole('option', { name: /Agence Ouest/ }).click();
  await expect(laCase(page)).toContainText('Agence Ouest');
  expect(await appels(page, 'poser_agence')).toEqual([{ facture_id: 'af1', agence_vue: null, agence_id: 'ag3', agence_proposee: 'ag2' }]);
});
test('MC-18 texte inconnu : la déduction d’avant, dite à la porte', async ({ page }) => {
  await ouvrir(page, { agencesLues: { af1: { texte_lu: DEPOT, agence_proposee_id: null, raison: 'inconnu' } } });
  await coche(page).click();
  await expect(etat(page)).toHaveText('validée par toi');
  expect(await appels(page, 'poser_agence')).toEqual([{ facture_id: 'af1', agence_vue: null, agence_id: 'ag1', agence_proposee: 'ag1' }]);
});
test('MC-18b étoile « sans IA » sur ce texte : rien n’est proposé', async ({ page }) => {
  await ouvrir(page, { agencesLues: { af1: { texte_lu: DEPOT, agence_proposee_id: null, raison: 'sans_ia' } } });
  await expect(laCase(page)).toContainText('À choisir');
  await laCase(page).click();
  await menu(page).getByRole('option', { name: /Agence Nord/ }).click();
  await expect(etat(page)).toHaveText('validée par toi');
  expect((await appels(page, 'poser_agence'))[0].agence_proposee).toBe('aucune');
});
