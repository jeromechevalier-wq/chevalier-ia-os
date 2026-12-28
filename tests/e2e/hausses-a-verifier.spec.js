// Migration 229 (26/12/2026) : une hausse « à vérifier » (libellés sans rapport) sur « Prix en hausse » : pastille orange au lieu du pourcentage, les deux libellés, les deux factures,
// pas de surcoût, et elle n'est pas comptée. Faux réseau : _faux-reseau-hausses-vues.js. Données inventées (dépôt public).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/hausses-a-verifier/', import.meta.url));

test('229-6 « À vérifier » avec les deux libellés et les deux factures, sans pourcentage ni euros, hors du compte', async ({ page }) => {
  const modes = modesDeLaPageAVues();
  modes.hausses = modes.hausses.map((h) => (h.article_fournisseur_id === 'art-rond-negoce' ? { ...h, variation_pct: 3397.9 } : h));
  modes.c8 = { ...modes.c8, aTraiter: [{ article_fournisseur_id: 'art-rond' }] };
  modes.tables = { v_hausses_a_verifier: [{ article_fournisseur_id: 'art-rond-negoce', libelle_avant: 'Camion benne diesel', libelle_dernier: 'Remise en état après casse', facture_avant_id: 'fa-avant', facture_dernier_id: 'fa-dernier' }] };
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, modes);
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/tableauachats/prix-en-hausse'; });
  const prix = page.locator('.ta-grille[data-onglet="prix"]');
  // La hausse à vérifier reste dans la liste, mais n'est pas comptée.
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('1 article fournisseur');
  await prix.locator('[data-deplier="ref:ref-rond"]').click();   // le triangle : les articles fournisseurs en sous-lignes
  const ligne = prix.locator('tr[data-article="art-rond-negoce"]');
  await expect(ligne.locator('[data-role="a-verifier"]')).toHaveText('! À vérifier');
  await expect(ligne.locator('[data-role="a-verifier-detail"]')).toContainText('avant « Camion benne diesel » · dernier « Remise en état après casse »');
  await expect(ligne.locator('[data-role="facture-avant"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fa-avant/);
  await expect(ligne.locator('[data-role="facture-dernier"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fa-dernier/);
  await expect(ligne).not.toContainText('397');
  await page.mouse.move(900, 5);
  await page.screenshot({ path: `${DOSSIER}229-6-liste.png`, animations: 'disabled' });
});
