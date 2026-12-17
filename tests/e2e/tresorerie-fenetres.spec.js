// Module Trésorerie, PR 4 : les fenêtres « Modifier une facture », « + Facture » et « Lignes retirées ». Un test par critère du brief (T-PR4.<n>) et une capture par critère visible, à comparer aux
// dessins 2 (Modifier), 3 (+ Facture) et 5 (historique et retirées). Format ordinateur seulement. Aucun réseau réel : la porte est un faux réseau (tests/e2e/_tresorerie-faux.js) qui NOTE chaque écriture
// dans window.__ecritures. Captures dans tests/e2e/captures/tresorerie-fenetres/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES, ligne } from './_tresorerie-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/tresorerie-fenetres/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const fenetre = (page) => page.locator('.dialogue-tresorerie');
const fermer = (page) => fenetre(page).locator('button.bouton-secondaire', { hasText: 'Fermer' }).click();

async function ouvrir(page, options = {}, { sombre = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  if (sombre) await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
}
const ecritures = (page) => page.evaluate(() => window.__ecritures ?? []);
const cliquer = (page, texte, filtre = null) => (filtre ? ligneDe(page, texte).filter({ hasText: filtre }) : ligneDe(page, texte)).first().locator('[data-role="etat"]').click();   // 16/12 : ÉTAT et RÉGLÉ LE réunis à l'écran
/** Une facture payée en trois fois (100 € : 300 + 300 + 400 €), la première part déjà payée. */
const troisParts = () => [
  ligne({ ligne_id: 'lp', societe_id: 'sp', nom: 'Société P', numero: 'FP-1', montant_signe: -30000, rang: 1, nb_parts: 3, date_saisie: '2026-12-02', date_echeance: '2026-12-02', regle_le: '2026-12-03' }),
  ligne({ ligne_id: 'lp', societe_id: 'sp', nom: 'Société P', numero: 'FP-1', montant_signe: -30000, rang: 2, nb_parts: 3, date_saisie: '2026-12-20', date_echeance: '2026-12-20' }),
  ligne({ ligne_id: 'lp', societe_id: 'sp', nom: 'Société P', numero: 'FP-1', montant_signe: -40000, rang: 3, nb_parts: 3, date_saisie: '2026-12-27', date_echeance: '2026-12-27' }),
];
const ligneDe = (page, texte) => page.locator('tr[data-echeance]', { hasText: texte });
// PR C (16/12/2026) : « + Facture » devient « + Ajouter ▾ › Un décaissement » (le menu donne le sens) ; « Modifier une facture » s'ouvre par un clic sur une ligne (le bouton du titre est retiré).
async function ouvrirAjouter(page, sens = 'décaissement') {
  await page.locator('[data-role="ajouter"]').click();
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: sens }).click();
}

test('T-PR4.30 « + Ajouter ▾ » et le fichier Excel sont prêts ; un clic sur une ligne ouvre « Modifier une facture » (PR C : le bouton du titre est retiré)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="ajouter"]')).toBeEnabled();
  await expect(page.locator('[data-role="excel"]')).toBeEnabled();
  await expect(page.locator('[data-role="bientot"]')).toHaveCount(0);
  await ligneDe(page, 'FA-202').locator('td[data-role="montant"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toBeVisible();
  await capturer(page, 'T-PR4.30-modifier-ouverte');
});

test('T-PR4.31 un clic sur le NOM, sur le numéro ou ailleurs choisit la société ET la facture de la ligne (17/12/2026 : le nom fait comme le reste de la ligne)', async ({ page }) => {
  await ouvrir(page);
  const ligneB = ligneDe(page, 'FA-202');
  const idB = await ligneB.getAttribute('data-echeance');
  await ligneB.locator('[data-role="lien-societe"]').click();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toHaveValue('societe b');
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveCount(1);
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveValue(idB);
  await expect(fenetre(page).locator('[data-role="apercu"]')).toContainText('1 000,00');
  await fermer(page);
  await ligneB.locator('[data-role="lien-facture"]').click();
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveCount(1);
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveValue(idB);
  await expect(fenetre(page).locator('[data-role="apercu"]')).toContainText('1 000,00');
  await expect(fenetre(page).locator('[data-role="actions"] [data-action="payer"]')).toBeVisible();
  await capturer(page, 'T-PR4.31-facture-choisie');
});

// CN1 (17/12/2026, demande du fondateur) : « toujours le même comportement » quand on clique une ligne. Société K a DEUX factures à payer (K-1 à 300 €, K-2 à 200 €) ; le nom s'affiche sur la ligne K-1
// (la ligne K-2, regroupée sous elle, a la case du nom vide) : avant, un clic sur le nom ouvrait la société SANS choisir de facture (deux au choix) ; maintenant il choisit K-1, comme le n° et les autres cases.
test('CN1 un clic sur le nom, sur le n° ou sur une autre case de la MÊME ligne ouvre « Modifier une facture » sur la MÊME facture (même échéance)', async ({ page }) => {
  const lignes = [
    ligne({ nom: 'Société K', numero: 'K-1', date_echeance: '2026-12-18', date_saisie: '2026-12-18', montant_signe: -30000 }),
    ligne({ nom: 'Société L', numero: 'L-1', date_echeance: '2026-12-19', date_saisie: '2026-12-19', montant_signe: -10000 }),
    ligne({ nom: 'Société K', numero: 'K-2', date_echeance: '2026-12-22', date_saisie: '2026-12-22', montant_signe: -20000 }),
  ];
  await ouvrir(page, { lignes });
  const ligneK1 = ligneDe(page, 'K-1');
  await expect(ligneK1).toHaveCount(1);
  await expect(ligneK1.locator('[data-role="lien-societe"]')).toHaveText('Société K');
  const id = await ligneK1.getAttribute('data-echeance');
  const choisie = () => fenetre(page).locator('[data-role="choix-facture"] input:checked');
  const verifier = async () => {
    await expect(fenetre(page).getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
    await expect(fenetre(page).locator('[data-role="choix-societe"]')).toHaveValue('societe k');
    await expect(fenetre(page).locator('[data-role="choix-facture"] input')).toHaveCount(2);   // les deux factures de la société restent au choix
    await expect(choisie()).toHaveCount(1);
    await expect(choisie()).toHaveValue(id);
    await expect(fenetre(page).locator('[data-role="apercu"]')).toContainText('300,00');
  };
  await ligneK1.locator('[data-role="lien-societe"]').click();
  await verifier();
  await capturer(page, 'CN1-clic-nom-facture-de-la-ligne');
  await fermer(page);
  await ligneK1.locator('[data-role="lien-facture"]').click();
  await verifier();
  await fermer(page);
  await ligneK1.locator('td[data-role="montant"]').click();
  await verifier();
});

test('T-PR4.32 « Elle est payée » : la phrase grise, la date du jour, UN appel à la porte, puis le tableau est relu', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="payer"]').click();
  await expect(fenetre(page).locator('[data-role="saisie-date"]')).toHaveValue('2026-12-15');
  await fenetre(page).locator('[data-role="saisie-moyen"]').selectOption('virement');
  await expect(fenetre(page).locator('[data-role="phrase"]')).toContainText('Société B, facture FA-202');
  await expect(fenetre(page).locator('[data-role="phrase"]')).toContainText('payée le 15/12/26 (Virement)');
  await capturer(page, 'T-PR4.32-payer');
  const lectures = await page.evaluate(() => window.__lectures);
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const w = await ecritures(page);
  expect(w).toHaveLength(1);
  expect(w[0].nom).toBe('tresorerie_regler');
  expect(w[0].corps).toMatchObject({ date: '2026-12-15', moyen: 'virement' });
  expect(await page.evaluate(() => window.__lectures)).toBeGreaterThan(lectures);
});

test('T-PR4.33 « Changer la date » : l\'ancienne date est barrée dans la phrase', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="date"]').click();
  await fenetre(page).locator('[data-role="saisie-date"]').fill('2027-01-15');
  await expect(fenetre(page).locator('[data-role="phrase"] s')).toHaveText('20/12/26');
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  expect((await ecritures(page))[0]).toMatchObject({ nom: 'tresorerie_changer_date', corps: { date: '2027-01-15' } });
  await capturer(page, 'T-PR4.33-date');
});

test('T-PR4.34 payer en plusieurs fois : parts égales au centime, total juste ou écart dit sans bloquer', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="plusieurs"]').click();
  await fenetre(page).locator('[data-role="saisie-nombre"]').selectOption('3');
  const montants = fenetre(page).locator('[data-role="parts"] .tresorerie-montant-champ');
  await expect(montants).toHaveCount(3);
  await expect(montants.nth(0)).toHaveValue(/333,33/);
  await expect(montants.nth(2)).toHaveValue(/333,34/);
  await expect(fenetre(page).locator('[data-role="total-parts"]')).toContainText('égal à la facture');
  await montants.nth(0).fill('300');
  await expect(fenetre(page).locator('[data-role="total-parts"]')).toContainText('écart');
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeEnabled();   // l'écart avertit, il ne bloque pas
  await capturer(page, 'T-PR4.34-plusieurs-fois');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  const w = (await ecritures(page))[0];
  expect(w.nom).toBe('tresorerie_decouper');
  expect(w.corps.parts.map((p) => p.montant)).toEqual([30000, 33333, 33334]);
});

test('T-PR4.35 « Retirer la ligne » demande un motif ; sans motif le bouton reste éteint', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="retirer"]').click();
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await fenetre(page).locator('[data-role="saisie-raison"]').fill('Doublon');
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  expect((await ecritures(page))[0]).toMatchObject({ nom: 'tresorerie_retirer_ligne', corps: { raison: 'Doublon' } });
});

test('T-PR4.36 une ligne payée propose « Remettre à payer » ; une ligne des Achats ne corrige pas le montant (message), mais la date oui', async ({ page }) => {
  const lignes = LIGNES();
  lignes[0].origine = 'achats';
  await ouvrir(page, { lignes });
  await ligneDe(page, 'FA-404').click({ position: { x: 5, y: 5 } });
  await expect(fenetre(page).locator('[data-action="remettre_a_payer"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-action="payer"]')).toContainText('Corriger la date ou le moyen');   // jamais « Elle est payée » pour une ligne déjà payée
  await fermer(page);
  await ligneDe(page, 'FA-101').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="corriger"]').click();
  await expect(fenetre(page).locator('[data-role="aide-achats"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="saisie-montant"]')).toBeDisabled();
  await expect(fenetre(page).locator('[data-role="saisie-echeance"]')).toBeEnabled();
  await expect(fenetre(page).locator('[data-role="lien-achats"]')).toHaveText('Corriger dans les Achats');
  await capturer(page, 'T-PR4.36-corriger-achats');
});

test('T-PR4.37 l\'historique se lit en mots et « Défaire » n\'est proposé que sur le dernier changement', async ({ page }) => {
  const historique = [
    { id: 'h2', action: 'changer_date', qui: 'a@exemple.test', par_ou: 'ecran', quand: '2026-12-14 09:30:00+00', avant: { date_saisie: '2026-12-20' }, apres: { date_saisie: '2026-12-30' }, defait: false, defaisable: true },
    { id: 'h1', action: 'creer_ligne', qui: 'a@exemple.test', par_ou: 'ecran', quand: '2026-12-01 08:00:00+00', avant: null, apres: {}, defait: false, defaisable: false },
  ];
  await ouvrir(page, { historique });
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-role="historique"] summary').click();
  await expect(fenetre(page).locator('[data-historique="h2"]')).toContainText('20/12/26 → 30/12/26');
  await expect(fenetre(page).locator('[data-role="defaire"]')).toHaveCount(1);
  await expect(fenetre(page).locator('[data-historique="h1"] [data-role="defaire"]')).toHaveCount(0);
  await capturer(page, 'T-PR4.37-historique');
  await fenetre(page).locator('[data-role="defaire"]').click();
  await expect.poll(async () => (await ecritures(page)).map((x) => x.nom)).toContain('tresorerie_defaire');
});

test('T-PR4.38 « + Ajouter ▾ › Un décaissement » : société existante, montant obligatoire, UN appel avec des centimes entiers, tableau relu', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await fenetre(page).locator('[data-role="saisie-numero"]').fill('F-900');
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('1 234,56');
  await fenetre(page).locator('[data-role="saisie-echeance"]').fill('2026-12-31');
  await capturer(page, 'T-PR4.38-ajouter');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const w = (await ecritures(page))[0];
  expect(w.nom).toBe('tresorerie_ajouter_ligne');
  expect(w.corps).toMatchObject({ societe_id: 's-Société C', numero: 'F-900', montant: 123456, date_echeance: '2026-12-31', repetition: 'non' });
});

test('T-PR4.39 « + Ajouter ▾ › Un décaissement » : nouvelle société, dépense qui revient (jour de l\'échéance exigé), avertissement de la base montré sans bloquer', async ({ page }) => {
  await ouvrir(page, { avertissements: [{ code: 'nom_proche', message: 'Une société au nom très proche existe déjà' }] });
  await ouvrirAjouter(page);
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption('__nouvelle__');
  await fenetre(page).locator('[data-role="saisie-nom"]').fill('Société N');
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('50');
  await fenetre(page).locator('[data-role="revient"] input[value="mois"]').check();
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeDisabled();   // « revient » sans date d'échéance : pas prêt
  await fenetre(page).locator('[data-role="saisie-echeance"]').fill('2027-01-31');
  await capturer(page, 'T-PR4.39-nouvelle-societe');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.toast', { hasText: 'nom très proche' })).toBeVisible();
  const w = (await ecritures(page))[0];
  expect(w.corps).toMatchObject({ societe: { nom: 'Société N', sens: 'fournisseur' }, montant: 5000, repetition: 'mois' });
});

test('T-PR4.40 « Celle-ci existe déjà ? » : la vérification avertit, n\'empêche jamais d\'enregistrer', async ({ page }) => {
  await ouvrir(page, { doublons: [{ ligne_id: 'l9', nom: 'Société C', numero: 'F-900', date_piece: '2026-12-01', montant: 10000, origine: 'achats', repere: '2026-12-31' }] });
  await ouvrirAjouter(page);
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await fenetre(page).locator('[data-role="saisie-numero"]').fill('F-900');
  await fenetre(page).locator('[data-role="saisie-numero"]').blur();
  await expect(fenetre(page).locator('[data-role="doublon"]')).toContainText('Celle-ci existe déjà');
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('100');
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  await capturer(page, 'T-PR4.40-doublon');
});

test('T-PR4.41 « Retirées » : le lien sous le tableau ouvre la liste (montant signé, motif, retrait automatique) ; « Remettre la ligne » la remet', async ({ page }) => {
  const retirees = [
    { ligne_id: 'r1', nom: 'Société A', numero: 'F-1', date_piece: '2026-12-01', montant: 10000, signe: -1, origine: 'saisie', raison: 'Doublon', auto: false, retiree_le: '2026-12-10 10:00:00+00' },
    { ligne_id: 'r2', nom: 'Société B', numero: null, date_piece: null, montant: null, signe: 1, origine: 'achats', raison: null, auto: true, retiree_le: '2026-12-11 10:00:00+00' },
  ];
  await ouvrir(page, { retirees });
  await page.locator('[data-role="lien-retirees"]').click();
  await expect(fenetre(page).locator('[data-ligne="r1"]')).toContainText('-100,00');
  await expect(fenetre(page).locator('[data-ligne="r1"]')).toContainText('Doublon');
  await expect(fenetre(page).locator('[data-ligne="r2"] [data-role="donnee-manquante"]').first()).toBeVisible();   // « – ⓘ » : ligne gardée, pas de case vide
  await expect(fenetre(page).locator('[data-ligne="r2"]')).toContainText('reprise automatique');
  await capturer(page, 'T-PR4.41-retirees');
  await fenetre(page).locator('[data-ligne="r1"] [data-role="remettre"]').click();
  await expect.poll(async () => (await ecritures(page)).map((x) => x.nom)).toContain('tresorerie_remettre_ligne');
});

test('T-PR4.42 « Retirées » sans aucune ligne : le dit', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="lien-retirees"]').click();
  await expect(fenetre(page).locator('[data-etat="vide"]')).toHaveText('Aucune ligne retirée.');
});

test('T-PR4.43 le serveur refuse : la fenêtre RESTE ouverte, la saisie est gardée, la phrase de la porte est dite', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { statut: 409, code: 'ligne_retiree', message: 'Cette ligne est retirée : remets-la d\'abord.' } });
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="date"]').click();
  await fenetre(page).locator('[data-role="saisie-date"]').fill('2027-01-15');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toContainText('Rien n’a été enregistré. Cette ligne est retirée');
  await expect(fenetre(page).locator('[data-role="saisie-date"]')).toHaveValue('2027-01-15');
  await capturer(page, 'T-PR4.43-refus');
}, ATTENDUES);

test('T-PR4.44 une société sans aucune facture à payer : « Rien à payer pour cette société. » (cas vide)', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-202').locator('td[data-role="montant"]').click();   // PR C : la fenêtre s'ouvre par une ligne ; on choisit ensuite une autre société
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption({ label: 'Société G' });
  await expect(fenetre(page).locator('[data-role="rien-a-payer"]')).toBeVisible();
});

test('T-PR4.45 les fenêtres se lisent en thème sombre (cases à écrire, phrase grise)', async ({ page }) => {
  await ouvrir(page, {}, { sombre: true });
  await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="payer"]').click();
  await capturer(page, 'T-PR4.45-modifier-sombre');
  await expect(fenetre(page).locator('[data-role="phrase"]')).toBeVisible();
});

test('T-PR4.46 redécouper le reste : la référence est le RESTE à payer (700 €), pas la part cliquée (300 €) ; total juste, aucun euro perdu', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ...troisParts()] });
  await cliquer(page, 'FP-1', '2 sur 3');
  await fenetre(page).locator('[data-action="plusieurs"]').click();
  const montants = fenetre(page).locator('[data-role="parts"] .tresorerie-montant-champ');
  await expect(montants).toHaveCount(2);
  await expect(montants.nth(0)).toHaveValue(/350,00/);
  await expect(fenetre(page).locator('[data-role="total-parts"]')).toContainText('égal au reste à payer');
  await expect(fenetre(page).locator('[data-role="phrase"]')).toContainText('reste à payer : 700,00');
  await montants.nth(0).fill('300');
  await expect(fenetre(page).locator('[data-role="total-parts"]')).toContainText('écart');
  await montants.nth(0).fill('350');
  await capturer(page, 'T-PR4.46-redecouper-reste');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  const w = (await ecritures(page))[0];
  expect(w.nom).toBe('tresorerie_redecouper_reste');
  expect(w.corps.ligne_id).toBe('lp');
  expect(w.corps.parts.map((p) => p.montant)).toEqual([35000, 35000]);
});

test('T-PR4.47 « Changer la date » d\'une part « 2 sur 3 » : la case de date est là, remplie avec l\'échéance actuelle, et la date écrite est celle qu\'on a tapée', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ...troisParts()] });
  await cliquer(page, 'FP-1', '2 sur 3');
  await fenetre(page).locator('[data-action="date"]').click();
  await expect(fenetre(page).locator('[data-role="saisie-date"]')).toHaveValue('2026-12-20');
  await fenetre(page).locator('[data-role="saisie-date"]').fill('2027-01-10');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  expect((await ecritures(page))[0]).toMatchObject({ nom: 'tresorerie_changer_date', corps: { date: '2027-01-10' } });
});

test('T-PR4.48 une facture en plusieurs parts : « Corriger » prend le montant de la FACTURE (1 000 €), avec le texte sur les parts', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ...troisParts()] });
  await cliquer(page, 'FP-1', '2 sur 3');
  await fenetre(page).locator('[data-action="corriger"]').click();
  await expect(fenetre(page).locator('[data-role="aide-parts"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="saisie-montant"]')).toHaveValue(/1\s?000,00/);   // `montant_piece` : le montant de la facture entière
});

test('T-PR4.49 urgent, corriger, délégation, remettre à payer : un appel chacun, avec les bons champs', async ({ page }) => {
  await ouvrir(page);
  await cliquer(page, 'FA-202');
  await fenetre(page).locator('[data-action="urgent"]').click();   // FA-202 est urgente : « Enlever “urgent” »
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await cliquer(page, 'FA-202');
  await fenetre(page).locator('[data-action="corriger"]').click();
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('1 200');
  await fenetre(page).locator('[data-role="saisie-numero"]').fill('FA-202b');
  await expect(fenetre(page).locator('[data-role="phrase"]')).toContainText('montant 1');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await cliquer(page, 'FA-202');
  await fenetre(page).locator('[data-action="delegation"]').click();
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await cliquer(page, 'FA-404');
  await expect(fenetre(page).locator('[data-action="payer"]')).toContainText('Corriger la date ou le moyen');
  await fenetre(page).locator('[data-action="remettre_a_payer"]').click();
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const w = await ecritures(page);
  expect(w.map((x) => x.nom)).toEqual(['tresorerie_marquer_urgent', 'tresorerie_corriger_ligne', 'tresorerie_delegation', 'tresorerie_remettre_a_payer']);
  expect(w[0].corps.urgent).toBe(false);
  expect(w[1].corps.champs).toEqual({ montant: 120000, numero: 'FA-202b' });
  expect(w[2].corps.delegation).toBe(true);
});

test('T-PR4.50 corriger la date ou le moyen d\'un paiement : « payer » avec la date du paiement actuel', async ({ page }) => {
  await ouvrir(page);
  await cliquer(page, 'FA-404');
  await fenetre(page).locator('[data-action="payer"]').click();
  await expect(fenetre(page).locator('[data-role="saisie-date"]')).toHaveValue('2026-12-03');
  await fenetre(page).locator('[data-role="saisie-date"]').fill('2026-12-04');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  expect((await ecritures(page))[0]).toMatchObject({ nom: 'tresorerie_regler', corps: { date: '2026-12-04' } });
});

// PR C : ce test ouvrait « Modifier une facture » par le bouton du titre (retiré) sur un tableau vide et prouvait qu'une base sans société dit comment en créer une. Sans ligne, il n'y a plus
// rien à modifier : il prouve désormais que « + Ajouter ▾ › Un décaissement » sur une base sans société propose d'office « + Nouvelle société » (ses cases ouvertes) : on peut créer la première.
test('T-PR4.51 aucune société dans la base : « + Ajouter ▾ › Un décaissement » propose d\'office une nouvelle société (cas vide)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: [] });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('[data-module="tresorerie"] [data-etat="vide"]')).toBeVisible();
  await ouvrirAjouter(page);
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toHaveValue('__nouvelle__');
  await expect(fenetre(page).locator('[data-role="saisie-nom"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="phrase-sens"]')).toContainText('Décaissement à un fournisseur');
});

test('T-PR4.51b « + Ajouter ▾ » (PR C : remplace « Modifier une facture » et « + Facture ») grisé tant que l\'accès n\'est pas confirmé (avec un titre qui dit pourquoi), grisés en « non réglée » et « illisible », actifs après « Réessayer »', async ({ page }) => {
  await ouvrir(page);
  // Deux écrans d'essai, posés à côté de l'écran ouvert, avec une vérification de l'accès simulée (on choisit quand et comment elle répond) et une lecture du tableau qui ne répond jamais.
  await page.evaluate(async () => {
    const { rendreTableau } = await import('/js/modules/tresorerie/ecran-tableau.js');
    window.__reponses = { a: [], b: [] };
    for (const id of ['a', 'b']) {
      const div = document.createElement('div');
      div.id = `essai-grise-${id}`;
      document.body.append(div);
      rendreTableau(div, { donnees: { lireTableau: () => new Promise(() => {}) }, verifier: () => new Promise((r) => { window.__reponses[id].push(r); }) });
    }
  });
  const boutons = (id) => [page.locator(`#essai-grise-${id} [data-role="ajouter"]`)];
  const repondre = (id, etat) => page.evaluate(([i, e]) => window.__reponses[i].at(-1)({ etat: e }), [id, etat]);
  for (const b of [...boutons('a'), ...boutons('b')]) {
    await expect(b, 'en attente de la vérification').toBeDisabled();
    await expect(b).toHaveAttribute('title', 'En attente de la connexion à la base');
  }
  await repondre('b', 'non-regle');
  await expect(page.locator('#essai-grise-b [data-role="tresorerie-acces"]')).toHaveAttribute('data-etat', 'non-regle');
  for (const b of boutons('b')) await expect(b, 'connexion non réglée').toBeDisabled();
  await repondre('a', 'illisible');
  await expect(page.locator('#essai-grise-a [data-role="tresorerie-acces"]')).toHaveAttribute('data-etat', 'illisible');
  for (const b of boutons('a')) await expect(b, 'réglages illisibles').toBeDisabled();
  await page.locator('#essai-grise-a [data-action="reessayer"]').click();
  for (const b of boutons('a')) await expect(b, 'nouvelle vérification en cours').toBeDisabled();
  await repondre('a', 'connecte');
  for (const b of boutons('a')) {
    await expect(b, 'accès confirmé').toBeEnabled();
    await expect(b).not.toHaveAttribute('title', /.+/);
  }
});

// ————— T2 : les doublons possibles (bandeau au-dessus du tableau, fenêtre « Doublons possibles ») —————
// Numéros des critères du brief T2 (T2.E1 à T2.E7). Captures de recette (T2.E6) : 900 px de large, rognées sur le bandeau ou la fenêtre, en clair ET en sombre ;
// écrites dans CAPTURES_T2 si la variable est posée (dossier hors du dépôt), sinon avec les autres.
const DOSSIER_T2 = process.env.CAPTURES_T2 ? `${process.env.CAPTURES_T2.replace(/\/$/, '')}/` : DOSSIER;
const capturerT2 = (locator, nom) => locator.screenshot({ path: `${DOSSIER_T2}${nom}.png`, animations: 'disabled' });
const cote = (sur = {}) => ({ ligne_id: 'a1', nom: 'Société A', numero: 'F-100', date_piece: '2026-12-01', montant: -10000, origine: 'achats', echeance: '2026-12-31', payee: false, ...sur });
const PAIRES = () => [
  { achats: cote(), autre: cote({ ligne_id: 'b1', numero: 'F-100', date_piece: '2026-12-01', origine: 'saisie', echeance: '2026-12-20', payee: true }), raison: 'numero' },
  { achats: cote({ ligne_id: 'a2', numero: 'F-200', montant: -100000 }), autre: cote({ ligne_id: 'b2', numero: null, date_piece: null, montant: -98000, origine: 'repetition', echeance: '2026-12-20' }), raison: 'mois' },
];
const bandeauDoublons = (page) => page.locator('[data-role="bandeau-doublons"]');
const cartes = (page) => fenetre(page).locator('li.tresorerie-paire');
const confirmation = (page) => page.locator('.dialogue:not(.dialogue-tresorerie)');
const theme = (page, t) => page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t);
/** Ouvre l'écran dans le thème voulu (le système du navigateur ET le réglage de l'application), à 900 px de large pour les captures. */
async function ouvrirT2(page, options, mode = 'clair') {
  await page.emulateMedia({ colorScheme: mode === 'sombre' ? 'dark' : 'light' });
  await ouvrir(page, options, { sombre: mode === 'sombre' });
  await theme(page, mode);
  await page.setViewportSize({ width: 900, height: 900 });
}

for (const mode of ['clair', 'sombre']) {
  test(`T2.E1 bandeau : « 2 doublons possibles » au-dessus du bandeau des retards, neutre, avec « Voir » ; T2.E6 capture (${mode})`, async ({ page }) => {
    await ouvrirT2(page, { doublonsPossibles: PAIRES() }, mode);
    await expect(bandeauDoublons(page)).toContainText('2 doublons possibles');
    await expect(bandeauDoublons(page)).toHaveAttribute('role', 'status');
    const ordre = await page.evaluate(() => { const d = document.querySelector('[data-role="bandeau-doublons"]'); const r = document.querySelector('[data-role="bandeau"]'); return !r || !!(d.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING); });
    expect(ordre, 'le bandeau des doublons est au-dessus de celui des retards').toBe(true);
    await capturerT2(bandeauDoublons(page), `T2.E1-bandeau-${mode}`);
  });
  test(`T2.E2 la fenêtre : une carte par paire, la facture des Achats puis l'autre ligne en dessous, la raison, « – ⓘ » pour ce qui manque ; T2.E6 capture (${mode})`, async ({ page }) => {
    await ouvrirT2(page, { doublonsPossibles: PAIRES() }, mode);
    await bandeauDoublons(page).locator('[data-role="voir-doublons"]').click();
    await expect(fenetre(page).getByRole('heading', { name: 'Doublons possibles' })).toBeVisible();
    await expect(cartes(page)).toHaveCount(2);
    await expect(cartes(page).nth(0).locator('[data-role="ligne-achats"]')).toContainText('Reçue par les Achats');
    await expect(cartes(page).nth(0).locator('[data-role="ligne-autre"]')).toContainText('Saisie à la main');
    await expect(cartes(page).nth(0).locator('[data-role="ligne-autre"]')).toContainText('payée le 20/12/26');
    await expect(cartes(page).nth(0).locator('[data-role="raison"]')).toHaveText('Pourquoi : même numéro');
    await expect(cartes(page).nth(1).locator('[data-role="raison"]')).toHaveText('Pourquoi : même mois, montant proche');
    await expect(cartes(page).nth(1).locator('[data-role="ligne-autre"]')).toContainText('Dépense qui revient');
    await expect(cartes(page).nth(1).locator('[data-role="ligne-autre"] [data-role="donnee-manquante"]').first()).toBeVisible();
    await expect(cartes(page).nth(0).locator('[data-role="relier"]')).toHaveText('C’est la même (relier)');
    await expect(cartes(page).nth(0).locator('[data-role="deux-factures"]')).toHaveText('Ce sont deux factures');
    await capturerT2(fenetre(page), `T2.E2-fenetre-${mode}`);
  });
  test(`T2.E5 la recherche échoue : « Doublons possibles : – ⓘ », la bulle dit pourquoi ; le tableau reste ; T2.E6 capture (${mode})`, async ({ page }) => {
    await ouvrirT2(page, { refusDoublons: { statut: 503, code: 'base_injoignable', message: 'La base a un souci.' } }, mode);
    await expect(bandeauDoublons(page)).toHaveAttribute('data-etat', 'erreur');
    await expect(bandeauDoublons(page)).toContainText('Doublons possibles :');
    await expect(bandeauDoublons(page).locator('[data-role="donnee-manquante"]')).toBeVisible();
    await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
    await capturerT2(bandeauDoublons(page), `T2.E5-echec-${mode}`);
  }, ATTENDUES);
}

test('T2.E1 aucune paire : aucun bandeau (la lecture a bien eu lieu)', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => page.evaluate(() => window.__lecturesDoublons ?? 0)).toBeGreaterThan(0);
  await expect(bandeauDoublons(page)).toHaveCount(0);
});

test('T2.E1 les doublons ne sont relus ni à chaque changement de mois ni de vue (ouverture et écriture seulement)', async ({ page }) => {
  await ouvrir(page, { doublonsPossibles: PAIRES() });
  await expect(bandeauDoublons(page)).toContainText('2 doublons possibles');
  const avant = await page.evaluate(() => window.__lecturesDoublons);
  for (const nom of ['À payer en retard', 'Tout']) {   // PR C : deux vues de la liste « <vue> ▾ »
    await page.locator('[data-action="ouvrir-vues"]').click();
    await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first().click();
  }
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  expect(await page.evaluate(() => window.__lecturesDoublons)).toBe(avant);
  await expect(bandeauDoublons(page)).toContainText('2 doublons possibles');
});

test('T2.E3 « C\'est la même (relier) » : la confirmation dit les trois effets ; annuler n\'écrit rien ; confirmer = UN appel, la paire disparaît, le tableau est relu ; T2.E6 capture (clair)', async ({ page }) => {
  await ouvrirT2(page, { doublonsPossibles: PAIRES() }, 'clair');
  await bandeauDoublons(page).locator('[data-role="voir-doublons"]').click();
  const carte = cartes(page).first();
  await carte.locator('[data-role="relier"]').click();
  await expect(confirmation(page)).toContainText('Il restera une seule ligne : la facture des Achats, avec la date de paiement et l’état de la ligne saisie. La ligne saisie ira dans les Retirées.');
  await capturerT2(confirmation(page), 'T2.E3-confirmation-clair');
  await confirmation(page).getByRole('button', { name: 'Annuler' }).click();
  expect(await ecritures(page)).toEqual([]);
  const lectures = await page.evaluate(() => window.__lectures);
  await carte.locator('[data-role="relier"]').click();
  await confirmation(page).getByRole('button', { name: 'Relier' }).click();
  await expect.poll(() => ecritures(page)).toEqual([{ nom: 'tresorerie_relier', corps: { ligne_achats_id: 'a1', ligne_autre_id: 'b1' } }]);
  await expect(cartes(page)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.__lectures)).toBeGreaterThan(lectures);
  await fermer(page);
  await expect(bandeauDoublons(page)).toContainText('1 doublon possible');
});

test('T2.E3 deux paires qui partagent la même ligne saisie : relier l\'une fait disparaître l\'autre (la liste est relue après le geste)', async ({ page }) => {
  const paires = [
    { achats: cote(), autre: cote({ ligne_id: 'b1', numero: null, origine: 'saisie' }), raison: 'mois' },
    { achats: cote({ ligne_id: 'a3', numero: 'F-300' }), autre: cote({ ligne_id: 'b1', numero: null, origine: 'saisie' }), raison: 'mois' },
  ];
  await ouvrir(page, { doublonsPossibles: paires });
  await expect(bandeauDoublons(page)).toContainText('2 doublons possibles');
  await bandeauDoublons(page).locator('[data-role="voir-doublons"]').click();
  await expect(cartes(page)).toHaveCount(2);
  await cartes(page).first().locator('[data-role="relier"]').click();
  await confirmation(page).getByRole('button', { name: 'Relier' }).click();
  await expect(fenetre(page).locator('[data-etat="vide"]')).toHaveText('Plus aucun doublon possible.');
  await fermer(page);
  await expect(bandeauDoublons(page)).toHaveCount(0);
});

test('T2.E3 le serveur refuse « relier » : la fenêtre RESTE ouverte, la paire reste, la phrase de la porte est dite', async ({ page }) => {
  await ouvrir(page, { doublonsPossibles: PAIRES(), refusEcriture: { statut: 409, code: 'relier_deja_engagee', message: 'La facture des Achats a déjà un paiement noté : la liaison est refusée. Retire à la main la ligne en trop.' } });
  await bandeauDoublons(page).locator('[data-role="voir-doublons"]').click();
  await fenetre(page).locator('[data-role="relier"]').first().click();
  await confirmation(page).getByRole('button', { name: 'Relier' }).click();
  await expect(fenetre(page).locator('p.erreur[role="alert"]')).toContainText('Rien n’a été enregistré. La facture des Achats a déjà un paiement noté : la liaison est refusée.');
  await expect(cartes(page)).toHaveCount(2);
}, ATTENDUES);

test('T2.E4 « Ce sont deux factures » : UN appel sans confirmation ; plus de paire : « Plus aucun doublon possible. » puis plus de bandeau', async ({ page }) => {
  await ouvrir(page, { doublonsPossibles: PAIRES().slice(1) });
  await bandeauDoublons(page).locator('[data-role="voir-doublons"]').click();
  await fenetre(page).locator('[data-role="deux-factures"]').click();
  await expect.poll(() => ecritures(page)).toEqual([{ nom: 'tresorerie_pas_doublon', corps: { ligne_a_id: 'a2', ligne_b_id: 'b2' } }]);
  await expect(fenetre(page).locator('[data-etat="vide"]')).toHaveText('Plus aucun doublon possible.');
  await fermer(page);
  await expect(bandeauDoublons(page)).toHaveCount(0);
});

test('T2.E7 migration 101 absente (`installee: false`) : aucun bandeau, aucun message, le tableau s\'affiche', async ({ page }) => {
  await ouvrir(page, { doublonsPasInstalles: true });
  await expect.poll(() => page.evaluate(() => window.__lecturesDoublons ?? 0)).toBeGreaterThan(0);
  await expect(bandeauDoublons(page)).toHaveCount(0);
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
});

// ————— AD1 à AD4 (17/12/2026, décisions du fondateur) : la fenêtre « + Ajouter ▾ › Un décaissement / Un encaissement » plus simple. Captures dans tests/e2e/captures/tresorerie-fenetres/. —————
/** Le thème de l'application, posé comme dans tresorerie-mode-clair.spec.js (le système du navigateur ET le réglage de l'application), pour des captures vraiment claires ou sombres. */
async function themeAD(page, t) {
  await page.emulateMedia({ colorScheme: t === 'sombre' ? 'dark' : 'light' });
  await page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t);
  await expect(page.locator('html')).toHaveAttribute('data-theme', t);
}
const corpsAjout = async (page) => (await ecritures(page)).find((x) => x.nom === 'tresorerie_ajouter_ligne')?.corps;

test('AD1 plus de cadre « Famille » dans les deux fenêtres ; rien n\'est envoyé (la fiche de la société garde sa famille, une nouvelle société prend « normal » côté serveur)', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  for (const sens of ['encaissement', 'décaissement']) {
    await ouvrirAjouter(page, sens);
    await expect(fenetre(page).locator('[data-role="choix-societe"]')).toBeVisible();
    await expect(fenetre(page).locator('[data-role="famille"]')).toHaveCount(0);
    await expect(fenetre(page).getByText('Famille', { exact: false })).toHaveCount(0);
    if (sens === 'encaissement') { await fermer(page); await expect(fenetre(page)).toHaveCount(0); }
  }
  await capturer(page, 'AD1-sans-famille');
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });   // une société « cotisations » : sa fiche n'est pas touchée
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('100');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const corps = await corpsAjout(page);
  expect(corps).toMatchObject({ societe_id: 's-Société C', montant: 10000 });
  expect(Object.keys(corps)).not.toContain('famille');
});

test('AD2 plus de case « Salaires » dans les deux fenêtres ; une nouvelle société n\'envoie ni famille ni salaires (par défaut : normal, pas de salaires)', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  await ouvrirAjouter(page, 'encaissement');
  await expect(fenetre(page).locator('[data-role="saisie-salaires"]')).toHaveCount(0);
  await fermer(page);
  await expect(fenetre(page)).toHaveCount(0);
  await ouvrirAjouter(page);
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption('__nouvelle__');
  await fenetre(page).locator('[data-role="saisie-nom"]').fill('Société N');
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('100');
  await expect(fenetre(page).locator('[data-role="saisie-salaires"]')).toHaveCount(0);
  await expect(fenetre(page).getByText('Salaires', { exact: false })).toHaveCount(0);
  await capturer(page, 'AD2-sans-salaires-nouvelle-societe');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const corps = await corpsAjout(page);
  expect(corps).toMatchObject({ societe: { nom: 'Société N', sens: 'fournisseur' }, montant: 10000 });
  expect(Object.keys(corps)).not.toContain('salaires');
  expect(Object.keys(corps)).not.toContain('famille');
});

test('AD3 étoiles : Société * et Montant TTC *, « * obligatoire » en bas au-dessus des boutons ; la règle d\'activation ne change pas', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  await ouvrirAjouter(page);
  const f = fenetre(page);
  await expect(f.locator('h3', { hasText: 'Société' })).toHaveText('Société *');
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'Montant TTC' })).toHaveText('Montant TTC *');
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'À payer le' })).toHaveText('À payer le');   // pas d'étoile tant que la dépense ne revient pas
  await expect(f.locator('[data-role="obligatoire"]')).toHaveText('* obligatoire');
  // « * obligatoire » est la dernière ligne du contenu, juste au-dessus des boutons.
  const basObligatoire = await f.locator('[data-role="obligatoire"]').evaluate((el) => el.getBoundingClientRect().bottom);
  const hautBoutons = await f.getByRole('button', { name: 'Enregistrer' }).evaluate((el) => el.getBoundingClientRect().top);
  expect(basObligatoire).toBeLessThanOrEqual(hautBoutons);
  expect(await f.locator('[data-role="fenetre-ajouter"] > *').last().getAttribute('data-role')).toBe('obligatoire');
  await expect(f.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await expect(f.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();   // société sans montant : pas prêt
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await expect(f.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();    // sans date ni numéro : prêt (une dépense qui ne revient pas)
  await capturer(page, 'AD3-etoiles-clair');
});

test('AD3 la fenêtre d\'ajout se lit en thème sombre (étoiles, « * obligatoire », question « revient » en haut)', async ({ page }) => {
  await ouvrir(page, {}, { sombre: true });
  await themeAD(page, 'sombre');
  await ouvrirAjouter(page);
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('100');
  await expect(fenetre(page).locator('[data-role="obligatoire"]')).toBeVisible();
  await capturer(page, 'AD3-etoiles-sombre');
});

test('AD4 « revient ? » juste après la société ; un rythme cache le n° et la date de la facture, « Première échéance le * » ; « Non » les rend avec la saisie', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  await ouvrirAjouter(page);
  const f = fenetre(page);
  // L'ordre : Société, puis la question « revient ? », puis le n° de facture.
  const ordre = await f.locator('[data-role="fenetre-ajouter"]').evaluate((r) => [...r.querySelectorAll('[data-role="choix-societe"], [data-role="revient"], [data-role="saisie-numero"], [data-role="saisie-montant"]')].map((x) => x.dataset.role));
  expect(ordre).toEqual(['choix-societe', 'revient', 'saisie-numero', 'saisie-montant']);
  await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await f.locator('[data-role="saisie-numero"]').fill('F-777');
  await f.locator('[data-role="saisie-date-piece"]').fill('2026-12-01');
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await capturer(page, 'AD4-non');
  await f.locator('[data-role="revient"] input[value="mois"]').check();
  await expect(f.locator('[data-role="saisie-numero"]')).toBeHidden();
  await expect(f.locator('[data-role="saisie-date-piece"]')).toBeHidden();
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'échéance' })).toHaveText('Première échéance le *');
  await expect(f.getByText('À payer le', { exact: true })).toHaveCount(0);
  await expect(f.getByText('Tu retrouves la dépense dans', { exact: false })).toBeVisible();   // le texte d'aide reste sous la question
  await expect(f.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();   // la première échéance est exigée
  await f.locator('[data-role="saisie-echeance"]').fill('2027-01-31');
  await expect(f.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  await capturer(page, 'AD4-chaque-mois');
  // Retour à « Non » : les deux champs reviennent avec ce qui avait été tapé.
  await f.locator('[data-role="revient"] input[value="non"]').check();
  await expect(f.locator('[data-role="saisie-numero"]')).toHaveValue('F-777');
  await expect(f.locator('[data-role="saisie-date-piece"]')).toHaveValue('2026-12-01');
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'À payer le' })).toHaveText('À payer le');
});

test('AD4 une dépense qui revient n\'envoie ni numéro ni date de la facture, même tapés avant (décaissement et encaissement)', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  for (const [sens, libelle] of [['décaissement', 'À payer le'], ['encaissement', 'À encaisser le']]) {
    await ouvrirAjouter(page, sens);
    const f = fenetre(page);
    await expect(f.locator('.tresorerie-champ-libelle', { hasText: libelle })).toHaveText(libelle);
    await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
    await f.locator('[data-role="saisie-numero"]').fill('F-778');
    await f.locator('[data-role="saisie-date-piece"]').fill('2026-12-02');
    await f.locator('[data-role="saisie-montant"]').fill('100');
    await f.locator('[data-role="revient"] input[value="trimestre"]').check();
    await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'échéance' })).toHaveText('Première échéance le *');
    await f.locator('[data-role="saisie-echeance"]').fill('2027-01-15');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(f).toHaveCount(0);
  }
  const envois = (await ecritures(page)).filter((x) => x.nom === 'tresorerie_ajouter_ligne').map((x) => x.corps);
  expect(envois).toHaveLength(2);
  for (const corps of envois) {
    expect(corps).toMatchObject({ societe_id: 's-Société C', montant: 10000, repetition: 'trimestre', date_echeance: '2027-01-15' });
    expect(Object.keys(corps)).not.toContain('numero');
    expect(Object.keys(corps)).not.toContain('date_piece');
  }
});

test('AD5 « Un décaissement » : « Payée par le client (délégation) » après « Payée par » ; cochée = la ligne est créée PUIS mise en délégation (porte existante, échéance créée)', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  await ouvrirAjouter(page, 'encaissement');
  await expect(fenetre(page).locator('[data-role="saisie-delegation"]')).toHaveCount(0);   // pas dans l'encaissement
  await fermer(page);
  await expect(fenetre(page)).toHaveCount(0);
  await ouvrirAjouter(page);
  const f = fenetre(page);
  // Placée juste après « Payée par ».
  const ordre = await f.locator('[data-role="fenetre-ajouter"]').evaluate((r) => [...r.querySelectorAll('[data-role="saisie-moyen"], [data-role="saisie-delegation"]')].map((x) => x.dataset.role));
  expect(ordre).toEqual(['saisie-moyen', 'saisie-delegation']);
  await expect(f.locator('[data-role="zone-delegation"]')).toHaveText('Payée par le client (délégation)');
  // Incompatible avec une dépense qui revient : cachée.
  await f.locator('[data-role="revient"] input[value="mois"]').check();
  await expect(f.locator('[data-role="saisie-delegation"]')).toBeHidden();
  await f.locator('[data-role="revient"] input[value="non"]').check();
  await expect(f.locator('[data-role="saisie-delegation"]')).toBeVisible();
  await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await f.locator('[data-role="saisie-delegation"]').check();
  await capturer(page, 'AD5-delegation-clair');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f).toHaveCount(0);
  const w = await ecritures(page);
  expect(w.map((x) => x.nom)).toEqual(['tresorerie_ajouter_ligne', 'tresorerie_delegation']);
  expect(w[1].corps).toEqual({ echeance_id: 'e-cree', delegation: true });
  expect(Object.keys(w[0].corps)).not.toContain('delegation');   // la création ne change pas : la délégation passe par sa propre porte
});

test('AD5 la délégation échoue après la création : la ligne reste créée, la fenêtre se ferme, le message dit quoi faire', async ({ page }) => {
  await ouvrir(page, { refusDelegation: true });
  await themeAD(page, 'clair');
  await ouvrirAjouter(page);
  const f = fenetre(page);
  await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await f.locator('[data-role="saisie-delegation"]').check();
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Ligne créée, mais la délégation n’a pas pu être posée : ouvre la ligne et choisis Délégation.' })).toBeVisible();
  expect((await ecritures(page)).map((x) => x.nom)).toEqual(['tresorerie_ajouter_ligne', 'tresorerie_delegation']);
}, ATTENDUES);

test('AD5 case cochée puis dépense qui revient : aucune délégation n\'est demandée', async ({ page }) => {
  await ouvrir(page);
  await themeAD(page, 'clair');
  await ouvrirAjouter(page);
  const f = fenetre(page);
  await f.locator('[data-role="choix-societe"]').selectOption({ label: 'Société C' });
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await f.locator('[data-role="saisie-delegation"]').check();
  await f.locator('[data-role="revient"] input[value="mois"]').check();
  await f.locator('[data-role="saisie-echeance"]').fill('2027-01-31');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f).toHaveCount(0);
  expect((await ecritures(page)).map((x) => x.nom)).toEqual(['tresorerie_ajouter_ligne']);
});
