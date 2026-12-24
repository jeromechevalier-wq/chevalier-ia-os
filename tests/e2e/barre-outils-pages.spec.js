// La recherche du haut et le gros bouton « + » s'affichent sur l'Accueil, Personnes, Organisations, Affaires, Projets, et (demande de Jérôme, 25/10/2026) la liste des devis et le Catalogue.
// DÉCISION DE JÉRÔME DU 05/12/2026 (recherche globale H5, décisions 7 et 8) : la barre est désormais sur TOUTES les pages ; seules les « applications de module » (en-tête à elles) ne l'ont pas.
// Les tests 2 et 3 ont été mis à jour en conséquence (leurs pages SANS barre l'ont maintenant) ; aucun n'a été retiré.
// Un test par point (le nom commence par le numéro). Captures dans tests/e2e/captures/barre-outils-pages/.
// Cas vide : aucun (rien n'est lu). Cas d'erreur : une adresse inconnue (« Page introuvable ») a aussi la barre depuis la décision 7 du 05/12/2026 (vérifié dans maison-modules.spec.js, test 2).
import { test, expect, connecter, estTelephone, JEROME } from './outils.js';

const aller = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const DOSSIER = 'e2e/captures/barre-outils-pages';
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}/${nom}${estTelephone(page) ? '-telephone' : '-ordinateur'}.png`, animations: 'disabled' });
const AVEC = ['#/crm/accueil', '#/crm/personnes', '#/crm/organisations', '#/crm/affaires', '#/projets/projets', '#/devis/liste', '#/devis/bordereau'];
const SANS = ['#/veille/contenus', '#/automatisations/historique', '#/tableaudebord/general', '#/crm/journal', '#/mcp/infos', '#/reglages'];

/** Sur ordinateur la recherche est dans la barre et « + Nouveau » en haut du menu ; sur téléphone ce sont deux petits boutons de la barre du haut. */
async function barreVisible(page) {
  const tel = estTelephone(page);
  const recherche = tel ? page.locator('[data-role="ouvrir-recherche"]') : page.locator('[data-role="recherche-globale"]');
  const plus = tel ? page.locator('.bouton-plus-mobile') : page.locator('[data-role="bouton-plus"]');
  return { recherche, plus };
}

test('1 les pages du CRM, de Projets, la liste des devis et le Catalogue gardent la recherche et le bouton « + »', async ({ page }) => {
  await connecter(page, JEROME);
  for (const hash of AVEC) {
    await aller(page, hash);
    const { recherche, plus } = await barreVisible(page);
    await expect(recherche, hash).toBeVisible();
    await expect(plus, hash).toBeVisible();
  }
  await aller(page, '#/crm/accueil');
  await capture(page, '1-accueil-avec-barre');
});

test('2 (décision 7 du 05/12/2026) Veille, Automatisations, Maintenance, journal et connexion de l’assistant ont maintenant la recherche et le bouton « + » (avant : ni l’un ni l’autre)', async ({ page }) => {
  await connecter(page, JEROME);
  for (const hash of SANS) {
    await aller(page, hash);
    const { recherche, plus } = await barreVisible(page);
    await expect(recherche, hash).toBeVisible();
    await expect(plus, hash).toBeVisible();
  }
  await aller(page, '#/veille/contenus');
  await capture(page, '2-veille-avec-barre');
});

test('3 les touches « / » et « n » fonctionnent sur toutes les pages (Veille comprise, décision 7 du 05/12/2026) comme sur Affaires', async ({ page }) => {
  await connecter(page, JEROME);
  // Un écouteur lit si l'application a pris la touche (preventDefault) : c'est ce qui prouve que le raccourci est actif ou non.
  await page.evaluate(() => { window.__prises = []; window.addEventListener('keydown', (e) => window.__prises.push([e.key, e.defaultPrevented])); });
  const prise = async (touche) => {
    await page.evaluate(() => { window.__prises = []; });
    await page.keyboard.press(touche);
    return page.evaluate(() => window.__prises.at(-1)?.[1] ?? null);
  };
  await aller(page, '#/veille/contenus');
  if (!estTelephone(page)) {
    expect(await prise('/')).toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('main').click({ position: { x: 5, y: 5 } }); // le champ perd le focus : la touche « n » est de nouveau prise par l'application
    expect(await prise('n')).toBe(true);
    await page.keyboard.press('Escape');
  }
  await aller(page, '#/crm/affaires');
  const { recherche, plus } = await barreVisible(page);
  await expect(recherche).toBeVisible();
  await expect(plus).toBeVisible();
  if (!estTelephone(page)) {
    expect(await prise('/')).toBe(true);
    await page.keyboard.press('Escape');
  }
});
