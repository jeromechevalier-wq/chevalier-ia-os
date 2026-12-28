// 190 (24/12/2026) : la mémoire des catégories dans l'étape « Chantier » : l'habitude d'un article est suggérée, jamais enregistrée sans clic ; le dernier choix gagne. Un test par critère (MC-E1 à MC-E12).
// Aucun réseau réel : _faux-affectation.js et _faux-categories.js. Données inventées (dépôt public). Captures (claires et sombres) seulement si CAPTURES_MC est donné (jamais commitées).
import { test, expect, attendreCalme } from './outils.js';
import { AGENCE, factures, A, ouvrirFiche, ronds, etape, caseBon, quoiFacture, quoiBon, ouvrirEtape, choisir, affectations } from './_faux-affectation.js';

const DOSSIER = process.env.CAPTURES_MC;
async function capturer(page, nom, haut) {
  if (!DOSSIER) return;
  await haut.evaluate((el) => { el.style.scrollMarginTop = '190px'; el.scrollIntoView({ block: 'start' }); });
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await attendreCalme(page, 200, 3000);
    await page.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}
let ordre = 10;
const ou = (niveau, cle, reponse, o = {}) => ({ facture_id: 'af1', question: 'ou', niveau, bon_numero: niveau === 'bon' ? cle : null, ligne_id: niveau === 'ligne' ? cle : null, ordre: (ordre += 1), reponse, chantier_id: null, origine: 'personne', cree_par: 'personne@exemple.test', ...o });
const quoi = (niveau, cle, categorie, o = {}) => ({ ...ou(niveau, cle, 'categorie', o), question: 'quoi', categorie });
const CHANTIER = () => ou('facture', null, 'chantier', { chantier_id: A });
// Les liens d'une base avec 178 : aucun texte lu ici, l'étoile est présente à chaque case.
const lienCh = (endroit, texte, o = {}) => ({ case_code: 'chantier', endroit, texte_lu: texte, ...o });

/** af1 : bon 8812 = lignes 1 à 3 (Sac de mortier, Treillis soudé, Parpaing 20), bon 8813 = lignes 4 et 5. `liens` : les habitudes de départ, par désignation. */
async function ouvrir(page, { id = 'af1', liens = {}, endroits = [CHANTIER()], categories = {}, ...o } = {}) {
  await ouvrirFiche(page, id, { liensIa: { af1: [], af4: [] }, agencesPosees: true, endroits, ...(categories === null ? {} : { categories: { liens, ...categories } }), ...o });
  await page.setViewportSize({ width: 1400, height: 900 });
  await ouvrirEtape(page);
}
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const rangLigne = (page, n) => etape(page).locator(`tr[data-etape-cle="ligne:af1-l${n}"]`);
const sousLigne = (page, n) => etape(page).locator(`tr[data-role="rang-etape"][data-etape-cle="ligne:af1-l${n}"]`);
const quoiLigne = (page, n) => rangLigne(page, n).locator('[data-role="case-quoi"]');
const habitude = (page, n) => rangLigne(page, n).locator('[data-role="habitude"]');
const coche = (endroit) => endroit.locator('.coche-valider');
const menu = (page) => page.locator('[data-role="menu-case"]');
const valider = (page) => etape(page).locator('[data-action="valider-propositions"]');
const gestes = async (page) => (await affectations(page)).filter((c) => c.question === 'quoi').map((c) => [c.niveau, c.bon_numero ?? c.ligne_id ?? null, c.reponse, c.categorie ?? null]);
const reglages = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/regler_mode_categorie').map((a) => a.corps));
const lien = (page, nom) => page.evaluate((n) => window.__categories.liens[n] ?? null, nom);
const MORTIER = 'Sac de mortier 25 kg';

test('MC-E1 l’habitude de l’article sous un bon d’une autre catégorie : suggérée toute seule, en pointillés, avec sa phrase ; rien n’est enregistré', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await expect(quoiLigne(page, 1)).toHaveText(/Matériaux/);
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'proposee');
  await expect(sousLigne(page, 1)).toContainText('à valider');
  await expect(habitude(page, 1)).toHaveText('D’habitude : Matériaux. Sans clic, la ligne reste en Fournitures.');
  await expect(coche(rangLigne(page, 1))).toHaveCount(1);
  await expect(rangBon(page, '8812').locator('[data-role="detailler"]')).toHaveText(/^Déplier/); // le bon n'est pas déplié
  await expect(quoiLigne(page, 2)).toHaveCount(0); // les autres lignes suivent, sans case
  await expect(sousLigne(page, 2)).toHaveCount(0); // 27/12/2026 : une ligne qui suit n'a rien sous elle
  expect(await gestes(page)).toEqual([]);
  await expect(etape(page).locator('.etape-case-rouge, .rouge')).toHaveCount(0);
  await capturer(page, '1-ligne-suggeree', rangBon(page, '8812'));
});

test('MC-E2 la coche enregistre la catégorie sur la ligne : « validée par toi »', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await coche(rangLigne(page, 1)).click();
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'ici');
  await expect(rangLigne(page, 1).locator('[data-role="categorie-propre"]')).toContainText('validée par toi');
  await expect(habitude(page, 1)).toHaveCount(0);
  expect(await gestes(page)).toEqual([['ligne', 'af1-l1', 'categorie', 'materiaux']]);
  expect((await lien(page, MORTIER)).suite).toBe(1);
  await capturer(page, '2-apres-la-coche', rangBon(page, '8812'));
});

test('MC-E3 la liste montre l’habitude en premier ; un autre choix la remplace', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await quoiLigne(page, 1).click();
  const entrees = await menu(page).getByRole('option').allTextContents();
  expect(entrees[0]).toBe('Matériaux (d’habitude)');
  expect(entrees[1]).toMatch(/^Comme le bon \(Fournitures\)$/i);
  expect(entrees.filter((e) => e.startsWith('Matériaux'))).toHaveLength(1);
  await capturer(page, '3-liste-ouverte', rangBon(page, '8812'));
  await menu(page).getByRole('option', { name: 'Outils', exact: true }).click();
  await expect(quoiLigne(page, 1)).toHaveText(/^\s*Outils/);
  expect(await lien(page, MORTIER)).toMatchObject({ categorie: 'outils', mode_ia: 'manuel', suite: 0 });
  expect(await page.evaluate(() => window.__categories.archives.map((l) => l.categorie))).toEqual(['materiaux']);
});

test('MC-E4 choisir la catégorie du bon, ou « Comme le bon » : rien d’écrit sur la ligne, et la suggestion disparaît', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'outils' }, 'Treillis soudé': { categorie: 'outils' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'materiaux')] });
  await choisir(page, quoiLigne(page, 1), 'Matériaux');
  await expect(quoiLigne(page, 1)).toHaveCount(0);
  await expect(sousLigne(page, 1)).toHaveCount(0);
  await quoiLigne(page, 2).click();
  await menu(page).locator('[data-role="entree-comme_au_dessus"]').click();
  await expect(quoiLigne(page, 2)).toHaveCount(0);
  expect(await page.evaluate(() => window.__faux.endroits.filter((e) => e.niveau === 'ligne').length)).toBe(0);
  expect([(await lien(page, MORTIER)).categorie, (await lien(page, 'Treillis soudé')).categorie]).toEqual(['materiaux', 'materiaux']);
});

test('MC-E5 un bon dont toutes les lignes ont la même habitude : UNE suggestion, sur le bon, comptée une fois ; des habitudes différentes : chaque ligne la sienne', async ({ page }) => {
  const m = { categorie: 'materiaux' };
  await ouvrir(page, { liens: { [MORTIER]: { ...m }, 'Treillis soudé': { ...m }, 'Parpaing 20': { ...m }, 'Isolant 100 mm': { ...m }, 'Bande adhésive': { categorie: 'fournitures' } } });
  await expect(quoiBon(page, '8812')).toHaveText(/Matériaux/);
  await expect(rangBon(page, '8812').locator('[data-role="rangee-quoi"]')).toContainText('à valider');
  for (const n of [1, 2, 3]) await expect(quoiLigne(page, n)).toHaveCount(0);
  await expect(quoiBon(page, '8813')).toHaveText(/À choisir/);
  await expect(quoiLigne(page, 4)).toHaveText(/Matériaux/);
  await expect(habitude(page, 4)).toHaveText('D’habitude : Matériaux. Sans clic, la ligne reste à choisir.');
  await expect(quoiLigne(page, 5)).toHaveText(/Fournitures/);
  await expect(valider(page)).toHaveText('✓ Valider les propositions (3)');
  await capturer(page, '7-suggestion-sur-un-bon', rangBon(page, '8812'));
  await coche(rangBon(page, '8812')).click();
  await expect(quoiBon(page, '8812')).toHaveAttribute('data-style', 'ici');
  expect(await gestes(page)).toEqual([['bon', '8812', 'categorie', 'materiaux']]);
  for (const nom of [MORTIER, 'Treillis soudé', 'Parpaing 20']) expect((await lien(page, nom)).suite).toBe(1);
});

test('MC-E6 pas de chantier : la case est grisée, sans suggestion ; le chantier choisi, elle paraît', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [] });
  await expect(etape(page).locator('[data-role="habitude"]')).toHaveCount(0);
  await expect(etape(page).locator('[data-style="proposee"]')).toHaveCount(0);
  await expect(valider(page)).toHaveCount(0);
  await choisir(page, caseBon(page, '8812'), 'chantier A');
  await expect(quoiLigne(page, 1)).toHaveText(/Matériaux/);
});

test('MC-E7 l’étoile grise : plus de suggestion pour cet article, la ligne suit son bon ; un choix ne change pas le lien', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await rangLigne(page, 1).locator('[data-role="etoile-ia"]').last().click();
  await expect(menu(page).locator('.menu-etoile-titre')).toHaveText(/^Les prochaines fois qu(e |’).+ facture «\s.+\s», pour la catégorie :$/);
  await expect(menu(page).locator('[data-mode="auto"]')).toContainText('Sera rempli sans clic quand l’automatique des catégories sera installé.');
  await capturer(page, '4-menu-de-l-etoile', rangBon(page, '8812'));
  await menu(page).locator('[data-mode="sans_ia"]').click();
  await expect(quoiLigne(page, 1)).toHaveCount(0);
  await expect(sousLigne(page, 1)).toHaveCount(0);
  expect(await reglages(page)).toEqual([{ id: `cat-${MORTIER}`, mode: 'sans_ia', mode_vu: 'manuel' }]);
  await rangBon(page, '8812').locator('[data-role="detailler"]').click();
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'dessus');
  await capturer(page, '6-etoile-grise', rangBon(page, '8812'));
  await choisir(page, quoiLigne(page, 1), 'Outils');
  expect(await lien(page, MORTIER)).toMatchObject({ categorie: 'materiaux', mode_ia: 'sans_ia', suite: 0 });
});

test('MC-E8 trois factures de suite : la question, une seule ; « Non » la retire ; « Oui » : étoile pleine', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux', suite: 2 }, 'Treillis soudé': { categorie: 'materiaux', suite: 3 } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  const question = etape(page).locator('[data-role="question-auto"]');
  await coche(rangLigne(page, 1)).click();
  await expect(question).toHaveCount(1); // le treillis attend son tour
  await expect(rangLigne(page, 1).locator('[data-role="question-auto"]')).toHaveText('Validé 3 fois de suite pour cet article. Toujours automatiquement ? Oui · Non');
  await capturer(page, '5-toujours-automatiquement', rangBon(page, '8812'));
  await question.locator('[data-action="auto-non"]').click();
  await expect(rangLigne(page, 1).locator('[data-role="question-auto"]')).toHaveCount(0);
  expect((await lien(page, MORTIER)).suite).toBe(0);
  await expect(rangLigne(page, 2).locator('[data-role="question-auto"]')).toHaveText(/^Validé 3 fois de suite/);
  await question.locator('[data-action="auto-oui"]').click();
  await expect(question).toHaveCount(0);
  expect(await reglages(page)).toEqual([{ id: `cat-${MORTIER}`, mode: 'manuel', mode_vu: 'manuel' }, { id: 'cat-Treillis soudé', mode: 'auto', mode_vu: 'manuel' }]);
  await expect(rangLigne(page, 2).locator('[data-role="etoile-ia"]').last()).toHaveAttribute('data-aspect', 'pleine');
});
test('MC-E8b les questions des chantiers passent d’abord', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux', suite: 3 } }, endroits: [ou('bon', '8812', 'chantier', { chantier_id: A }), quoi('bon', '8812', 'fournitures'), quoi('ligne', 'af1-l1', 'materiaux')],
    liensIa: { af1: [lienCh('bon:8812', 'chantier a', { lien_id: 'lien-1', choix_id: A, mode_ia: 'manuel', validations_de_suite: 3 })] } });
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(1);
  await expect(rangBon(page, '8812').locator('[data-role="question-auto"]')).toHaveCount(1);
});

test('MC-E9 l’étoile réglée avant le premier choix : le réglage attend, puis le lien naît avec lui', async ({ page }) => {
  await ouvrir(page, { endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await rangBon(page, '8812').locator('[data-role="detailler"]').click();
  await rangLigne(page, 1).locator('[data-role="etoile-ia"]').last().click();
  await menu(page).locator('[data-mode="auto"]').click();
  await expect(rangLigne(page, 1).locator('[data-role="etoile-en-attente"]')).toHaveText('Ton prochain choix sera retenu en automatique.');
  expect(await reglages(page)).toEqual([]);
  await choisir(page, quoiLigne(page, 1), 'Matériaux');
  await expect.poll(async () => (await lien(page, MORTIER))?.mode_ia).toBe('auto');
  expect(await reglages(page)).toEqual([{ id: 'cat-neuf-1', mode: 'auto', mode_vu: 'manuel' }]);
  await expect(rangLigne(page, 1).locator('[data-role="etoile-en-attente"]')).toHaveCount(0);
});

test('MC-E10 « Valider les propositions (n) » : les chantiers, puis les catégories, dans l’ordre ; un refus au milieu : ce qui est fait reste', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' }, 'Isolant 100 mm': { categorie: 'materiaux' }, 'Vis 6×100 (boîte)': { categorie: 'outils' } },
    endroits: [ou('bon', '8812', 'chantier', { chantier_id: A }), quoi('bon', '8812', 'fournitures'), ou('bon', '8813', 'chantier', { chantier_id: A })],
    propositions: { af1: [{ bon_numero: '8817', chantier_lu: 'chantier a', chantier_propose_id: A, source: 'nom' }] }, liensIa: { af1: [lienCh('bon:8817', 'chantier a')] } });
  // Le bon 8817 n'a pas encore de chantier : sa catégorie (« Outils » pour les vis) n'est pas comptée.
  await expect(valider(page)).toHaveText('✓ Valider les propositions (3)');
  await valider(page).click();
  await expect(quoiLigne(page, 4)).toHaveAttribute('data-style', 'ici');
  expect((await affectations(page)).map((c) => [c.question ?? 'ou', c.bon_numero ?? c.ligne_id])).toEqual([['ou', '8817'], ['quoi', 'af1-l1'], ['quoi', 'af1-l4']]);
  // Le chantier du 8817 validé, la suggestion de ses vis paraît.
  await expect(valider(page)).toHaveText('✓ Valider les propositions (1)');
});
test('MC-E10b un refus sur la première catégorie : le chantier validé reste, la phrase dit combien', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [ou('bon', '8812', 'chantier', { chantier_id: A }), quoi('bon', '8812', 'fournitures')],
    propositions: { af1: [{ bon_numero: '8817', chantier_lu: 'chantier a', chantier_propose_id: A, source: 'nom' }] }, liensIa: { af1: [lienCh('bon:8817', 'chantier a')] } });
  await page.evaluate(() => { window.__faux.refusQuoi = 'Cette facture vient de changer : recharge la page.'; });
  await valider(page).click();
  await expect(etape(page).locator('[data-role="erreur-validation"]')).toHaveText('1 proposition sur 2 validée : la suivante a été refusée. Cette facture vient de changer : recharge la page.');
  await expect(caseBon(page, '8817')).toHaveAttribute('data-style', 'ici');
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'proposee');
});

test('MC-E11 rien à retenir : étoile grise sans menu ; bon et facture : la bulle dit où elle se règle ; facture rejetée : tout se voit, rien ne se change', async ({ page }) => {
  await ouvrir(page, { categories: { sansCle: [MORTIER] }, endroits: [CHANTIER()] });
  await rangBon(page, '8812').locator('[data-role="detailler"]').click();
  await expect(rangLigne(page, 1).locator('button.etoile-ia-bouton')).toHaveCount(0);
  await expect(rangLigne(page, 2).locator('button.etoile-ia-bouton')).toHaveCount(1);
  for (const rang of [rangBon(page, '8812'), etape(page).locator('[data-role="toute-la-facture"]')]) {
    const etoile = rang.locator('[data-role="etoile-categorie"]');
    await expect(etoile.locator('button')).toHaveCount(0);
    await expect(etoile.locator('[title="L’étoile se règle sur la ligne de l’article."]')).toHaveCount(1);
  }
});
test('MC-E11b facture rejetée : la suggestion se lit, sans coche, sans menu ni question', async ({ page }) => {
  const rejetee = [{ ...CHANTIER(), facture_id: 'af4' }, { ...quoi('bon', '8812', 'fournitures'), facture_id: 'af4' }];
  await ouvrir(page, { id: 'af4', liens: { [MORTIER]: { categorie: 'materiaux', suite: 3 } }, endroits: rejetee, factures: factures() });
  const rang = etape(page).locator('tr[data-etape-cle="ligne:af4-l1"]');
  await expect(rang.locator('[data-role="case-quoi"]')).toHaveText(/Matériaux/);
  await expect(rang.locator('[data-role="case-quoi"]')).toBeDisabled();
  await expect(etape(page).locator('.coche-valider, button.etoile-ia-bouton, [data-role="question-auto"]')).toHaveCount(0);
  await expect(valider(page)).toHaveCount(0);
});
test('MC-E11c refus de l’étoile : la phrase sous la case ; le réglage ne bouge pas', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')], categories: { refusEtoile: { code: 'a_change', message: 'Ce réglage vient de changer. Recharge la page.' } } });
  await rangLigne(page, 1).locator('[data-role="etoile-ia"]').last().click();
  await menu(page).locator('[data-mode="auto"]').click();
  await expect(rangLigne(page, 1).locator('[data-role="erreur-etoile"]')).toHaveText('Ce réglage vient de changer. Recharge la page.');
});

test('MC-E12 base sans la migration, ou en panne : l’étape d’avant, sans erreur, étoile grise', async ({ page }) => {
  await ouvrir(page, { categories: null, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')] });
  await rangBon(page, '8812').locator('[data-role="detailler"]').click();
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'dessus');
  await expect(rangLigne(page, 1).locator('[data-role="etoile-categorie"]')).toHaveCount(1);
  await expect(etape(page).locator('.erreur, [data-role="habitude"]')).toHaveCount(0);
  await choisir(page, quoiLigne(page, 1), 'Outils');
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'ici');
});
test('MC-E12b la vue en panne : même chose ; les choix passent', async ({ page }) => {
  await ouvrir(page, { categories: { panne: true }, endroits: [CHANTIER()] });
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
  await choisir(page, quoiFacture(page), 'Matériaux');
  await expect(quoiFacture(page)).toHaveAttribute('data-style', 'ici');
  await expect(etape(page).locator('.erreur')).toHaveCount(0);
});
test('MC-E12c l’étape était en panne à l’ouverture ; la fiche se relit sans bruit après un autre geste : les suggestions arrivent avec les choix', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { liensIa: { af1: [] }, agencesPosees: true, agences: [AGENCE('50000000500008')], endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')], categories: { liens: { [MORTIER]: { categorie: 'materiaux' } } }, vuesEnPanne: true });
  await expect(ronds(page).locator('[data-etat="affectation-illisible"]')).toBeVisible();
  // Le geste sur l'agence est refusé (« vient de changer ») : la fiche se relit toute seule.
  await page.evaluate(() => { window.__faux.vuesEnPanne = false; window.__faux.refusAgence = { code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }; });
  await page.locator('[data-bloc="champs"] [data-champ="agence"] [data-action="valider-case"]').click();
  await expect(ronds(page).locator('[data-etat="affectation-illisible"]')).toHaveCount(0);
  await ouvrirEtape(page);
  await expect(quoiLigne(page, 1)).toHaveText(/Matériaux/);
});

test('MC-E13 une erreur de clic sur un bon, corrigée au même endroit : l’habitude qui vient de naître suit la correction', async ({ page }) => {
  await ouvrir(page);
  await choisir(page, quoiBon(page, '8812'), 'Outils');
  await expect.poll(async () => (await lien(page, MORTIER))?.categorie).toBe('outils');
  await choisir(page, quoiBon(page, '8812'), 'Matériaux');
  await expect.poll(async () => (await lien(page, MORTIER))?.categorie).toBe('materiaux');
  await expect(sousLigne(page, 1)).toHaveCount(0);
});

// ------------------------------------------------------------ 197 : l'automatique des catégories
const ROBOT = { cree_par: 'robot:regles' };

test('CA-E1 un bon posé par le robot : bord plein gris, « validée automatiquement »', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux', mode_ia: 'auto' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'materiaux', ROBOT)], categories: { automatique: true } });
  await expect(quoiBon(page, '8812')).toHaveText(/Matériaux/);
  await expect(quoiBon(page, '8812')).toHaveAttribute('data-style', 'auto');
  await expect(rangBon(page, '8812')).toContainText('validée automatiquement');
  await expect(coche(rangBon(page, '8812'))).toHaveCount(0);
  await capturer(page, '4-bon-pose-par-le-robot', rangBon(page, '8812'));
});

test('CA-E2 une ligne posée par le robot sous un bon d’une autre catégorie : sa case se montre seule et compte comme différente', async ({ page }) => {
  await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux', mode_ia: 'auto' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures'), quoi('ligne', 'af1-l1', 'materiaux', ROBOT)], categories: { automatique: true } });
  await expect(quoiLigne(page, 1)).toHaveText(/Matériaux/);
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'auto');
  await expect(rangLigne(page, 1).locator('[data-role="categorie-propre"]')).toContainText('validée automatiquement');
  await expect(rangBon(page, '8812').locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  await expect(quoiLigne(page, 2)).toHaveCount(0);
  expect(await gestes(page)).toEqual([]);
  await capturer(page, '5-ligne-posee-par-le-robot', rangBon(page, '8812'));
});

for (const [titre, automatique, phrase] of [['avec', true, 'est mis tout seul. Tu n’as rien à faire.'], ['sans', false, 'Sera rempli sans clic quand l’automatique des catégories sera installé.']]) {
  test(`CA-E3 le menu de l’étoile sur une base ${titre} l’automatique`, async ({ page }) => {
    await ouvrir(page, { liens: { [MORTIER]: { categorie: 'materiaux' } }, endroits: [CHANTIER(), quoi('bon', '8812', 'fournitures')], categories: { automatique } });
    await rangLigne(page, 1).locator('[data-role="etoile-ia"]').last().click();
    await expect(menu(page).locator('[data-mode="auto"]')).toContainText(phrase);
    if (automatique) await expect(menu(page)).not.toContainText('sera installé');
    await capturer(page, `6-menu-etoile-${titre}`, rangBon(page, '8812'));
  });
}


// 232 : la catégorie DÉDUITE du compte de l'article (proposée sans lien : `lien_id` vide). Même dessin qu'une habitude ; un seul mot change : « suggéré ».
test('PC-E1 une catégorie déduite sur une ligne : proposée en pointillés, « Suggéré : … », la liste dit « (suggéré) », l’étoile est celle d’un article sans lien ; la coche l’enregistre et le lien naît', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await ouvrir(page, { categories: { deduites: { [MORTIER]: 'materiaux' } } });
  await expect(quoiLigne(page, 1)).toHaveText(/Matériaux/);
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'proposee');
  await expect(sousLigne(page, 1)).toContainText('à valider');
  await expect(habitude(page, 1)).toHaveText('Suggéré : Matériaux. Sans clic, la ligne reste à choisir.');
  await expect(rangLigne(page, 1).locator('[data-role="etoile-lien"] [data-role="etoile-ia"]')).toHaveCount(1); // l'étoile « pas encore de lien » se dessine, sans erreur
  await expect(quoiLigne(page, 2)).toHaveCount(0);
  await expect(valider(page)).toHaveText('✓ Valider les propositions (1)');
  expect(await gestes(page)).toEqual([]); // rien n'est enregistré sans clic
  await quoiLigne(page, 1).click();
  const entrees = await menu(page).getByRole('option').allTextContents();
  expect(entrees[0]).toBe('Matériaux (suggéré)');
  expect(entrees.filter((e) => e.startsWith('Matériaux'))).toHaveLength(1);
  await capturer(page, 'PC-1-categorie-deduite', rangBon(page, '8812'));
  await page.keyboard.press('Escape');
  await coche(rangLigne(page, 1)).click();
  await expect(quoiLigne(page, 1)).toHaveAttribute('data-style', 'ici');
  await expect(rangLigne(page, 1).locator('[data-role="categorie-propre"]')).toContainText('validée par toi');
  await expect(habitude(page, 1)).toHaveCount(0);
  expect(await gestes(page)).toEqual([['ligne', 'af1-l1', 'categorie', 'materiaux']]);
  expect(await lien(page, MORTIER)).toMatchObject({ categorie: 'materiaux', mode_ia: 'manuel' }); // le lien naît du geste de la personne
  expect(erreurs).toEqual([]);
});

test('PC-E2 toutes les lignes d’un bon ont la même catégorie déduite : proposée UNE fois, sur le bon, « (suggéré) » ; une habitude à côté garde « d’habitude » ; « Valider les propositions » enregistre', async ({ page }) => {
  await ouvrir(page, { liens: { 'Isolant 100 mm': { categorie: 'outils' } }, categories: { deduites: { [MORTIER]: 'materiaux', 'Treillis soudé': 'materiaux', 'Parpaing 20': 'materiaux' } } });
  await expect(quoiBon(page, '8812')).toHaveText(/Matériaux/);
  for (const n of [1, 2, 3]) await expect(quoiLigne(page, n)).toHaveCount(0);
  await quoiBon(page, '8812').click();
  expect((await menu(page).getByRole('option').allTextContents())[0]).toBe('Matériaux (suggéré)');
  await page.keyboard.press('Escape');
  await expect(habitude(page, 4)).toHaveText('D’habitude : Outils. Sans clic, la ligne reste à choisir.');
  await quoiLigne(page, 4).click();
  expect((await menu(page).getByRole('option').allTextContents())[0]).toBe('Outils (d’habitude)');
  await page.keyboard.press('Escape');
  await capturer(page, 'PC-2-deduite-sur-un-bon', rangBon(page, '8812'));
  await expect(valider(page)).toHaveText('✓ Valider les propositions (2)');
  await valider(page).click();
  await expect(valider(page)).toHaveCount(0);
  expect(await gestes(page)).toEqual([['bon', '8812', 'categorie', 'materiaux'], ['ligne', 'af1-l4', 'categorie', 'outils']]);
  expect([(await lien(page, MORTIER)).categorie, (await lien(page, 'Parpaing 20')).categorie]).toEqual(['materiaux', 'materiaux']); // les articles du bon apprennent le choix
});
