// Idée 33 (PR B, 01/12/2026) : le surcoût sur un an par fournisseur, dans l'écran Fournisseurs. Un test par point (le nom commence par son numéro), une capture par point.
//  S33-1 la liste s'affiche D'ABORD, la colonne « Surcoût sur un an » dit « … » pendant la lecture (la vue est lente, aucun écran ne l'attend), puis se redessine sur place (la recherche garde le focus) ;
//  S33-2 les deux montants (dernier prix, prix moyen), les raisons F1 à F5 en mots exacts (jamais une cellule vide), « 0 € (le moins cher) » seulement face à un concurrent ;
//  S33-3 tri et filtre de la colonne ; S33-4 vue absente : la liste reste entière, la colonne dit « pas disponible pour l’instant » ;
//  S33-5 la fiche : le bloc « Payé en trop, mois par mois » (graphique prêt, total égal à la colonne, ⓘ lu au clic) ; S33-6 fiche : lecture impossible + « Réessayer » ;
//  S33-7 « Exporter » grisé pendant la lecture, puis le fichier porte les deux montants exacts ; S33-8 une colonne entière en F2 : le texte passe à la ligne, pas de défilement horizontal ;
//  S33-9 l'ⓘ illisible dit « Réessayer » ; S33-10 « Exporter le détail » ; S33-11 un filtre sur le surcoût non lu ne dit pas « aucun fournisseur ne correspond ».
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, cliquerStylo } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}S33-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';
const TEXTE_F2 = 'pas de comparaison (aucun article comparé à un autre fournisseur)';
// N3-B (règle de Jérôme du 02/12/2026) : un montant qui MANQUE (F2, F3, F4) s'écrit « – » suivi du ⓘ commun, la raison dans la bulle ; une valeur connue (F1, F5) reste écrite.
const BULLE_F2 = 'Pas de comparaison (aucun article comparé à un autre fournisseur).';
const BULLE_F3 = 'Aucun achat sur 12 mois.';
const BULLE_F4 = 'Pas disponible pour l’instant : le calcul du surcoût n’a pas pu être lu.';
async function attendreManque(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}

const fourn = (id, nom, siren, iban) => ({ fournisseur_id: id, siren, nom, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
const ligneSurcout = (id, nom, x) => ({ fournisseur_id: id, fournisseur: nom, nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 2, nb_plus_chers_moyen: 2,
  surcout_periode: 1234.5, surcout_an: 1234.5, surcout_periode_moyen: 617.25, surcout_an_moyen: 617.25, periode_mois: 12, mois_couverts: 12, ...x });
const moisAciers = (article, reference, mois, q, unite, ea, eb) => ({ fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', article_fournisseur_id: article, article_reference_id: reference, mois, nb_achats: 1, quantite: q, unite,
  ecart_unitaire: ea, ecart_unitaire_moyen: eb, surcout_mois: q * ea, surcout_mois_moyen: q * eb, periode_mois: 12, mois_couverts: 12 });
const calculAciers = (x) => ({ fournisseur_id: 'f-aciers', fournisseur: 'Aciers Exemple', nb_achats_periode: 3, periode_mois: 12, mois_couverts: 12, date_dernier: '2026-10-20', date_moins_cher: '2026-09-20', ...x });

/**
 * Jeu inventé : six fournisseurs. Aciers paie 1 234,50 € de trop au dernier prix (600 + 634,50, ses deux articles ; 617,25 au prix moyen : 300 + 317,25, les mois de la fiche donnent les
 * mêmes sommes), Béton 120 €, Négoce est le moins cher partout (F1), Quincaillerie n'a aucun achat (F3), Chaux n'a aucun article comparé (F2), Peinture paie moins de 1 € (F5).
 */
function jeu(x = {}) {
  return {
    file: [fourn('f-aciers', 'Aciers Exemple', '900000001', IBAN), fourn('f-beton', 'Béton Démo', '900000002', IBAN2), fourn('f-negoce', 'Négoce Démo', '900000003', IBAN2),
      fourn('f-quinc', 'Quincaillerie Fictive', '900000004', IBAN), fourn('f-chaux', 'Chaux Seule', '900000005', IBAN2), fourn('f-peinture', 'Peinture Légère', '900000006', IBAN)],
    confirmations: [],
    fournisseurs: [['f-aciers', 'Aciers Exemple', '900000001'], ['f-beton', 'Béton Démo', '900000002'], ['f-negoce', 'Négoce Démo', '900000003'], ['f-quinc', 'Quincaillerie Fictive', '900000004'],
      ['f-chaux', 'Chaux Seule', '900000005'], ['f-peinture', 'Peinture Légère', '900000006']].map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })),
    surcouts: [
      ligneSurcout('f-aciers', 'Aciers Exemple', {}),
      ligneSurcout('f-beton', 'Béton Démo', { nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1, nb_plus_chers_moyen: 1, surcout_periode: 100, surcout_an: 120, surcout_periode_moyen: 50, surcout_an_moyen: 60 }),
      ligneSurcout('f-negoce', 'Négoce Démo', { nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }),
      ligneSurcout('f-chaux', 'Chaux Seule', { nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 0, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: null, surcout_an: null, surcout_periode_moyen: null, surcout_an_moyen: null }),
      ligneSurcout('f-peinture', 'Peinture Légère', { nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1, nb_plus_chers_moyen: 1, surcout_periode: 0.2, surcout_an: 0.2, surcout_periode_moyen: 0.1, surcout_an_moyen: 0.1 }),
    ],
    mois: [moisAciers('a1', 'r1', '2026-08', 200, 'u', 1, 0.5), moisAciers('a1', 'r1', '2026-10', 400, 'u', 1, 0.5), moisAciers('a2', 'r2', '2026-10', 317.25, 'kg', 2, 1)],
    calculs: [
      calculAciers({ article_fournisseur_id: 'a1', article_reference_id: 'r1', quantite_periode: 600, montant_periode: 6600, article_moins_cher_id: 'a9', fournisseur_moins_cher: 'Négoce Démo', prix_dernier: 11, prix_moins_cher: 10,
        ecart_unitaire: 1, surcout_periode: 600, surcout_an: 600, prix_moyen: 11, article_moins_cher_moyen_id: 'a9', fournisseur_moins_cher_moyen: 'Négoce Démo', montant_periode_moins_cher_moyen: 300,
        quantite_periode_moins_cher_moyen: 30, prix_moyen_moins_cher: 10.5, ecart_unitaire_moyen: 0.5, surcout_periode_moyen: 300, surcout_an_moyen: 300, unite: 'u' }),
      calculAciers({ article_fournisseur_id: 'a2', article_reference_id: 'r2', quantite_periode: 317.25, montant_periode: 3807, article_moins_cher_id: 'a8', fournisseur_moins_cher: 'Négoce Démo', prix_dernier: 12, prix_moins_cher: 10,
        ecart_unitaire: 2, surcout_periode: 634.5, surcout_an: 634.5, prix_moyen: 12, article_moins_cher_moyen_id: 'a8', fournisseur_moins_cher_moyen: 'Négoce Démo', montant_periode_moins_cher_moyen: 3000,
        quantite_periode_moins_cher_moyen: 300, prix_moyen_moins_cher: 11, ecart_unitaire_moyen: 1, surcout_periode_moyen: 317.25, surcout_an_moyen: 317.25, unite: 'kg' }),
    ],
    cartes: [{ article_fournisseur_id: 'a1', article_reference_id: 'r1', montant_periode: 6600 }, { article_fournisseur_id: 'a9', article_reference_id: 'r1', montant_periode: 4000 },
      { article_fournisseur_id: 'a2', article_reference_id: 'r2', montant_periode: 3807 }, { article_fournisseur_id: 'a8', article_reference_id: 'r2', montant_periode: 5000 }],
    articles: [
      { article_fournisseur_id: 'a1', article_reference_id: 'r1', fournisseur: 'Aciers Exemple', reference_fournisseur: 'AC-1', designation: 'Poutrelle acier 3 m', libelle_reference: 'Poutrelle', origine_rapprochement: 'valide' },
      { article_fournisseur_id: 'a9', article_reference_id: 'r1', fournisseur: 'Négoce Démo', reference_fournisseur: 'NG-9', designation: 'Poutrelle 3 m', libelle_reference: 'Poutrelle', origine_rapprochement: 'valide' },
      { article_fournisseur_id: 'a2', article_reference_id: 'r2', fournisseur: 'Aciers Exemple', reference_fournisseur: 'AC-2', designation: 'Fer à béton', libelle_reference: 'Fer', origine_rapprochement: 'valide' },
      { article_fournisseur_id: 'a8', article_reference_id: 'r2', fournisseur: 'Négoce Démo', reference_fournisseur: 'NG-8', designation: 'Fer à béton 12', libelle_reference: 'Fer', origine_rapprochement: 'valide' },
    ],
    ...x,
  };
}

/**
 * Pose la connexion et le faux réseau. `modeSurcout` : 'ok' (défaut) | 'absente' (404, la vue n'existe pas) | 'panne' (500) | 'retenue' (la vue ne répond qu'après `window.__libererSurcout()`).
 * `window.__modeMois` / `window.__modeDetail` : 'panne' fait échouer la lecture des mois (bloc de la fiche) / du détail (ⓘ) ; `window.__lectures` compte les lectures par vue.
 */
async function poserBase(page, donnees = jeu(), modeSurcout = 'ok') {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, mode]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__requetes = [];
    window.__lectures = {};
    window.__modeMois = 'ok';
    window.__modeDetail = 'ok';
    let liberer = () => {};
    const barriere = new Promise((r) => { liberer = r; });
    window.__libererSurcout = () => liberer();
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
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
        if (u.pathname === '/rest/v1/factures') return liste(factsDe(etat.file));
        if (u.pathname === '/rest/v1/ibans_confirmes') return liste(etat.confirmations);
        if (u.pathname === '/rest/v1/fournisseurs') return liste(etat.fournisseurs);
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste([]);
        if (u.pathname === '/rest/v1/factures') return liste([]);
        if (u.pathname === '/rest/v1/v_td_fournisseurs_factures') return liste([]); // colonne « Total dépensé » : voir achatsfournisseurs-total.spec.js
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
        if (u.pathname === '/rest/v1/v_hausses_calcul_surcout') return window.__modeDetail === 'panne' ? rep(500, { message: 'panne simulée' }) : liste(etat.calculs);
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
const ouvrirFiche = (page, nom) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: nom }).click();
const boutonExport = (page) => page.locator('[data-action="exporter-fournisseurs"]');

test('S33-1 la liste s’affiche d’abord, la colonne dit « … » pendant la lecture du surcoût, puis les montants arrivent sur place : la recherche garde son focus', async ({ page }, info) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toContainText('Surcoût sur un an');
  await expect(page.locator('th[data-colonne="surcout"] [data-role="surcout-sous-titre"]')).toHaveText('dernier prix · prix moyen');
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="surcout-lecture"]')).toHaveText('…'); // la liste est là, la vue n'a pas répondu
  await expect(page.locator('tr.ligne-liste')).toHaveCount(6);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
  await recherche.focus();
  await capturer(page, info, '1-liste-pendant-la-lecture');
  await page.evaluate(() => window.__libererSurcout());
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="surcout-dernier"]')).toContainText(/≈\s*1\s*200\s*€/);
  await expect(page.locator('[data-role="surcout-lecture"]')).toHaveCount(0);
  await expect(recherche).toBeFocused(); // la zone s'est redessinée sur place, pas toute la page
  await capturer(page, info, '1-liste-montants-arrives');
});

test('S33-2 B3 deux montants par fournisseur ; une valeur connue reste écrite (F1, F5), un montant qui manque est « – ⓘ » et sa bulle dit pourquoi (F2, F3), jamais une cellule vide', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const aciers = celluleDe(page, 'f-aciers');
  await expect(aciers.locator('[data-role="surcout-dernier"]')).toHaveText(/^≈\s*1\s*200\s*€$/);
  await expect(aciers.locator('[data-role="surcout-moyen"]')).toHaveText('≈ 620 €');
  await expect(celluleDe(page, 'f-beton').locator('[data-role="surcout-dernier"]')).toHaveText('≈ 120 €');
  await expect(celluleDe(page, 'f-negoce')).toHaveText('0 € (le moins cher)'); // F1 : il a des concurrents, il est le moins cher
  await attendreManque(celluleDe(page, 'f-quinc'), BULLE_F3); // F3 : absent de la vue
  await attendreManque(celluleDe(page, 'f-chaux'), BULLE_F2); // F2 : aucun article comparé à un autre fournisseur (jamais « 0 € (le moins cher) »)
  for (const cle of ['f-quinc', 'f-chaux']) expect(await celluleDe(page, cle).innerText()).not.toMatch(/aucun achat|pas de comparaison/i); // plus de phrase dans la case
  for (const cle of ['f-negoce', 'f-peinture', 'f-aciers']) await expect(celluleDe(page, cle).locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  // Le ⓘ ouvre sa bulle, jamais la fiche du fournisseur.
  await celluleDe(page, 'f-chaux').locator('button[data-role="info"]').click();
  await expect(celluleDe(page, 'f-chaux').locator('[role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveCount(0);
  await expect(celluleDe(page, 'f-peinture')).toHaveText('moins de 1 €'); // F5 : un écart réel qui fait moins de 1 € sur un an
  for (const cle of ['f-aciers', 'f-beton', 'f-negoce', 'f-quinc', 'f-chaux', 'f-peinture']) await expect(celluleDe(page, cle)).not.toHaveText('');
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
  // Le tri « décroissant » met le plus gros surcoût en tête, les fournisseurs sans montant (F1, F2, F3) en dernier.
  const decroissant = premier[0] === 'Aciers Exemple' ? premier : second;
  expect(decroissant.slice(0, 3)).toEqual(['Aciers Exemple', 'Béton Démo', 'Peinture Légère']);
  expect(decroissant.slice(3).sort()).toEqual(['Chaux Seule', 'Négoce Démo', 'Quincaillerie Fictive']);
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

test('S33-4 B3 cas d’erreur : vue absente, la liste reste entière et chaque cellule montre « – ⓘ » (bulle : « Pas disponible pour l’instant… »)', async ({ page }, info) => {
  await poserBase(page, jeu(), 'absente');
  await ouvrir(page);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(6);
  for (const cle of ['f-aciers', 'f-beton', 'f-negoce', 'f-quinc', 'f-chaux', 'f-peinture']) await attendreManque(celluleDe(page, cle), BULLE_F4);
  await celluleDe(page, 'f-aciers').locator('button[data-role="info"]').hover();
  await capturer(page, info, '4-vue-absente');
});

test('S33-5 la fiche : le bloc « Payé en trop, mois par mois » (graphique prêt, total sur un an égal à la colonne), le ⓘ ne lit le détail qu’au clic', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const colonne = await celluleDe(page, 'f-aciers').locator('[data-role="surcout-dernier"]').textContent();
  const colonneMoyen = await celluleDe(page, 'f-aciers').locator('[data-role="surcout-moyen"]').textContent();
  await ouvrirFiche(page, 'Aciers Exemple');
  await expect(blocFiche(page)).toBeVisible();
  await expect(blocFiche(page)).toContainText('Payé en trop, mois par mois');
  await expect(blocFiche(page)).toContainText('par rapport au moins cher de chaque article');
  await expect(blocFiche(page).locator('[data-role="totaux-fournisseur"]')).toBeVisible();
  await expect(blocFiche(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  // Le même chiffre que la colonne de la liste, en orange (dernier prix) puis gris (prix moyen).
  await expect(blocFiche(page).locator('[data-role="total-an-valeur"]').first()).toHaveText(colonne);
  await expect(blocFiche(page).locator('[data-role="total-an-valeur"]').nth(1)).toHaveText(colonneMoyen);
  const couleur = (loc) => loc.evaluate((e) => getComputedStyle(e).color);
  const attention = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--attention)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  expect(await couleur(blocFiche(page).locator('[data-role="total-an-valeur"]').first())).toBe(attention); // « Sur un an » au dernier prix : orange, comme le dessin
  expect(await lectures(page, 'v_hausses_calcul_surcout')).toBe(0); // le détail du ⓘ n'est lu qu'au clic
  await blocFiche(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await capturer(page, info, '5-fiche-bloc');
  await blocFiche(page).locator('.cs-info').click();
  await expect(blocFiche(page).locator('.cs-bulle')).toContainText('Comment on arrive à ces deux montants');
  await expect(blocFiche(page).locator('[data-role="legende-lettres"]')).toBeVisible();
  expect(await lectures(page, 'v_hausses_calcul_surcout')).toBe(1);
  // L'ⓘ et le tableau disent la même chose : le total de l'étape 3 reprend les chiffres de la colonne, et chaque mois de l'étape 2 a sa ligne.
  await expect(blocFiche(page).locator('[data-role="total-an"]')).toContainText(colonne);
  await expect(blocFiche(page).locator('[data-role="detail-mois"] tbody tr')).toHaveCount(3);
  await expect(blocFiche(page)).not.toContainText('null');
  await blocFiche(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await capturer(page, info, '5-fiche-info-ouverte');
  // Un fournisseur sans achat : le bloc reste et dit pourquoi.
  await page.locator('[data-action="retour-liste"]').click();
  await ouvrirFiche(page, 'Quincaillerie Fictive');
  await expect(blocFiche(page)).toContainText('Payé en trop, mois par mois');
  await expect(blocFiche(page).locator('[data-role="surcout-phrase"]')).toHaveText('Aucun achat de ce fournisseur sur les 12 derniers mois.');
  await capturer(page, info, '5-fiche-sans-achat');
});

test('S33-6 fiche : la lecture des mois échoue, le bloc le dit avec « Réessayer » et la fiche reste utilisable', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__modeMois = 'panne'; });
  await ouvrirFiche(page, 'Aciers Exemple');
  await expect(blocFiche(page)).toContainText('n’a pas pu être lu'); // vraie erreur de lecture : style erreur, jamais « pas disponible » (décision du 05/12/2026)
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await capturer(page, info, '6-fiche-lecture-impossible');
  await page.evaluate(() => { window.__modeMois = 'ok'; });
  await blocFiche(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(blocFiche(page).locator('[data-role="totaux-fournisseur"]')).toBeVisible();
});

test('S33-7 « Exporter » est grisé pendant la lecture du surcoût (un seul fichier), puis le fichier porte les deux montants exacts et la raison quand il manque', async ({ page }) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  await expect(boutonExport(page)).toBeDisabled();
  await expect(boutonExport(page)).toContainText('Exporter …');
  await page.evaluate(() => window.__libererSurcout());
  await expect(boutonExport(page)).toBeEnabled();
  await expect(boutonExport(page)).toHaveText('Exporter');
  const attente = page.waitForEvent('download');
  await boutonExport(page).click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  // N3-B (cas 3 du 02/12/2026) : les colonnes de chiffres restent vides quand le montant manque ; « Remarque », la dernière colonne, dit pourquoi.
  expect(contenu).toContain('Surcoût sur un an au dernier prix (€);Surcoût sur un an au prix moyen (€);Remarque');
  expect(contenu).toMatch(/Aciers Exemple;[^\r\n]*;1234,50;617,25;"?Total dépensé : factures des 12 derniers mois[^\r\n]*;;;;;;\r\n/); // 062 puis 06/12 : « Nom court » et « Articles en négociation » (vides) puis « à décider » et « terminés » (07/12/2026)
  expect(contenu).toMatch(/Chaux Seule;[^\r\n;]*;[^\r\n]*;;;"Total dépensé : factures des 12 derniers mois ; Surcoût : pas de comparaison \(aucun article comparé à un autre fournisseur\)[^\r\n]*";;;;;;;;\r\n/);
  expect(contenu).toMatch(/Quincaillerie Fictive;[^\r\n]*;;;"Total dépensé : factures des 12 derniers mois ; Surcoût : aucun achat sur 12 mois[^\r\n]*";;;;;;;;\r\n/);
  expect(contenu).not.toMatch(/FR\d\d|DE\d\d|NL\d\d|BE\d\d/);
});

test('S33-8 B3 une colonne entière en F2 : chaque cellule est « – ⓘ » sur une seule ligne (plus de phrase longue dans la colonne), la page ne défile pas horizontalement', async ({ page }, info) => {
  const tous = jeu();
  tous.surcouts = tous.surcouts.map((l) => ({ ...l, nb_articles_compares: 0, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: null, surcout_an: null, surcout_periode_moyen: null, surcout_an_moyen: null }));
  await poserBase(page, tous);
  await ouvrir(page);
  await attendreManque(celluleDe(page, 'f-aciers'), BULLE_F2);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  // Avant N3-B, la phrase longue passait sur plusieurs lignes ; maintenant la case ne porte que « – ⓘ » : une seule ligne, la phrase est dans la bulle.
  const lignes = await celluleDe(page, 'f-aciers').locator('[data-role="surcout-raison"]').evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
  expect(lignes).toBe(1);
  expect(TEXTE_F2.length).toBeGreaterThan(40); // les mots de la base ne changent pas (ils sont dans la bulle, en phrase)
  expect(BULLE_F2.toLowerCase()).toBe(`${TEXTE_F2}.`);
  await capturer(page, info, '8-colonne-entiere-en-F2');
});

test('S33-9 l’ⓘ du bloc : le détail illisible le dit avec « Réessayer », qui relit seulement le détail', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await ouvrirFiche(page, 'Aciers Exemple');
  await expect(blocFiche(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  await page.evaluate(() => { window.__modeDetail = 'panne'; });
  await blocFiche(page).locator('.cs-info').click();
  await expect(blocFiche(page).locator('[data-role="calcul-erreur"]')).toContainText('Le calcul n’a pas pu être lu');
  await blocFiche(page).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await capturer(page, info, '9-info-illisible');
  await page.evaluate(() => { window.__modeDetail = 'ok'; });
  const avant = await lectures(page, 'v_hausses_surcout_mois');
  await blocFiche(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(blocFiche(page).locator('[data-role="etapes-fournisseur"]')).toBeVisible();
  expect(await lectures(page, 'v_hausses_surcout_mois')).toBe(avant); // seul le détail a été relu, pas le bloc
});

test('S33-10 « Exporter le détail » télécharge le même calcul que l’ⓘ, une cellule sans montant dit pourquoi', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await ouvrirFiche(page, 'Aciers Exemple');
  await blocFiche(page).locator('.cs-info').click();
  await expect(blocFiche(page).locator('[data-role="etapes-fournisseur"]')).toBeVisible();
  const attente = page.waitForEvent('download');
  await blocFiche(page).locator('[data-action="exporter-detail-surcout"]').click();
  const telechargement = await attente;
  expect(telechargement.suggestedFilename()).toMatch(/^surcout-aciers-exemple-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu).toContain('Sur un an (fournisseur)');
  expect(contenu).toContain('1234,50');
  expect(contenu).toContain('Total sur 12 mois');
});

test('S33-11 un filtre sur le surcoût posé avant la fin de la lecture, ou après un échec, le dit au lieu de « Aucun fournisseur ne correspond »', async ({ page }, info) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  await page.locator('[data-action="filtrer-colonne"][data-colonne="surcout"]').click();
  await page.getByRole('dialog').locator('[data-groupe="surcout"] input').first().fill('500');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('[data-role="texte-sans-resultat"]')).toContainText('Le surcoût n’est pas encore lu');
  await capturer(page, info, '11-filtre-avant-la-lecture');
  await page.evaluate(() => window.__libererSurcout());
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1); // la lecture arrive : le filtre s'applique
});

test('S33-11b après un échec de lecture, le même filtre dit « pas disponible pour l’instant »', async ({ page }) => {
  await poserBase(page, jeu(), 'absente');
  await ouvrir(page);
  await attendreManque(celluleDe(page, 'f-aciers'), BULLE_F4);
  await page.locator('[data-action="filtrer-colonne"][data-colonne="surcout"]').click();
  await page.getByRole('dialog').locator('[data-groupe="surcout"] input').first().fill('500');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('[data-role="texte-sans-resultat"]')).toContainText('Le surcoût n’est pas disponible pour l’instant');
});

test('S33-12 une fiche qui se redessine sans rien de changé garde son graphique et son ⓘ ouvert ; passer à une autre fiche libère le graphique de la première', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await ouvrirFiche(page, 'Aciers Exemple');
  await expect(blocFiche(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  await blocFiche(page).locator('.cs-info').click();
  await expect(blocFiche(page).locator('[data-role="etapes-fournisseur"]')).toBeVisible();
  await page.evaluate(() => { window.__marque = document.querySelector('[data-role="surcout-fiche"] [data-role="graphique"]'); });
  // Le stylo d'un champ puis « Annuler » redessine la fiche : rien n'a changé pour le bloc (20/12/2026 : un stylo par champ, plus de « Modifier »).
  await cliquerStylo(page.locator('[data-role="fiche"]'), 'nom');
  await page.locator('[data-role="fiche"] [data-action="annuler-fiche"]').click();
  await expect(blocFiche(page).locator('[data-role="etapes-fournisseur"]')).toBeVisible();
  expect(await page.evaluate(() => window.__marque === document.querySelector('[data-role="surcout-fiche"] [data-role="graphique"]'))).toBe(true);
  expect(await lectures(page, 'v_hausses_surcout_mois')).toBe(1); // aucune relecture
});
