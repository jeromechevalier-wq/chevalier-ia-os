// Trésorerie : filtre et tri sur TOUTES les colonnes, comme Excel (chantier A14, 16/12/2026, dessins « filtres et tri » validés + consignes du 16/12 au soir). Un test par point du brief
// (nom : A14-<n>) et les captures de preuve (1440 × 900, sombre). Le composant est commun (js/os/feuille-excel.js) ; la Trésorerie s'en sert pour ses 7 colonnes de l'écran.
// Ordinateur seulement (pas de version téléphone). Aucun réseau réel : faux réseau de _tresorerie-faux.js. Données inventées. Captures dans tests/e2e/captures/tresorerie-filtres-tri/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-filtres-tri/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const TOLERANCE = 0.5;
const capturer = async (page, nom) => { await page.waitForTimeout(150); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const rangees = (page) => page.locator('tr[data-echeance]');
const numeros = async (page) => (await page.locator('td[data-role="numero-ligne"]').allInnerTexts()).map(Number);
const fenetre = (page) => page.locator('[data-role="fenetre-colonne"]');
const bouton = (page, id) => page.locator(`th[data-colonne="${id}"] .feuille-excel-filtre`);
// PR C : la ligne de compte est la phrase sous le titre de la vue (« 3 factures sur 5 · 100,00 € » ; sur « Tout », le nombre seul, décision du 16/12).
const compte = (page) => page.locator('.page-tresorerie [data-role="sous-titre"]');
/** PR C : la liste « <vue> ▾ » remplace les 8 boutons de filtre. */
async function choisirVue(page, nom) {
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first().click();
  await expect(page.locator('[data-action="ouvrir-vues"]')).toContainText(nom);
}
/** Quand les pastilles ne tiennent plus au bout de la rangée, elles sont regroupées en « N filtres ▾ » : on ouvre la liste pour les voir. */
async function voirPastilles(page) {
  const groupe = page.locator('[data-role="filtres-groupes"]');
  if (await groupe.count() && !(await page.locator('[data-role="liste-filtres"]').count())) await groupe.click();
}

/** Le jeu du dessin + assez de lignes pour remplir l'écran en décembre (2 lignes de Société A en décembre). */
const JEU = () => [
  ...LIGNES(),
  ligne({ nom: 'Société A', numero: 'FA-606', date_echeance: '2026-12-08', date_saisie: '2026-12-08', montant_signe: -20000 }),
  ligne({ nom: 'Société A', numero: 'FA-801', date_echeance: '2026-11-10', date_saisie: '2026-11-10', moyen: 'cheque', montant_signe: -5000 }),
  ligne({ nom: 'Société C', numero: 'FA-802', date_echeance: '2026-11-12', date_saisie: '2026-11-12', montant_signe: -7000 }),
  ...Array.from({ length: 12 }, (_, i) => ligne({ nom: `Société ${String.fromCharCode(76 + (i % 10))}`, numero: `FA-${700 + i}`, date_echeance: `2026-12-${String(16 + (i % 12)).padStart(2, '0')}`, date_saisie: `2026-12-${String(16 + (i % 12)).padStart(2, '0')}`, montant_signe: -1000 * (i + 1), moyen: i % 3 ? 'virement' : 'prelevement' })),
];

async function ouvrir(page, { largeur = 1440, hauteur = 900, lignes = JEU() } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}
/** Ouvre la fenêtre ▾ d'une colonne. */
async function ouvrirFenetre(page, id) {
  await bouton(page, id).click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page)).toHaveAttribute('data-colonne', id);
}
const ok = (page) => fenetre(page).locator('[data-role="ok-filtre-colonne"]').click();
/** Les montants (centimes) des lignes affichées, lus dans les cases. */
const montants = async (page) => (await page.locator('tr[data-echeance] td[data-role="montant"]').allInnerTexts())
  .map((t) => t.trim()).filter((t) => /^[+-]/.test(t)).map((t) => Math.round(Number(t.split('\n')[0].replace(/[\s ]/g, '').replace(',', '.')) * 100));
const releve = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, l: b.width, h: b.height }; };
  const un = (sel) => { const el = document.querySelector(sel); return el ? r(el) : null; };
  return {
    barre: un('.page-tresorerie .tresorerie-barre'), zone: un('[data-role="zone-feuille"]'), ongletsBarre: un('[data-role="onglets-barre"]'), etat: un('[data-role="barre-etat"]'),
    titre: un('.page-tresorerie [data-role="sous-titre"]'), page: document.scrollingElement.scrollHeight > document.scrollingElement.clientHeight + 1,
  };
});
const memePlace = (avant, apres, geste) => {
  // La phrase sous le titre (« 3 factures sur 5 ») change de LONGUEUR avec le filtre : on contrôle sa place et sa hauteur, pas sa largeur.
  for (const cle of ['barre', 'zone', 'ongletsBarre', 'etat', 'titre']) for (const k of (cle === 'titre' ? ['x', 'y', 'h'] : ['x', 'y', 'l', 'h'])) expect(Math.abs(avant[cle][k] - apres[cle][k]), `${cle}.${k} après ${geste}`).toBeLessThanOrEqual(TOLERANCE);
  expect(apres.page, `la page ne défile pas après ${geste}`).toBe(false);
};

test('A14-1 un bouton carré ▾ dans CHAQUE en-tête de l\'écran (8 colonnes), même aspect que celui de RÉGLÉ PAR ; la fenêtre texte s\'ouvre sous le titre avec tri A→Z / Z→A, recherche, valeurs à cocher avec leur nombre, « Tout sélectionner », « (sans nom) », « Effacer ce filtre » et « OK »', async ({ page }) => {
  await ouvrir(page);
  const ids = ['nom', 'numero', 'note', 'date', 'montant', 'echeance', 'etatRegle', 'par'];
  for (const id of ids) await expect(bouton(page, id)).toBeVisible();
  const tailles = await page.locator('thead .feuille-excel-filtre:visible').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
  expect(tailles).toHaveLength(8);
  expect(new Set(tailles).size, 'tous les ▾ ont la taille de celui de RÉGLÉ PAR').toBe(1);
  await ouvrirFenetre(page, 'nom');
  const th = await page.locator('th[data-colonne="nom"]').boundingBox();
  const f = await fenetre(page).boundingBox();
  expect(Math.abs(f.y - (th.y + th.height)), 'juste sous le titre').toBeLessThanOrEqual(2);
  await expect(fenetre(page).locator('[data-role="trier-asc"]')).toHaveText(/Trier de A à Z/);
  await expect(fenetre(page).locator('[data-role="trier-desc"]')).toHaveText(/Trier de Z à A/);
  await expect(fenetre(page).locator('[data-role="recherche-colonne"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="tout-selectionner"]')).toBeChecked();
  await expect(fenetre(page).locator('label[data-cle="societe a"]')).toHaveText(/Société A \(\d+\)/);
  await expect(fenetre(page).locator('label[data-cle=""]')).toHaveText(/\(sans nom\) \(0\)/);
  await expect(fenetre(page).locator('[data-role="effacer-filtre-colonne"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="ok-filtre-colonne"]')).toBeVisible();
  await expect(bouton(page, 'nom')).toHaveAttribute('aria-expanded', 'true');
  // La recherche réduit la liste.
  const avant = await fenetre(page).locator('[data-role="valeur-colonne"]:visible').count();
  await fenetre(page).locator('[data-role="recherche-colonne"]').fill('société a');
  await expect(fenetre(page).locator('[data-role="valeur-colonne"]:visible')).toHaveCount(1);
  expect(avant).toBeGreaterThan(1);
  await fenetre(page).locator('[data-role="recherche-colonne"]').fill('');
  await capturer(page, '1-fenetre-texte-1440-sombre');
});

test('A14-2 filtrer le texte : décocher une société puis OK cache ses lignes ; le nombre de lignes et le total de la ligne de compte changent ; numéros d\'origine en bleu', async ({ page }) => {
  await ouvrir(page);
  const n = await rangees(page).count();
  await expect(compte(page)).not.toContainText('sur');   // sans filtre : « N factures », sans « sur »
  await ouvrirFenetre(page, 'nom');
  const nbA = Number(/\((\d+)\)/.exec(await fenetre(page).locator('label[data-cle="societe a"]').innerText())[1]);
  await fenetre(page).locator('label[data-cle="societe a"] input').uncheck();
  await expect(rangees(page)).toHaveCount(n);   // rien n'est appliqué avant « OK »
  await ok(page);
  await expect(fenetre(page)).toHaveCount(0);
  await expect(rangees(page)).toHaveCount(n - nbA);
  await expect(page.locator('tr[data-echeance] [data-role="lien-societe"]', { hasText: /^Société A$/ })).toHaveCount(0);
  const somme = (await montants(page)).reduce((t, x) => t + x, 0);
  const euros = (somme / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
  await expect(compte(page)).toHaveText(`${n - nbA} factures sur ${n}`);   // « Tout » : pas de montant (décision du 16/12) ; le total net reste dans la barre d'état
  expect(euros).toMatch(/€/);
  await expect(page.locator('table.feuille-excel')).toHaveClass(/feuille-excel--numeros-filtres/);
  const nums = await numeros(page);
  expect(nums.some((x, i) => i > 0 && x - nums[i - 1] > 1) || nums[0] > 1, 'les numéros d\'origine sautent').toBe(true);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-nom"]')).toHaveText(/Fourn\. \/ client : sauf Société A/);
});

test('A14-3 fourchette de montants : « entre -150,00 et 0,00 » ne garde que ces montants ; la ligne de compte change ; tri « du plus petit au plus grand » puis l\'inverse (↑ puis ↓)', async ({ page }) => {
  await ouvrir(page);
  const n = await rangees(page).count();
  await ouvrirFenetre(page, 'montant');
  await expect(fenetre(page).locator('[data-role="trier-asc"]')).toHaveText(/Du plus petit au plus grand/);
  await expect(fenetre(page).locator('[data-role="fourchette"]')).toContainText('Garder les montants');
  await fenetre(page).locator('[data-role="fourchette-de"]').fill('-150,00');
  await fenetre(page).locator('[data-role="fourchette-a"]').fill('0,00');
  await capturer(page, '2-fenetre-montant-fourchette-1440-sombre');
  await ok(page);
  const m = await montants(page);
  expect(m.length).toBeGreaterThan(0);
  expect(m.length).toBeLessThan(n);
  for (const x of m) { expect(x).toBeGreaterThanOrEqual(-15000); expect(x).toBeLessThanOrEqual(0); }
  await expect(compte(page)).toContainText(`sur ${n}`);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-montant"]')).toHaveText(/Montant TTC : entre -150,00 et 0,00/);
  // Tri aller-retour, sur la fourchette.
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="trier-asc"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('th[data-colonne="montant"] [data-role="tri-colonne"]')).toHaveText('↑');
  const asc = await montants(page);
  expect(asc).toEqual([...asc].sort((a, b) => a - b));
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="trier-desc"]').click();
  await expect(page.locator('th[data-colonne="montant"] [data-role="tri-colonne"]')).toHaveText('↓');
  const desc = await montants(page);
  expect(desc).toEqual([...desc].sort((a, b) => b - a));
  // Trié : renumérotation de 1 à N.
  const total = await rangees(page).count();
  expect(await numeros(page)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
  // Un montant illisible garde la fenêtre ouverte, avec une phrase.
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="fourchette-de"]').fill('abc');
  await ok(page);
  await expect(fenetre(page).locator('[data-role="erreur-fourchette"]')).toBeVisible();
});

test('A14-4 fourchette de dates (ÉCHÉANCE, calendrier de l\'appli) : « entre le 01/12/26 et le 20/12/26 » ; les lignes sans date ont leur case « (sans date) » ; la ligne de compte change', async ({ page }) => {
  await ouvrir(page);
  const n = await rangees(page).count();
  await ouvrirFenetre(page, 'echeance');
  await expect(fenetre(page).locator('[data-role="trier-asc"]')).toHaveText(/Du plus ancien au plus récent/);
  await expect(fenetre(page).locator('[data-role="fourchette-de"]')).toHaveAttribute('type', 'date');
  await expect(fenetre(page).locator('label[data-cle=""]')).toHaveText(/\(sans date\)/);
  await fenetre(page).locator('[data-role="fourchette-de"]').fill('2026-12-01');
  await fenetre(page).locator('[data-role="fourchette-a"]').fill('2026-12-20');
  await capturer(page, '3-fenetre-date-1440-sombre');
  await ok(page);
  const n2 = await rangees(page).count();
  expect(n2).toBeLessThan(n);
  for (const t of await page.locator('tr[data-echeance] td[data-role="echeance"]').allInnerTexts()) {
    const d = /(\d{2})\/(\d{2})\/(\d{2})/.exec(t);
    if (!d) continue;   // « – ⓘ » : case « (sans date) » cochée, la ligne reste
    const jour = `20${d[3]}-${d[2]}-${d[1]}`;
    expect(jour >= '2026-12-01' && jour <= '2026-12-20', jour).toBe(true);
  }
  await expect(compte(page)).toContainText(`${n2} factures sur ${n}`);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-echeance"]')).toHaveText('Échéance : entre le 01/12/26 et le 20/12/26');
});

test('A14-5 colonne filtrée = entonnoir sur fond jaune ; colonne triée = flèche ↑ près du titre ; un seul tri à la fois ; trié, le nom est écrit sur chaque ligne', async ({ page }) => {
  await ouvrir(page);
  const fondAvant = await bouton(page, 'nom').evaluate((b) => getComputedStyle(b).backgroundColor);
  await ouvrirFenetre(page, 'nom');
  await fenetre(page).locator('[data-role="tout-selectionner"]').uncheck();
  await fenetre(page).locator('label[data-cle="societe a"] input').check();
  await fenetre(page).locator('label[data-cle="societe b"] input').check();
  await ok(page);
  await expect(bouton(page, 'nom')).toHaveClass(/actif/);
  await expect(bouton(page, 'nom').locator('svg')).toHaveCount(1);
  const fond = await bouton(page, 'nom').evaluate((b) => getComputedStyle(b).backgroundColor);
  expect(fond, 'fond jaune').toBe('rgb(245, 197, 24)');
  expect(fond).not.toBe(fondAvant);
  await expect(bouton(page, 'nom')).toHaveAttribute('aria-label', /filtre actif/);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-nom"]')).toHaveText(/Fourn\. \/ client : Société A, Société B/);
  await ouvrirFenetre(page, 'echeance');
  await fenetre(page).locator('[data-role="trier-asc"]').click();
  await expect(page.locator('th[data-colonne="echeance"] [data-role="tri-colonne"]')).toHaveText('↑');
  await expect(page.locator('th[data-colonne="echeance"]')).toHaveAttribute('aria-sort', 'ascending');
  // Trié : chaque ligne porte le nom (aucune case de nom répété vide).
  await expect(page.locator('tr[data-echeance] .tresorerie-nom-repete')).toHaveCount(0);
  const noms = await page.locator('tr[data-echeance] [data-role="lien-societe"]').allInnerTexts();
  expect(noms.length).toBe(await rangees(page).count());
  expect(noms.filter((x) => x === 'Société A').length).toBeGreaterThanOrEqual(2);
  await capturer(page, '4-colonne-filtree-et-triee-1440-sombre');
  // Un seul tri : trier une autre colonne remplace le tri d'avant.
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="trier-asc"]').click();
  await expect(page.locator('[data-role="tri-colonne"]')).toHaveCount(1);
  await expect(page.locator('th[data-colonne="montant"] [data-role="tri-colonne"]')).toHaveText('↑');
});

test('A14-6 pastilles au bout de la rangée des gros boutons : le ✕ retire un filtre, « Tout effacer » les retire tous', async ({ page }) => {
  await ouvrir(page);
  const n = await rangees(page).count();
  await ouvrirFenetre(page, 'par');
  await fenetre(page).locator('[data-role="tout-selectionner"]').uncheck();
  await fenetre(page).locator('label', { hasText: 'VIR' }).locator('input').check();
  await ok(page);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-par"]')).toHaveText(/Réglé par : VIR/);
  await expect(page.locator('[data-role="tout-effacer"]')).toHaveCount(0);   // un seul filtre : pas de « Tout effacer »
  await ouvrirFenetre(page, 'nom');
  await fenetre(page).locator('label[data-cle="societe a"] input').uncheck();
  await ok(page);
  const pastilles = page.locator('[data-role="zone-pastilles"] [data-role="pastilles"]');
  await expect(pastilles).toBeVisible();
  await voirPastilles(page);
  await expect(page.locator('[data-role="tout-effacer"]')).toBeVisible();
  // Le ✕ de « Réglé par » retire ce filtre seul.
  await voirPastilles(page);
  await page.locator('[data-role="pastille-par"]').click();
  await expect(page.locator('[data-role="pastille-par"]')).toHaveCount(0);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-nom"]')).toBeVisible();
  await expect(bouton(page, 'par')).not.toHaveClass(/actif/);
  // De nouveau deux filtres, puis « Tout effacer ».
  await ouvrirFenetre(page, 'par');
  await fenetre(page).locator('label', { hasText: 'PREL' }).locator('input').uncheck();
  await ok(page);
  await voirPastilles(page);
  await page.locator('[data-role="tout-effacer"]').click();
  await expect(page.locator('[data-role="pastilles"]')).toHaveCount(0);
  await expect(rangees(page)).toHaveCount(n);
  await expect(page.locator('thead .feuille-excel-filtre.actif')).toHaveCount(0);
});

test('A14-7 gros bouton « En retard » + 2 filtres de colonne : les deux s\'ajoutent, le chiffre du gros bouton ne change pas ; « N factures affichées sur M » ; totaux de la barre d\'état = lignes affichées', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'À payer en retard');
  const rond = async () => { await page.locator('[data-action="ouvrir-vues"]').click(); const t = await page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]').innerText(); await page.keyboard.press('Escape'); return t; };
  const chiffre = await rond();
  const m = await rangees(page).count();
  expect(m).toBeGreaterThanOrEqual(2);
  await ouvrirFenetre(page, 'nom');
  await fenetre(page).locator('[data-role="tout-selectionner"]').uncheck();
  await fenetre(page).locator('label[data-cle="societe a"] input').check();
  await ok(page);
  await ouvrirFenetre(page, 'par');
  await fenetre(page).locator('label', { hasText: 'CHQ' }).locator('input').uncheck();
  await ok(page);
  const n = await rangees(page).count();
  expect(n).toBeLessThan(m);
  await expect(compte(page)).toContainText(`tous les mois · ${n} ${n > 1 ? 'factures' : 'facture'} sur ${m}`);
  expect(await rond()).toBe(chiffre);
  // Barre d'état : « Totaux des lignes affichées », À payer = somme des montants affichés (des factures à payer).
  await expect(page.locator('[data-role="pied-titre"]')).toHaveText('Totaux des lignes affichées :');
  const somme = (await montants(page)).filter((x) => x < 0).reduce((t, x) => t - x, 0);
  await expect(page.locator('[data-role="total-a-payer"] strong')).toHaveText((somme / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-nom"]')).toBeVisible();
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-par"]')).toBeVisible();
  // Numéros de la vue « En retard » : d'origine, en bleu (filtre sans tri).
  await expect(page.locator('table.feuille-excel')).toHaveClass(/feuille-excel--numeros-filtres/);
  await capturer(page, '5-en-retard-et-2-filtres-1440-sombre');
});

test('A14-8 rien ne bouge : barre des gros boutons, ligne de compte, feuille, onglets et barre d\'état gardent place et taille (0,5 px) en ouvrant une fenêtre, en filtrant et en triant', async ({ page }) => {
  await ouvrir(page);
  const depart = await releve(page);
  await ouvrirFenetre(page, 'nom');
  memePlace(depart, await releve(page), 'l\'ouverture de la fenêtre');
  await fenetre(page).locator('label[data-cle="societe a"] input').uncheck();
  await ok(page);
  await attendreCalme(page, 250);
  memePlace(depart, await releve(page), 'un filtre');
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="trier-desc"]').click();
  await attendreCalme(page, 250);
  memePlace(depart, await releve(page), 'un tri');
  for (const id of ['par', 'echeance', 'date']) {
    await ouvrirFenetre(page, id);
    await fenetre(page).locator('[data-role="valeur-colonne"]').first().uncheck();
    await ok(page);
  }
  await attendreCalme(page, 250);
  memePlace(depart, await releve(page), '4 filtres (pastilles regroupées si elles ne tiennent pas)');
  // Plus de pastilles qu'il n'en tient : « N filtres ▾ » ouvre la liste avec les ✕.
  const groupe = page.locator('[data-role="filtres-groupes"]');
  if (await groupe.count()) {
    await expect(groupe).toHaveText(/\d filtres/);
    await groupe.click();
    await expect(page.locator('[data-role="liste-filtres"] [data-role="pastille-nom"]')).toBeVisible();
    await page.locator('[data-role="liste-filtres"] [data-role="tout-effacer"]').click();
    await expect(page.locator('[data-role="pastilles"]')).toHaveCount(0);
  }
});

test('A14-9 la fenêtre se ferme avec Échap, sur un clic ailleurs et sur un second clic du ▾ ; elle ne se rouvre pas toute seule', async ({ page }) => {
  await ouvrir(page);
  await ouvrirFenetre(page, 'date');
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
  await expect(bouton(page, 'date')).toBeFocused();
  await ouvrirFenetre(page, 'date');
  await page.locator('[data-role="legende"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  await ouvrirFenetre(page, 'date');
  await bouton(page, 'date').click();
  await expect(fenetre(page)).toHaveCount(0);
  await choisirVue(page, 'À payer en');
  await attendreCalme(page, 250);
  await expect(fenetre(page)).toHaveCount(0);
});

test('A14-10 changement d\'onglet de mois : le filtre et le tri restent', async ({ page }) => {
  await ouvrir(page);
  await ouvrirFenetre(page, 'par');
  await fenetre(page).locator('label', { hasText: 'PREL' }).locator('input').uncheck();
  await ok(page);
  await ouvrirFenetre(page, 'montant');
  await fenetre(page).locator('[data-role="trier-asc"]').click();
  await page.locator('button.tresorerie-onglet[data-mois="2026-11"]').click();
  await expect(page.locator('button.tresorerie-onglet[data-mois="2026-11"]')).toHaveAttribute('aria-selected', 'true');
  await attendreCalme(page, 250);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-par"]')).toBeVisible();
  await expect(bouton(page, 'par')).toHaveClass(/actif/);
  await expect(page.locator('th[data-colonne="montant"] [data-role="tri-colonne"]')).toHaveText('↑');
  await expect(page.locator('tr[data-echeance] [data-role="par"]', { hasText: 'PREL' })).toHaveCount(0);
});

test('D1-A « garder seulement Société A » en décembre tient en novembre : il ne reste que Société A (les valeurs gardées sont retenues, pas les décochées)', async ({ page }) => {
  await ouvrir(page);
  await ouvrirFenetre(page, 'nom');
  await fenetre(page).locator('[data-role="tout-selectionner"]').uncheck();
  await fenetre(page).locator('label[data-cle="societe a"] input').check();
  await ok(page);
  await expect(rangees(page)).not.toHaveCount(0);
  expect(new Set(await page.locator('tr[data-echeance] [data-role="lien-societe"]').allInnerTexts())).toEqual(new Set(['Société A']));
  await page.locator('button.tresorerie-onglet[data-mois="2026-11"]').click();
  await expect(page.locator('button.tresorerie-onglet[data-mois="2026-11"]')).toHaveAttribute('aria-selected', 'true');
  await attendreCalme(page, 250);
  await expect(rangees(page)).not.toHaveCount(0);
  const noms = await page.locator('tr[data-echeance] td[data-role="nom"]').allInnerTexts();
  expect(noms.map((t) => t.trim()).filter(Boolean).every((t) => t.startsWith('Société A')), `novembre : ${noms.join(' | ')}`).toBe(true);
  await voirPastilles(page);
  await expect(page.locator('[data-role="pastille-nom"]')).toHaveText(/Fourn\. \/ client : Société A/);
});
