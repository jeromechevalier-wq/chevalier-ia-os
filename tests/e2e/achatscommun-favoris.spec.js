// Favoris partout (23/12/2026) : l'étoile jaune de chacun, et les favoris EN HAUT de chaque liste où l'on choisit ou filtre un chantier, un fournisseur ou un article. Pas de nouvelle vue.
//  FV1 étape « Chantiers » d'une facture ; FV2 aucun favori, FV3 lecture en échec : la liste d'avant ; FV4 agence du fournisseur ; FV5 Fournisseurs (étoile, filtre, fenêtre) ;
//  FV6 Articles (étoile, filtre, rechargement) ; FV7 base sans la migration 174 : message clair, l'étoile revient ; FV8 filtres du tableau de bord des achats.
// Aucun réseau réel, données inventées. Captures dans tests/e2e/captures/achatscommun-favoris/ (non commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, attendreCalme, jour } from './outils.js';
import { ouvrirFiche, etape, caseFacture, ouvrirEtape, B, AGENCE, CHANTIERS } from './_faux-affectation.js';
import { FICHE, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';
import { jeuDemo } from '../fixtures/achats/fournisseurs.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatscommun-favoris/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page, 200, 3000); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

/**
 * Pose les deux fonctions des favoris PAR-DESSUS le faux réseau d'un écran. Elles survivent à un rechargement, comme dans la base.
 * `mode` : 'panne' (la lecture échoue) | 'sans174' (les articles ne sont pas encore acceptés par la base).
 */
async function poserFavoris(page, favoris, mode = '') {
  await page.addInitScript(([depart, m]) => {
    const cle = 'essai-favoris';
    const lire = () => JSON.parse(sessionStorage.getItem(cle) ?? JSON.stringify(depart));
    const rep = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });
    let faux = window.__accesBase;
    const habille = (base) => ({ ...base, fetchImpl: async (url, init = {}) => {
      const chemin = new URL(url).pathname;
      if (chemin === '/rest/v1/rpc/lister_favoris_os') return m === 'panne' ? rep({ message: 'panne simulée' }, 500) : rep(lire());
      if (chemin === '/rest/v1/rpc/basculer_favori_os') {
        const c = JSON.parse(init.body);
        if (m === 'sans174' && c.p_genre.startsWith('article')) return rep({ code: 'favori_genre_inconnu', message: 'favori_genre_inconnu' }, 400);
        const l = lire(); const i = l.findIndex((f) => f.genre === c.p_genre && f.cle === c.p_cle);
        if (i >= 0) l.splice(i, 1); else l.push({ genre: c.p_genre, cle: c.p_cle });
        sessionStorage.setItem(cle, JSON.stringify(l));
        return rep(i < 0);
      }
      return base.fetchImpl(url, init);
    } });
    let fait = faux ? habille(faux) : undefined;
    Object.defineProperty(window, '__accesBase', { configurable: true, get: () => fait, set: (v) => { faux = v; fait = habille(v); } });
  }, [favoris, mode]);
}
const chantier = (cle) => ({ genre: 'chantier', cle });
const menu = (page) => page.locator('[data-role="menu-case"]');
const noms = (page) => menu(page).locator('[data-role="entree-chantier"]');
const erreursAttendues = () => test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });

test('FV1 affecter un chantier : les favoris en haut avec leur étoile, un trait, puis les autres ; choisir un favori marche', async ({ page }) => {
  await poserFavoris(page, [chantier(CHANTIERS[2].id), chantier(B)]);
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await expect(menu(page).locator('[data-role="marque-favori"]')).toHaveCount(2);
  const textes = await noms(page).allTextContents();
  expect(textes.slice(0, 4).map((t) => /chantier [A-E]/.exec(t)[0])).toEqual(['chantier B', 'chantier C', 'chantier A', 'chantier D']);
  await expect(menu(page).locator('[data-role="fin-favoris"]')).toHaveCount(1);
  await capturer(page, 'FV1-affecter-un-chantier');
  await noms(page).first().click();
  await expect(caseFacture(page)).toContainText('chantier B');
});

test('FV2 aucun favori : la liste d’avant, sans étoile ni trait', async ({ page }) => {
  await poserFavoris(page, []);
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await expect(noms(page).first()).toContainText('chantier A');
  await expect(menu(page).locator('[data-role="marque-favori"], [data-role="fin-favoris"]')).toHaveCount(0);
});

test('FV3 les favoris ne se lisent pas : la liste d’avant, aucun message, on affecte quand même', async ({ page }) => {
  erreursAttendues();
  await poserFavoris(page, [chantier(B)], 'panne');
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await expect(noms(page).first()).toContainText('chantier A');
  await expect(menu(page).locator('[data-role="marque-favori"]')).toHaveCount(0);
  await noms(page).first().click();
  await expect(caseFacture(page)).toContainText('chantier A');
  await expect(etape(page)).toBeVisible();
});

test('FV4 l’agence du fournisseur : le fournisseur en favori est en haut', async ({ page }) => {
  await poserFavoris(page, [{ genre: 'entreprise', cle: '900000022' }]);
  await ouvrirFiche(page, 'af1', { agences: [{ ...AGENCE('90000001100001'), id: 'ag1', nom_agence: 'Agence Alpha' }, { ...AGENCE('90000002200002'), id: 'ag2', nom_agence: 'Agence Zoulou' }] });
  const champ = page.locator('[data-role="case-agence"]');
  await champ.click();
  const options = page.locator('[data-role="menu-case"]').getByRole('option');
  await expect(options).toHaveCount(3);
  await expect(options.first()).toHaveText('À choisir'); // vide la case (gabarit), comme sur « Chantiers » : le favori est la première des agences
  await expect(options.nth(1)).toContainText('Zoulou');
  await expect(options.nth(1).locator('[data-role="marque-favori"]')).toHaveCount(1);
  await expect(options.nth(2)).toContainText('Alpha');
  await expect(page.locator('[data-role="menu-case"] [data-role="fin-favoris"]')).toHaveCount(1);
  await capturer(page, 'FV4-agence');
});

/** Le faux réseau de lecture seule d'un écran : `tables` par nom. */
async function poserTables(page, tables) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((t) => {
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, fetchImpl: async (url) => {
      const l = t[new URL(url).pathname.replace('/rest/v1/', '')];
      const rep = (corps, status, e = {}) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json', ...e } });
      return l ? rep(l, 200, { 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : '*/0' }) : rep({ message: 'inconnu' }, 404);
    } };
  }, tables);
}

test('FV5 Fournisseurs : l’étoile d’une ligne, le filtre « Mes favoris », le favori en haut de la fenêtre « Filtres », tout tient après un rechargement', async ({ page }) => {
  await poserFavoris(page, []);
  const jeu = jeuDemo();
  const uniques = [...new Map(jeu.file.map((l) => [l.siren, { id: l.fournisseur_id, siren: l.siren, nom: l.nom }])).values()];
  await poserTables(page, { fournisseurs: uniques, factures: [] });
  await connecter(page, undefined, { route: 'achatsfournisseurs/liste' });
  await expect(page.locator('tr.ligne-liste')).toHaveCount(uniques.length);
  const etoile = page.locator('tr.ligne-liste', { hasText: 'Quincaillerie Fictive' }).locator('[data-role="etoile-favori"]');
  await etoile.click();
  await expect(etoile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(uniques.length); // le clic sur l'étoile n'ouvre pas la fiche
  await page.waitForFunction(() => sessionStorage.getItem('essai-favoris')?.includes('900000004')); // écrit dans la base simulée
  await page.reload();
  await expect(etoile).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-action="filtres"]').first().click();
  const dialogue = page.getByRole('dialog');
  await expect(dialogue.locator('.ligne-favori').first()).toContainText('Quincaillerie Fictive');
  await expect(dialogue.locator('.ligne-favori [data-role="marque-favori"]')).toHaveCount(1);
  await capturer(page, 'FV5-fenetre-filtres');
  await dialogue.getByLabel('Mes favoris').check();
  await dialogue.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(page).toHaveURL(/favoris=oui/);
  await expect(page.locator('.pastille-filtre')).toContainText('Mes favoris');
  await capturer(page, 'FV5-mes-favoris');
});

async function ouvrirArticles(page, favoris, mode) {
  await poserFavoris(page, favoris, mode);
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, {});
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  await deplierTout(page);
}
const etoileArticle = (page, id) => page.locator(`tr[data-article="${id}"] [data-role="etoile-favori"]`);

test('FV6 Articles : l’étoile sur un article et sur un article interne, « Mes favoris » ne garde qu’eux', async ({ page }) => {
  await ouvrirArticles(page, []);
  await etoileArticle(page, 'a3').click();
  await expect(etoileArticle(page, 'a3')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('tr.ligne-association', { hasText: 'Planche sapin 27' }).locator('[data-role="etoile-favori"]').click();
  await capturer(page, 'FV6-articles');
  await page.locator('[data-action="ouvrir-filtres"]').first().click();
  await page.getByRole('dialog').getByLabel('Mes favoris').check();
  await capturer(page, 'FV6-fenetre-filtres');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-article]')).toHaveCount(3); // a3, et les deux articles de l'article interne
  await expect(page).toHaveURL(/favoris=oui/);
  await capturer(page, 'FV6-mes-favoris');
  await etoileArticle(page, 'a3').click(); // retiré : la liste filtrée suit
  await expect(page.locator('tr[data-article]')).toHaveCount(2);
});

test('FV7 base sans la mise à jour : le message le dit et l’étoile revient comme avant', async ({ page }) => {
  erreursAttendues();
  await ouvrirArticles(page, [], 'sans174');
  await etoileArticle(page, 'a3').click();
  await expect(page.locator('#toasts')).toContainText('favori');
  await expect(etoileArticle(page, 'a3')).toHaveAttribute('aria-pressed', 'false');
  await capturer(page, 'FV7-sans-la-mise-a-jour');
});

test('FV8 « Prix et hausses » (l’ancien onglet du tableau de bord des achats, 23/12/2026 : l’onglet « Liste des factures » est supprimé) : le filtre « Chantier » montre les favoris en haut', async ({ page }) => {
  const jeu = jeuTableauAchats(jour);
  const chantiers = jeu.v_td_chantiers;
  const dernier = [...chantiers].sort((x, y) => x.chantier.localeCompare(y.chantier, 'fr')).at(-1);
  await poserFavoris(page, [chantier(dernier.chantier_id)]);
  await poserTables(page, jeu);
  await connecter(page, undefined, { route: 'tableauachats/tableau/prix' });
  await expect(page.locator('.ta-grille[data-onglet="prix"]')).toBeVisible();
  await page.locator('.ta-fb-item[data-filtre="chantier"] .ta-fb-bouton').first().click();
  const lignes = page.locator('.ta-fb-menu label');
  await expect(page.locator('.ta-fb-menu [data-role="marque-favori"]')).toHaveCount(1);
  const textes = (await lignes.allTextContents()).filter((t) => chantiers.some((c) => t.includes(c.chantier)));
  expect(textes[0]).toContain(dernier.chantier);
  await capturer(page, 'FV8-tableau-de-bord');
});
