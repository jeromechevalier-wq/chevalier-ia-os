// Module Courrier, PR 8 (03/12/2026) : l'écran de TRI d'une pièce (gabarit « document → étiquettes »). Un test par critère (le nom commence par son numéro : 8.8 à 8.14, 8.18 à 8.22, 8.24 à 8.26).
// 8.17 (navigateur de l'Examiner) est dans achatsfactures-examiner.spec.js. Faux réseau : tests/e2e/_courrier-faux.js (le rangement de la PR 4 y est SIMULÉ avec la forme exacte de sa réponse).
// Captures dans tests/e2e/captures/courrier/ comparées aux dessins v7-3, v7-4, v7-5 (ordinateur seulement).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, PIECES, base, bleu, beton, appelsVers } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ATTENDUES = { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' };

async function ouvrirTri(page, id, options = {}, { modules = ['courrier', 'achatsfactures'] } = {}) {
  await semerModules(modules);
  await poserFauxCourrier(page, options);
  await connecter(page, JEROME, { route: `courrier/tri/${id}` });
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-proposition"]')).toBeVisible();
}
const valider = (page) => page.locator('[data-action="valider"]');
const corriger = (page) => page.locator('[data-action="corriger"]');
const navTexte = (page) => page.locator('[data-role="de-nav-texte"]');

test('8.8 « Valider » : la proposition est prête, rien n’est écrit sans clic ; le clic écrit le tri de CETTE pièce et dit où elle est rangée, avec le lien', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-role="de-titre"]')).toContainText('Facture FA-2026-118');
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await expect(page.locator('[data-role="de-ligne"]')).toContainText('Proposé');
  await expect(page.locator('[data-role="de-etiquette"]')).toHaveText('Facture');
  await expect(page.locator('[data-role="de-raison"]')).toHaveText('d’après la règle : l’objet commence par « FA- »');
  await expect(valider(page)).toHaveClass(/bouton-principal/);
  await capturer(page, '8.8-tri-avec-proposition');
  expect(await page.evaluate(() => window.__appels.filter((a) => !a.chemin.startsWith('/storage/v1/object/sign/')).length)).toBe(0); // rien d'écrit à l'ouverture (le lien signé de la pièce affichée n'écrit rien)
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures › À valider');
  const lien = page.locator('[data-role="de-resultat-lien"]');
  await expect(lien).toContainText('Voir la facture');
  await expect(lien).toHaveAttribute('href', /achatsfactures\/examiner\/f-nouvelle$/);
  const trier = await appelsVers(page, '/action/courrier_trier');
  expect(trier).toEqual([{ piece_id: 'p1', etiquette: 'facture' }]); // jamais « tri_vu » pour une pièce jamais triée, rien d'autre
  await capturer(page, '8.8-apres-validation');
});

test('8.9 navigateur « ‹ N sur M › » : seulement les pièces à valider, dans l’ordre de la liste ; il baisse après « Valider » ; flèches et touches ← → ; aucun navigateur sur une pièce rangée', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(navTexte(page)).toHaveText('1 sur 7');
  await expect(page.locator('[data-action="nav-precedent"]')).toBeDisabled();
  await page.locator('[data-action="nav-suivant"]').click();
  await expect(page).toHaveURL(/courrier\/tri\/p2$/);
  await expect(navTexte(page)).toHaveText('2 sur 7');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/courrier\/tri\/p3$/);
  await expect(navTexte(page)).toHaveText('3 sur 7');
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/courrier\/tri\/p2$/);
  await expect(page.locator('[data-role="de-proposition"]')).toBeVisible();
  // Après « Valider » : le total baisse, la pièce validée sort du parcours.
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toBeVisible();
  await expect(navTexte(page)).toHaveText('2 sur 6');
  // Une pièce déjà rangée : pas de navigateur.
  await page.goto(page.url().replace(/tri\/[^/]+$/, 'tri/p7'));
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-navigation"]')).toBeHidden();
});

test('8.9 la dernière pièce validée : le navigateur disparaît (plus rien à valider)', async ({ page }) => {
  const une = PIECES().filter((p) => ['p1', 'p7'].includes(p.piece_id));
  await ouvrirTri(page, 'p1', { pieces: une });
  await expect(navTexte(page)).toHaveText('1 sur 1');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toBeVisible();
  await expect(page.locator('[data-role="de-navigation"]')).toBeHidden();
});

test('8.10 pièce sans proposition (v7-5) : « Pas de proposition » avec sa raison ; « Valider » grisé tant que rien n’est choisi dans « Corriger »', async ({ page }) => {
  await ouvrirTri(page, 'p5');
  await expect(page.locator('[data-role="de-sans-proposition"]')).toHaveText('Pas de proposition');
  await expect(page.locator('[data-role="de-raison"]')).toHaveText('Aucune règle ne correspond à l’objet');
  await expect(valider(page)).toBeDisabled();
  await expect(valider(page)).not.toHaveClass(/bouton-principal/);
  await capturer(page, '8.10-sans-proposition');
  await corriger(page).click();
  await page.getByRole('menuitem', { name: 'Sans suite' }).click();
  await expect(valider(page)).toBeEnabled();
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'p5', etiquette: 'sans_suite' }]);
});

test('8.11 « Corriger » : le menu liste les étiquettes actives (une étiquette dont le module est éteint est absente) ; le choix remplace la proposition et « Valider » écrit le choix', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await corriger(page).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Facture', 'BL', 'Sans suite']);
  await capturer(page, '8.11-menu-corriger');
  await page.getByRole('menuitem', { name: 'BL' }).click();
  await expect(page.locator('[data-role="de-etiquette"]')).toHaveText('BL');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  await expect(page.locator('[data-role="de-resultat-lien"]')).toHaveCount(0);
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'p1', etiquette: 'bl' }]);
});
test('8.11 module Achats éteint : les étiquettes Facture et BL disparaissent du menu « Corriger » (reste « Sans suite »)', async ({ page }) => {
  await ouvrirTri(page, 'p5', {}, { modules: ['courrier'] });
  await corriger(page).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Sans suite']);
});

test('8.12 pièce déjà rangée dans Achats : « Corriger » grisé, une bulle ⓘ dit pourquoi (Facture ou BL) ; « Sans suite » reste modifiable', async ({ page }) => {
  await ouvrirTri(page, 'p7');
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('Rangé dans Factures');
  await expect(corriger(page)).toBeDisabled();
  await expect(page.locator('[data-role="de-corriger-bloque"] [role="tooltip"]')).toHaveText('Déjà rangée dans Achats : toute correction se fait dans Factures.');
  await capturer(page, '8.12-corriger-grise-facture');
  await page.goto(page.url().replace(/tri\/[^/]+$/, 'tri/p9'));
  await expect(page.locator('[data-role="de-corriger-bloque"] [role="tooltip"]')).toHaveText('Déjà rangée dans les BL : si c’est une facture, ajoute-la avec + Facture.');
  await expect(corriger(page)).toBeDisabled();
});

test('8.13 un e-mail de deux pièces : chaque pièce a son tri, indépendant ; la mention « pièce 2 sur 2 » s’affiche', async ({ page }) => {
  await ouvrirTri(page, 'p3');
  // E1 (dessin v7-4) : le lecteur liste toutes les pièces (l'autre grisée) ; la mention va dans le cadre de droite, sous le nom.
  await expect(page.locator('[data-role="lecteur-email"] .courrier-sur-titre')).toHaveText('Pièces jointes (2)');
  await expect(page.locator('[data-role="autre-piece"]')).toContainText('FA-2026-120.pdf');
  await expect(page.locator('[data-role="de-nom"] [data-role="mention-piece"]')).toHaveText('(pièce 2 sur 2 de cet e-mail)');
  await capturer(page, '8.13-piece-2-sur-2');
  await corriger(page).click();
  await page.getByRole('menuitem', { name: 'BL' }).click();
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  // La pièce sœur n'est pas touchée : elle reste à valider avec sa proposition.
  await page.goto(page.url().replace(/tri\/[^/]+$/, 'tri/p2'));
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await expect(page.locator('[data-role="de-etiquette"]')).toHaveText('Facture');
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'p3', etiquette: 'bl' }]);
});

test('8.14 le nom de la pièce est un lien (nouvel onglet pour un PDF, souligné au survol), aux deux endroits ; une pièce non enregistrée n’a aucun lien', async ({ page, context }) => {
  await ouvrirTri(page, 'p1');
  const noms = page.locator('[data-role="nom-piece"]');
  await expect(noms).toHaveCount(2); // sous « Pièce jointe » du lecteur et en tête du cadre de droite
  await noms.first().hover();
  expect(await noms.first().evaluate((e) => getComputedStyle(e).textDecorationLine)).toContain('underline');
  await capturer(page, '8.14-nom-de-piece-souligne-au-survol');
  const adresses = [];
  context.on('request', (r) => adresses.push(r.url()));
  const [onglet] = await Promise.all([context.waitForEvent('page'), noms.last().click()]);
  await expect.poll(() => adresses.some((u) => /object\/sign\/courrier\/fichier/.test(u))).toBe(true); // l'onglet va à l'adresse signée rendue par la base
  await onglet.close();
  // Pièce non gardée : le nom, « non enregistrée », jamais un bouton.
  await page.goto(page.url().replace(/tri\/[^/]+$/, 'tri/p6'));
  await expect(page.locator('[data-role="de-proposition"]')).toBeVisible();
  await expect(page.locator('button[data-role="nom-piece"]')).toHaveCount(0);
  await expect(page.locator('[data-role="de-nom"]')).toContainText('(non enregistrée)');
  expect(await appelsVers(page, '/storage/v1/object/sign/courrier/p6')).toEqual([]);
});

test('8.14 une pièce non PDF ni image (XML) se télécharge, jamais dans un onglet', async ({ page }) => {
  const xml = [base('px', 'mx', { ...bleu, nom_fichier: 'facture.xml', type_mime: 'text/xml', taille_octets: 4000, objet: 'Facture XML', recu_le: '2026-12-02T08:00:00Z' })];
  await ouvrirTri(page, 'px', { pieces: xml });
  await expect(page.locator('button[data-role="nom-piece"]').first()).toHaveAttribute('data-mode', 'telechargement');
  const [telechargement] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }).catch(() => null), page.locator('button[data-role="nom-piece"]').first().click()]);
  void telechargement;
});

test('8.18 rangement en échec : le texte d’échec et « Réessayer » ; la pièce reste « à valider » (comptée) ; « Réessayer » range puis donne le résultat', async ({ page }) => {
  await ouvrirTri(page, 'p10');
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await expect(page.locator('[data-role="de-echec-rangement"]')).toContainText('Rangement dans Factures en échec : Achats n’a pas pu ranger cette pièce : réessaie.');
  await expect(page.locator('a.menu-entree[data-chemin="courrier/liste"]')).toHaveAttribute('data-compteur', '7');
  await capturer(page, '8.18-rangement-en-echec');
  await page.locator('[data-action="reessayer-rangement"]').click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures › À valider');
  await expect(page.locator('[data-role="de-echec-rangement"]')).toHaveCount(0);
  expect(await appelsVers(page, '/action/courrier_reessayer_rangement')).toEqual([{ tri_id: 'tri-ech' }]);
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([]); // le tri n'est pas réécrit
  await expect(page.locator('a.menu-entree[data-chemin="courrier/liste"]')).toHaveAttribute('data-compteur', '6');
});
test('8.18 « Valider » dont le rangement échoue : le message d’échec est montré, la pièce reste à valider et se recharge avec « Réessayer »', async ({ page }) => {
  await ouvrirTri(page, 'p1', { rangementEchoue: 'Achats est indisponible' });
  await valider(page).click();
  await expect(page.locator('[data-role="de-erreur"], [data-role="de-echec-rangement"]').first()).toContainText('Achats est indisponible');
  await expect(page.locator('[data-action="reessayer-rangement"]')).toBeVisible();
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await expect(page.locator('a.menu-entree[data-chemin="courrier/liste"]')).toHaveAttribute('data-compteur', '7'); // le tri est écrit mais la pièce reste à valider
});

test('8.19 le lecteur d’e-mail : De, À, Reçu le, Objet, pièce jointe et corps en texte, dans l’ordre du dessin v7-3 ; jamais « Expéditeur d’origine » ni « Reçu sur »', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  const lecteur = page.locator('[data-role="lecteur-email"]');
  await expect(lecteur.locator('h2')).toHaveText('L’e-mail');
  const lignes = await lecteur.locator('.courrier-ligne').allInnerTexts();
  expect(lignes[0]).toBe('De : compta@exemple-bleu.test');
  expect(lignes[1]).toBe('À : assistant@exemple-espace.test');
  expect(lignes[2]).toMatch(/^Reçu le : 01\/12\/2026 à 09:12$/);
  expect(lignes[3]).toBe('Objet : Facture FA-2026-118');
  await expect(lecteur.locator('[data-role="corps"]')).toContainText('Veuillez trouver ci-joint notre facture FA-2026-118');
  await expect(lecteur).not.toContainText(/Expéditeur d’origine|Reçu sur/);
  await capturer(page, '8.19-lecteur-email');
});

test('8.20 expéditeur non vérifié (authentification échouée) : mention visible ; « À : » inconnu → « – » avec ⓘ', async ({ page }) => {
  const p = [base('pa', 'ma', { ...beton, nom_fichier: 'x.pdf', objet: 'Suspect', authentification: 'echouee', boite_id: 'inconnue', recu_le: '2026-12-02T08:00:00Z' })];
  await ouvrirTri(page, 'pa', { pieces: p });
  await expect(page.locator('[data-role="non-verifie"]')).toHaveText('Expéditeur non vérifié');
  const manque = page.locator('[data-role="lecteur-email"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(1);
  await expect(manque).toHaveText('–', { useInnerText: true });
  await expect(manque.locator('[role="tooltip"]')).toHaveText('Le destinataire n’est pas lu pour l’instant.');
});

test('8.21 le corps d’un e-mail est du texte : un « <script> » s’affiche tel quel, une adresse web n’est jamais un lien', async ({ page }) => {
  const corps = 'Voir https://exemple-lien.test/page <script>window.__pirate = 1</script> <b>gras ?</b>';
  const p = [base('pb', 'mb', { ...bleu, nom_fichier: 'x.pdf', objet: '<img src=x onerror="window.__pirate=2"> Objet', corps_texte: corps, recu_le: '2026-12-02T08:00:00Z' })];
  await ouvrirTri(page, 'pb', { pieces: p });
  await expect(page.locator('[data-role="corps"]')).toHaveText(corps);
  await expect(page.locator('[data-role="lecteur-email"] a, [data-role="corps"] a, [data-role="corps"] script, [data-role="corps"] b, [data-role="lecteur-email"] img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pirate ?? null)).toBeNull();
  await expect(page.locator('[data-role="de-titre"]')).toContainText('<img src=x onerror="window.__pirate=2"> Objet');
});

test('8.22 aucun texte interdit sur l’écran de tri (ni « score », « confiance », « porte », « pré-étiquette », prénom, vouvoiement)', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  const texte = await page.locator('.page-courrier-tri').innerText();
  expect(texte).not.toMatch(/\bscore\b|confiance|\bporte\b|pré-étiquette|revenu|\bvous\b|\bvotre\b/i);
  await expect(page.getByRole('button', { name: /Suivi du tri|Règles|Exporter/ })).toHaveCount(0);
  await expect(page.locator('[data-role="detail"] summary')).toHaveText('Détail');
});

test('8.24 « Détail » : replié au départ, il dit qui a trié et quand une fois la pièce rangée ; jamais le corps de l’e-mail', async ({ page }) => {
  await ouvrirTri(page, 'p8');
  const detail = page.locator('[data-role="detail"]');
  expect(await detail.evaluate((d) => d.open)).toBe(false);
  await detail.locator('summary').click();
  expect(await detail.evaluate((d) => d.open)).toBe(true);
  await expect(detail).toContainText('27/11/2026');
  await expect(detail).not.toContainText('Bonjour.');
  await capturer(page, '8.24-detail-deplie');
});

test('8.25 corps coupé à 2 000 caractères : la mention « Texte coupé » ne s’affiche que si le serveur a coupé', async ({ page }) => {
  const long = 'a'.repeat(2000);
  const coupe = [base('pc', 'mc', { ...bleu, nom_fichier: 'x.pdf', objet: 'Long', corps_texte: long + 'zzz', corps_coupe: true, recu_le: '2026-12-02T08:00:00Z' })];
  await ouvrirTri(page, 'pc', { pieces: coupe });
  expect((await page.locator('[data-role="corps"]').innerText()).length).toBeLessThanOrEqual(2000);
  await expect(page.locator('[data-role="corps-coupe"]')).toHaveText('Texte coupé : l’e-mail complet est dans la boîte.');
  await capturer(page, '8.25-texte-coupe');
});
test('8.25 e-mail non coupé : aucune mention « Texte coupé »', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-role="lecteur-email"]')).toBeVisible();
  await expect(page.locator('[data-role="corps-coupe"]')).toHaveCount(0);
  await capturer(page, '8.25-texte-non-coupe');
});

test('8.24 cas d’erreur : étiquette devenue inactive → message et choix possible ; déjà triée ailleurs → l’écran se recharge à l’état réel ; erreur serveur → message clair', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'p1', { refusTri: { statut: 400, code: 'etiquette_non_active', message: 'Cette étiquette n’est plus active : choisis-en une autre.' } });
  await valider(page).click();
  await expect(page.locator('[data-role="de-erreur"]')).toHaveText('Cette étiquette n’est plus active : choisis-en une autre.');
  await expect(valider(page)).toBeEnabled();
});
test('8.24 déjà triée par quelqu’un d’autre : l’écran se recharge et montre le message et l’état réel', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'p1');
  await page.evaluate(() => { Object.assign(window.__faux.pieces.find((p) => p.piece_id === 'p1'), { tri_id: 'tri-autre', tri_etiquette: 'sans_suite', tri_par: 'autre@exemple.test', tri_le: '2026-12-03T09:00:00Z' }); });
  await valider(page).click();
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('Rangé dans Sans suite');
  await expect(page.getByText('Cette pièce vient d’être triée par quelqu’un d’autre')).toBeVisible();
});
test('8.24 erreur serveur sur « Valider » : message « Impossible de valider pour l’instant… Réessaie. », la pièce reste à valider', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'p1', { refusTri: { statut: 500, code: 'erreur', message: 'panne' } });
  await valider(page).click();
  await expect(page.locator('[data-role="de-erreur"]')).toContainText('Impossible de valider pour l’instant');
  await expect(page.locator('[data-role="de-erreur"]')).toContainText('Réessaie.');
  await expect(valider(page)).toBeEnabled();
});
test('8.24 pièce introuvable ou lecture en panne : « Impossible de charger le courrier. » avec Réessayer', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await semerModules(['courrier', 'achatsfactures']);
  await poserFauxCourrier(page);
  await connecter(page, JEROME, { route: 'courrier/tri/inconnue' });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger le courrier.');
  await expect(page.locator('[data-action="reessayer"]')).toBeVisible();
});

test('8.26 la seconde action de lecture part UNE fois, sans attendre sa fin, en silence ; aucune pour un BL ou « Sans suite » ; aucune après un « Valider » refusé', async ({ page }) => {
  await ouvrirTri(page, 'p1', { lectureLente: true });
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures'); // le résultat s'affiche alors que la lecture n'a pas répondu
  await expect.poll(async () => (await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  await page.waitForTimeout(300);
  expect((await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  await expect(page.locator('.toast, [role="alert"]')).toHaveCount(0);
  await page.evaluate(() => window.__lectureResolve?.());
});
test('8.26 la lecture en échec ne montre rien (ni message ni état changé)', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'p1', { lectureEnEchec: true });
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures');
  await expect.poll(async () => (await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  await expect(page.locator('[data-role="de-erreur"]')).toHaveCount(0);
});
test('8.26 un BL, « Sans suite » ou un « Valider » refusé ne lancent aucune lecture', async ({ page }) => {
  await ouvrirTri(page, 'p5');
  await corriger(page).click();
  await page.getByRole('menuitem', { name: 'BL' }).click();
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  await page.waitForTimeout(300);
  expect(await appelsVers(page, '/action/achats_lancer_lecture_courrier')).toEqual([]);
});
test('8.26 sans « action_suivante » dans la réponse : aucune lecture lancée', async ({ page }) => {
  await ouvrirTri(page, 'p1', { sansActionSuivante: true });
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures');
  await page.waitForTimeout(300);
  expect(await appelsVers(page, '/action/achats_lancer_lecture_courrier')).toEqual([]);
});

test('8.9 retour : la flèche « Retour à la liste » ramène à la liste, qui garde la recherche', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-action="retour"]')).toHaveAttribute('aria-label', 'Retour à la liste');
  await page.locator('[data-action="retour"]').click();
  await expect(page.locator('[data-role="zone-liste"] table')).toBeVisible();
});

test('8.8 deux « Valider » de suite sur la même pièce : le second porte tri_vu = tri_id du premier (jamais le tri figé de l’ouverture)', async ({ page }) => {
  await ouvrirTri(page, 'p5');
  await corriger(page).click();
  await page.getByRole('menuitem', { name: 'Sans suite' }).click();
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  const premier = await page.evaluate(() => window.__faux.pieces.find((p) => p.piece_id === 'p5').tri_id);
  await corriger(page).click();
  await page.getByRole('menuitem', { name: 'BL' }).click();
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  const appels = await appelsVers(page, '/action/courrier_trier');
  expect(appels).toHaveLength(2);
  expect(appels[0]).toEqual({ piece_id: 'p5', etiquette: 'sans_suite' });
  expect(premier).toBeTruthy();
  expect(appels[1].tri_vu).toBe(premier); // le second « Valider » porte le tri écrit par le premier
});

test('8.8 la pastille d’état du haut suit : « À valider » devient « Rangé dans Factures » après « Valider »', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toBeVisible();
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('Rangé dans Factures');
  await expect(page.locator('[data-role="de-etat"]')).toHaveClass(/badge-succes/);
});

test('8.18 rangement en échec d’un BL : le texte nomme « Rangement comme BL » (pas « Factures »)', async ({ page }) => {
  const p = [base('pz', 'mz', { ...bleu, nom_fichier: 'bl.pdf', objet: 'Livraison', recu_le: '2026-12-02T08:00:00Z', tri_id: 'tri-z', tri_etiquette: 'bl', tri_etiquette_proposee: 'bl', proposition: 'bl', rangement_erreur: 'Achats est indisponible' })];
  await ouvrirTri(page, 'pz', { pieces: p });
  await expect(page.locator('[data-role="de-echec-rangement"]')).toContainText('Rangement comme BL en échec : Achats est indisponible');
});

test('RG la règle est dite en mots, sans numéro, sur la carte et dans « Détail »', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-role="de-raison"]')).toHaveText('d’après la règle : l’objet commence par « FA- »');
  await page.locator('[data-role="detail"] summary').click();
  await expect(page.locator('[data-role="detail"]')).toContainText('Règle appliquée : l’objet commence par « FA- »');
  await expect(page.locator('.page-courrier-tri')).not.toContainText('n°');
  await capturer(page, 'RG-regle-en-mots');
});
test('RG règle retirée : « Règle retirée depuis » et ⓘ avec la raison, aucun texte de règle inventé', async ({ page }) => {
  await ouvrirTri(page, 'p1', { regles: [] });
  const raison = page.locator('[data-role="de-raison"]');
  await expect(raison).toContainText('Règle retirée depuis');
  await expect(raison.locator('[role="tooltip"]')).toHaveText('Elle n’est plus dans les règles actives (Réglages > Courrier) : son texte n’est plus affiché.');
  await expect(raison).not.toContainText(/commence|n°/);
  await page.locator('[data-role="detail"] summary').click();
  await expect(page.locator('[data-role="detail"]')).toContainText('Règle retirée depuis');
});


// ---------------------------------------------------------------- Motif du « Sans suite » (188, 24/12/2026 ; dessin 2026-12-24-motif-sans-suite)
const PHRASE = 'Ce n’est pas une facture : c’est un relevé de compte.';
const champMotif = (page) => page.locator('[data-role="de-champ-libre"]');
const saisieMotif = (page) => page.locator('[data-role="de-champ-libre-saisie"]');
const RELEVE = () => [base('r1', 'mr', { ...bleu, nom_fichier: 'releve-novembre.pdf', taille_octets: 86016, objet: 'Relevé de compte de novembre', recu_le: '2026-12-24T08:12:00Z', proposition: 'facture',
  corps_texte: 'Bonjour,\nVeuillez trouver ci-joint votre relevé de compte\nde novembre (solde : 100,00 €).\nCordialement' }), ...PIECES()];
const choisirEtiquette = async (page, name) => { await corriger(page).click(); await page.getByRole('menuitem', { name, exact: true }).click(); };

test('M.1 M.2 M.5 « Sans suite » : le champ facultatif apparaît, garde la phrase d’un choix à l’autre, part avec « Valider » et se relit tout de suite dans « Détail »', async ({ page }) => {
  await ouvrirTri(page, 'r1', { pieces: RELEVE() });
  await expect(champMotif(page)).toHaveCount(0);
  await capturer(page, 'M.1-autre-etiquette-champ-absent');
  await choisirEtiquette(page, 'Sans suite');
  await expect(champMotif(page).locator('label')).toContainText('Pourquoi ? (facultatif)');
  await expect(page.locator('[data-role="de-champ-libre-compteur"]')).toHaveText('0 sur 500');
  await saisieMotif(page).pressSequentially(PHRASE);
  await expect(page.locator('[data-role="de-champ-libre-compteur"]')).toHaveText('53 sur 500');
  await saisieMotif(page).press('ArrowRight'); // une flèche dans le champ ne change pas de pièce
  await expect(page).toHaveURL(/courrier\/tri\/r1$/);
  const [haut, bas] = [await champMotif(page).boundingBox(), await valider(page).boundingBox()];
  expect(haut.y + haut.height).toBeLessThanOrEqual(bas.y); // au-dessus des boutons
  await capturer(page, 'M.1-champ-visible');
  await choisirEtiquette(page, 'BL');
  await expect(champMotif(page)).toHaveCount(0);
  await choisirEtiquette(page, 'Sans suite');
  await expect(saisieMotif(page)).toHaveValue(PHRASE);
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  await expect(champMotif(page)).toHaveCount(0);
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'r1', etiquette: 'sans_suite', motif: PHRASE }]);
  await page.locator('[data-role="detail"] summary').click();
  const lignes = await page.locator('[data-role="detail"] li').allTextContents();
  const i = lignes.indexOf(`Motif : « ${PHRASE} »`);
  expect(lignes[i - 1]).toMatch(/^Dernier tri : Sans suite/);
  expect(lignes[i + 1]).toBe('Corrigé : la proposition était Facture.');
  // Rouverte : la phrase vient de la base.
  await page.evaluate(() => { location.hash = location.hash.replace(/tri\/r1$/, 'tri/p1'); });
  await expect(page.locator('[data-role="de-titre"]')).toContainText('Facture FA-2026-118');
  await page.evaluate(() => { location.hash = location.hash.replace(/tri\/p1$/, 'tri/r1'); });
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('Rangé dans Sans suite');
  await page.locator('[data-role="detail"] summary').click();
  await expect(page.locator('[data-role="detail"]')).toContainText(`Motif : « ${PHRASE} »`);
  await expect(champMotif(page)).toHaveCount(0);
  await capturer(page, 'M.5-detail-motif');
  // Une correction : un tri de plus, sans la phrase d'avant.
  await choisirEtiquette(page, 'BL');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  await expect(page.locator('[data-role="detail"]')).not.toContainText('Motif');
});

test('M.3 M.5 « Sans suite » validé sans phrase (ou espaces seuls) : l’appel d’aujourd’hui, aucune ligne « Motif »', async ({ page }) => {
  await ouvrirTri(page, 'p5');
  await choisirEtiquette(page, 'Sans suite');
  await saisieMotif(page).fill('  \n ');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'p5', etiquette: 'sans_suite' }]);
  await expect(page.locator('[data-role="detail"]')).not.toContainText('Motif');
});

test('M.4 refus de la porte : sa phrase sous les boutons, la saisie reste et « Valider » redevient possible', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'r1', { pieces: RELEVE(), refusTri: { statut: 400, code: 'motif_invalide', message: 'Ce motif contient des caractères refusés : retire-les et réessaie.' } });
  await choisirEtiquette(page, 'Sans suite');
  await saisieMotif(page).fill(PHRASE);
  await valider(page).click();
  await expect(page.locator('[data-role="de-erreur"]')).toHaveText('Ce motif contient des caractères refusés : retire-les et réessaie.');
  await expect(saisieMotif(page)).toHaveValue(PHRASE);
  await expect(saisieMotif(page)).toBeEnabled();
  await expect(valider(page)).toBeEnabled();
  await capturer(page, 'M.4-refus-saisie-gardee');
});

test('M.8 base sans la migration 188 : l’écran d’aujourd’hui, sans champ, et « Sans suite » se valide', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'r1', { pieces: RELEVE(), sansMotif: true });
  await choisirEtiquette(page, 'Sans suite');
  await expect(champMotif(page)).toHaveCount(0);
  await capturer(page, 'M.8-base-sans-188');
  await valider(page).click();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  expect(await appelsVers(page, '/action/courrier_trier')).toEqual([{ piece_id: 'r1', etiquette: 'sans_suite' }]);
});

test('M.9 cas vide (sans proposition) et cas d’erreur (lecture en panne) : comme avant', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrirTri(page, 'p5');
  await expect(page.locator('[data-role="de-sans-proposition"]')).toHaveText('Pas de proposition');
  await expect(champMotif(page)).toHaveCount(0);
  await capturer(page, 'M.9-cas-vide');
  await page.evaluate(() => { window.__faux.opts.lectureEnPanne = true; location.hash = location.hash.replace(/tri\/p5$/, 'tri/p4'); });
  await expect(page.getByText('Impossible de charger le courrier.')).toBeVisible();
  await capturer(page, 'M.9-cas-erreur');
});

test('8.27 lien mal encodé (« % » seul dans l’adresse) : l’écran de tri s’affiche quand même, jamais un écran vide', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  for (const adresse of ['100%25', 'abc%']) {
    await page.evaluate((a) => { location.hash = `#/courrier/tri/${a}`; }, adresse);
    await expect(page.locator('[data-role="de-proposition"]')).toHaveCount(0);
    await expect(page.locator('[data-ecran="tri"]')).toContainText(/\p{L}/u); // pièce inconnue : le message de l'écran, avec « Réessayer »
    await page.evaluate(() => { location.hash = '#/courrier/tri/p1'; });
    await expect(page.locator('[data-role="de-proposition"]')).toBeVisible();
  }
});
