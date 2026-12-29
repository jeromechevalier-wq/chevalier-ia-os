// Liste « Rentabilité chantier » (25/12/2026, mode autonome) : RC3-E1 à RC3-E12. Aucun réseau réel : tests/e2e/_faux-rentabilite.js, données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, creer as creerParNouveau, exporterDepuisReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, CHANTIERS, idDe, ligne, couleurTheme } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const LISTE = 'rentabilite/liste';
test.use({ viewport: { width: 1400, height: 900 } });

async function ouvrir(page, options = {}, { route = LISTE, theme = 'clair' } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await poserFauxRentabilite(page, { chantiers: CHANTIERS(), ...options });
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}
const r = (page, role) => page.locator(`[data-role="${role}"]`);
const rangees = (page) => page.locator('[data-role="chantiers"] tbody tr');
const rangee = (page, n) => page.locator(`tr[data-chantier="${idDe(n)}"]`);
const noms = (page) => rangees(page).locator('.rentabilite-nom');
const cas = (ligneCible, role) => ligneCible.locator(`[data-role="${role}"]`);
const bulle = (zone) => zone.locator('.bouton-info .bulle-info');
const onglet = (page, id) => page.locator(`[data-onglet="${id}"]`);
const appels = (page, motif) => page.evaluate((m) => window.__appels.filter((a) => a.chemin.includes(m)), motif);

test('RC3-E1 l’entrée du menu ouvre la liste et reste allumée sur une fiche ; colonnes dans l’ordre, ni bandeau ni factures à envoyer', async ({ page }) => {
  await ouvrir(page);
  const entree = page.locator('.menu .menu-entree[data-chemin="rentabilite/liste"]');
  await expect(entree).toHaveCount(1);
  await expect(entree).toHaveAttribute('aria-current', 'page');
  // Le libellé passe sur deux lignes au lieu d'être coupé par « … » (une fois le menu élargi : l'ouverture est animée).
  await expect.poll(() => entree.locator('.menu-texte').evaluate((e) => e.clientWidth > 0 && e.scrollWidth <= e.clientWidth)).toBe(true);
  await expect(page.getByRole('heading', { name: 'Chantier', exact: true, level: 1 })).toBeVisible();
  await expect(page.locator('.page-rentabilite')).toContainText('Tous les montants sont hors taxes');
  await expect(page.locator('[data-role="chantiers"] thead th')).toHaveText(['Chantier', 'Statut', 'Vendu', 'Achats', 'Main-d\'œuvre', 'Marge', 'Marge %']);
  await expect(page.locator('.page-rentabilite')).not.toContainText('envoyer');
  await expect(rangee(page, 1).locator('strong')).toHaveText('Chantier A');
  await expect(rangee(page, 1).locator('.rentabilite-numero')).toHaveText('CH-0001 · Client 1');
  await expect(cas(rangee(page, 1), 'statut')).toHaveText('En cours');
  await expect(cas(rangee(page, 1), 'vendu')).toHaveText('48 000,00 €');
  await expect(cas(rangee(page, 1), 'marge')).toHaveText('33 750,00 €');
  // Une seule lecture de la vue, colonnes nommées, tri stable ; 1 400 px sans défilement horizontal.
  const lus = await appels(page, 'v_rentabilite_chantiers');
  expect(lus).toHaveLength(1);
  expect(decodeURIComponent(lus[0].requete)).toContain('order=code.asc,chantier_id.asc');
  expect(decodeURIComponent(lus[0].requete)).toContain(',statut&');
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.zone-tableau')].every((e) => e.scrollWidth <= e.clientWidth))).toBe(true);
  await capturer(page, '1-liste');
  await capturer(page, '10-menu');
  await rangee(page, 1).click();
  await expect(page).toHaveURL(new RegExp(`#/rentabilite/chantier/${idDe(1)}$`));
  await expect(entree).toHaveAttribute('aria-current', 'page');
});

test('RC3-E2 onglets : « En cours 5 », « Terminés 1 » ; suspendu dans « En cours », archivé nulle part', async ({ page }) => {
  await ouvrir(page);
  await expect(onglet(page, 'en-cours')).toHaveText('En cours 5');
  await expect(onglet(page, 'termines')).toHaveText('Terminés 1');
  await expect(onglet(page, 'en-cours')).toHaveAttribute('aria-selected', 'true');
  await expect(noms(page)).toHaveText(['Chantier D', 'Chantier B', 'Chantier A', 'Chantier C', 'Chantier E']);
  await onglet(page, 'termines').click();
  await expect(noms(page)).toHaveText(['Chantier F']);
  await expect(r(page, 'total')).toContainText('Total · 1 chantier');
  await expect(page.locator('.page-rentabilite')).not.toContainText('Chantier G');
  await capturer(page, '5-termines');
});

test('RC3-E3 valeurs manquantes et marge négative : bulles mot pour mot, la marge négative en rouge et rien d’autre', async ({ page }) => {
  await ouvrir(page);
  for (const role of ['vendu', 'marge', 'marge-pct']) await expect(bulle(cas(rangee(page, 3), role))).toHaveText('Vendu non renseigné : saisis-le dans la fiche du chantier.');
  await expect(cas(rangee(page, 3), 'achats')).toHaveText('2 100,00 €');
  for (const role of ['marge', 'marge-pct']) await expect(bulle(cas(rangee(page, 5), role))).toHaveText('Aucun coût arrivé pour l\'instant : la marge ne se calcule pas encore.');
  await expect(rangee(page, 5)).not.toContainText('100');
  await expect(cas(rangee(page, 4), 'marge')).toHaveText('-1 750,00 €');
  await expect(cas(rangee(page, 4), 'marge-pct')).toHaveText('-8,3 %');
  for (const role of ['marge', 'marge-pct']) await expect(cas(rangee(page, 4), role).locator('.rentabilite-surligne')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, '4-marge-negative-et-total');
  await cas(rangee(page, 3), 'vendu').locator('.bouton-info').click();
  await expect(bulle(cas(rangee(page, 3), 'vendu'))).toBeVisible();
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await page.screenshot({ path: join(DOSSIER, '2-bulle-vendu.png') });
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const rouges = await page.locator('.page-rentabilite, .page-rentabilite *').evaluateAll((els) => els.filter((e) => !e.matches('.rentabilite-surligne')).flatMap((e) => {
      const s = getComputedStyle(e);
      return ['color', 'backgroundColor', 'borderTopColor'].map((p) => s[p]).filter((c) => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && Number(m[1]) > 140 && Number(m[2]) < 160 && Number(m[3]) < 160 && Number(m[1]) - Number(m[2]) > 60 && Number(m[1]) - Number(m[3]) > 60; });
    }));
    expect(rouges, theme).toEqual([]);
    for (const role of ['marge', 'marge-pct']) await expect(cas(rangee(page, 4), role).locator('.rentabilite-surligne')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  }
  await page.mouse.click(5, 5);
  await capturer(page, '11-theme-sombre');
});

test('L2-B19, B20 et RC3-E4 (L2-B19, L2-B20) main-d’œuvre : les montants de la base, plus de phrase « pas encore comptée » ; la fiche de même, et son retour ramène à la liste', async ({ page }) => {
  // Marge volontairement « fausse » : l'écran la montre telle quelle, il ne recalcule rien.
  const chantiers = CHANTIERS().map((c) => (c.chantier === 'Chantier A' ? { ...c, main_oeuvre_ht: 9844, heures: 246, marge_ht: 111 } : c));
  await ouvrir(page, { chantiers });
  await expect(cas(rangee(page, 1), 'main-oeuvre')).toHaveText('9 844,00 €');
  await expect(cas(rangee(page, 1), 'marge')).toHaveText('111,00 €');
  await expect(r(page, 'total-main-oeuvre')).toHaveText('9 844,00 €');
  await expect(r(page, 'avis-main-oeuvre')).toHaveCount(0);
  await expect(page.getByText('pas encore comptée')).toHaveCount(0);
  await capturer(page, '3-main-oeuvre');
  await rangee(page, 1).click();
  const carte = page.locator('[data-chiffre="main-oeuvre"]');
  await expect(carte.locator('[data-role="valeur"]')).toHaveText('9 844,00 €');
  await expect(carte.locator('[data-role="detail"]')).toHaveText('246 h · saisies ici');
  await expect(page.getByText('pas encore comptée')).toHaveCount(0);
  await expect(r(page, 'main-oeuvre-vide')).toHaveText('Aucune heure saisie pour ce chantier.');
  await page.locator('[data-action="retour-liste"]').click();
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await expect(rangees(page)).toHaveCount(5);
});

test('RC3-E5 total des chantiers affichés, ⓘ « N sur M », la recherche le change ; l’écran ne recalcule rien par chantier', async ({ page }) => {
  await ouvrir(page);
  const total = r(page, 'total');
  await expect(total).toContainText('Total · 5 chantiers');
  await expect(r(page, 'total-vendu')).toHaveText('110 800,00 €');
  await expect(r(page, 'total-achats')).toHaveText('69 100,00 €');
  await expect(r(page, 'total-marge')).toContainText('34 000,00 €');
  await expect(r(page, 'total-marge-pct')).toHaveText('33,7 %');
  await expect(bulle(r(page, 'total-marge'))).toHaveText('La marge du total compte seulement les chantiers dont la marge se calcule (3 sur 5).');
  await page.getByRole('searchbox').fill('chantier a');
  await expect(total).toContainText('Total · 1 chantier');
  await expect(r(page, 'total-marge')).toHaveText('33 750,00 €');
  await page.evaluate(() => { Object.assign(window.__faux.chantiers[0], { marge_ht: 222, marge_pct: 33.3, achats_ht: 111 }); location.hash = '#/rentabilite/chantier/abc'; });
  await page.locator('.menu .menu-entree[data-chemin="rentabilite/liste"]').click();
  await expect(cas(rangee(page, 1), 'marge')).toHaveText('222,00 €');
  await expect(cas(rangee(page, 1), 'marge-pct')).toHaveText('33,3 %');
  await expect(cas(rangee(page, 1), 'achats')).toHaveText('111,00 €');
});

test('RC3-E6 tri, recherche sans accent ni casse, filtres Statut et Client, pastilles, « Tout effacer »', async ({ page }) => {
  await ouvrir(page);
  const tri = page.getByRole('combobox', { name: 'Trier par' });
  await expect(tri).toHaveValue('marge');
  await expect(tri.locator('option')).toHaveText(['Marge', 'Marge %', 'Vendu', 'Achats', 'Chantier', 'Code'].map((x) => `Trier par : ${x}`));
  await page.locator('[data-action="inverser-tri"]').click();
  await expect(noms(page)).toHaveText(['Chantier A', 'Chantier B', 'Chantier D', 'Chantier C', 'Chantier E']);
  await tri.selectOption('chantier');
  await expect(noms(page)).toHaveText(['Chantier A', 'Chantier B', 'Chantier C', 'Chantier D', 'Chantier E']);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un chantier, un client…' });
  for (const q of ['ELAN', 'ch-0002']) { await recherche.fill(q); await expect(noms(page)).toHaveText(['Chantier B']); }
  await recherche.fill('');
  await page.locator('[data-action="filtres"]').click();
  await page.locator('[data-action="ouvrir-liste-a-cases"]').click();
  await page.getByRole('dialog').getByLabel('Suspendu').check();
  await page.locator('[data-cle="client"]').fill('elan');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(noms(page)).toHaveText(['Chantier B']);
  await expect(page.locator('.pastille-filtre')).toHaveText(['Statut : Suspendu', 'Client : elan']);
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(rangees(page)).toHaveCount(5);
  await expect(page.locator('.pastille-filtre')).toHaveCount(0);
});

test('RC3-E7 une rangée s’ouvre avec Entrée ; « rentabilite », « chantier » seul et « autre » renvoient à la liste ; un identifiant inconnu reste « introuvable »', async ({ page }) => {
  await ouvrir(page);
  await rangee(page, 2).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`#/rentabilite/chantier/${idDe(2)}$`));
  await expect(page.getByRole('heading', { name: 'Chantier B', level: 1 })).toBeVisible();
  for (const route of ['rentabilite', 'rentabilite/chantier', 'rentabilite/autre']) {
    await page.evaluate((x) => { location.hash = `#/${x}`; }, route);
    await expect(page, route).toHaveURL(/#\/rentabilite\/liste$/);
    await expect(rangees(page)).toHaveCount(5);
  }
  await page.evaluate((x) => { location.hash = `#/rentabilite/chantier/${x}`; }, idDe(88));
  await expect(page.locator('[data-etat="introuvable"]')).toHaveText('Ce chantier est introuvable : il a peut-être été retiré.');
});

test('RC3-E8 « + Chantier » : la grande fenêtre (L6), les seuls champs remplis, refus gardé dans la fenêtre, puis la fiche du nouveau chantier', ATTENDUES, async ({ page }) => {
  await ouvrir(page);
  await creerParNouveau(page, 'Chantier');
  const fenetre = page.getByRole('dialog', { name: 'Nouveau chantier' });
  await expect(fenetre.locator('[data-champ="nom"]')).toBeVisible();
  await expect(fenetre.locator('[data-champ="budget_ht"]')).toBeVisible();
  await expect(fenetre.locator('[data-champ="vendu_ht"]')).toBeVisible();
  await capturer(page, '6-nouveau-chantier');
  const creer = fenetre.getByRole('button', { name: 'Créer le chantier' });
  await expect(creer).toBeDisabled(); // sans nom, rien ne part
  expect(await appels(page, 'creer_chantier')).toHaveLength(0);
  await fenetre.locator('[data-champ="nom"]').fill(' Chantier neuf ');
  await page.evaluate(() => { window.__faux.refusCreation = { statut: 409, code: 'code_pris', message: 'Ce code est déjà utilisé.' }; });
  await creer.click();
  await expect(fenetre).toContainText('Ce code est déjà utilisé.');
  await expect(fenetre.locator('[data-champ="nom"]')).toHaveValue(' Chantier neuf ');
  await page.evaluate(() => { window.__faux.refusCreation = null; });
  await creer.click();
  await expect(fenetre).toHaveCount(0);
  await expect(page.getByText('Chantier créé')).toBeVisible();
  await expect(page).toHaveURL(/#\/rentabilite\/chantier\/00000000-0000-4000-8000-000000000299$/);
  await expect(page.getByRole('heading', { name: 'Chantier neuf', level: 1 })).toBeVisible();
  await expect(page.locator('[data-action="modifier-vendu"]')).toHaveText('Saisir le vendu');
  expect((await appels(page, 'creer_chantier')).at(-1).corps).toEqual({ nom: 'Chantier neuf', statut: 'en_preparation' });
  await capturer(page, '7-fiche-apres-creation');
});

test('RC3-E9 compte lecteur : pas de « + Chantier », pas d’export sur la liste (Réglages) ; espace relié : le titre et la phrase, rien d’autre', async ({ page }) => {
  await ouvrir(page);
  await expect(rangees(page)).toHaveCount(5); // la liste est montée avant de la remonter en lecteur
  await expect(page.locator('[data-action="nouveau-chantier"]')).toHaveCount(0); // liste remplie : créer par « + Nouveau »
  await page.evaluate(async () => {
    const zone = document.querySelector('.page-rentabilite').parentElement;
    (await import('/js/modules/rentabilite/ecrans.js')).afficher(zone, ['liste'], { compte: { role: 'lecteur' } });
  });
  await expect(rangees(page)).toHaveCount(5);
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeHidden();
  await expect(page.locator('[data-action="exporter-chantiers"]')).toHaveCount(0);
  const tous = await page.evaluate(async () => {
    const gardes = window.__faux.chantiers;
    window.__faux.chantiers = [];
    const zone = document.querySelector('.page-rentabilite').parentElement;
    (await import('/js/modules/rentabilite/ecrans.js')).afficher(zone, ['liste'], { compte: { role: 'lecteur' } });
    return gardes;
  });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucun chantier pour l\'instant.');
  await page.evaluate((gardes) => { window.__faux.chantiers = gardes; }, tous);
  await page.evaluate(async () => {
    window.__faux.mode = 'relie';
    window.__faux.chantiers.forEach((c) => { c.mode = 'relie'; });
    const zone = document.querySelector('.page-rentabilite').parentElement;
    (await import('/js/modules/rentabilite/ecrans.js')).afficher(zone, ['liste'], {});
  });
  await expect(r(page, 'chantiers')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chantier', exact: true, level: 1 })).toBeVisible();
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeHidden();
});

test('RC3-E10 sauvegarde (Réglages) : tous les chantiers, sans le filtre ni la recherche de la liste', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-action="exporter-chantiers"]')).toHaveCount(0); // lot C
  await page.getByRole('searchbox').fill('zzz');
  await expect(r(page, 'rentabilite-zone')).toContainText('Aucun chantier ne correspond.');
  const fichier = await exporterDepuisReglages(page, 'Chantier', 'exporter-rentabilite');
  expect(fichier.suggestedFilename()).toMatch(/^rentabilite-chantiers-\d{4}-\d{2}-\d{2}\.csv$/);
  const lignes = readFileSync(await fichier.path(), 'utf8').replace(/^\ufeff/, '').trimEnd().split('\r\n');
  expect(lignes.length).toBeGreaterThanOrEqual(6);
  expect(lignes.find((l) => l.startsWith('CH-0004;'))).toMatch(/^CH-0004;Chantier D;Client 4;En cours;21000,00;22750,00;0,00;-1750,00;-8,3;/);
});

test('RC3-E11 cas vide : aucun chantier, onglet vide', async ({ page }) => {
  await ouvrir(page, { chantiers: [] });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun chantier pour l\'instant. Crée le premier avec « + Nouveau », à gauche.');
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeEnabled();
  await expect(page.locator('[data-action="exporter-chantiers"]')).toHaveCount(0);
  await expect(page.locator('[data-onglet]:visible')).toHaveCount(0);
  await capturer(page, '8-cas-vide');
  await page.evaluate((x) => { window.__faux.chantiers = [x]; location.hash = '#/rentabilite/chantier/abc'; }, ligne(1));
  await page.locator('.menu .menu-entree[data-chemin="rentabilite/liste"]').click();
  await onglet(page, 'termines').click();
  await expect(page.locator('[data-etat="onglet-vide"]')).toHaveText('Aucun chantier terminé.');
  await page.getByRole('searchbox').fill('zzz');
  await expect(page.locator('[data-etat="aucun-resultat"]')).toHaveText('Aucun chantier ne correspond.');
  await page.getByRole('searchbox').fill('');
  await page.evaluate((x) => { window.__faux.chantiers = [x]; }, { ...ligne(1), statut: 'termine', statut_fr: 'Terminé' });
  await page.evaluate(async () => {
    const zone = document.querySelector('.page-rentabilite').parentElement;
    (await import('/js/modules/rentabilite/ecrans.js')).afficher(zone, ['liste'], {});
  });
  await onglet(page, 'en-cours').click();
  await expect(page.locator('[data-etat="onglet-vide"]')).toHaveText('Aucun chantier en cours.');
});

test('RC3-E12 lecture en panne : « Réessayer » relit', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['chiffres'] });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les chantiers n\'ont pas pu être lus.');
  await capturer(page, '9-lecture-en-panne');
  await page.evaluate(() => { window.__faux.panne = []; });
  await page.locator('[data-action="reessayer"]').click();
  await expect(rangees(page)).toHaveCount(5);
});

test('RC3-E12 accès à renouveler : la phrase et « Réessayer »', async ({ page }) => {
  await ouvrir(page, { sansAcces: true });
  await expect(page.locator('[data-etat="acces"]')).toContainText('Reconnecte-toi');
  await expect(page.locator('[data-action="nouveau-chantier"]')).toHaveCount(0);
});

test('RC3-E12 base sans la migration : la phrase, sans message dans la console', async ({ page }) => {
  const messages = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) messages.push(m.text()); });
  await ouvrir(page, { sansMigration: true });
  await expect(page.locator('[data-etat="pas-installe"]')).toHaveText('La rentabilité n\'est pas encore installée dans cet espace.');
  expect(messages.filter((t) => /rentabilit|base/i.test(t))).toEqual([]);
});

test('RC3-E12 liste tronquée : la phrase est visible', async ({ page }) => {
  await ouvrir(page, { tronque: true });
  await expect(r(page, 'liste-incomplete')).toContainText('Liste incomplète : Lecture limitée à 20 pages');
});
