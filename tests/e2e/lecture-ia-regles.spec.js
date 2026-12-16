// Réglages de l'espace > « Lecture IA » > onglet « Règles de lecture » (PR R-D, 16/12/2026) : les règles de lecture propres à chaque fournisseur, en LECTURE SEULE.
// Version simple : l'onglet charge js/os/regles-lecture-donnees.js (fabriqué depuis le code). Ici ce fichier est REMPLACÉ par un faux (page.route) : données INVENTÉES
// (« Fournisseur Exemple »), aucun nom réel, aucun prénom. Un test par critère (RD-<n>), une capture chacun. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/lecture-ia-regles/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });
const NOM_LONG = 'Établissements d’exemple du négoce des matériaux réunis du Sud';   // inventé, plus long que 40 caractères

const REGLE = (code, nom, quoi, depuis = '2026-12-07', ref = 'PR 1000') => ({ code, nom, quoi, depuis, ref });
const FOURNISSEURS = [
  { id: 'exemple', nom: 'Fournisseur Exemple', reconnu_par: ['SIREN 123 456 789', 'un en-tête propre à ses factures'], lecture_par_code: true,
    consigne_ia: ['Lis toutes les pages avant de répondre.', 'Les pages de relevé ne sont pas une facture.'],
    regles: [REGLE('reconnaissance', 'Reconnaissance', 'Reconnu par son SIREN ou par un en-tête propre à ses factures.'),
      REGLE('eco', 'Éco-contribution', 'Les lignes « ECO CONTRIBUTION » ne sont pas des articles.', null, null)], depuis: '2026-12-07' },
  { id: 'long', nom: NOM_LONG, reconnu_par: ['SIREN 987 654 321'], lecture_par_code: false, consigne_ia: [],
    regles: [REGLE('reconnaissance', 'Reconnaissance', 'Reconnu seulement par son SIREN, jamais par son nom.', '2026-12-13', 'PR 1100')], depuis: '2026-12-13' },
];

/** Ouvre l'onglet. `fichier` : le contenu servi à la place de js/os/regles-lecture-donnees.js ; `etat.panne` : le fichier est illisible tant qu'il est vrai ; `etat.lectures` : nombre de lectures. */
async function ouvrir(page, { fichier = { fournisseurs: FOURNISSEURS }, etat = { panne: false }, titulaire = true, route = 'reglages/lecture-ia/regles' } = {}) {
  if (!titulaire) await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, comptes_jerome_seul: [CHARLES] } });
  etat.lectures = 0;
  await page.route(/\/js\/os\/regles-lecture-donnees\.js(\?.*)?$/, (r) => {
    etat.lectures += 1;
    // Panne : un fichier de forme inattendue (un 500 laisserait une erreur réseau dans la console, interdite par le contrôle C20 ; le code traite les deux pareil).
    return r.fulfill({ status: 200, contentType: 'text/javascript', body: etat.panne ? 'export default null;' : `export default ${JSON.stringify(fichier)};` });
  });
  await connecter(page, undefined, { route });
  return etat;
}
const section = (page) => page.locator('#reglages-lecture-ia');
const cartes = (page) => section(page).locator('[data-role="carte-fournisseur"]');

test('RD-7 @smoke onglet « Règles de lecture » à côté de « Taux de réussite » : une carte par fournisseur, nom coupé « … », reconnu par, lecture par le code, règles datées', async ({ page }, info) => {
  await ouvrir(page);
  const onglets = section(page).locator('.onglets .onglet');
  await expect(onglets).toHaveText(['Taux de réussite', 'Règles de lecture']);
  await expect(section(page).locator('.onglet[aria-current="page"]')).toHaveText('Règles de lecture');
  await expect(section(page).locator('h2')).toHaveText('Règles de lecture');
  await expect(section(page).locator('[data-role="intro"]')).toHaveText('Ces règles sont écrites dans le code par un codeur, avec leurs tests. On ne les modifie pas ici.');
  await expect(section(page).locator('[data-role="memoire"]')).toHaveText('Les autres noms du client et les articles déjà reliés ne sont pas des règles : ils se voient là où ils servent.');
  await expect(cartes(page)).toHaveCount(2);
  // Ordre alphabétique : « Établissements… » avant « Fournisseur Exemple ».
  const nom = cartes(page).locator('[data-role="nom-fournisseur"]');
  await expect(nom.nth(0)).toHaveAttribute('title', NOM_LONG);
  expect((await nom.nth(0).textContent()).endsWith('…')).toBe(true);
  await expect(nom.nth(1)).toHaveText('Fournisseur Exemple');
  const exemple = cartes(page).nth(1);
  await expect(exemple.locator('[data-role="depuis-fournisseur"]')).toHaveText('depuis le 07/12/2026');
  await expect(exemple.locator('[data-role="reconnu-par"]')).toHaveText('Reconnu par : SIREN 123 456 789 · un en-tête propre à ses factures');
  await expect(exemple.locator('[data-role="lecture-par-code"]')).toHaveText('Lecture par le code, sans IA : ✓ oui');
  await expect(cartes(page).nth(0).locator('[data-role="lecture-par-code"]')).toHaveText('Lecture par le code, sans IA : – non (l’IA lit, avec la consigne ci-dessous)');
  await expect(exemple.locator('thead th')).toHaveText(['Règle', 'Ce qu’elle fait', 'Depuis le']);
  await expect(exemple.locator('tbody tr').first().locator('td')).toHaveText(['Reconnaissance', 'Reconnu par son SIREN ou par un en-tête propre à ses factures.', '07/12/2026']);
  // Lecture seule : aucun champ, aucun bouton d'écriture ; aucun appel à la porte de la base.
  await expect(section(page).locator('input, textarea, select')).toHaveCount(0);
  await expect(section(page).locator('button:not([data-role="info"])')).toHaveText(['Actualiser']);
  await capturer(page, info, 'RD-7-onglet');
});

test('RD-7 l’onglet « Taux de réussite » mène à « Règles de lecture » par la barre d’onglets (vraie adresse)', async ({ page }) => {
  await ouvrir(page, { route: 'reglages/lecture-ia' });
  await section(page).locator('.onglet[data-onglet="regles"]').click();
  await expect(page).toHaveURL(/#\/reglages\/lecture-ia\/regles$/);
  await expect(cartes(page)).toHaveCount(2);
  await section(page).locator('.onglet[data-onglet="taux"]').click();
  await expect(section(page).locator('.onglet[aria-current="page"]')).toHaveText('Taux de réussite');
});

test('RD-8 « Consigne donnée à l’IA » repliée, puis ouverte : ses lignes, sans le titre', async ({ page }, info) => {
  await ouvrir(page);
  const consigne = cartes(page).nth(1).locator('[data-role="consigne-ia"]');
  await expect(consigne.locator('summary')).toHaveText('Consigne donnée à l’IA (2 lignes)');
  await expect(consigne).not.toHaveAttribute('open', '');
  await expect(consigne.locator('li').first()).toBeHidden();
  await consigne.locator('summary').click();
  await expect(consigne.locator('li')).toHaveText(['Lis toutes les pages avant de répondre.', 'Les pages de relevé ne sont pas une facture.']);
  await capturer(page, info, 'RD-8-consigne');
});

test('RD-9 règle sans date : « – ⓘ » et sa bulle ; fournisseur sans consigne : « – ⓘ » et sa bulle', async ({ page }, info) => {
  await ouvrir(page);
  const ligne = cartes(page).nth(1).locator('tr[data-regle="eco"]');
  await expect(ligne.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await ligne.locator('[data-role="info"]').hover();
  await expect(ligne.locator('.bulle-info')).toHaveText('Date d’entrée dans le code non retrouvée dans l’historique.');
  await capturer(page, info, 'RD-9-sans-date');
  const sans = cartes(page).nth(0).locator('[data-role="consigne-ia"]');
  await expect(sans).toContainText('Consigne donnée à l’IA :');
  await sans.locator('[data-role="info"]').hover();
  await expect(sans.locator('.bulle-info')).toHaveText('Aucune consigne propre à ce fournisseur : l’IA lit ses factures comme celles de tout le monde.');
});

test('RD-10 cas vide : « Aucune règle de lecture écrite pour l’instant… »', async ({ page }, info) => {
  await ouvrir(page, { fichier: { fournisseurs: [] } });
  await expect(section(page).locator('[data-role="regles-vide"]')).toHaveText('Aucune règle de lecture écrite pour l’instant : la lecture est la même pour tous les fournisseurs.');
  await expect(cartes(page)).toHaveCount(0);
  await capturer(page, info, 'RD-10-vide');
});

test('RD-10 cas d’erreur : « Les règles de lecture n’ont pas pu être lues. » + « Réessayer » qui relit ; « Actualiser » relit aussi', async ({ page }, info) => {
  const etat = await ouvrir(page, { etat: { panne: true } });
  const echec = section(page).locator('[data-role="lecture-echec"]');
  await expect(echec).toContainText('Les règles de lecture n’ont pas pu être lues.');
  await capturer(page, info, 'RD-10-erreur');
  etat.panne = false;
  await echec.locator('[data-action="reessayer"]').click();
  await expect(cartes(page)).toHaveCount(2);
  const avant = etat.lectures;
  await section(page).locator('[data-action="actualiser"]').click();
  await expect.poll(() => etat.lectures).toBe(avant + 1);
  await expect(cartes(page)).toHaveCount(2);
});

test('RD-11 un compte non titulaire ne voit ni la section ni l’onglet ; l’adresse tapée ouvre la première section, sans lire le fichier', async ({ page }) => {
  const etat = await ouvrir(page, { titulaire: false });
  await expect(page.locator('.reglages-contenu')).toHaveAttribute('data-reglages', 'espace:espace');
  await expect(page.locator('[data-reglage="lecture-ia"]')).toHaveCount(0);
  await expect(section(page)).toHaveCount(0);
  expect(etat.lectures).toBe(0);
});

test('RD-11 mode sombre puis clair : cartes, tableau et consigne lisibles', async ({ page }, info) => {
  await ouvrir(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await cartes(page).nth(1).locator('[data-role="consigne-ia"] summary').click();
  await expect(cartes(page).nth(1).locator('[data-role="consigne-ia"] li')).toHaveCount(2);
  // Le texte des cellules suit le thème (jamais une couleur écrite en dur) : clair sur fond sombre.
  const couleur = await cartes(page).nth(1).locator('tbody td').first().evaluate((el) => getComputedStyle(el).color);
  const [r, g, b] = couleur.match(/\d+/g).map(Number);
  expect(r + g + b).toBeGreaterThan(400);
  await capturer(page, info, 'RD-11-sombre');
  // Et en mode clair : texte foncé sur fond clair.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await expect.poll(async () => (await cartes(page).nth(1).locator('tbody td').first().evaluate((el) => getComputedStyle(el).color)).match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b)).toBeLessThan(300);
  await capturer(page, info, 'RD-11-clair');
});

test('RD-10 le code de l’onglet ne se charge pas : même message, « Réessayer » relance le chargement', async ({ page }) => {
  let echecs = 1;
  await page.route(/\/js\/os\/lecture-ia-regles\.js(\?.*)?$/, (r) => {
    if (echecs-- > 0) return r.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("panne de chargement (essai)");' });
    return r.fallback();
  });
  await ouvrir(page);
  const echec = section(page).locator('[data-role="lecture-echec"]');
  await expect(echec).toContainText('Les règles de lecture n’ont pas pu être lues.');
  await echec.locator('[data-action="reessayer"]').click();
  await expect(cartes(page)).toHaveCount(2);
});
