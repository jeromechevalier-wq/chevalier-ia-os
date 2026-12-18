// Fiche fournisseur : le bloc « Factures de ce fournisseur (N) » sous « Payé en trop, mois par mois » (demande du propriétaire, 07/12/2026). Un test par point (1 à 6).
// Faux réseau : _faux-reseau-factures-onglets.js (noms inventés). Ordinateur seulement. Captures dans CAPTURES_DOSSIER s'il est donné (jamais commitées).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, SIREN_PP, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.CAPTURES_DOSSIER;
const capture = async (page, nom) => { if (DOSSIER) await page.screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' }); };

async function demarrer(page, { prevoir = null, argument = null, largeur = 1280, hauteur = 800 } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  if (prevoir) await page.addInitScript(prevoir, argument);
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1' });
  await expect(bloc(page)).toHaveAttribute('data-etat', /ok|echec/);
}
const bloc = (page) => page.locator('section[data-role="factures-fournisseur"]');
const lignes = (page) => bloc(page).locator('tbody tr');
/** n factures de plus pour le fournisseur, datées de janvier 2027 (les plus récentes). */
const ajouter = ({ siren, n }) => {
  const modele = window.__faux.factures.find((f) => f.id === 'h9');
  for (let i = 1; i <= n; i += 1) window.__faux.factures.push({ ...modele, id: `p${i}`, numero: `P-${String(i).padStart(2, '0')}`, fournisseur_siren: siren, date_facture: `2027-01-${String(i).padStart(2, '0')}` });
};

test('1 le bloc est sous « Payé en trop, mois par mois » (une colonne, NG2), bloc repliable ouvert par défaut ; « Détails » reste inchangé', async ({ page }) => {
  await demarrer(page);
  await expect(bloc(page)).toHaveClass(/bloc-repliable/);
  await expect(bloc(page)).toHaveAttribute('data-ouvert', '1');
  const roles = await page.locator('.ff-colonne > section').evaluateAll((s) => s.map((x) => x.dataset.role));
  expect(roles.indexOf('factures-fournisseur')).toBe(roles.indexOf('surcout-fiche') + 1);
  const details = page.locator('section[data-role="fiche-bloc-details"]');
  await expect(details).toContainText('Nombre de factures');
  await expect(details).toContainText('Dernière facture');
});

test('2 colonnes Date, Numéro, Total TTC, État ; mêmes mots et pastilles que la liste ; plus récentes d’abord', async ({ page }) => {
  await demarrer(page, { prevoir: ajouter, argument: { siren: SIREN_PP, n: 2 } });
  await expect(bloc(page).locator('thead th')).toHaveText(['Date', 'Numéro', 'Total TTC', 'État']);
  await expect(lignes(page).nth(0).locator('[data-role="numero"]')).toHaveText('P-02');
  await expect(lignes(page).nth(1).locator('[data-role="numero"]')).toHaveText('P-01');
  await expect(bloc(page).locator('tr[data-facture="a1"] .badge')).toHaveText('À valider');
  await expect(bloc(page).locator('tr[data-facture="a1"] .badge')).toHaveClass(/badge-attention/);
  await expect(bloc(page).locator('tr[data-facture="h9"] .badge')).toHaveText('Acceptée');
  await capture(page, '1-bloc-1280');
});

test('3 dix factures visibles, puis « Voir toutes (N) » déplie le reste', async ({ page }) => {
  await demarrer(page, { prevoir: ajouter, argument: { siren: SIREN_PP, n: 12 } });
  await expect(lignes(page)).toHaveCount(10);
  const total = Number((await bloc(page).locator('.bloc-repliable-titre-texte').textContent()).match(/\((\d+)\)/)[1]);
  expect(total).toBeGreaterThan(12);
  await bloc(page).getByRole('button', { name: `Voir toutes (${total})` }).click();
  await expect(lignes(page)).toHaveCount(total);
  await expect(bloc(page).locator('[data-action="voir-toutes-factures"]')).toHaveCount(0);
});

test('4 un clic sur la ligne ouvre la facture en sous-onglet, à côté de « Fiche fournisseur »', async ({ page }) => {
  await demarrer(page);
  await bloc(page).locator('tr[data-facture="a1"] [data-role="numero"]').click();
  await expect(page).toHaveURL(/#\/achatsfactures\/fournisseur\/fo1\/a1$/);
  await expect(page.getByText('Fiche fournisseur', { exact: true }).first()).toBeVisible();
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await capture(page, '2-facture-en-sous-onglet');
});

test('5 cas vide, et les archivées restent à part comme dans la liste', async ({ page }) => {
  await demarrer(page, { prevoir: () => { for (const f of window.__faux.factures) if (f.fournisseur_siren === window.__faux.fournisseurs[0].siren) f.archivee_le = '2026-11-25T08:00:00Z'; } });
  await expect(bloc(page).locator('[data-role="aucune-facture"]')).toHaveText('Aucune facture de ce fournisseur.');
  await expect(bloc(page).locator('.bloc-repliable-titre-texte')).toHaveText('Factures de ce fournisseur (0)');
  await expect(bloc(page).locator('[data-role="factures-archivees"]')).toContainText('archivées');
});

test('5b erreur de lecture : message et « Réessayer » ; montant manquant : « – » et ⓘ', async ({ page }) => {
  await demarrer(page, { prevoir: () => {
    Object.assign(window.__faux.factures.find((f) => f.id === 'a1'), { montant_ttc: null });
    // La lecture de la liste (celle qui lit `chantier_id`) échoue tant que le test ne la rétablit pas.
    window.__panneListe = true;
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = (url, init) => (window.__panneListe && String(url).includes('/rest/v1/factures') && String(url).includes('type_document')
      ? Promise.resolve(new Response('{"message":"panne"}', { status: 500, headers: { 'Content-Type': 'application/json' } })) : f(url, init));
  } });
  await expect(bloc(page).locator('[data-role="factures-illisibles"]')).toContainText('n’ont pas pu être lues');
  await page.evaluate(() => { window.__panneListe = false; });
  await bloc(page).getByRole('button', { name: 'Réessayer' }).click();
  const montant = bloc(page).locator('tr[data-facture="a1"] [data-role="montant"]');
  await expect(montant).toContainText('–');
  await expect(montant.locator('button')).toHaveCount(1);
});

for (const [largeur, hauteur] of [[1000, 700], [1280, 800]]) {
  test(`6 aucune colonne coupée à ${largeur}x${hauteur}`, async ({ page }) => {
    await demarrer(page, { largeur, hauteur });
    const zone = bloc(page).locator('.zone-tableau');
    await zone.scrollIntoViewIfNeeded();
    expect(await zone.evaluate((z) => z.scrollWidth - z.clientWidth)).toBeLessThanOrEqual(1);
    const cadre = await bloc(page).boundingBox();
    const etat = await bloc(page).locator('thead th').last().boundingBox();
    expect(etat.x + etat.width).toBeLessThanOrEqual(Math.min(cadre.x + cadre.width, largeur) + 1);
    if (largeur === 1000) await capture(page, '3-bloc-1000');
  });
}
