// Rapport des achats par catégorie (195, 24/12/2026, dessin « rapport par catégorie ») : l'écran « Rapports » des Achats. Critères de l'écran R5-E1 à R5-E7.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase) : aucun appel réseau réel. Données fictives, calculées à partir d'aujourd'hui.
// Captures dans tests/e2e/captures/tableauachats-rapport/ (non commitées).
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument, attendreCalme, estTelephone } from './outils.js';

const NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const decalerMois = (mois, n) => new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const nomMois = (mois) => `${NOMS[Number(mois.slice(5, 7)) - 1]} ${mois.slice(0, 4)}`;
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const AUJOURDHUI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const COURANT = `${AUJOURDHUI.slice(0, 7)}-01`;
const MOIS = decalerMois(COURANT, Number(AUJOURDHUI.slice(8, 10)) >= 10 ? -1 : -2);
const PRECEDENT = decalerMois(MOIS, -1);
const VIDE = decalerMois(MOIS, -3);

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats-rapport/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: true, animations: 'disabled' });
const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const ROUTE = 'tableauachats/rapports';

/** Ce que rend la base : des rangées par mois et par ligne. Le mois VIDE n'a rien ; « premier_mois » ouvre la liste des mois. */
function rangees() {
  const r = (mois, ligne, montant, controle = 0) => ({ mois, ligne, montant_ht: montant, a_controler_ht: controle || null, factures: 1 });
  return [
    { mois: decalerMois(MOIS, -14), ligne: 'premier_mois', montant_ht: null, a_controler_ht: null, factures: null },
    r(MOIS, 'materiaux', 18450.4, 2400), r(MOIS, 'fournitures', 1230), r(MOIS, 'outils', 640), r(MOIS, 'sous_traitants', 5200), r(MOIS, 'aucun_chantier', 310), r(MOIS, 'a_choisir', 1180),
    r(MOIS, 'locations', 100), r(MOIS, 'locations', -100),
    r(PRECEDENT, 'materiaux', 16900), r(PRECEDENT, 'engins', 900), r(PRECEDENT, 'autres', 220), r(PRECEDENT, 'a_choisir', 400),
    r(decalerMois(MOIS, -2), 'equipements', 2100),
    { mois: MOIS, ligne: 'sans_montant', montant_ht: null, a_controler_ht: null, factures: 2 },
  ];
}

/** Ce que rend 203 pour la ligne « à choisir » du mois : les quatre sortes de rangées du dessin ; le total (1 180 €) est celui de la ligne jaune. */
function factures() {
  const f = (id, fournisseur, jour, ht, ligne, plus = {}) => ({ facture_id: id, numero: id, fournisseur_affiche: fournisseur, date_facture: jour, date_ref: jour, type_document: 'facture',
    statut: 'a_valider', montant_ht: ht, montant_ligne: ligne, montant_reste: null, sans_ligne: false, ...plus });
  const j = (n) => `${MOIS.slice(0, 8)}${n}`;
  return [
    f('f1', 'Fournisseur Bleu', j('18'), 640, 640),
    f('f2', 'Fournisseur Vert', j('12'), 300, 300, { sans_ligne: true }),
    f('f3', 'Fournisseur Jaune', j('07'), 950, 140, { montant_reste: 140 }),
    f('f4', 'Fournisseur Gris', j('03'), 100, 100, { date_facture: null }),
  ];
}

/** `modes` : panne | absente (base sans 195) | illisible | vide (aucun achat) ; pour la liste (203) : listePanne | listeAbsente | listeIllisible | listeVide. */
async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(([donnees, m, liste]) => {
    window.__lectures = [];
    window.__listes = [];
    window.__mode = { ...m };
    const rep = (statut, data) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        if (u.pathname === '/rest/v1/rpc/rapport_categories_factures') {
          window.__listes.push(JSON.parse(init.body || '{}'));
          if (window.__mode.listePanne) return rep(500, { message: 'panne simulée' });
          if (window.__mode.listeAbsente) return rep(404, { code: 'fonction_inconnue', message: 'Fonction inconnue' });
          if (window.__mode.listeIllisible) return rep(200, [{ facture_id: 'x', montant_ligne: 100 }]);
          return rep(200, window.__mode.listeVide ? [] : liste);
        }
        if (u.pathname !== '/rest/v1/rpc/rapport_categories_achat') return rep(200, []);
        const corps = JSON.parse(init.body || '{}');
        window.__lectures.push(corps);
        if (window.__mode.panne) return rep(500, { message: 'panne simulée' });
        if (window.__mode.absente) return rep(404, { code: 'fonction_inconnue', message: 'Fonction inconnue' });
        if (window.__mode.illisible) return rep(200, [{ mois: corps.p_au, ligne: 'inconnue', montant_ht: 1 }]);
        const lignes = window.__mode.vide ? [] : donnees.filter((x) => x.ligne === 'premier_mois' || (x.mois >= corps.p_du && x.mois <= corps.p_au));
        return rep(200, lignes);
      },
    };
  }, [rangees(), modes, factures()]);
}
const ouvrir = async (page, route = ROUTE) => {
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Rapport des achats', level: 1, exact: true })).toBeVisible();
};
const tableau = (page) => page.locator('[data-role="rapport-tableau"]');
const cases = (page, code) => tableau(page).locator(`tr[data-ligne="${code}"] td`);
const lectures = (page) => page.evaluate(() => window.__lectures);

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'ordinateur', 'écran d’ordinateur seulement'); });

test('R5-E1 le menu : « Rapports » juste sous le tableau de bord, allumé seul sur son écran', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  if (!estTelephone(page) && (await page.locator('.coquille[data-menu="replie"]').count())) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  await expect(page.locator('.menu .menu-groupe[data-bloc="achats"] .menu-section:not([data-rubrique]) .menu-entree > .menu-texte')).toHaveText(['Fournisseurs', 'Chantiers', 'Tableau de bord des achats', 'Rapports']);
  await expect(page.locator('.menu .menu-entree[data-chemin="tableauachats/rapports"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu .menu-entree[data-chemin="tableauachats/tableau"]')).not.toHaveAttribute('aria-current', 'page');
  await capturer(page, info, 'E1-menu');
});

test('R5-E2 @smoke l’écran : dix lignes, trois colonnes, le mois terminé, la ligne jaune, les phrases, sans rouge', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(tableau(page).locator('thead th')).toHaveText(['Catégorie', majuscule(nomMois(MOIS)), new RegExp(`^${majuscule(nomMois(PRECEDENT))}\\s*mois précédent$`), new RegExp(`^Année ${MOIS.slice(0, 4)}`)]);
  await expect(tableau(page).locator('tbody tr')).toHaveCount(11);
  await expect(cases(page, 'materiaux').nth(0)).toHaveText(/^18\s450\s€$/);
  await expect(cases(page, 'equipements').nth(0)).toHaveText('–');
  await expect(cases(page, 'locations').nth(0)).toHaveText(/^0\s€$/);
  await expect(cases(page, 'total').nth(0)).toHaveText(/^27\s010\s€$/);
  await expect(page.locator('[data-role="arrete"]')).toHaveText(/^Dernier mois terminé, arrêté au 10 /);
  await expect(page.locator('[data-role="a-controler"]')).toHaveText(/^2\s400\s€ de factures encore à contrôler$/); // surligné comme sur le dessin
  await expect(page.locator('[data-role="sans-montant"]')).toContainText('2 factures');
  await expect(page.locator('[data-role="rapport-pied"]')).toContainText('Les avoirs comptent en moins.');
  const info1 = page.locator('tr[data-ligne="aucun_chantier"] th [tabindex], tr[data-ligne="aucun_chantier"] th button').first();
  await info1.focus();
  await expect(page.getByText('Un achat rangé sur “Aucun chantier” n’a pas besoin de catégorie.', { exact: false }).first()).toBeVisible();
  await capturer(page, info, 'E2-rapport-sombre');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; document.activeElement?.blur(); });
  await capturer(page, info, 'E2-rapport-clair');
  expect((await lectures(page)).length).toBe(1);
});

test('R5-E3 changer de mois (liste et flèches), l’adresse suit sans rechargement, le mois en cours a son bandeau', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(tableau(page)).toBeVisible();
  await page.evaluate(() => { window.__temoin = 1; });
  await page.locator('[data-action="mois-avant"]').click();
  await expect(tableau(page).locator('thead th').nth(1)).toHaveText(majuscule(nomMois(PRECEDENT)));
  expect(await page.evaluate(() => location.hash)).toContain(`mois=${PRECEDENT.slice(0, 7)}`);
  await expect(page.locator('[data-role="arrete"]')).toHaveText('');
  await page.locator('[data-role="choix-mois"]').selectOption(COURANT);
  await expect(page.locator('[data-role="mois-en-cours"]')).toHaveText(new RegExp(`^${majuscule(nomMois(COURANT))} n’est pas terminé`));
  await expect(page.locator('[data-action="mois-apres"]')).toBeDisabled();
  await capturer(page, info, 'E3-mois-en-cours');
  expect(await page.evaluate(() => window.__temoin)).toBe(1);
  expect((await lectures(page)).length).toBe(3);
});

test('R5-E4 un mois sans achat, puis un espace vide', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page, `${ROUTE}?mois=${VIDE.slice(0, 7)}`);
  await expect(page.locator('[data-role="aucune-facture"]')).toHaveText(new RegExp(`^Aucune facture datée d(e |’)${nomMois(VIDE)}\\.$`));
  await expect(tableau(page).locator('tbody tr')).toHaveCount(11);
  await expect(cases(page, 'total').nth(0)).toHaveText('–');
  await capturer(page, info, 'E4-mois-vide');
  await page.evaluate(() => { window.__mode = { vide: true }; });
  await page.locator('[data-role="choix-mois"]').selectOption(MOIS);
  await expect(page.locator('[data-role="aucune-facture"]')).toBeVisible();
  await expect(tableau(page).locator('tbody td', { hasText: '€' })).toHaveCount(0);
  await expect(page.locator('[data-role="choix-mois"] option')).toHaveCount(MOIS === decalerMois(COURANT, -1) ? 2 : 3);
});

for (const [mode, texte, nom] of [
  ['panne', 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.', 'E5-panne'],
  ['illisible', 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.', 'E5-illisible'],
  ['absente', 'Les catégories ne sont pas encore installées dans cette base.', 'E5-sans-categories'],
]) {
  test(`R5-E5 ${mode} : la phrase, aucun tableau, aucun chiffre, bouton éteint`, async ({ page }, info) => {
    await poserBase(page, { [mode]: true });
    await ouvrir(page);
    await expect(page.getByText(texte)).toBeVisible();
    await expect(tableau(page)).toHaveCount(0);
    await expect(page.locator('.page-rapport .rap-corps')).not.toContainText('€');
    await expect(page.locator('[data-action="telecharger-rapport"]')).toBeDisabled();
    await expect(page.locator('.menu .menu-entree[data-chemin="tableauachats/rapports"]')).toHaveCount(1);
    await capturer(page, info, nom);
  });
}

test('R5-E6 un clic sur « Catégorie à choisir » ouvre la liste des factures comptées ; les autres lignes ne mènent nulle part', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(tableau(page).locator('a')).toHaveCount(1);
  await tableau(page).locator('[data-action="a-categoriser"]').click();
  await expect(page).toHaveURL(new RegExp(`tableauachats/rapports/a-choisir\\?mois=${MOIS.slice(0, 7)}`));
});

const ecranListe = (page) => page.locator('[data-role="rapport-a-choisir"]');
const liste = (page) => page.locator('[data-role="a-choisir-tableau"]');
const ROUTE_LISTE = `${ROUTE}/a-choisir?mois=${MOIS.slice(0, 7)}`;
const ouvrirListe = async (page) => {
  await connecter(page, undefined, { route: ROUTE_LISTE });
  await expect(page.locator('[data-role="a-choisir-pastille"]')).toBeVisible();
};

test('R5b-E1 l’écran du dessin : pastille, quatre colonnes, les quatre sortes de rangées, case jaune, total de la ligne jaune, sans rouge', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await poserBase(page);
  await ouvrirListe(page);
  await expect(page.locator('[data-role="a-choisir-pastille"] > span').first()).toHaveText(`Catégorie à choisir · ${majuscule(nomMois(MOIS))}`);
  await expect(page.getByRole('button', { name: 'Revenir au rapport' })).toBeVisible();
  await expect(liste(page).locator('thead th')).toHaveText(['Date', 'Fournisseur', 'Montant HT', 'À choisir']);
  const rangees_ = liste(page).locator('tr[data-facture]');
  await expect(rangees_).toHaveCount(4);
  await expect(rangees_.nth(0).locator('td').first()).toHaveText(`18/${MOIS.slice(5, 7)}`);
  await expect(rangees_.nth(0).locator('[data-raison]')).toHaveCount(0);
  await expect(rangees_.nth(1).locator('[data-raison]')).toHaveText('Aucune ligne lue sur la facture');
  await expect(rangees_.nth(2).locator('[data-raison]')).toHaveText('Les lignes sont rangées, mais il reste un écart avec le total');
  await expect(rangees_.nth(2).locator('td').nth(2)).toHaveText(/^950\s€$/);
  await expect(rangees_.nth(2).locator('td').nth(3)).toHaveText(/^140\s€$/);
  await expect(rangees_.nth(3).locator('td').first()).toHaveText('sans date');
  await expect(rangees_.nth(3).locator('[data-raison]')).toHaveText('Comptée au jour où elle est arrivée');
  await expect(liste(page).locator('[data-role="a-choisir-total"] th')).toHaveText('Total (le même que dans le rapport)');
  await expect(liste(page).locator('[data-role="a-choisir-total"] td')).toHaveText(/^1\s180\s€$/); // le montant de la ligne jaune (R5-E2)
  const fond = (sel) => liste(page).locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('td.rap-case')).not.toBe(await fond('tr[data-facture] td:first-child'));
  expect(await page.evaluate(() => window.__listes)).toEqual([{ p_mois: MOIS, p_ligne: 'a_choisir' }]);
  await capturer(page, info, 'R5b-E1-liste-sombre');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, info, 'R5b-E1-liste-clair');
});

test('R5b-E2 ligne jaune → la liste ; ✕ → le rapport du même mois ; clic sur une rangée → la fiche ; « Rapports » seule allumée', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await poserBase(page);
  await ouvrir(page, `${ROUTE}?mois=${MOIS.slice(0, 7)}`);
  await capturer(page, info, 'R5b-E2-1-rapport');
  await tableau(page).locator('[data-action="a-categoriser"]').click();
  await expect(liste(page)).toBeVisible();
  if (!estTelephone(page) && (await page.locator('.coquille[data-menu="replie"]').count())) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  await expect(page.locator('.menu .menu-entree[aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('.menu .menu-entree[data-chemin="tableauachats/rapports"]')).toHaveAttribute('aria-current', 'page');
  await capturer(page, info, 'R5b-E2-2-liste');
  await page.getByRole('button', { name: 'Revenir au rapport' }).click();
  await expect(tableau(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`tableauachats/rapports\\?mois=${MOIS.slice(0, 7)}`));
  await tableau(page).locator('[data-action="a-categoriser"]').click();
  await liste(page).locator('tr[data-facture="f2"] td').nth(2).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/f2/);
});

for (const [mode, texte, nom] of [
  ['listeVide', null, 'R5b-E3-vide'],
  ['listePanne', 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.', 'R5b-E3-panne'],
  ['listeIllisible', 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.', 'R5b-E3-illisible'],
  ['listeAbsente', 'Cette liste n’est pas encore installée dans cette base.', 'R5b-E3-absente'],
]) {
  test(`R5b-E3 ${mode} : la bonne phrase, aucun tableau, aucun chiffre`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await poserBase(page, { [mode]: true });
    await ouvrirListe(page);
    await expect(page.getByText(texte ?? `Aucune catégorie à choisir pour ${nomMois(MOIS)}.`)).toBeVisible();
    await expect(liste(page)).toHaveCount(0);
    await expect(ecranListe(page)).not.toContainText('€');
    if (mode === 'listeAbsente') {
      await expect(ecranListe(page)).toContainText('(cette liste peut en oublier)');
      await capturer(page, info, nom);
      await page.getByRole('link', { name: 'Voir les factures du mois dont les catégories restent à faire' }).click();
      await expect(page).toHaveURL(new RegExp(`achatsfactures/liste\\?.*date_du=${MOIS}.*categories_faites=a_faire`));
    } else await capturer(page, info, nom);
  });
}

test('R5-E7 « Télécharger le tableau » : le nom du fichier et les montants au centime', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(tableau(page)).toBeVisible();
  await attendreCalme(page);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="telecharger-rapport"]').click()]);
  expect(fichier.suggestedFilename()).toBe(`rapport-achats-categories-${MOIS.slice(0, 7)}.csv`);
  const contenu = readFileSync(await fichier.path(), 'utf8');
  expect(contenu).toContain('Matériaux;18450,40;16900,00;');
  expect(contenu).toContain('dont à contrôler;2400,00;');
});
