// La brique « Déplier ▾ / Replier ▴ » (js/os/bouton-deplier.js, décision du propriétaire du 27/12/2026) : le même bouton partout. BD-1 : mots, flèche, `aria-expanded`, nom lu « Déplier : <quoi> »,
// 84 px ouvert ou fermé, une seule ligne de texte. Aucun réseau réel, données inventées (dépôt public). Ordinateur seulement.
import { test, expect, attendreCalme } from './outils.js';
import { ouvrirFiche, ouvrirEtape, ronds, etape } from './_faux-affectation.js';
import { COMPTES, MATIERES } from './_faux-comptes.js';
import { verifierBoutonDeplier } from './_bouton-deplier.js';

const DOSSIER = process.env.CAPTURES_BD; // captures seulement si un dossier est donné (jamais commitées)
const comptes = (page) => page.locator('[data-bloc="etape-comptes"]');
const COMPTES_AF1 = { comptes: COMPTES, facture: { categorie: 'materiaux', habituel: MATIERES }, lignes: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, { categorie: 'materiaux' }])) };
async function capturer(page, nom) {
  if (!DOSSIER) return;
  await attendreCalme(page, 300, 4000);
  await page.locator('[data-gabarit="lignes"]').screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' });
}

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('BD-1 fiche facture : ligne d’un bon, « Autres lignes » et « Compte de la facture » rendent le bouton de la brique, ouvert comme fermé', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { agencesPosees: true, comptes: COMPTES_AF1 });
  await page.setViewportSize({ width: 1400, height: 900 });
  await ouvrirEtape(page);
  const bon = etape(page).locator('tr[data-bon="8812"] [data-role="detailler"]');
  await verifierBoutonDeplier(bon, false, 'BL 8812');
  await capturer(page, 'chantier-replie');
  const x = (await bon.boundingBox()).x;
  await bon.click();
  await verifierBoutonDeplier(bon, true, 'BL 8812');
  expect(Math.abs((await bon.boundingBox()).x - x)).toBeLessThan(1); // rien ne glisse
  await capturer(page, 'chantier-deplie');
  await ronds(page).locator('[data-rond="comptes"]').click();
  await expect(comptes(page)).toBeVisible();
  const compte = comptes(page).locator('[data-role="detailler"]');
  await verifierBoutonDeplier(compte, false, 'Compte de la facture');
  await capturer(page, 'comptes-replie');
  await compte.click();
  await verifierBoutonDeplier(compte, true, 'Compte de la facture');
  await capturer(page, 'comptes-deplie');
});
