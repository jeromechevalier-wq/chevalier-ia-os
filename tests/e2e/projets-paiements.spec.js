// Écran « Paiements » du module Projets (16/12/2026, dessin validé par Jérôme) : toutes les factures de tous les projets dans un tableau.
// Un test par point du brief (le nom commence par son numéro). Captures dans tests/e2e/captures/projets-paiements/ (ou le dossier CAPTURES_PAIEMENTS), ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, allerA, creerProjet, creerOrganisation, lireDocument, listerDocuments, ecrireDocument, jour } from './outils.js';

test.describe.configure({ mode: 'parallel' });

const DOSSIER = process.env.CAPTURES_PAIEMENTS || fileURLToPath(new URL('./captures/projets-paiements/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = async (page, nom, { souris = true } = {}) => { if (souris) await page.mouse.move(1300, 880); return page.screenshot({ path: `${DOSSIER.replace(/\/?$/, '/')}${nom}.png`, fullPage: true, animations: 'disabled' }); }; // la souris s'écarte : pas d'infobulle du menu sur la capture
const dialogue = (page) => page.getByRole('dialog');
const ligne = (page, texte) => page.locator('.ligne-paiement', { hasText: texte });

async function attendreModeles() {
  await expect.poll(async () => (await listerDocuments('projets_modeles')).length, { timeout: 15_000 }).toBe(2);
}

/** Même forme que les vrais tests du 16/12/2026 (noms remplacés : dépôt public), plus une facture en retard (sans client) et une facture seulement demandée. */
async function donnees() {
  await ecrireDocument('crm_parametres/reglages', { societeFacturation: 'AssertPro' }); // réglage « Société qui fait les factures » (les options manquantes sont reposées par l'appli)
  await creerOrganisation('o1', { nom: 'Client A' });
  await creerOrganisation('o2', { nom: 'Client B' });
  await creerProjet('pr1', { titre: 'Formation A', organisationId: 'o1', factures: [
    { id: 's1', libelle: 'Facture AssertPro : 2 journées de formation', montant: 1440, dateEnvoi: jour(0), datePaiement: null, statut: 'a_payer' },
  ] });
  await creerProjet('pr2', { titre: 'Formation B', organisationId: 'o2', factures: [
    { id: 'd1', libelle: 'Abonnement Claude Code', montant: 180, dateEnvoi: jour(0), datePaiement: jour(0), statut: 'payee', sansFacture: true },
    { id: 'd2', libelle: 'Paiement direct', montant: 200, dateEnvoi: null, datePaiement: null, statut: 'a_payer', sansFacture: true },
    { id: 'd3', libelle: 'Facture AssertPro : 2 h de formation', montant: 220, dateEnvoi: jour(0), datePaiement: null, statut: 'a_payer' },
  ] });
  await creerProjet('pr3', { titre: 'Projet sans client', factures: [
    { id: 'r1', libelle: 'Vieille facture', montant: 50, dateEnvoi: jour(-40), datePaiement: null, statut: 'a_payer' },
    { id: 'q1', libelle: 'Acompte 30 %', montant: 300, dateEnvoi: null, dateDemande: jour(0), datePaiement: null, statut: 'a_payer' },
    { id: 'ab1', libelle: 'Ancienne abandonnée', montant: 70, dateEnvoi: null, datePaiement: null, statut: 'abandonnee', raison: 'Client injoignable' },
  ] });
}

async function ouvrir(page) {
  await donnees();
  await connecter(page);
  await attendreModeles();
  await allerA(page, 'Paiements');
  await expect(page.locator('.page-paiements h1')).toHaveText('Paiements');
  await expect(page.locator('.ligne-paiement')).toHaveCount(7);
}

test('P1 menu « Paiements », listes du mois et du client, 3 cartes, tableau trié (retard, à payer, demandées, payées), total du mois, légende', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('.menu-entree[data-chemin="projets/paiements"]')).toHaveClass(/actif/);
  await expect(page.locator('[data-champ="mois"]')).toHaveValue(jour(0).slice(0, 7));
  await expect(page.locator('[data-champ="client"] option')).toHaveText(['Tous les clients', 'Client A', 'Client B', 'Sans client']);
  await expect(page.locator('[data-role="carte-recu"]')).toContainText('Reçu ce mois');
  await expect(page.locator('[data-role="carte-recu"] .paiements-carte-montant')).toHaveText('180 €');
  await expect(page.locator('[data-role="carte-a-recevoir"] .paiements-carte-montant')).toHaveText('2 210 €');
  await expect(page.locator('[data-role="carte-retard"]')).toContainText('En retard (plus de 30 jours)');
  await expect(page.locator('[data-role="carte-retard"] .paiements-carte-montant')).toHaveText('50 €');
  await expect(page.locator('[data-role="carte-retard"]')).toHaveClass(/carte-retard-actif/);
  await expect(page.locator('.tableau-paiements thead th')).toHaveText(['Client', 'Paiement', 'Montant', 'Étapes de la facture', 'État', 'Action']);
  // tri : en retard, puis à payer par échéance (sans échéance en dernier), puis demandées, puis payées ; s1 et d3 ont la même échéance (ordre libre entre eux)
  const ordre = await page.locator('.ligne-paiement').evaluateAll((l) => l.map((x) => [x.dataset.facture, x.dataset.etat]));
  expect(ordre.map(([, e]) => e)).toEqual(['retard', 'a_payer', 'a_payer', 'a_payer', 'demandee', 'payee', 'abandonnee']);
  expect([ordre[0][0], ordre[3][0], ordre[4][0], ordre[5][0]]).toEqual(['r1', 'd2', 'q1', 'd1']);
  await expect(ligne(page, 'Vieille facture').locator('.pastille-paiement')).toHaveText('⚠ En retard');
  await expect(ligne(page, '2 journées').locator('.pastille-paiement')).toHaveText('⏱ À payer');
  await expect(ligne(page, 'Acompte 30 %').locator('.pastille-paiement')).toHaveText('Demandée');
  await expect(ligne(page, 'Abonnement').locator('.pastille-paiement')).toHaveText('✓ Payé');
  await expect(ligne(page, '2 journées').locator('.col-montant')).toHaveText('1 440 €');
  await expect(ligne(page, '2 journées').locator('a.cellule-nom')).toHaveAttribute('href', /projets\/projets\/pr1/);
  await expect(page.locator('[data-role="total-paiements"]')).toContainText('Total du mois');
  await expect(page.locator('[data-role="total-paiements"]')).toContainText('2 390 €');
  await expect(page.locator('[data-role="total-paiements"]')).toContainText('180 € reçus, 2 210 € à recevoir');
  await expect(page.locator('[data-role="legende"] .pastille-paiement')).toHaveText(['Demandée', '⏱ À payer', '⚠ En retard', '✓ Payé', 'Abandonné']);
  await capturer(page, 'P1-ecran-paiements');
});

test('P2 étapes de la facture : demandée, envoyée au client, payée (avec l’échéance) ; coche verte quand c’est fait, rond gris sinon', async ({ page }) => {
  await ouvrir(page);
  const etapes = (texte) => ligne(page, texte).locator('.etape-facture');
  await expect(etapes('2 journées')).toHaveText([/Demandée à AssertPro : –/, /Envoyée au client \d\d\/\d\d/, /Payée : avant le /]);
  await expect(etapes('2 journées').nth(1)).toHaveAttribute('data-fait', 'oui');
  await expect(etapes('2 journées').nth(0)).toHaveAttribute('data-fait', 'non');
  await expect(etapes('Acompte 30 %')).toHaveText([/Demandée à AssertPro \d\d\/\d\d/, /Envoyée au client : –/, /Payée : –/]);
  await expect(etapes('Abonnement').last()).toHaveText(/Payée le \d\d\/\d\d/);
  await capturer(page, 'P2-etapes');
});

test('P3 donnée manquante : « – » suivi du ⓘ, jamais une case vide (sans client, sans facture, échéance inconnue)', async ({ page }) => {
  await ouvrir(page);
  const manquante = (texte) => ligne(page, texte).locator('[data-role="donnee-manquante"]');
  await expect(manquante('Vieille facture').first().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Aucune organisation ni personne/);
  await expect(ligne(page, 'Vieille facture')).toContainText('Projet sans client');
  await expect(manquante('Paiement direct').first().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas de facture AssertPro pour ce paiement/);
  await expect(manquante('Paiement direct').last().locator('[data-role="info"]')).toHaveAttribute('aria-label', /pas de date limite/);
  await expect(manquante('Acompte 30 %').last().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas encore envoyée au client/);
  await ligne(page, 'Paiement direct').locator('[data-role="info"]').first().hover();
  await expect(page.locator('.bouton-info.ouvert .bulle-info')).toContainText('Pas de facture AssertPro');
  // abandonnée sans aucune date : visible dans le mois, « – » et ⓘ sur la date
  await expect(manquante('Ancienne abandonnée').last().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Date d’abandon non renseignée/);
  await capturer(page, 'P3-donnee-manquante', { souris: false });
});

test('P4 « Encaisser » ouvre la même fenêtre que la fiche projet ; la ligne passe à « Payé » et les cartes suivent', async ({ page }) => {
  await ouvrir(page);
  await ligne(page, '2 h de formation').locator('[data-action="encaisser"]').click();
  await expect(dialogue(page)).toContainText('Facture payée : Facture AssertPro : 2 h de formation');
  await expect(dialogue(page)).toContainText('Une facture se paie en entier');
  await capturer(page, 'P4-encaisser-fenetre');
  await dialogue(page).getByRole('button', { name: 'Encaisser' }).click();
  await expect(page.locator('.celebration.celebration-paiement')).toBeVisible();
  await page.locator('.celebration.celebration-paiement').click();
  await expect(ligne(page, '2 h de formation')).toHaveAttribute('data-etat', 'payee');
  await expect(page.locator('[data-role="carte-recu"] .paiements-carte-montant')).toHaveText('400 €');
  await expect.poll(async () => (await lireDocument('projets_projets/pr2')).factures.find((f) => f.id === 'd3').statut).toBe('payee');
});

test('P5 « Envoyée au client » sur une ligne Demandée : la date d’envoi s’enregistre, la ligne passe à « À payer »', async ({ page }) => {
  await ouvrir(page);
  await ligne(page, 'Acompte 30 %').locator('[data-action="envoyee-au-client"]').click();
  await expect(dialogue(page).getByLabel('Date d’envoi au client')).toHaveValue(jour(0));
  await capturer(page, 'P5-envoyee-fenetre');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(ligne(page, 'Acompte 30 %')).toHaveAttribute('data-etat', 'a_payer');
  await expect.poll(async () => (await lireDocument('projets_projets/pr3')).factures.find((f) => f.id === 'q1').dateEnvoi).toBe(jour(0));
});

test('P6 filtres : un client, puis « Tous les mois »', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-champ="client"]').selectOption({ label: 'Client A' });
  await expect(page.locator('.ligne-paiement')).toHaveCount(1);
  await expect(page.locator('[data-role="carte-recu"] .paiements-carte-montant')).toHaveText('0 €');
  await expect(page.locator('[data-role="carte-a-recevoir"] .paiements-carte-montant')).toHaveText('1 440 €');
  await page.locator('[data-champ="client"]').selectOption({ label: 'Tous les clients' });
  await page.locator('[data-champ="mois"]').selectOption({ label: 'Tous les mois' });
  await expect(page.locator('[data-role="carte-recu"]')).toContainText('Reçu (tous les mois)');
  await expect(page.locator('[data-role="total-paiements"]')).toContainText('Total');
  await expect(page.locator('.ligne-paiement')).toHaveCount(7);
});

test('P7 option « Suivi des paiements » éteinte : plus d’entrée de menu, l’écran le dit', async ({ page }) => {
  await ouvrir(page);
  await ecrireDocument('crm_parametres/reglages', { suiviPaiements: false });
  await expect(page.locator('.menu-entree[data-chemin="projets/paiements"]')).toBeHidden();
  await expect(page.locator('[data-role="suivi-eteint"]')).toContainText('Le suivi des paiements est éteint');
  await capturer(page, 'P7-suivi-eteint');
});

test('P8 fiche projet (sans réglage de société : texte neutre) : « Demandée à la société de facturation le » et « Pas de facture (paiement direct) » dans l’ajout d’une facture', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Audit Lilas', phase: 'livraison' });
  await connecter(page);
  await attendreModeles();
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  await page.locator('[data-action="ouvrir-ajout-facture"]').click();
  await page.getByLabel('Libellé de la facture').fill('Acompte');
  await page.getByLabel('Montant de la facture en euros').fill('100');
  await page.getByLabel('Demandée à la société de facturation le').fill(jour(0));
  await capturer(page, 'P8-fiche-ajout-facture');
  await page.locator('[data-action="ajouter-facture"]').click();
  await expect(page.locator('.ligne-facture', { hasText: 'Acompte' })).toContainText("demandée aujourd'hui");
  await page.locator('[data-action="ouvrir-ajout-facture"]').click();
  await page.getByLabel('Libellé de la facture').fill('Paiement direct');
  await page.getByLabel('Montant de la facture en euros').fill('200');
  await page.locator('[data-champ="sans-facture"]').check();
  await expect(page.getByLabel('Demandée à la société de facturation le')).toBeDisabled();
  await page.locator('[data-action="ajouter-facture"]').click();
  await expect(page.locator('.ligne-facture', { hasText: 'Paiement direct' })).toContainText('pas de facture (paiement direct)');
  await expect.poll(async () => ((await lireDocument('projets_projets/pr1')).factures || []).map((f) => [f.libelle, f.dateDemande ?? null, f.sansFacture ?? null]))
    .toEqual([['Acompte', jour(0), null], ['Paiement direct', null, true]]);
  await capturer(page, 'P8-fiche-factures');
});

test('P9 Réglages : « Société qui fait les factures » (sous « Suivi des paiements ») s’enregistre dans les réglages et change l’étape « Demandée à … »', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/reglages/crm'; });
  const champ = page.locator('[data-option="societeFacturation"]');
  await expect(champ).toHaveValue('AssertPro');
  await champ.fill('Société X');
  await champ.press('Tab');
  await expect.poll(async () => (await lireDocument('crm_parametres/reglages'))?.societeFacturation).toBe('Société X');
  await capturer(page, 'P9-reglage-societe');
  await allerA(page, 'Paiements');
  await expect(ligne(page, '2 journées').locator('.etape-facture').first()).toHaveText(/Demandée à Société X : –/);
});

test('P10 fiche projet : la pastille « Abandonnée » est grise, comme sur l’écran Paiements (décision du 16/12/2026)', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Audit Lilas', phase: 'livraison', factures: [
    { id: 'f1', libelle: 'Acompte', montant: 300, dateEnvoi: jour(-5), datePaiement: jour(-2), statut: 'payee' },
    { id: 'f2', libelle: 'Solde', montant: 700, dateEnvoi: jour(-5), datePaiement: null, statut: 'abandonnee', raison: 'Geste commercial', dateAbandon: jour(-1) },
  ] });
  await connecter(page);
  await attendreModeles();
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  const pastille = page.locator('.ligne-facture', { hasText: 'Solde' }).locator('.statut-facture-abandonnee');
  await expect(pastille).toHaveText('Abandonnée');
  const couleur = await pastille.evaluate((el) => getComputedStyle(el).getPropertyValue('--couleur').trim());
  if (!process.env.CAPTURE_AVANT) expect(couleur.toLowerCase()).toBe('#8d8993');
  await page.locator('[data-section="projet-factures"]').scrollIntoViewIfNeeded();
  await page.mouse.move(1300, 880);
  await page.locator('[data-section="projet-factures"]').screenshot({ path: `${DOSSIER.replace(/\/?$/, '/')}P10-fiche-abandonnee-${process.env.CAPTURE_AVANT ? 'avant' : 'apres'}.png`, animations: 'disabled' });
});
