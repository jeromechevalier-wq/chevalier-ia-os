// Chantier « Négociations », PR 1 (06/12/2026) : l'entrée de menu « Négociations » = la liste des fournisseurs filtrée « Négociations en cours », avec la colonne « En négociation ».
// Un test par critère (le nom commence par son numéro N1 à N10, N16, N30), une capture par critère. Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs inventés. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const MENU_NEG = 'achatsfournisseurs/liste/negociations';
const MENU_FOURN = 'achatsfournisseurs/liste';

const FOURNISSEURS = [['f-a', 'Fournisseur de test A', '900000001', IBAN], ['f-b', 'Fournisseur de test B', '900000002', IBAN2], ['f-c', 'Fournisseur de test C', '900000003', IBAN2]];
// A : deux articles en négociation, dont un sans nouvelles depuis 37 jours ; B : un article (contact il y a 20 jours) ; C : aucun.
const NEGOCIATIONS = [
  { decision_id: 'd1', fournisseur_id: 'f-a', etat: 'a_negocier', depuis: jour(-60) },
  { decision_id: 'd2', fournisseur_id: 'f-a', etat: 'a_negocier', depuis: jour(-3) },
  { decision_id: 'd3', fournisseur_id: 'f-b', etat: 'a_negocier', depuis: jour(-45) },
];
const JOURNAL = [
  { id: 'j1', decision_id: 'd1', type: 'suivi', ecrit_le: `${jour(-37)}T09:00:00Z` },
  { id: 'j2', decision_id: 'd3', type: 'contact', ecrit_le: `${jour(-20)}T09:00:00Z` },
];

/** `mode` : 'ok' | 'vide' (aucune négociation) | 'panne' (500) | 'retenue' (la lecture des totaux attend `window.__liberer()`). */
async function poserBase(page, mode = 'ok') {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([fournisseurs, negos, m, journal]) => {
    const lignesNeg = m === 'vide' ? [] : negos;
    window.__negos = lignesNeg;
    let liberer = () => {};
    const barriere = new Promise((r) => { liberer = r; });
    window.__liberer = () => liberer();
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url) => {
        const u = new URL(url);
        const vue = u.pathname.replace('/rest/v1/', '');
        if (vue === 'fournisseurs_a_verifier') return liste(fournisseurs.map(([fournisseur_id, nom, siren, iban]) => ({ fournisseur_id, nom, siren, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false })));
        if (vue === 'fournisseurs') return liste(fournisseurs.map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })));
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_td_fournisseurs_factures', 'v_hausses_surcout_fournisseurs'].includes(vue)) return liste([]);
        if (vue === 'v_negociations_totaux') {
          if (m === 'absente') return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
          if (m === 'panne') return rep(500, { message: 'panne simulée' });
          if (m === 'retenue') await barriere;
          const parF = [...new Set(lignesNeg.map((l) => l.fournisseur_id))].map((id) => ({ fournisseur_id: id, total: false, nb_a_negocier: lignesNeg.filter((l) => l.fournisseur_id === id).length }));
          return liste([...parF, { fournisseur_id: null, total: true, nb_a_negocier: lignesNeg.length }]);
        }
        if (vue === 'v_negociations') return liste(lignesNeg);
        if (vue === 'v_journal_negociation') return m === 'sans-journal' ? rep(500, { message: 'panne simulée' }) : liste(journal);
        if (vue === 'v_negociations_a_traiter') return liste(lignesNeg.map((l) => ({ decision_id: l.decision_id })));
        return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
      },
    };
  }, [FOURNISSEURS, NEGOCIATIONS, mode, JOURNAL]);
}

const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const lignes = (page) => page.locator('tr.ligne-liste');
const ligne = (page, id) => page.locator(`tr.ligne-liste[data-cle="${id}"]`);
const cellule = (page, id) => ligne(page, id).locator('td.col-negociation');
const noms = (page) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').allTextContents();
const pastilles = (page) => page.locator('.page-fournisseurs .pastille-filtre');
const allumees = (page) => page.locator('.menu .menu-entree[aria-current="page"] > .menu-texte').allTextContents();
async function elargir(page) { if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Élargir le menu' }).click(); }
async function ouvrir(page, route = MENU_FOURN) {
  await connecter(page, undefined, { route });
  await elargir(page);
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
}
const bulle = (zone) => zone.locator('[data-role="donnee-manquante"] [role="tooltip"]');

test('N1-menu-ouvre-la-liste : « Négociations » du menu ouvre la liste des fournisseurs avec la pastille « En négociation : en cours »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await entree(page, MENU_NEG).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations$/);
  await expect(page.getByRole('heading', { name: 'Fournisseurs', level: 1 })).toBeVisible();
  await expect(pastilles(page)).toHaveText(['En négociation : en cours']);
  await expect(lignes(page)).toHaveCount(2);
  await capturer(page, 'N1-liste-filtree');
});

test('N2-nombres : 3 fournisseurs (2, 1, aucun article) ; le filtre garde les deux premiers ; sans filtre le troisième dit « – ⓘ »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect(lignes(page)).toHaveCount(2);
  await expect(cellule(page, 'f-a').locator('[data-role="negociation-nombre"]')).toHaveText('2');
  await expect(cellule(page, 'f-b').locator('[data-role="negociation-nombre"]')).toHaveText('1');
  await entree(page, MENU_FOURN).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(cellule(page, 'f-c').locator('[data-role="donnee-manquante"]')).toContainText('–');
  await expect(bulle(cellule(page, 'f-c'))).toHaveText('Aucun article en négociation chez ce fournisseur.');
  await capturer(page, 'N2-nombres');
});

test('N3-filtre : posé et retiré par la fenêtre « Filtres », l’entonnoir, la pastille et « Tout effacer » ; l’adresse suit', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('th[data-colonne="negociation"] [data-colonne="negociation"], th[data-colonne="negociation"] button:not(.tri)').first().click();
  const dialogue = page.locator('.dialogue-filtres');
  const caseNeg = dialogue.getByRole('checkbox', { name: 'En cours (au moins un article en négociation)' });
  await expect(caseNeg).toBeVisible();
  await caseNeg.check();
  await capturer(page, 'N3-filtre-fenetre');
  await dialogue.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(page).toHaveURL(/liste\/negociations$/);
  await capturer(page, 'N3-filtre');
  await pastilles(page).getByRole('button', { name: /Retirer le filtre/ }).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste$/);
  await expect.poll(() => allumees(page)).toEqual(['Fournisseurs']);
  await entree(page, MENU_NEG).click();
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Tout effacer' }).click();
  await expect(lignes(page)).toHaveCount(3);
});

test('N4-vide : aucune négociation : « Aucun fournisseur en négociation. » et « Voir tous les fournisseurs » retire le filtre', async ({ page }) => {
  await poserBase(page, 'vide');
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-role="texte-sans-negociation"]')).toHaveText('Aucun fournisseur en négociation.');
  await capturer(page, 'N4-vide');
  await page.getByRole('button', { name: 'Voir tous les fournisseurs' }).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste$/);
});

test('N5-lecture : en lecture « … » et l’avis du filtre ; puis les nombres', async ({ page }) => {
  await poserBase(page, 'retenue');
  await ouvrir(page);
  await expect(cellule(page, 'f-a').locator('[data-role="negociation-lecture"]')).toHaveText('…');
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeDisabled();
  await entree(page, MENU_NEG).click();
  await expect(page.locator('[data-role="texte-sans-resultat"]')).toHaveText('Les négociations ne sont pas encore lues : le filtre s’appliquera dans un instant.');
  await capturer(page, 'N5-en-lecture');
  await page.evaluate(() => window.__liberer());
  await expect(lignes(page)).toHaveCount(2);
});

test('N5-lecture-echec : « – ⓘ », l’avis, et la liste complète (jamais « aucun fournisseur »)', async ({ page }) => {
  await poserBase(page, 'panne');
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-role="avis-negociations"]')).toHaveText('Les négociations n’ont pas pu être lues : le filtre « Négociations en cours » ne peut pas s’appliquer.');
  await expect(lignes(page)).toHaveCount(3);
  await expect(bulle(cellule(page, 'f-a'))).toHaveText('Pas disponible pour l’instant : les négociations n’ont pas pu être lues.');
  await capturer(page, 'N5-lecture-echec');
});

test('N5-vue-absente : base sans la vue : « – ⓘ » et l’avis, jamais « aucun article en négociation »', async ({ page }) => {
  await poserBase(page, 'absente');
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-role="avis-negociations"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(3);
  await expect(bulle(cellule(page, 'f-a'))).toHaveText('Pas disponible pour l’instant : les négociations n’ont pas pu être lues.');
});

test('N6-coherence : la somme de la colonne = le chiffre jaune du menu ; la colonne se trie', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(entree(page, MENU_NEG).locator('[data-role="compteur-menu"]')).toContainText('3');
  await expect(entree(page, 'tableauachats/negociations').locator('[data-role="compteur-menu"]:visible')).toHaveCount(0);
  await expect(page.locator('[data-role="negociation-nombre"]')).toHaveCount(2);
  const somme = (await page.locator('[data-role="negociation-nombre"]').allTextContents()).reduce((s, x) => s + Number(x), 0);
  expect(somme).toBe(3);
  await page.locator('th[data-colonne="negociation"] button.tri').click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test A', 'Fournisseur de test B', 'Fournisseur de test C']);
  await page.locator('th[data-colonne="negociation"] button.tri').click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test B', 'Fournisseur de test A', 'Fournisseur de test C']);
  await capturer(page, 'N6-coherence');
});

test('N7-menu : « Négociations » seule sur la liste filtrée, « Fournisseurs » seule sur la liste, l’ancien écran sur son entrée', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect.poll(() => allumees(page)).toEqual(['Négociations']);
  await capturer(page, 'N7-menu-negociations');
  await entree(page, MENU_FOURN).click();
  await expect.poll(() => allumees(page)).toEqual(['Fournisseurs']);
  await capturer(page, 'N7-menu-fournisseurs');
  await ligne(page, 'f-a').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-a/);
  await expect.poll(() => allumees(page)).toEqual(['Fournisseurs']);
  await entree(page, 'tableauachats/negociations').click();
  await expect.poll(() => allumees(page)).toEqual(['Négociations (ancien écran)']);
});

test('N8-adresses : les adresses d’avant gardent leur sens ; la fiche sous « negociations » s’ouvre ; l’écran déjà monté n’est pas remonté', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  // L'écran n'est pas remonté entre `liste` et `liste/negociations` : même élément, recherche gardée.
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('test');
  await page.locator('.page-fournisseurs').evaluate((e) => { e.__marque = 1; });
  await entree(page, MENU_NEG).click();
  await expect(lignes(page)).toHaveCount(2);
  await entree(page, MENU_FOURN).click();
  await expect(lignes(page)).toHaveCount(3);
  expect(await page.locator('.page-fournisseurs').evaluate((e) => e.__marque)).toBe(1);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un fournisseur' })).toHaveValue('test');
  const adresses = [
    ['achatsfournisseurs/liste', '.page-fournisseurs'], ['achatsfournisseurs/liste/f-a', null], ['achatsfactures/fournisseur/f-a', null], ['tableauachats/negociations', '.page-negociations'],
    ['tableauachats/negociations/en-cours', '.page-negociations'], ['tableauachats/negociations/toutes', '.page-negociations'], ['tableauachats/negociations/fermees', '.page-negociations'],
    ['tableauachats/negociations/a-traiter', null], ['tableauachats/negociations/decision/d1', '.page-negociations'], ['tableauachats/tableau/hausses', null],
  ];
  for (const [route, selecteur] of adresses) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    if (selecteur) await expect(page.locator(selecteur), route).toBeVisible();
    // L'ancienne adresse d'une fiche mène à l'onglet du fournisseur ; « a-traiter » est l'adresse de départ de l'ancien écran.
    const attendue = route === 'achatsfournisseurs/liste/f-a' ? 'achatsfactures/fournisseur/f-a' : route === 'tableauachats/negociations/a-traiter' ? 'tableauachats/negociations' : route;
    await expect(page, route).toHaveURL(new RegExp(`#/${attendue}(/a-traiter)?$`));
  }
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations'; });
  await expect(page.locator('.page-negociations')).toBeVisible();
  await capturer(page, 'N8-ancien-ecran-intact');
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations/f-a'; });
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-a/);
});

test('N9-memoire : un filtre IBAN ajouté reste après « Négociations » puis retour ; le filtre de négociation est retiré ; aucun onglet créé', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="iban"] input').fill(IBAN2.slice(0, 6));
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(pastilles(page)).toHaveCount(1);
  await entree(page, MENU_NEG).click();
  await expect(pastilles(page)).toHaveCount(2);
  await capturer(page, 'N9-memoire');
  await entree(page, 'achatschantiers/liste').click(); // on quitte l'écran : la mémoire de page rejoue les critères au retour
  await entree(page, MENU_FOURN).click();
  await expect(pastilles(page)).toHaveCount(1);
  await expect(pastilles(page)).toContainText('IBAN');
  await expect(page.locator('.barre-postes .poste, [data-role="onglet-travail"]')).toHaveCount(0);
});

test('N10-export : la colonne « Articles en négociation » porte les nombres de l’écran', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeEnabled();
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  const rangs = contenu.trim().split('\r\n');
  expect(rangs[0].endsWith(';Articles en négociation;Sans nouvelles depuis (jours)')).toBe(true);
  expect(rangs.slice(1).map((r) => r.split(';').slice(-2))).toEqual([['2', '37'], ['1', '20']]);
});

const nouvelles = (page, id) => ligne(page, id).locator('td.col-nouvelles');
const jjmm = (n) => `${jour(n).slice(8, 10)}/${jour(n).slice(5, 7)}`;

test('1 colonne « Sans nouvelles depuis » : « ⚠ 37 jours · à relancer » en rouge, « 20 jours », « – ⓘ » ; triable ; plus aucun « en retard »', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: MENU_FOURN }); // menu replié : l'état de départ de l'application
  await expect(page.locator('th[data-colonne="negociation"] [role="tooltip"]')).toContainText('Articles de ce fournisseur à négocier ou en discussion');
  await expect(nouvelles(page, 'f-a').locator('[data-role="nouvelles-jours"]')).toHaveText('⚠ 37 jours · à relancer');
  await expect(nouvelles(page, 'f-a').locator('[data-role="nouvelles-detail"]')).toHaveText(`dernière note le ${jjmm(-37)}`);
  await expect(nouvelles(page, 'f-b').locator('[data-role="nouvelles-jours"]')).toHaveText('20 jours');
  await expect(nouvelles(page, 'f-b').locator('[data-role="nouvelles-detail"]')).toHaveText(`dernier contact le ${jjmm(-20)}`);
  await expect(bulle(nouvelles(page, 'f-c'))).toHaveText('Aucune négociation en cours chez ce fournisseur.');
  await expect(nouvelles(page, 'f-a')).toHaveClass(/col-nouvelles-relancer/);
  await expect(nouvelles(page, 'f-b')).not.toHaveClass(/col-nouvelles-relancer/);
  await expect(page.locator('table.tableau-fournisseurs')).not.toContainText('en retard');
  await capturer(page, '1-colonne');
  const tri = page.locator('th[data-colonne="nouvelles"] button.tri');
  await tri.click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test A', 'Fournisseur de test B', 'Fournisseur de test C']);
  await tri.click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test B', 'Fournisseur de test A', 'Fournisseur de test C']);
});

test('1 historique illisible : « – ⓘ » avec sa raison, les nombres restent', async ({ page }) => {
  await poserBase(page, 'sans-journal');
  await ouvrir(page);
  await expect(cellule(page, 'f-a').locator('[data-role="negociation-nombre"]')).toHaveText('2');
  await expect(bulle(nouvelles(page, 'f-a'))).toContainText('n’ont pas pu être lues');
});

test('N30-largeur : à 1440 px, menu ouvert comme replié, toutes les colonnes et le bouton de la ligne tiennent dans le tableau', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page); // menu ouvert
  await expect(lignes(page)).toHaveCount(3);
  // Mesurer une fois toutes les colonnes remplies (les lectures à part élargissent le tableau).
  await expect(page.locator('[data-role="nouvelles-jours"]')).toHaveCount(2);
  await expect(page.locator('table.tableau-fournisseurs .sf-lecture')).toHaveCount(0);
  await elargir(page);
  await expect(page.locator('.coquille[data-menu="replie"]')).toHaveCount(0);
  // Le bord visible = le plus étroit des cadres qui entourent le tableau (la page, moins sa marge, et tout cadre qui rogne).
  const mesurer = () => page.locator('table.tableau-fournisseurs').evaluate((t) => {
    const p = t.closest('.page-fournisseurs');
    let bord = p.getBoundingClientRect().right - parseFloat(getComputedStyle(p).paddingRight);
    for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') bord = Math.min(bord, a.getBoundingClientRect().left + a.clientLeft + a.clientWidth);
    return {
      depasse: Math.ceil(Math.max(...[...t.querySelectorAll('thead th, td.col-actions .bouton')].map((x) => x.getBoundingClientRect().right)) - bord - 0.5),
      tableau: Math.round(t.getBoundingClientRect().width),
      place: t.parentElement.clientWidth,
      colonnes: [...t.querySelectorAll('thead th')].map((x) => Math.round(x.getBoundingClientRect().width)).join(' '),
    };
  });
  // En cas d'échec, le message donne les largeurs mesurées sur la machine (le texte peut être plus large sur une autre machine que sur le Mac).
  const tient = (menu) => expect(async () => {
    const m = await mesurer();
    expect(m.depasse, `menu ${menu} : dépasse de ${m.depasse} px (tableau ${m.tableau} px, place ${m.place} px, colonnes ${m.colonnes})`).toBeLessThanOrEqual(0);
  }).toPass({ timeout: 5000 });
  await tient('ouvert');
  // Réserve : au plus serré, le tableau garde au moins 16 px de marge menu ouvert (le texte est un peu plus large sur la machine de GitHub).
  const [minimum, place] = await page.locator('table.tableau-fournisseurs').evaluate((t) => { t.style.width = '1px'; const w = t.getBoundingClientRect().width; t.style.width = ''; return [Math.round(w), t.parentElement.clientWidth]; });
  expect(place - minimum, `minimum ${minimum} px pour ${place} px`).toBeGreaterThanOrEqual(16);
  await page.screenshot({ path: `${DOSSIER}N30-largeur.png` });
  // « · SIREN … » est toujours sous le nom, d'un seul tenant, quelle que soit la largeur de la colonne.
  expect(await page.locator('tr.ligne-liste [data-role="siren"]').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().top >= x.parentElement.querySelector('.cellule-nom').getBoundingClientRect().bottom - 1 && x.getClientRects().length === 1))).toEqual([true, true, true]);
  await expect(page.locator('td.col-actions .bouton').first()).toContainText('J’ai vérifié / J’ai appelé');
  await page.getByRole('button', { name: 'Replier le menu' }).click();
  await tient('replié');
});

test('N30-retour-fiche : sans onglets, au retour de la fiche la colonne est relue', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await expect(cellule(page, 'f-b').locator('[data-role="negociation-nombre"]')).toHaveText('1');
  await ligne(page, 'f-b').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur de test B');
  await page.evaluate(() => window.__negos.push({ decision_id: 'd4', fournisseur_id: 'f-b', etat: 'a_negocier', depuis: '2026-12-01' }));
  await page.goBack();
  await expect(cellule(page, 'f-b').locator('[data-role="negociation-nombre"]')).toHaveText('2');
});

for (const theme of ['sombre', 'clair']) {
  test(`N16-${theme} : les colonnes (nombre, « à relancer », « – ⓘ ») se lit en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('[data-role="negociation-nombre"]')).toHaveCount(2);
    const contrastes = await page.evaluate(() => {
      const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const g2 = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g2(r) + 0.7152 * g2(g) + 0.0722 * g2(b); };
      const fond = rgb(getComputedStyle(document.body).backgroundColor);
      return ['[data-role="negociation-nombre"]', '.sn-relancer', 'td.col-negociation [data-role="donnee-manquante"]'].map((sel) => {
        const [a, b] = [lum(rgb(getComputedStyle(document.querySelector(sel)).color)), lum(fond)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
      });
    });
    for (const c of contrastes) expect(c).toBeGreaterThan(4);
    await capturer(page, `N16-${theme}`);
  });
}
