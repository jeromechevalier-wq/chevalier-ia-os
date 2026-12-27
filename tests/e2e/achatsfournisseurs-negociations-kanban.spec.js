// Kanban des négociations par fournisseur (07/12/2026) : un test par critère du brief (K1 à K12), une capture par critère. Réseau SIMULÉ (window.__accesBase). Fournisseurs inventés.
// Coût de la hausse récente (avoirs des négociations ouvertes + coût des hausses à décider, lus dans les carnets) : 100 € par article, donc fournisseur un 400 €, deux 300 €, quatre 100 €.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour, montrerEntree } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { AN, AVANT, avoirNegociation, coutArticle, coutFournisseur } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/kanban-negociations/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const MENU_NEG = 'achatsfournisseurs/liste/negociations';
const MENU_FOURN = 'achatsfournisseurs/liste';

const FOURNISSEURS = [['f-un', 'Fournisseur un', '900000001'], ['f-deux', 'Fournisseur deux', '900000002'], ['f-trois', 'Fournisseur trois', '900000003'], ['f-quatre', 'Fournisseur quatre', '900000004']];

const AVOIRS = [avoirNegociation('d1', 'a1', 'f-un', 100), avoirNegociation('d2', 'a2', 'f-un', 100), avoirNegociation('d3', 'a3', 'f-un', 100), avoirNegociation('d4', 'a4', 'f-trois', 50)];
const ANNUELS = ['a8', 'b1', 'b2', 'b3', 'c1'].map((a) => coutArticle(a, AN, 100, 10));
/** `mode` : 'ok' | 'vide' | 'panne' (v_negociations) | 'panne-prix' ; `silence` : jours sans nouvelles de la négociation d1. */
const COUTS = [['f-un', 400, 10], ['f-deux', 300, 8], ['f-trois', 50, 5], ['f-quatre', 100, 10]].flatMap(([f, e, p]) => [coutFournisseur(f, AVANT, e, p), coutFournisseur(f, AN, e / 2, p / 2)]);
async function poserBase(page, mode = 'ok', { silence = 31 } = {}) {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  const neg = (decision_id, article_fournisseur_id, fournisseur_id, x = {}) => ({ decision_id, article_fournisseur_id, fournisseur_id, etat: 'a_negocier', discussion: 'a_negocier', depuis: jour(-3), decide_le: `${jour(-3)}T09:00:00Z`,
    decision_archivee_le: null, terminee_sans_resultat: false, resultat: null, prix_obtenu: null, quantite_an: 10, ...x });
  const negos = [
    neg('d1', 'a1', 'f-un', { depuis: jour(-silence), decide_le: `${jour(-silence)}T09:00:00Z` }), neg('d2', 'a2', 'f-un'),
    neg('d3', 'a3', 'f-un', { discussion: 'en_discussion' }),
    neg('d4', 'a4', 'f-trois', { etat: 'negociee', discussion: 'accord', resultat: 'obtenu', prix_obtenu: 105 }),
  ];
  const journal = [{ id: 'j1', decision_id: 'd3', type: 'contact', ecrit_le: `${jour(-2)}T09:00:00Z` }];
  const aDecider = [['a8', 'f-un', 'A'], ['b1', 'f-deux', 'A'], ['b2', 'f-deux', 'A'], ['b3', 'f-deux', 'A'], ['c1', 'f-quatre', 'B']];
  await page.addInitScript(([fournisseurs, lignes, jrn, candidats, m, iban, couts, avoirs, annuels]) => {
    const vide = m === 'vide';
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
    const liste = (l) => rep(200, l, { 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : '*/0' });
    const parmi = (u, col, l) => { const f = u.searchParams.get(col); return f?.startsWith('in.') ? l.filter((x) => f.slice(4, -1).split(',').map((v) => v.replaceAll('"', '')).includes(String(x[col]))) : l; };
    window.__lectures = [];
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init) => {
        const u = new URL(url);
        const p = window.__fauxPreferences?.traiter(u, init);
        if (p) return p;
        const vue = u.pathname.replace('/rest/v1/', '');
        // Étape 4 des hausses : les carnets (posés par tests/e2e/_faux-carnets.js) ; sans eux, une base qui n'a pas la migration 137.
        const carnets = window.__lireCarnets?.(vue, u.searchParams);
        if (carnets) return Array.isArray(carnets.corps) ? liste(carnets.corps) : rep(carnets.statut, carnets.corps);
        window.__lectures.push(vue);
        if (vue === 'v_carnets_hausses_fournisseurs') return m === 'panne-prix' ? rep(500, { message: 'panne' }) : m === 'retenue-cout' ? new Promise(() => {}) : liste(couts.map((l) => (m === 'une-date' ? { ...l, nb_articles_sans_calcul: 1 } : l)));
        if (vue === 'v_carnets_negociations') return m === 'panne-prix' ? rep(500, { message: 'panne' }) : liste(avoirs.map((l) => (m === 'une-date' && l.decision_id === 'd2' ? { ...l, carnet_id: null, etat: 'sans_carnet', total_euros: null } : l)));
        if (vue === 'v_carnets_hausses') return m === 'panne-prix' ? rep(500, { message: 'panne' }) : liste(parmi(u, 'article_fournisseur_id', annuels));
        const negs = vide ? [] : lignes;
        const cands = vide ? [] : candidats;
        if (vue === 'factures') return liste(factsDe(fournisseurs.map(([fournisseur_id, nom, siren]) => ({ fournisseur_id, nom, siren, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false }))));
        if (vue === 'fournisseurs') return liste(fournisseurs.map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })));
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_td_fournisseurs_factures', 'v_hausses_surcout_fournisseurs'].includes(vue)) return liste([]);
        if (vue === 'v_negociations') return m === 'panne' ? rep(500, { message: 'panne' }) : liste(negs);
        if (vue === 'v_discussions') return liste(negs.map((l) => ({ decision_id: l.decision_id, article_fournisseur_id: l.article_fournisseur_id, etat: l.discussion, decision_archivee_le: null, contacte_le: null })));
        if (vue === 'v_hausses_a_traiter') return liste(cands.filter((c) => c[2] === 'A').map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
        if (vue === 'v_td_articles_poids') return liste(cands.map(([article_fournisseur_id, , poids]) => ({ article_fournisseur_id, poids })));
        if (vue === 'v_hausses_passage') {
          // 132 : le prix d'AVANT (« Hausse sur un an » et « ancien → nouveau » partent de lui) ; une seule date d'achat : pas de prix d'avant.
          const avant = [...negs.map((l) => l.article_fournisseur_id), ...cands.map((c) => c[0])].map((article_fournisseur_id) => { const nb_dates = article_fournisseur_id === 'a2' && m === 'une-date' ? 1 : 2; return { article_fournisseur_id, nb_dates, date_avant: nb_dates >= 2 ? '2024-01-10' : null, prix_avant: nb_dates >= 2 ? 100 : null, date_passage: nb_dates >= 2 ? '2024-01-15' : null }; });
          return liste(parmi(u, 'article_fournisseur_id', avant));
        }
        if (vue === 'v_hausses_etat') {
          const prix = [...negs.map((l) => l.article_fournisseur_id), ...cands.map((c) => c[0])].map((article_fournisseur_id) => ({ article_fournisseur_id, en_hausse: true, a_traiter: true, nb_dates: article_fournisseur_id === 'a2' && m === 'une-date' ? 1 : 2, prix_premier: 100, prix_dernier: 110 }));
          if (u.searchParams.get('a_traiter')) return liste(cands.map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
          return m === 'panne-prix' && u.searchParams.get('select')?.includes('prix_premier') && !u.searchParams.get('select').includes('decide_le') ? rep(500, { message: 'panne' }) : liste(parmi(u, 'article_fournisseur_id', prix));
        }
        if (vue === 'v_hausses_cartes') return liste(parmi(u, 'article_fournisseur_id', cands.map(([article_fournisseur_id]) => ({ article_fournisseur_id, quantite_periode: 10 }))));
        // Aucun article plus cher qu'ailleurs : le calcul du surcoût est vide, les montants s'affichent quand même.
        if (vue === 'v_hausses_calcul_surcout') return liste([]);
        if (vue === 'v_td_prix_lignes') return liste([{ date_prix: '2024-01-15' }]);
        if (vue === 'articles_fournisseur') return liste(parmi(u, 'id', cands.map(([id, fournisseur_id]) => ({ id, fournisseur_id }))));
        if (vue === 'v_journal_negociation') return m === 'sans-journal' ? rep(500, { message: 'panne' }) : liste(jrn);
        return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
      },
    };
  }, [FOURNISSEURS, negos, journal, aDecider, mode, IBAN, COUTS, AVOIRS, ANNUELS]);
}

/** Les mêmes chiffres dans les carnets : 100 € puis 110 €, 10 unités sur 12 mois, donc 100 € par an et par article. */
const CARNETS_H1 = () => carnetsSimples(Object.fromEntries([1, 2, 3].map((n) => [`a${n}`, { reference: 100, dernier: 110, avant: 5, apres: 5, article: `a${n}`, decision: `d${n}` }])), { fournisseur: 'f-un', annuels: { a8: { total: 50, enjeu: 100 } } });

const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const colonne = (page, s) => page.locator(`.kanban-negociations .colonne[data-colonne="${s}"]`);
const tete = (page, s) => colonne(page, s).locator('.colonne-tete h2');
const cartes = (page, s) => colonne(page, s).locator('.carte-negociation');
const carte = (page, s, f) => colonne(page, s).locator(`.carte-negociation[data-fournisseur="${f}"]`);
const montant = (z) => z.locator('[data-role="montant"]');
// N4 (11/12/2026) : une seule carte par fournisseur ; la ligne du montant dit « Coût de la hausse récente : 400,00 € » (la même case que la liste).
const euros = (n) => new RegExp(`^Coût de la hausse récente : ${n},00\\s€`);
const vue = (page, v) => page.locator(`.page-fournisseurs .bascule-vue[data-vue="${v}"]`);
async function ouvrir(page, route = MENU_NEG) {
  await connecter(page, undefined, { route });
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click();
}

test('K1 : le menu « Négociations » ouvre le Kanban, quatre colonnes, une carte par fournisseur, « Colonnes » grisé avec sa raison', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_FOURN);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations$/);
  await expect(vue(page, 'kanban')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.kanban-negociations .colonne-tete h2')).toHaveText(['À décider · 1', 'À négocier · 0', 'En négociation · 1', 'Terminé · 1']);
  await expect(montant(carte(page, 'en_negociation', 'f-un'))).toHaveText(euros(400));
  await expect(page.locator('[data-action="colonnes"]')).toBeDisabled();
  await expect(page.locator('[data-role="colonnes-grisees"] [role="tooltip"]')).toContainText('passe en « Liste »');
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres · 4 statuts');
  await expect(page.locator('table.tableau-fournisseurs')).toHaveCount(0);
  await expect(page.locator('[draggable="true"]', { has: page.locator('.carte-titre') })).toHaveCount(0);
  await capturer(page, 'K1-kanban');
});

test('K2 : « Liste » montre le tableau, « Kanban » revient ; le choix est gardé après un rechargement ; une vue enregistrée n’a pas la bascule', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await vue(page, 'liste').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(3);
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres');
  await capturer(page, 'K2-liste');
  await page.reload();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(3);
  await vue(page, 'kanban').click();
  await expect(cartes(page, 'a_decider')).toHaveCount(1);
  // Une vue enregistrée depuis le Kanban est une liste, sans la bascule.
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Mes relances');
  await page.locator('.dialogue-nouvelle-vue').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.page-fournisseurs h1.titre-vue .bouton-vue-nom')).toHaveText('Mes relances');
  await expect(page.locator('.page-fournisseurs .bascule-vues')).toHaveCount(0);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(3);
  await expect(page.locator('.kanban-negociations')).toHaveCount(0);
});

test('K3 et K4 : un fournisseur = UNE carte, dans sa colonne la plus avancée, avec ses autres statuts en pastilles et UN montant', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.kanban-negociations .carte-negociation[data-fournisseur="f-un"]')).toHaveCount(1);
  const c = carte(page, 'en_negociation', 'f-un');
  await expect(c.locator('[data-role="nombre"]')).toHaveText('1 article');
  await expect(c.locator('.carte-pastille')).toHaveText(['1 à décider', '2 à négocier']);
  await expect(montant(c)).toHaveText(euros(400));
  await expect(montant(carte(page, 'a_decider', 'f-deux'))).toHaveText(euros(300));
  await expect(c.locator('[data-role="contact"]')).toHaveText(`contacté le ${jour(-2).slice(8, 10)}/${jour(-2).slice(5, 7)}`);
  await montant(c).locator('.bouton-info').click();
  await expect(montant(c).locator('[role="tooltip"]')).toHaveText(`Ce que les hausses pas encore réglées de ce fournisseur ont coûté : « À décider », depuis le 01/01/${String(AN).slice(2)} ; en négociation, l’avoir demandé depuis la date de référence de chaque article.`);
  await expect(page).toHaveURL(/liste\/negociations$/); // le ⓘ n'ouvre pas la fiche
  await capturer(page, 'K4-montants');
});

test('K5 : « Terminé » est visible au départ (carte sans montant : « fermé le jj/mm » seulement, comme le dessin) ; le filtre Statut le cache et le dit', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(tete(page, 'termine')).toHaveText('Terminé · 1');
  await expect(montant(carte(page, 'termine', 'f-trois'))).toHaveCount(0);
  await expect(carte(page, 'termine', 'f-trois').locator('[data-role="ferme"]')).toContainText('fermé le');
  await capturer(page, 'K5-termine');
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="negociation"] [data-action="ouvrir-liste-a-cases"]').click();
  await page.locator('.dialogue-filtres input[data-cle="statuts"][data-valeur="termine"]').uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(colonne(page, 'termine').locator('.colonne-vide')).toHaveText('Cachés par le filtre Statut.');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('deux');
  await expect(tete(page, 'a_decider')).toHaveText('À décider · 1');
  await expect(colonne(page, 'en_negociation').locator('.colonne-vide')).toHaveText('Aucun fournisseur');
});

test('K6 : « Poids € » (A au départ) ne change que « À décider », en Kanban comme en Liste ; le chiffre du menu reste', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const bouton = page.locator('.page-fournisseurs [data-action="ouvrir-poids"]');
  await expect(bouton).toHaveText('Poids : Fort');
  const chiffre = entree(page, MENU_NEG).locator('[data-role="compteur-menu"]');
  await expect(chiffre).toContainText('2 fournisseurs');
  await bouton.click();
  await page.locator('.poids-euros-panneau input[data-classe="B"]').check();
  await expect(tete(page, 'a_decider')).toHaveText('À décider · 2');
  await expect(montant(carte(page, 'a_decider', 'f-quatre'))).toHaveText(euros(100));
  await expect(tete(page, 'a_negocier')).toHaveText('À négocier · 0');
  await expect(tete(page, 'en_negociation')).toHaveText('En négociation · 1');
  await expect(chiffre).toContainText('2 fournisseurs');
  await capturer(page, 'K6-poids');
  await page.keyboard.press('Escape');
  await vue(page, 'liste').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await expect(chiffre).toContainText('2 fournisseurs');
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(page.locator('.page-fournisseurs [data-action="ouvrir-poids"]')).toBeHidden();
  await expect(page.locator('tr.ligne-liste[data-cle="f-quatre"] .sn-statut')).toHaveCount(0);
});

test('K8 (40-8, 20/12/2026) l’adresse des négociations d’un fournisseur ouverte À FROID montre ses négociations ; un identifiant inconnu revient à « Négociations » avec un message ; quitter vers « Fournisseurs » ferme la page sans la rouvrir', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, `${MENU_NEG}/f-un`); // à froid : aucune liste affichée avant
  const pageNego = page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]');
  await expect(pageNego.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur un');
  await expect(pageNego.locator('[data-role="negociation-fiche"]')).toBeVisible();
  await expect(entree(page, MENU_NEG)).toHaveAttribute('aria-current', 'page');
  // quitter par le menu « Fournisseurs » : la liste, aucune fiche rouverte (l'adresse n'en porte pas)
  await montrerEntree(page, MENU_FOURN); await entree(page, MENU_FOURN).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste(\?.*)?$/);
  await expect(page.locator('[data-role="fiche-fournisseur"]')).toBeHidden();
  await expect(page.locator('.page-fournisseurs')).not.toHaveClass(/fiche-ouverte/);
  // identifiant inconnu : retour à « Négociations », avec le message
  await page.evaluate((r) => { location.hash = `#/${r}/inconnu-zzz`; }, MENU_NEG);
  await expect(page.locator('.toast').filter({ hasText: 'Ce fournisseur est introuvable : retour à la liste.' })).toBeVisible();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
  await expect(page.locator('[data-role="fiche-fournisseur"]')).toBeHidden();
});

test('K7 (40-5, 20/12/2026) : clic ou Entrée sur une carte ouvre LES NÉGOCIATIONS de ce fournisseur (le cadre complet, avec ses gestes) ; « Fiche du fournisseur → » mène à sa fiche ; « Négociations » reste allumé', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await carte(page, 'en_negociation', 'f-un').locator('.carte-titre').click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-un$/);
  const pageNego = page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]');
  await expect(pageNego.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur un');
  await expect(pageNego.locator('[data-role="negociation-fiche"]')).toBeVisible();
  await expect(pageNego.locator('[data-action="retour-liste"]')).toContainText('Négociations');
  await expect(page.locator('.menu a.menu-entree[data-chemin="achatsfournisseurs/liste/negociations"]')).toHaveAttribute('aria-current', 'page'); // 41 : le menu montre l'écran où l'on est
  await capturer(page, 'K7-negociations-du-fournisseur');
  await page.locator('.menu a.menu-entree[aria-current="page"]').scrollIntoViewIfNeeded(); // la capture montre l'entrée allumée du menu
  await capturer(page, 'K7-menu-negociations-allume');
  await pageNego.locator('[data-action="retour-liste"]').click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations$/);
  await carte(page, 'a_decider', 'f-deux').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-deux$/);
  await expect(pageNego.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur deux');
  await pageNego.locator('[data-role="voir-fiche-fournisseur"]').click();
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-deux/);
});

test('K7 sans onglets : l’adresse est achatsfournisseurs/liste/negociations/<id>', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await carte(page, 'en_negociation', 'f-un').click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-un$/);
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur un');
});

test('K8 : rien en cours : le texte et « Voir tous les fournisseurs »', async ({ page }) => {
  await poserBase(page, 'vide');
  await ouvrir(page);
  await expect(page.locator('[data-role="texte-sans-negociation"]')).toHaveText('Aucun fournisseur à décider, à négocier ou en négociation.');
  await expect(page.locator('.kanban-negociations')).toHaveCount(0);
  await capturer(page, 'K8-vide');
  await page.getByRole('button', { name: 'Voir tous les fournisseurs' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
});

test('K9 : lecture des négociations en échec : l’avis, aucune colonne partielle', async ({ page }) => {
  await poserBase(page, 'panne');
  await ouvrir(page);
  await expect(page.locator('[data-role="avis-negociations"]')).toHaveText('Les négociations n’ont pas pu être lues : le filtre « Statut » ne peut pas s’appliquer.');
  await expect(page.locator('.kanban-negociations')).toHaveCount(0);
  await capturer(page, 'K9-echec');
});

test('K9 coût des hausses illisible : les cartes restent, le montant dit « – ⓘ », « Réessayer »', async ({ page }) => {
  await poserBase(page, 'panne-prix');
  await ouvrir(page);
  await expect(montant(carte(page, 'en_negociation', 'f-un')).locator('[role="tooltip"]')).toHaveText('Le coût des hausses n\'a pas pu être lu. Réessaie.');
  await page.locator('[data-action="reessayer-cout"]').click(); // relit et le redit, sans perdre les cartes
  await expect(page.locator('[data-action="reessayer-cout"]')).toBeVisible();
  await capturer(page, 'K9-cout-illisible');
});

test('K4 partiel : un article sans calcul n’est pas compté « 0 € » ; la carte le dit', async ({ page }) => {
  await poserBase(page, 'une-date');
  await ouvrir(page);
  await expect(montant(carte(page, 'en_negociation', 'f-un'))).toContainText('1 sans calcul');
  await expect(montant(carte(page, 'en_negociation', 'f-un')).locator('[role="tooltip"]')).toContainText('1 article sans calcul : Négociation ouverte avant le nouveau calcul : pas de carnet.');
  await capturer(page, 'K4-partiel');
});

test('K9 journal illisible : « contacté le – ⓘ »', async ({ page }) => {
  await poserBase(page, 'sans-journal');
  await ouvrir(page);
  await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="contact"] [role="tooltip"]')).toContainText('n’ont pas pu être lues');
});

test('K7 focus : au retour de la fiche, le focus revient sur la carte de la même colonne', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await carte(page, 'en_negociation', 'f-un').click();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Fournisseur un');
  await page.goBack();
  await expect(carte(page, 'en_negociation', 'f-un')).toBeFocused();
});

test('K10 : « Fournisseurs » du menu reste un tableau, sans bascule ni « Poids € » ; aucune lecture du Kanban', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_FOURN);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await expect(page.locator('[data-role="nouvelles-jours"]')).toHaveCount(1);
  await expect(page.locator('.page-fournisseurs .bascule-vues')).toHaveCount(0);
  await expect(page.locator('.page-fournisseurs [data-action="ouvrir-poids"]')).toBeHidden();
  const lues = await page.evaluate(() => window.__lectures);
  expect(lues.filter((v) => ['v_td_articles_poids', 'v_hausses_cartes', 'v_hausses_calcul_surcout'].includes(v))).toEqual([]);
  await capturer(page, 'K10-fournisseurs');
});

for (const theme of ['sombre', 'clair']) {
  test(`K11-${theme} : le Kanban se lit en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(montant(carte(page, 'en_negociation', 'f-un'))).toHaveText(euros(400));
    const contrastes = await page.evaluate(() => {
      const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const g2 = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g2(r) + 0.7152 * g2(g) + 0.0722 * g2(b); };
      return ['.carte-titre', '.carte-sous', '.carte-relancer'].map((sel) => {
        const e = document.querySelector(`.kanban-negociations ${sel}`);
        const [a, b] = [lum(rgb(getComputedStyle(e).color)), lum(rgb(getComputedStyle(e.closest('.carte-negociation')).backgroundColor))].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
      });
    });
    for (const c of contrastes) expect(c).toBeGreaterThan(4);
    await capturer(page, `K11-${theme}`);
  });
}

for (const [jours, present] of [[6, 0], [7, 1], [8, 1]]) { // N2-11 : à relancer à partir de 7 jours
  test(`K12 N2-11 : à ${jours} jours sans nouvelles, « ⚠ à relancer » ${present ? 'est là' : 'est absent'}`, async ({ page }) => {
    await poserBase(page, 'ok', { silence: jours });
    await ouvrir(page);
    await expect(montant(carte(page, 'en_negociation', 'f-un'))).toHaveText(euros(400));
    await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="relancer"]')).toHaveCount(present);
    if (present) { await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="relancer"]')).toHaveText(`⚠ à relancer (${jours} j)`); await capturer(page, 'K12-a-relancer'); }
  });
}

test('H1 : « Coût de la hausse récente » : le même montant sur la carte, dans la liste et en additionnant les deux cases de l’écran du fournisseur (150 € + 50 €) ; l’enjeu par an reste à part (400 €)', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 900 });
  // Étape 4 des hausses (22/12/2026) : l'écran du fournisseur lit l'enjeu par an dans les carnets de la base ; ici, le même calcul (écart × quantité sur 12 mois), donc le même total que la liste.
  await poserFauxCarnets(page, CARNETS_H1());
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await expect(montant(carte(page, 'en_negociation', 'f-un'))).toHaveText(euros(200)); // une seule carte : 3 × 50 € d'avoir demandé + 50 € à décider
  await vue(page, 'liste').click();
  const dansLaListe = page.locator('tr.ligne-liste[data-cle="f-un"] td.col-cout');
  await expect(dansLaListe.locator('[data-role="recent-montant"]')).toHaveText(/^200,00\s€$/);
  await expect(page.locator('table.tableau-fournisseurs th[data-colonne="avoir"]')).toHaveCount(0);
  await capturer(page, 'H1-liste-fournisseurs');
  await page.locator('tr.ligne-liste[data-cle="f-un"] [data-action="ouvrir-fiche"]').click();
  const fiche = page.locator('[data-role="negociation-fiche"]').filter({ visible: true });
  // La fiche « négociation simplifiée » (N3) dit le même montant dans sa phrase (plus de cartes par article) ; l'avoir est dans « Pour toi seulement ».
  // NG3 : le même montant dans le chiffre « En jeu dans les négociations en cours » (les deux chiffres remplacent la phrase) ; la hausse de chaque article s'écrit « 100 € / an » comme dans le dessin validé (avec « ≈ », comme les autres écrans).
  await fiche.locator('[data-onglet="en-cours"]').first().click();
  const enCours = Number((await fiche.locator('[data-role="chiffre-en-cours"] .nf-chiffre-enjeu strong').innerText()).replace(/[^\d]/g, ''));
  await fiche.locator('[data-onglet="a-decider"]').first().click(); // 24/12/2026 : chaque chiffre est dans son onglet
  const aDecider = Number((await fiche.locator('[data-role="chiffre-a-decider"] .nf-chiffre-enjeu strong').innerText()).replace(/[^\d]/g, ''));
  await fiche.locator('[data-onglet="en-cours"]').first().click();
  expect(enCours + aDecider).toBe(400); // les deux chiffres se partagent l'ancien total
  await expect(fiche.locator('[data-role="chiffre-en-cours"]')).toContainText(/150,00\s€/);
  await fiche.locator('[data-onglet="a-decider"]').first().click();
  await expect(fiche.locator('[data-role="chiffre-a-decider"]')).toContainText(/À décider : coût de la hausse récente\s*:?\s*50,00\s€/);
  await fiche.locator('[data-onglet="en-cours"]').first().click();
  await expect(fiche.locator('[data-role="enjeu-article"][data-decision="d1"] strong')).toHaveText(/^≈ 100\s€$/);
  await fiche.locator('[data-action="contacter-groupe"]').click();
  await page.locator('.nf-dialogue [data-role="repli-pour-toi"] > summary').click(); // 27/12/2026 : replié à l'ouverture
  await expect(page.locator('.nf-dialogue [data-role="pour-toi-avoir"]')).toBeVisible();
  await page.screenshot({ path: `${DOSSIER}H1-fiche.png`, animations: 'disabled' });
});
