// Lecteur de PDF commun (factures, Courrier, Prévisionnel) : un scan de photocopieur (image CCITT, sans texte) s'affiche, il ne reste plus une page blanche (PS.1) ;
// un PDF texte ordinaire s'affiche toujours (PS.2). PDF INVENTÉS (tests/_pdf-essai.js), faux réseau ; le décodeur vient de assets/vendor/pdfjs/wasm/.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier } from './_courrier-faux.js';
import { pdf, pdfScanCcitt } from '../_pdf-essai.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier-pdf-scan/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const apercu = (page) => page.locator('[data-role="apercu-piece"]');

async function ouvrirAvec(page, octets) {
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['courrier', 'achatsfactures'] } });
  await poserFauxCourrier(page);
  // Posée après le faux courrier : cette route passe avant la sienne (le PDF servi est celui du test).
  await page.route('**/storage/v1/object/sign/**', (r) => r.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(octets) }));
  await connecter(page, JEROME, { route: 'courrier/tri/p1' });
  await expect(apercu(page).locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
}

/** Part des pixels du canvas de la page 1 plus foncés que `seuil` (somme R+V+B ; 0 = page blanche). */
const partFoncee = (page, seuil = 384) => apercu(page).locator('canvas.pdf-page').first().evaluate((c, s) => {
  if (!c.width || !c.height) return 0;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let foncés = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] < s) foncés += 1;
  return foncés / (d.length / 4);
}, seuil);

test('PS.1 un scan de photocopieur (image CCITT, aucun texte) s’affiche : la page n’est plus blanche', async ({ page }) => {
  const wasm = [];
  page.on('response', (r) => { if (r.url().endsWith('/assets/vendor/pdfjs/wasm/jbig2.wasm')) wasm.push(r.status()); });
  await ouvrirAvec(page, pdfScanCcitt());
  await expect(apercu(page).locator('[data-role="numero-page"]')).toHaveText('Page 1 sur 1');
  // Le dessin inventé a un cadre, un pavé, deux lignes de texte et 8 traits noirs : de l'encre, mais pas une page noire (couleurs inversées).
  await expect.poll(() => partFoncee(page), { timeout: 15000 }).toBeGreaterThan(0.05);
  expect(await partFoncee(page)).toBeLessThan(0.5);
  expect(wasm).toEqual([200]);
  await page.screenshot({ path: `${DOSSIER}PS1-scan-ccitt-affiche.png`, fullPage: true, animations: 'disabled' });
});

test('PS.2 un PDF texte ordinaire s’affiche toujours', async ({ page }) => {
  await ouvrirAvec(page, pdf({ rangees: [['FACTURE FA-2026-0042', 'Fournisseur Exemple SARL', 'Tube cuivre 16 mm | 10 | 6,00 | 60,00', 'Total TTC | 120,00']] }));
  // Petit texte lissé (6 points) : on compte les pixels qui ne sont pas blancs, pas seulement les noirs.
  await expect.poll(() => partFoncee(page, 600), { timeout: 15000 }).toBeGreaterThan(0.0002);
  await page.screenshot({ path: `${DOSSIER}PS2-pdf-texte-affiche.png`, fullPage: true, animations: 'disabled' });
});
