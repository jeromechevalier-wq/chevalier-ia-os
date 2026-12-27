// Menu « Achats » (A21, 30/11/2026), déplié par familles depuis le 23/12/2026 (proposition C validée par Jérôme : Factures, Prix, Articles, puis trois entrées seules) : un test par point (le nom commence par son numéro),
// sur ordinateur et téléphone. Aucun appel réseau réel : la base est un faux réseau posé par le crochet d'émulateurs `window.__accesBase` (js/os/acces-base.js). Données fictives.
//  1 « Factures en cours » + nombre jaune → liste avec « Statut : À valider » ; LA-3 plus aucune entrée « à venir » (retirées le 23/12/2026) ;
//  3 « Prix en hausse » + nombre seul des hausses à décider (plan C8 : compté par la base, v_hausses_a_traiter) → Prix et hausses, « À décider » allumée ;
//  4 « Articles à rapprocher » + nombre gris → Articles, « Suggestions IA à valider » allumé ; 5 familles, vues décalées et « Tableau de bord des achats » ;
//  10 nombre 0 = coche verte, lecture en échec = rien (jamais un faux 0).
// Captures dans tests/e2e/captures/menu-metiers/ (non commitées), nommées avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, attendreCalme, montrerModule, montrerEntree } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = fileURLToPath(new URL('./captures/menu-metiers/', import.meta.url));
async function capturer(page, info, nom) {
  // le bloc Achats est en bas du menu de Jérôme : on le fait défiler dans la vue pour que la capture le montre
  const bloc = page.locator('.menu .menu-groupe[data-bloc="achats"]');
  if (await bloc.isVisible().catch(() => false)) await bloc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const ilYA = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

const FACTURES = () => listeComplete().map((f) => { const { chantiers, etablissements_fournisseur, ...r } = f; return { ...r, chantier_id: null, etablissement_id: null }; });
const NB_A_EXAMINER = () => FACTURES().filter((f) => f.statut === 'a_valider').length;
const ARTICLES = ['a1', 'a2', 'a3', 'a4'].map((id) => ({ id, fournisseur_id: 'fo1', reference_fournisseur: `R-${id}`, designation: `Article fictif ${id}`, unite: 'U', actif: true }));
const RAPPROCHEMENTS = [
  { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
  { article_fournisseur_id: 'a2', article_reference_id: 'r1', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
  { article_fournisseur_id: 'a3', article_reference_id: 'r2', coefficient: 1, valide_le: '2026-11-01T10:00:00Z', valide_par: 'essai', suggere_par_ia: false },
];
const ligne = (id, art, date, prix) => ({ ligne_id: id, facture_id: `fp-${id}`, numero: `N-${id}`, date_prix: date, fournisseur: 'Fournisseur fictif', etablissement_id: null, nom_agence: null, ville: null,
  chantier_id: null, chantier: null, article_fournisseur_id: art, reference_fournisseur: `R-${art}`, designation: `Article fictif ${art}`, unite: 'U', unite_normalisee: 'u', quantite: 1, montant_ht: prix,
  prix_net: prix, article_reference_id: null, libelle_reference: null, unite_reference: null, coefficient: null, prix_unite_reference: null, rapproche: false, origine_rapprochement: null });
// Deux hausses (h1, h3) et une baisse (h2), dans les 12 derniers mois.
const LIGNES_PRIX = () => [ligne('1', 'h1', ilYA(60), 100), ligne('2', 'h1', ilYA(10), 110), ligne('3', 'h2', ilYA(60), 100), ligne('4', 'h2', ilYA(10), 90), ligne('5', 'h3', ilYA(59), 100), ligne('6', 'h3', ilYA(9), 130)];

/** Faux réseau : chaque table répond ses lignes, filtrées comme le ferait la base (eq, is, in, gt). `options` : { factures, panne, aTraiter (lignes de v_hausses_a_traiter), sansATraiter (vue absente),
 *  compteursServeur (P2 : réponse de l'action `compteurs_menu`, { <clé>: n | null } ; absent = porte d'avant, 404) }. */
async function poserBase(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((d) => {
    window.__requetes = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const tables = { factures: d.factures, articles_fournisseur: d.articles, rapprochements_articles: d.rapprochements, v_td_prix_lignes: d.lignesPrix, fournisseurs: [{ id: 'fo1', nom: 'Fournisseur fictif', siren: null }],
      v_hausses_a_traiter: d.aTraiter ?? [] };
    const garde = (l, cle, v) => {
      const [op, ...reste] = v.split('.'); const val = reste.join('.');
      if (op === 'eq') return String(l[cle]) === val;
      if (op === 'is') return val === 'null' ? l[cle] === null || l[cle] === undefined : String(l[cle]) === val;
      if (op === 'gt') return Number(l[cle]) > Number(val);
      if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).includes(String(l[cle]));
      return true;
    };
    window.__accesBase = {
      compteursMenu: Boolean(d.compteursServeur), // P2 : ce faux réseau connaît l'action `compteurs_menu` (sinon, les lectures d'avant, comme les autres tests)
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ chemin: u.pathname, select: u.searchParams.get('select'), corps: init.body ? JSON.parse(init.body) : null });
        // PERF1 · P2 : la porte qui connaît l'action `compteurs_menu` (option `compteursServeur`) ; sans elle, 404 (porte d'avant) et l'écran lit module par module, comme avant.
        if (u.pathname === '/action/compteurs_menu' && d.compteursServeur) {
          const demandees = JSON.parse(init.body).cles;
          return rep({ ok: true, compteurs: Object.fromEntries(demandees.filter((k) => k in d.compteursServeur).map((k) => [k, d.compteursServeur[k]])) });
        }
        if (!u.pathname.startsWith('/rest/v1/')) return rep({ message: 'inconnu' }, 404);
        if (d.panne) return rep({ message: 'panne simulée' }, 500);
        const nom = u.pathname.replace('/rest/v1/', '');
        if (d.sansATraiter && nom === 'v_hausses_a_traiter') return rep({ code: '42P01', message: 'relation inconnue' }, 404);
        // 20/12/2026 : cette base d'essai n'a pas la vue de l'avancement (migration 135) : « Factures en cours » compte alors les factures à valider, comme avant.
        if (nom === 'v_factures_avancement') return rep({ code: '42P01', message: 'relation inconnue' }, 404);
        if (nom.startsWith('rpc/')) return rep([]);
        let lignes = tables[nom] ?? [];
        for (const [cle, v] of u.searchParams) if (!['select', 'order', 'offset', 'limit'].includes(cle)) lignes = lignes.filter((l) => garde(l, cle, v));
        const choisies = (u.searchParams.get('select') ?? '').split(',');
        if (nom === 'factures' && choisies.includes('extraction')) lignes = lignes.map((l) => ({ id: l.id, extraction: l.extraction }));
        else lignes = lignes.map((l) => { const { extraction, ...r } = l; return r; });
        const debut = Number(u.searchParams.get('offset') || 0);
        const part = lignes.slice(debut);
        return rep(part, 200, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, { factures: FACTURES(), articles: ARTICLES, rapprochements: RAPPROCHEMENTS, lignesPrix: LIGNES_PRIX(), panne: false, ...options });
}

const menu = (page) => page.locator('.menu .menu-groupe[data-bloc="achats"]');
const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const compteur = (page, chemin) => entree(page, chemin).locator('[data-role="compteur-menu"]');
/** Après qu'un écran a éteint le filtre de son adresse : l'entrée sans filtre est allumée, le raccourci ne l'est plus (relecture Fable de la PR 875). */
async function allumee(page, sansFiltre, raccourci) {
  await expect(entree(page, sansFiltre)).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, raccourci)).not.toHaveAttribute('aria-current', 'page');
}
async function ouvrirMenu(page, { elargir = true } = {}) {
  if (estTelephone(page)) { if (!(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click(); return; }
  // Ordinateur : menu élargi (titres et mots visibles, comme le dessin) ; le menu replié est vérifié à part (test 5).
  if (elargir && (await page.locator('.coquille[data-menu="replie"]').count())) await page.getByRole('button', { name: 'Afficher le menu' }).click();
}
async function ouvrir(page, route = 'achatsfournisseurs/liste', options = {}) {
  await connecter(page, undefined, { route });
  await ouvrirMenu(page, options);
  if (route !== 'reglages') await expect(menu(page)).toBeVisible(); // les Réglages ne sont dans aucun module : le menu montré reste le dernier
}

test('5 le bloc « Achats » est déplié par familles, dans l\'ordre du dessin : vues décalées sous Factures, Prix et Articles, puis Fournisseurs, Chantiers et « Tableau de bord des achats » ; même menu sur téléphone', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  if (!estTelephone(page)) {
    // Menu masqué : il reste la colonne des modules ; survoler « Achats » montre les mêmes entrées, par-dessus la page. Tout tient dans la hauteur.
    await page.getByRole('button', { name: 'Masquer le menu' }).click();
    await page.mouse.move(900, 500);
    await expect(menu(page)).toBeHidden();
    await montrerModule(page, 'achats');
    await expect(compteur(page, 'achatsarticles/liste/suggestions')).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('.menu-compte').getBoundingClientRect().bottom)).toBeLessThanOrEqual(900);
    // Les noms de familles restent lisibles ; les icônes sont toutes différentes, et alignées dans une famille.
    await expect(menu(page).locator('.menu-titre-rubrique').first()).toBeVisible();
    expect(new Set(await menu(page).locator('.menu-entree').evaluateAll((a) => a.map((x) => x.querySelector('.icone').innerHTML))).size).toBe(11); // 235 : + « Bons de livraison » ; 195 : + « Rapports » ; L6 : « Chantiers » a son module
    expect(new Set(await menu(page).locator('.menu-section-titree .menu-entree .icone').evaluateAll((a) => a.map((x) => Math.round(x.getBoundingClientRect().left)))).size).toBe(1);
    await capturer(page, info, '5-menu-replie');
    await ouvrirMenu(page);
  }
  await expect(menu(page).locator('.menu-titre-rubrique')).toHaveText(['Factures', 'Livraisons', 'Prix', 'Articles']);
  await expect(menu(page).locator('.menu-entree > .menu-texte')).toHaveText(['En cours', 'Toutes', 'Historique', 'Bons de livraison', 'Prix en hausse', 'Négociations', 'Liste', 'À rapprocher', 'Fournisseurs', 'Tableau de bord des achats', 'Rapports']);
  // Toujours déplié : les 10 vues sont visibles sans rien ouvrir ; celles d'une famille sont décalées, les entrées seules ne le sont pas.
  for (const e of await menu(page).locator('.menu-entree').all()) await expect(e).toBeVisible();
  const gauche = (chemin) => entree(page, chemin).locator('.icone').evaluate((x) => Math.round(x.getBoundingClientRect().left));
  expect(await gauche('achatsfactures/liste')).toBeGreaterThan(await gauche('achatsfournisseurs/liste')); // le retrait est petit : le menu est étroit à côté de la colonne
  expect(await gauche('achatsarticles/liste/suggestions')).toBe(await gauche('achatsfactures/liste'));
  await expect(menu(page)).not.toContainText('Tableau de bord 2');
  await expect(entree(page, 'achatsarticles/liste')).toHaveAttribute('href', /#\/achatsarticles\/liste$/);
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('href', /#\/achatsfactures\/liste$/);
  await expect(compteur(page, 'achatsfactures/liste/a-examiner')).toBeVisible(); // les nombres arrivent après le premier affichage
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toBeVisible();
  await expect(compteur(page, 'achatsarticles/liste/suggestions')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, '5-menu');
  await montrerEntree(page, 'tableauachats/tableau'); await entree(page, 'tableauachats/tableau').click();
  await expect(page).toHaveURL(/#\/tableauachats\/tableau$/);
  await ouvrirMenu(page);
  await expect(entree(page, 'tableauachats/tableau')).toHaveAttribute('aria-current', 'page');
});

test('1 « Factures en cours » : nombre jaune des factures à examiner ; le clic ouvre la liste sur la vue « Factures en cours » ; « Vue ▾ » → « Factures » change l\'adresse sans entrée d\'historique ; retour arrière', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const c = compteur(page, 'achatsfactures/liste/a-examiner');
  await expect(c).toHaveText(new RegExp(`^${NB_A_EXAMINER()}`));
  await expect(c).toHaveClass(/menu-compteur-jaune/);
  await capturer(page, info, '1-nombre-factures');
  await montrerEntree(page, 'achatsfactures/liste/a-examiner'); await entree(page, 'achatsfactures/liste/a-examiner').click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste\/a-examiner$/);
  const titre = page.getByRole('heading', { level: 1 });
  await expect(titre).toContainText('Factures en cours');
  await expect(page.locator('.kanban')).toHaveCount(0); // la page à vues : pas de Kanban (D5)
  await expect(page.locator('[data-phase="acceptee"], [data-colonne="acceptee"]')).toHaveCount(0);
  await ouvrirMenu(page);
  await expect(entree(page, 'achatsfactures/liste/a-examiner')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfactures/liste')).not.toHaveAttribute('aria-current', 'page'); // une seule entrée allumée : la plus précise
  await capturer(page, info, '1-factures-filtre');
  if (estTelephone(page)) await page.keyboard.press('Escape');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Toutes les factures', exact: true }).click();
  await expect(titre).toContainText(/factures/i);
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  await allumee(page, 'achatsfactures/liste', 'achatsfactures/liste/a-examiner');
  // le raccourci rallume la vue « Factures en cours » (le menu n'est pas resté sur l'ancienne adresse)
  await ouvrirMenu(page);
  await montrerEntree(page, 'achatsfactures/liste/a-examiner'); await entree(page, 'achatsfactures/liste/a-examiner').click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste\/a-examiner$/);
  await expect(titre).toContainText('Factures en cours');
  if (estTelephone(page)) await page.keyboard.press('Escape');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Toutes les factures', exact: true }).click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  // Retour arrière : une entrée d'historique par clic du menu, jamais une de plus pour le choix de la vue (l'entrée remplacée garde l'adresse de la vue).
  await page.goBack();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste$/);
});

test('1 une adresse de vue collée dans un autre onglet ouvre le même état (vue « Factures en cours »)', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'achatsfactures/liste/a-examiner' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Factures en cours');
});

test('LA-3 plus aucune entrée « à venir » (« Rapprochement BL », « Factures », « Comptes » retirées du menu le 23/12/2026) : chaque entrée est un lien ; aucun nom coupé', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(menu(page)).not.toContainText(/à venir|Rapprochement/);
  expect(await menu(page).locator('.menu-entree').evaluateAll((l) => l.map((e) => e.tagName))).toEqual(Array(11).fill('A')); // 235 : + « Bons de livraison » ; 195 : + « Rapports » ; L6 : « Chantiers » a son module
  await expect(compteur(page, 'achatsarticles/liste/suggestions')).toBeVisible(); // avec les nombres, qui prennent de la place à droite
  // aucun nom coupé : chaque mot, mesuré à sa vraie largeur, tient dans la place du nom (une fois le menu élargi : l'ouverture est animée)
  await expect.poll(() => menu(page).locator('.menu-entree > .menu-texte').evaluateAll((l) => l.filter((e) => {
    const g = document.createRange(); g.selectNodeContents(e);
    const boite = e.getBoundingClientRect();
    return !(boite.width > 0 && [...g.getClientRects()].every((r) => r.right <= boite.right + 1));
  }).map((e) => e.textContent))).toEqual([]);
});

test('3 C8-3 « Prix en hausse » : le nombre seul des hausses à décider (compté par la base) ; le clic ouvre la liste des articles sur la vue « À décider » ; la visite ne remet pas le nombre à zéro', async ({ page }, info) => {
  // Plan C8 (dessin validé par Jérôme le 30/11/2026, point 1) : le menu compte v_hausses_a_traiter (hausses Poids € A sans décision à jour), sans lire une ligne d'achat.
  await poserBase(page, { aTraiter: [{ article_fournisseur_id: 'h1' }, { article_fournisseur_id: 'h3' }] });
  await ouvrir(page);
  const c = compteur(page, 'tableauachats/prix-en-hausse');
  await expect(c.locator('[aria-hidden="true"]')).toHaveText('2'); // le nombre seul (plus « N nouvelles »)
  await expect(c.locator('.menu-compteur-mot')).toHaveCount(0);
  await expect(c.locator('.sr-only')).toHaveText('2 hausses à décider'); // la phrase entière pour les lecteurs d'écran
  await expect(c).toHaveClass(/menu-compteur-jaune/);
  const lectures = await page.evaluate(() => window.__requetes.map((r) => r.chemin));
  expect(lectures).toContain('/rest/v1/v_hausses_a_traiter');
  expect(lectures).not.toContain('/rest/v1/v_td_prix_lignes'); // le menu ne lit plus les lignes d'achat
  await capturer(page, info, 'C8-3-nombre-hausses');
  await montrerEntree(page, 'tableauachats/prix-en-hausse'); await entree(page, 'tableauachats/prix-en-hausse').click();
  await expect(page).toHaveURL(/#\/tableauachats\/prix-en-hausse$/);
  await expect(page.locator('.ta-onglets')).toHaveCount(0); // la liste des articles, plus un onglet du tableau de bord
  const prix = page.locator('.ta-grille[data-onglet="prix"]');
  const boutonVue = prix.locator('[data-action="ouvrir-vues"]');
  await expect(boutonVue).toContainText('À décider'); // la page à vues : la vue « À décider » est celle de l'adresse du menu
  await expect(prix.locator('tr[data-groupe]')).toHaveCount(2);
  await ouvrirMenu(page);
  await expect(c).toHaveText(/^2/); // la visite ne change rien : le nombre baisse quand une décision est prise
  await capturer(page, info, 'C8-3-prix-a-traiter');
  if (estTelephone(page)) await page.keyboard.press('Escape');
  await boutonVue.click();
  await page.locator('#menu-vues').getByRole('menuitem', { name: 'Tous les prix', exact: true }).click();
  await expect(boutonVue).toContainText('Tous les prix');
  await expect(page).toHaveURL(/#\/tableauachats\/prix-en-hausse\/tous$/);
  await ouvrirMenu(page);
  await expect(entree(page, 'tableauachats/prix-en-hausse')).toHaveAttribute('aria-current', 'page'); // la vue reste dans la famille « Prix en hausse »
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await ouvrirMenu(page);
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toHaveText(/^2/);
});

test('3 C8-3 cas vide : aucune hausse à décider = coche verte', async ({ page }, info) => {
  await poserBase(page, { aTraiter: [] });
  await ouvrir(page);
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toHaveText(/^✓/);
  await capturer(page, info, 'C8-3-coche');
});

test('3 C8-3 cas d’erreur : v_hausses_a_traiter absente (base en 043) : aucun compteur pour « Prix en hausse », les autres restent', async ({ page }, info) => {
  await poserBase(page, { sansATraiter: true });
  await ouvrir(page);
  await expect(compteur(page, 'achatsfactures/liste/a-examiner')).toBeVisible();
  await attendreCalme(page);
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toBeHidden();
  await capturer(page, info, 'C8-3-vue-absente');
});

test('4 « Articles à rapprocher » : nombre gris des suggestions de l\'IA ; le clic ouvre Articles avec « Suggestions IA à valider » allumé', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const c = compteur(page, 'achatsarticles/liste/suggestions');
  await expect(c).toHaveText(/^IA 2/); // mots du dessin : « IA 94 »
  await expect(c).toHaveClass(/menu-compteur-gris/);
  await capturer(page, info, '4-nombre-articles');
  await montrerEntree(page, 'achatsarticles/liste/suggestions'); await entree(page, 'achatsarticles/liste/suggestions').click();
  await expect(page).toHaveURL(/#\/achatsarticles\/liste\/suggestions$/);
  await expect(page.locator('[data-filtre="suggere"]')).toHaveAttribute('aria-pressed', 'true');
  await attendreCalme(page);
  await capturer(page, info, '4-articles-filtre');
  await page.locator('[data-filtre="suggere"]').click();
  await expect(page.locator('[data-filtre="suggere"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveURL(/#\/achatsarticles\/liste$/);
  await allumee(page, 'achatsarticles/liste', 'achatsarticles/liste/suggestions');
});

test('10 nombre 0 = coche verte (jamais « 0 ») ; lecture en échec = rien du tout (ni 0, ni ✓)', async ({ page }, info) => {
  await poserBase(page, { factures: FACTURES().map((f) => ({ ...f, statut: f.statut === 'a_valider' ? 'acceptee' : f.statut })) });
  await ouvrir(page);
  const c = compteur(page, 'achatsfactures/liste/a-examiner');
  await expect(c).toHaveText(/^✓/);
  await expect(c).toHaveClass(/menu-compteur-ok/);
  await expect(c).toContainText('rien à faire');
  await capturer(page, info, '10-coche-verte');
});

test('10 lecture en échec : aucun compteur n\'est montré', async ({ page }, info) => {
  await poserBase(page, { panne: true });
  await ouvrir(page);
  await expect.poll(() => page.evaluate(() => window.__requetes.length)).toBeGreaterThan(0);
  await attendreCalme(page);
  await expect(menu(page).locator('[data-role="compteur-menu"]:visible')).toHaveCount(0);
  await expect(menu(page).locator('[data-role="compteur-menu"]')).toHaveCount(4);
  await capturer(page, info, '10-erreur-rien');
});

// PERF1 · P2 (16/12/2026) : les chiffres du menu en UN appel à la porte (action `compteurs_menu`) ; les tests ci-dessus gardent la porte d'avant (404) et vérifient le repli.
/** Lectures de tables faites POUR les compteurs du menu (les colonnes qu'ils lisent) : il n'en faut plus aucune quand la porte connaît l'action. */
const LECTURES_COMPTEURS = (r) => (r.chemin === '/rest/v1/factures' && r.select === 'id') || (r.chemin === '/rest/v1/articles_fournisseur' && r.select === 'id')
  || ['/rest/v1/rapprochements_articles', '/rest/v1/v_hausses_a_traiter', '/rest/v1/v_courrier_compteurs', '/rest/v1/v_negociations_etats', '/rest/v1/v_negociations', '/rest/v1/v_discussions'].includes(r.chemin);
const SERVEUR = { 'achats.factures-a-examiner': 6, 'achats.hausses-a-traiter': 2, 'achats.negociations-fournisseurs': 3, 'achats.articles-suggestions': 5 };

test('P2.1 au montage du menu : UNE requête /action/compteurs_menu pour tous les compteurs, aucune lecture de table pour eux ; les chiffres du serveur s’affichent', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement (pas de version téléphone, décision du 01/12/2026)');
  await poserBase(page, { compteursServeur: SERVEUR });
  await ouvrir(page, 'reglages');
  await page.getByRole('button', { name: 'Masquer le menu' }).click(); // Achats se montre par survol : la page (et ses lectures) ne change pas
  await montrerModule(page, 'achats');
  await expect(compteur(page, 'achatsfactures/liste/a-examiner')).toContainText('6');
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toContainText('2');
  await expect(compteur(page, 'achatsfournisseurs/liste/negociations')).toContainText('3');
  await expect(compteur(page, 'achatsarticles/liste/suggestions')).toContainText('5');
  await attendreCalme(page);
  const requetes = await page.evaluate(() => window.__requetes);
  const actions = requetes.filter((r) => r.chemin === '/action/compteurs_menu');
  expect(actions).toHaveLength(1);
  expect([...actions[0].corps.cles].sort()).toEqual(Object.keys(SERVEUR).sort());
  expect(requetes.filter(LECTURES_COMPTEURS)).toEqual([]);
  await capturer(page, info, 'P2.1-un-seul-appel');
});

test('P2.2 compteur inconnu du serveur (null) : pastille vide, jamais 0 ni ✓ ; les autres chiffres restent', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement (pas de version téléphone, décision du 01/12/2026)');
  await poserBase(page, { compteursServeur: { ...SERVEUR, 'achats.hausses-a-traiter': null, 'achats.articles-suggestions': 0 } });
  await ouvrir(page, 'reglages');
  await page.getByRole('button', { name: 'Masquer le menu' }).click(); // Achats se montre par survol : la page (et ses lectures) ne change pas
  await montrerModule(page, 'achats');
  await expect(compteur(page, 'achatsfactures/liste/a-examiner')).toContainText('6');
  await expect(compteur(page, 'achatsarticles/liste/suggestions')).toHaveText(/^✓/); // 0 = coche verte
  await attendreCalme(page);
  await expect(compteur(page, 'tableauachats/prix-en-hausse')).toBeHidden();
  await expect(entree(page, 'tableauachats/prix-en-hausse')).toHaveAttribute('data-compteur', '');
  expect((await page.evaluate(() => window.__requetes)).filter(LECTURES_COMPTEURS)).toEqual([]); // pas de « seconde chance » par les anciennes lectures
  await capturer(page, info, 'P2.2-pastille-vide');
});

test('11 menu masqué puis survolé = les mêmes entrées que le menu montré (décision du 02/12/2026) ; sur une fenêtre de 1440 x 800 toutes sont atteignables et le bouton du compte reste visible', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement (pas de version téléphone, décision du 01/12/2026)');
  await page.setViewportSize({ width: 1440, height: 800 });
  await poserBase(page);
  await ouvrir(page);
  const lire = () => menu(page).locator('.menu-entree:visible').evaluateAll((l) => l.map((e) => e.dataset.chemin));
  const montre = await lire();
  expect(montre).toHaveLength(11); // 235 : + « Bons de livraison » ; 195 : + « Rapports » ; L6 : « Chantiers » a son module
  expect(montre).toContain('achatsarticles/liste');
  await page.getByRole('button', { name: 'Masquer le menu' }).click();
  await page.mouse.move(900, 500);
  await expect(menu(page)).toBeHidden();
  await montrerModule(page, 'achats');
  expect(await lire()).toEqual(montre);
  for (const e of await menu(page).locator('.menu-entree').all()) {
    await e.scrollIntoViewIfNeeded();
    await expect(e).toBeInViewport();
  }
  // Chaque module de la colonne se laisse amener dans la vue, sans passer sous le bouton du compte, qui reste dans la fenêtre.
  for (const m of await page.locator('.menu-module').all()) {
    await m.scrollIntoViewIfNeeded();
    await expect(m).toBeInViewport();
  }
  const compte = await page.evaluate(() => document.querySelector('.menu-compte').getBoundingClientRect());
  expect(compte.bottom).toBeLessThanOrEqual(800);
  expect(await page.evaluate(() => document.querySelector('.menu-modules').getBoundingClientRect().bottom)).toBeLessThanOrEqual(compte.top + 1);
  await capturer(page, info, '11-menu-replie-1440x800');
});
