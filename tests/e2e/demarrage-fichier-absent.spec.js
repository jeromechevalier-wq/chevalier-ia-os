// Un fichier du démarrage qui n'arrive pas (réseau coupé au mauvais moment) : jamais une page vide, mais le même message et « Réessayer » que pour un module.
import { test, expect, URL_APP } from './outils.js';

const MESSAGE = 'Impossible de charger cette partie de l’application.'; // le même que celui d’un module (js/os/montage.js)

const CAS = [
  { nom: 'le fichier principal', motif: '**/js/main.js' },
  { nom: 'un fichier importé au démarrage', motif: '**/js/os/ui.js' },
];

for (const cas of CAS) {
  test(`${cas.nom} injoignable : message et « Réessayer », puis l’appli démarre quand il revient`, async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: `${cas.motif} est bloqué exprès` });
    let bloque = true;
    await page.route(cas.motif, (route) => (bloque ? route.abort('failed') : route.continue()));
    await page.goto(`${URL_APP}#/crm/accueil`);
    const echec = page.locator('[data-role="echec-montage"]');
    await expect(echec).toBeVisible();
    await expect(echec.locator('p')).toHaveText(MESSAGE);
    bloque = false;
    await echec.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
    await expect(echec).toHaveCount(0);
  });
}
