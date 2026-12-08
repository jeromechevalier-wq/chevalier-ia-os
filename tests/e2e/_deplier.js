// « Tous les articles » est un tableau à déplier : les parcours qui lisent les lignes d'articles fournisseurs ouvrent d'abord les articles internes (le choix est gardé par l'écran).
export async function deplierTout(page) {
  await page.locator('.page-rapprochements .tableau-arbre, .page-rapprochements [data-etat="vide"], .page-rapprochements [data-etat="erreur"], .page-rapprochements [data-role="achats-etat"]').first().waitFor();
  const fermes = page.locator('.tableau-arbre [data-deplier][aria-expanded="false"]');
  while (await fermes.count() > 0) await fermes.first().click();
}
