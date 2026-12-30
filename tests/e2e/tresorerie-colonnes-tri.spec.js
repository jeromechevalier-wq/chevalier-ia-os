// Module Trésorerie, PR D2 (16/12/2026, dessin validé « écran complet ») : « Colonnes » et « Trier par » dans la barre de l'Échéancier. Un test par critère du brief (le nom commence par D<n>) et
// une capture par critère visible. Composants COMMUNS : le bouton et la fenêtre « Colonnes » (crm/barre-liste.js + achatscommun/preferences-listes-ecran.js : choix gardé par personne, par la
// porte) et le menu « Trier par » (`selecteurTri`, crm/barre-liste.js). Format ordinateur seulement. Aucun réseau réel : faux réseau (_tresorerie-faux.js, réponses calculées par les vraies règles
// du serveur) et fausse porte des préférences (_faux-preferences.js). Captures dans tests/e2e/captures/tresorerie-colonnes-tri/ (jamais commitées). Données inventées (« Société A », 100 €).
// D11 (le ▾ visible dans chaque en-tête, l'entonnoir quand un filtre est actif) est déjà prouvé par A14-1 et A14-5 de tresorerie-filtres-tri.spec.js : pas de doublon ici.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie } from './_tresorerie-faux.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { ouvrirClasseur } from '../../functions/src/excel-commun/classeur.js';
import { cellule } from '../../functions/src/excel-commun/feuille.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-colonnes-tri/', import.meta.url));
async function capturer(page, nom) {
  const x = await page.evaluate(() => Math.round(document.querySelector('[data-module="tresorerie"]')?.getBoundingClientRect().left ?? 0));
  const { width, height } = page.viewportSize();
  const gauche = Math.max(0, x - 16);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, clip: { x: gauche, y: 0, width: width - gauche, height }, animations: 'disabled' });
}
const HOTE = new URL(FIRESTORE).host;
const ecran = (page) => page.locator('[data-module="tresorerie"]');
const titre = (page) => ecran(page).locator('[data-action="ouvrir-vues"]');
const sousTitre = (page) => ecran(page).locator('[data-role="sous-titre"]');
const boutonColonnes = (page) => ecran(page).locator('[data-action="colonnes"]');
const menuTri = (page) => ecran(page).locator('select.champ-tri');
const flecheTri = (page) => ecran(page).locator('.bouton-tri-sens');
const dialogue = (page) => page.locator('.dialogue-colonnes');
const th = (page, id) => ecran(page).locator(`th[data-colonne="${id}"]`);
const textes = (loc) => loc.evaluateAll((els) => els.map((e) => e.textContent.trim()));
const numeros = (page) => textes(ecran(page).locator('[data-role="numero-ligne"]'));
const noms = (page) => ecran(page).locator('tr[data-echeance]').evaluateAll((els) => els.map((tr) => tr.querySelector('[data-role="lien-facture"]')?.textContent.trim() ?? ''));

async function ouvrir(page, options = {}, { preferences = { preferences: [] } } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  if (preferences) await poserFauxPreferences(page, preferences);
  const reponses = await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(ecran(page).locator('[data-role="corps"] table')).toBeVisible();
  return reponses;
}
async function choisirVue(page, nom) {
  await titre(page).click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).click();
  await expect(titre(page)).toContainText(nom);
}
/** Ouvre « Colonnes », décoche les colonnes données (libellés), puis « Appliquer ». */
async function cacher(page, ...libelles) {
  await boutonColonnes(page).click();
  for (const l of libelles) await dialogue(page).locator('label', { hasText: l }).locator('input').uncheck();
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(dialogue(page)).toHaveCount(0);
}
const trierPar = (page, libelle) => menuTri(page).selectOption({ label: `Trier par : ${libelle}` });
const ecritures = (page) => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'enregistrer_preference_personne'));

test('D1 « Colonnes » est juste après « Filtres » ; sa fenêtre liste les 8 colonnes, FOURN. / CLIENT cochée et grisée « (toujours affichée) »', async ({ page }) => {
  await ouvrir(page);
  const ordre = await ecran(page).locator('.barre-filtres-ligne').evaluate((ligne) => [...ligne.children].map((e) => e.dataset.action ?? e.querySelector('[data-action]')?.dataset.action ?? e.className));
  expect(ordre.indexOf('colonnes')).toBe(ordre.indexOf('filtres') + 1);
  await expect(boutonColonnes(page)).toHaveText('Colonnes');
  await expect(menuTri(page)).toHaveValue('classeur');   // par défaut : « Ordre du classeur »
  await expect(flecheTri(page)).toBeDisabled();   // pas de sens pour l'ordre du classeur
  await expect(flecheTri(page)).toHaveAttribute('title', 'Pas de sens pour ce critère');
  await boutonColonnes(page).click();
  const lignes = dialogue(page).locator('.colonnes-ligne');
  expect(await textes(lignes.locator('label'))).toEqual(['FOURN. / CLIENT (toujours affichée)', 'N° FACTURE', 'NOTE', 'DATE', 'MONTANT TTC', 'ÉCHÉANCE', 'ÉTAT', 'RÉGLÉ PAR']);
  const nom = lignes.first().locator('input');
  await expect(nom).toBeChecked();
  await expect(nom).toBeDisabled();
  for (let i = 1; i < 8; i += 1) await expect(lignes.nth(i).locator('input')).toBeChecked();   // « aucune colonne masquée » par défaut
  await capturer(page, 'D1-fenetre-colonnes');
});

test('D2 décocher RÉGLÉ PAR puis « Appliquer » : la colonne disparaît, les numéros et la colonne figée restent, la feuille ne saute pas ; le fichier Excel garde RÉGLÉ PAR', async ({ page }) => {
  await ouvrir(page);
  const avant = await ecran(page).locator('[data-role="feuille-cadre"]').boundingBox();
  const nbNumeros = (await numeros(page)).length;
  await cacher(page, 'RÉGLÉ PAR');
  await expect(th(page, 'par')).toHaveCount(0);
  await expect(ecran(page).locator('td[data-role="par"]')).toHaveCount(0);
  expect((await numeros(page)).length).toBe(nbNumeros);
  await expect(th(page, 'nom')).toHaveClass(/feuille-excel-figee/);
  // Le choix est relu puis écrit par la porte : la feuille peut être redessinée une fois de plus ; on attend la dernière.
  await expect.poll(async () => (await ecritures(page)).length).toBe(1);
  await expect.poll(async () => { const b = await ecran(page).locator('[data-role="feuille-cadre"]').boundingBox(); return b ? [Math.round(b.x), Math.round(b.y)] : null; })
    .toEqual([Math.round(avant.x), Math.round(avant.y)]);
  await capturer(page, 'D2-regle-par-cachee');
  // Le fichier Excel (fabriqué par le serveur) garde toutes ses colonnes : la porte est appelée sans aucun choix de colonnes.
  const [fichier] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-role="excel"]').click()]);
  const cl = ouvrirClasseur(await readFile(await fichier.path()));
  const f = cl.feuilles.find((x) => x.nom === 'Décembre 2026');
  const modele = cl.modeleDe(f);
  const texte = (col, rang) => { const c = cellule(modele, col, rang); return c?.t === 'inlineStr' ? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c.is ?? '')?.[1] ?? null : null; };
  const enTetes = [];
  for (let rang = 1; rang <= 8; rang += 1) for (let col = 1; col <= 10; col += 1) enTetes.push(texte(col, rang));
  expect(enTetes).toContain('RÉGLÉ PAR');
  const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter_excel')));
  expect(appels.map((a) => a.corps)).toEqual([{}]);
});

test('D3 le choix revient après un rechargement (préférence lue par la porte) et vaut pour les 8 vues', async ({ page }) => {
  await ouvrir(page);
  await cacher(page, 'RÉGLÉ PAR');
  await expect.poll(async () => (await ecritures(page)).length).toBe(1);
  const e = (await ecritures(page))[0].corps;
  expect(e).toMatchObject({ p_genre: 'colonnes', p_type_liste: 'tresorerie' });
  await page.reload();
  await expect(ecran(page).locator('[data-role="corps"] table')).toBeVisible();
  await expect(th(page, 'echeance')).toBeVisible();
  await expect(th(page, 'par')).toHaveCount(0);
  for (const vue of ['À payer en retard', 'À payer en décembre 26', 'Tout']) {
    await choisirVue(page, vue);
    await expect(th(page, 'nom')).toBeVisible();
    await expect(th(page, 'par')).toHaveCount(0);
  }
});

test('D4 préférences illisibles : toutes les colonnes et le ⓘ commun à côté de « Colonnes »', async ({ page }) => {
  await ouvrir(page, {}, { preferences: { preferences: [{ genre: 'colonnes', type_liste: 'tresorerie', cle: 'defaut', contenu: { colonnes: ['nom', 'numero'] } }], panne: 'lecture' } });
  await expect(ecran(page).locator('[data-role="colonnes-info"] .bouton-info')).toBeVisible();
  for (const id of ['nom', 'numero', 'date', 'montant', 'echeance', 'etatRegle', 'par']) await expect(th(page, id)).toHaveCount(1);
  await capturer(page, 'D4-preferences-illisibles');
});

test('D4 écriture ratée : le message commun, le choix reste sur l\'écran', async ({ page }) => {
  await ouvrir(page, {}, { preferences: { preferences: [] } });
  await page.evaluate(() => { window.__fauxPreferences.panne = 'ecriture'; });
  await cacher(page, 'DATE');
  await expect(page.locator('.toast').filter({ hasText: 'Tes colonnes n’ont pas pu être enregistrées' })).toBeVisible();
  await expect(th(page, 'date')).toHaveCount(0);
});

test('D5 « Trier par : Échéance » trie de la plus proche à la plus lointaine, renumérote de 1 à N, flèche ↑ sur ÉCHÉANCE ; la flèche du sens inverse', async ({ page }) => {
  await ouvrir(page);
  await trierPar(page, 'Échéance');
  const lire = () => ecran(page).locator('tr[data-echeance]').evaluateAll((els) => els.map((tr) => tr.querySelector('[data-role="echeance"]')?.textContent.trim().slice(0, 8) ?? ''));
  const cle = (d) => (d.includes('/') ? d.split('/').reverse().join('') : '');
  const asc = await lire();
  const dates = asc.filter((d) => cle(d));
  expect(dates.map(cle)).toEqual([...dates.map(cle)].sort());
  expect(asc.slice(dates.length).every((d) => !cle(d))).toBe(true);   // une case sans date toujours en bas
  const n = (await numeros(page)).length;
  expect(await numeros(page)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
  await expect(th(page, 'echeance').locator('[data-role="tri-colonne"]')).toHaveText('↑');
  await expect(flecheTri(page)).toBeEnabled();
  await expect(flecheTri(page)).toHaveAttribute('data-sens', 'asc');
  await capturer(page, 'D5-trie-par-echeance');
  await flecheTri(page).click();
  await expect(th(page, 'echeance').locator('[data-role="tri-colonne"]')).toHaveText('↓');
  const desc = await lire();
  expect(desc.filter((d) => cle(d)).map(cle)).toEqual([...dates.map(cle)].sort().reverse());
  expect(desc.slice(dates.length).every((d) => !cle(d))).toBe(true);   // dans les deux sens
  expect(await numeros(page)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
});

test('D6 un tri choisi par le ▾ d\'une colonne met « Trier par » à jour, et inversement (un seul état)', async ({ page }) => {
  await ouvrir(page);
  await th(page, 'montant').locator('.feuille-excel-filtre').click();
  await page.locator('[data-role="fenetre-colonne"] [data-role="trier-desc"]').click();
  await expect(th(page, 'montant')).toHaveAttribute('aria-sort', 'descending');
  await expect(menuTri(page)).toHaveValue('montant');
  await expect(flecheTri(page)).toHaveAttribute('data-sens', 'desc');
  // Second critère de la colonne réunie : « Réglé le ».
  await th(page, 'etatRegle').locator('.feuille-excel-filtre').click();
  await page.locator('[data-role="fenetre-colonne"] [data-role="trier-enplus-asc"]').click();
  await expect(menuTri(page)).toHaveValue('etatRegle:enPlus');
  // Inversement : « Trier par : Date » pose le tri de la colonne DATE, que sa fenêtre ▾ montre.
  await trierPar(page, 'Date');
  await expect(th(page, 'date')).toHaveAttribute('aria-sort', 'ascending');
  await expect(th(page, 'montant')).not.toHaveAttribute('aria-sort', /./);
  await th(page, 'date').locator('.feuille-excel-filtre').click();
  await expect(page.locator('[data-role="fenetre-colonne"] [data-role="trier-asc"]')).toHaveAttribute('aria-pressed', 'true');
  const etat = await page.evaluate(async () => { const { lireEtat } = await import('/js/modules/tresorerie/etat.js'); return JSON.parse(JSON.stringify(lireEtat().tri)); });
  expect(etat).toEqual({ colonne: 'date', sens: 'asc', critere: 'principal' });
});

test('D7 « Ordre du classeur » rend l\'ordre et les numéros d\'origine (nom puis échéance)', async ({ page }) => {
  await ouvrir(page);
  const ordre = await noms(page);
  const nums = await numeros(page);
  await trierPar(page, 'Montant TTC');
  await flecheTri(page).click();
  expect(await noms(page)).not.toEqual(ordre);
  await trierPar(page, 'Ordre du classeur');
  expect(await noms(page)).toEqual(ordre);
  expect(await numeros(page)).toEqual(nums);
  await expect(ecran(page).locator('th[aria-sort]')).toHaveCount(0);
  await expect(flecheTri(page)).toBeDisabled();
});

test('D8 le sous-titre dit « · trié par Échéance ↑ » quand un tri est posé, rien de plus sans tri', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'À payer en retard');
  const sans = (await sousTitre(page).textContent()).trim();
  expect(sans).not.toContain('trié par');
  await trierPar(page, 'Échéance');
  await expect(sousTitre(page)).toHaveText(`${sans} · trié par Échéance ↑`);
  await capturer(page, 'D8-sous-titre-trie');
  await flecheTri(page).click();
  await expect(sousTitre(page)).toHaveText(`${sans} · trié par Échéance ↓`);
  await trierPar(page, 'Ordre du classeur');
  await expect(sousTitre(page)).toHaveText(sans);
  // Vue « Tout » (le nombre seul, sans montant) : « N factures · trié par … ».
  await choisirVue(page, 'Tout');
  await trierPar(page, 'Échéance');
  await expect(sousTitre(page)).toHaveText(/^\d+ factures? · trié par Échéance ↑$/);
});

test('D9 une de « Mes vues » enregistrée avec un tri et une colonne cachée les rend à l\'ouverture', async ({ page }) => {
  await ouvrir(page);
  await cacher(page, 'RÉGLÉ PAR');
  await trierPar(page, 'Échéance');
  await titre(page).click();
  await page.locator('#menu-vues [data-action="enregistrer-vue"]').click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Nom de la vue').fill('Ma vue D9');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await ecritures(page)).filter((a) => a.corps.p_genre === 'vue').length).toBe(1);
  // Retour à une vue fournie : toutes les colonnes et l'ordre du classeur.
  await choisirVue(page, 'Tout');
  await boutonColonnes(page).click();
  await dialogue(page).getByRole('button', { name: 'Revenir aux colonnes par défaut' }).click();
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'retirer_preference_personne').length)).toBe(1);   // le retour au défaut est écrit
  await trierPar(page, 'Ordre du classeur');
  await expect(th(page, 'par')).toHaveCount(1);
  await page.reload();
  await expect(ecran(page).locator('[data-role="corps"] table')).toBeVisible();
  await expect(th(page, 'par')).toHaveCount(1);
  await expect(menuTri(page)).toHaveValue('classeur');
  await titre(page).click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: 'Ma vue D9' }).click();
  await expect(titre(page)).toContainText('Ma vue D9');
  await expect(th(page, 'par')).toHaveCount(0);
  await expect(menuTri(page)).toHaveValue('echeance');
  await expect(th(page, 'echeance')).toHaveAttribute('aria-sort', 'ascending');
});

test('D10 colonne cachée puis Ctrl+P : la feuille d\'impression n\'a pas la colonne (ÉTAT cachée = ÉTAT et RÉGLÉ LE cachées)', async ({ page }) => {
  await ouvrir(page);
  await cacher(page, 'RÉGLÉ PAR', 'ÉTAT');
  await page.evaluate(() => document.body.classList.add('impression-tresorerie'));
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  await expect(ecran(page).locator('table.tableau-tresorerie')).toBeVisible();
  for (const id of ['par', 'etat', 'regleLe', 'etatRegle']) await expect(th(page, id)).toHaveCount(0);
  for (const id of ['nom', 'numero', 'date', 'montant', 'echeance']) await expect(th(page, id)).toBeVisible();
});

test('D2 un filtre posé sur une colonne qu\'on cache reste actif ; la fenêtre « Colonnes » le dit', async ({ page }) => {
  await ouvrir(page);
  const fen = page.locator('[data-role="fenetre-colonne"]');
  await th(page, 'par').locator('.feuille-excel-filtre').click();
  await fen.locator('[data-role="tout-selectionner"]').uncheck();
  await fen.locator('label', { hasText: 'VIR' }).locator('input').check();
  await fen.locator('[data-role="ok-filtre-colonne"]').click();
  const filtrees = (await noms(page)).length;
  await boutonColonnes(page).click();
  await dialogue(page).locator('label', { hasText: 'RÉGLÉ PAR' }).locator('input').uncheck();
  await expect(dialogue(page).locator('[data-role="colonnes-avis"]')).toHaveText('Un filtre porte sur une colonne cachée (« RÉGLÉ PAR ») : il continue de s’appliquer.');
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(th(page, 'par')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="pastille-par"]')).toBeVisible();
  expect((await noms(page)).length).toBe(filtrees);
});

test('D2 RÉGLÉ PAR cachée › « Filtres » › RÉGLÉ PAR : la fenêtre s\'ouvre sous « Filtres » et filtre ; Échap la referme', async ({ page }) => {
  await ouvrir(page);
  await cacher(page, 'RÉGLÉ PAR');
  const avant = (await noms(page)).length;
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.locator('#menu-filtres [role="menuitem"]').filter({ hasText: 'RÉGLÉ PAR' }).click();
  const fen = page.locator('[data-role="fenetre-colonne"]');
  await expect(fen).toBeVisible();
  const bouton = await ecran(page).locator('[data-action="filtres"]').boundingBox();
  const boite = await fen.boundingBox();
  expect(Math.abs(boite.y - (bouton.y + bouton.height))).toBeLessThanOrEqual(2);   // juste sous le bouton « Filtres »
  await capturer(page, 'D2-filtre-colonne-cachee');
  await page.keyboard.press('Escape');
  await expect(fen).toHaveCount(0);
  await expect(ecran(page).locator('[data-action="filtres"]')).toBeFocused();
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.locator('#menu-filtres [role="menuitem"]').filter({ hasText: 'RÉGLÉ PAR' }).click();
  await fen.locator('[data-role="tout-selectionner"]').uncheck();
  await fen.locator('label', { hasText: 'VIR' }).locator('input').check();
  await fen.locator('[data-role="ok-filtre-colonne"]').click();
  await expect(fen).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="pastille-par"]')).toBeVisible();
  expect((await noms(page)).length).toBeLessThan(avant);
  await expect(th(page, 'par')).toHaveCount(0);
});

test('D1 l\'ordre des colonnes : ÉCHÉANCE montée avant DATE change l\'ordre des titres et des cases ; la colonne des noms reste la première', async ({ page }) => {
  await ouvrir(page);
  await boutonColonnes(page).click();
  const echeance = dialogue(page).locator('.colonnes-ligne[data-colonne="echeance"]');
  await echeance.locator('[data-action="monter-colonne"]').click();
  await echeance.locator('[data-action="monter-colonne"]').click();
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  const titres = () => ecran(page).locator('thead th[data-colonne]').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.dataset.colonne));
  await expect.poll(titres).toEqual(['nom', 'numero', 'note', 'echeance', 'date', 'montant', 'etatRegle', 'par']);
  const cases = () => ecran(page).locator('tr[data-echeance]').first().evaluate((tr) => [...tr.cells].filter((c) => getComputedStyle(c).display !== 'none' && c.dataset.role !== 'numero-ligne').map((c) => c.dataset.role));
  await expect.poll(cases).toEqual(['nom', 'numero', 'note', 'echeance', 'date', 'montant', 'etat', 'par']);
});

test('D1 cas vide : une vue sans ligne garde « Colonnes » et « Trier par » utilisables', async ({ page }) => {
  await ouvrir(page, { lignes: [{ ...(await import('./_tresorerie-faux.js')).ligne({ nom: 'Société A', date_echeance: '2026-12-20', date_saisie: '2026-12-20' }) }] });
  await choisirVue(page, 'À payer en retard');
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Rien ici.');
  await expect(boutonColonnes(page)).toBeEnabled();
  await expect(menuTri(page)).toBeEnabled();
  await trierPar(page, 'Échéance');
  await expect(sousTitre(page)).toContainText('trié par Échéance ↑');
  await cacher(page, 'DATE');
  await expect(th(page, 'date')).toHaveCount(0);
  await expect(th(page, 'nom')).toHaveCount(1);
});

test('D3 colonnes choisies : elles ne s\'affichent jamais un instant au premier dessin (préférences attendues)', async ({ page }) => {
  await page.addInitScript(() => {
    window.__vuPar = false;
    new MutationObserver(() => { if (document.querySelector('[data-module="tresorerie"] th[data-colonne="par"]')) window.__vuPar = true; }).observe(document, { subtree: true, childList: true });
  });
  await ouvrir(page, {}, { preferences: { preferences: [{ genre: 'colonnes', type_liste: 'tresorerie', cle: 'defaut', contenu: { colonnes: ['nom', 'numero', 'date', 'montant', 'echeance', 'etatRegle'], connues: ['nom', 'numero', 'date', 'montant', 'echeance', 'etatRegle', 'par'] } }] } });
  await expect(th(page, 'par')).toHaveCount(0);
  expect(await page.evaluate(() => window.__vuPar)).toBe(false);
});

test('D2 trois filtres posés (1280 px) : les pastilles prennent toute la largeur sous la barre, la barre et la feuille ne bougent pas', async ({ page }) => {
  await ouvrir(page);
  const barre = ecran(page).locator('.tresorerie-barre');
  const avant = await barre.boundingBox();
  const cadre = await ecran(page).locator('[data-role="feuille-cadre"]').boundingBox();
  const fen = page.locator('[data-role="fenetre-colonne"]');
  for (const id of ['par', 'nom', 'etatRegle']) {
    await th(page, id).locator('.feuille-excel-filtre').click();
    await fen.locator('[data-role="valeur-colonne"]').first().uncheck();
    await fen.locator('[data-role="ok-filtre-colonne"]').click();
    await expect(fen).toHaveCount(0);
  }
  await trierPar(page, 'Échéance');
  await expect(ecran(page).locator('[data-action="filtres"] .compteur-filtres')).toHaveText('3');
  const apres = await barre.boundingBox();
  expect(Math.abs(apres.height - avant.height)).toBeLessThanOrEqual(0.5);
  const cadreApres = await ecran(page).locator('[data-role="feuille-cadre"]').boundingBox();
  expect(Math.abs(cadreApres.y - cadre.y)).toBeLessThanOrEqual(0.5);
  const zone = await ecran(page).locator('[data-role="zone-pastilles"]').boundingBox();
  expect(Math.abs(zone.width - apres.width)).toBeLessThanOrEqual(1);   // la ligne des pastilles a toute la largeur de la barre
  await capturer(page, 'D2-trois-filtres-1280');
});
