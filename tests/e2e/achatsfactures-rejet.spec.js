// Spec 10, PR 10c (16/12/2026) : « ✕ Rejeter » sur la fiche d'une facture, la fenêtre « Rejeter la facture », la facture suivante et la vignette « Annuler » de 8 s (critères C1 à C7).
// Faux réseau : celui des onglets (_faux-reseau-factures-onglets.js), avec la porte du rejet de la migration 113 en petit. Données inventées (dépôt public) ; captures jamais commitées.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { rejeter } from './_rejet.js';
import { sansAccepter } from './_compter.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/achatsfactures-rejet/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
/** Capture de 900 px de large, barre latérale rognée (ou d'un seul élément : la fenêtre, un message). */
async function capturer(page, nom, element = null) {
  if (element) { await element.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); return; }
  const gauche = await page.evaluate(() => { const m = document.querySelector('.menu, nav.menu, #menu'); return m ? Math.round(m.getBoundingClientRect().right) : 0; });
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: gauche, y: 40, width: 900, height: 860 } });
}

async function demarrer(page, { route = 'achatsfactures/examiner/a1', options = {} } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, ...options });
  await connecter(page, undefined, { route });
}
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
const decision = (page) => page.locator('[data-bloc="decision"]');
async function attendreFiche(page, id) {
  await expect(page).toHaveURL(new RegExp(`examiner/${id}$`));
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const faux = (page, f) => page.evaluate(f);
const statut = (page, id) => page.evaluate((i) => window.__faux.factures.find((f) => f.id === i).statut, id);

test('C1 « ✕ Rejeter » remplace « Refuser » et « Refuser : c’est un doublon » ; il est aussi sur une facture dont l’agence est choisie ; « Accepter » n’existe plus (23/12/2026)', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/examiner/a14' }); // a14 : doublon de h9 (même fournisseur, même numéro)
  await attendreFiche(page, 'a14');
  await expect(decision(page).locator('[data-action="rejeter"]')).toHaveText('Rejeter');
  await expect(decision(page).locator('[data-action="refuser"], [data-action="refuser-doublon"]')).toHaveCount(0);
  await expect(decision(page).getByText('Refuser : c’est un doublon')).toHaveCount(0);
  await sansAccepter(page);
  await capturer(page, 'C1-fiche-a-traiter');
  await aller(page, 'achatsfactures/examiner/h1'); // agence choisie
  await attendreFiche(page, 'h1');
  await expect(decision(page).locator('[data-action="rejeter"]')).toBeVisible();
  await capturer(page, 'C1-fiche-agence-choisie');
});

test('C2-C3 la fenêtre : 4 motifs, rien de coché, « Rejeter la facture » grisé avec sa raison ; la phrase est obligatoire pour Fraude et Erreur seulement', async ({ page }) => {
  await demarrer(page);
  await attendreFiche(page, 'a1');
  await decision(page).locator('[data-action="rejeter"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Rejeter la facture');
  await expect(f.locator('legend')).toHaveText('Pourquoi ? (un seul choix)');
  await expect(f.locator('input[name="motif-rejet"]')).toHaveCount(4);
  for (const code of ['fraude', 'erreur', 'pas_une_facture', 'doublon']) await expect(f.locator(`input[data-motif="${code}"]`)).not.toBeChecked();
  await expect(f.locator('label.rejet-motif')).toHaveText(['Fraude', 'Erreur', 'Ce n’est pas une facture(relevé, attestation, situation de travaux…)', 'Doublon(la même facture reçue deux fois)']);
  await expect(f).toContainText('Explique en quelques mots (obligatoire pour Fraude et Erreur, au moins 3 caractères)');
  const bouton = f.getByRole('button', { name: 'Rejeter la facture' });
  const raison = page.locator('[data-role="raison-grise"]');
  await expect(bouton).toBeDisabled();
  await expect(raison).toHaveText('Choisis pourquoi tu rejettes la facture.');
  await expect(f.getByRole('button', { name: 'Annuler' })).toBeEnabled();
  await capturer(page, 'C2-fenetre-ouverte', page.locator('.dialogue-rejet'));
  await f.locator('input[data-motif="fraude"]').check();
  await expect(bouton).toBeDisabled();
  await expect(raison).toHaveText('Explique en quelques mots (au moins 3 caractères).');
  await f.locator('[data-champ="phrase-rejet"]').fill('ab');
  await expect(bouton).toBeDisabled();
  await f.locator('[data-champ="phrase-rejet"]').fill('IBAN changé par téléphone, le fournisseur ne connaît pas cette facture.');
  await expect(bouton).toBeEnabled();
  await expect(raison).toBeHidden();
  await f.locator('[data-champ="phrase-rejet"]').fill('');
  await f.locator('input[data-motif="pas_une_facture"]').check();
  await expect(bouton).toBeEnabled(); // phrase facultative
  await f.locator('input[data-motif="erreur"]').check();
  await expect(bouton).toBeDisabled();
  await f.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await statut(page, 'a1')).toBe('a_valider'); // rien n'est écrit
});

test('C4 avertissements orange, jamais bloquants : montant et chantier d’une facture comptée, original d’un doublon déjà rejeté, « Doublon » suggéré', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/liste', options: { retouches: {} } });
  await faux(page, () => {
    const h1 = window.__faux.factures.find((f) => f.id === 'h1');
    Object.assign(h1, { chantier_id: 'c1', montant_ht: 100 });
    window.__faux.rejets = [{ facture_id: 'h1', original_de: ['h8'] }]; // h8 a été rejetée comme doublon de h1
  });
  await aller(page, 'achatsfactures/examiner/h1');
  await attendreFiche(page, 'h1');
  const f = await rejeter(page, { zone: decision(page), motif: 'fraude', phrase: 'IBAN changé par téléphone.', valider: false });
  const avert = f.locator('[data-role="avertissement-rejet"]');
  await expect(avert.nth(0)).toHaveText(/Cette facture comptait pour 100,00\s€ dans le chantier « Villa Orvaline » ; elle n’y comptera plus\./);
  await expect(avert.nth(1)).toHaveText('Cette facture est l’original d’un doublon déjà rejeté (facture FQ-099).');
  await expect(f.getByRole('button', { name: 'Rejeter la facture' })).toBeEnabled(); // l'outil avertit, il ne bloque pas
  await capturer(page, 'C4-avertissements-sombre', page.locator('.dialogue-rejet')); // thème par défaut : sombre
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'C4-avertissements-clair', page.locator('.dialogue-rejet'));
  await page.evaluate((t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, theme);
  await f.getByRole('button', { name: 'Annuler' }).click();
  // Une facture « à traiter », doublon repéré : la suggestion « Doublon » quand un autre motif est coché, rien quand « Doublon » l'est.
  await aller(page, 'achatsfactures/examiner/a14');
  await attendreFiche(page, 'a14');
  const g = await rejeter(page, { zone: decision(page), motif: 'erreur', phrase: '', valider: false });
  await expect(g.locator('[data-role="avertissement-rejet"]')).toHaveText(['Une facture identique existe déjà : tu veux peut-être choisir « Doublon ».']);
  await g.locator('input[data-motif="doublon"]').check();
  await expect(g.locator('[data-role="avertissement-rejet"]')).toHaveCount(0);
});

test('C5 erreurs rouges, fenêtre ouverte et saisie gardée : « recharge la page » si la facture a changé, sinon la phrase générale et celle du serveur', async ({ page }) => {
  await demarrer(page);
  await attendreFiche(page, 'a1');
  await faux(page, () => { window.__faux.refusRejet = { code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }; });
  const f = await rejeter(page, { zone: decision(page), motif: 'erreur', phrase: 'Montant mal lu.' });
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(f.locator('[data-champ="phrase-rejet"]')).toHaveValue('Montant mal lu.');
  await faux(page, () => { window.__faux.refusRejet = { code: 'deja_rejetee', message: 'Cette facture est déjà rejetée.' }; });
  await f.getByRole('button', { name: 'Rejeter la facture' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cette facture vient de changer : recharge la page.'); // relecture Fable (8) : déjà rejetée = la facture a changé
  await faux(page, () => { window.__faux.refusRejet = { code: 'phrase_invalide', message: 'Explique en quelques mots.' }; });
  await f.getByRole('button', { name: 'Rejeter la facture' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le rejet n’a pas pu être enregistré. Réessaie. Explique en quelques mots.');
  await expect(f).toBeVisible();
  await capturer(page, 'C5-erreur', page.locator('.dialogue-rejet'));
  expect(await statut(page, 'a1')).toBe('a_valider');
});

test('C6 motif « Doublon » : la facture trouvée par le contrôle « Doublon » part comme original ; un autre motif, ou un rejet sans doublon repéré : aucun original', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/examiner/a14' });
  await attendreFiche(page, 'a14');
  await rejeter(page, { zone: decision(page), motif: 'doublon', phrase: '' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const recus = await faux(page, () => window.__faux.rejetsRecus);
  expect(recus).toEqual([{ facture_id: 'a14', motif_type: 'doublon', phrase: null, original_id: 'h9', ancien_statut_vu: 'a_valider' }]);
  await aller(page, 'achatsfactures/examiner/a12');
  await attendreFiche(page, 'a12');
  await rejeter(page, { zone: decision(page), motif: 'doublon', phrase: 'Reçue deux fois.' });
  await expect.poll(() => faux(page, () => window.__faux.rejetsRecus.length)).toBe(2);
  expect((await faux(page, () => window.__faux.rejetsRecus))[1]).toEqual({ facture_id: 'a12', motif_type: 'doublon', phrase: 'Reçue deux fois.', ancien_statut_vu: 'a_valider' });
});

const cliquerLigne = (page, id) => page.locator(`tr[data-facture="${id}"]`).locator('td[data-role="date"]').click();
const idOuverte = (page) => page.evaluate(() => location.hash.split('/').pop());

test('C7 depuis un VRAI clic sur une ligne de la liste : la facture suivante de la vue s’ouvre par le même chemin ; vignette « Facture … rejetée · Annuler » 8 s ; « Annuler » remet la facture, on reste sur la page ouverte, « Remis en place » et « Ouvrir … »', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/liste' });
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  const ordre = await page.locator('tbody tr[data-facture]').evaluateAll((els) => els.map((e) => e.dataset.facture));
  expect(ordre.length).toBeGreaterThan(2);
  const premiere = ordre[0];
  await cliquerLigne(page, premiere);
  await expect.poll(() => idOuverte(page)).toBe(premiere);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await rejeter(page, { motif: 'erreur', phrase: 'Montant mal lu.' });
  await expect.poll(() => idOuverte(page)).toBe(ordre[1]); // la suivante DE LA VUE, dans l'ordre de l'écran
  const hashSuivante = await page.evaluate(() => location.hash);
  expect(hashSuivante.replace(/[^/]+$/, '')).not.toBe('#/achatsfactures/examiner/'); // ouverte par le chemin de la ligne (onglet du fournisseur ou facture seule), pas par la page Examiner
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  const nom = await page.evaluate((id) => { const f = window.__faux.factures.find((x) => x.id === id); return `${f.fournisseur} ${f.numero}`; }, premiere);
  const vignette = page.locator('.toast').filter({ hasText: `Facture ${nom} rejetée` });
  await expect(vignette).toBeVisible();
  await expect(vignette.getByRole('button', { name: 'Annuler' })).toBeVisible();
  expect(await statut(page, premiere)).toBe('refusee');
  await capturer(page, 'C7-suivante-et-vignette');
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  const remis = page.locator('.toast').filter({ hasText: 'Remis en place' });
  await expect(remis).toBeVisible();
  await expect(remis.getByRole('link', { name: `Ouvrir ${nom}` })).toBeVisible();
  expect(await faux(page, () => window.__faux.annulationsRecues)).toEqual([{ facture_id: premiere, phrase: 'Rejet annulé tout de suite après' }]);
  expect(await statut(page, premiere)).toBe('a_valider');
  await expect.poll(() => idOuverte(page)).toBe(ordre[1]); // on reste sur la facture ouverte
  await capturer(page, 'C7-remis-en-place');
});

test('C7 (B3, 25/12) : les autres factures de la vue sont finies ou rejetées : après le rejet, la liste « À traiter ou en cours », pas la facture d’à côté', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/examiner/a1', options: { toutesAValider: false } });
  await attendreFiche(page, 'a1');
  await faux(page, () => { for (const f of window.__faux.factures) if (f.statut === 'a_valider' && f.id !== 'a1') f.statut = 'acceptee'; window.__faux.avancement = window.__faux.factures.filter((f) => f.id !== 'a1').map((f) => ({ facture_id: f.id, rangees: 2, chantiers_reste: 0, chantiers_montants: 2, chantiers_total_ht: '100.00', chantiers_fait_ht: '100.00',
    lignes: 2, categories_morceaux: 2, categories_reste: 0, categories_montants: 2, categories_total_ht: '100.00', categories_fait_ht: '100.00' })); });
  await aller(page, 'achatsfactures/liste/toutes');
  await expect(page.locator('tbody tr[data-facture]').nth(1)).toBeVisible();
  await cliquerLigne(page, 'a1');
  await expect.poll(() => idOuverte(page)).toBe('a1');
  await rejeter(page, { motif: 'erreur', phrase: 'Montant mal lu.' });
  await expect(page).toHaveURL(/achatsfactures\/liste\/a-examiner$/);
});

test('C7 « Annuler » pendant que la liste est à l’écran : la ligne revient sans rechargement ; réponse avec `raison` (l’agence ou le chantier d’avant a disparu) : la phrase C11 et le lien', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/liste' });
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  const premiere = await page.locator('tbody tr[data-facture]').first().getAttribute('data-facture');
  await cliquerLigne(page, premiere);
  await expect.poll(() => idOuverte(page)).toBe(premiere);
  await faux(page, () => { window.__faux.raisonAnnulation = 'agence_inactive'; });
  await page.evaluate(() => { window.__marque = 'meme-page'; });
  await rejeter(page, { motif: 'erreur', phrase: 'Montant mal lu.' });
  await expect.poll(() => idOuverte(page)).not.toBe(premiere);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator(`tr[data-facture="${premiere}"]`)).toHaveCount(0); // rejetée : elle a quitté la vue
  await page.locator('.toast').filter({ hasText: 'rejetée' }).getByRole('button', { name: 'Annuler' }).click();
  const remis = page.locator('.toast').filter({ hasText: 'Rejet annulé' });
  await expect(remis).toHaveText(/Rejet annulé\. L’agence ou le chantier d’avant n’est plus disponible : choisis-les à nouveau\./); // A4 (FS-11) : plus de mot d'état
  await expect(remis.getByRole('link', { name: /^Ouvrir / })).toBeVisible();
  await expect(page.locator(`tr[data-facture="${premiere}"]`)).toHaveCount(1); // relecture Fable (6) : la ligne revient
  expect(await page.evaluate(() => window.__marque)).toBe('meme-page');
  await capturer(page, 'C7-ligne-revenue-raison');
});

test('C7 bis il n’en reste plus (ou on ne vient pas d’une liste) : la liste « À traiter ou en cours » ; « Annuler » en échec : message rouge, la facture reste rejetée', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/liste', options: { toutesAValider: false } });
  await faux(page, () => { for (const f of window.__faux.factures) if (f.statut === 'a_valider' && f.id !== 'a1') f.statut = 'acceptee'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreFiche(page, 'a1');
  await faux(page, () => { window.__faux.refusAnnulation = { code: 'facture_non_rejetee', message: 'Cette facture n’est pas rejetée : il n’y a rien à annuler.' }; });
  await rejeter(page, { zone: decision(page), motif: 'pas_une_facture', phrase: '' });
  await expect(page).toHaveURL(/achatsfactures\/liste\/a-examiner$/);
  const vignette = page.locator('.toast').filter({ hasText: 'rejetée' });
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.toast-erreur')).toHaveText('Le rejet n’a pas pu être annulé. Ouvre la facture et clique « Annuler le rejet ».');
  expect(await statut(page, 'a1')).toBe('refusee');
  await capturer(page, 'C7-annulation-en-echec');
});
