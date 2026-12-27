// L'aléa du canal d'écoute de l'émulateur (voir ERREUR_ECOUTE_OUVERTURE dans outils.js), provoqué exprès : sans l'exception, le contrôle « aucune erreur dans la console » (C20) fait échouer ce parcours.
import { test, expect, connecter, ERREUR_ECOUTE_OUVERTURE } from './outils.js';

test('le premier canal d’écoute refusé (400) : le SDK le rouvre, la page marche, C20 ne le compte pas', async ({ page, erreursConsole }) => {
  let refus = 0;
  await page.route(/\/Listen\/channel\?.*&RID=rpc&.*&AID=0&CI=0&/, async (route) => {
    if (refus) return route.fallback();
    refus += 1;
    const origine = await route.request().headerValue('origin');
    return route.fulfill({ status: 400, headers: { 'Access-Control-Allow-Origin': origine ?? '*', 'Access-Control-Allow-Credentials': 'true' } });
  });
  await connecter(page);
  await expect.poll(() => erreursConsole.filter((m) => ERREUR_ECOUTE_OUVERTURE.test(m)).length).toBe(1);
  expect(refus).toBe(1);
});

// Vérifie le motif étroit ERREUR_ECOUTE_OUVERTURE seul. Le contrôle complet excepte aussi Write et les lectures suivantes d'une session (SID) : voir tests/console-emulateur.test.js.
test('les autres erreurs 400 restent signalées', () => {
  const erreur = (chemin) => `Failed to load resource: the server responded with a status of 400 (Bad Request) (http://127.0.0.1:8080/google.firestore.v1.Firestore/${chemin})`;
  const ouverture = 'VER=8&database=projects%2Fx%2Fdatabases%2F(default)&RID=rpc&SID=abc&AID=0&CI=0&TYPE=xmlhttp';
  expect(ERREUR_ECOUTE_OUVERTURE.test(erreur(`Listen/channel?${ouverture}`))).toBe(true);
  for (const chemin of [`Write/channel?${ouverture}`, 'Listen/channel?VER=8&database=projects%2Fx%2Fdatabases%2F(default)&RID=rpc&SID=abc&AID=5&CI=0&TYPE=xmlhttp', 'Listen/channel?VER=8&database=projects%2Fx%2Fdatabases%2F(default)&SID=abc&RID=12&AID=0&zx=1']) {
    expect(ERREUR_ECOUTE_OUVERTURE.test(erreur(chemin))).toBe(false);
  }
  expect(ERREUR_ECOUTE_OUVERTURE.test(erreur(`Listen/channel?${ouverture}`).replace('400 (Bad Request)', '403 (Forbidden)'))).toBe(false);
});
