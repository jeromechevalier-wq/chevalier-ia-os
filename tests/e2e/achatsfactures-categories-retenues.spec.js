// Réglages › Achats › « Catégories retenues » (190, 24/12/2026). MC-R1 et MC-R2. Données INVENTÉES (dépôt public). Captures (claires et sombres) seulement si CAPTURES_MC est donné (jamais commitées).
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, attendreCalme } from './outils.js';
import { FICHE } from './_faux-base-articles.js';
import { poserFauxCategories } from './_faux-categories.js';

const DOSSIER = process.env.CAPTURES_MC;
const lien = (i, plus) => ({ id: `0000000${i}-0000-4000-8000-0000000000ca`, fournisseur_id: 'aaaaaaaa-0000-4000-8000-00000000000f', fournisseur_nom: 'Fournisseur A', code: `R-${i}`, categorie: 'materiaux', mode_ia: 'manuel', valides: 3, autres: 0, cree_le: '2026-12-24T09:30:00Z', ...plus });
const RETENUES = () => [lien(1, { designation: 'Sac de mortier 25 kg', mode_ia: 'auto' }), lien(2, { designation: 'Disque à tronçonner 125 mm, lot de 10', categorie: 'outils', autres: 3 }),
  lien(3, { designation: 'Bande adhésive', code: null, fournisseur_nom: 'Fournisseur B', fournisseur_id: 'bbbbbbbb-0000-4000-8000-00000000000f', categorie: 'fournitures', valides: 0 })];

async function ouvrir(page, plus = {}, { absente = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  if (!absente) await page.addInitScript(poserFauxCategories, { retenues: RETENUES(), ...plus });
  await page.addInitScript(() => {
    window.__appels = [];
    const rep = (corps, statut = 200) => { const n = Array.isArray(corps) ? corps.length : 1; return new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, n - 1)}/${n}` } }); };
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, fetchImpl: async (url, init = {}) => {
      const u = new URL(url); const corps = init.body ? JSON.parse(init.body) : null;
      const r = window.__fauxCategories?.(u, corps);
      if (r) { window.__appels.push({ chemin: u.pathname, corps }); return rep(r.corps, r.statut); }
      if (/comptes|categories/.test(u.pathname)) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      return u.pathname.startsWith('/action/') ? rep({ message: 'inconnu' }, 404) : rep([]);
    } };
  });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const carte = (page) => page.locator('#reglages-categories-retenues');
const rangs = (page) => carte(page).locator('[data-role="lien-categorie"]');
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
async function capturer(page, nom, cible) {
  if (!DOSSIER) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await attendreCalme(page, 200, 2000);
    await cible.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('MC-R1 la carte : ses colonnes, l’étoile, orange dès trois autres choix, la recherche', async ({ page }) => {
  await ouvrir(page);
  await expect(rangs(page)).toHaveCount(3);
  await expect(carte(page)).toContainText('Appris de tes choix. Le dernier choix remplace le précédent.');
  expect(await carte(page).locator('thead th').allTextContents()).toEqual(['Fournisseur', 'Code', 'Article', 'Catégorie', 'Validé', 'Autre choix', 'Supprimer']);
  await expect(rangs(page).nth(0)).toContainText('Matériaux');
  await expect(rangs(page).nth(1)).toHaveClass(/lien-contredit/);
  await expect(rangs(page).nth(0)).not.toHaveClass(/lien-contredit/);
  await capturer(page, '8-categories-retenues', carte(page));
  await carte(page).locator('[data-role="chercher-categories"]').fill('outils');
  await expect(rangs(page)).toHaveCount(1);
  await expect(rangs(page)).toContainText('Disque à tronçonner');
  await carte(page).locator('[data-role="chercher-categories"]').fill('zzz');
  await expect(carte(page)).toContainText('Aucun article trouvé.');
});
test('MC-R1b l’étoile se règle ici, deux fois de suite, avec le réglage vu', async ({ page }) => {
  await ouvrir(page);
  for (const [mode, aspect] of [['manuel', 'pointilles'], ['sans_ia', 'grise']]) {
    await rangs(page).nth(0).locator('[data-role="etoile-ia"]').click();
    await page.locator(`[data-role="choix-etoile"][data-mode="${mode}"]`).click();
    await expect(rangs(page).nth(0).locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', aspect);
  }
  expect(await appels(page, '/action/regler_mode_categorie')).toEqual([{ id: RETENUES()[0].id, mode: 'manuel', mode_vu: 'auto' }, { id: RETENUES()[0].id, mode: 'sans_ia', mode_vu: 'manuel' }]);
});

test('MC-R2 « Supprimer » : sa phrase, puis la rangée disparaît ; un refus : elle reste et la phrase s’affiche', async ({ page }) => {
  await ouvrir(page);
  await rangs(page).nth(2).locator('[data-action="supprimer-lien-categorie"]').click();
  const dialogue = page.getByRole('dialog');
  await expect(dialogue).toContainText('Cette catégorie ne sera plus suggérée pour cet article. Les factures déjà rangées ne changent pas. Le prochain choix sera retenu de nouveau.');
  if (DOSSIER) await capturer(page, '9-supprimer', page);
  await dialogue.getByRole('button', { name: 'Supprimer' }).click();
  await expect(rangs(page)).toHaveCount(2);
  expect(await appels(page, '/action/supprimer_lien_categorie')).toEqual([{ id: RETENUES()[2].id }]);
  await page.evaluate(() => { window.__categories.refus = { code: 'nom_introuvable', message: 'Ce lien n’est plus retenu. Recharge la page.' }; });
  await rangs(page).nth(0).locator('[data-action="supprimer-lien-categorie"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(carte(page).locator('[data-role="categories-erreur"]')).toHaveText('Ce lien n’est plus retenu. Recharge la page.');
  await expect(rangs(page)).toHaveCount(2);
});
test('MC-R2b rien de retenu : une phrase', async ({ page }) => {
  await ouvrir(page, { retenues: [] });
  await expect(carte(page).locator('[data-role="categories-vide"]')).toBeVisible();
});
test('MC-R2c base sans la migration : pas de carte, sans erreur', async ({ page }) => {
  await ouvrir(page, {}, { absente: true });
  await expect(carte(page)).toHaveCount(0);
});
