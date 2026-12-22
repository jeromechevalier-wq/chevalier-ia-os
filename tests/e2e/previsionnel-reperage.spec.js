// Module Prévisionnel, PR 12b : le chiffre surligné sur le PDF quand on clique un nombre du tableau (cadres rangés à la lecture du PDF, lus au clic). Un test par critère visible (le nom commence par 12b.<n>), une capture par critère, en thème sombre ET clair,
// à comparer aux dessins B3 (bulletin) et B4 (balance). Ordinateur seulement. Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base (tests/e2e/_previsionnel-faux.js). Données inventées.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, COMPTE_TITULAIRE, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { balancePdf } from '../_previsionnel-balance-pdf.js';
import { pdfLibre } from '../_previsionnel-reperage-pdf.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel-reperage/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const COMPTE = COMPTE_TITULAIRE;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const panneauDe = (page) => tout(page).locator('[data-role="panneau-document"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};
const E = 100;
const b64 = (o) => Buffer.from(o).toString('base64');
const balance = (fin, lignes) => Buffer.from(balancePdf({ lignes, tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: `du 01/01/2026 au ${fin}` }).octets);
const JANVIER = () => balance('31/01/2026', [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]]);
const FEVRIER = () => balance('28/02/2026', [['601000', 'Achats 1', 3400 * E, 200 * E], ['700000', 'Produit 1', 150 * E, 9000 * E]]);
/** Un bulletin FICTIF : libellés et chiffres posés à des positions choisies. `brut` peut être un tableau (le même chiffre écrit plusieurs fois). */
const bulletin = (brut = ['2600.00'], patronal = '880.00') => Buffer.from(pdfLibre([[
  { x: 40, y: 780, t: 'PERIODE : 01/10/2026 AU 31/10/2026', taille: 10 }, { x: 40, y: 760, t: 'MATRICULE | 000099', taille: 10 },
  { x: 40, y: 700, t: 'SALAIRE BRUT', taille: 12 }, ...brut.map((t, i) => ({ x: 300 + i * 70, y: 700, t, taille: 12 })),
  { x: 40, y: 660, t: 'TOTAL PATRONAL', taille: 12 }, { x: 300, y: 660, t: patronal, taille: 12 },
]]));

async function ouvrir(page, { mois = 'Février', preparer = null, faux: optionsFaux = {} } = {}) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: COMPTE, ...optionsFaux });
  faux.depose = (genre, nom, octets, m) => faux.appeler('previsionnel_deposer_document', { genre, nom, contenu: b64(octets), annee: 2026, mois: m });
  if (preparer) await preparer(faux);
  await connecter(page, COMPTE, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(new RegExp(`^${mois}`)).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(mois);
  return faux;
}
const ligne = (page, libelle) => tout(page).locator('tr.previsionnel-ligne').filter({ hasText: libelle }).first();
const caseDe = (page, libelle, mois) => ligne(page, libelle).locator(`td[data-mois="${mois}"]`);
const deposerBalances = async (faux) => { await faux.depose('balance', 'balance-janvier.pdf', JANVIER(), 1); await faux.depose('balance', 'balance-fevrier.pdf', FEVRIER(), 2); };
/** Dépose le fichier du prévisionnel et un bulletin d'octobre, répond à la question du matricule. */
async function deposerBulletin(faux, octets) {
  const etat = await faux.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 });
  const brut = etat.lignes.find((l) => l.libelle === 'Salarié 1').ligne_id, ch = etat.lignes.find((l) => l.libelle === 'Charge sociale 1').ligne_id;
  await faux.depose('bulletin', 'bulletin-1.pdf', octets, 10);
  const q = (await faux.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 })).questions.find((x) => x.type === 'matricule');
  await faux.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut, ligne_charges_id: ch } });
}
/** Les cadres de la page : position et taille réelles (pixels) comparées à celles de leur page. */
const mesures = (page) => page.evaluate(() => [...document.querySelectorAll('.pdf-page-bloc')].map((b) => {
  const r = b.getBoundingClientRect(), c = b.querySelector('canvas').getBoundingClientRect();
  return { page: Number(b.dataset.page), bloc: [r.width, r.height], canvas: [c.width, c.height], reperes: [...b.querySelectorAll('.pdf-repere')].map((e) => { const q = e.getBoundingClientRect(); return { x: (q.left - r.left) / r.width, y: (q.top - r.top) / r.height, l: q.width / r.width, h: q.height / r.height }; }) };
}).filter((p) => p.reperes.length));
const attendreCanvas = (page) => expect(panneauDe(page).locator('canvas.pdf-page').first()).toBeVisible();

test('12b.2 balance PDF : un clic sur un chiffre entoure les nombres imprimés du compte (débit et crédit), la phrase garde « surligné », le cadre tombe sur la bonne ligne', async ({ page }) => {
  await ouvrir(page, { preparer: deposerBalances });
  await caseDe(page, 'Produit 1', 2).locator('[data-action="ouvrir-origine"]').click();
  await attendreCanvas(page);
  const phrase = panneauDe(page).locator('[data-role="panneau-phrase"]');
  await expect(phrase).toContainText('(fin février, surligné)');
  await expect(phrase.locator('[data-role="reperage-info"]')).toHaveCount(0);
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(2);
  const [p] = await mesures(page);
  expect(p.reperes[1].x).toBeGreaterThan(p.reperes[0].x);                  // le crédit est à droite du débit
  expect(Math.abs(p.reperes[0].y - p.reperes[1].y)).toBeLessThan(0.002);   // sur la même ligne du compte
  expect(p.reperes.every((r) => r.l > 0.02 && r.l < 0.2 && r.h > 0.004 && r.h < 0.05)).toBe(true);
  await capturer(page, '12b.2-balance');
  await panneauDe(page).locator('[data-action="zoom-plus"]').click();
  await panneauDe(page).locator('[data-action="zoom-plus"]').click();
  await expect(panneauDe(page).locator('[data-action="zoom-100"]')).toHaveText('150 %');
  for (const cible of ['300 %', '50 %']) {
    while ((await panneauDe(page).locator('[data-action="zoom-100"]').innerText()) !== cible) await panneauDe(page).locator(cible === '300 %' ? '[data-action="zoom-plus"]' : '[data-action="zoom-moins"]').click();
    await page.waitForTimeout(500);
    const [z] = await mesures(page);
    expect(Math.abs(z.reperes[0].x - p.reperes[0].x)).toBeLessThan(0.003);   // les cadres suivent le zoom : mêmes fractions de la page
    expect(Math.abs(z.reperes[0].y - p.reperes[0].y)).toBeLessThan(0.003);
  }
  await capturer(page, '12b.2-balance-zoom');
});

test('12b.1 bulletin : le brut est entouré sur le PDF, puis les charges ', async ({ page }) => {
  await ouvrir(page, { mois: 'Octobre', preparer: async (faux) => { await faux.appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(Buffer.from(await (await import('../_previsionnel-classeur.js')).fabriquerClasseur().octets)) }); await deposerBulletin(faux, bulletin()); } });
  await caseDe(page, 'Salarié 1', 10).locator('[data-action="ouvrir-origine"]').click();
  await attendreCanvas(page);
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(1);
  const [brut] = await mesures(page);
  expect(brut.reperes[0].x).toBeGreaterThan(0.45);
  await expect(panneauDe(page).locator('[data-role="panneau-phrase"]')).toHaveText('2 600 € : valeur lue dans le bulletin.');   // phrase actuelle gardée (écart avec B3 noté dans la PR) ; aucune bulle quand le cadre existe
  await expect(panneauDe(page).locator('[data-role="reperage-info"]')).toHaveCount(0);
  await capturer(page, '12b.1-bulletin-brut');
  await caseDe(page, 'Charge sociale 1', 10).locator('[data-action="ouvrir-origine"]').click();
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(1);
  await expect.poll(async () => (await mesures(page))[0].reperes[0].y).toBeGreaterThan(brut.reperes[0].y);   // les charges sont plus bas
  await capturer(page, '12b.1-bulletin-charges');
});

test('12b.9 le même chiffre écrit quatre fois sur la rangée : aucun cadre rangé, la phrase perd « surligné » et un « ⓘ » seul dit « Repère non trouvé »', async ({ page }) => {
  await ouvrir(page, { mois: 'Octobre', preparer: async (faux) => { await faux.appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(Buffer.from(await (await import('../_previsionnel-classeur.js')).fabriquerClasseur().octets)) }); await deposerBulletin(faux, bulletin(['2600.00', '2600.00', '2600.00', '2600.00'])); } });
  await caseDe(page, 'Salarié 1', 10).locator('[data-action="ouvrir-origine"]').click();
  await attendreCanvas(page);
  const phrase = panneauDe(page).locator('[data-role="panneau-phrase"]');
  await expect(phrase.locator('[data-role="reperage-info"]')).toHaveCount(1);
  await expect(phrase).not.toContainText('surligné');
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(0);
  await phrase.locator('[data-role="reperage-info"] button').click();
  await expect(page.getByText('Repère non trouvé : le montant est lu mais je ne sais pas où il est écrit sur la page.')).toBeVisible();
  await capturer(page, '12b.9-repli');
});

test('12b.9 document lu avant la migration (aucun repère rangé) : « ⓘ » seul avec le texte « Repère non trouvé »', async ({ page }) => {
  const faux = await ouvrir(page, { preparer: deposerBalances });
  faux.base.etat().reperes.length = 0;   // comme un document lu avant la migration 125 : les repères ne sont pas rangés
  await caseDe(page, 'Produit 1', 2).locator('[data-action="ouvrir-origine"]').click();
  await attendreCanvas(page);
  const phrase = panneauDe(page).locator('[data-role="panneau-phrase"]');
  await expect(phrase.locator('[data-role="reperage-info"]')).toHaveCount(1);
  await expect(phrase).not.toContainText('surligné');
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(0);
  await phrase.locator('[data-role="reperage-info"] button').click();
  await expect(page.getByText('Repère non trouvé : le montant est lu mais je ne sais pas où il est écrit sur la page.')).toBeVisible();
  await capturer(page, '12b.9-sans-repere');
});

test('12b.9 document scanné (réponse simulée du serveur) : aucun cadre, bulle « Document scanné », jamais d\'erreur', async ({ page }) => {
  await ouvrir(page, { mois: 'Octobre', faux: { transformer: (nom, r) => (nom === 'previsionnel_lire_origine_case' ? { ...r, reperes: [], motif_reperes: 'scan' } : r) }, preparer: async (faux) => { await faux.appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(Buffer.from(await (await import('../_previsionnel-classeur.js')).fabriquerClasseur().octets)) }); await deposerBulletin(faux, bulletin()); faux.fichiers.set([...faux.fichiers.keys()].filter((k) => k.endsWith('.pdf')).at(-1), Buffer.from(pdfLibre([[]]))); } });
  await caseDe(page, 'Salarié 1', 10).locator('[data-action="ouvrir-origine"]').click();
  const phrase = panneauDe(page).locator('[data-role="panneau-phrase"]');
  await expect(phrase.locator('[data-role="reperage-info"]')).toHaveCount(1);
  await phrase.locator('[data-role="reperage-info"] button').click();
  await expect(page.getByText('Document scanné : le montant ne peut pas être entouré. Saisis-le ou dépose un PDF avec du texte.')).toBeVisible();
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(0);
  await capturer(page, '12b.9-scan');
});

test('12b.6 un seul cadre par chiffre : deux comptes au même solde, chacun n\'entoure que SA ligne (jamais deux cadres pour le même chiffre)', async ({ page }) => {
  const meme = () => balance('28/02/2026', [['700000', 'Produit 1', 3000 * E, 200 * E], ['700001', 'Produit 2', 3000 * E, 200 * E]]);
  await ouvrir(page, { preparer: async (faux) => { await faux.depose('balance', 'balance-janvier.pdf', JANVIER(), 1); await faux.depose('balance', 'balance-fevrier.pdf', meme(), 2); } });
  await caseDe(page, 'Produit 1', 2).locator('[data-action="ouvrir-origine"]').dispatchEvent('click');   // le nombre négatif déborde sur la colonne voisine : un vrai clic de souris tomberait sur la cellule d'à côté
  await attendreCanvas(page);
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(2);
  const [a] = await mesures(page);
  await caseDe(page, 'Produit 2', 2).locator('[data-action="ouvrir-origine"]').dispatchEvent('click');   // le nombre négatif déborde sur la colonne voisine : un vrai clic de souris tomberait sur la cellule d'à côté
  await expect(panneauDe(page).locator('.pdf-repere')).toHaveCount(2);
  await expect.poll(async () => (await mesures(page))[0].reperes[0].y).toBeGreaterThan(a.reperes[0].y);   // la ligne du second compte est plus bas : ce n'est pas le même cadre
  await capturer(page, '12b.6-un-seul-cadre');
});

test('12b.2 balance Excel : rien ne change (tableau des comptes, ligne éclairée, aucun cadre, aucune bulle)', async ({ page }) => {
  const { balance: xlsx, HAUT } = await import('../_previsionnel-balance.js');
  await ouvrir(page, { preparer: async (faux) => {
    await faux.depose('balance', 'balance-janvier.xlsx', xlsx({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]] }), 1);
    await faux.depose('balance', 'balance-fevrier.xlsx', xlsx({ haut: HAUT('01/01/2026', '28/02/2026'), lignes: [[601000, 'Achats 1', 3400 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E]] }), 2);
  } });
  await caseDe(page, 'Produit 1', 2).locator('[data-action="ouvrir-origine"]').click();
  const panneau = panneauDe(page);
  await expect(panneau.locator('[data-role="balance-comptes"] tr.previsionnel-eclairee')).toContainText('700000');
  await expect(panneau.locator('[data-role="panneau-phrase"]')).toContainText('950 € = 8 850 € (fin février, surligné) − 7 900 € (fin janvier)');
  await expect(panneau.locator('.pdf-repere, [data-role="reperage-info"]')).toHaveCount(0);
});

// Modifié par la décision du 22/12/2026 (A9, D12 : « surligneur léger pour tous les cadres, partout, Prévisionnel compris »).
test('12b.16 cohérence : le bulletin et la balance utilisent le même cadre (même classe, surligneur léger : jaune pâle, contour doré), lisible en mode clair et sombre', async ({ page }) => {
  await ouvrir(page, { preparer: deposerBalances });
  await caseDe(page, 'Produit 1', 2).locator('[data-action="ouvrir-origine"]').click();
  await attendreCanvas(page);
  await expect(panneauDe(page).locator('.pdf-repere').first()).toBeVisible();
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const s = await panneauDe(page).locator('.pdf-repere').first().evaluate((e) => { const c = getComputedStyle(e); return { fond: c.backgroundColor, trait: c.borderTopColor, largeur: c.borderTopWidth }; });
    expect(s).toEqual({ fond: 'rgba(255, 214, 0, 0.25)', trait: 'rgb(200, 162, 0)', largeur: '1px' });   // A9 (22/12/2026, D12) : le surligneur léger, partout
  }
  // A9 (V12) : capture en clair pour la recette, seulement si CAPTURES_VISIONNEUSE donne un dossier (jamais écrite dans le dépôt).
  if (process.env.CAPTURES_VISIONNEUSE) {
    mkdirSync(process.env.CAPTURES_VISIONNEUSE, { recursive: true });
    await page.screenshot({ path: `${process.env.CAPTURES_VISIONNEUSE}/V12-previsionnel-clair.png`, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
});
