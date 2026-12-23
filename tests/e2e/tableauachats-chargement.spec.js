// Optimisation du temps de chargement, étape 3 : ne plus lancer ce qui ne sert pas à l'écran affiché (Prix et hausses). Un test par critère (le nom commence par son numéro).
//  P3.1 (a) le menu ne relit pas v_hausses_a_traiter quand l'écran ouvert par tableau/hausses annonce lui-même le nombre ; P3.2 (b) les factures et chantiers ne partent qu'après les prix ;
//  P3.3 (c) la période part en même temps que les prix, rien ne s'affiche avant elle ; P3.4 le tableau affiché est identique ; P3.5 le compteur du menu reste juste (a à d).
// Le réseau est SIMULÉ (window.__accesBase) et chaque demande est notée dans window.__requetes ; une vue peut être RETARDÉE (window.__liberer(vue)) : c'est la seule façon de prouver un ordre.
// Données fictives : tests/fixtures/achats/tableauachats.js. Format ordinateur seulement (décision du 01/12/2026).
import { test, expect, connecter, ecrireDocument, jour, montrerEntree } from './outils.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const A_TRAITER = [{ article_fournisseur_id: 'art-rond' }, { article_fournisseur_id: 'art-rond-negoce' }];
const CARTES = () => [
  { article_fournisseur_id: 'art-rond', periode_mois: 24, prix_dernier: 3.72, date_dernier: jour(-20), montant_periode: 2480, nb_achats_periode: 5, article_moins_cher_id: 'art-rond-negoce',
    fournisseur_moins_cher: 'Négoce Imaginaire', prix_moins_cher: 3.534, date_moins_cher: jour(-45), ecart_moins_cher_pct: 5.26, surcout_an: 84.6 },
  { article_fournisseur_id: 'art-rond-negoce', periode_mois: 24, prix_dernier: 3.534, date_dernier: jour(-10), montant_periode: 585, nb_achats_periode: 2, article_moins_cher_id: null,
    fournisseur_moins_cher: null, prix_moins_cher: null, date_moins_cher: null, ecart_moins_cher_pct: null, surcout_an: null },
];

/**
 * Faux réseau. `modes` : retarder (liste de vues dont la réponse attend window.__liberer(vue)), panne (liste de vues en erreur 500), sansATraiter (v_hausses_a_traiter absente, 404).
 * Période de l'espace : 24 mois (v_reglages_achats). Chaque demande est notée : { chemin, requete }.
 */
async function poserBase(page, modes = {}) {
  await page.addInitScript(() => { window.__negociationsAncienne = true; window.__haussesAncienne = true; }); // ce fichier teste les ANCIENNES pages Négociations et Prix et hausses (code gardé en sommeil) : les pages livrées sont les pages à vues
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  await page.addInitScript(([donnees, m, cartes, aTraiter]) => {
    window.__requetes = [];
    window.__attentes = {};
    window.__liberer = (vue) => (window.__attentes[vue] ?? []).splice(0).forEach((f) => f());
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'essai@exemple.test' },
      fetchImpl: async (url) => {
        const u = new URL(url);
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        window.__requetes.push({ chemin: vue, requete: Object.fromEntries(u.searchParams) });
        if ((m.retarder ?? []).includes(vue)) await new Promise((r) => { (window.__attentes[vue] ??= []).push(r); });
        if ((m.panne ?? []).includes(vue)) return rep(500, { message: 'panne simulée' });
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        const corps = (l) => { const part = l.slice(debut, debut + lot); return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${l.length}` : `*/${l.length}` }); };
        if (vue === 'v_reglages_achats') return corps([{ periode_mois: 24 }]);
        if (vue === 'v_hausses_cartes') return corps(cartes);
        if (vue === 'v_hausses_a_traiter') return m.sansATraiter ? rep(404, { code: '42P01', message: 'relation inconnue' }) : corps(aTraiter);
        if (vue === 'v_hausses_etat' || vue === 'v_decisions_hausses') return rep(404, { code: '42P01', message: 'relation inconnue' });
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        return corps(lignes);
      },
    };
  }, [jeu, modes, CARTES(), A_TRAITER]);
}

const demandes = (page, vue, filtre = () => true) => page.evaluate(([v, f]) => window.__requetes.filter((r) => r.chemin === v && (f === 'tout' || (f === 'compteur' ? r.requete.limit === '1' : r.requete.limit !== '1'))).length, [vue, filtre === true ? 'tout' : filtre]);
const compteurs = (page, vue) => demandes(page, vue, 'compteur');
const lectures = (page, vue) => demandes(page, vue, 'lecture');
const tout = (page, vue) => demandes(page, vue, 'tout');
const liberer = (page, vue) => page.evaluate((v) => window.__liberer(v), vue);
const attendreDemande = (page, vue) => expect.poll(() => tout(page, vue)).toBeGreaterThan(0);

const ROUTE_PRIX = 'tableauachats/tableau/hausses';
const menuAchats = (page) => page.locator('.menu .menu-groupe[data-bloc="achats"]');
const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const MENU_PRIX = 'tableauachats/prix-en-hausse'; // l'entrée de menu « Prix en hausse » porte le chiffre (07/12/2026)
const compteurMenu = (page) => entree(page, MENU_PRIX).locator('[data-role="compteur-menu"]');
const panneauPrix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const onglet = (page, cle) => page.locator(`.ta-onglets [data-onglet="${cle}"]`);
async function ouvrir(page, route) {
  await connecter(page, undefined, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click();
}

test('P3.1 sur tableau/hausses, le menu ne relit pas v_hausses_a_traiter : la vue est lue par l’écran et une fois par le chiffre « Négociations » (07/12/2026, il lui faut les articles), sans demande « limit=1 »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, ROUTE_PRIX);
  await expect(page.locator('[data-role="a-traiter"]')).toHaveText('À décider2');
  await expect(compteurMenu(page)).toBeVisible();
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(0);
  // PERF1 · P4 (15/12/2026) : les deux lectures sont identiques ; lancées ensemble, la 2e rejoint la 1re encore en vol (js/os/supabase.js) : 1 ou 2 demandes selon le moment, jamais plus.
  // On attend un nombre STABLE (deux relevés égaux à 300 ms d'écart) avant de le borner.
  let precedent = -1;
  await expect.poll(async () => {
    const n = await lectures(page, 'v_hausses_a_traiter');
    const stable = n >= 1 && n === precedent;
    precedent = n;
    return stable;
  }, { intervals: [300] }).toBe(true);
  expect(await lectures(page, 'v_hausses_a_traiter')).toBeLessThanOrEqual(2);
});

test('P3.5a rechargement sur tableau/hausses : le menu dit le même nombre que la pastille « À décider »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, ROUTE_PRIX);
  await expect(page.locator('[data-role="a-traiter"]')).toHaveText('À décider2');
  await expect(compteurMenu(page)).toHaveText(/^2/);
  await expect(entree(page, MENU_PRIX)).toHaveAttribute('data-compteur', '2');
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(0);
  await page.reload();
  await expect(page.locator('[data-role="a-traiter"]')).toHaveText('À décider2');
  await expect(compteurMenu(page)).toHaveText(/^2/);
});

test('P3.5b rechargement sur tableau (Dirigeant) : le menu compte comme avant (une demande « limit=1 » sur v_hausses_a_traiter)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, 'tableauachats/tableau');
  await expect(compteurMenu(page)).toHaveText(/^2/);
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(1);
});

test('P3.5c prix en panne sur tableau/hausses : le compteur du menu s’affiche quand même (le menu recompte lui-même)', async ({ page }) => {
  await poserBase(page, { panne: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await expect(page.locator('[data-etat="erreur"]')).toBeVisible();
  await expect(compteurMenu(page)).toHaveText(/^2/);
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(1);
});

test('P3.5c2 vue « à décider » absente (liste illisible) : aucun compteur, jamais un faux 0', async ({ page }) => {
  await poserBase(page, { sansATraiter: true });
  await ouvrir(page, ROUTE_PRIX);
  await expect(panneauPrix(page)).toBeVisible();
  await expect.poll(() => compteurs(page, 'v_hausses_a_traiter')).toBe(1); // l'écran n'a pas de nombre : le menu compte lui-même, et la vue absente ne donne rien
  await expect(compteurMenu(page)).toBeHidden();
});

test('P3.5d écran quitté avant la fin de la première lecture des prix : le compteur du menu s’affiche quand même', async ({ page }) => {
  await poserBase(page, { retarder: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await attendreDemande(page, 'v_td_prix_lignes');
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(0); // le menu attend l'écran
  await expect(compteurMenu(page)).toBeHidden();
  await montrerEntree(page, 'tableauachats/tableau'); await entree(page, 'tableauachats/tableau').click(); // on quitte l'écran avant la fin des prix
  await expect(onglet(page, 'dirigeant')).toHaveAttribute('aria-pressed', 'true');
  await expect(compteurMenu(page)).toHaveText(/^2/);
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(1);
});

test('P3.2 sur tableau/hausses, v_td_factures et v_td_chantiers ne partent qu’après l’affichage des prix (prix retardés : aucune demande de factures)', async ({ page }) => {
  await poserBase(page, { retarder: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await attendreDemande(page, 'v_td_prix_lignes');
  await page.waitForTimeout(800);
  expect(await tout(page, 'v_td_factures')).toBe(0);
  expect(await tout(page, 'v_td_chantiers')).toBe(0);
  await liberer(page, 'v_td_prix_lignes');
  await expect(panneauPrix(page)).toBeVisible();
  await expect.poll(() => tout(page, 'v_td_factures')).toBe(1);
  await expect.poll(() => tout(page, 'v_td_chantiers')).toBe(1);
});

test('P3.2b un clic sur Dirigeant avant la fin des prix lance tout de suite les factures, une seule fois (jamais oubliées)', async ({ page }) => {
  await poserBase(page, { retarder: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await attendreDemande(page, 'v_td_prix_lignes');
  expect(await tout(page, 'v_td_factures')).toBe(0);
  await expect(onglet(page, 'dirigeant')).toBeVisible();
  await onglet(page, 'dirigeant').click();
  await expect.poll(() => tout(page, 'v_td_factures')).toBe(1);
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
  await liberer(page, 'v_td_prix_lignes');
  await onglet(page, 'prix').click();
  await expect(panneauPrix(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await tout(page, 'v_td_factures')).toBe(1);
});

test('P3.2c prix en panne : les factures et chantiers sont lus quand même, une seule fois', async ({ page }) => {
  await poserBase(page, { panne: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await expect(page.locator('[data-etat="erreur"]')).toBeVisible();
  await expect.poll(() => tout(page, 'v_td_factures')).toBe(1);
  await onglet(page, 'dirigeant').click();
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
  expect(await tout(page, 'v_td_factures')).toBe(1);
});

test('P3.2d démarrage sur Dirigeant : inchangé (les factures et chantiers sont lus dès l’ouverture)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, 'tableauachats/tableau');
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
  expect(await tout(page, 'v_td_factures')).toBe(1);
  expect(await tout(page, 'v_td_chantiers')).toBe(1);
  expect(await tout(page, 'v_td_prix_lignes')).toBe(0);
});

test('P3.2e quand les factures arrivent, une carte ouverte reste ouverte et le filtre « Chantier » finit avec la même liste de chantiers', async ({ page }) => {
  await poserBase(page, { retarder: ['v_td_factures'] });
  await ouvrir(page, ROUTE_PRIX);
  await expect(panneauPrix(page)).toBeVisible();
  await attendreDemande(page, 'v_td_factures');
  const lignes = panneauPrix(page).locator('tr[data-groupe]');
  await expect(lignes.first()).toBeVisible();
  await lignes.first().click();
  const detail = panneauPrix(page).locator('[data-role="detail-groupe"]');
  await expect(detail).toBeVisible();
  const avant = await detail.elementHandle();
  await liberer(page, 'v_td_factures');
  await expect.poll(() => tout(page, 'v_td_chantiers')).toBe(1);
  // la liste des chantiers du filtre se complète (la barre et les filtres sont refaits), sans toucher au contenu
  await page.locator('.ta-fb-item[data-filtre="chantier"] .ta-fb-bouton').first().click();
  await expect(page.locator('.ta-fb-menu')).toContainText('Maison Essai');
  await page.keyboard.press('Escape');
  await expect(detail).toBeVisible();
  expect(await avant.evaluate((el) => el.isConnected)).toBe(true); // le même élément : le contenu n'a pas été redessiné
});

test('P3.3 la période part en même temps que les prix ; rien ne s’affiche avant elle ; la période affichée est la bonne (24 mois)', async ({ page }) => {
  await poserBase(page, { retarder: ['v_reglages_achats'] });
  await ouvrir(page, ROUTE_PRIX);
  await attendreDemande(page, 'v_reglages_achats');
  await attendreDemande(page, 'v_td_prix_lignes'); // les prix sont demandés alors que la période n'est pas encore arrivée
  await expect.poll(() => tout(page, 'v_hausses_a_traiter')).toBeGreaterThan(0);
  await page.waitForTimeout(600); // les prix (rapides) sont là : rien n'est dessiné tant que la période n'est pas lue
  await expect(panneauPrix(page)).toHaveCount(0);
  await expect(page.locator('.ta-onglets')).toHaveCount(0);
  await liberer(page, 'v_reglages_achats');
  await expect(panneauPrix(page)).toBeVisible();
  await expect(page.locator('.ta-fb-item[data-filtre="periode"]')).toContainText('24 mois glissants');
});

test('P3.3b démarrage sur Dirigeant : la période et les factures partent ensemble', async ({ page }) => {
  await poserBase(page, { retarder: ['v_reglages_achats'] });
  await ouvrir(page, 'tableauachats/tableau');
  await attendreDemande(page, 'v_reglages_achats');
  await attendreDemande(page, 'v_td_factures');
  await liberer(page, 'v_reglages_achats');
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
});

// Pour régénérer le texte attendu (à ne faire que si l'écran change volontairement) : ECRIRE_TEXTE_PRIX=tests/e2e/fixtures-chargement-prix.json, puis relancer ce test.
test('P3.4 le tableau Prix et hausses affiché est identique (même texte, filtres et pastille compris) à celui d’avant la PR', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, ROUTE_PRIX);
  await expect(panneauPrix(page)).toBeVisible();
  await expect.poll(() => tout(page, 'v_td_chantiers')).toBe(1);
  await expect(page.locator('[data-role="a-traiter"]')).toHaveText('À décider2');
  await expect(panneauPrix(page).locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort'); // les lectures après affichage sont arrivées
  const texte = await page.locator('.ta-zone').innerText();
  await page.locator('.ta-fb-item[data-filtre="chantier"] .ta-fb-bouton').first().click();
  const chantiers = await page.locator('.ta-fb-menu').innerText();
  await page.keyboard.press('Escape');
  if (process.env.ECRIRE_NB_DEMANDES) (await import('node:fs')).writeFileSync(process.env.ECRIRE_NB_DEMANDES, JSON.stringify(await page.evaluate(() => window.__requetes.map((r) => `${r.chemin}${r.requete.limit === '1' ? ' (compteur du menu)' : ''}`))));
  const vu = JSON.stringify({ texte, chantiers });
  if (process.env.ECRIRE_TEXTE_PRIX) (await import('node:fs')).writeFileSync(process.env.ECRIRE_TEXTE_PRIX, vu);
  const attendu = (await import('node:fs')).readFileSync(new URL('./fixtures-chargement-prix.json', import.meta.url), 'utf8');
  expect(vu).toBe(attendu);
});

test('P3.6 si l’écran n’a pas annoncé son nombre au bout de 10 s, le menu compte comme avant (un menu sans nombre est pire qu’un nombre en retard)', async ({ page }) => {
  test.setTimeout(60000);
  await poserBase(page, { retarder: ['v_td_prix_lignes'] });
  await ouvrir(page, ROUTE_PRIX);
  await attendreDemande(page, 'v_td_prix_lignes');
  expect(await compteurs(page, 'v_hausses_a_traiter')).toBe(0);
  await expect.poll(() => compteurs(page, 'v_hausses_a_traiter'), { timeout: 20000 }).toBe(1);
  await expect(compteurMenu(page)).toHaveText(/^2/);
});
