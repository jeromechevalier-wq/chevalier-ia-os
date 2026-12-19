// Module Trésorerie, PR C (16/12/2026, dessins validés « écran complet » et « ronds ») : la barre des listes de l'Échéancier. Un test par critère du brief (le nom commence par C<n>) et une capture
// par critère visible, à comparer aux dessins. Format ordinateur seulement. Aucun réseau réel : faux réseau (tests/e2e/_tresorerie-faux.js) dont les réponses sont calculées par les vraies règles
// du serveur (vues, montants et ronds compris). Captures dans tests/e2e/captures/tresorerie-barre/ (jamais commitées). Données inventées (« Société A », 100 / 1 000 €).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-barre/', import.meta.url));
/** Capture de la zone de l'écran seulement (le menu de gauche est coupé), pour la comparer au dessin. */
async function capturer(page, nom) {
  const x = await page.evaluate(() => Math.round(document.querySelector('[data-module="tresorerie"]')?.getBoundingClientRect().left ?? 0));
  const { width, height } = page.viewportSize();
  const gauche = Math.max(0, x - 16);
  // Thème clair pour comparer au dessin (sauf la capture « sombre », qui pose son thème elle-même).
  if (!nom.endsWith('-sombre')) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, clip: { x: gauche, y: 0, width: width - gauche, height }, animations: 'disabled' });
}
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ecran = (page) => page.locator('[data-module="tresorerie"]');
const titre = (page) => ecran(page).locator('[data-action="ouvrir-vues"]');
const sousTitre = (page) => ecran(page).locator('[data-role="sous-titre"]');
const rangees = (page) => page.locator('tr[data-echeance]');
const entree = (page, nom) => page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
const ligneVue = (page, id) => page.locator(`#menu-vues [data-vue="${id}"]`);
const sansEspaces = (t) => String(t).replace(/[\s  ]+/g, ' ').trim();

async function ouvrir(page, options = {}, { modules = ['tresorerie'], preferences = null } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(modules);
  if (preferences) await poserFauxPreferences(page, preferences);
  const reponses = await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(ecran(page).locator('[data-role="corps"] table, [data-etat="vide"], [data-etat="erreur"], [data-role="tresorerie-acces"]').first()).toBeVisible();
  return reponses;
}
async function choisirVue(page, nom) {
  await titre(page).click();
  await entree(page, nom).click();
  await expect(titre(page)).toContainText(nom);
}

test('C1 à l\'ouverture : « Tout ▾ », la phrase « N lignes », l\'onglet du mois actif ; plus de titre « Trésorerie », de boutons de titre, de 8 boutons de filtre ni d\'onglet PRÉVISION', async ({ page }) => {
  const r = await ouvrir(page);
  await expect(titre(page)).toHaveText(/Tout\s*▾/);
  await expect(sousTitre(page)).toHaveText(`${r['|mois'].vues.tout.nb} factures`);   // le même nombre que le rond : des factures (décision du 16/12)
  await expect(ecran(page).locator('.tresorerie-onglet.actif')).toHaveAttribute('data-mois', '2026-12');
  await expect(page.getByRole('heading', { name: 'Trésorerie', level: 1 })).toHaveCount(0);
  await expect(ecran(page).locator('[data-bouton]')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="onglet-prevision"]')).toHaveCount(0);
  for (const mot of ['Urgent', 'Cotisations', 'TVA', 'Imprimer']) await expect(ecran(page).getByRole('button', { name: mot, exact: true })).toHaveCount(0);
  await expect(ecran(page).getByRole('searchbox', { name: 'Rechercher une ligne' }).or(ecran(page).getByPlaceholder('Rechercher une ligne'))).toBeVisible();
  await expect(ecran(page).locator('[data-action="filtres"]')).toHaveText('Filtres');
  await capturer(page, 'C1-ouverture');
});

test('C2 la liste des vues : 9 vues dans l\'ordre, leur montant, les ronds rouge / orange / gris avec leur nombre, aucun rond à 0, ⓘ sur les deux « sous 7 jours »', async ({ page }) => {
  const lignes = [
    ...LIGNES(),
    ligne({ nom: 'Société I', numero: 'FA-606', date_echeance: '2026-12-18', date_saisie: '2026-12-18', montant_signe: -10000 }),
  ];
  const r = await ouvrir(page, { lignes });
  const vues = r['|mois'].vues;
  await titre(page).click();
  const noms = await page.locator('#menu-vues [role="menuitem"]').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  const ordre = ['Tout', 'À encaisser en retard', 'À payer en retard', 'À payer sous 7 jours', 'À encaisser sous 7 jours', 'Lettres de change à 30 jours', 'À payer en décembre 26', 'À encaisser en décembre 26', 'Sans date'];
  expect(noms.filter((n) => ordre.some((o) => n.startsWith(o))).map((n) => ordre.find((o) => n.startsWith(o)))).toEqual(ordre);
  await expect(entree(page, 'Tout')).toContainText('complet');
  await expect(ligneVue(page, 'en_retard').locator('[data-role="rond"]')).toHaveAttribute('data-couleur', 'rouge');
  await expect(ligneVue(page, 'en_retard').locator('[data-role="rond"]')).toContainText(String(vues.en_retard.nb));
  expect(sansEspaces(await ligneVue(page, 'en_retard').locator('.menu-pop-nombre').textContent())).toBe(sansEspaces((vues.en_retard.total / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })));
  await expect(ligneVue(page, 'a_payer_7j').locator('[data-role="rond"]')).toHaveAttribute('data-couleur', 'orange');
  await expect(ligneVue(page, 'sans_date').locator('[data-role="rond"]')).toHaveAttribute('data-couleur', 'gris');
  expect(vues.a_encaisser_en_retard.nb).toBe(0);
  await expect(page.locator('#menu-vues [data-vue="a_encaisser_en_retard"] [data-role="rond"]')).toHaveCount(0);
  await expect(ligneVue(page, 'a_payer_7j').locator('.bouton-info')).toHaveCount(1);
  await expect(ligneVue(page, 'a_encaisser_7j').locator('.bouton-info')).toHaveCount(1);
  await expect(page.locator('#menu-vues').getByText('Mes vues')).toHaveCount(0);   // aucune vue enregistrée : pas de groupe vide
  await expect(page.locator('#menu-vues [data-action="enregistrer-vue"]')).toBeVisible();
  // Relecture Fable : chaque vue du groupe a ses deux cases (rond, ⓘ), vides au besoin ; les montants finissent tous au même bord droit.
  await expect(page.locator('#menu-vues .menu-vue-riche')).toHaveCount(9);
  await expect(page.locator('#menu-vues .menu-vue-riche [data-role="case-rond"]')).toHaveCount(9);
  await expect(page.locator('#menu-vues .menu-vue-riche [data-role="case-info"]')).toHaveCount(9);
  const bords = await page.locator('#menu-vues .menu-vue-riche .menu-pop-nombre').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)));
  expect(bords.length).toBe(9);
  expect(new Set(bords).size).toBe(1);
  // PR « milliers » : un montant de 1 000 € ou plus s'écrit comme dans le tableau (« 1 000,00 € » : espace insécable des milliers), jamais « 1000,00 € ».
  const montants = await page.locator('#menu-vues .menu-vue-riche .menu-pop-nombre').allTextContents();
  expect(montants.filter((m) => /\d{4,}/.test(m))).toEqual([]);
  expect(montants.some((m) => /\d\u00a0\d{3},\d{2}\u00a0€/.test(m))).toBe(true);
  expect(montants.some((m) => m.includes('\u202f'))).toBe(false);
  await capturer(page, 'C2-menu-clair');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'sombre'));
  await capturer(page, 'C2-menu-sombre');
});

test('C3 « À payer en retard » : titre, « tous les mois · … », onglets cachés, la barre d\'état ne bouge pas', async ({ page }) => {
  const r = await ouvrir(page);
  const avant = await ecran(page).locator('[data-role="barre-etat"]').boundingBox();
  await choisirVue(page, 'À payer en retard');
  await expect(sousTitre(page)).toHaveText(/^tous les mois · \d+ factures? · /);
  // Le montant de la phrase est celui de la liste des vues (le serveur), au centime près.
  const total = r['|mois'].vues.en_retard.total;
  expect(Number.isInteger(total)).toBe(true);
  expect(sansEspaces(await sousTitre(page).textContent())).toContain(sansEspaces((total / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })));
  await expect(ecran(page).locator('button.tresorerie-onglet')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="onglets-barre"]')).toHaveAttribute('data-cache', 'true');
  const apres = await ecran(page).locator('[data-role="barre-etat"]').boundingBox();
  expect(Math.abs(apres.y - avant.y)).toBeLessThanOrEqual(2);
  const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/tresorerie_lire_tableau').map((a) => a.corps.vue));
  expect(appels.at(-1)).toBe('en_retard');
  await capturer(page, 'C3-en-retard');
});

test('C16 9e vue « Lettres de change à 30 jours » : les deux sens dans la liste, le montant « dont à payer » ne compte que la part à payer, ⓘ présent', async ({ page }) => {
  const lignes = [
    ligne({ nom: 'Société L1', numero: 'LC-1', moyen: 'traite', date_echeance: '2027-01-05', date_saisie: '2027-01-05', montant_signe: -10000 }),
    ligne({ nom: 'Société L2', numero: 'LC-2', moyen: 'traite', sens: 'client', date_echeance: '2027-01-08', date_saisie: '2027-01-08', montant_signe: 30000 }),
    ligne({ nom: 'Société L3', numero: 'LC-3', moyen: 'traite', date_echeance: '2027-01-20', date_saisie: '2027-01-20', montant_signe: -5000 }),
  ];
  const r = await ouvrir(page, { lignes });
  await choisirVue(page, 'Lettres de change à 30 jours');
  await expect(rangees(page)).toHaveCount(2);
  await expect(rangees(page).filter({ hasText: 'Société L1' })).toHaveCount(1);
  await expect(rangees(page).filter({ hasText: 'Société L2' })).toHaveCount(1);
  expect(r['|mois'].vues.lettres_30j.total).toBe(10000);
  await expect(sousTitre(page)).toContainText('2 factures');
  expect(sansEspaces(await sousTitre(page).textContent())).toContain('dont à payer 100,00');
  await titre(page).click();
  await expect(ligneVue(page, 'lettres_30j').locator('.bouton-info')).toHaveCount(1);
  await capturer(page, 'C16-lettres-30-jours');
});

test('C4 « À payer en <mois> » suit le mois affiché', async ({ page }) => {
  const lignes = [...LIGNES(), ligne({ nom: 'Société N', numero: 'FA-11', date_echeance: '2026-11-20', date_saisie: '2026-11-20', montant_signe: -10000 })];
  await ouvrir(page, { lignes });
  await choisirVue(page, 'À payer en décembre 26');
  await ecran(page).locator('.tresorerie-onglet[data-mois="2026-11"]').click();
  await expect(titre(page)).toContainText('À payer en novembre 26');
  await expect(rangees(page).filter({ hasText: 'Société N' })).toHaveCount(1);
});

test('C5 la recherche cherche dans la vue affichée (société, montant), la phrase dit « 1 facture sur N »', async ({ page }) => {
  const r = await ouvrir(page);
  const n = r['|mois'].lignes.length;
  const nf = r['|mois'].vues.tout.nb;
  const champ = ecran(page).getByPlaceholder('Rechercher une ligne');
  await champ.fill('Société B');
  await expect(rangees(page)).toHaveCount(1);
  await expect(sousTitre(page)).toHaveText(`1 facture sur ${nf}`);
  await champ.fill('1000');
  await expect(rangees(page).filter({ hasText: 'Société B' })).toHaveCount(1);
  await capturer(page, 'C5-recherche');
  await champ.fill('');
  await expect(rangees(page)).toHaveCount(n);
});

test('C6 « Filtres » : la liste des colonnes ouvre la fenêtre de la colonne ; pastille et compte', async ({ page }) => {
  await ouvrir(page);
  const filtres = ecran(page).locator('[data-action="filtres"]');
  await filtres.click();
  await page.locator('#menu-filtres [role="menuitem"]').filter({ hasText: 'RÉGLÉ PAR' }).click();
  const fenetre = page.locator('.feuille-excel-fenetre-colonne');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('label').filter({ hasText: /^VIR/ }).first().click();
  await fenetre.getByRole('button', { name: 'OK' }).click();
  await expect(filtres.locator('.compteur-filtres')).toHaveText('1');
  const pastille = ecran(page).locator('[data-role="pastille-par"]');
  await expect(pastille).toContainText('VIR');
  await capturer(page, 'C6-filtre');
  await pastille.click();
  await expect(filtres.locator('.compteur-filtres')).toHaveCount(0);
});

test('C7 le bouton d\'export porte le nom du fichier téléchargé', async ({ page }) => {
  await ouvrir(page);
  const bouton = ecran(page).locator('[data-role="excel"]');
  await expect(bouton).toHaveText('2026-12-15 tresorerie.xlsx');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(telechargement.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
});

test('C8 « + Ajouter ▾ » est le seul bouton jaune et ouvre « Un décaissement » / « Un encaissement »', async ({ page }) => {
  await ouvrir(page);
  await expect(ecran(page).locator('.bouton-principal')).toHaveCount(1);
  const ajouter = ecran(page).locator('[data-role="ajouter"]');
  await ajouter.click();
  await expect(page.locator('#menu-ajouter [role="menuitem"]')).toHaveText(['↘ Un décaissement', '↗ Un encaissement']);
  await capturer(page, 'C8-menu-ajouter');
  await page.locator('#menu-ajouter [role="menuitem"]').first().click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Ajouter un décaissement' })).toBeVisible();
  await page.keyboard.press('Escape');
  await ajouter.click();
  await page.locator('#menu-ajouter [role="menuitem"]').nth(1).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Ajouter un encaissement' })).toBeVisible();
});

for (const [menu, societe, avoir, mot] of [
  ['décaissement', 'Société A', false, 'Décaissement à un fournisseur'],
  ['décaissement', 'Société E', true, 'Décaissement à un client'],
  ['encaissement', 'Société E', false, 'Encaissement d’un client'],
  ['encaissement', 'Société A', true, 'Encaissement d’un fournisseur'],
]) {
  test(`C9 ${menu} + ${societe} : avoir ${avoir} envoyé à la porte, la phrase grise le dit`, async ({ page }) => {
    await ouvrir(page);
    await ecran(page).locator('[data-role="ajouter"]').click();
    await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: menu }).click();
    const d = page.getByRole('dialog');
    const choix = d.locator('[data-role="choix-societe"]');
    const valeur = await choix.locator('option').filter({ hasText: new RegExp(`^${societe}$`) }).first().getAttribute('value');
    await choix.selectOption(valeur);
    await expect(d.locator('[data-role="phrase-sens"]')).toContainText(mot);
    await expect(d.locator('[data-role="saisie-avoir"]')).toHaveCount(0);
    await d.locator('[data-role="saisie-montant"]').fill('100');
    if (avoir && societe === 'Société E') await capturer(page, 'C9-avoir-decaissement-client');
    if (avoir && societe === 'Société A') await capturer(page, 'C9-avoir-encaissement-fournisseur');
    await d.getByRole('button', { name: /Enregistrer/ }).click();
    await expect.poll(() => page.evaluate(() => (window.__ecritures ?? []).find((e) => e.nom === 'tresorerie_ajouter_ligne')?.corps?.avoir)).toBe(avoir);
  });
}

test('C9 nouvelle société : le sens est proposé selon le menu (encaissement → client)', async ({ page }) => {
  await ouvrir(page);
  await ecran(page).locator('[data-role="ajouter"]').click();
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: 'encaissement' }).click();
  const d = page.getByRole('dialog');
  await d.locator('[data-role="choix-societe"]').selectOption('__nouvelle__');
  await expect(d.locator('[data-role="sens"] input[value="client"]')).toBeChecked();
  await expect(d.locator('[data-role="phrase-sens"]')).toContainText('Encaissement d’un client');
  // Relecture Fable : les mots suivent le sens (argent qui rentre).
  await expect(d.getByText('À encaisser le', { exact: true })).toBeVisible();
  await expect(d.getByText('Réglé par', { exact: true })).toBeVisible();
  await expect(d.getByText('Cet encaissement revient ?', { exact: true })).toBeVisible();
  await expect(d.getByText('À payer le', { exact: true })).toHaveCount(0);
  await expect(d.getByText('Cette dépense revient ?', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await ecran(page).locator('[data-role="ajouter"]').click();
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: 'décaissement' }).click();
  await expect(d.getByText('À payer le', { exact: true })).toBeVisible();
  await expect(d.getByText('Payée par', { exact: true })).toBeVisible();
  await expect(d.getByText('Cette dépense revient ?', { exact: true })).toBeVisible();
});

test('C10 restent : clic sur une ligne → « Modifier une facture », ⚠ urgent, « Retirées », Délégation (un clic filtre, un second revient), légende, numéros', async ({ page }) => {
  await ouvrir(page);
  await expect(rangees(page).filter({ hasText: 'Société B' }).locator('[data-role="urgent"]')).toHaveCount(1);
  await expect(ecran(page).locator('[data-role="lien-retirees"]')).toBeVisible();
  await expect(ecran(page).locator('[data-role="legende"]')).toBeVisible();
  await expect(ecran(page).locator('[data-role="numero-ligne"]').first()).toBeVisible();
  const delegation = ecran(page).locator('[data-role="total-delegation"]');
  await delegation.click();
  await expect(titre(page)).toContainText('Délégation (payée par les clients)');
  await expect(rangees(page)).toHaveCount(1);
  await delegation.click();
  await expect(titre(page)).toContainText('Tout');
  await rangees(page).filter({ hasText: 'Société B' }).first().click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
});

test('C11 la copie de secours est dans la barre d\'état, après « Retirées », sur une seule ligne (1280 px)', async ({ page }) => {
  await ouvrir(page, { copie: { derniere: { jour: '2026-12-14' }, nb_copies: 3 } });
  const barre = ecran(page).locator('[data-role="barre-etat"]');
  const copie = barre.locator('[data-role="copie"]');
  await expect(copie).toContainText('14/12');
  const boites = await barre.evaluate((b) => [...b.querySelectorAll('[data-role="lien-retirees"], [data-role="copie"], [data-role="total-delegation"]')].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, h: r.height })));
  expect(boites[1].x).toBeGreaterThan(boites[0].x);
  expect(Math.abs(boites[2].y - boites[0].y)).toBeLessThanOrEqual(4);   // une seule ligne : les totaux à la hauteur de « Retirées »
  await capturer(page, 'C11-copie-barre-etat');
});

test('C11 copie jamais faite : « jamais faite » suivi du ⓘ', async ({ page }) => {
  await ouvrir(page, { copie: { derniere: null, nb_copies: 0 } });
  await expect(ecran(page).locator('[data-role="copie"]')).toContainText('jamais');
  await expect(ecran(page).locator('[data-role="copie"] .bouton-info')).toHaveCount(1);
});

test('C12 « Enregistrer comme nouvelle vue… » garde la vue, le filtre « Réglé par » et le tri ; après rechargement, ouvrir la vue remet tout (jamais la recherche) ; la corbeille la retire', async ({ page }) => {
  await ouvrir(page, {}, { preferences: { preferences: [] } });
  await choisirVue(page, 'À payer en retard');
  // Un filtre « Réglé par : VIR » (fenêtre de la colonne) et un tri du montant, de Z à A.
  const fen = page.locator('[data-role="fenetre-colonne"]');
  await page.locator('th[data-colonne="par"] .feuille-excel-filtre').click();
  await fen.locator('[data-role="tout-selectionner"]').uncheck();
  await fen.locator('label', { hasText: 'VIR' }).locator('input').check();
  await fen.locator('[data-role="ok-filtre-colonne"]').click();
  await expect(fen).toHaveCount(0);
  await page.locator('th[data-colonne="montant"] .feuille-excel-filtre').click();
  await fen.locator('[data-role="trier-desc"]').click();
  if (await fen.count()) await page.keyboard.press('Escape');
  await expect(page.locator('th[data-colonne="montant"]')).toHaveAttribute('aria-sort', 'descending');
  await titre(page).click();
  await page.locator('#menu-vues [data-action="enregistrer-vue"]').click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Nom de la vue').fill('Mes retards');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'enregistrer_preference_personne').length)).toBe(1);
  const enregistre = await page.evaluate(() => window.__appelsPreferences.find((a) => a.fonction === 'enregistrer_preference_personne').corps);
  expect(enregistre.p_type_liste).toBe('tresorerie');
  // Rechargement : l'état de la session repart de « Tout » ; la vue enregistrée est relue par la porte. AM3e : l'adresse garde désormais l'état (un rechargement le redonne) ; on repart donc d'une adresse nue.
  await page.evaluate(() => { history.replaceState(null, '', `${location.pathname}${location.search}#/tresorerie/tableau`); });
  await page.reload();
  await expect(titre(page)).toContainText('Tout');
  await titre(page).click();
  await expect(page.locator('#menu-vues').getByText('Mes vues')).toBeVisible();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: 'Mes retards' }).click();
  await expect(titre(page)).toContainText('Mes retards');
  const groupe = page.locator('[data-role="filtres-groupes"]');
  if (await groupe.count()) await groupe.click();
  await expect(page.locator('[data-role="pastille-par"]')).toHaveText(/Réglé par/);
  await expect(page.locator('th[data-colonne="montant"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('[data-role="onglets-barre"]')).toHaveAttribute('data-cache', 'true');   // « À payer en retard » : tous les mois, onglets cachés
  const etat = await page.evaluate(async () => { const { lireEtat } = await import('/js/modules/tresorerie/etat.js'); return JSON.parse(JSON.stringify(lireEtat())); });
  expect(etat.vue).toBe('en_retard');
  expect(etat.colonnes.par).toBeTruthy();
  expect(etat.tri).toMatchObject({ colonne: 'montant', sens: 'desc' });
  expect(etat.recherche).toBe('');
  await capturer(page, 'C12-vue-perso-rouverte');
  await titre(page).click();
  await page.locator('#menu-vues [data-action="retirer-vue"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();   // la confirmation commune des listes à vues
  await expect.poll(() => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'retirer_preference_personne').length)).toBe(1);
});

test('C12 préférences illisibles : la liste reste utilisable', async ({ page }) => {
  await ouvrir(page, {}, { preferences: { preferences: [], panne: 'lecture' } });
  await choisirVue(page, 'Sans date');
  await expect(sousTitre(page)).toHaveText(/ · dont à payer /);
});

test('C13 un espace avec la Trésorerie SANS les Achats ouvre l\'écran et « Mes vues » sans erreur', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, {}, { modules: ['tresorerie'], preferences: { preferences: [] } });
  await titre(page).click();
  await expect(page.locator('#menu-vues [data-action="enregistrer-vue"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('C15 cas vides : une vue sans ligne dit « Rien ici. » et « 0 facture · 0,00 € » ; un mois sans facture « Aucune facture ce mois-ci. »', async ({ page }) => {
  await ouvrir(page, { lignes: [ligne({ nom: 'Société A', date_echeance: '2026-12-20', date_saisie: '2026-12-20' })] });
  await choisirVue(page, 'À payer en retard');
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Rien ici.');
  expect(sansEspaces(await sousTitre(page).textContent())).toBe('tous les mois · 0 facture · 0,00 €');
  await capturer(page, 'C15-vue-vide');
});

test('C15 un mois sans facture : « Aucune facture ce mois-ci. »', async ({ page }) => {
  await ouvrir(page, { lignes: [] });
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune facture ce mois-ci.');
  await expect(sousTitre(page)).toHaveText('0 facture');
});
