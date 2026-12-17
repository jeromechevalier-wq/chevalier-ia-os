// Spec 10, PR 10c (16/12/2026) : le geste « ✕ Rejeter » d'une facture dans les tests du navigateur : un seul code pour tous les fichiers (fenêtre « Rejeter la facture »).
// `motif` : fraude | erreur | pas_une_facture | doublon ; `phrase` : l'explication (vide : rien n'est écrit). Données inventées (dépôt public).
import { expect } from './outils.js';

/** Clique « ✕ Rejeter » dans `zone` (la fiche, ou son cadre « Ta décision »), coche le motif, écrit la phrase et clique « Rejeter la facture ». Rend la fenêtre (elle reste ouverte si la porte refuse). */
export async function rejeter(page, { zone = page, motif = 'erreur', phrase = 'Facture rejetée pour le test.', valider = true } = {}) {
  await zone.locator('[data-action="rejeter"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Rejeter la facture');
  await fenetre.locator(`input[data-motif="${motif}"]`).check();
  if (phrase) await fenetre.locator('[data-champ="phrase-rejet"]').fill(phrase);
  if (valider) await fenetre.getByRole('button', { name: 'Rejeter la facture' }).click();
  return fenetre;
}
