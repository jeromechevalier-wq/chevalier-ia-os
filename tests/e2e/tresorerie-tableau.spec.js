// Module Trésorerie, PR 3 : l'écran « Trésorerie » (tableau par mois, LECTURE SEULE). Un test par critère du brief (le nom commence par T-PR3.<n>, numérotation du brief §9) et une capture par critère
// visible, à comparer aux dessins 1 (écran principal), 8 (étiquettes d'échéance) et 9 (onglet d'un mois passé). Format ordinateur seulement (pas de version téléphone). Aucun réseau réel : la porte est
// un faux réseau (tests/e2e/_tresorerie-faux.js), dont les réponses sont calculées par les vraies règles du serveur. Captures dans tests/e2e/captures/tresorerie/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules, extra = {}) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules, ...extra } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const rangees = (page) => page.locator('tr[data-echeance]');
const noms = (page) => rangees(page).evaluateAll((trs) => trs.map((t) => t.querySelector('[data-role="numero"]')?.textContent?.trim()));
const eurosTotal = (centimes) => (centimes / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });   // le total en euros, comme le formateur de l'écran (js/modules/tresorerie/logique.js, non importable ici)
const ligneDe =(page, texte) => page.locator('tr[data-echeance]', { hasText: texte });
const tout = (page) => page.locator('[data-module="tresorerie"]');
// PR C (16/12/2026) : les 8 boutons de filtre sont remplacés par la liste « <vue> ▾ » de la barre commune (titre de la page).
const titreVue = (page) => tout(page).locator('[data-action="ouvrir-vues"]');
const entreeVue = (page, nom) => page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first();
async function choisirVue(page, nom) {
  await titreVue(page).click();
  await entreeVue(page, nom).click();
  await expect(titreVue(page)).toContainText(nom);
}

async function ouvrir(page, options = {}, { modules = ['tresorerie'], compte = JEROME, extra = {} } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(modules, extra);
  const reponses = await poserFauxTresorerie(page, options);
  await connecter(page, compte, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="tresorerie"] [data-role="corps"] table, [data-module="tresorerie"] [data-etat="vide"], [data-module="tresorerie"] [data-etat="erreur"], [data-module="tresorerie"] [data-role="tresorerie-acces"]')).toBeVisible();
  return reponses;
}

/** Contraste (rapport de luminance) entre le texte d'un élément et son fond réel, mesuré dans la page : toute couleur CSS (y compris color-mix) est ramenée en RVB par un canvas. */
function contrasteDe(page, selecteur) {
  return page.evaluate((sel) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const el = document.querySelector(sel);
    if (!el) return null;
    let fond = [255, 255, 255];
    const pile = [];
    for (let n = el; n; n = n.parentElement) pile.push(n);
    for (const n of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(n).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); }
    const t = rvba(getComputedStyle(el).color);
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const [a, b] = [lum(t), lum(fond)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  }, selecteur);
}

// ————— T-PR3.24 menu et droits —————
test('T-PR3.24 menu : une entrée « Trésorerie » dans son propre bloc quand le module est allumé ; aucune sinon', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(1);
  await expect(titreVue(page)).toHaveText(/Tout\s*▾/);   // PR C : le titre de la page est la vue (« Tout ▾ »), plus « Trésorerie »
  await capturer(page, 'T-PR3.24-menu');
});
test('T-PR3.24 menu : sans le module dans le champ « modules », aucune entrée et « Page introuvable » à l\'adresse directe', async ({ page }) => {
  await semerModules(['achatsfactures']);
  await poserFauxTresorerie(page);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(0);
  await expect(page.locator('[data-module="tresorerie"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__lectures)).toBe(0);
});
test('T-PR3.24 menu : un compte de la maison NON listé dans comptes_tresorerie : ni entrée, ni route (aucune lecture)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(['tresorerie', 'achatsfactures'], { comptes_tresorerie: [] });
  await poserFauxTresorerie(page);
  await connecter(page, CHARLES, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(0);
  await expect(page.locator('[data-module="tresorerie"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__lectures)).toBe(0);
  await capturer(page, 'T-PR3.24-compte-non-liste');
});
test('T-PR3.24 menu : un compte de la maison listé dans comptes_tresorerie voit l\'entrée et l\'écran', async ({ page }) => {
  await ouvrir(page, {}, { modules: ['tresorerie', 'achatsfactures'], compte: CHARLES, extra: { comptes_tresorerie: [CHARLES] } });
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(1);
  await expect(tout(page).locator('table')).toBeVisible();
});

// ————— T-PR3.25 ouverture —————
test('T-PR3.25 ouverture (PR C) : titre « Tout ▾ », « Copie de secours : jamais faite ⓘ » dans la barre d\'état, retards par un rond rouge sur « À payer en retard » dans la liste des vues (plus de bandeau), plus de rangée de boutons ; onglet du mois choisi', async ({ page }) => {
  await ouvrir(page);
  await expect(titreVue(page)).toHaveText(/Tout\s*▾/);
  await expect(page.locator('[data-role="barre-etat"] [data-role="copie"]')).toContainText('Copie de secours : jamais faite');
  await expect(page.locator('[data-role="copie"] .bouton-info')).toHaveCount(1);
  await expect(page.locator('[data-role="bandeau"]')).toHaveCount(0);   // version A du 16/12 : le bandeau rouge disparaît…
  await titreVue(page).click();
  const retard = page.locator('#menu-vues [data-vue="en_retard"]');   // … l'information est dans la liste des vues : un rond rouge avec le nombre
  await expect(retard.locator('[data-role="rond"]')).toHaveAttribute('data-couleur', 'rouge');
  await expect(retard.locator('[data-role="rond"]')).toContainText('1');
  await expect(retard).toContainText('100,00');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-bouton], [data-role="filtres"]')).toHaveCount(0);   // plus de rangée de 8 boutons
  await expect(page.locator('[data-module="tresorerie"] select')).toHaveCount(1);   // PR D2 : un seul menu déroulant, « Trier par » de la barre commune
  await expect(page.locator('[data-module="tresorerie"] .selecteur-tri select')).toHaveCount(1);
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveAttribute('aria-selected', 'true');
  await capturer(page, 'T-PR3.25-ouverture-sombre');
});

// ————— T-PR3.26 tableau —————
test('T-PR3.26 tableau : colonnes et ordre, mots et couleurs des états (IMPAYÉ gris italique, PAYÉ bleu, à recevoir vert avec +, DÉLÉGATION), nom écrit une fois par société', async ({ page }) => {
  await ouvrir(page);
  // 16/12 : la case du coin (au-dessus des numéros de ligne), ÉTAT et RÉGLÉ LE réunis à l'écran, « RÉGLÉ PAR ».
  const colonnes = await page.locator('thead th:visible').allInnerTexts();
  expect(colonnes.map((c) => c.trim())).toEqual(['', 'FOURN. / CLIENT', 'N° FACTURE', 'NOTE', 'DATE', 'MONTANT TTC', 'ÉCHÉANCE', 'ÉTAT', 'RÉGLÉ PAR']);
  expect((await noms(page)).slice(0, 3)).toEqual(['FA-505', 'FA-101', 'FA-202']);   // alphabétique (société A : échéance du 15/09 puis du 30/09, puis société B), l'ordre est celui du serveur
  const impaye = ligneDe(page, 'FA-101');
  await expect(impaye.locator('[data-role="mot-etat"]')).toHaveText('IMPAYÉ');
  expect(await impaye.locator('td').nth(1).evaluate((td) => getComputedStyle(td).fontStyle)).toBe('italic');
  await expect(ligneDe(page, 'FA-404').locator('[data-role="mot-etat"]')).toHaveText('PAYÉ');
  await expect(ligneDe(page, 'FC-77').locator('[data-role="mot-etat"]')).toHaveText('à encaisser');
  await expect(ligneDe(page, 'FC-77').locator('[data-role="montant"]')).toHaveText(/^\+1[\s  ]000,00$/);
  await expect(ligneDe(page, 'FA-202').locator('[data-role="montant"]')).toHaveText(/^-1[\s  ]000,00$/);
  await expect(ligneDe(page, 'FA-303').locator('[data-role="mot-etat"]')).toHaveText('DÉLÉGATION');
  await expect(ligneDe(page, 'FA-202').locator('[data-role="mot-etat"]')).toHaveText('à payer');
  const fonds = await page.evaluate(() => ['impaye', 'paye', 'a_recevoir', 'delegation', 'a_payer'].map((e) => getComputedStyle(document.querySelector(`tr[data-etat="${e}"] td[data-role="montant"]`)).backgroundColor));
  expect(new Set(fonds).size, 'cinq états, cinq fonds différents').toBe(5);
  await capturer(page, 'T-PR3.26-tableau-sombre');
});
test('T-PR3.26 tableau : les parts d\'une facture : « 1 sur 3 » sous le numéro', async ({ page }) => {
  const parts = [1, 2, 3].map((rang) => ligne({ ligne_id: 'trois', rang, nb_parts: 3, numero: 'FA-900', date_echeance: `2026-12-${20 + rang}`, date_saisie: `2026-12-${20 + rang}` }));
  await ouvrir(page, { lignes: [...LIGNES(), ...parts] });
  await expect(page.locator('[data-role="parts"]')).toHaveText(['1 sur 3', '2 sur 3', '3 sur 3']);
});
// 17/12/2026 : le nom répété n'est plus une case vide : il s'écrit en gris clair (classe « tresorerie-nom-repete ») ; la première ligne de la société garde le nom normal.
test('T-PR3.26 tableau : un nom répété (casse comprise) est marqué « répété » sur les lignes suivantes, la première ligne de la société garde le nom normal', async ({ page }) => {
  const deux = [ligne({ nom: 'Société Z', numero: 'Z-1', date_echeance: '2026-12-21', date_saisie: '2026-12-21' }), ligne({ nom: 'société z', numero: 'Z-2', date_echeance: '2026-12-22', date_saisie: '2026-12-22' })];
  await ouvrir(page, { lignes: deux });
  expect(await noms(page)).toEqual(['Z-1', 'Z-2']);
  await expect(page.locator('td[data-role="nom"] .tresorerie-nom-texte')).toHaveCount(2);
  await expect(page.locator('td.tresorerie-nom-repete')).toHaveCount(1);
  await expect(ligneDe(page, 'Z-1').locator('td[data-role="nom"]')).not.toHaveClass(/tresorerie-nom-repete/);
  await expect(ligneDe(page, 'Z-2').locator('td[data-role="nom"]')).toHaveClass(/tresorerie-nom-repete/);
});

// ————— NG1 (17/12/2026, décision du fondateur) : le nom de la société répété s'écrit en gris clair, toujours cliquable —————
for (const theme of ['clair', 'sombre']) {
  test(`NG1 (${theme}) deux lignes de la même société à la suite : la seconde montre le nom en gris (classe des noms répétés, contraste ≥ 4,5:1), garde ⚠ urgent, et un clic ouvre SA facture`, async ({ page }) => {
    const lignes = [
      ligne({ nom: 'Société G', numero: 'G-1', date_echeance: '2026-12-21', date_saisie: '2026-12-21', montant_signe: -30000 }),
      ligne({ nom: 'Société G', numero: 'G-2', date_echeance: '2026-12-22', date_saisie: '2026-12-22', montant_signe: -20000, urgent: true }),
    ];
    await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
    await ouvrir(page, { lignes });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await attendreCalme(page);
    const premiere = ligneDe(page, 'G-1').locator('td[data-role="nom"]');
    const seconde = ligneDe(page, 'G-2').locator('td[data-role="nom"]');
    await expect(premiere).not.toHaveClass(/tresorerie-nom-repete/);
    await expect(seconde).toHaveClass(/tresorerie-nom-repete/);
    const lien = seconde.locator('button[data-role="lien-societe"]');
    await expect(lien).toHaveText('Société G');
    await expect(lien).toHaveAttribute('title', 'Société G');
    await expect(lien).toHaveClass(/tresorerie-lien/);
    await expect(seconde.locator('[data-role="urgent"]')).toHaveCount(1);   // le signe urgent reste dans la case du nom
    await expect(ligneDe(page, 'G-2').locator('td[data-role="numero"] [data-role="urgent"]')).toHaveCount(0);   // et n'est plus doublé dans la case du n°
    // Gris : une autre couleur que le nom de la première ligne, lisible (≥ 4,5:1 sur le fond réel de la case).
    const couleur = (loc) => loc.locator('button[data-role="lien-societe"]').evaluate((b) => getComputedStyle(b).color);
    expect(await couleur(seconde)).not.toBe(await couleur(premiere));
    const idG2 = await ligneDe(page, 'G-2').getAttribute('data-echeance');
    const contraste = await contrasteDe(page, `tr[data-echeance="${idG2}"] td[data-role="nom"] button[data-role="lien-societe"]`);
    expect(contraste, 'contraste du nom répété').toBeGreaterThanOrEqual(4.5);
    await capturer(page, `NG1-nom-repete-gris-${theme}`);
    await lien.click();
    const fen = page.locator('.dialogue-tresorerie');
    await expect(fen.getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
    await expect(fen.locator('[data-role="choix-facture"] input:checked')).toHaveValue(idG2);
    await expect(fen.locator('[data-role="apercu"]')).toContainText('200,00');
  });
}

// ————— T-PR3.27 onglets —————
test('T-PR3.27 onglets : de janvier 2026 au dernier mois, onglet courant repéré ; un mois passé montre l\'impayée en gris IMPAYÉ avec « 76 j » ; l\'onglet cliqué est visible ; la bande défile seule', async ({ page }) => {
  await ouvrir(page);
  const onglets = page.locator('[data-role="onglets"] button[data-mois]');
  expect(await onglets.count()).toBe(12);
  await expect(onglets.first()).toHaveAttribute('data-mois', '2026-01');
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveClass(/courant/);
  await expect(page.locator('[data-role="onglet-prevision"]')).toHaveCount(0);   // PR C : plus d'onglet PRÉVISION (la page « Solde à venir » a sa propre adresse)
  await page.locator('button[data-mois="2026-09"]').click();
  await expect(page.locator('button[data-mois="2026-09"]')).toHaveAttribute('aria-selected', 'true');
  const impaye = ligneDe(page, 'FA-101');
  await expect(impaye.locator('[data-role="mot-etat"]')).toHaveText('IMPAYÉ');
  await expect(impaye.locator('[data-role="etiquette"]')).toContainText('76 j');
  await expect(ligneDe(page, 'FA-505').locator('[data-role="mention-etat"]')).toHaveText('payée en déc.');
  const visible = await page.locator('button[data-mois="2026-09"]').evaluate((b) => { const r = b.getBoundingClientRect(); const bande = b.parentElement.getBoundingClientRect(); return r.left >= bande.left - 1 && r.right <= bande.right + 1; });
  expect(visible, 'l\'onglet cliqué est visible dans la bande').toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'la page ne défile jamais en travers').toBe(true);
  await capturer(page, 'T-PR3.27-onglet-mois-passe-sombre');
});

// ————— T-PR3.28 vues (PR C : la liste « <vue> ▾ » remplace les 8 boutons ; Urgent, Cotisations et TVA retirés, la marque ⚠ urgent reste) —————
test('T-PR3.28 vues : une vue filtre la liste ; « Tout » la rend ; un onglet de mois garde la vue du mois (« À payer en novembre 26 »)', async ({ page }) => {
  await ouvrir(page);
  const total = await rangees(page).count();
  await expect(rangees(page).filter({ has: page.locator('[data-role="urgent"]') })).toHaveCount(1);   // la marque ⚠ urgent reste sur la ligne
  await choisirVue(page, 'À encaisser en décembre 26');
  await expect(rangees(page)).toHaveCount(1);
  await capturer(page, 'T-PR3.28-a-encaisser-sombre');
  await choisirVue(page, 'Tout');
  await expect(rangees(page)).toHaveCount(total);
  await choisirVue(page, 'À payer en décembre 26');
  await page.locator('button[data-mois="2026-11"]').click();
  await expect(titreVue(page)).toContainText('À payer en novembre 26');
});
test('T-PR3.28 vues : « À payer en retard » et « Sans date » : une lecture « tous les mois », avec leur titre, et leurs nombres', async ({ page }) => {
  await ouvrir(page);
  await titreVue(page).click();
  await expect(page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]')).toContainText('1');
  await expect(page.locator('#menu-vues [data-vue="en_retard"]')).toContainText('100,00');
  await expect(page.locator('#menu-vues [data-vue="sans_date"] [data-role="rond"]')).toContainText('1');
  await expect(entreeVue(page, 'Tout')).toContainText('complet');
  await page.keyboard.press('Escape');
  await choisirVue(page, 'À payer en retard');
  await expect(tout(page).locator('[data-role="sous-titre"]')).toHaveText(/^tous les mois · 1 facture · /);
  await expect(rangees(page)).toHaveCount(1);
  await expect(page.locator('[data-role="onglets"] button[aria-selected="true"]')).toHaveCount(0);
  await choisirVue(page, 'Sans date');
  await expect(tout(page).locator('[data-role="sous-titre"]')).toHaveText(/^tous les mois · 1 facture · dont à payer /);
  await expect(rangees(page)).toHaveCount(1);
});
test('T-PR3.28 vues : retards (rond rouge sur « À payer en retard »), une facture comptée une fois ; ses lignes reportées sont marquées', async ({ page }) => {
  await ouvrir(page);
  await titreVue(page).click();
  await expect(page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]')).toContainText('1');
  await page.keyboard.press('Escape');
  await expect(page.locator('tr[data-report="true"]')).toHaveCount(1);
  await expect(page.locator('tr[data-etat="impaye"]')).toHaveCount(1);
});

// ————— T-PR3.29 étiquettes —————
test('T-PR3.29 étiquettes : « 5 j » rouge, « dans 4 j » orange, « dans 30 j » gris, « aujourd\'hui », « traite dans 12 j » rouge ; aucune sur une ligne payée ; lisibles sans la couleur', async ({ page }) => {
  const dates = (d) => ({ date_echeance: d, date_saisie: d });
  const lignes = [
    ligne({ nom: 'Société R', numero: 'R-5', ...dates('2026-12-10') }), ligne({ nom: 'Société P', numero: 'P-4', ...dates('2026-12-19') }),
    ligne({ nom: 'Société J', numero: 'J-0', ...dates('2026-12-15') }), ligne({ nom: 'Société T', numero: 'T-12', moyen: 'traite', ...dates('2026-12-27') }),
    ligne({ nom: 'Société L', numero: 'L-30', ...dates('2027-01-14') }), ligne({ nom: 'Société S', numero: 'S-0', ...dates('2026-12-02'), regle_le: '2026-12-03' }),
  ];
  await ouvrir(page, { lignes });
  const etiquette = (numero) => ligneDe(page, numero).locator('[data-role="etiquette"]');
  await expect(etiquette('R-5')).toContainText('5 j');
  await expect(etiquette('R-5')).toHaveAttribute('data-genre', 'retard');
  await expect(etiquette('R-5')).toContainText('5 jours de retard');
  await expect(etiquette('P-4')).toContainText('dans 4 j');
  await expect(etiquette('P-4')).toHaveAttribute('data-genre', 'proche');
  await expect(etiquette('J-0')).toContainText('aujourd’hui');
  await expect(etiquette('T-12')).toContainText('traite dans 12 j');
  await expect(etiquette('T-12')).toHaveAttribute('data-genre', 'traite');
  await expect(ligneDe(page, 'S-0').locator('[data-role="etiquette"]')).toHaveCount(0);
  await capturer(page, 'T-PR3.29-etiquettes-sombre');
  await page.locator('button[data-mois="2027-01"]').click();
  await expect(etiquette('L-30')).toContainText('dans 30 j');
  await expect(etiquette('L-30')).toHaveAttribute('data-genre', 'loin');
  const fonds = await page.evaluate(() => ['retard', 'proche', 'loin'].map((g) => { const e = document.querySelector(`[data-genre="${g}"]`); return e ? getComputedStyle(e).backgroundColor : null; }));
  expect(fonds[2]).not.toBeNull();
  expect(fonds[2]).not.toBe(fonds[0]);
});

// ————— T-PR3.30 totaux —————
test('T-PR3.30 totaux : trois totaux sous le tableau (ceux du serveur), la délégation hors du total à payer ; un clic sur la ligne « Délégation » ne montre que ces lignes, un second clic la décoche', async ({ page }) => {
  const reponses = await ouvrir(page);
  const t = reponses['|mois'].totaux;
  await expect(page.locator('[data-role="total-a-payer"]')).toContainText(eurosTotal(t.a_payer));
  await expect(page.locator('[data-role="total-a-recevoir"]')).toContainText(eurosTotal(t.a_recevoir));
  await expect(page.locator('[data-role="total-delegation"]')).toContainText(eurosTotal(t.delegation));
  expect(t.a_payer).toBe(130000);
  expect(t.delegation).toBe(10000);
  await capturer(page, 'T-PR3.30-pied-sombre');
  const avant = await rangees(page).count();
  await page.locator('[data-role="total-delegation"]').click();
  await expect(titreVue(page)).toContainText('Délégation (payée par les clients)');
  await expect(rangees(page)).toHaveCount(1);
  await page.locator('[data-role="total-delegation"]').click();
  await expect(titreVue(page)).toHaveText(/Tout\s*▾/);
  await expect(rangees(page)).toHaveCount(avant);
});

// ————— T-PR3.31 filtre PAR —————
test('T-PR3.31 filtre PAR (fenêtre commune A14) : cases VIR, PREL, CB, CHQ, TRAITE, (non renseigné) avec leur nombre, « Tout sélectionner » et une recherche ; garder VIR retire les autres lignes, les totaux suivent les lignes affichées ; la fenêtre n\'est jamais coupée', async ({ page }) => {
  await ouvrir(page);
  const pied = await page.locator('[data-role="pied"]').innerText();
  await page.locator('[data-role="entonnoir"]').click();
  const fenetre = page.locator('[data-role="fenetre-colonne"]');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('input[type="checkbox"]')).toHaveCount(7);   // « Tout sélectionner » + 6 valeurs (A14)
  await expect(fenetre.locator('label')).toHaveText(['Tout sélectionner', /^VIR \(\d+\)$/, /^PREL \(\d+\)$/, /^CB \(\d+\)$/, /^CHQ \(\d+\)$/, /^TRAITE \(\d+\)$/, /^\(non renseigné\) \(\d+\)$/]);
  await expect(fenetre.locator('input[type="search"]')).toBeVisible();   // A14 : la même fenêtre pour toutes les colonnes (recherche comprise)
  await expect(page.locator('[data-module="tresorerie"] select')).toHaveCount(1);   // PR D2 : un seul menu déroulant, « Trier par » de la barre commune
  await expect(page.locator('[data-module="tresorerie"] .selecteur-tri select')).toHaveCount(1);
  const boite = await fenetre.boundingBox();
  expect(boite.y + boite.height, 'la liste tient dans la fenêtre du navigateur').toBeLessThanOrEqual(900);
  const coupee = await fenetre.evaluate((f) => { let n = f.parentElement; while (n && n !== document.body) { if (getComputedStyle(n).overflowY !== 'visible' && n.scrollHeight > n.clientHeight + 1 && n.contains(f) && f.getBoundingClientRect().bottom > n.getBoundingClientRect().bottom) return true; n = n.parentElement; } return false; });
  expect(coupee, 'aucun parent ne coupe la liste').toBe(false);
  await capturer(page, 'T-PR3.31-filtre-par-liste-sombre');
  const avant = await rangees(page).count();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect.poll(() => rangees(page).count()).toBeLessThan(avant);
  await expect(page.locator('tr[data-echeance]:not(:has([data-role="par"]:has-text("VIR")))')).toHaveCount(0);
  // A14 (brief du 16/12) : la barre d'état donne les totaux des lignes AFFICHÉES ; « Totaux des lignes affichées ».
  expect(await page.locator('[data-role="pied"]').innerText()).not.toBe(pied);
  await expect(page.locator('[data-role="pied-titre"]')).toHaveText('Totaux des lignes affichées :');
});
test('T-PR3.31 filtre PAR : un filtre qui vide la liste garde l\'en-tête du tableau (on peut le retirer)', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="entonnoir"]').click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « TRAITE », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'TRAITE' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(page.locator('[data-etat="vide"]')).toContainText('Rien ici.');
  await expect(page.locator('thead th:visible')).toHaveCount(9);
  await expect(page.locator('[data-role="entonnoir"]')).toBeVisible();
});

// ————— T-PR3.32 bulles ⓘ —————
test('T-PR3.32 bulles : un clic sur le ⓘ de chaque case manquante ouvre la bulle au texte exact ; aucun « – » sans ⓘ', async ({ page }) => {
  const manquants = [
    ligne({ nom: 'Société N1', numero: 'N-1', date_echeance: null, date_saisie: null }),
    ligne({ nom: 'Société N2', numero: null, date_echeance: '2026-12-21', date_saisie: '2026-12-21' }),
    ligne({ nom: 'Société N3', numero: 'N-3', date_piece: null, date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
    ligne({ nom: 'Société N4', origine: 'achats', numero: null, date_echeance: '2026-12-23', date_saisie: '2026-12-23' }),
    ligne({ nom: 'Société N5', numero: 'N-5', a_confirmer: true, date_echeance: '2026-12-24', date_saisie: '2026-12-24' }),
    ligne({ nom: 'Société N6', numero: 'N-6', moyen: null, date_echeance: '2026-12-26', date_saisie: '2026-12-26' }),
    ligne({ nom: 'Société N7', numero: 'N-7', date_piece: '2026-12-30', date_lue: '2026-12-24', date_saisie: null, date_echeance: '2026-12-24' }),
  ];
  await ouvrir(page, { lignes: manquants });
  const bulle = async (cible, texte) => {
    await cible.locator('.bouton-info').first().click();
    await expect(cible.locator('[data-role="bulle-info"], [data-role="bulle-date-a-verifier"]').first()).toBeVisible();
    await expect(cible.locator('[data-role="bulle-info"], [data-role="bulle-date-a-verifier"]').first()).toHaveText(texte);
    await page.keyboard.press('Escape');
  };
  await bulle(ligneDe(page, 'N-1').locator('[data-role="echeance"]'), 'Pas de date de paiement. Ajoute-la avec « Changer la date ».');
  await bulle(ligneDe(page, 'Société N2').locator('[data-role="numero"]'), 'Numéro de facture non renseigné.');
  await bulle(ligneDe(page, 'N-3').locator('[data-role="date"]'), 'Date de la facture non renseignée.');
  await bulle(ligneDe(page, 'Société N4').locator('[data-role="numero"]'), 'La facture n’a pas pu être lue. À compléter dans les Achats.');
  await bulle(ligneDe(page, 'N-5').locator('[data-role="a-confirmer"]'), 'Repris de la fois d’avant. Corrige-le si besoin.');
  await bulle(ligneDe(page, 'N-6').locator('[data-role="par"]'), 'Moyen de paiement non renseigné.');
  await bulle(ligneDe(page, 'N-7').locator('[data-role="echeance"]'), 'Date lue à vérifier : elle semble éloignée de la date de la facture.');
  const sansInfo = await page.locator('[data-role="donnee-manquante"]').evaluateAll((els) => els.filter((e) => !e.querySelector('.bouton-info')).length);
  expect(sansInfo, 'aucun « – » sans ⓘ').toBe(0);
  await ligneDe(page, 'N-1').locator('[data-role="echeance"] .bouton-info').click();
  await capturer(page, 'T-PR3.32-bulle-ouverte-sombre');
});

// ————— T-PR3.33 cas vides —————
test('T-PR3.33 cas vides : « Aucune facture ce mois-ci. » ; une vue sans résultat dit « Rien ici. » (0 €)', async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-mois="2026-02"]').click();
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune facture ce mois-ci.');
  await capturer(page, 'T-PR3.33-mois-vide-sombre');
  await page.locator('button[data-mois="2026-09"]').click();
  await choisirVue(page, 'À encaisser en septembre 26');   // aucune facture à encaisser en septembre
  await expect(page.locator('[data-etat="vide"]')).toContainText('Rien ici.');
  await expect(tout(page).locator('[data-role="sous-titre"]')).toHaveText(/^0 facture · 0,00/);
  await capturer(page, 'T-PR3.33-filtre-sans-resultat-sombre');
});
test('T-PR3.33 cas vides : aucun retard : pas de bandeau, la vue « À payer en retard » reste dans la liste, sans rond', async ({ page }) => {
  await ouvrir(page, { lignes: [ligne({ nom: 'Société A', numero: 'OK-1', date_echeance: '2026-12-20', date_saisie: '2026-12-20' })] });
  await expect(page.locator('[data-role="bandeau"]')).toHaveCount(0);
  await titreVue(page).click();
  await expect(page.locator('#menu-vues [data-vue="en_retard"], #menu-vues [role="menuitem"]:has-text("À payer en retard")').first()).toBeVisible();
  await expect(page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]')).toHaveCount(0);   // aucun retard : pas de rond rouge
  await capturer(page, 'T-PR3.33-aucun-retard-sombre');
});

// ————— T-PR3.34 erreurs —————
test('T-PR3.34 erreurs : refus du serveur : le texte vient du code (jamais « Reconnecte-toi » pour un compte non autorisé)', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Cet écran est réservé aux personnes autorisées.' } });
  await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toContainText('réservé aux personnes autorisées');
  await expect(page.locator('[data-module="tresorerie"]')).not.toContainText('Reconnecte-toi');
  await expect(page.locator('[data-module="tresorerie"] table')).toHaveCount(0);
  await capturer(page, 'T-PR3.34-droit-refuse-sombre');
}, ATTENDUES);
test('T-PR3.34 erreurs : migration absente : message clair, pas de « Réessayer »', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 503, code: 'non_installe', message: 'x' } });
  await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toContainText('pas encore installée');
  await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
  await capturer(page, 'T-PR3.34-non-installee-sombre');
}, ATTENDUES);
test('T-PR3.34 erreurs : erreur de base : « Réessayer » relit', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 500, code: 'erreur_base', message: 'x' } });
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await capturer(page, 'T-PR3.34-erreur-base-sombre');
  const avant = await page.evaluate(() => window.__lectures);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect.poll(() => page.evaluate(() => window.__lectures)).toBeGreaterThan(avant);
}, ATTENDUES);
test('T-PR3.34 erreurs : un 401 sans code à nous (jeton périmé) : l\'écran d\'accès « Revérifier », pas « Réessaie dans un instant » en boucle', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 401, code: 'acces_refuse', message: 'x' } });
  await expect(page.locator('[data-role="tresorerie-acces"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revérifier' })).toBeVisible();
  await expect(page.locator('[data-module="tresorerie"]')).not.toContainText('Réessaie dans un instant');
  await capturer(page, 'T-PR3.34-jeton-perime-sombre');
}, ATTENDUES);
test('T-PR3.34 erreurs : connexion à la base non réglée : l\'écran d\'accès avec « Ouvrir la connexion à la base »', async ({ page }) => {
  await ouvrir(page, { sansConnexion: true });
  await expect(page.locator('[data-role="tresorerie-acces"][data-etat="non-regle"]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ouvrir la connexion à la base' })).toBeVisible();
  expect(await page.evaluate(() => window.__lectures)).toBe(0);
  await capturer(page, 'T-PR3.34-connexion-non-reglee-sombre');
});
test('T-PR3.34 erreurs : un mois mémorisé dont l\'onglet a disparu (demande_invalide) : l\'écran repart du mois courant, une seule fois, sans boucle', async ({ page }) => {
  await ouvrir(page, { sansMois: ['2026-11'] });
  const avant = await page.evaluate(() => window.__lectures);
  await page.locator('button[data-mois="2026-11"]').click();
  await expect.poll(() => page.evaluate(() => window.__lectures)).toBe(avant + 2);   // la lecture refusée, puis la relecture du mois courant
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toHaveCount(0);
  await expect(rangees(page).first()).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__lectures), 'aucune lecture de plus : pas de boucle').toBe(avant + 2);
}, ATTENDUES);

// ————— T-PR3.35 lecture seule —————
test('T-PR3.35 lecture seule : aucun champ, aucun crayon dans le tableau ; les seuls appels à la porte sont des POST de tresorerie_lire_tableau', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-module="tresorerie"] table input, [data-module="tresorerie"] table textarea, [data-module="tresorerie"] table select')).toHaveCount(0);
  await expect(page.locator('[data-module="tresorerie"] table [data-action="modifier"], [data-module="tresorerie"] table .icone-pencil, [data-module="tresorerie"] table [contenteditable]')).toHaveCount(0);   // aucun crayon, rien d'éditable
  await expect(page.locator('[data-role="excel"]')).toBeVisible();   // PR 7 : « Excel » existe ; on ne clique pas ici (il appellerait la porte de l'export, essayée dans tresorerie-excel.spec.js)
  const appels = await page.evaluate(() => window.__appels);
  expect(appels.length).toBeGreaterThan(0);
  expect(appels.every((a) => ['/action/tresorerie_lire_tableau', '/action/tresorerie_lire_doublons', '/rest/v1/rpc/lister_preferences_personnes'].includes(a.chemin) && a.methode === 'POST')).toBe(true);   // T2 : le bandeau des doublons est une LECTURE de plus ; PR C : « Mes vues » aussi (lecture des préférences par personne)
});

// ————— T-PR3.36 clair et sombre —————
for (const [mode, theme] of [['clair', 'clair'], ['sombre', 'sombre']]) {
  test(`T-PR3.36 ${mode} : toute la page est lisible (les mots portent le sens, le contraste du texte tient)`, async ({ page }) => {
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.locator('button[data-mois="2026-09"]').click();
    await expect(ligneDe(page, 'FA-101')).toBeVisible();
    await page.locator('button[data-mois="2026-12"]').click();
    await expect(ligneDe(page, 'FA-202')).toBeVisible();
    const cibles = {
      'en-tête': 'thead th:not(.feuille-excel-num)', 'titre de la vue': '[data-action="ouvrir-vues"] .bouton-vue-nom', 'phrase sous le titre': '[data-role="sous-titre"]', 'bouton Filtres': '[data-action="filtres"]',
      'à payer': 'tr[data-etat="a_payer"] [data-role="mot-etat"]', PAYÉ: 'tr[data-etat="paye"] [data-role="mot-etat"]',
      'à recevoir': 'tr[data-etat="a_recevoir"] [data-role="mot-etat"]', DÉLÉGATION: 'tr[data-etat="delegation"] [data-role="mot-etat"]', 'étiquette proche': '[data-genre="proche"]', 'pied': '[data-role="total-a-payer"]', onglet: '.tresorerie-onglet.actif',
    };
    const faibles = [];
    for (const [nom, sel] of Object.entries(cibles)) { const c = await contrasteDe(page, sel); if (c === null || c < 3) faibles.push(`${nom} : ${c === null ? 'absent' : c.toFixed(2)}`); }
    expect(faibles, `contraste du texte (3 au moins) en ${mode}`).toEqual([]);
    await capturer(page, `T-PR3.36-${mode}-decembre`);
    await page.locator('button[data-mois="2026-09"]').click();
    await expect(ligneDe(page, 'FA-101')).toBeVisible();
    const impaye = await contrasteDe(page, 'tr[data-etat="impaye"] [data-role="mot-etat"]');
    expect(impaye, `IMPAYÉ (gris italique) lisible en ${mode}`).toBeGreaterThanOrEqual(3);
    await capturer(page, `T-PR3.36-${mode}-septembre`);
  });
}

// ————— T-PR3.37 textes —————
test('T-PR3.37 textes : ce que l\'écran affiche ne contient ni prénom, ni « CRM », ni nom de client', async ({ page }) => {
  await ouvrir(page);
  const texte = await page.locator('[data-module="tresorerie"]').innerText();
  expect(texte).not.toMatch(/\bCRM\b/i);
  expect(texte).not.toMatch(/jérôme|jerome/i);
});

// ————— T-PR3.39 urgent —————
test('T-PR3.39 urgent : une ligne urgente porte ⚠ après le nom avec le mot « urgent » pour les lecteurs d\'écran (le bouton « Urgent » est retiré, PR C)', async ({ page }) => {
  await ouvrir(page);
  const urgente = ligneDe(page, 'FA-202');
  await expect(urgente.locator('[data-role="nom"] [data-role="urgent"]')).toHaveCount(1);
  await expect(urgente.locator('[data-role="urgent"] .sr-only')).toHaveText('urgent');
  await expect(page.locator('button[data-bouton="urgent"]')).toHaveCount(0);
  await expect(ligneDe(page, 'FA-101').locator('[data-role="urgent"]')).toHaveCount(0);
  await capturer(page, 'T-PR3.39-urgent-sombre');
});

// ————— T-PR3.40 boutons prêts (PR C : « ⬇ <fichier>.xlsx » et « + Ajouter ▾ » ; « Imprimer » retiré : Ctrl+P ; « Modifier une facture » : clic sur une ligne) —————
test('T-PR3.40 boutons : « ⬇ <fichier>.xlsx » n’est pas grisé, plus de « + Ajouter » en haut (ni aria-disabled, ni « Bientôt disponible ») ; plus de bouton « Imprimer » ni « Modifier une facture »', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="ajouter"]')).toHaveCount(0); // créer : « + Nouveau », à gauche
  for (const role of ['excel']) {
    const b = page.locator(`[data-role="${role}"]`);
    await expect(b).toBeEnabled();
    await expect(b).not.toHaveAttribute('aria-disabled', 'true');
    await expect(b).not.toHaveAttribute('title', 'Bientôt disponible');
  }
  await expect(page.locator('[data-module="tresorerie"] [data-role="bientot"]')).toHaveCount(0);
  await expect(page.locator('[data-role="excel"]')).toContainText('tresorerie.xlsx');
  await expect(page.locator('[data-role="imprimer"], [data-role="modifier-facture"], [data-role="ajouter-facture"]')).toHaveCount(0);
  await capturer(page, 'T-PR3.40-boutons-prets-sombre');
});

// ————— T-PR3.41 filtre PAR visible —————
test('T-PR3.41 filtre RÉGLÉ PAR visible : entonnoir et en-tête teinté, étiquette « Réglé par : VIR ✕ » retirable ; le filtre survit au changement d\'onglet et de vue', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="entonnoir"]').click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(page.locator('[data-role="entonnoir"]')).toHaveClass(/actif/);
  if (await page.locator('[data-role="filtres-groupes"]').count() && !(await page.locator('[data-role="liste-filtres"]').count())) await page.locator('[data-role="filtres-groupes"]').click();   // A14 : pastilles regroupées en « N filtres ▾ » quand elles ne tiennent pas au bout de la rangée
  await expect(page.locator('[data-role="pastille-par"]')).toContainText('Réglé par : VIR');
  await expect(page.locator('th[data-colonne="par"]')).toHaveClass(/feuille-excel-th-filtre--actif/);
  await capturer(page, 'T-PR3.41-pastille-sombre');
  await choisirVue(page, 'À payer en décembre 26');
  if (await page.locator('[data-role="filtres-groupes"]').count() && !(await page.locator('[data-role="liste-filtres"]').count())) await page.locator('[data-role="filtres-groupes"]').click();   // A14 : pastilles regroupées en « N filtres ▾ » quand elles ne tiennent pas au bout de la rangée
  await expect(page.locator('[data-role="pastille-par"]')).toBeVisible();
  await page.locator('button[data-mois="2026-09"]').click();
  if (await page.locator('[data-role="filtres-groupes"]').count() && !(await page.locator('[data-role="liste-filtres"]').count())) await page.locator('[data-role="filtres-groupes"]').click();   // A14 : pastilles regroupées en « N filtres ▾ » quand elles ne tiennent pas au bout de la rangée
  await expect(page.locator('[data-role="pastille-par"]')).toBeVisible();
  await expect(page.locator('[data-role="entonnoir"]')).toHaveClass(/actif/);
  await page.locator('[data-role="pastille-par"]').click();
  await expect(page.locator('[data-role="pastille-par"]')).toHaveCount(0);
  await expect(page.locator('[data-role="entonnoir"]')).not.toHaveClass(/actif/);
});

// ————— T1 : la vraie course entre deux clics —————
test('T-PR3.28 course : un clic sur un onglet pendant une lecture encore en attente : seule la dernière réponse s\'affiche, même quand la première arrive après', async ({ page }) => {
  await ouvrir(page, { retarde: ['2026-11'] });
  await page.locator('button[data-mois="2026-11"]').click();   // lecture retenue par le faux serveur
  await expect.poll(() => page.evaluate(() => typeof window.__liberer)).toBe('function');
  await page.locator('button[data-mois="2026-10"]').click();
  await expect(page.locator('button[data-mois="2026-10"]')).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => window.__liberer());   // la réponse de novembre arrive APRÈS celle d'octobre
  await page.waitForTimeout(300);
  await expect(page.locator('button[data-mois="2026-10"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('button[data-mois="2026-11"]')).toHaveAttribute('aria-selected', 'false');
});
