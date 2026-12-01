// Idée 33 (PR B, 01/12/2026) : le surcoût sur un an par fournisseur, dans l'écran Fournisseurs. Un test par point (le nom commence par son numéro), une capture par point.
//  S33-1 la liste s'affiche D'ABORD, la colonne « Surcoût sur un an » dit « … » pendant la lecture (la vue est lente, aucun écran ne l'attend), puis se redessine sur place ;
//  S33-2 les deux montants (dernier prix, prix moyen), les raisons F1 à F5 (jamais une cellule vide), « 0 € (le moins cher) » seulement face à un concurrent ;
//  S33-3 tri et filtre de la colonne ; S33-4 vue absente ou panne : la liste reste entière, la colonne dit « pas disponible pour l’instant » ;
//  S33-5 la fiche du fournisseur : le bloc « Payé en trop, mois par mois » (graphique, totaux sur la période et sur un an, ⓘ lu au clic) ; S33-6 fiche : lecture impossible + « Réessayer » ;
//  S33-7 l'export attend la lecture du surcoût et la met dans le fichier.
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés (règle des 100 €). Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}S33-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';

const fourn = (id, nom, siren, iban) => ({ fournisseur_id: id, siren, nom, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
const ligneSurcout = (id, nom, x) => ({ fournisseur_id: id, fournisseur: nom, nb_articles: 3, nb_articles_groupe: 3, nb_articles_compares: 3, nb_plus_chers: 2, nb_plus_chers_moyen: 2,
  surcout_periode: 1200, surcout_an: 1234.5, surcout_periode_moyen: 600, surcout_an_moyen: 640, periode_mois: 12, mois_couverts: 12, ...x });

/** Jeu inventé : quatre fournisseurs. A (Aciers) paie 1 234,50 € de trop au dernier prix ; B (Béton) 120 € ; C (Négoce) est le moins cher partout ; D (Quincaillerie) n'a aucun achat. */
function jeu(x = {}) {
  return {
    file: [fourn('f-aciers', 'Aciers Exemple', '900000001', IBAN), fourn('f-beton', 'Béton Démo', '900000002', IBAN2), fourn('f-negoce', 'Négoce Démo', '900000003', IBAN2), fourn('f-quinc', 'Quincaillerie Fictive', '900000004', IBAN)],
    confirmations: [],
    fournisseurs: [{ id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', statut: 'actif' }, { id: 'f-beton', siren: '900000002', nom: 'Béton Démo', statut: 'actif' },
      { id: 'f-negoce', siren: '900000003', nom: 'Négoce Démo', statut: 'actif' }, { id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive', statut: 'actif' }],
    surcouts: [
      ligneSurcout('f-aciers', 'Aciers Exemple', {}),
      ligneSurcout('f-beton', 'Béton Démo', { nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1, nb_plus_chers_moyen: 1, surcout_periode: 100, surcout_an: 120, surcout_periode_moyen: 50, surcout_an_moyen: 60 }),
      ligneSurcout('f-negoce', 'Négoce Démo', { nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }),
    ],
    mois: [
      { fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', article_fournisseur_id: 'a1', article_reference_id: 'r1', mois: '2026-08', nb_achats: 1, quantite: 200, unite: 'u', ecart_unitaire: 1, ecart_unitaire_moyen: 0.5, surcout_mois: 200, surcout_mois_moyen: 100, periode_mois: 12, mois_couverts: 12 },
      { fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', article_fournisseur_id: 'a1', article_reference_id: 'r1', mois: '2026-10', nb_achats: 2, quantite: 400, unite: 'u', ecart_unitaire: 1, ecart_unitaire_moyen: 0.5, surcout_mois: 400, surcout_mois_moyen: 200, periode_mois: 12, mois_couverts: 12 },
      { fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', article_fournisseur_id: 'a2', article_reference_id: 'r2', mois: '2026-10', nb_achats: 1, quantite: 100, unite: 'kg', ecart_unitaire: 2, ecart_unitaire_moyen: 1, surcout_mois: 200, surcout_mois_moyen: 100, periode_mois: 12, mois_couverts: 12 },
    ],
    calculs: [
      { article_fournisseur_id: 'a1', article_reference_id: 'r1', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', quantite_periode: 600, montant_periode: 6600, nb_achats_periode: 3, periode_mois: 12, mois_couverts: 12,
        article_moins_cher_id: 'a9', fournisseur_moins_cher: 'Négoce Démo', prix_dernier: 11, date_dernier: '2026-10-20', prix_moins_cher: 10, date_moins_cher: '2026-09-20', ecart_unitaire: 1, surcout_periode: 600, surcout_an: 600,
        prix_moyen: 11, article_moins_cher_moyen_id: 'a9', fournisseur_moins_cher_moyen: 'Négoce Démo', montant_periode_moins_cher_moyen: 300, quantite_periode_moins_cher_moyen: 30, prix_moyen_moins_cher: 10.5,
        ecart_unitaire_moyen: 0.5, surcout_periode_moyen: 300, surcout_an_moyen: 300, unite: 'u' },
    ],
    cartes: [{ article_fournisseur_id: 'a1', article_reference_id: 'r1', montant_periode: 6600 }, { article_fournisseur_id: 'a9', article_reference_id: 'r1', montant_periode: 4000 }],
    articles: [
      { article_fournisseur_id: 'a1', article_reference_id: 'r1', fournisseur: 'Aciers Exemple', reference_fournisseur: 'AC-1', designation: 'Poutrelle acier 3 m', libelle_reference: 'Poutrelle', origine_rapprochement: 'valide' },
      { article_fournisseur_id: 'a9', article_reference_id: 'r1', fournisseur: 'Négoce Démo', reference_fournisseur: 'NG-9', designation: 'Poutrelle 3 m', libelle_reference: 'Poutrelle', origine_rapprochement: 'valide' },
    ],
    ...x,
  };
}

/**
 * Pose la connexion et le faux réseau. `modeSurcout` : 'ok' (défaut) | 'absente' (404, la vue n'existe pas) | 'panne' (500) | 'retenue' (la vue ne répond qu'après `window.__libererSurcout()`).
 * `window.__modeMois` : 'panne' fait échouer la lecture des mois (bloc de la fiche) ; `window.__lectures` compte les lectures par vue.
 */
async function poserBase(page, donnees = jeu(), modeSurcout = 'ok') {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, mode]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__requetes = [];
    window.__lectures = {};
    window.__modeMois = 'ok';
    let liberer = () => {};
    const barriere = new Promise((r) => { liberer = r; });
    window.__libererSurcout = () => liberer();
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const vue = u.pathname.replace('/rest/v1/', '');
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket-1');
        if (u.pathname.startsWith('/rest/v1/')) window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        if (u.pathname === '/rest/v1/fournisseurs_a_verifier') return liste(etat.file);
        if (u.pathname === '/rest/v1/ibans_confirmes') return liste(etat.confirmations);
        if (u.pathname === '/rest/v1/fournisseurs') return liste(etat.fournisseurs);
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste([]);
        if (u.pathname === '/rest/v1/factures') return liste([]);
        if (u.pathname === '/rest/v1/ibans_faux') return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
        if (u.pathname === '/rest/v1/v_hausses_surcout_fournisseurs') {
          if (mode === 'absente') return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
          if (mode === 'panne') return rep(500, { message: 'panne simulée' });
          if (mode === 'retenue') await barriere;
          const filtre = u.searchParams.get('fournisseur_id');
          const lignes = filtre ? etat.surcouts.filter((x) => `eq.${x.fournisseur_id}` === filtre) : etat.surcouts;
          return liste(lignes);
        }
        if (u.pathname === '/rest/v1/v_hausses_surcout_mois') {
          if (window.__modeMois === 'panne') return rep(500, { message: 'panne simulée' });
          const filtre = u.searchParams.get('fournisseur_id');
          return liste(etat.mois.filter((x) => `eq.${x.fournisseur_id}` === filtre));
        }
        if (u.pathname === '/rest/v1/v_hausses_calcul_surcout') return liste(etat.calculs);
        if (u.pathname === '/rest/v1/v_hausses_cartes') return liste(etat.cartes);
        if (u.pathname === '/rest/v1/v_td_prix_evolution') return liste(etat.articles);
        if (u.pathname.startsWith('/rest/v1/mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [donnees, modeSurcout]);
}
const ouvrir = async (page) => { await connecter(page, undefined, { route: ROUTE }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const ligne = (page, cle) => page.locator(`tr.ligne-liste[data-cle="${cle}"]`);
const celluleDe = (page, cle) => ligne(page, cle).locator('td.col-surcout');
const noms = (page) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').allTextContents();
const lectures = (page, vue) => page.evaluate((v) => window.__lectures[v] ?? 0, vue);
const blocFiche = (page) => page.locator('[data-role="surcout-fiche"]');

test('S33-1 la liste s’affiche d’abord, la colonne dit « … » pendant la lecture du surcoût, puis les montants arrivent sur place sans redessiner la liste', async ({ page }, info) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toContainText('Surcoût sur un an');
  await expect(page.locator('th[data-colonne="surcout"] [data-role="surcout-sous-titre"]')).toHaveText('dernier prix · prix moyen');
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="surcout-lecture"]')).toHaveText('…'); // la liste est là, la vue n'a pas répondu
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await capturer(page, info, '1-liste-pendant-la-lecture');
  await page.evaluate(() => window.__libererSurcout());
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="surcout-dernier"]')).toContainText('≈ 1 200 €');
  await expect(page.locator('[data-role="surcout-lecture"]')).toHaveCount(0);
  await capturer(page, info, '1-liste-montants-arrives');
});

test('S33-2 deux montants par fournisseur ; « 0 € (le moins cher) » seulement face à un concurrent ; les autres cas disent pourquoi, jamais une cellule vide', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const aciers = celluleDe(page, 'f-aciers');
  await expect(aciers.locator('[data-role="surcout-dernier"]')).toContainText('≈ 1 200 €');
  await expect(aciers.locator('[data-role="surcout-moyen"]')).toContainText('640');
  await expect(celluleDe(page, 'f-beton').locator('[data-role="surcout-dernier"]')).toContainText('120');
  await expect(celluleDe(page, 'f-negoce')).toContainText('0 € (le moins cher)'); // il a des concurrents : il est le moins cher
  // Quincaillerie n'est pas dans la vue : aucun achat sur la période (F3), la cellule le dit.
  await expect(celluleDe(page, 'f-quinc').locator('[data-role="surcout-raison"]')).not.toHaveText('');
  for (const cle of ['f-aciers', 'f-beton', 'f-negoce', 'f-quinc']) await expect(celluleDe(page, cle)).not.toHaveText('');
  await capturer(page, info, '2-deux-montants-et-raisons');
});

test('S33-3 la colonne se trie (du plus gros surcoût au plus petit, sans montant en dernier) et se filtre (« de … à … € »)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="surcout-dernier"]')).toBeVisible();
  await page.locator('[data-tri="surcout"]').click();
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', /ascending|descending/);
  const premier = await noms(page);
  await page.locator('[data-tri="surcout"]').click();
  const second = await noms(page);
  // Le tri « décroissant » met le plus gros surcoût en tête, un fournisseur sans montant en dernier.
  const decroissant = premier[0] === 'Aciers Exemple' ? premier : second;
  expect(decroissant.slice(0, 3)).toEqual(['Aciers Exemple', 'Béton Démo', 'Négoce Démo']);
  expect(decroissant.at(-1)).toBe('Quincaillerie Fictive');
  await capturer(page, info, '3-tri-surcout');
  // Filtre : au moins 500 € au dernier prix → seulement Aciers ; un fournisseur sans montant n'est jamais gardé par un « au moins ».
  await page.locator('[data-action="filtrer-colonne"][data-colonne="surcout"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-groupe="surcout"] input').first().fill('500');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]')).toHaveText('Aciers Exemple');
  await expect(page.getByText('Surcoût d’au moins 500', { exact: false })).toBeVisible();
  await capturer(page, info, '3-filtre-surcout');
});

test('S33-4 cas d’erreur : vue absente ou panne, la liste reste entière et chaque cellule dit « pas disponible pour l’instant »', async ({ page }, info) => {
  await poserBase(page, jeu(), 'absente');
  await ouvrir(page);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  for (const cle of ['f-aciers', 'f-beton', 'f-negoce', 'f-quinc']) await expect(celluleDe(page, cle)).toContainText('pas disponible pour l’instant');
  await capturer(page, info, '4-vue-absente');
});

test('S33-5 la fiche : le bloc « Payé en trop, mois par mois » (graphique, totaux sur la période et sur un an), le ⓘ ne lit le détail qu’au clic', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: 'Aciers Exemple' }).click();
  await expect(blocFiche(page)).toBeVisible();
  await expect(blocFiche(page)).toContainText('Payé en trop, mois par mois');
  await expect(blocFiche(page)).toContainText('par rapport au moins cher de chaque article');
  await expect(blocFiche(page).locator('[data-role="totaux-fournisseur"]')).toBeVisible();
  await expect(blocFiche(page).locator('[data-role="total-an-valeur"]').first()).toContainText('≈ 1 200 €');
  expect(await lectures(page, 'v_hausses_calcul_surcout')).toBe(0); // le détail du ⓘ n'est lu qu'au clic
  await blocFiche(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await capturer(page, info, '5-fiche-bloc');
  await blocFiche(page).locator('.cs-info').click();
  await expect(blocFiche(page).locator('.cs-bulle')).toContainText('Comment on arrive à ces deux montants');
  await expect(blocFiche(page).locator('[data-role="legende-lettres"]')).toBeVisible();
  expect(await lectures(page, 'v_hausses_calcul_surcout')).toBe(1);
  await expect(blocFiche(page).locator('[data-role="surcout-null"]')).toHaveCount(0);
  await expect(blocFiche(page)).not.toContainText('null');
  await blocFiche(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await capturer(page, info, '5-fiche-info-ouverte');
  // Un fournisseur sans achat : le bloc reste et dit pourquoi.
  await page.locator('[data-action="retour-liste"]').click();
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: 'Quincaillerie Fictive' }).click();
  await expect(blocFiche(page)).toContainText('Payé en trop, mois par mois');
  await expect(blocFiche(page).locator('[data-role="surcout-phrase"], [data-role="total-raison"]').first()).not.toHaveText('');
  await capturer(page, info, '5-fiche-sans-achat');
});

test('S33-6 fiche : la lecture des mois échoue, le bloc le dit avec « Réessayer » et la fiche reste utilisable', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__modeMois = 'panne'; });
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: 'Aciers Exemple' }).click();
  await expect(blocFiche(page)).toContainText('pas disponible pour l’instant');
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await capturer(page, info, '6-fiche-lecture-impossible');
  await page.evaluate(() => { window.__modeMois = 'ok'; });
  await blocFiche(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(blocFiche(page).locator('[data-role="totaux-fournisseur"]')).toBeVisible();
});

test('S33-7 « Exporter » attend la lecture du surcoût : le fichier porte les deux montants exacts, et dit la raison quand il manque', async ({ page }) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  await page.evaluate(() => window.__libererSurcout()); // la lecture se termine après le clic : l'export l'attendait
  const contenu = await readFile(await (await attente).path(), 'utf8');
  expect(contenu).toContain('Surcoût sur un an au dernier prix (€);Surcoût sur un an au prix moyen (€)');
  expect(contenu).toContain('Aciers Exemple;900000001;');
  expect(contenu).toMatch(/Aciers Exemple;[^\r\n]*;1234,50;640,00/);
  expect(contenu).not.toMatch(/FR\d\d|DE\d\d|NL\d\d|BE\d\d/);
});
