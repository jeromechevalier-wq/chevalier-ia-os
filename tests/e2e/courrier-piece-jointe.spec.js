// Courrier, écran de tri : la pièce jointe affichée sous les deux cadres (PJ1 à PJ3) et le corps de l'e-mail long dans un cadre qui défile (PJ4). Données inventées, faux réseau.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, base, bleu } from './_courrier-faux.js';
import { pdf } from '../_pdf-essai.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: true, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' };
// Un PNG d'un pixel.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const une = (x) => [base('pj', 'mj', { ...bleu, objet: 'Pièce à voir', recu_le: '2026-12-02T08:00:00Z', ...x })];

async function ouvrir(page, id, options = {}, avant = null) {
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['courrier', 'achatsfactures'] } });
  await poserFauxCourrier(page, options);
  if (avant) await avant();
  await connecter(page, JEROME, { route: `courrier/tri/${id}` });
  await expect(page.locator('[data-role="de-proposition"]')).toBeVisible();
}
const apercu = (page) => page.locator('[data-role="apercu-piece"]');

test('PJ1 la pièce PDF s’affiche dès l’arrivée, sous les deux cadres, sur toute la largeur, avec le lecteur des factures (zoom, nouvel onglet)', async ({ page }) => {
  await ouvrir(page, 'p1');
  await expect(apercu(page).locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  await expect(apercu(page).getByRole('link', { name: 'Ouvrir le PDF dans un nouvel onglet' })).toHaveAttribute('href', /object\/sign\/courrier\/fichier\?token=/);
  await apercu(page).locator('[data-action="zoom-plus"]').click();
  await expect(apercu(page).locator('[data-action="zoom-100"]')).toHaveText('125 %');
  await apercu(page).locator('[data-action="zoom-100"]').click();
  const grille = await page.locator('[data-role="de-grille"]').boundingBox();
  const zone = await apercu(page).boundingBox();
  expect(zone.y).toBeGreaterThanOrEqual(grille.y + grille.height);
  expect(Math.abs(zone.width - grille.width)).toBeLessThanOrEqual(2);
  await capturer(page, 'PJ1-piece-sous-les-cadres');
});

test('PJ2 deux pièces : la pièce affichée est celle du cadre de décision ; un clic sur l’autre nom l’affiche à la place', async ({ page }) => {
  await ouvrir(page, 'p2');
  await expect(apercu(page).locator('[data-role="apercu-titre"]')).toHaveText('FA-2026-120.pdf (pièce 1 sur 2 de cet e-mail)');
  await page.locator('[data-action="voir-piece"]').click();
  await expect(page).toHaveURL(/courrier\/tri\/p3$/);
  await expect(apercu(page).locator('[data-role="apercu-titre"]')).toHaveText('BL4530.pdf (pièce 2 sur 2 de cet e-mail)');
  await expect(page.locator('[data-role="de-nom"]')).toContainText('BL4530.pdf');
  await expect(apercu(page)).toHaveCount(1);
  await expect(page.locator('[data-action="voir-piece"]')).toHaveText('FA-2026-120.pdf');
});

test('PJ3 une image s’affiche dans la page', async ({ page }) => {
  await ouvrir(page, 'pj', { pieces: une({ nom_fichier: 'photo.png', type_mime: 'image/png' }) },
    () => page.route('**/storage/v1/object/sign/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG })));
  const image = apercu(page).locator('img');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((i) => i.naturalWidth)).toBe(1);
  await expect(apercu(page).locator('[data-action="ouvrir-piece"]')).toHaveText('Ouvrir l’image dans un nouvel onglet');
});

test('PJ3 un tableur ou une page HTML ne sont jamais lus dans la page : un message court et « Télécharger la pièce »', async ({ page }) => {
  await ouvrir(page, 'pj', { pieces: une({ nom_fichier: 'releve.html', type_mime: 'text/html' }) });
  await expect(apercu(page).locator('[data-role="apercu-message"]')).toContainText('ne s’affiche pas ici');
  await expect(apercu(page).locator('[data-action="ouvrir-piece"]')).toHaveText('Télécharger la pièce');
  await expect(apercu(page).locator('iframe, object, embed, img, canvas')).toHaveCount(0);
});

test('PJ3 PDF illisible : le message dit pourquoi, avec le lien d’ouverture', async ({ page }) => {
  test.info().annotations.push(ATTENDUES);
  await ouvrir(page, 'p1', { pdfIllisible: true });
  await expect(apercu(page).locator('[data-etat="pdf-indisponible"]')).toContainText('Le PDF n’a pas pu être lu', { timeout: 15000 });
  await expect(apercu(page).getByRole('link', { name: 'Ouvrir le PDF dans un nouvel onglet' })).toBeVisible();
});

test('T58 PDF de plus de 10 Mo reçu par e-mail : la page dit la taille, la limite et quoi faire', async ({ page }, info) => {
  await ouvrir(page, 'pj', { pieces: une({ nom_fichier: 'facture-gros-scan.pdf', type_mime: 'application/pdf', taille_octets: 14680064, fichier_path: null, raison_non_gardee: 'trop_lourde' }) });
  await expect(apercu(page).locator('[data-role="apercu-message"]')).toHaveText('Ce PDF fait 14 Mo : c’est trop gros (maximum 10 Mo). Réduis-le ou scanne-le en moins haute qualité. Il n’a pas été enregistré.');
  await page.screenshot({ path: info.outputPath('T58-courrier.png') });
});

test('PJ3 pièce non enregistrée : la raison est dite ; e-mail sans pièce : aucune zone', async ({ page }) => {
  await ouvrir(page, 'p6');
  await expect(apercu(page).locator('[data-role="apercu-message"]')).toContainText('trop lourde');
  await expect(apercu(page).locator('[data-action="ouvrir-piece"]')).toHaveCount(0);
  await page.evaluate(() => Object.assign(window.__faux.pieces.find((p) => p.piece_id === 'p5'), { nom_fichier: null, fichier_path: null, type_mime: null }));
  await page.goto(page.url().replace(/tri\/[^/]+$/, 'tri/p5'));
  await expect(page.locator('[data-role="de-etiquette"], [data-role="de-sans-proposition"]')).toBeVisible();
  await expect(page.locator('[data-role="de-titre"]')).toContainText('Document');
  await expect(apercu(page)).toHaveCount(0);
});

test('PJ4 corps long (10 000 caractères, adresse sans espace) : cadre d’environ 8 lignes qui défile, « Tout afficher » puis « Réduire », rien ne déborde', async ({ page }) => {
  const adresse = `https://exemple-lien.test/${'a'.repeat(600)}`;
  const texte = `${adresse}\n${'Une phrase du message. '.repeat(500)}`.slice(0, 10000);
  await ouvrir(page, 'pj', { pieces: une({ nom_fichier: 'x.pdf', corps_texte: texte }) });
  const corps = page.locator('[data-role="corps"]');
  const bascule = page.locator('[data-action="corps-bascule"]');
  await expect(bascule).toHaveText('Tout afficher');
  const mesure = () => corps.evaluate((e) => ({ h: e.clientHeight, tout: e.scrollHeight, large: e.scrollWidth - e.clientWidth, ligne: parseFloat(getComputedStyle(e).lineHeight), page: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  const avant = await mesure();
  expect(avant.tout).toBeGreaterThan(avant.h);
  expect(avant.h / avant.ligne).toBeLessThan(10);
  expect(avant.large).toBeLessThanOrEqual(0);
  expect(avant.page).toBeLessThanOrEqual(0);
  await expect(corps.locator('a')).toHaveCount(0);
  await capturer(page, 'PJ4-corps-long-replie');
  await bascule.click();
  await expect(bascule).toHaveText('Réduire');
  const ouvert = await mesure();
  expect(ouvert.h).toBeGreaterThanOrEqual(ouvert.tout - 1);
  await bascule.click();
  await expect(bascule).toHaveText('Tout afficher');
  expect((await mesure()).h).toBe(avant.h);
});

test('PJ4 corps court : ni « Tout afficher » ni « Réduire »', async ({ page }) => {
  await ouvrir(page, 'p1');
  await expect(page.locator('[data-role="corps"]')).toBeVisible();
  await expect(page.locator('[data-action="corps-bascule"]')).toBeHidden();
});

test('PJ5 flèches sur la feuille : à 200 % elles ne changent pas de pièce ; à 100 % elles changent', async ({ page }) => {
  await ouvrir(page, 'p1');
  await expect(apercu(page).locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  for (let i = 0; i < 4; i += 1) await apercu(page).locator('[data-action="zoom-plus"]').click();
  await expect(apercu(page).locator('[data-action="zoom-100"]')).toHaveText('200 %');
  const feuille = apercu(page).locator('.pdf-defilement');
  await feuille.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/courrier\/tri\/p1$/);
  await apercu(page).locator('[data-action="zoom-100"]').click();
  await feuille.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/courrier\/tri\/p2$/);
});

test('PJ6 flèches dans le texte de l’e-mail : elles ne changent pas de pièce', async ({ page }) => {
  await ouvrir(page, 'p1');
  await page.locator('[data-role="corps"]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/courrier\/tri\/p1$/);
});

test('PJ7 le lien « nouvel onglet » est renouvelé à chaque échéance, pas une seule fois', async ({ page }) => {
  await page.clock.install();
  await ouvrir(page, 'p1');
  await expect(apercu(page).getByRole('link', { name: 'Ouvrir le PDF dans un nouvel onglet' })).toBeVisible({ timeout: 15000 });
  const demandes = () => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/storage/v1/object/sign/')).length);
  const depart = await demandes();
  for (const n of [1, 2]) {
    await page.clock.fastForward('08:00');
    await expect.poll(demandes).toBe(depart + n);
  }
});

for (const [width, height] of [[1280, 800], [1000, 700]]) {
  test(`PJ8 ${width}x${height} : cadre A4, page entière, « Page 1 sur 3 » et ‹ ›, rien de coupé`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await ouvrir(page, 'p1', {}, () => page.route('**/storage/v1/object/sign/**', (r) => r.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(pdf({ rangees: [1, 2, 3].map((n) => [`Pièce fictive, feuille ${n}`, 'Article inventé | 100,00', ...Array(60).fill('Ligne fictive | exemple')]) })) })));
    const numero = apercu(page).locator('[data-role="numero-page"]');
    await expect(numero).toHaveText('Page 1 sur 3', { timeout: 15000 });
    const feuille = apercu(page).locator('.pdf-defilement');
    const premiere = apercu(page).locator('canvas.pdf-page').first();
    await expect.poll(async () => {
      const c = await feuille.boundingBox(); const p = await premiere.boundingBox();
      return p.height > 300 && p.y >= c.y && p.y + p.height <= c.y + c.height + 1 && p.x >= c.x && p.x + p.width <= c.x + c.width + 1;
    }).toBe(true);
    const cadre = await feuille.boundingBox();
    expect(cadre.height).toBeLessThanOrEqual(height);
    expect(cadre.height / cadre.width).toBeGreaterThan(1.35);
    // Aucun bouton coupé, aucune barre de défilement horizontale.
    for (const b of await apercu(page).locator('.pdf-outils button, .pdf-outils a').all()) {
      const r = await b.boundingBox();
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await apercu(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    if (process.env.CAPTURES_A4) await page.screenshot({ path: `${process.env.CAPTURES_A4}/courrier-a4-${width}x${height}.png`, animations: 'disabled' });
    await apercu(page).locator('[data-action="page-suivante"]').click();
    await expect(numero).toHaveText('Page 2 sur 3');
    // Cadre en main : les flèches changent toujours de pièce, comme avant (même avec plusieurs pages).
    await feuille.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/courrier\/tri\/p2$/);
  });
}
