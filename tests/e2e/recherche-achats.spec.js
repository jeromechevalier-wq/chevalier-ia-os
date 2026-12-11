// La recherche du haut trouve les Achats (11/12/2026, porte `rechercher_achats`). Un test par critère (le nom commence par son numéro) et une capture rognée chacun,
// dans tests/e2e/captures/recherche-achats/. Aucun appel réseau réel : la porte est un faux réseau posé par `window.__accesBase` (émulateurs seulement) ; la vraie règle
// du serveur est testée par tests/recherche-achats-porte.test.js. Noms inventés. Ordinateur seulement.
//  A1 un nom de fournisseur, un numéro de facture, un chantier, un article donnent des résultats groupés ; A2 chaque résultat est cliquable et ouvre la bonne adresse ;
//  A3 la page « Voir tous les résultats » ; A4 aucun résultat ; A5 erreur : ligne grise avec ⓘ, et « Réessayer ».
import { test, expect, connecter, ecrireDocument } from './outils.js';

const CAPTURES = 'e2e/captures/recherche-achats';
const capture = (nom, cible) => cible.screenshot({ path: `${CAPTURES}/${nom}.png`, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };
const liste = (page) => page.locator('ul.suggestions[aria-label="Suggestions : Rechercher"]');
const champ = (page) => page.locator('[data-role="recherche-globale"]');

const REPONSE = {
  erreurs: [], partiels: [],
  fournisseurs: { total: 1, resultats: [{ id: 'f1', nom: 'Matériaux Exemple Provence', nomCourt: 'MatEx', siren: '111111111', test: false }] },
  factures: { total: 1, resultats: [{ id: 'x1', numero: 'FA-2026-001', dateFacture: '2026-03-01', montantTtc: 100, avoir: false, statut: 'a_valider', archivee: false, fournisseurId: 'f1', fournisseur: 'Matériaux Exemple Provence', fournisseurCourt: 'MatEx', test: false }] },
  chantiers: { total: 1, resultats: [{ id: 'c1', nom: 'Villa Exemple', code: 'CH-0001', client: 'Client fictif', archive: false }] },
  articles: { total: 1, resultats: [{ id: 'af1', genre: 'fournisseur', nom: 'Sac de ciment gris 35 kg', nomCourt: 'Ciment 35', reference: 'CIM-35', fournisseur: 'Matériaux Exemple Provence', fournisseurCourt: 'MatEx' }] },
};
const VIDE = { erreurs: [], partiels: [], ...Object.fromEntries(['fournisseurs', 'factures', 'chantiers', 'articles'].map((t) => [t, { total: 0, resultats: [] }])) };

/** Faux réseau : la recherche répond REPONSE (VIDE pour « zzz… ») ; `window.__panne` la fait échouer ; les autres lectures sont vides. */
async function ouvrir(page, { panne = false } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE);
  await page.addInitScript(({ reponse, vide, enPanne }) => {
    window.__panne = enPanne;
    window.__recherches = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '*/0' } });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/chantiers') {
        const c = (id, nom, code) => ({ id, nom, code, client: 'Client fictif', statut: 'en_cours', archive: false, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null });
        return new Response(JSON.stringify([c('c1', 'Villa Exemple', 'CH-0001'), c('c2', 'Atelier Autre', 'CH-0002')]), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-1/2' } });
      }
      if (u.pathname !== '/action/rechercher_achats') return rep([]);
      const corps = JSON.parse(init.body);
      window.__recherches.push(corps);
      if (window.__panne) return rep({ code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.' }, 503);
      return rep({ ...(corps.saisie.startsWith('zzz') ? vide : reponse), ok: true });
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { reponse: REPONSE, vide: VIDE, enPanne: panne });
  await connecter(page);
}

test('A1 taper dans « Rechercher (/) » donne les Fournisseurs, Factures, Chantiers et Articles, avec le nom court', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('exemple');
  await expect(liste(page).locator('.suggestion-groupe')).toHaveText(['Fournisseurs', 'Factures', 'Chantiers', 'Articles']);
  const resultats = liste(page).locator('a.suggestion:not(.suggestion-pied)');
  await expect(resultats).toHaveCount(4);
  await expect(resultats.nth(0)).toContainText('MatEx');
  await expect(resultats.nth(0)).toContainText('Matériaux Exemple Provence');
  await expect(resultats.nth(1)).toContainText('Facture FA-2026-001');
  await expect(resultats.nth(2)).toContainText('Villa Exemple');
  await expect(resultats.nth(3)).toContainText('Ciment 35');
  await expect(liste(page).locator('[data-role="statut-recherche"]')).toHaveCount(0);
  await capture('A1-resultats-groupes', liste(page));
  // Un seul appel au serveur pour les quatre types.
  expect(await page.evaluate(() => window.__recherches)).toEqual([{ saisie: 'exemple', tout: false }]);
});

test('A2 un clic ouvre l’onglet du fournisseur, la facture sous son fournisseur, la liste d’un seul chantier ou d’un seul article', async ({ page }) => {
  await ouvrir(page);
  const attendus = [
    [/MatEx.*SIREN/, /#\/achatsfactures\/fournisseur\/f1$/],
    [/Facture FA-2026-001/, /#\/achatsfactures\/fournisseur\/f1\/x1$/],
    [/Villa Exemple/, /#\/achatschantiers\/liste\/c1$/],
    [/Ciment 35/, /#\/achatsarticles\/liste\/af1$/],
  ];
  for (const [texte, adresse] of attendus) {
    await champ(page).fill('exemple');
    const lien = liste(page).locator('a.suggestion:not(.suggestion-pied)').filter({ hasText: texte });
    await expect(lien).toHaveAttribute('href', adresse);
    await lien.click();
    await expect(page).toHaveURL(adresse);
    await expect(liste(page)).toBeHidden();
    // Décision 12 : le chantier ouvre la liste avec cette SEULE ligne.
    if (String(adresse).includes('achatschantiers')) {
      await expect(page.getByText('Chantier : Villa Exemple')).toBeVisible();
      await expect(page.getByText('Atelier Autre')).toHaveCount(0);
      await page.screenshot({ path: `${CAPTURES}/A2-un-seul-chantier.png`, animations: 'disabled' });
    }
  }
});

test('A3 « Voir tous les résultats » montre les quatre types avec leur compteur', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('exemple');
  await liste(page).locator('a.suggestion-pied').click();
  const p = page.locator('[data-role="page-resultats"]');
  await expect(p.locator('[data-role="titre-resultats"]')).toContainText('4 résultats');
  await expect(p.locator('[data-role="groupe-resultats"]')).toHaveCount(4);
  await capture('A3-page-resultats', p);
});

test('A4 rien trouvé : « Aucun résultat pour … », dans la liste et dans la page', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('zzzzzz');
  await expect(liste(page).locator('.suggestion-vide')).toHaveText('Aucun résultat pour « zzzzzz ».');
  await expect(liste(page).locator('a.suggestion')).toHaveCount(0);
  await capture('A4-aucun-resultat', liste(page));
  await champ(page).evaluate((n) => n.blur());
  await page.evaluate(() => { location.hash = '#/recherche/resultats/zzzzzz'; });
  await expect(page.locator('[data-role="aucun-resultat"]')).toContainText('Aucun résultat pour « zzzzzz ».');
});

test('A5 la base ne répond pas : une ligne grise avec un ⓘ, jamais « Aucun résultat » ; « Réessayer » relance', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await champ(page).fill('exemple');
  const gris = liste(page).locator('[data-role="statut-recherche"][data-etat="indisponible"]');
  await expect(gris).toHaveCount(1);
  await expect(gris).toContainText('Les achats n’ont pas pu être cherchés.'.replace('’', '\''));
  await expect(liste(page).locator('.suggestion-vide')).toHaveCount(0);
  await gris.locator('[data-role="info"]').click();
  await expect(gris.locator('[data-role="bulle-info"]')).toContainText('La base n\'a pas répondu');
  const boite = await liste(page).boundingBox();
  await page.screenshot({ path: `${CAPTURES}/A5-erreur-grise.png`, animations: 'disabled', clip: { x: boite.x - 20, y: 0, width: boite.width + 60, height: boite.y + boite.height + 140 } });
  await page.evaluate(() => { window.__panne = false; });
  await gris.locator('[data-role="reessayer-recherche"]').click();
  await expect(liste(page).locator('a.suggestion:not(.suggestion-pied)')).toHaveCount(4);
  await expect(gris).toHaveCount(0);
});
