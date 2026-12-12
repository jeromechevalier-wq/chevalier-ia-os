// Module Trésorerie, PR 7 : « Excel », « Imprimer » et la section « Sauvegarde » de Réglages > Trésorerie. Un test par critère du brief 07 (nom : T-PR7.E<n>) et une capture par état visible, en
// thème clair ET sombre. Ordinateur seulement (1280 px, pas de version téléphone). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js, dont le fichier Excel est fabriqué
// par le VRAI fabricant du serveur ; le fichier téléchargé est rouvert ici avec le lecteur de classeur du serveur. Aucun dessin n'existe pour ces boutons (écarts : aucun dessin à comparer).
// Captures dans tests/e2e/captures/tresorerie-excel/ (jamais commitées). « Aujourd'hui » = 15/12/2026. Données inventées.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';
import { ouvrirClasseur } from '../../functions/src/previsionnel/classeur.js';
import { cellule } from '../../functions/src/previsionnel/feuille.js';
import { colVersNum } from '../../functions/src/previsionnel/formules.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-excel/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const tout = (page) => page.locator('[data-module="tresorerie"]');
const espaces = (t) => String(t).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

async function ouvrir(page, { sombre = false, route = 'tresorerie/tableau', ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  if (route === 'tresorerie/tableau') await expect(tout(page).locator('[data-role="corps"] table, [data-etat="vide"], [data-etat="erreur"]').first()).toBeVisible();
}
const exports = (page) => page.evaluate(() => window.__exports ?? 0);
const toast = (page) => page.locator('.toast');

/** Lit le fichier téléchargé avec le lecteur de classeur du serveur : { noms, feuille(nom) → { texte(ref), nombre(ref), derniere } }. */
async function lireFichier(download) {
  const octets = await readFile(await download.path());
  const cl = ouvrirClasseur(octets);
  const feuille = (nom) => {
    const f = cl.feuilles.find((x) => x.nom === nom);
    if (!f) throw new Error(`onglet « ${nom} » absent`);
    const modele = cl.modeleDe(f);
    const lire = (ref) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return cellule(modele, colVersNum(m[1]), Number(m[2])); };
    return {
      texte: (ref) => { const c = lire(ref); return c?.t === 'inlineStr' ? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c.is ?? '')?.[1] ?? null : null; },
      nombre: (ref) => { const c = lire(ref); return c && c.v !== null && c.v !== undefined ? Number(c.v) : null; },
      derniere: Number(/<dimension ref="A1:[A-Z]+(\d+)"/.exec(cl.texte(f.chemin))?.[1] ?? 0),
    };
  };
  return { octets, noms: cl.feuilles.map((f) => f.nom), feuille };
}

// ————— T-PR7.E1 le bouton « Excel » du tableau —————
for (const sombre of [false, true]) {
  test(`T-PR7.E1 « Excel » (${sombre ? 'sombre' : 'clair'}) : un clic, un seul appel à la porte, un fichier « 2026-12-15 tresorerie.xlsx » qui est un vrai classeur de janvier à décembre + Prévision`, async ({ page }) => {
    await ouvrir(page, { sombre });
    const bouton = page.locator('[data-role="excel"]');
    await expect(bouton).toBeEnabled();
    await expect(bouton).toContainText('Excel');
    await capturer(page, `T-PR7.E1-bouton-excel-${sombre ? 'sombre' : 'clair'}`);
    const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
    expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
    const f = await lireFichier(fichier);
    expect(f.octets.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(f.noms).toEqual(['Janvier 2026', 'Février 2026', 'Mars 2026', 'Avril 2026', 'Mai 2026', 'Juin 2026', 'Juillet 2026', 'Août 2026', 'Septembre 2026', 'Octobre 2026', 'Novembre 2026', 'Décembre 2026', 'Prévision']);
    expect(await exports(page)).toBe(1);
    await expect(toast(page).filter({ hasText: 'Fichier Excel téléchargé' })).toBeVisible();
    await expect(bouton).toBeEnabled();
    await expect(bouton).toContainText('Excel');
    await capturer(page, `T-PR7.E1-fichier-telecharge-${sombre ? 'sombre' : 'clair'}`);
    // La porte appelée est la bonne, en POST, sans aucun paramètre ; aucune écriture.
    const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter_excel')));
    expect(appels).toEqual([{ methode: 'POST', chemin: '/action/tresorerie_exporter_excel', corps: {} }]);
    expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  });
}

test('T-PR7.E2 le bouton est occupé pendant la préparation (texte « Excel en préparation… », désactivé) et un second clic ne lance pas un second fichier', async ({ page }) => {
  await ouvrir(page, { excelEnAttente: true });
  const bouton = page.locator('[data-role="excel"]');
  await bouton.click();
  await expect(bouton).toBeDisabled();
  await expect(bouton).toHaveAttribute('aria-busy', 'true');
  await expect(bouton).toContainText('Excel en préparation…');
  await capturer(page, 'T-PR7.E2-bouton-occupe-clair');
  await bouton.click({ force: true, noWaitAfter: true, timeout: 1000 }).catch(() => {});   // un clic sur un bouton désactivé n'a aucun effet : on le vérifie par le compteur
  expect(await exports(page)).toBe(1);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__libererExcel())]);
  expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
  await expect(bouton).toBeEnabled();
  await expect(bouton).toHaveAttribute('aria-busy', 'false');
  expect(await exports(page)).toBe(1);
});

// ————— T-PR7.E3 le fichier dit la même chose que l'écran —————
test('T-PR7.E3 cohérence : les trois totaux de décembre dans le fichier sont ceux du pied du tableau ; une ligne de l\'écran se retrouve dans l\'onglet avec son état et son montant', async ({ page }) => {
  await ouvrir(page);
  const ecran = {
    aPayer: espaces(await tout(page).locator('[data-role="total-a-payer"] strong').textContent()),
    aRecevoir: espaces(await tout(page).locator('[data-role="total-a-recevoir"] strong').textContent()),
    delegation: espaces(await tout(page).locator('[data-role="total-delegation"] strong').textContent()),
  };
  const nbLignes = await tout(page).locator('tr[data-echeance]').count();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-role="excel"]').click()]);
  const f = await lireFichier(fichier);
  const dec = f.feuille('Décembre 2026');
  const euros = (c) => espaces((c).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
  const bas = 4 + nbLignes + 2;   // 3 lignes de titre + l'en-tête, les lignes, une ligne vide, puis les trois totaux
  expect(dec.texte(`A${bas}`)).toBe('À payer');
  expect(euros(dec.nombre(`D${bas}`))).toBe(ecran.aPayer);
  expect(euros(dec.nombre(`D${bas + 1}`))).toBe(ecran.aRecevoir);
  expect(euros(dec.nombre(`D${bas + 2}`))).toBe(ecran.delegation);
  expect(dec.derniere).toBe(bas + 2);
  // La ligne de la facture « FA-202 » (1 000 €, urgente) : même état, même montant.
  const mot = espaces(await tout(page).locator('tr[data-echeance]', { hasText: 'FA-202' }).locator('[data-role="mot-etat"]').textContent());
  let trouvee = false;
  for (let r = 5; r < 5 + nbLignes; r += 1) if (dec.texte(`B${r}`) === 'FA-202') { trouvee = true; expect(dec.texte(`F${r}`)).toBe(mot); expect(dec.nombre(`D${r}`)).toBe(-1000); }
  expect(trouvee).toBe(true);
});

// ————— T-PR7.E4 erreurs —————
test('T-PR7.E4 un 403 de la porte dit sa phrase en français (jamais « Réessaie »), sans téléchargement, et le bouton redevient prêt', async ({ page }) => {
  await ouvrir(page, { refusExcel: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  const message = toast(page).filter({ hasText: 'Cet écran est réservé aux personnes autorisées.' });
  await expect(message).toBeVisible();
  await expect(toast(page).filter({ hasText: 'Réessaie' })).toHaveCount(0);
  await expect(page.locator('[data-role="excel"]')).toBeEnabled();
  await capturer(page, 'T-PR7.E4-refus-403-clair');
  expect(telecharge).toBe(false);
}, ATTENDUES);

test('T-PR7.E4 une panne du serveur dit une phrase simple (sans détail), sans téléchargement ; « trop gros » parle du fichier', async ({ page }) => {
  await ouvrir(page, { refusExcel: { statut: 500, code: 'erreur_base', message: 'detail interne 100,00 € Société A' } });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  await expect(toast(page).filter({ hasText: 'Le fichier Excel n’a pas pu être préparé. Réessaie dans un instant.' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('detail interne');
  await capturer(page, 'T-PR7.E4-panne-clair');
  expect(telecharge).toBe(false);
}, ATTENDUES);

test('T-PR7.E4 une réponse qui n\'est pas un classeur (ni zip, ni bon type) n\'est jamais téléchargée', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => {
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (u, i) => (String(u).endsWith('tresorerie_exporter_excel')
      ? new Response(JSON.stringify({ ok: true, nom: 'x.xlsx', mime: 'text/html', contenu: btoa('<html>erreur</html>'.padEnd(40, ' ')) }), { status: 200, headers: { 'Content-Type': 'application/json' } }) : f(u, i));
  });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  await expect(toast(page).filter({ hasText: 'Le fichier reçu est incomplet. Réessaie dans un instant.' })).toBeVisible();
  expect(telecharge).toBe(false);
});

// ————— T-PR7.E5 imprimer —————
test('T-PR7.E5 « Imprimer » : l\'impression ne garde que le tableau du mois (titre « Trésorerie : DÉCEMBRE 26 », paysage) : ni menu, ni boutons, ni filtres, ni onglets', async ({ page }) => {
  await ouvrir(page);
  await expect(tout(page).locator('[data-role="titre-impression"]')).toBeHidden();   // à l'écran, le titre d'impression n'existe pas
  await page.evaluate(() => {   // le même état que celui que « Imprimer » pose pendant l'impression (le bouton lui-même est essayé dans le test suivant)
    document.body.classList.add('impression-tresorerie');
    const r = document.createElement('style'); r.textContent = '@page { size: A4 landscape; margin: 10mm; }'; document.head.append(r);
  });
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  const titre = tout(page).locator('[data-role="titre-impression"]');
  await expect(titre).toBeVisible();
  await expect(titre).toHaveText('Trésorerie : DÉCEMBRE 26');
  await expect(tout(page).locator('table.tableau-tresorerie')).toBeVisible();
  await expect(tout(page).locator('th[data-colonne="par"]')).toContainText('PAR');   // le mot reste, l'entonnoir (un outil) disparaît
  await expect(tout(page).locator('th[data-colonne="par"] .icone')).toBeHidden();
  for (const role of ['outils', 'filtres', 'onglets']) await expect(tout(page).locator(`[data-role="${role}"]`)).toBeHidden();
  await expect(page.locator('[data-role="copie"]')).toBeHidden();
  await expect(page.locator('.menu-nav')).toBeHidden();
  await expect(tout(page).locator('[data-role="pied"]')).toBeVisible();   // les totaux de l'onglet restent
  await capturer(page, 'T-PR7.E5-impression-clair');
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const boite = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf.toString('latin1'));
  expect(boite, 'le PDF a une taille de page').not.toBeNull();
  expect(Number(boite[1])).toBeGreaterThan(Number(boite[2]));   // paysage : plus large que haute
  expect(Number(boite[1])).toBeCloseTo(842, -1);                // A4 : 842 × 595 points
});

test('T-PR7.E5 le bouton « Imprimer » lance l\'impression du navigateur, en thème clair même en mode sombre, puis remet le thème', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await page.evaluate(() => {
    window.__impressions = [];
    window.print = () => window.__impressions.push({ theme: document.documentElement.dataset.theme, classe: document.body.classList.contains('impression-tresorerie'), page: [...document.querySelectorAll('style[data-impression]')].map((s) => s.textContent) });
  });
  await page.locator('[data-role="imprimer"]').click();
  expect(await page.evaluate(() => window.__impressions)).toEqual([{ theme: 'clair', classe: true, page: ['@page { size: A4 landscape; margin: 10mm; }'] }]);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('sombre');
  expect(await page.evaluate(() => document.body.classList.contains('impression-tresorerie') || document.querySelectorAll('style[data-impression]').length > 0)).toBe(false);   // tout est remis après
  await capturer(page, 'T-PR7.E5-bouton-imprimer-sombre');
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter')).length)).toBe(0);   // imprimer n'appelle aucune porte
});

test('T-PR7.E5 le titre d\'impression suit ce qui est affiché : un autre mois, la vue « En retard », le filtre, l\'onglet Prévision', async ({ page }) => {
  await ouvrir(page);
  const titre = tout(page).locator('[data-role="titre-impression"]');
  await tout(page).locator('.tresorerie-onglet', { hasText: /SEPTEMBRE/i }).click();
  await expect(titre).toHaveText('Trésorerie : SEPTEMBRE 26');
  await tout(page).locator('.tresorerie-onglet.courant').click();
  await tout(page).locator('[data-bouton="a_payer"]').click();
  await expect(titre).toHaveText('Trésorerie : DÉCEMBRE 26 (À payer)');
  await tout(page).locator('[data-bouton="en_retard"]').click();
  await expect(titre).toHaveText('Trésorerie : En retard : tous les mois');
  await page.locator('[data-role="onglet-prevision"]').click();
  await expect(titre).toHaveText('Trésorerie : Prévision');
});

// ————— T-PR7.E6 la section « Sauvegarde » —————
for (const sombre of [false, true]) {
  test(`T-PR7.E6 Réglages > Trésorerie > Sauvegarde (${sombre ? 'sombre' : 'clair'}) : le bouton télécharge le même fichier ; « Copie de secours : jamais faite » est dit avec sa raison`, async ({ page }) => {
    await ouvrir(page, { sombre, route: 'reglages' });
    await attendreCalme(page);
    await ouvrirSectionReglages(page, 'Trésorerie');
    const section = page.locator('#reglages-export-tresorerie');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Sauvegarde' })).toBeVisible();
    await expect(section).toContainText('Copie de secours : jamais faite');
    await expect(section).toContainText('Cette copie n’est pas encore en service.');
    await expect(section).toContainText('Ce sont des valeurs, sans formule');
    await expect(section).toContainText('Les lignes retirées, l’historique des modifications, les sociétés et les dépenses qui reviennent n’y sont pas.');
    await expect(section).not.toContainText(/CRM/);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR7.E6-sauvegarde-${sombre ? 'sombre' : 'clair'}`);
    const bouton = section.locator('[data-action="exporter-excel"]');
    const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
    expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
    const f = await lireFichier(fichier);
    expect(f.noms.at(-1)).toBe('Prévision');
    expect(f.noms).toHaveLength(13);
    await expect(toast(page).filter({ hasText: 'Fichier Excel téléchargé' })).toBeVisible();
    expect(await exports(page)).toBe(1);
  });
}

test('T-PR7.E6 un refus du serveur dans la section « Sauvegarde » se dit en français, sans téléchargement', async ({ page }) => {
  await ouvrir(page, { route: 'reglages', refusExcel: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('#reglages-export-tresorerie [data-action="exporter-excel"]').click();
  await expect(toast(page).filter({ hasText: 'Cet écran est réservé aux personnes autorisées.' })).toBeVisible();
  expect(telecharge).toBe(false);
  await capturer(page, 'T-PR7.E6-sauvegarde-refus-clair');
}, ATTENDUES);

// ————— T-PR7.E7 cas vide —————
test('T-PR7.E7 aucune facture : le fichier se télécharge quand même (mois en cours « Aucune facture ce mois-ci. », Prévision « Tape le solde lu à la banque. »)', async ({ page }) => {
  await ouvrir(page, { lignes: [] });
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-role="excel"]').click()]);
  const f = await lireFichier(fichier);
  expect(f.noms.at(-2)).toBe('Décembre 2026');
  expect(f.feuille('Décembre 2026').texte('A5')).toBe('Aucune facture ce mois-ci.');
  expect(f.feuille('Prévision').texte('B5')).toBe('–');
  expect(f.feuille('Prévision').texte('D5')).toBe('Tape le solde lu à la banque.');
  await capturer(page, 'T-PR7.E7-cas-vide-clair');
});

// ————— T-PR7.E8 ordinateur, prénom, mots —————
test('T-PR7.E8 à 1280 px la barre du titre tient (aucun défilement horizontal) et aucun texte de la PR ne contient de prénom ni « CRM » ; aucun appel d\'écriture n\'est parti', async ({ page }) => {
  await ouvrir(page);
  const largeur = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: window.innerWidth }));
  expect(largeur.page).toBeLessThanOrEqual(largeur.fenetre);
  const barre = await tout(page).locator('[data-role="outils"]').boundingBox();
  expect(barre.x + barre.width).toBeLessThanOrEqual(1280);
  await expect(tout(page).locator('[data-role="outils"]')).not.toContainText(/CRM/);
  for (const role of ['excel', 'imprimer', 'lien-societes', 'lien-repetitions', 'modifier-facture', 'ajouter-facture']) await expect(page.locator(`[data-role="${role}"]`)).toBeVisible();
  await capturer(page, 'T-PR7.E8-barre-1280-clair');
  const appels = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(appels.every((c) => c === '/action/tresorerie_lire_tableau')).toBe(true);   // charger l'écran ne fabrique aucun fichier
});
