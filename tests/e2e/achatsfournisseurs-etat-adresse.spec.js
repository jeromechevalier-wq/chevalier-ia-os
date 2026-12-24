// AM3c (19/12/2026) : l'état des listes « Fournisseurs » et « Négociations » (tri, filtres, recherche, Kanban ou Liste) vit dans l'adresse du navigateur. Ouvrir une adresse montre l'état,
// un geste réécrit l'adresse (sans entrée d'historique), Retour revient sur la liste réglée. Ordinateur seulement. Réseau SIMULÉ (window.__accesBase), fournisseurs inventés.
// Une capture par test dans captures/achatsfournisseurs-etat-adresse/ (non commitées) ; aucune capture claire / sombre : l'écran ne change pas de couleur.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour, montrerEntree } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';


const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-etat-adresse/', import.meta.url));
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
async function poserBase(page, mode = 'ok', affichage = 'liste') {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  // Depuis le Kanban (07/12/2026), la vue « Négociations » s'ouvre en cartes : ces tests portent sur « Liste » (choix retenu de la personne). Le Kanban a son propre fichier.
  await page.addInitScript((a) => { localStorage.setItem('chevalier-os.vue.achatsfournisseurs.negociations', a); }, affichage);
  await page.addInitScript(([fournisseurs, negos, m, journal, aDecider]) => {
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
        if (vue === 'v_journal_negociation') return m === 'sans-journal' ? panne() : liste(journal);
        return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
      },
    };
  }, [FOURNISSEURS, NEGOCIATIONS, mode, JOURNAL, A_DECIDER]);
}

const hash = (page) => page.evaluate(() => location.hash);
const historique = (page) => page.evaluate(() => history.length);
const lignes = (page) => page.locator('tr.ligne-liste');
const noms = (page) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').allTextContents();
const phrase = (page) => page.locator('.page-fournisseurs [data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const recherche = (page) => page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
async function elargir(page) { if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click(); }
/** Connecte la personne de test directement sur `route` (requête comprise) et attend la liste. */
async function ouvrir(page, route = MENU_FOURN, options = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, 'ok', options.affichage);
  await connecter(page, undefined, { route });
  await elargir(page);
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('1. « Tous » : une adresse avec tri, sens et filtre IBAN s’ouvre telle quelle ; les lignes, la phrase et l’en-tête triée le montrent', async ({ page }) => {
  await ouvrir(page, `${MENU_FOURN}?tri=nom&sens=desc&iban=${IBAN2.slice(0, 6)}`);
  await expect(lignes(page)).toHaveCount(4);
  expect(await noms(page)).toEqual(['Fournisseur de test E', 'Fournisseur de test D', 'Fournisseur de test C', 'Fournisseur de test B']);
  await expect(phrase(page)).toContainText('trié par Nom ↓');
  await expect(page.getByRole('combobox', { name: 'Trier par' })).toHaveValue('nom');
  await expect(page.locator('.page-fournisseurs .pastille-filtre')).toHaveCount(1);
  expect(await hash(page)).toBe(`#/${MENU_FOURN}?tri=nom&sens=desc&iban=${IBAN2.slice(0, 6)}`);
  await capturer(page, '1-tous-adresse-ouverte');
});

test('2. « Tous » : trier par l’en-tête et chercher réécrivent l’adresse ; l’état standard est une adresse nue ; history.length ne bouge pas ; Retour depuis une fiche garde la liste réglée', async ({ page }) => {
  await ouvrir(page);
  expect(await hash(page)).toBe(`#/${MENU_FOURN}`);
  const avant = await historique(page);
  await page.locator('button.tri[data-tri="nom"]').click();
  await expect.poll(() => hash(page)).toBe(`#/${MENU_FOURN}?tri=nom&sens=asc`);
  await page.locator('button.tri[data-tri="nom"]').click();
  await expect.poll(() => hash(page)).toBe(`#/${MENU_FOURN}?tri=nom&sens=desc`);
  await recherche(page).fill('test C');
  await recherche(page).press('Enter'); // Entrée : écriture immédiate
  expect(await hash(page)).toBe(`#/${MENU_FOURN}?tri=nom&sens=desc&q=test+C`);
  await expect(lignes(page)).toHaveCount(1);
  expect(await historique(page)).toBe(avant);
  await capturer(page, '2-tous-gestes');
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').first().click();
  await expect(page.locator('[data-role="fiche-fournisseur"], [data-role="onglet-fournisseur"]').first()).toBeVisible();
  await page.goBack();
  await expect.poll(() => hash(page)).toBe(`#/${MENU_FOURN}?tri=nom&sens=desc&q=test+C`);
  await expect(lignes(page)).toHaveCount(1);
  await expect(recherche(page)).toHaveValue('test C');
});

test('3. « Négociations » : adresse nue = les défauts de la vue ; un statut et un tri d’adresse s’appliquent, le choix « Liste » aussi', async ({ page }) => {
  await ouvrir(page, MENU_NEG, { affichage: 'kanban' });
  expect(await hash(page)).toBe(`#/${MENU_NEG}`); // état standard de la vue : rien d'écrit
  await expect(phrase(page)).toContainText('trié par À relancer d’abord ↓');
  await page.goto(`/?emulateurs=1#/${MENU_NEG}?statut=termine&tri=nom&sens=asc&affichage=liste`);
  await expect(lignes(page)).toHaveCount(1);
  expect(await noms(page)).toEqual(['Fournisseur de test C']);
  await expect(phrase(page)).toContainText('trié par Nom ↑');
  expect(await hash(page)).toBe(`#/${MENU_NEG}?tri=nom&sens=asc&statut=termine&affichage=liste`);
  await capturer(page, '3-negociations-adresse-ouverte');
});

test('4. « Négociations » : Kanban dans l’adresse ; basculer vers « Liste » et trier réécrivent l’adresse', async ({ page }) => {
  await ouvrir(page, MENU_NEG, { affichage: 'kanban' });
  await expect(page.locator('.kanban-negociations')).toBeVisible();
  expect(await hash(page)).toBe(`#/${MENU_NEG}`);
  await page.locator('.page-fournisseurs .bascule-vue[data-vue="liste"]').click();
  await expect(page.locator('.kanban-negociations')).toHaveCount(0);
  await expect.poll(() => hash(page)).toBe(`#/${MENU_NEG}?tri=priorite&sens=desc&affichage=liste`);
  await page.locator('button.tri[data-tri="nom"]').click();
  await expect.poll(() => hash(page)).toBe(`#/${MENU_NEG}?tri=nom&sens=asc&affichage=liste`);
  await capturer(page, '4-negociations-gestes');
});

test('5. même fenêtre : coller une autre adresse de la liste met l’écran à jour ; changer de vue par le menu ramène une adresse propre à la vue', async ({ page }) => {
  await ouvrir(page);
  await expect(lignes(page)).toHaveCount(5);
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste?tri=nom&sens=desc&q=test+A'; });
  await expect(lignes(page)).toHaveCount(1);
  await expect(recherche(page)).toHaveValue('test A');
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste'; });
  await expect(lignes(page)).toHaveCount(1); // une adresse sans réglage ne réinitialise pas l'écran (l'écran d'avant)
  await montrerEntree(page, MENU_NEG); await page.locator(`.menu .menu-entree[data-chemin="${MENU_NEG}"]`).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
  await expect(page.locator('.page-fournisseurs h1.titre-vue .bouton-vue-nom')).toHaveText('Négociations');
  await capturer(page, '5-meme-fenetre');
});

test('6. valeurs inconnues : ignorées sans erreur, la liste s’affiche avec ce qui est valable ; aucune préférence écrite par un lien', async ({ page }) => {
  await ouvrir(page, `${MENU_FOURN}?tri=zzz&sens=haut&statut=inconnu&surcout_min=abc&date_du=2026-02-30&inconnu=1&q=900000004`);
  await expect(lignes(page)).toHaveCount(1);
  expect(await noms(page)).toEqual(['Fournisseur de test D']);
  expect(await page.evaluate(() => localStorage.getItem('chevalier-os.tri.achatsfournisseurs'))).toBeNull();
  expect(await hash(page)).toBe(`#/${MENU_FOURN}?tri=defaut&sens=asc&q=900000004`); // l'adresse ne garde que le valable
  await capturer(page, '6-valeurs-inconnues');
});
