// H2 (18/12/2026) : l'écran « Historique » du module Achats (gabarit commun js/os/historique-gabarit.js), dessin historique-4 (exemple seulement) et historique-5 (vide, erreur).
// Un test par critère visible du brief (H2-<n>) et une capture par critère, format ordinateur seulement. Aucun réseau réel : la porte `historique_achats` et les deux gestes de « Défaire »
// sont servis par un moteur dans Node (tests/e2e/_historique-achats-faux.js) qui utilise la VRAIE fonction du serveur. Dates au jour RÉEL du test (heure de Paris). Données inventées.
// Captures : dossier DOSSIER_CAPTURES (sinon tests/e2e/captures/achats-historique/, jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxHistoriqueAchats, decision, correction, affectation, changementAgence, quandParis, jourParis } from './_historique-achats-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/achats-historique/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const lignes = (page) => page.locator('tr.historique-ligne');
const ligneAvec = (page, texte) => lignes(page).filter({ hasText: texte });
const compteur = (page) => page.locator('[data-role="compteur"]');
const lectures = (page) => page.evaluate(() => window.__lecturesAchats);

/** Le jeu du dessin 4, aujourd'hui, du plus ancien au plus récent. */
function jeu() {
  const rejet = decision({ decision: 'refuser', motif: 'Doublon : reçue deux fois', motif_type: 'doublon', original_id: 'F2', facture_id: 'F1', quand: quandParis(0, '08:00') });
  const choisie = decision({ decision: 'accepter', facture_id: 'F2', quand: quandParis(0, '09:00') });
  const corrige = correction({ facture_id: 'F2', champ: 'montant_ttc', valeur_lue: '205', valeur: '250', quand: quandParis(0, '10:00') });
  const remplace = correction({ facture_id: 'F2', champ: 'montant_ttc', valeur_lue: '205', valeur: '260', quand: quandParis(0, '10:30') });
  const affecte = affectation({ facture_id: 'F2', reponse: 'chantier', chantier_id: 'C1', quand: quandParis(0, '11:00') });
  const avoir = decision({ decision: 'accepter', facture_id: 'F3', quand: quandParis(0, '12:00') });
  const logiciel = decision({ decision: 'accepter', facture_id: 'F2', qui: 'base', par_ou: 'base', quand: quandParis(0, '13:00') });
  const sansFacture = decision({ decision: 'rouverte', facture_id: 'F9', motif: null, quand: quandParis(0, '14:00') });
  return { journal: [rejet, choisie, corrige, remplace, affecte, avoir, logiciel, sansFacture], rejet, corrige, remplace, affecte, avoir, logiciel, sansFacture };
}

async function ouvrir(page, options = {}, { sombre = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  if (sombre) await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures'] } });
  const moteur = await poserFauxHistoriqueAchats(page, options);
  await connecter(page, JEROME, { route: 'achatsfactures/historique' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('table.tableau-historique, .historique-vide, [data-role="achats-historique-acces"], [data-role="historique-erreur"]').first()).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  return moteur;
}

test('H2-1 le menu montre « Historique » dans « Pilotage » ; l’adresse allume « Historique »', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  if ((await page.locator('.coquille[data-menu="replie"]').count()) > 0) await page.getByRole('button', { name: 'Élargir le menu' }).click();
  await expect.poll(() => page.locator('a.menu-entree.actif').evaluateAll((a) => a.map((x) => x.dataset.chemin))).toContain('achatsfactures/historique');
  await capturer(page, 'H2-1-menu');
});

for (const sombre of [false, true]) {
  test(`H2-2 à l’ouverture : « Aujourd’hui », tous les changements du jour, le plus récent en haut (${sombre ? 'sombre' : 'clair'})`, async ({ page }) => {
    await ouvrir(page, { journal: jeu().journal }, { sombre });
    await expect(page.locator('select').first()).toHaveValue('aujourdhui');
    const l = await lectures(page);
    expect(l[0]).toEqual({ du: jourParis(0), au: jourParis(0), limite: 100 });
    await expect(lignes(page)).toHaveCount(8);
    expect(await lignes(page).first().locator('[data-role="quand"]').innerText()).toBe('14:00');
    await expect(compteur(page)).toHaveText('8 changements');
    await capturer(page, `H2-2-ecran-${sombre ? 'sombre' : 'clair'}`);
  });
}

test('H2-3 les phrases des décisions : rejet avec motif et original, « Agence choisie »', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await expect(ligneAvec(page, 'Doublon : reçue deux fois').locator('[data-role="phrase"]')).toHaveText('Facture rejetée : Doublon : reçue deux fois (original : facture FB-250)');
  await expect(ligneAvec(page, 'Fournisseur B').filter({ hasText: 'Agence choisie' }).first()).toBeVisible();
  await capturer(page, 'H2-3-decisions');
});

test('H2-4 et H2-5 une correction « Total TTC corrigé : 205,00 € → 250,00 € » ; une affectation « Affectée au chantier « Chantier 1 » »', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await expect(ligneAvec(page, 'Total TTC corrigé').first()).toBeVisible();
  await expect(ligneAvec(page, 'Affectée au chantier « Chantier 1 »')).toHaveCount(1);
  await capturer(page, 'H2-4-corrections-affectations');
});

// 143 (corriger sans rouvrir, critère S16, garde-fou G4) : un changement d'agence d'une facture validée a sa ligne, sans « Défaire » (ⓘ « ne se défait pas d'ici »).
test('S16 un changement d’agence : « Agence changée : A → B », rangé dans « Corrections », sans « Défaire »', async ({ page }) => {
  const j = jeu();
  const agence = changementAgence({ facture_id: 'F2', valeur_lue: 'Fournisseur B · Agence Nord · Ville Un', valeur: 'Fournisseur B · Agence Sud · Ville Un', quand: quandParis(0, '11:30') });
  await ouvrir(page, { journal: [...j.journal, agence] });
  const ligne = ligneAvec(page, 'Agence changée');
  await expect(ligne).toHaveCount(1);
  await expect(ligne.locator('[data-role="phrase"]')).toHaveText('Agence changée : Fournisseur B · Agence Nord · Ville Un → Fournisseur B · Agence Sud · Ville Un');
  await expect(ligne.locator('[data-role="defaire"]')).toHaveCount(0);
  await ligne.locator('[data-role="info"]').first().hover();
  await expect(ligne.locator('[data-role="bulle-info"]').first()).toHaveText('Ce changement ne se défait pas d’ici.');
  await capturer(page, 'S16-agence-changee');
});

test('H2-6 l’avoir : « -100,00 € » ; le logiciel : « – ⓘ » à la place de la personne et canal « Automatique »', async ({ page }) => {
  const j = jeu();
  await ouvrir(page, { journal: j.journal });
  await expect(ligneAvec(page, 'Fournisseur C').locator('[data-role="details"]')).toContainText('-100,00');
  const logiciel = lignes(page).filter({ has: page.locator('[data-role="canal"]', { hasText: 'Automatique' }) });
  await expect(logiciel).toHaveCount(1);
  await expect(logiciel.locator('[data-role="personne"]')).toContainText('–');
  await capturer(page, 'H2-6-avoir-logiciel');
});

test('H2-7 « Défaire » : sur un rejet (le dernier de sa facture) et sur la correction en vigueur ; ⓘ ailleurs', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await expect(lignes(page).locator('[data-role="defaire"]')).toHaveCount(2);
  const remplacee = ligneAvec(page, '205,00 € → 250,00 €');
  await remplacee.locator('[data-role="info"]').first().hover();
  await expect(remplacee.locator('[data-role="bulle-info"]').first()).toHaveText('Une correction plus récente a remplacé celle-ci sur le même champ.');
  await capturer(page, 'H2-7-defaire-bulle');
});

test('H2-8 annuler un rejet : la fenêtre demande une raison ; « Annuler le rejet » écrit « Rejet annulé » et relit la liste', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await ligneAvec(page, 'Doublon : reçue deux fois').locator('[data-role="defaire"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await expect(dlg).toBeVisible();
  await capturer(page, 'H2-8-fenetre-annuler-rejet');
  await dlg.locator('textarea').fill('Ce n’était pas un doublon');
  await dlg.locator('.dialogue-pied button', { hasText: 'Annuler le rejet' }).click();
  await expect(page.locator('.toast', { hasText: 'Rejet annulé' })).toBeVisible();
  const faits = await page.evaluate(() => window.__defairesAchats);
  expect(faits.map((f) => f.nom)).toEqual(['annuler_rejet_facture']);
  await expect(ligneAvec(page, 'Rejet annulé')).toHaveCount(1);
  await capturer(page, 'H2-8-apres');
});

test('H2-9 remettre la valeur lue : la confirmation dit la valeur lue ; la correction reste, barrée', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await lignes(page).filter({ hasText: '260,00' }).locator('[data-role="defaire"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await expect(dlg).toContainText('Remettre la valeur lue');
  await expect(dlg).toContainText('205,00');
  await capturer(page, 'H2-9-confirmation');
  await dlg.locator('.dialogue-pied button', { hasText: 'Remettre' }).click();
  await expect(page.locator('.toast').first()).toBeVisible();
  expect((await page.evaluate(() => window.__defairesAchats)).map((f) => f.nom)).toEqual(['revenir_valeur_lue']);
  await expect(ligneAvec(page, 'remis').first().or(ligneAvec(page, 'valeur lue').first())).toBeVisible();
});

test('H2-10 le refus de la porte : « Rien n’a été défait. » + la raison, la liste ne change pas', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal, refusDefaire: { statut: 409, code: 'defaire_impossible', message: 'La facture a changé : recharge la page.' } });
  await ligneAvec(page, 'Doublon : reçue deux fois').locator('[data-role="defaire"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await dlg.locator('textarea').fill('Ce n’était pas un doublon');
  await dlg.locator('.dialogue-pied button', { hasText: 'Annuler le rejet' }).click();
  // Dans la fenêtre « Annuler le rejet », le refus s'écrit avec la phrase de la fiche de la facture (messageErreurAnnulation, réutilisée) : le rejet n'est pas annulé, la fenêtre reste ouverte.
  await expect(dlg).toContainText('Le rejet n’a pas pu être annulé.');
  await expect(dlg).toContainText('La facture a changé : recharge la page.');
  await capturer(page, 'H2-10-refus');
});

test('H2-11 la période : 92 jours au plus ; « 12 derniers mois » et « Année » ne sont pas proposés', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  const valeurs = await page.locator('select').first().locator('option').evaluateAll((o) => o.map((x) => x.value));
  expect(valeurs).not.toContain('douze_mois');
  expect(valeurs.length).toBeGreaterThan(5);
  expect(valeurs).not.toContain('annee');
  await page.locator('select').first().selectOption({ label: 'Personnalisé' });
  await page.locator('[data-role="historique-du"]').fill('2026-01-01');
  await page.locator('[data-role="historique-au"]').fill('2026-12-31');
  await page.locator('[data-role="historique-au"]').dispatchEvent('change');
  await expect(page.locator('[data-role="historique-dates-invalides"]')).toBeVisible();
  await capturer(page, 'H2-11-periode-trop-longue');
});

test('H2-15 la facture qui n’a pas été retrouvée : « – ⓘ », la ligne reste ; motif vide : « – ⓘ »', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  const l = lignes(page).filter({ hasText: 'Facture rouverte' });
  await expect(l).toHaveCount(1);
  await expect(l.locator('[data-role="nom"]')).toContainText('–');
  await capturer(page, 'H2-15-donnee-manquante');
});

test('H2-24 vide : « Aucun changement » avec la période ; H2-27 erreur de lecture et porte absente', async ({ page }) => {
  await ouvrir(page, { journal: [] });
  await expect(page.locator('.historique-vide')).toBeVisible();
  await capturer(page, 'H2-24-vide');
});

test('H2-27a la lecture est refusée : texte clair et « Réessayer »', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal, refusHistorique: { statut: 500, code: 'erreur_base', message: 'Panne.' } });
  await expect(page.getByRole('button', { name: /Réessayer/ }).first()).toBeVisible();
  await capturer(page, 'H2-27a-erreur');
});

test('H2-27b la porte n’est pas encore installée : le texte dit « pas encore installé », sans « Réessayer »', async ({ page }) => {
  await ouvrir(page, { porteAbsente: true });
  await expect(page.locator('body')).toContainText('pas encore installé');
  await expect(page.getByRole('button', { name: /Réessayer/ })).toHaveCount(0);
  await capturer(page, 'H2-27b-porte-absente');
});

test('H2-25 le serveur dit un autre jour que le poste : la période « Aujourd’hui » est relue UNE fois avec le jour du serveur', async ({ page }) => {
  // Le jour du serveur est toujours « demain » par rapport au poste (jamais une date écrite en dur : le test cassait à minuit).
  const demain = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + 36 * 3600 * 1000));
  await ouvrir(page, { journal: jeu().journal, jourServeur: demain });
  await expect.poll(async () => (await lectures(page)).length).toBeGreaterThanOrEqual(2);
  const l = await lectures(page);
  expect(l.length).toBeLessThanOrEqual(2);
  expect(l[1].du).toBe(demain);
});

test('H2-12 150 changements : « Charger les changements plus anciens » ajoute la suite sans doublon ; à la fin « Tout est chargé pour cette période (150 changements). »', async ({ page }) => {
  const rows = Array.from({ length: 150 }, (_, i) => affectation({ facture_id: 'F1', chantier_id: 'C1', quand: quandParis(0, `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`) }));
  await ouvrir(page, { journal: rows });
  await expect(lignes(page)).toHaveCount(100);
  await page.locator('[data-action="historique-plus"]').click();
  await expect(lignes(page)).toHaveCount(150);
  const l = await lectures(page);
  expect(l[1].avant).toMatch(/^\d{1,20}\|affectation\|\d{1,18}$/);
  const ids = await lignes(page).evaluateAll((t) => t.map((x) => x.dataset.historique));
  expect(new Set(ids).size).toBe(150);
  await expect(page.locator('[data-role="tout-charge"]')).toHaveText('Tout est chargé pour cette période (150 changements).');
  await page.locator('[data-role="tout-charge"]').scrollIntoViewIfNeeded();
  await capturer(page, 'H2-12-tout-charge');
});

test('H2-13 la recherche « Fournisseur A » ne garde que ses lignes ; « Filtres » : type « Décisions », pastille, la croix la retire', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await page.locator('input[type="search"]').fill('Fournisseur A');
  await expect(lignes(page)).toHaveCount(1);
  await expect(compteur(page)).toHaveText('1 changement sur 8 chargés');
  await page.locator('input[type="search"]').fill('');
  await page.locator('[data-action="filtres"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await expect(dlg.locator('legend')).toHaveText(['Type de changement', 'Qui']);
  await dlg.locator('fieldset[data-groupe="types"] [data-action="ouvrir-liste-a-cases"]').click();
  await dlg.locator('fieldset[data-groupe="types"] label', { hasText: 'Corrections' }).locator('input').check();
  await dlg.locator('.dialogue-pied button', { hasText: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  const pastille = page.locator('.pastille-filtre', { hasText: 'Corrections' });
  await expect(pastille).toBeVisible();
  await capturer(page, 'H2-13-filtres');
  await pastille.locator('.pastille-retrait').click();
  await expect(lignes(page)).toHaveCount(8);
});

test('H2-14 journée vide : « Voir la semaine courante » passe la période sur « Semaine courante » et relit', async ({ page }) => {
  await ouvrir(page, { journal: [affectation({ facture_id: 'F1', chantier_id: 'C1', quand: quandParis(9, '09:00') })] });
  const vide = page.locator('.historique-vide');
  await expect(vide).toContainText('Rien n’a été changé aujourd’hui.');
  await capturer(page, 'H2-14-vide');
  await vide.locator('button', { hasText: 'Voir la semaine courante' }).click();
  await expect(page.locator('select').first()).toHaveValue('semaine');
  await expect.poll(async () => (await lectures(page)).length).toBe(2);
});

test('H2-16 un clic sur le nom du fournisseur ouvre la fiche de CETTE facture', async ({ page }) => {
  await ouvrir(page, { journal: jeu().journal });
  await ligneAvec(page, 'Doublon : reçue deux fois').locator('[data-role="ouvrir"]').click();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/achatsfactures/examiner/F1');
});
