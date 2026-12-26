// Chantier « Négociations » (06/12/2026) et statuts (A15, 07/12/2026) : l'entrée de menu « Négociations » = la liste des fournisseurs qui ont un article à décider, à négocier ou en négociation.
// Les tests « A15-n » suivent les critères du brief des statuts.
// Un test par critère (le nom commence par son numéro N1 à N10, N16, N30), une capture par critère. Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs inventés. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, jour, montrerEntree } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';
import { poserFauxPreferences, lignesPreferences } from './_faux-preferences.js';
import { AN, AVANT, avoirNegociation, colonneCout } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const MENU_NEG = 'achatsfournisseurs/liste/negociations';
const MENU_FOURN = 'achatsfournisseurs/liste';

const FOURNISSEURS = [['f-a', 'Fournisseur de test A', '900000001', IBAN], ['f-b', 'Fournisseur de test B', '900000002', IBAN2], ['f-c', 'Fournisseur de test C', '900000003', IBAN2],
  ['f-d', 'Fournisseur de test D', '900000004', IBAN2], ['f-e', 'Fournisseur de test E', '900000005', IBAN2]];
// A : un à décider, un à négocier (sans nouvelles depuis 37 jours), un en négociation ; B : un à négocier (contact il y a 20 jours) ; C : un terminé ; D : un à décider seul ; E : rien.
const NEGOCIATIONS = [
  { decision_id: 'd1', article_fournisseur_id: 'a1', fournisseur_id: 'f-a', etat: 'a_negocier', depuis: jour(-60) },
  { decision_id: 'd2', article_fournisseur_id: 'a2', fournisseur_id: 'f-a', etat: 'a_negocier', discussion: 'en_discussion', depuis: jour(-3) },
  { decision_id: 'd3', article_fournisseur_id: 'a3', fournisseur_id: 'f-b', etat: 'a_negocier', depuis: jour(-45) },
  { decision_id: 'd4', article_fournisseur_id: 'a4', fournisseur_id: 'f-c', etat: 'refusee', depuis: jour(-90) },
];
const A_DECIDER = [['a8', 'f-a'], ['a9', 'f-d']];
const JOURNAL = [
  { id: 'j1', decision_id: 'd1', type: 'suivi', ecrit_le: `${jour(-37)}T09:00:00Z` },
  { id: 'j2', decision_id: 'd3', type: 'contact', ecrit_le: `${jour(-20)}T09:00:00Z` },
];

/** `mode` : 'ok' | 'legere-absente' | 'legere-refusee' (P3 : la vue légère manque) | 'vide' (aucune négociation ni hausse) | 'panne', 'panne-discussions', 'panne-a-decider' (500) | 'absente' | 'retenue' (attend `window.__liberer()`) | 'sans-journal'. */
async function poserBase(page, mode = 'ok') {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  // Depuis le Kanban (07/12/2026), la vue « Négociations » s'ouvre en cartes : ces tests portent sur « Liste » (choix retenu de la personne). Le Kanban a son propre fichier.
  await page.addInitScript(() => { localStorage.setItem('chevalier-os.vue.achatsfournisseurs.negociations', 'liste'); });
  await page.addInitScript(([fournisseurs, negos, m, journal, aDecider, avoirs]) => {
    const lignesNeg = m === 'vide' ? [] : negos;
    const hausses = m === 'vide' ? [] : aDecider;
    if (m === 'a-decider-seul') lignesNeg.length = 0;
    window.__negos = lignesNeg;
    let liberer = () => {};
    const barriere = new Promise((r) => { liberer = r; });
    window.__liberer = () => liberer();
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    const panne = () => rep(500, { message: 'panne simulée' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init) => {
        const u = new URL(url);
        const p = window.__fauxPreferences?.traiter(u, init);
        if (p) return p;
        const vue = u.pathname.replace('/rest/v1/', '');
        if (vue === 'factures') return liste(factsDe([...fournisseurs, ...(m === 'deux-iban' ? [[...fournisseurs[0].slice(0, 3), fournisseurs[1][3]]] : [])].map(([fournisseur_id, nom, siren, iban]) => ({ fournisseur_id, nom, siren, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false }))));
        if (vue === 'fournisseurs') return liste(fournisseurs.map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })));
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_td_fournisseurs_factures', 'v_hausses_surcout_fournisseurs'].includes(vue)) return liste([]);
        // 106 (P3) : la vue légère v_negociations_etats rend les mêmes lignes que v_negociations (mêmes pannes) ; `legere-absente` (404) et `legere-refusee` (403, porte
        // plus ancienne) : seule la vue légère manque, l'écran relit v_negociations. Chaque lecture est comptée dans window.__lectures.
        if (vue === 'v_negociations' || vue === 'v_negociations_etats') {
          window.__lectures = { ...(window.__lectures ?? {}), [vue]: (window.__lectures?.[vue] ?? 0) + 1 };
          if (vue === 'v_negociations_etats' && m === 'legere-absente') return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
          if (vue === 'v_negociations_etats' && m === 'legere-refusee') return rep(403, { code: 'lecture_refusee', message: 'Lecture refusée.' });
          if (m === 'absente') return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
          if (m === 'panne') return panne();
          if (m === 'retenue') await barriere;
          return liste(lignesNeg);
        }
        if (vue === 'v_discussions') return m === 'panne-discussions' ? panne() : liste(lignesNeg.map((l) => ({ decision_id: l.decision_id, article_fournisseur_id: l.article_fournisseur_id, etat: l.discussion ?? l.etat, decision_archivee_le: null })));
        if (vue === 'v_hausses_a_traiter') return m === 'panne-a-decider' ? panne() : liste(hausses.map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
        if (vue === 'v_hausses_etat') return liste(hausses.map(([article_fournisseur_id]) => ({ article_fournisseur_id, en_hausse: true, a_traiter: true })));
        if (vue === 'articles_fournisseur') return liste(hausses.map(([id, fournisseur_id]) => ({ id, fournisseur_id })));
        // « Avoir envisageable » (066), rang 1 : d1 se calcule, d2 n'a pas de prix d'avant, d3 se calcule. Mode « sans-avoir » : base sans la vue.
        if (vue === 'v_avoirs_envisageables' && m !== 'sans-avoir') return liste([['d1', 'a1', 'f-a', 280, null], ['d2', 'a2', 'f-a', null, 'sans_reference'], ['d3', 'a3', 'f-b', 100, null]]
          .map(([decision_id, article_fournisseur_id, fournisseur_id, total, raison]) => ({ decision_id, article_fournisseur_id, fournisseur_id, total, raison, nb_factures: total ? 2 : null, rang: 1 })));
        if (vue === 'v_carnets_negociations') return liste(avoirs); // « Coût de la hausse récente »
        if (vue === 'v_journal_negociation') return m === 'sans-journal' ? panne() : liste(journal);
        return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
      },
    };
  }, [FOURNISSEURS, NEGOCIATIONS, mode, JOURNAL, A_DECIDER, [avoirNegociation('d1', 'a1', 'f-a', 280), avoirNegociation('d2', 'a2', 'f-a', null), avoirNegociation('d3', 'a3', 'f-b', 100)]]);
}

const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const lignes = (page) => page.locator('tr.ligne-liste');
const ligne = (page, id) => page.locator(`tr.ligne-liste[data-cle="${id}"]`);
const cellule = (page, id) => ligne(page, id).locator('td.col-negociation');
const statuts = (page, id) => cellule(page, id).locator('.sn-statut');
const titre = (page) => page.locator('.page-fournisseurs h1.titre-vue .bouton-vue-nom');
const phrase = (page) => page.locator('.page-fournisseurs [data-role="phrase-liste"]');
const entetes = (page) => page.locator('table.tableau-fournisseurs thead th[data-colonne]').evaluateAll((l) => l.map((x) => x.dataset.colonne));
const TOUTES_COLONNES = ['fournisseur', 'iban', 'factures', 'total', colonneCout(AN), colonneCout(AVANT), 'negociation', 'nouvelles'];
const VUE_NEG = 'au moins un article à décider, à négocier ou en négociation';
// N4 (11/12/2026) : « Terminé » est coché au départ ; colonnes au départ : Fournisseur, Coût de la hausse récente, Où on en est.
const VUE_NEG4 = 'au moins un article à décider, à négocier, en négociation ou terminé';
const COLONNES_NEG = ['fournisseur', 'recent', 'ou'];
async function choisirVue(page, nom) {
  await page.locator('.page-fournisseurs [data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}`) }).click();
}
const chiffreMenu = (page) => entree(page, MENU_NEG).locator('[data-role="compteur-menu"]');
async function cocher(page, valeur) {
  await page.locator('.dialogue-filtres [data-groupe="negociation"] [data-action="ouvrir-liste-a-cases"]').click();
  return page.locator(`.dialogue-filtres input[data-cle="statuts"][data-valeur="${valeur}"]`);
}
const noms = (page) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').allTextContents();
const pastilles = (page) => page.locator('.page-fournisseurs .pastille-filtre');
const allumees = (page) => page.locator('.menu .menu-entree[aria-current="page"] > .menu-texte').allTextContents();
async function elargir(page) { if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click(); }
async function ouvrir(page, route = MENU_FOURN) {
  await connecter(page, undefined, { route });
  await elargir(page);
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
}
const bulle = (zone) => zone.locator('[data-role="donnee-manquante"] [role="tooltip"]');

test('N1-menu-ouvre-la-liste A15-1 : « Négociations » du menu ouvre la liste des fournisseurs, les quatre statuts cochés (« Terminé » compris)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
  await expect(titre(page)).toHaveText('Négociations');
  await expect(pastilles(page)).toHaveCount(0); // les statuts de la vue ne sont pas des filtres ajoutés
  await expect(lignes(page)).toHaveCount(4);
  await expect(phrase(page)).toHaveText(`4 fournisseurs · trié par À relancer d’abord ↓ · vue : ${VUE_NEG4}`);
  await expect.poll(() => entetes(page)).toEqual(COLONNES_NEG);
  await expect(page.locator('table.tableau-fournisseurs .col-actions')).toHaveCount(0);
  await capturer(page, 'N1-liste-filtree');
  await page.locator('[data-action="filtres"]').click();
  await expect(await cocher(page, 'termine')).toBeChecked();
  for (const v of ['a_decider', 'a_negocier', 'en_negociation']) await expect(page.locator(`.dialogue-filtres input[data-cle="statuts"][data-valeur="${v}"]`)).toBeChecked();
  await capturer(page, 'A15-1-cases-cochees');
});

test('N2-nombres A15-3 : la colonne « Négociations » dit une ligne par statut ; sans article « – ⓘ »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(statuts(page, 'f-a')).toHaveText(['1 à décider', '1 à négocier', '1 en négociation']);
  await expect(statuts(page, 'f-b')).toHaveText(['1 à négocier']);
  await expect(statuts(page, 'f-c')).toHaveText(['1 terminé']);
  await expect(statuts(page, 'f-d')).toHaveText(['1 à décider']);
  await expect(bulle(cellule(page, 'f-e'))).toHaveText('Aucun article à décider, à négocier, en négociation ou terminé chez ce fournisseur.');
  await expect(bulle(nouvelles(page, 'f-d'))).toHaveText('Rien à relancer : aucune décision prise.');
  await capturer(page, 'A15-3-colonne');
});

test('N3-filtre A15-4 : décocher « Terminé » le cache (sans pastille) ; les statuts de la vue se décochent dans « Filtres » ; cocher ou décocher ne change JAMAIS le chemin de l’adresse (AM3c : la requête dit les statuts)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await page.locator('[data-action="filtres"]').click();
  await expect(lignes(page)).toHaveCount(4);
  await (await cocher(page, 'termine')).uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(pastilles(page)).toHaveCount(0); // les statuts de la vue ne sont pas des filtres ajoutés
  await expect(page).toHaveURL(/liste\/negociations(\?.*)?$/); // AM3c : les statuts cochés sont dans la REQUÊTE de l'adresse (jamais dans le chemin)
  expect(await page.evaluate(() => location.hash)).toContain('statut=a_decider&statut=a_negocier&statut=en_negociation');
  await capturer(page, 'A15-4-termine-decoche');
  await page.locator('[data-action="filtres"]').click();
  await (await cocher(page, 'a_decider')).uncheck(); // « Terminé » est déjà décoché depuis l'étape d'avant
  for (const v of ['a_negocier', 'en_negociation']) await page.locator(`.dialogue-filtres input[data-cle="statuts"][data-valeur="${v}"]`).uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(5);
  await expect(phrase(page)).toContainText('vue : tous les fournisseurs');
  await expect(page).toHaveURL(/liste\/negociations(\?.*)?$/);
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  // « Tous les fournisseurs » : cocher « Terminé » montre les terminés, avec sa pastille retirable (le filtre de la liste, pas ceux de la vue).
  await page.locator('[data-action="filtres"]').click();
  await (await cocher(page, 'termine')).check();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await expect(pastilles(page)).toHaveText(['Statut : Terminé']);
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste(\?.*)?$/);
  await capturer(page, 'A15-4-termine-coche');
  await pastilles(page).first().getByRole('button', { name: /Retirer le filtre/ }).click();
  await expect(lignes(page)).toHaveCount(5);
  await page.locator('[data-action="filtres"]').click();
  await (await cocher(page, 'a_negocier')).check();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste(\?.*)?$/);
});

test('N4-vide : rien en cours : le texte et « Voir tous les fournisseurs »', async ({ page }) => {
  await poserBase(page, 'vide');
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-role="texte-sans-negociation"]')).toHaveText('Aucun fournisseur à décider, à négocier ou en négociation.');
  await capturer(page, 'N4-vide');
  await page.getByRole('button', { name: 'Voir tous les fournisseurs' }).click();
  await expect(lignes(page)).toHaveCount(5);
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste(\?.*)?$/);
  await expect(titre(page)).toHaveText('Tous les fournisseurs');
});

test('N5-lecture : en lecture « … » et l’avis du filtre ; puis les nombres', async ({ page }) => {
  await poserBase(page, 'retenue');
  await ouvrir(page);
  await expect(cellule(page, 'f-a').locator('[data-role="negociation-lecture"]')).toHaveText('…'); // « Tous les fournisseurs » : la colonne « Négociations »
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeDisabled();
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(page.locator('[data-role="texte-sans-resultat"]')).toHaveText('Les négociations ne sont pas encore lues : le filtre s’appliquera dans un instant.');
  await capturer(page, 'N5-en-lecture');
  await page.evaluate(() => window.__liberer());
  await expect(lignes(page)).toHaveCount(4);
});

for (const [nom, mode] of [['N5-lecture-echec', 'panne'], ['N5-vue-absente', 'absente'], ['A15-10-discussions', 'panne-discussions'], ['A15-10-a-decider', 'panne-a-decider']]) {
  test(`${nom} A15-10 : « – ⓘ », l’avis, la liste complète (jamais « aucun fournisseur ») et pas de chiffre au menu`, async ({ page }) => {
    await poserBase(page, mode);
    await ouvrir(page, MENU_NEG);
    await expect(page.locator('[data-role="avis-negociations"]')).toHaveText('Les négociations n’ont pas pu être lues : le filtre « Statut » ne peut pas s’appliquer.');
    await expect(lignes(page)).toHaveCount(5);
    await expect(bulle(ligne(page, 'f-a').locator('td.col-ou'))).toHaveText('Pas disponible pour l’instant : les négociations n’ont pas pu être lues.'); // N4 : colonne « Où on en est »
    await expect(chiffreMenu(page).filter({ hasText: /\d|✓/ })).toHaveCount(0);
    await expect(phrase(page)).not.toContainText('vue :'); // rien n'est filtré : aucun critère annoncé
    await capturer(page, nom);
  });
}

test('N6-coherence A15-2 : le chiffre du menu = le nombre de lignes de la liste filtrée ; la colonne se trie sur les articles en cours', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect(lignes(page)).toHaveCount(4); // N4 : « Terminé » compris dans la liste, pas dans le chiffre du menu
  await expect(chiffreMenu(page)).toContainText('3');
  await expect(entree(page, 'tableauachats/negociations')).toHaveCount(0); // N5 : l'ancien écran et son compteur n'existent plus
  await capturer(page, 'A15-2-chiffre-du-menu');
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await page.locator('th[data-colonne="negociation"] button.tri').click();
  await expect.poll(async () => (await noms(page))[0]).toBe('Fournisseur de test A');
  await page.locator('th[data-colonne="negociation"] button.tri').click();
  await expect.poll(async () => (await noms(page))[2]).toBe('Fournisseur de test A');
});

// PERF1 · P3 (106) : la vue légère des négociations. Mêmes chiffres et mêmes pastilles qu'avant, qu'elle soit là ou non ; sans chronomètre.
const lectures = (page) => page.evaluate(() => window.__lectures ?? {});
async function memeEcran(page) {
  await expect(lignes(page)).toHaveCount(5);
  await expect(chiffreMenu(page)).toContainText('3');
  await expect(statuts(page, 'f-a')).toHaveText(['1 à décider', '1 à négocier', '1 en négociation']);
  await expect(statuts(page, 'f-b')).toHaveText(['1 à négocier']);
  await expect(statuts(page, 'f-c')).toHaveText(['1 terminé']);
  await expect(statuts(page, 'f-d')).toHaveText(['1 à décider']);
  await expect(page.locator('[role="alert"], .bandeau-erreur, [data-role="erreur"]')).toHaveCount(0);
}
// La liste « Fournisseurs » montre la colonne « Négociations » (ses statuts) ; le menu, le chiffre « Négociations ». La même lecture sert les deux.
const ouvrirNegociationsAvecStatuts = (page) => ouvrir(page, MENU_FOURN);

test('P3.1 vue légère présente : même chiffre « Négociations » au menu, mêmes statuts ; v_negociations n’est pas lue', async ({ page }) => {
  await poserBase(page);
  await ouvrirNegociationsAvecStatuts(page);
  await memeEcran(page);
  const l = await lectures(page);
  expect(l.v_negociations_etats).toBeGreaterThan(0);
  expect(l.v_negociations ?? 0).toBe(0);
  await capturer(page, 'P3-1-vue-legere-presente');
});

for (const [mode, cas] of [['legere-absente', 'absente (404)'], ['legere-refusee', 'pas encore ouverte (403)']]) {
  test(`P3.3 vue légère ${cas} : même écran, aucun message d’erreur, v_negociations relue`, async ({ page }) => {
    await poserBase(page, mode);
    await ouvrirNegociationsAvecStatuts(page);
    await memeEcran(page);
    const l = await lectures(page);
    expect(l.v_negociations_etats).toBeGreaterThan(0);
    expect(l.v_negociations).toBeGreaterThan(0);
    await expect(page.getByText('Reconnecte-toi')).toHaveCount(0);
    if (mode === 'legere-absente') await capturer(page, 'P3-3-vue-legere-absente');
  });
}

test('N7-menu : « Négociations » seule sur la liste filtrée, « Fournisseurs » seule sur la liste ; l’ancien écran n’a plus d’entrée', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect.poll(() => allumees(page)).toEqual(['Négociations']);
  await capturer(page, 'N7-menu-negociations');
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect.poll(() => allumees(page)).toEqual(['Fournisseurs']);
  await capturer(page, 'N7-menu-fournisseurs');
  await ligne(page, 'f-a').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-a/);
  await expect.poll(() => allumees(page)).toEqual(['Fournisseurs']);
  await expect(entree(page, 'tableauachats/negociations')).toHaveCount(0);
});

test('N8-adresses : les adresses d’avant gardent leur sens ; la fiche sous « negociations » s’ouvre ; l’écran déjà monté n’est pas remonté', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  // L'écran n'est pas remonté entre `liste` et `liste/negociations` : même élément, recherche gardée.
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('test');
  await page.locator('.page-fournisseurs').evaluate((e) => { e.__marque = 1; });
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(lignes(page)).toHaveCount(4);
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(lignes(page)).toHaveCount(5);
  expect(await page.locator('.page-fournisseurs').evaluate((e) => e.__marque)).toBe(1);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un fournisseur' })).toHaveValue('test');
  const adresses = [['achatsfournisseurs/liste', '.page-fournisseurs'], ['achatsfournisseurs/liste/f-a', null], ['achatsfactures/fournisseur/f-a', null], ['tableauachats/tableau/hausses', null]];
  for (const [route, selecteur] of adresses) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    if (selecteur) await expect(page.locator(selecteur), route).toBeVisible();
    // L'ancienne adresse d'une fiche mène à l'onglet du fournisseur.
    const attendue = route === 'achatsfournisseurs/liste/f-a' ? 'achatsfactures/fournisseur/f-a' : route;
    await expect(page, route).toHaveURL(new RegExp(`#/${attendue}$`));
  }
  // N5-02 : les adresses de l'ancien écran « Négociations » ouvrent la liste des négociations (jamais une page vide).
  for (const ancienne of ['tableauachats/negociations', 'tableauachats/negociations/en-cours', 'tableauachats/negociations/toutes', 'tableauachats/negociations/a-traiter', 'tableauachats/negociations/dev', 'tableauachats/negociations/dev/toutes']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, ancienne);
    await expect(page, ancienne).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
    await expect(page.locator('.page-fournisseurs'), ancienne).toBeVisible();
  }
  // N5-03 : une décision connue ouvre LES NÉGOCIATIONS de son fournisseur (20/12/2026 : plus sa fiche), la ligne de l'article en évidence ; une décision inconnue ouvre la liste avec l'avis.
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/inconnue'; });
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
  await expect(page.locator('[data-role="avis-negociation-introuvable"]')).toHaveText('Cette négociation n’a pas été retrouvée : voici la liste des négociations.');
  await capturer(page, 'N5-03-decision-introuvable');
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/d1'; });
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-a$/);
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"] [data-role="fiche-titre"]')).toBeVisible();
  await expect(page.locator('[data-role="ligne-en-cours"][data-decision="d1"][data-evidence="1"]')).toBeVisible();
  await capturer(page, 'N5-03-decision-en-evidence');
  // N5-06 (40-7, 20/12/2026) : la liste des articles `liste/negociations/<fournisseur>` ouvre les négociations de ce fournisseur (l'écran Négociations, jamais l'onglet de sa fiche).
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations'; });
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeHidden();
  await page.evaluate(() => { location.hash = '#/achatsarticles/liste/negociations/f-a'; });
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-a$/);
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"] [data-role="negociation-fiche"]')).toBeVisible();
  await expect.poll(() => allumees(page)).toEqual(['Négociations']); // 41 : le menu montre l'écran où l'on est
});

test('N9-memoire : un filtre IBAN ajouté reste après « Négociations » puis retour ; les statuts de la vue « Négociations » sont retirés au retour ; aucun onglet créé', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="iban"] input').fill(IBAN2.slice(0, 6));
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(pastilles(page)).toHaveCount(1);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(pastilles(page)).toHaveCount(1); // le filtre IBAN seul : les statuts sont ceux de la vue
  await expect(titre(page)).toHaveText('Négociations');
  await capturer(page, 'N9-memoire');
  await montrerEntree(page, 'achatschantiers/liste'); await entree(page, 'achatschantiers/liste').click(); // on quitte l'écran : la mémoire de page rejoue les critères au retour
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(pastilles(page)).toHaveCount(1);
  await expect(pastilles(page)).toContainText('IBAN');
  await expect(page.locator('.barre-postes .poste, [data-role="onglet-travail"]')).toHaveCount(0);
});

test('N10-export A15-8 : « Articles en négociation » garde ses nombres ; « Articles à décider » et « Articles terminés » à la fin', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_NEG);
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeEnabled();
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click(); // N4 : dans « Négociations », le bouton ouvre un menu à deux entrées
  await page.locator('.menu-pop .menu-pop-entree', { hasText: 'Exporter la liste' }).click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  const rangs = contenu.trim().split('\r\n');
  expect(rangs[0].endsWith(';Articles en négociation;Sans nouvelles depuis (jours);Articles à décider;Articles terminés;Avoir envisageable (€);À relancer (jours);Coût de la hausse récente (€)')).toBe(true);
  const lignesCsv = rangs.slice(1).map((r) => r.split(';').slice(-7, -3).join('|'));
  expect(lignesCsv).toEqual(['2|37|1|', '1|20||', '||1|', '|||1']); // dans l'ordre du tri « à relancer d'abord » : A, B, D, puis C (« Terminé » est dans la liste au départ)
});

const nouvelles = (page, id) => ligne(page, id).locator('td.col-nouvelles');
const jjmm = (n) => `${jour(n).slice(8, 10)}/${jour(n).slice(5, 7)}`;

test('1 N2-11 colonne « Sans nouvelles depuis » : « ⚠ 37 jours · à relancer » et « ⚠ 20 jours · à relancer » en rouge (à partir de 7 jours), « – ⓘ » ; triable ; plus aucun « en retard »', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: MENU_FOURN }); // menu replié : l'état de départ de l'application
  await expect(page.locator('th[data-colonne="negociation"] [role="tooltip"]')).toContainText('Articles de ce fournisseur par statut');
  await expect(nouvelles(page, 'f-a').locator('[data-role="nouvelles-jours"]')).toHaveText('⚠ 37 jours · à relancer');
  await expect(nouvelles(page, 'f-a').locator('[data-role="nouvelles-detail"]')).toHaveText(`dernière note le ${jjmm(-37)}`);
  await expect(nouvelles(page, 'f-b').locator('[data-role="nouvelles-jours"]')).toHaveText('⚠ 20 jours · à relancer');
  await expect(nouvelles(page, 'f-b').locator('[data-role="nouvelles-detail"]')).toHaveText(`dernier contact le ${jjmm(-20)}`);
  await expect(bulle(nouvelles(page, 'f-c'))).toHaveText('Aucune négociation en cours chez ce fournisseur.');
  await expect(nouvelles(page, 'f-a')).toHaveClass(/col-nouvelles-relancer/);
  await expect(nouvelles(page, 'f-b')).toHaveClass(/col-nouvelles-relancer/); // 20 jours : à relancer depuis le seuil de 7 jours (N2)
  await expect(page.locator('table.tableau-fournisseurs')).not.toContainText('en retard');
  await capturer(page, '1-colonne');
  const tri = page.locator('th[data-colonne="nouvelles"] button.tri');
  await tri.click();
  await expect.poll(() => noms(page)).toEqual(['A', 'B', 'C', 'D', 'E'].map((x) => `Fournisseur de test ${x}`));
  await tri.click();
  await expect.poll(() => noms(page)).toEqual(['B', 'A', 'C', 'D', 'E'].map((x) => `Fournisseur de test ${x}`));
});

test('1 historique illisible : « – ⓘ » avec sa raison, les nombres restent', async ({ page }) => {
  await poserBase(page, 'sans-journal');
  await ouvrir(page);
  await expect(statuts(page, 'f-a')).toHaveCount(3);
  await expect(bulle(nouvelles(page, 'f-a'))).toContainText('n’ont pas pu être lues');
});

test('N30-largeur : à 1440 px, menu ouvert comme replié, toutes les colonnes et le bouton de la ligne tiennent dans le tableau', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page); // menu ouvert
  await expect(lignes(page)).toHaveCount(5);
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
  expect(await page.locator('tr.ligne-liste [data-role="siren"]').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().top >= x.parentElement.querySelector('.cellule-nom').getBoundingClientRect().bottom - 1 && x.getClientRects().length === 1))).toEqual([true, true, true, true, true]);
  await expect(page.locator('td.col-actions .bouton')).toHaveCount(0); // plus de bouton « J’ai vérifié / J’ai appelé » (12/12/2026)
  await page.getByRole('button', { name: 'Masquer le menu' }).click();
  await tient('replié');
});

test('N30-retour-fiche : sans onglets, au retour de la fiche la colonne est relue', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await expect(statuts(page, 'f-b')).toHaveText(['1 à négocier']);
  await ligne(page, 'f-b').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur de test B');
  await page.evaluate(() => window.__negos.push({ decision_id: 'd5', article_fournisseur_id: 'a5', fournisseur_id: 'f-b', etat: 'a_negocier', depuis: '2026-12-01' }));
  await page.goBack();
  await expect(statuts(page, 'f-b')).toHaveText(['2 à négocier']);
});

for (const theme of ['sombre', 'clair']) {
  test(`N16-${theme} : les colonnes (statuts, « à relancer », « – ⓘ ») se lit en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('[data-role="negociation-statuts"]')).toHaveCount(4);
    const contrastes = await page.evaluate(() => {
      const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const g2 = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g2(r) + 0.7152 * g2(g) + 0.0722 * g2(b); };
      const fond = rgb(getComputedStyle(document.body).backgroundColor);
      return ['.sn-statut', '.sn-relancer', 'td.col-negociation [data-role="donnee-manquante"]'].map((sel) => {
        const [a, b] = [lum(rgb(getComputedStyle(document.querySelector(sel)).color)), lum(fond)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
      });
    });
    for (const c of contrastes) expect(c).toBeGreaterThan(4);
    await capturer(page, `N16-${theme}`);
  });
}

test('V1 vues : « Vue ▾ » propose les deux vues (et le nombre de fournisseurs en négociation) ; titre, phrase, adresse, colonnes et menu suivent ; la recherche reste', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await expect(titre(page)).toHaveText('Tous les fournisseurs');
  await expect(phrase(page)).toHaveText('5 fournisseurs · trié par Par défaut ↑');
  await expect.poll(() => entetes(page)).toEqual(TOUTES_COLONNES);
  await expect(page.locator('[data-action="verifier-iban"]')).toHaveCount(0);
  await capturer(page, 'V1-tous');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('test');
  await expect(page.locator('[data-role="negociation-statuts"]')).toHaveCount(4);
  await page.locator('.page-fournisseurs [data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues')).toContainText(/Tous les fournisseurs[\s\S]*Négociations\s*3[\s\S]*Enregistrer comme nouvelle vue/);
  await capturer(page, 'V1-menu-vue');
  await page.locator('#menu-vues').getByRole('menuitem', { name: /^Négociations/ }).click();
  await expect(page).toHaveURL(/liste\/negociations(\?.*)?$/);
  await expect(titre(page)).toHaveText('Négociations');
  await expect.poll(() => allumees(page)).toEqual(['Négociations']);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un fournisseur' })).toHaveValue('test');
  await expect.poll(() => entetes(page)).toEqual(COLONNES_NEG);
  await expect.poll(() => noms(page)).toEqual(['A', 'B', 'D', 'C'].map((x) => `Fournisseur de test ${x}`));
  await expect(page.locator('[data-action="nouveau-fournisseur"]')).toHaveCount(0); // créer : « + Nouveau », à gauche
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeVisible();
  await capturer(page, 'V1-negociations');
  await choisirVue(page, 'Tous les fournisseurs');
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste(\?.*)?$/);
  await expect.poll(() => entetes(page)).toEqual(TOUTES_COLONNES);
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('Par défaut');
});

test('V2 colonnes par vue : cacher ou ajouter une colonne dans « Négociations » ne change pas « Tous les fournisseurs » ; une vue enregistrée garde filtres, tri et colonnes', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page, MENU_NEG);
  await expect(lignes(page)).toHaveCount(4);
  await page.locator('[data-action="colonnes"]').click();
  await expect(page.locator('.dialogue-colonnes input:checked')).toHaveCount(3);
  await capturer(page, 'V2-fenetre-colonnes');
  await page.locator('.dialogue-colonnes input[data-colonne="factures"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual([...COLONNES_NEG, 'factures']);
  await expect.poll(async () => (await lignesPreferences(page)).length).toBe(1);
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect.poll(() => entetes(page)).toEqual(TOUTES_COLONNES);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect.poll(() => entetes(page)).toEqual([...COLONNES_NEG, 'factures']);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Mes relances');
  await page.locator('.dialogue-nouvelle-vue').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(titre(page)).toHaveText('Mes relances');
  await choisirVue(page, 'Tous les fournisseurs');
  await choisirVue(page, 'Mes relances');
  await expect(page).toHaveURL(/liste\/negociations(\?.*)?$/);
  await expect(titre(page)).toHaveText('Mes relances');
  await expect.poll(() => entetes(page)).toEqual([...COLONNES_NEG, 'factures']);
  await expect(lignes(page)).toHaveCount(4);
  await capturer(page, 'V2-ma-vue');
});

test('R1 « + N autres » se déplie aussi dans « Négociations » quand on y ajoute la colonne IBAN, sans « J’ai vérifié »', async ({ page }) => {
  await poserBase(page, 'deux-iban');
  await poserFauxPreferences(page);
  await ouvrir(page, MENU_NEG);
  await expect(lignes(page)).toHaveCount(4);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="iban"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
  await ligne(page, 'f-a').locator('[data-action="autres-iban"]').click();
  await expect(page.locator('[data-role="ibans-fournisseur"] li')).toHaveCount(2);
  await expect(page.locator('.page-fournisseurs [data-action="verifier-iban"]:visible')).toHaveCount(0);
  await expect(page.locator('tr.ligne-ibans td')).toHaveAttribute('colspan', '4');
});

test('R2 statuts de la vue réduits : entonnoir allumé, « Tout effacer » sur la liste vide', async ({ page }) => {
  await poserBase(page, 'a-decider-seul');
  await ouvrir(page, MENU_NEG);
  await expect(lignes(page)).toHaveCount(2);
  await page.locator('[data-action="colonnes"]').click(); // N4 : la colonne « Négociations » (et son entonnoir) n'est plus affichée au départ
  await page.locator('.dialogue-colonnes input[data-colonne="negociation"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
  await page.locator('[data-action="filtres"]').click();
  await (await cocher(page, 'termine')).uncheck();
  await page.locator('.dialogue-filtres input[data-cle="statuts"][data-valeur="en_negociation"]').uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('[data-action="filtrer-colonne"][data-colonne="negociation"]')).toHaveAttribute('data-filtree', 'oui');
  await page.locator('[data-action="filtres"]').click();
  await (await cocher(page, 'a_decider')).uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(0);
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(2);
});

test('R6 l’entrée de menu ramène à la vue fournie quand une de « Mes vues » de la même adresse est affichée', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Ma liste');
  await page.locator('.dialogue-nouvelle-vue').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(titre(page)).toHaveText('Ma liste');
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(titre(page)).toHaveText('Tous les fournisseurs');
});

test('A15 noms du menu (par familles depuis le 23/12/2026) : « Fournisseurs », « Chantiers », Articles « Liste », Factures « Toutes » et « En cours » ; la vue ouverte s’appelle « Toutes les factures » (brief du 20/12/2026, qui remplace le titre « Factures » d’A15) ', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  for (const [chemin, nom] of [[MENU_FOURN, 'Fournisseurs'], ['achatschantiers/liste', 'Chantiers'], ['achatsarticles/liste', 'Liste'], ['achatsfactures/liste', 'Toutes'], ['achatsfactures/liste/a-examiner', 'En cours']]) {
    await expect(entree(page, chemin).locator('.menu-texte')).toHaveText(nom);
  }
  await montrerEntree(page, 'achatsfactures/liste'); await entree(page, 'achatsfactures/liste').click();
  await expect(page.locator('h1').filter({ visible: true }).first()).toContainText(/factures/i);
  await expect(page.locator('h1').filter({ visible: true }).first()).toContainText('Toutes les factures');
  await expect(page.locator('body')).not.toContainText('Tous les articles');
  await capturer(page, 'A15-noms-du-menu');
});

const caseAvoir = (page, id) => ligne(page, id).locator('td.col-avoir');
/** « Avoir envisageable » est masquée par défaut : on la remet par « Colonnes ». */
async function montrerAvoir(page) {
  await expect.poll(() => entetes(page)).toEqual(COLONNES_NEG);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="avoir"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
}

test('AVL-3 « Avoir envisageable » dans « Négociations » : total du fournisseur, articles sans calcul dits, « À décider » seul = « – ⓘ », tri ; pas dans « Tous les fournisseurs »', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await expect(page.locator('table.tableau-fournisseurs th[data-colonne]').first()).toBeVisible();
  await expect.poll(() => entetes(page)).toEqual(TOUTES_COLONNES);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await montrerAvoir(page);
  await expect(caseAvoir(page, 'f-a').locator('[data-role="avoir-montant"]')).toHaveText(/^280\s€$/);
  await expect(caseAvoir(page, 'f-a').locator('[data-role="avoir-sans-calcul"]')).toHaveText('1 article sans calcul');
  await expect(caseAvoir(page, 'f-b')).toHaveText(/^100\s€$/);
  await expect(bulle(caseAvoir(page, 'f-d'))).toHaveText('Rien à calculer : aucune décision de négocier n’a été prise.');
  await capturer(page, 'AVL-3-fournisseurs');
  await page.locator('table.tableau-fournisseurs [data-tri="avoir"]').click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test A', 'Fournisseur de test B', 'Fournisseur de test C', 'Fournisseur de test D']);
  await page.locator('table.tableau-fournisseurs [data-tri="avoir"]').click();
  await expect.poll(() => noms(page)).toEqual(['Fournisseur de test B', 'Fournisseur de test A', 'Fournisseur de test C', 'Fournisseur de test D']);
});

test('AVL-4 base sans le calcul : « – ⓘ », et l’export le dit', async ({ page }) => {
  await poserBase(page, 'sans-avoir');
  await poserFauxPreferences(page);
  await ouvrir(page, MENU_NEG);
  await montrerAvoir(page);
  await expect(bulle(caseAvoir(page, 'f-b'))).toHaveText('Ce calcul n’est pas encore disponible dans cet espace.');
  await capturer(page, 'AVL-4-sans-calcul');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-pop .menu-pop-entree', { hasText: 'Exporter la liste' }).click()]);
  expect((await readFile(await fichier.path())).toString('utf8')).toContain('Avoir envisageable : Ce calcul n’est pas encore disponible dans cet espace.');
});

// Bug du 09/12/2026 : « Négociations » (entrée du menu) est une page hors famille, elle n'a AUCUNE barre d'onglets.
test('BUG-2 « Négociations » au menu : aucune barre d’onglets, même avec deux fournisseurs ouverts ; ils reviennent sur « Fournisseurs »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const onglets = page.locator('[data-role="barre-postes"] [role="tab"]');
  const cadre = page.locator('.barre-postes-cadre');
  await ligne(page, 'f-a').locator('[data-action="ouvrir-fiche"]').click();
  await expect(onglets).toHaveCount(1);
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await ligne(page, 'f-b').locator('[data-action="ouvrir-fiche"]').click();
  await expect(onglets).toHaveCount(2);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(titre(page)).toHaveText('Négociations');
  await expect(lignes(page)).toHaveCount(4); // la lecture se termine : plus de « Les négociations ne sont pas encore lues »
  await expect(onglets).toHaveCount(0);
  await expect(cadre).toBeHidden();
  await expect(page.locator('[data-role="barre-sous-postes"]')).toBeHidden();
  await page.screenshot({ path: fileURLToPath(new URL('./captures/bugs-barre-onglets/2-negociations-sans-barre.png', import.meta.url)), animations: 'disabled' });
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(onglets).toHaveCount(2); // cachés, jamais perdus
  await expect(cadre).toBeVisible();
});
