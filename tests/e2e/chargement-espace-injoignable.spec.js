// La page d'un client vient à la demande (`import()` de js/os/espace.js par js/main.js) : si ce fichier n'arrive pas (réseau coupé au mauvais moment),
// jamais un rond qui tourne sans fin, mais le même message et « Réessayer » que pour un module (critère C6 du chargement).
import { test, expect, URL_APP } from './outils.js';

const MESSAGE = 'Impossible de charger cette partie de l’application.';
const CAS = [
  { nom: 'page d’un client', adresse: `${URL_APP}#/espace/studio`, apres: (page) => page.getByRole('heading', { name: 'Espace indisponible' }) }, // aucune fiche « studio » ici
  { nom: 'plateforme sans nom d’espace', adresse: `${URL_APP}&sansComptes=1#/crm/accueil`, apres: (page) => page.getByRole('heading', { name: 'Espace indisponible' }) },
];

for (const cas of CAS) {
  test(`${cas.nom} : fichier injoignable = message et « Réessayer », puis la page s’affiche quand il revient`, async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'js/os/espace.js est bloqué exprès' });
    let bloque = true;
    await page.route('**/js/os/espace.js', (route) => (bloque ? route.abort('failed') : route.continue()));
    await page.goto(cas.adresse);
    const echec = page.locator('[data-role="echec-montage"]');
    await expect(echec).toBeVisible();
    await expect(echec.locator('p')).toHaveText(MESSAGE);
    await expect(page.locator('#app > .chargement')).toHaveCount(0);
    bloque = false;
    await echec.getByRole('button', { name: 'Réessayer' }).click();
    await expect(cas.apres(page)).toBeVisible();
    await expect(echec).toHaveCount(0);
  });
}
