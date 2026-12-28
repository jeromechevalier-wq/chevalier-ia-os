// Module « Rentabilité chantier » (24/12/2026) : la fiche d'un chantier en mode autonome. Un test par critère (RC2-E1 à RC2-E13). Aucun réseau réel : tests/e2e/_faux-rentabilite.js.
// Le module s'allume par le champ `modules` de la maison d'essai seulement. Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, ouvrirMenuUtilisateur, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, facture, FACTURES, ID, couleurTheme } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const ROUTE = `rentabilite/chantier/${ID}`;
test.use({ viewport: { width: 1400, height: 900 } });

async function ouvrir(page, options = {}, { modules = ['achatsfactures', 'rentabilite'], route = ROUTE, email = JEROME, clair = true } = {}) {
  if (modules) await semerModules(modules);
  await poserFauxRentabilite(page, options);
  await connecter(page, email, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  if (clair) await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const r = (page, role) => page.locator(`[data-role="${role}"]`);
const carte = (page, id) => page.locator(`[data-chiffre="${id}"]`);
const valeur = (page, id) => carte(page, id).locator('[data-role="valeur"]');
const detail = (page, id) => carte(page, id).locator('[data-role="detail"]');
const bulle = (zone) => zone.locator('.bouton-info .bulle-info');
const rangee = (page, f) => page.locator(`tr[data-facture="${f.facture_id}"]`);
const historique = (page) => page.locator('[data-role="historique"] tbody tr[data-ordre]');
const champ = (page) => page.locator('[data-champ="vendu"]');
const enregistrer = (page) => page.locator('[data-action="enregistrer-vendu"]');
const gestes = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/changer')).map((a) => a.corps));
async function changer(page, montant) {
  await page.locator('[data-action="modifier-vendu"]').click();
  await champ(page).fill(montant);
  await enregistrer(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('RC2-E1 les quatre cartes, l’en-tête, les factures de la plus récente à la plus ancienne (L6) ; un clic ouvre la facture', async ({ page }) => {
  await ouvrir(page);
  await expect(page.getByRole('heading', { name: 'Chantier A', level: 1 })).toBeVisible();
  await expect(r(page, 'statut')).toHaveText('En cours');
  await expect(r(page, 'code-client')).toHaveText('CH-0012 · Client 1');
  await expect(page).toHaveTitle('Chantier A');
  await expect(page.locator('.rentabilite-mot')).toHaveText(['Vendu HT', 'Achats', 'Main-d\'œuvre', 'Marge']);
  await expect(valeur(page, 'vendu')).toHaveText('1 000,00 €');
  await expect(detail(page, 'vendu')).toHaveText('saisi ici · depuis le 01/12/2026');
  await expect(valeur(page, 'achats')).toHaveText('300,00 €');
  await expect(detail(page, 'achats')).toHaveText('2 factures · dont sous-traitance 100,00 €');
  // L2 : la main-d'œuvre est comptée ; sans heure saisie, la base rend 0.
  await expect(valeur(page, 'main-oeuvre')).toHaveText('0,00 €');
  await expect(detail(page, 'main-oeuvre')).toHaveText('0 h · saisies ici');
  await expect(valeur(page, 'marge')).toHaveText('700,00 €');
  await expect(detail(page, 'marge')).toHaveText('70,0 % du vendu');
  await expect(page.locator('[data-role="factures"] thead th')).toHaveText(['Date', 'Fournisseur', 'Catégorie', 'Part sur ce chantier', 'Total de la facture', 'Remarque']);
  await expect(page.locator('tr[data-facture] td:first-child')).toHaveText(['09/12/2026', '05/12/2026']); // L6 (D2) : la plus récente d'abord
  await expect(r(page, 'main-oeuvre-vide')).toHaveText('Aucune heure saisie pour ce chantier.');
  // Les quatre cartes sur une ligne, les deux blocs du bas côte à côte, sans défilement horizontal.
  const hauts = await page.locator('[data-chiffre]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(hauts).size).toBe(1);
  const [a, b] = await Promise.all(['bloc-main-oeuvre', 'bloc-vendu'].map((x) => r(page, x).boundingBox()));
  expect(Math.round(a.y)).toBe(Math.round(b.y));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await capturer(page, '1-fiche');
  await rangee(page, facture(9)).click();
  await expect(page).toHaveURL(new RegExp(`#/achatsfactures/chantier/${ID}/${facture(9).facture_id}$`));
  await expect(page).not.toHaveTitle('Chantier A');
});

test('RC2-E1 l’écran ne recalcule rien : des chiffres incohérents sont montrés tels que la base les rend', async ({ page }) => {
  await ouvrir(page, { chiffres: { achats_ht: 111, nb_factures_comptees: 8, marge_ht: 222, marge_pct: 33.3 } });
  await expect(valeur(page, 'marge')).toHaveText('222,00 €');
  await expect(detail(page, 'marge')).toHaveText('33,3 % du vendu');
  await expect(r(page, 'total-qui-compte')).toContainText('Total qui compte · 8 factures');
  await expect(r(page, 'total-qui-compte')).toContainText('111,00 €');
});

test('RC2-E2 vendu absent : « – ⓘ » sur Vendu et Marge, la bulle mot pour mot, les factures sont là', async ({ page }) => {
  await ouvrir(page, { vendus: [] });
  for (const id of ['vendu', 'marge']) {
    await expect(valeur(page, id).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(bulle(carte(page, id))).toHaveText('Vendu non renseigné : saisis-le dans la fiche du chantier.');
    await expect(detail(page, id)).toHaveCount(0);
  }
  await expect(page.locator('tr[data-facture]')).toHaveCount(2);
  await expect(page.locator('[data-action="modifier-vendu"]')).toHaveText('Saisir le vendu');
  await capturer(page, '2-vendu-absent');
});

test('RC2-E3 aucun coût arrivé : Marge en « – ⓘ » ; « 100 » n’apparaît nulle part dans la carte', async ({ page }) => {
  await ouvrir(page, { factures: [] });
  await expect(valeur(page, 'vendu')).toHaveText('1 000,00 €');
  await expect(bulle(carte(page, 'marge'))).toHaveText('Aucun coût arrivé pour l\'instant : la marge ne se calcule pas encore.');
  await expect(carte(page, 'marge')).not.toContainText('100');
  await capturer(page, '3-aucun-cout');
});

test('RC2-E4 marge négative : signe moins, en rouge, et rien d’autre en rouge dans l’écran', async ({ page }) => {
  await ouvrir(page, { factures: [facture(3, { montant_ht: 1250 }), facture(4, { compte: false })] });
  await expect(valeur(page, 'marge')).toHaveText('-250,00 €');
  await expect(detail(page, 'marge')).toHaveText('-25,0 % du vendu');
  for (const zone of [valeur(page, 'marge'), detail(page, 'marge')]) await expect(zone.locator('.rentabilite-surligne')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, '4-marge-negative');
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const rouges = await page.locator('.page-rentabilite, .page-rentabilite *').evaluateAll((els) => els.filter((e) => !e.matches('.rentabilite-surligne')).flatMap((e) => {
      const s = getComputedStyle(e);
      return ['color', 'backgroundColor', 'borderTopColor'].map((p) => s[p]).filter((c) => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && Number(m[1]) > 140 && Number(m[2]) < 160 && Number(m[3]) < 160 && Number(m[1]) - Number(m[2]) > 60 && Number(m[1]) - Number(m[3]) > 60; });
    }));
    expect(rouges, theme).toEqual([]);
    for (const zone of [valeur(page, 'marge'), detail(page, 'marge')]) await expect(zone.locator('.rentabilite-surligne')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  }
});

test('RC2-E5 « Modifier le vendu » : 1 000, puis 1 200, puis 900 : trois lignes, 900 en gras en premier, la marge suit sans recharger', async ({ page }) => {
  await ouvrir(page, { vendus: [] });
  await page.evaluate(() => { window.__temoin = 'même page'; });
  for (const [saisie, marge] of [['1000', '700,00 €'], ['1 200,00', '900,00 €'], ['900', '600,00 €']]) {
    await changer(page, saisie);
    await expect(valeur(page, 'marge')).toHaveText(marge);
  }
  await expect(historique(page)).toHaveCount(3);
  await expect(historique(page).locator('td:nth-child(2)')).toHaveText(['900,00 €', '1 200,00 €', '1 000,00 €']);
  await expect(historique(page).first()).toHaveAttribute('data-en-cours', 'oui');
  const poids = await historique(page).locator('td:nth-child(2)').evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).fontWeight)));
  expect(poids[0]).toBeGreaterThan(poids[1]);
  await expect(historique(page).first()).toContainText('saisi ici');
  await expect(page.locator('[data-action="modifier-vendu"]')).toHaveText('Modifier le vendu');
  expect(await page.evaluate(() => window.__temoin)).toBe('même page');
  await capturer(page, '6-historique');
});

test('RC2-E6 une facture aux contrôles à finir : grisée, mention et bulle, hors du total ; le total est celui de la carte Achats', async ({ page }) => {
  const enAttente = facture(12, { montant_ht: 650, compte: false, categories: ['locations'], sous_traitance_ht: 650 });
  await ouvrir(page, { factures: [enAttente, facture(10, { categories: [] }), ...FACTURES()] });
  const ligne = rangee(page, enAttente);
  await expect(ligne).toHaveAttribute('data-compte', 'non');
  await expect(ligne.locator('[data-role="remarque"]')).toContainText('À valider'); // L6 : la pastille « À valider » (l'explication est dans le ⓘ)
  await expect(bulle(ligne.locator('[data-role="remarque"]'))).toHaveText('Les contrôles de cette facture ne sont pas finis : elle ne compte pas.');
  const couleur = (l) => l.locator('[data-role="montant"]').evaluate((e) => getComputedStyle(e).color);
  expect(await couleur(ligne)).not.toBe(await couleur(rangee(page, facture(9))));
  await expect(valeur(page, 'achats')).toHaveText('400,00 €');
  await expect(detail(page, 'achats')).toHaveText('3 factures · dont sous-traitance 100,00 €');
  await expect(r(page, 'total-qui-compte').locator('td')).toHaveText(['Total qui compte · 3 factures', '400,00 €', '', '']); // L6 : + la colonne « Total de la facture », sans somme
  await capturer(page, '7-ne-compte-pas-et-sans-categorie');
});

test('RC2-E7 les catégories : une, plusieurs, aucune (« – ⓘ » et sa bulle, dont le clic n’ouvre pas la facture) ; un avoir en négatif', async ({ page }) => {
  const [une, deux, aucune] = [facture(1), facture(2, { categories: ['materiaux', 'sous_traitants'] }), facture(3, { categories: [], type_document: 'avoir', montant_ht: -100 })];
  await ouvrir(page, { factures: [aucune, deux, une] });
  await expect(rangee(page, une).locator('[data-role="categorie"]')).toHaveText('Matériaux');
  await expect(rangee(page, deux).locator('[data-role="categorie"]')).toHaveText('Matériaux, Sous-traitants');
  await expect(bulle(rangee(page, aucune).locator('td').nth(2))).toHaveText('Une ligne de cette facture n\'a pas de catégorie : choisis-la dans la fiche de la facture.');
  await expect(rangee(page, aucune).locator('[data-role="montant"]')).toHaveText('-100,00 €');
  await rangee(page, aucune).locator('td').nth(2).locator('.bouton-info').click();
  await expect(page).toHaveURL(new RegExp(`#/${ROUTE}$`));
});

test('RC2-E8 la fenêtre : montants acceptés et refusés, un nombre envoyé, 0 accepté, montant inchangé, refus du serveur dans la fenêtre', ATTENDUES, async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="modifier-vendu"]').click();
  const fenetre = page.getByRole('dialog', { name: 'Modifier le vendu' });
  await expect(fenetre).toContainText('L\'ancien montant reste dans l\'historique.');
  await expect(champ(page)).toHaveValue(/^1\s000,00$/);
  await expect(r(page, 'vendu-probleme')).toBeHidden();
  await capturer(page, '5-fenetre');
  for (const mauvais of ['abc', '', '−5']) {
    await champ(page).fill(mauvais);
    await expect(enregistrer(page)).toBeDisabled();
    await expect(r(page, 'vendu-probleme')).toHaveText('Écris un montant, par exemple 12 500,00.');
    await expect(r(page, 'vendu-probleme')).toBeVisible();
  }
  for (const bon of ['12500.5', '12 500,50']) { await champ(page).fill(bon); await expect(enregistrer(page)).toBeEnabled(); }
  // Refus : la phrase du serveur, la fenêtre reste ouverte.
  await page.evaluate(() => { window.__faux.refus = { statut: 409, code: 'chantier_archive', message: 'Ce chantier est archivé : désarchive-le pour le modifier.' }; });
  await enregistrer(page).click();
  await expect(r(page, 'vendu-refus')).toHaveText('Ce chantier est archivé : désarchive-le pour le modifier.');
  await expect(fenetre).toBeVisible();
  await page.evaluate(() => { window.__faux.refus = null; });
  await enregistrer(page).click();
  await expect(fenetre).toHaveCount(0);
  await expect(valeur(page, 'vendu')).toHaveText('12 500,50 €');
  expect((await gestes(page)).at(-1)).toEqual({ chantier_id: ID, montant_ht: 12500.5 });
  // Le même montant : la fenêtre se ferme, l'historique ne bouge pas.
  await expect(historique(page)).toHaveCount(2);
  await changer(page, '12500,5');
  await expect(historique(page)).toHaveCount(2);
  // 0 : le vendu redevient « non renseigné », la ligne reste dans l'historique.
  await changer(page, '0');
  await expect(historique(page)).toHaveCount(3);
  await expect(historique(page).first()).toContainText('0,00 €');
  for (const id of ['vendu', 'marge']) await expect(valeur(page, id).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(detail(page, 'vendu')).toHaveCount(0);
});

test('RC2-E9 espace relié : les chiffres reçus avec leur origine, aucun bouton « Modifier le vendu » (L3-C10)', async ({ page }) => {
  await ouvrir(page, { chantier: { mode: 'relie' } });
  await expect(page.getByRole('heading', { name: 'Chantier A', level: 1 })).toBeVisible();
  await expect(page.locator('[data-chiffre]')).toHaveCount(4);
  await expect(page.locator('[data-action="modifier-vendu"]')).toHaveCount(0);
  await expect(r(page, 'vendu-relie')).toHaveText('Le vendu vient du logiciel de chantier : il se change là-bas.');
});

test('RC2-E10 cas vide : ni facture, ni vendu, ni heure ; chantier introuvable ; adresse sans identifiant', async ({ page }) => {
  await ouvrir(page, { factures: [], vendus: [] });
  await expect(r(page, 'factures-vide')).toHaveText('Aucune facture sur ce chantier pour l\'instant.');
  await expect(r(page, 'historique-vide')).toHaveText('Aucun vendu saisi pour l\'instant.');
  await expect(r(page, 'main-oeuvre-vide')).toHaveText('Aucune heure saisie pour ce chantier.');
  await expect(r(page, 'total-qui-compte')).toHaveCount(0);
  await expect(detail(page, 'achats')).toHaveText('0 facture');
  await capturer(page, '8-cas-vide');
  for (const route of [ROUTE.replace(/1$/, '2'), 'rentabilite/chantier/abc']) {
    await page.evaluate((x) => { location.hash = `#/${x}`; }, route);
    await expect(page.locator('.page-rentabilite [data-etat="introuvable"]'), route).toHaveText('Ce chantier est introuvable : il a peut-être été retiré.');
  }
  // RC3 : une adresse sans identifiant renvoie à la liste.
  for (const route of ['rentabilite/chantier', 'rentabilite']) {
    await page.evaluate((x) => { location.hash = `#/${x}`; }, route);
    await expect(page, route).toHaveURL(/#\/rentabilite\/liste$/);
    await expect(page.locator('[data-role="rentabilite-liste"]')).toBeVisible();
    await page.evaluate((x) => { location.hash = `#/${x}`; }, ROUTE);
    await expect(r(page, 'factures-vide')).toBeVisible();
  }
});

test('RC2-E11 en panne : un bloc seul avec « Réessayer », le reste reste ; les chiffres en panne : tout l’écran', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['factures', 'historique'] });
  for (const b of ['bloc-factures', 'bloc-vendu']) await expect(r(page, b).locator('[data-etat="erreur"]')).toContainText('Pas disponible pour l\'instant');
  await expect(valeur(page, 'marge')).toHaveText('700,00 €');
  await expect(detail(page, 'achats')).toHaveText('2 factures'); // sans les factures, pas de « dont sous-traitance »
  await capturer(page, '9-lecture-en-panne');
  await page.evaluate(() => { window.__faux.panne = ['historique']; });
  await r(page, 'bloc-factures').locator('[data-action="reessayer-bloc"]').click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(2);
  await expect(r(page, 'bloc-vendu').locator('[data-etat="erreur"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.panne = ['chiffres']; });
  await page.evaluate(() => { location.hash = '#/rentabilite/chantier/abc'; });
  await expect(page.locator('[data-etat="introuvable"]')).toBeVisible();
  await page.evaluate((x) => { location.hash = `#/${x}`; }, ROUTE);
  await expect(page.locator('.page-rentabilite [data-etat="erreur"]')).toContainText('Les chiffres n\'ont pas pu être lus.');
  await expect(page.locator('[data-chiffre]')).toHaveCount(0);
  await page.evaluate(() => { window.__faux.panne = []; });
  await page.locator('[data-action="reessayer"]').click();
  await expect(valeur(page, 'marge')).toHaveText('700,00 €');
});

test('RC2-E11 base sans la migration : la phrase, sans aucun message dans la console', async ({ page }) => {
  const messages = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) messages.push(m.text()); });
  await ouvrir(page, { sansMigration: true });
  await expect(page.locator('[data-etat="pas-installe"]')).toHaveText('La rentabilité n\'est pas encore installée dans cet espace.');
  expect(messages.filter((t) => /rentabilit|base/i.test(t))).toEqual([]);
});

test('RC2-E12 chantier archivé : la mention, pas de bouton ; compte lecteur : pas de bouton', async ({ page }) => {
  await ouvrir(page, { chantier: { archive: true } });
  await expect(r(page, 'mention-archive')).toHaveText('Chantier archivé : lecture seule.');
  await expect(historique(page)).toHaveCount(1);
  await expect(page.locator('[data-action="modifier-vendu"]')).toHaveCount(0);
  // Un compte lecteur, sur un chantier ouvert : la coque donne le rôle à l'écran par `ctx.compte`.
  for (const [role, nombre] of [['editeur', 1], ['lecteur', 0]]) {
    await page.evaluate(async (x) => {
      window.__faux.chantier.archive = false;
      const zone = document.querySelector('.page-rentabilite').parentElement;
      (await import('/js/modules/rentabilite/ecrans.js')).afficher(zone, ['chantier', x.id], { compte: { role: x.role } });
    }, { role, id: ID });
    await expect(historique(page)).toHaveCount(1);
    await expect(page.locator('[data-action="modifier-vendu"]')).toHaveCount(nombre);
    await expect(r(page, 'mention-archive')).toHaveCount(0);
  }
});

// Listé après les Achats, comme le demande docs/activer-desactiver-modules.md : le premier module de la liste est l'accueil de la maison (le logo y mène).
test('RC2-E13 allumé : une entrée « Chantier » au menu principal, aucune dans le menu de l’utilisateur', async ({ page }) => {
  await ouvrir(page);
  await expect(valeur(page, 'marge')).toBeVisible();
  await expect(page.locator('.menu .menu-entree[data-chemin="achatsfactures/liste"]')).toHaveCount(1);
  await expect(page.locator('.menu .menu-entree[data-chemin="rentabilite/liste"]')).toHaveText('Chantiers');
  await ouvrirMenuUtilisateur(page);
  await expect(page.locator('.menu-pop [data-chemin^="rentabilite"], .menu-pop a[href*="#/rentabilite"]')).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /Rentabilité|^Chantier$/ })).toHaveCount(0);
});

test('RC2-E13 éteint : l’adresse n’ouvre rien du module et ne casse rien (maison sans le module ; titulaire sans champ « modules »)', async ({ page }) => {
  await ouvrir(page, {}, { modules: ['achatsfactures'], email: CHARLES });
  await expect(r(page, 'page-introuvable')).toBeVisible();
  await expect(page.locator('.page-rentabilite')).toHaveCount(0);
  expect((await page.evaluate(() => window.__appels)).some((a) => /rentabilite|vendu/.test(a.chemin))).toBe(false);
});
test('RC2-E13 éteint : le titulaire, sans champ « modules », arrive sur l’accueil d’avant', async ({ page }) => {
  await ouvrir(page, {}, { modules: null });
  await expect(page).toHaveURL(/#\/crm\/accueil$/);
  await expect(page.locator('.page-rentabilite')).toHaveCount(0);
});

test('RR-H1 retour en autonome : les heures reçues et figées sont dites sur la carte et dans le tableau', async ({ page }) => {
  await ouvrir(page, { chiffres: { heures: 4, main_oeuvre_ht: 140, marge_ht: 560, marge_pct: 56 }, tiers: { heures: [{ chantier_id: ID, heures: '4.00', main_oeuvre_ht: '140.00', heures_cout_zero: 0 }] } });
  await expect(detail(page, 'main-oeuvre')).toHaveText('4 h · reçues du logiciel de chantier (figées)');
  await expect(r(page, 'heures-avant-retour').locator('td')).toHaveText(['Heures reçues avant le retour', '4 h', '140,00 €']);
  await expect(r(page, 'main-oeuvre-vide')).toHaveCount(0);
  await capturer(page, 'heures-retour');
});

test('RR-H2 retour en autonome, avec aussi des heures saisies ici : « dont » sur la carte, et la ligne sous les personnes', async ({ page }) => {
  await ouvrir(page, { chiffres: { heures: 10, main_oeuvre_ht: 350, marge_ht: 350, marge_pct: 35 }, tiers: { heures: [{ chantier_id: ID, heures: '4.00', main_oeuvre_ht: '140.00', heures_cout_zero: 0 }] },
    heures: [{ chantier_id: ID, personne_id: '00000000-0000-4000-8000-000000000401', personne: 'Personne 1', jour: '2026-12-21', heures: 6, taux_ht: 35, cout_ht: 210, compte: true }] });
  await expect(detail(page, 'main-oeuvre')).toHaveText('10 h, dont 4 h reçues du logiciel de chantier (figées)');
  await expect(page.locator('[data-role="main-oeuvre"] tbody tr')).toHaveCount(2);
  await expect(r(page, 'heures-avant-retour').locator('td')).toHaveText(['Heures reçues avant le retour', '4 h', '140,00 €']);
  await capturer(page, 'heures-retour-melange');
});
