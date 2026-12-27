// Module Prévisionnel, PR 7 : corriger au crayon, historique, valider, export. Un test par critère du brief (le nom commence par 7.<n>), une capture par critère visible, en thème sombre ET clair, à comparer aux dessins B10 à B13.
// Ordinateur seulement. Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base (tests/e2e/_previsionnel-faux.js). Captures dans tests/e2e/captures/previsionnel/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { fabriquerClasseur } from '../_previsionnel-classeur.js';
import { balance, HAUT } from '../_previsionnel-balance.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};
const F = fabriquerClasseur();
const E = 100;
const LIGNES_BALANCE = [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]];
const balanceJanvier = () => balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: LIGNES_BALANCE });

/** Ouvre l'écran sur le mois donné ; `avecBalance` dépose une balance de janvier (la case « Produit 1 » a alors une valeur lue). */
async function ouvrir(page, { mois = 'Janvier', avecBalance = true, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME, ...options });
  if (avecBalance) await faux.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: balanceJanvier().toString('base64'), annee: 2026, mois: 1 });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(new RegExp(`^${mois}`)).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(mois);
  return faux;
}
const ligne = (page, libelle) => tout(page).locator('tr.previsionnel-ligne').filter({ hasText: libelle }).first();
const caseDe = (page, libelle, mois = 1) => ligne(page, libelle).locator(`td[data-mois="${mois}"]`);
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin.endsWith(a)).map((x) => x.corps), action);
const sansEspaces = (t) => t.replace(/[\s  ]/g, '');
async function corriger(page, libelle, texte, mois = 1) {
  await caseDe(page, libelle, mois).locator('[data-action="corriger"]').click();
  const champ = caseDe(page, libelle, mois).locator('input[data-saisie="montant"]');
  await champ.fill(texte);
  await champ.press('Enter');
}

test('7.1 saisie : le crayon ouvre le champ sur place ; Échap annule et rien n\'est écrit ; sur une case corrigée, « Lu sur la balance : … · Remettre cette valeur » la remet', async ({ page }) => {
  await ouvrir(page);
  const cellule = caseDe(page, 'Produit 1');
  await cellule.locator('[data-action="corriger"]').click();
  const champ = cellule.locator('input[data-saisie="montant"]');
  await expect(champ).toBeFocused();
  await expect(cellule.locator('[data-role="valeur-lue"]')).toContainText('Lu sur la balance');
  await champ.fill('9 999');
  await champ.press('Escape');
  await expect(champ).toHaveCount(0);
  expect((await appels(page, 'previsionnel_changer_montant')).length).toBe(0);
  const lu = sansEspaces(await cellule.innerText());
  await corriger(page, 'Produit 1', '1 500');
  await expect(cellule.locator('input')).toHaveCount(0);
  await cellule.locator('[data-action="corriger"]').click();
  const lue = cellule.locator('[data-role="valeur-lue"]');
  await expect(lue).toContainText('Lu sur la balance');
  await capturer(page, '7.1-saisie');
  await lue.getByRole('button', { name: 'Remettre cette valeur' }).click();
  await expect(cellule.locator('input')).toHaveCount(0);
  expect(sansEspaces(await cellule.innerText())).toBe(lu);
  expect((await appels(page, 'previsionnel_revenir_valeur_lue')).length).toBe(1);
});
test('7.1 saisie : Entrée enregistre le montant en centimes ; des lettres donnent une phrase sous le champ qui reste ouvert', async ({ page }) => {
  await ouvrir(page);
  const cellule = caseDe(page, 'Produit 1');
  await cellule.locator('[data-action="corriger"]').click();
  const champ = cellule.locator('input[data-saisie="montant"]');
  await champ.fill('abc');
  await champ.press('Enter');
  await expect(cellule.locator('[data-erreur="montant"]')).toContainText('écris un nombre');
  await expect(champ).toBeVisible();
  await capturer(page, '7.1-erreur');
  expect((await appels(page, 'previsionnel_changer_montant')).length).toBe(0);
  await champ.fill('1 500,50');
  await champ.press('Enter');
  await expect(cellule.locator('input')).toHaveCount(0);
  expect(sansEspaces(await cellule.innerText())).toContain('1500,50');
  expect((await appels(page, 'previsionnel_changer_montant')).at(-1).montant).toBe(150050);
});
/** Le crayon d'une autre ligne du mois choisi. */
const autreCrayon = (page) => tout(page).locator('tr.previsionnel-ligne').filter({ hasNotText: 'Produit 1' }).locator('td[data-mois="1"] [data-action="corriger"]').last(); // loin de la case en saisie (sa fenêtre couvre la ligne d'en dessous)
// 22/12/2026 (relecture Fable de la PR 1311, même course que la fiche facture) : pendant la relecture qui suit « Entrée », un crayon ouvert ne montre jamais l'ancien montant.
test('7.1 saisie (B2, 25/12) : sans « Entrée », un clic ailleurs ou un autre bouton de l\'écran enregistre ; rien de changé : rien n\'est écrit ; nombre illisible : le bouton attend', async ({ page }) => {
  await ouvrir(page);
  const cellule = caseDe(page, 'Produit 1');
  const champ = cellule.locator('input[data-saisie="montant"]');
  const saisir = async (texte) => { await cellule.locator('[data-action="corriger"]').click(); await champ.fill(texte); };
  const ailleurs = () => page.getByRole('heading', { level: 1 }).click();
  const montants = async () => (await appels(page, 'previsionnel_changer_montant')).map((a) => a.montant);
  await cellule.locator('[data-action="corriger"]').click();
  await ailleurs();
  await expect(champ).toHaveCount(0);
  expect(await montants()).toEqual([]);
  await saisir('1 500');
  await cellule.locator('[data-role="valeur-lue"]').click(); // un clic dans la bulle de la case n'enregistre pas
  await expect(champ).toHaveCount(1);
  await ailleurs();
  await expect(champ).toHaveCount(0);
  await expect.poll(() => montants()).toEqual([150000]);
  // Un autre crayon : la première case est enregistrée, puis l'autre s'ouvre.
  await saisir('1 600');
  await autreCrayon(page).click();
  await expect.poll(() => montants()).toEqual([150000, 160000]);
  await expect(champ).toHaveCount(0);
  await expect(tout(page).locator('input[data-saisie="montant"]')).toHaveCount(1);
  await tout(page).locator('input[data-saisie="montant"]').press('Escape');
  // « Valider le mois » : le montant tapé part avant la validation.
  await saisir('abc');
  await tout(page).locator('[data-action="valider-mois"]').click();
  await expect(cellule.locator('[data-erreur="montant"]')).toContainText('écris un nombre');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await champ.fill('1 700');
  await tout(page).locator('[data-action="valider-mois"]').click();
  await expect.poll(() => montants()).toEqual([150000, 160000, 170000]);
});

test('7.1 saisie (B2) : un geste pendant un enregistrement en cours attend sa réponse ; refusé : la case reste, avec la phrase, et le mois ne change pas', async ({ page }) => {
  await ouvrir(page);
  const champ = caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]');
  await page.evaluate(() => { window.__refusMontant = { code: 'refus', message: 'Refusé pour l’essai.' }; });
  await corriger(page, 'Produit 1', '1 500');
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await expect(caseDe(page, 'Produit 1').locator('[data-erreur="montant"]')).toBeVisible();
  await expect(champ).toHaveValue('1 500');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Janvier');
});
test('7.1 saisie (B2) : la feuille ne se relit pas après l’écriture : « Télécharger » ne plante pas', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page);
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  await caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]').fill('1 500');
  await page.evaluate(() => { window.__panneLecture = true; });
  await tout(page).locator('[data-action="telecharger"]').click();
  await expect(tout(page).locator('table[data-role="feuille"]')).toHaveCount(0);
  expect((await appels(page, 'previsionnel_changer_montant')).length).toBe(1);
  expect(erreurs).toEqual([]);
});

test('7.1 relecture lente après « Entrée » : crayons grisés le temps de la relecture ; le crayon rouvert montre le montant enregistré', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__lenteurLecture = 1500; });
  await corriger(page, 'Produit 1', '1 500');
  await expect(autreCrayon(page)).toBeDisabled(); // crayons grisés pendant la relecture
  await autreCrayon(page).click(); // un autre crayon : la feuille se redessine
  await tout(page).locator('input[data-saisie="montant"]').press('Escape');
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  await expect(caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]')).toHaveValue(/^1\s?500(,00)?$/);
});
// Même course, « Remettre cette valeur ».
test('7.1 relecture lente après « Remettre cette valeur » : le crayon rouvert montre la valeur lue', async ({ page }) => {
  await ouvrir(page);
  await corriger(page, 'Produit 1', '1 500');
  await expect(caseDe(page, 'Produit 1').locator('input')).toHaveCount(0);
  await page.evaluate(() => { window.__lenteurLecture = 1500; });
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  await caseDe(page, 'Produit 1').locator('[data-role="valeur-lue"]').getByRole('button', { name: 'Remettre cette valeur' }).click();
  await autreCrayon(page).click();
  await tout(page).locator('input[data-saisie="montant"]').press('Escape');
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  await expect(caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]')).not.toHaveValue(/^1\s?500(,00)?$/);
});
test('7.1 saisie : un champ vidé propose la valeur lue et n\'écrit rien tant qu\'on ne valide pas', async ({ page }) => {
  await ouvrir(page);
  const cellule = caseDe(page, 'Produit 1');
  await cellule.locator('[data-action="corriger"]').click();
  const champ = cellule.locator('input[data-saisie="montant"]');
  await champ.fill('');
  await expect(cellule.locator('[data-role="valeur-lue"]')).toContainText('Remettre cette valeur');
  expect((await appels(page, 'previsionnel_changer_montant')).length).toBe(0);
});

test('7.2 corrigée : la case corrigée n\'a AUCUNE marque et un total calculé suit', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars', avecBalance: false });
  const total = tout(page).locator('tr.previsionnel-calculee td[data-mois="3"]').first();
  const avant = await total.innerText();
  const cellule = caseDe(page, 'Produit 1', 3);
  const texteAvant = await cellule.innerText();
  await corriger(page, 'Produit 1', '12345', 3);
  await expect(cellule.locator('input')).toHaveCount(0);
  expect(sansEspaces(await cellule.innerText())).toContain('12345');
  expect(await cellule.innerText()).not.toBe(texteAvant);
  expect(await cellule.locator('[class*="corrig"], [data-corrige], [data-etat="corrige"]').count()).toBe(0);
  await expect.poll(async () => total.innerText()).not.toBe(avant);
  await capturer(page, '7.2-corrigee');
});

test('7.3 liste : « Corrections (N) » repliée en bas ; dépliée : quand, qui, case, valeur lue, corrigé en, par où', async ({ page }) => {
  await ouvrir(page);
  await expect(tout(page).locator('[data-role="corrections"] summary')).toContainText('Corrections (0)');
  await corriger(page, 'Produit 1', '1 500');
  const bloc = tout(page).locator('[data-role="corrections"]');
  await expect(bloc.locator('summary')).toContainText('Corrections (1)');
  await expect(bloc).not.toHaveAttribute('open', /.*/);
  await bloc.locator('summary').click();
  const rang = bloc.locator('table[data-role="corrections-liste"] tbody tr');
  await expect(rang).toHaveCount(1);
  await expect(rang.first()).toContainText('Produit 1');
  await expect(rang.first()).toContainText('écran');
  await expect(rang.first()).toContainText(/1\s?500/);
  await capturer(page, '7.3-corrections');
});
test('7.3 liste : sans correction, la phrase « Aucune correction pour ce mois. »', async ({ page }) => {
  await ouvrir(page, { mois: 'Février', avecBalance: false });
  const bloc = tout(page).locator('[data-role="corrections"]');
  await bloc.locator('summary').click();
  await expect(bloc).toContainText('Aucune correction pour ce mois.');
});

// 22/12/2026 (décision du propriétaire : plus de « défaire » dans un historique) : 7.4 cliquait « Remettre la valeur lue » DANS la fenêtre d'historique ; ce bouton est retiré.
// Le test vérifie maintenant que l'historique montre la correction sans aucun bouton, et que le crayon de la case garde « Remettre cette valeur » (même geste, même porte).
test('7.4 historique de case : le lien « Historique de cette case » ouvre l\'historique (lecture seule, aucun bouton « Remettre ») ; le crayon remet la balance', async ({ page }) => {
  await ouvrir(page);
  const cellule = caseDe(page, 'Produit 1');
  const lu = sansEspaces(await cellule.innerText());
  await corriger(page, 'Produit 1', '1 500');
  await cellule.locator('[data-action="corriger"]').click();   // PR 8 : le clic sur le chiffre ouvre le document ; l'historique est dans la fenêtre du crayon
  await cellule.locator('[data-action="ouvrir-historique"]').click();
  const hist = cellule.locator('[data-role="historique-popover"]');
  await expect(hist).toBeVisible();
  await expect(hist.locator('table[data-role="historique-case"] tbody tr')).toHaveCount(1);
  await expect(hist.locator('[data-action="remettre-valeur-lue"]')).toHaveCount(0);
  await expect(hist.getByRole('button', { name: /Remettre/ })).toHaveCount(0);
  await capturer(page, '7.4-historique');
  await hist.locator('[data-action="fermer-historique"]').click();
  await expect(hist).toHaveCount(0);
  await cellule.locator('[data-action="corriger"]').click();
  await cellule.locator('[data-role="valeur-lue"]').getByRole('button', { name: 'Remettre cette valeur' }).click();
  await expect.poll(async () => sansEspaces(await cellule.innerText())).toBe(lu);   // le montant ENTIER de la valeur lue est revenu
  expect((await appels(page, 'previsionnel_revenir_valeur_lue')).length).toBe(1);
});

test('7.5 valider : « Valider le mois » puis « Rouvrir le mois » ; un mois avec des cases à saisir avertit sans bloquer', async ({ page }) => {
  await ouvrir(page, { mois: 'Mai', avecBalance: false });
  await expect(tout(page).locator('[data-role="etat"]')).toHaveAttribute('data-mois-etat', 'ouvert');
  await expect(tout(page).locator('td[data-etat="a-saisir"]').first()).toBeVisible();   // mai a des cases à saisir
  await capturer(page, '7.5-ouvert');
  await tout(page).locator('[data-action="valider-mois"]').click();
  const alerte = page.getByRole('dialog');
  await expect(alerte).toContainText(/encore à saisir/);
  await capturer(page, '7.5-avertissement');
  await alerte.getByRole('button', { name: /Valider quand même/ }).click();
  await expect(tout(page).locator('[data-role="etat"]')).toHaveAttribute('data-mois-etat', 'valide');
  await expect(tout(page).locator('[data-action="rouvrir-mois"]')).toBeVisible();
  await capturer(page, '7.5-valide');
  await tout(page).locator('[data-action="rouvrir-mois"]').click();
  await expect(tout(page).locator('[data-role="etat"]')).toHaveAttribute('data-mois-etat', 'ouvert');
});

test('7.6 avertissement : changer un mois validé ouvre « Mars 2026 est déjà validé » avec UNE ligne ; Annuler n\'écrit rien, « Modifier quand même » écrit', async ({ page }) => {
  const faux = await ouvrir(page, { mois: 'Mars', avecBalance: false });
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 3 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Mars/).click();
  await corriger(page, 'Produit 1', '3 050', 3);
  const alerte = page.getByRole('dialog');
  await expect(alerte).toContainText('Mars 2026 est déjà validé');
  await expect(alerte).toContainText(/Produit 1\s*:\s*[\d\s  ,]+€\s*→\s*3[\s  ]050\s*€/);
  expect((await alerte.locator('p').allInnerTexts()).filter((t) => t.trim()).length).toBe(1);
  await expect(alerte.getByRole('button', { name: 'Annuler' })).toBeVisible();
  await capturer(page, '7.6-avertissement');
  await alerte.getByRole('button', { name: 'Annuler' }).click();
  expect((await appels(page, 'previsionnel_changer_montant')).filter((c) => c.confirme).length).toBe(0);
  await caseDe(page, 'Produit 1', 3).locator('input[data-saisie="montant"]').press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Modifier quand même' }).click();
  await expect.poll(async () => (await appels(page, 'previsionnel_changer_montant')).filter((c) => c.confirme === true).length).toBe(1);
});

test('7.7 mention : après une modification d\'un mois validé, « Modifié après validation » et le fichier à télécharger à nouveau', async ({ page }) => {
  const faux = await ouvrir(page, { mois: 'Mars', avecBalance: false });
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 3 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Mars/).click();
  await expect(tout(page).locator('[data-role="modifie-apres-validation"]')).toHaveCount(0);
  await corriger(page, 'Produit 1', '3 050', 3);
  await page.getByRole('dialog').getByRole('button', { name: 'Modifier quand même' }).click();
  const mention = tout(page).locator('[data-role="etat"]');
  await expect(mention.locator('[data-role="modifie-apres-validation"]')).toContainText('Modifié après validation');
  await expect(mention).toContainText('télécharger');
  await capturer(page, '7.7-mention');
});

test('7.8 export : Réglages > Prévisionnel > Sauvegarde, un bouton qui télécharge un zip avec les CSV et le dernier fichier Excel', async ({ page }) => {
  await ouvrir(page);
  await corriger(page, 'Produit 1', '1 500');
  await expect(caseDe(page, 'Produit 1').locator('input')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Prévisionnel');
  const bouton = page.locator('#reglages-export-previsionnel [data-action="exporter-previsionnel"]');
  await expect(bouton).toBeVisible();
  await capturer(page, '7.8-bouton');
  const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(fichier.suggestedFilename()).toMatch(/^previsionnel-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const octets = await readFile(await fichier.path());
  expect(octets.subarray(0, 2).toString('latin1')).toBe('PK');
  const texte = octets.toString('latin1');
  for (const nom of ['valeurs.csv', 'corrections.csv', 'reponses-recapitulatif.csv', 'previsionnel.xlsx']) expect(texte).toContain(nom);
});
test('7.8 export : un refus du serveur se dit en français, sans téléchargement', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Prévisionnel');
  await page.evaluate(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (u, i) => (String(u).endsWith('previsionnel_exporter') ? new Response(JSON.stringify({ code: 'previsionnel_droit_refuse', message: 'x' }), { status: 403, headers: { 'Content-Type': 'application/json' } }) : f(u, i)); });
  await page.locator('#reglages-export-previsionnel [data-action="exporter-previsionnel"]').click();
  await expect(page.locator('.toast, [role="alert"]').filter({ hasText: /réservé|autoris/ }).first()).toBeVisible();
});

test('7.8 export : fichier Excel illisible, la sauvegarde part avec les CSV et le message le dit', async ({ page }) => {
  await ouvrir(page);
  await corriger(page, 'Produit 1', '1 500');
  await expect(caseDe(page, 'Produit 1').locator('input')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Prévisionnel');
  await page.evaluate(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (u, i) => (String(u).endsWith('previsionnel_telecharger_fichier') ? new Response(JSON.stringify({ code: 'erreur_base', message: 'x' }), { status: 503, headers: { 'Content-Type': 'application/json' } }) : f(u, i)); });
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('#reglages-export-previsionnel [data-action="exporter-previsionnel"]').click()]);
  const texte = (await readFile(await fichier.path())).toString('latin1');
  expect(texte).toContain('valeurs.csv');
  expect(texte).not.toContain('previsionnel.xlsx');
  await expect(page.locator('.toast, [role="alert"]').filter({ hasText: 'sans le fichier Excel' }).first()).toBeVisible();
});
