// Module Trésorerie, PR 9 : la section « E-mail hebdomadaire » (Réglages > Trésorerie). Un test par critère du brief 09 (nom : T-PR9.E<n>), une capture par état, en thème clair ET sombre.
// Ordinateur seulement (1280 px). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js (l'aperçu est fabriqué par le VRAI code du serveur). Aucun e-mail n'est envoyé.
// Captures dans tests/e2e/captures/tresorerie-courriel/ (jamais commitées). Données inventées. Aucun dessin pour cette section (écarts : sans objet).
import { PRENOMS } from '../_prenoms-communs.js';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES, previsionDe, AUJOURDHUI } from './_tresorerie-faux.js';
import { construireCourriel } from '../../functions/src/base/tresorerie-courriel-contenu.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-courriel/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const sombreDe = (s) => (s ? 'sombre' : 'clair');

async function ouvrirSection(page, { sombre = false, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route: 'reglages' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  const section = page.locator('#reglages-courriel-tresorerie');
  await expect(section).toBeVisible();
  return section;
}

for (const sombre of [false, true]) {
  test(`T-PR9.E1 (${sombreDe(sombre)}) aucune adresse réglée : la phrase dit que rien ne part, avec son ⓘ`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre });
    const etat = section.locator('[data-role="courriel-etat"]');
    await expect(etat).toContainText('Aucun e-mail hebdomadaire ne part : aucune adresse n’est réglée.');
    await expect(etat).toHaveAttribute('data-etat', 'rien');
    await etat.locator('.bouton-info').click();
    await expect(page.getByText('Les adresses qui reçoivent l’e-mail sont réglées', { exact: false }).first()).toBeVisible();
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR9.E1-aucune-adresse-${sombreDe(sombre)}`);
  });

  test(`T-PR9.E2 (${sombreDe(sombre)}) adresses réglées mais envoi pas branché : la phrase dit quand, à combien, et que l'envoi n'est pas branché`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre, courriel: { destinataires: 2, copie: 1, refusees: 0, jour: 1, heure: 7, envoi_branche: false } });
    const etat = section.locator('[data-role="courriel-etat"]');
    await expect(etat).toContainText('Chaque lundi vers 7 h, à 2 personnes, plus 1 personne en copie. L’envoi n’est pas encore branché.');
    await expect(etat.locator('.bouton-info')).toHaveCount(1);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR9.E2-pas-branche-${sombreDe(sombre)}`);
  });

  test(`T-PR9.E3 (${sombreDe(sombre)}) prêt : « Chaque lundi vers 7 h, à 2 personnes. », rien d'autre ; une adresse non autorisée le dit`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre, courriel: { destinataires: 2, copie: 0, refusees: 1, jour: 1, heure: 7, envoi_branche: true } });
    const etat = section.locator('[data-role="courriel-etat"]');
    await expect(etat).toHaveText('Chaque lundi vers 7 h, à 2 personnes.');
    await expect(etat).toHaveAttribute('data-etat', 'pret');
    await expect(section.locator('[data-role="courriel-refusees"]')).toBeVisible();
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR9.E3-pret-${sombreDe(sombre)}`);
  });

  test(`T-PR9.E4 (${sombreDe(sombre)}) l'aperçu montre une rubrique de chaque sorte, les mêmes chiffres que l'écran, le solde, et rien n'est envoyé`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre, courriel: { destinataires: 1, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: true } });
    await section.locator('[data-action="apercu-courriel"]').click();
    const apercu = page.locator('[data-role="apercu"]');
    await expect(apercu).toBeVisible();
    await expect(apercu.locator('[data-rubrique]')).toHaveCount(6);
    await expect(apercu.locator('[data-rubrique="en_retard"] h3')).toContainText('À payer en retard : 1 facture, 100,00');
    await expect(apercu.locator('[data-rubrique="en_retard"]')).toContainText('Société A, facture FA-101, prévue le 30/09');
    await expect(apercu.locator('[data-rubrique="sans_date"]')).toContainText('Société H');
    await expect(apercu.locator('[data-rubrique="sans_date"]')).toContainText('– montant à confirmer');
    await expect(apercu.locator('[data-role="apercu-delegation"]')).toContainText('Délégation de paiement');
    await expect(apercu.locator('[data-role="apercu-solde"]')).toContainText('Aucun solde tapé');
    const texte = await apercu.innerText();
    expect(texte).not.toMatch(/\$|dollar/i);
    expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
    await capturer(page, `T-PR9.E4-apercu-${sombreDe(sombre)}`);
  });
}

test('T-PR9.E5 le serveur refuse la lecture (403) : « – ⓘ » dit pourquoi et le bouton d\'aperçu reste ; un aperçu refusé dit une phrase simple, sans détail', async ({ page }) => {
  const section = await ouvrirSection(page, { refusCourriel: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' }, refusApercu: { statut: 500, code: 'erreur_base', message: 'Détail interne.' } });
  const etat = section.locator('[data-role="courriel-etat"]');
  await expect(etat).toContainText('–');
  await expect(etat.locator('.bouton-info')).toHaveCount(1);
  await etat.locator('.bouton-info').click();
  await expect(page.getByText('Les réglages de l’e-mail n’ont pas pu être lus. Réessaie dans un instant.').first()).toBeVisible();
  await section.locator('[data-action="apercu-courriel"]').click();
  await expect(page.locator('[data-role="apercu-erreur"]')).toHaveText('L’aperçu n’a pas pu être préparé. Réessaie dans un instant.');
  await expect(page.locator('body')).not.toContainText('Détail interne');
  await capturer(page, 'T-PR9.E5-refuse-clair');
}, ATTENDUES);

test('T-PR9.E6 une lecture seule, par les bonnes portes, aucune écriture ; aucun prénom ni « CRM » ; la page tient en 1280 px', async ({ page }) => {
  const section = await ouvrirSection(page, { courriel: { destinataires: 1, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: true } });
  await expect(section.locator('[data-role="courriel-etat"]')).toContainText('Chaque lundi');
  const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('courriel')));
  // Depuis le bloc « Boîte d'envoi des e-mails » des Réglages (gabarit « fenêtre e-mail », E4), la page lit aussi l'état de la boîte d'envoi de l'appli : une LECTURE, toujours la même.
  const boiteEnvoi = appels.filter((a) => a.chemin === '/action/courriel_etat');
  for (const a of boiteEnvoi) expect(a).toEqual({ methode: 'POST', chemin: '/action/courriel_etat', corps: { reglage: true } });
  expect(boiteEnvoi.length).toBeLessThanOrEqual(1);
  expect(appels.filter((a) => a.chemin !== '/action/courriel_etat')).toEqual([{ methode: 'POST', chemin: '/action/tresorerie_lire_courriel', corps: {} }]);
  expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  const texte = await section.innerText();
  expect(texte).not.toMatch(PRENOMS);
  expect(texte).not.toMatch(/CRM/);
  const l = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: window.innerWidth }));
  expect(l.page).toBeLessThanOrEqual(l.fenetre);
});

test('T-PR9.E7 le HTML de l\'e-mail tel qu\'un lecteur de courrier l\'affiche : lisible, rubriques dans l\'ordre de la spec, bouton jaune, pièce jointe dite, sans image ni script', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 1000 });
  const c = construireCourriel({ lignes: LIGNES(), prevision: previsionDe(LIGNES(), {}), aujourdhui: AUJOURDHUI, lien: 'https://app.exemple.test/#/tresorerie/tableau', piece: { nom: '2026-12-15 tresorerie.xlsx' } });
  await page.setContent(c.html);
  const titres = await page.locator('body div[style*="font-weight:700"]').allInnerTexts();
  expect(titres.map((t) => t.replace(/^[^A-Za-zÀ-ÿ]+/, '').split(' :')[0])).toEqual(['À encaisser en retard', 'À payer en retard', 'À payer sous 7 jours', 'À encaisser sous 7 jours', 'Lettres de change à 30 jours', 'Sans date']);
  await expect(page.getByRole('link', { name: 'Ouvrir la trésorerie' })).toBeVisible();
  await expect(page.getByText('joint à cet e-mail')).toBeVisible();
  expect(await page.locator('img, script').count()).toBe(0);
  await page.screenshot({ path: `${DOSSIER}T-PR9.E7-html-de-l-email.png`, fullPage: true, animations: 'disabled' });
});
