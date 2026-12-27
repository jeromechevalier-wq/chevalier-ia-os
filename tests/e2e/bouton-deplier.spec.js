// La brique « Déplier ▾ / Replier ▴ » (js/os/bouton-deplier.js, décision du propriétaire du 27/12/2026) : le même bouton partout. BD-1 : mots, flèche, `aria-expanded`, nom lu « Déplier : <quoi> »,
// 84 px ouvert ou fermé, une seule ligne de texte. BD-2 : la liste des articles. (L’étape « Bons de livraison » : achatsfactures-bl-lignes, qui a ses BL simulés.) Aucun réseau réel, données inventées (dépôt public). Ordinateur seulement.
import { test, expect, attendreCalme } from './outils.js';
import { ouvrirFiche, ouvrirEtape, ronds, etape } from './_faux-affectation.js';
import { COMPTES, MATIERES } from './_faux-comptes.js';
import { verifierBoutonDeplier } from './_bouton-deplier.js';
import { connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';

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

async function ouvrirArticles(page) {
  await page.setViewportSize({ width: 1180, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables: DONNEES() });
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  await expect(page.locator('.tableau-arbre')).toBeVisible();
}
const capturerListe = async (page, nom) => { if (DOSSIER) { await attendreCalme(page, 300, 4000); await page.locator('.page-rapprochements').screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' }); } };
const gauche = async (l) => Math.round((await l.boundingBox()).x);

test('BD-1 BD-2 liste des articles : le même bouton ; clic et clavier déplient et replient, le focus reste ; les noms restent alignés ; cocher l’article interne ne change pas', async ({ page }) => {
  await ouvrirArticles(page);
  const bouton = page.locator('[data-deplier="r1"]');
  const nom = await page.locator('tr[data-association="r1"]').getAttribute('aria-label').then((t) => t.replace('Ouvrir l’article interne : ', ''));
  await verifierBoutonDeplier(bouton, false, nom);
  const nomGroupe = page.locator('tr[data-association="r1"] .cellule-nom');
  const nomSimple = page.locator('.tableau-arbre tr[data-article]:not([data-parent]) .cellule-nom').first();
  await expect(nomSimple).toBeVisible();
  expect(await gauche(nomSimple)).toBe(await gauche(nomGroupe));
  await capturerListe(page, 'articles-replie');
  await bouton.click();
  await verifierBoutonDeplier(bouton, true, nom);
  await expect(bouton).toBeFocused();
  await expect(page.locator('tr[data-parent="r1"]')).toHaveCount(2);
  await capturerListe(page, 'articles-deplie');
  await page.keyboard.press('Enter');
  await verifierBoutonDeplier(bouton, false, nom);
  await expect(bouton).toBeFocused();
  await expect(page.locator('tr[data-parent="r1"]')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.locator('tr[data-parent="r1"]')).toHaveCount(2);
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await page.locator('tr[data-association="r1"] input[type=checkbox]').check();
  await expect(page.locator('.baa-texte')).toContainText('2 articles cochés');
  await expect(page.locator('tr[data-parent="r1"] input[type=checkbox]:checked')).toHaveCount(2);
});
