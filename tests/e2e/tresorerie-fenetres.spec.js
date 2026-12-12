// Module Trésorerie, PR 4 : les fenêtres « Modifier une facture », « + Facture » et « Lignes retirées ». Un test par critère du brief (T-PR4.<n>) et une capture par critère visible, à comparer aux
// dessins 2 (Modifier), 3 (+ Facture) et 5 (historique et retirées). Format ordinateur seulement. Aucun réseau réel : la porte est un faux réseau (tests/e2e/_tresorerie-faux.js) qui NOTE chaque écriture
// dans window.__ecritures. Captures dans tests/e2e/captures/tresorerie-fenetres/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-fenetres/', import.meta.url));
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
const ligneDe = (page, texte) => page.locator('tr[data-echeance]', { hasText: texte });

test('T-PR4.30 les deux boutons sont prêts et ouvrent leur fenêtre ; Excel et Imprimer restent grisés', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="modifier-facture"]')).toBeEnabled();
  await expect(page.locator('[data-role="ajouter-facture"]')).toBeEnabled();
  await expect(page.locator('[data-role="bientot"][data-bouton="Excel"]')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('[data-role="modifier-facture"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toBeVisible();
  await capturer(page, 'T-PR4.30-modifier-ouverte');
});

test('T-PR4.31 un clic sur le NOM choisit la société ; un clic sur le numéro ou ailleurs choisit la société ET la facture', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'Société B').locator('[data-role="lien-societe"]').click();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toHaveValue('societe b');
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveCount(0);
  await fermer(page);
  await ligneDe(page, 'FA-202').locator('[data-role="lien-facture"]').click();
  await expect(fenetre(page).locator('[data-role="choix-facture"] input:checked')).toHaveCount(1);
  await expect(fenetre(page).locator('[data-role="apercu"]')).toContainText('1 000,00');
  await expect(fenetre(page).locator('[data-role="actions"] [data-action="payer"]')).toBeVisible();
  await capturer(page, 'T-PR4.31-facture-choisie');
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
  await expect(fenetre(page).locator('[data-action="payer"]')).toHaveCount(0);
  await fermer(page);
  await ligneDe(page, 'FA-101').click({ position: { x: 5, y: 5 } });
  await fenetre(page).locator('[data-action="corriger"]').click();
  await expect(fenetre(page).locator('[data-role="aide-achats"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="saisie-montant"]')).toBeDisabled();
  await expect(fenetre(page).locator('[data-role="saisie-echeance"]')).toBeEnabled();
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

test('T-PR4.38 « + Facture » : société existante, montant obligatoire, UN appel avec des centimes entiers, tableau relu', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="ajouter-facture"]').click();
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

test('T-PR4.39 « + Facture » : nouvelle société, dépense qui revient (jour de l\'échéance exigé), avertissement de la base montré sans bloquer', async ({ page }) => {
  await ouvrir(page, { avertissements: [{ code: 'nom_proche', message: 'Une société au nom très proche existe déjà' }] });
  await page.locator('[data-role="ajouter-facture"]').click();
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
  await page.locator('[data-role="ajouter-facture"]').click();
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
  await page.locator('[data-role="modifier-facture"]').click();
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
