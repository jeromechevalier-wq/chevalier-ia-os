// N4 (11/12/2026) : le menu « Négociations » : Kanban par défaut à UNE carte par fournisseur, Liste à côté. Un test par critère du brief (N4-01 à N4-13), une capture par critère
// (rangées HORS du dépôt : N4_CAPTURES, sinon le dossier du test). Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs, articles et montants inventés.
// Coût de la hausse récente (lu dans les carnets) : fournisseur un 200 € (100 € d'avoir demandé + 100 € à décider), deux 80 €, trois 100 €, quatre 60 €, cinq « – » (tout est fermé) ; coût depuis le 1er janvier de cette année : trois 900 €, un 150 €.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, jour, montrerEntree } from './outils.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { AN, AVANT, avoirNegociation, colonneCout, coutArticle, coutFournisseur } from './_couts-hausses.js';

const DOSSIER = process.env.N4_CAPTURES ? `${process.env.N4_CAPTURES.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/negociations-une-carte/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const MENU_NEG = 'achatsfournisseurs/liste/negociations';
const MENU_FOURN = 'achatsfournisseurs/liste';
const jjmm = (n) => `${jour(n).slice(8, 10)}/${jour(n).slice(5, 7)}`;

const FOURNISSEURS = [['f-un', 'Fournisseur un', '900000001'], ['f-deux', 'Fournisseur deux', '900000002'], ['f-trois', 'Fournisseur trois', '900000003'], ['f-quatre', 'Fournisseur quatre', '900000004'], ['f-cinq', 'Fournisseur cinq', '900000005']];

/**
 * Le jeu : f-un = 1 article en négociation + 1 à décider ; f-deux = 1 article fermé + 1 en négociation (contacté il y a `silence` jours) ; f-trois = 1 à négocier, pas contacté (Ciment gris) ;
 * f-quatre = 1 à décider seulement ; f-cinq = tout fermé. `mode` : 'ok' | 'deux-ferme' (f-deux n'a plus rien d'ouvert) | 'vide' | 'panne' | 'sans-journal' | 'une-date' (l'article de f-trois n'a qu'une date d'achat : pas de prix d'avant).
 */
async function poserBase(page, mode = 'ok', { silence = 7 } = {}) {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  const neg = (decision_id, article_fournisseur_id, fournisseur_id, x = {}) => ({ decision_id, article_fournisseur_id, fournisseur_id, etat: 'a_negocier', discussion: 'a_negocier', depuis: jour(-30), decide_le: `${jour(-30)}T09:00:00Z`,
    decision_archivee_le: null, terminee_sans_resultat: false, resultat: null, prix_obtenu: null, quantite_an: 10, designation: `Article ${article_fournisseur_id}`, reference_fournisseur: `REF-${article_fournisseur_id}`, saisi_le: null, fin_le: null, ...x });
  const ferme = (decision_id, article, fournisseur, jours) => neg(decision_id, article, fournisseur, { etat: 'negociee', discussion: 'accord', resultat: 'obtenu', prix_obtenu: 105, saisi_le: `${jour(-jours)}T10:00:00Z` });
  const negos = [
    neg('d1', 'a1', 'f-un', { discussion: 'en_discussion', depuis: jour(-4), decide_le: `${jour(-4)}T09:00:00Z` }),
    ferme('d2', 'b1', 'f-deux', 9),
    ...(mode === 'deux-ferme' ? [ferme('d3', 'b2', 'f-deux', 2)] : [neg('d3', 'b2', 'f-deux', { discussion: 'en_discussion' })]),
    neg('d4', 'c1', 'f-trois', { depuis: jour(-3), decide_le: `${jour(-3)}T09:00:00Z`, designation: 'Ciment gris', reference_fournisseur: 'REF-CIM-77' }),
    ferme('d5', 'e1', 'f-cinq', 5),
  ];
  const journal = [{ id: 'j1', decision_id: 'd1', type: 'contact', ecrit_le: `${jour(-2)}T09:00:00Z` }, ...(mode === 'deux-ferme' ? [] : [{ id: 'j2', decision_id: 'd3', type: 'contact', ecrit_le: `${jour(-silence)}T09:00:00Z` }])];
  const aDecider = [['a2', 'f-un', 'A'], ['q1', 'f-quatre', 'A']];
  const COUTS = [['f-un', 200, 150], ['f-deux', 80, 40], ['f-trois', 100, 900], ['f-quatre', 60, 30], ['f-cinq', 50, 20]].flatMap(([f, avant, an]) => [coutFournisseur(f, AVANT, avant, 10), coutFournisseur(f, AN, an, 5)]);
  const AVOIRS = [avoirNegociation('d1', 'a1', 'f-un', 100), avoirNegociation('d3', 'b2', 'f-deux', 80), avoirNegociation('d4', 'c1', 'f-trois', mode === 'une-date' ? null : 100)];
  const ANNUELS = [coutArticle('a2', AN, 100, 10), coutArticle('q1', AN, 60, 6)];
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
        window.__lectures.push(vue);
        const negs = vide ? [] : lignes;
        const cands = vide ? [] : candidats;
        if (vue === 'factures') return liste(factsDe(fournisseurs.map(([fournisseur_id, nom, siren]) => ({ fournisseur_id, nom, siren, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false }))));
        if (vue === 'fournisseurs') return liste(fournisseurs.map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })));
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_td_fournisseurs_factures'].includes(vue)) return liste([]);
        if (vue === 'v_carnets_negociations') return liste(avoirs);
        if (vue === 'v_carnets_hausses') return liste(parmi(u, 'article_fournisseur_id', annuels));
        if (vue === 'v_carnets_hausses_fournisseurs') return liste(couts.map((l) => (m === 'une-date' && l.fournisseur_id === 'f-trois' ? { ...l, total_euros: null, pourcentage: null, nb_articles_sans_calcul: 1 } : l)));
        if (vue === 'v_negociations') return m === 'panne' ? rep(500, { message: 'panne' }) : liste(negs);
        if (vue === 'v_discussions') return liste(negs.map((l) => ({ decision_id: l.decision_id, article_fournisseur_id: l.article_fournisseur_id, etat: l.discussion, decision_archivee_le: null, contacte_le: null })));
        if (vue === 'v_hausses_a_traiter') return liste(cands.filter((c) => c[2] === 'A').map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
        if (vue === 'v_td_articles_poids') return liste(cands.map(([article_fournisseur_id, , poids]) => ({ article_fournisseur_id, poids })));
        if (vue === 'v_hausses_passage') {
          // 132 : le prix d'AVANT (« Hausse sur un an » et « ancien → nouveau » partent de lui) ; une seule date d'achat : pas de prix d'avant.
          const avant = [...negs.map((l) => l.article_fournisseur_id), ...cands.map((c) => c[0])].map((article_fournisseur_id) => { const nb_dates = article_fournisseur_id === 'c1' && m === 'une-date' ? 1 : 2; return { article_fournisseur_id, nb_dates, date_avant: nb_dates >= 2 ? '2024-01-10' : null, prix_avant: nb_dates >= 2 ? 100 : null, date_passage: nb_dates >= 2 ? '2024-01-15' : null }; });
          return liste(parmi(u, 'article_fournisseur_id', avant));
        }
        if (vue === 'v_hausses_etat') {
          const prix = [...negs.map((l) => l.article_fournisseur_id), ...cands.map((c) => c[0])].map((article_fournisseur_id) => ({ article_fournisseur_id, en_hausse: true, a_traiter: true, nb_dates: article_fournisseur_id === 'c1' && m === 'une-date' ? 1 : 2, prix_premier: 100, prix_dernier: 110 }));
          if (u.searchParams.get('a_traiter')) return liste(cands.map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
          return liste(parmi(u, 'article_fournisseur_id', prix));
        }
        if (vue === 'v_hausses_cartes') return liste(parmi(u, 'article_fournisseur_id', cands.map(([article_fournisseur_id]) => ({ article_fournisseur_id, quantite_periode: 10 }))));
        if (vue === 'v_hausses_calcul_surcout') return liste([]);
        if (vue === 'v_td_prix_lignes') return liste([{ date_prix: '2024-01-15' }]);
        if (vue === 'articles_fournisseur') return liste(parmi(u, 'id', cands.map(([id, fournisseur_id]) => ({ id, fournisseur_id }))));
        if (vue === 'v_journal_negociation') return m === 'sans-journal' ? rep(500, { message: 'panne' }) : liste(jrn);
        return rep(404, { code: 'relation_inconnue', message: 'relation inconnue' });
      },
    };
  }, [FOURNISSEURS, negos, journal, aDecider, mode, IBAN, COUTS, AVOIRS, ANNUELS]);
}

const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const colonne = (page, s) => page.locator(`.kanban-negociations .colonne[data-colonne="${s}"]`);
const tete = (page, s) => colonne(page, s).locator('.colonne-tete h2');
const cartes = (page, s) => colonne(page, s).locator('.carte-negociation');
const carte = (page, s, f) => colonne(page, s).locator(`.carte-negociation[data-fournisseur="${f}"]`);
const toutesLesCartes = (page, f) => page.locator(`.kanban-negociations .carte-negociation[data-fournisseur="${f}"]`);
const bouton = (page, v) => page.locator(`.page-fournisseurs .bascule-vue[data-vue="${v}"]`);
async function ouvrir(page, route = MENU_NEG) {
  await connecter(page, undefined, { route });
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click();
}
async function ouvrirKanban(page, mode, options) {
  await poserBase(page, mode, options);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await expect(page.locator('.kanban-negociations')).toBeVisible();
  await expect(cartes(page, 'en_negociation').first().locator('[data-role="montant"]')).toContainText('€'); // les montants sont lus
}
async function ouvrirListe(page, mode, options) {
  await ouvrirKanban(page, mode, options);
  await bouton(page, 'liste').click();
  await expect(page.locator('table.tableau-fournisseurs')).toBeVisible();
  await expect(page.locator('td.col-cout [data-role="cout-lecture"]')).toHaveCount(0);
}
const ligneListe = (page, f) => page.locator(`tr.ligne-liste[data-cle="${f}"]`);

test('N4-01 : le menu « Négociations » ouvre le Kanban (« Kanban » allumé), « Liste » à côté', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page, MENU_FOURN);
  await montrerEntree(page, MENU_NEG); await entree(page, MENU_NEG).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations$/);
  await expect(bouton(page, 'kanban')).toHaveAttribute('aria-pressed', 'true');
  await expect(bouton(page, 'liste')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.kanban-negociations .colonne-tete h2')).toHaveText(['À décider · 1', 'À négocier · 1', 'En négociation · 2', 'Terminé · 1']);
  await capturer(page, 'N4-01-kanban-par-defaut');
});

test('N4-02 : un fournisseur avec 1 article en négociation et 1 à décider n’a qu’UNE carte, « En négociation », avec la pastille « 1 à décider »', async ({ page }) => {
  await ouvrirKanban(page);
  await expect(toutesLesCartes(page, 'f-un')).toHaveCount(1);
  const c = carte(page, 'en_negociation', 'f-un');
  await expect(c).toBeVisible();
  await expect(c.locator('[data-role="nombre"]')).toHaveText('1 article');
  await expect(c.locator('.carte-pastille')).toHaveText(['1 à décider']);
  await expect(c.locator('[data-role="contact"]')).toHaveText(`contacté le ${jjmm(-2)}`);
  await expect(c.locator('[data-role="montant"]')).toHaveText(/^Coût de la hausse récente : 200,00\s€/); // la même case que la liste
  await capturer(page, 'N4-02-une-carte-et-pastille');
});

test('N4-03 : 1 article fermé + 1 en négociation = seulement « En négociation »', async ({ page }) => {
  await ouvrirKanban(page);
  await expect(toutesLesCartes(page, 'f-deux')).toHaveCount(1);
  await expect(carte(page, 'en_negociation', 'f-deux')).toBeVisible();
  await expect(carte(page, 'termine', 'f-deux')).toHaveCount(0);
  await capturer(page, 'N4-03-a-un-article-ferme-reste-en-negociation');
});

test('N4-03 (suite) : quand le second article est fermé, la carte passe en « Terminé » avec « fermé le jj/mm »', async ({ page }) => {
  await ouvrirKanban(page, 'deux-ferme');
  await expect(toutesLesCartes(page, 'f-deux')).toHaveCount(1);
  const c = carte(page, 'termine', 'f-deux');
  await expect(c.locator('[data-role="ferme"]')).toHaveText(`fermé le ${jjmm(-2)}`);
  await expect(c.locator('[data-role="nombre"]')).toHaveText('2 articles');
  await expect(c.locator('[data-role="relancer"]')).toHaveCount(0);
  // « Terminé » : la fermeture la plus récente d'abord (f-deux : il y a 2 jours ; f-cinq : il y a 5 jours).
  await expect(cartes(page, 'termine').evaluateAll((l) => l.map((x) => x.dataset.fournisseur))).resolves.toEqual(['f-deux', 'f-cinq']);
  await capturer(page, 'N4-03-tout-ferme-passe-en-termine');
});

test('N4-04 : un fournisseur qui n’a que des « à négocier » non contactés est en « À négocier »', async ({ page }) => {
  await ouvrirKanban(page);
  await expect(toutesLesCartes(page, 'f-trois')).toHaveCount(1);
  const c = carte(page, 'a_negocier', 'f-trois');
  await expect(c).toBeVisible();
  await expect(c.locator('[data-role="contact"]')).toHaveCount(0); // pas contacté
  await expect(c.locator('.carte-pastille')).toHaveCount(0);
  await expect(carte(page, 'a_decider', 'f-quatre')).toBeVisible(); // l'autre colonne : un « à décider » seul
  await capturer(page, 'N4-04-a-negocier-non-contacte');
});

for (const [jours, present] of [[6, 0], [7, 1]]) {
  test(`N4-05 : contacté il y a ${jours} jours : ${present ? '« ⚠ à relancer (7 j) » sur la carte' : 'rien'}`, async ({ page }) => {
    await ouvrirKanban(page, 'ok', { silence: jours });
    const relancer = carte(page, 'en_negociation', 'f-deux').locator('[data-role="relancer"]');
    await expect(relancer).toHaveCount(present);
    if (present) await expect(relancer).toHaveText('⚠ à relancer (7 j)');
    await expect(carte(page, 'en_negociation', 'f-deux').locator('[data-role="contact"]')).toHaveText(`contacté le ${jjmm(-jours)}`);
    await capturer(page, `N4-05-${jours}-jours`);
  });
}

test('N4-06 : « Terminé » est visible par défaut et se cache par le filtre Statut', async ({ page }) => {
  await ouvrirKanban(page);
  await expect(tete(page, 'termine')).toHaveText('Terminé · 1');
  await expect(carte(page, 'termine', 'f-cinq').locator('[data-role="ferme"]')).toHaveText(`fermé le ${jjmm(-5)}`);
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres · 4 statuts');
  await capturer(page, 'N4-06-termine-visible');
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="negociation"] [data-action="ouvrir-liste-a-cases"]').click();
  await page.locator('.dialogue-filtres input[data-cle="statuts"][data-valeur="termine"]').uncheck();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(colonne(page, 'termine').locator('.colonne-vide')).toHaveText('Cachés par le filtre Statut.');
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres · 3 statuts');
  await expect(tete(page, 'en_negociation')).toHaveText('En négociation · 2');
  await capturer(page, 'N4-06-termine-cache');
});

test('N4-07 : le compteur du menu = le nombre de cartes hors « Terminé » (statuts par défaut)', async ({ page }) => {
  await ouvrirKanban(page);
  const nombreDeCartes = await page.locator('.kanban-negociations .colonne:not([data-colonne="termine"]) .carte-negociation').count();
  expect(nombreDeCartes).toBe(4); // f-un, f-deux, f-trois, f-quatre ; f-cinq est « Terminé »
  await expect(entree(page, MENU_NEG).locator('[data-role="compteur-menu"]')).toContainText(`${nombreDeCartes} fournisseurs`);
  await capturer(page, 'N4-07-compteur-menu');
});

test('N4-08 : « Liste » montre Fournisseur, Coût de la hausse récente, Où on en est ; le tri par défaut met « à relancer » d’abord', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrirListe(page);
  await expect(page.locator('table.tableau-fournisseurs thead th')).toHaveText([/^Fournisseur/, /^Coût de la hausse récente/, /^Où on en est/])
  await expect(page.locator('table.tableau-fournisseurs thead th[data-colonne]').evaluateAll((l) => l.map((x) => x.dataset.colonne))).resolves.toEqual(['fournisseur', 'recent', 'ou']);
  await expect(page.locator('tr.ligne-liste').evaluateAll((l) => l.map((x) => x.dataset.cle))).resolves.toEqual(['f-deux', 'f-un', 'f-quatre', 'f-trois', 'f-cinq']);
  await expect(ligneListe(page, 'f-deux').locator('[data-role="ou-relancer"]')).toHaveText('⚠ à relancer (7 j)');
  await expect(ligneListe(page, 'f-deux').locator('[data-role="ou-statuts"] .pastille-ou')).toHaveText(['1 en négociation']);
  await expect(ligneListe(page, 'f-un').locator('[data-role="ou-statuts"] .pastille-ou')).toHaveText(['1 à décider', '1 en négociation']);
  await expect(ligneListe(page, 'f-trois').locator('[data-role="ou-statuts"] .pastille-ou')).toHaveText(['1 à négocier']);
  await expect(ligneListe(page, 'f-cinq').locator('[data-role="ou-ferme"]')).toHaveText(`fermé le ${jjmm(-5)}`);
  await expect(ligneListe(page, 'f-un').locator('td.col-cout [data-role="recent-montant"]')).toHaveText(/^200,00\s€$/); // la même somme que sa carte
  await expect(ligneListe(page, 'f-cinq').locator('td.col-cout [role="tooltip"]')).toHaveText('Aucune hausse à décider ni en négociation : rien à compter.'); // « Terminé » : plus rien à régler
  await expect(page.locator('.page-fournisseurs [data-role="phrase-suite"]')).toContainText('trié par À relancer d’abord');
  await capturer(page, 'N4-08-liste');
});

test('N4-09 : la recherche d’un nom d’article en négociation (ou de sa référence) trouve son fournisseur, et le dit en petit', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrirListe(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
  await recherche.fill('ciment');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(ligneListe(page, 'f-trois').locator('[data-role="article-trouve"]')).toHaveText('article : Ciment gris');
  await capturer(page, 'N4-09-recherche-par-article');
  await recherche.fill('trois ciment'); // un mot du nom du fournisseur + un mot de l'article : la mention dit quand même l'article
  await expect(ligneListe(page, 'f-trois').locator('[data-role="article-trouve"]')).toHaveText('article : Ciment gris');
  await recherche.fill('REF-CIM');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await recherche.fill('fournisseur deux'); // par son nom : aucune mention d'article
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(page.locator('[data-role="article-trouve"]')).toHaveCount(0);
  await recherche.fill('introuvable');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(0);
});

test('N4-10 : la colonne « Coût de la hausse » de l’année en cours s’ajoute par « Colonnes » et se trie', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirListe(page);
  await expect(page.locator(`th[data-colonne="${colonneCout(AN)}"]`)).toHaveCount(0);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator(`.dialogue-colonnes input[data-colonne="${colonneCout(AN)}"]`).check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator(`th[data-colonne="${colonneCout(AN)}"]`)).toBeVisible();
  await page.locator(`th[data-colonne="${colonneCout(AN)}"] button.tri`).click(); // le plus gros coût d'abord (900 puis 150)
  await expect(page.locator('tr.ligne-liste').evaluateAll((l) => l.map((x) => x.dataset.cle).slice(0, 2))).resolves.toEqual(['f-trois', 'f-un']);
  await expect(page.locator(`th[data-colonne="${colonneCout(AN)}"]`)).toHaveAttribute('aria-sort', 'descending');
  await capturer(page, 'N4-10-cout-ajoute-et-trie');
});

test('N4-11 : « Exporter le détail par article » : une ligne par article, avec « État » et « Sans nouvelles depuis (jours) » ; « Exporter la liste » ajoute « À relancer (jours) »', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrirListe(page);
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toBeEnabled();
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  await expect(page.locator('.menu-pop .menu-pop-entree')).toHaveText(['Exporter la liste', 'Exporter le détail par article (toutes les négociations)']);
  await capturer(page, 'N4-11-menu-export');
  const [fichierListe] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-pop .menu-pop-entree', { hasText: 'Exporter la liste' }).click()]);
  const liste = (await readFile(await fichierListe.path(), 'utf8')).split('\r\n').filter(Boolean);
  expect(liste[0].endsWith(';À relancer (jours);Coût de la hausse récente (€)')).toBe(true);
  expect(liste.find((x) => x.startsWith('Fournisseur deux;')).split(';').slice(-2)).toEqual(['7', '80,00']);
  expect(liste.find((x) => x.startsWith('Fournisseur un;')).split(';').slice(-2)).toEqual(['', '200,00']);
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-pop .menu-pop-entree', { hasText: 'Exporter le détail par article' }).click()]);
  expect(fichier.suggestedFilename()).toMatch(/^fournisseurs-negociations-detail-\d{4}-\d{2}-\d{2}\.csv$/);
  const lignes = (await readFile(await fichier.path(), 'utf8')).split('\r\n').filter(Boolean).map((x) => x.split(';'));
  const entetes = lignes[0].map((x) => x.replace('﻿', ''));
  expect(entetes).toContain('État');
  expect(entetes.at(-1)).toBe('Sans nouvelles depuis (jours)');
  expect(lignes.length - 1).toBe(5); // une ligne par article en négociation (d1 à d5)
  const iEtat = entetes.indexOf('État');
  const parArticle = (nom) => lignes.find((x) => x[0] === nom);
  expect(parArticle('Ciment gris')[iEtat]).toBe('À négocier');
  expect(parArticle('Ciment gris').at(-1)).toBe('3'); // décidé il y a 3 jours, jamais contacté
  expect(parArticle('Article b2')[iEtat]).toBe('En négociation');
  expect(parArticle('Article b2').at(-1)).toBe('7');
  expect(parArticle('Article b1')[iEtat]).toBe('Terminé');
  expect(parArticle('Article b1').at(-1)).toBe(''); // fermé : pas de « sans nouvelles »
  await capturer(page, 'N4-11-apres-export');
});

test('N4-12 : un clic (ou Entrée) sur une carte et un clic sur une ligne ouvrent les négociations de ce fournisseur, dans la page (20/12/2026 : plus l’onglet de sa fiche)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrirListe(page);
  await ligneListe(page, 'f-trois').locator('td').first().click();
  await expect(page).toHaveURL(/achatsfournisseurs\/liste\/negociations\/f-trois$/);
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
  await capturer(page, 'N4-12-fiche-depuis-la-ligne');
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations'; });
  await expect(page.locator('table.tableau-fournisseurs')).toBeVisible();
  await bouton(page, 'kanban').click();
  await carte(page, 'en_negociation', 'f-un').locator('.carte-titre').click();
  await expect(page).toHaveURL(/achatsfournisseurs\/liste\/negociations\/f-un$/);
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations'; });
  await carte(page, 'termine', 'f-cinq').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/achatsfournisseurs\/liste\/negociations\/f-cinq$/);
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
});

test('N4-13 aucun fournisseur concerné : le texte, « Voir tous les fournisseurs » et « Ouvrir les hausses de prix »', async ({ page }) => {
  await poserBase(page, 'vide');
  await ouvrir(page);
  await expect(page.locator('[data-role="texte-sans-negociation"]')).toHaveText('Aucun fournisseur à décider, à négocier ou en négociation.');
  await expect(page.locator('[data-action="voir-tous-fournisseurs"]')).toHaveText('Voir tous les fournisseurs');
  await expect(page.locator('[data-action="ouvrir-hausses"]')).toHaveText('Ouvrir les hausses de prix');
  await expect(page.locator('[data-action="ouvrir-hausses"]')).toHaveAttribute('href', /#\/tableauachats\/prix-en-hausse$/);
  await capturer(page, 'N4-13-aucun-fournisseur');
});

test('N4-13 lecture illisible : « Les négociations n’ont pas pu être lues. » et « Réessayer »', async ({ page }) => {
  await poserBase(page, 'panne');
  await ouvrir(page);
  await expect(page.locator('[data-role="avis-negociations"]')).toContainText('Les négociations n’ont pas pu être lues');
  await expect(page.locator('[data-action="reessayer-negociations"]')).toHaveText('Réessayer');
  await expect(page.locator('.kanban-negociations')).toHaveCount(0); // jamais de colonnes partielles
  await capturer(page, 'N4-13-illisible');
});

test('N4-13 coût non calculable : « – ⓘ » sur la carte, « – ⓘ » dans la liste, et la ligne passe en bas du tri', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrirKanban(page, 'une-date');
  const montant = carte(page, 'a_negocier', 'f-trois').locator('[data-role="montant"]');
  await expect(montant).toContainText('Coût de la hausse récente');
  await expect(montant.locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(montant.locator('[role="tooltip"]')).toContainText('Négociation ouverte avant le nouveau calcul : pas de carnet.');
  await capturer(page, 'N4-13-cout-non-calculable');
  await bouton(page, 'liste').click();
  await expect(ligneListe(page, 'f-trois').locator('td.col-cout [data-role="donnee-manquante"]')).toBeVisible();
  await expect(page.locator('tr.ligne-liste').evaluateAll((l) => l.map((x) => x.dataset.cle).at(-1))).resolves.toBe('f-trois');
});

test('N4-13 journal illisible : jamais une date inventée : « contacté le – ⓘ », pas de pastille « à relancer »', async ({ page }) => {
  await poserBase(page, 'sans-journal');
  await poserFauxPreferences(page);
  await ouvrir(page);
  await expect(page.locator('.kanban-negociations')).toBeVisible();
  await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="contact"] [data-role="donnee-manquante"]')).toBeVisible(); // journal illisible : jamais une date inventée
  await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="relancer"]')).toHaveCount(0);
  await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="relancer-illisible"] [data-role="donnee-manquante"]')).toBeVisible();
  await capturer(page, 'N4-13-journal-illisible');
});

test('N4-13 colonne vide : « Aucun fournisseur » ; colonne cachée par le filtre : « Cachés par le filtre Statut. »', async ({ page }) => {
  await ouvrirKanban(page, 'deux-ferme');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('quatre');
  await expect(colonne(page, 'en_negociation').locator('.colonne-vide')).toHaveText('Aucun fournisseur');
  await expect(carte(page, 'a_decider', 'f-quatre')).toBeVisible();
  await capturer(page, 'N4-13-colonne-vide');
});

test('N4-13 lecture illisible en Liste : l’avis + « Réessayer », la liste complète reste, aucun nombre annoncé', async ({ page }) => {
  await poserBase(page, 'panne');
  await page.addInitScript(() => { localStorage.setItem('chevalier-os.vue.achatsfournisseurs.negociations', 'liste'); });
  await ouvrir(page);
  await expect(page.locator('[data-role="avis-negociations"]')).toContainText('Les négociations n’ont pas pu être lues');
  await expect(page.locator('[data-action="reessayer-negociations"]')).toHaveText('Réessayer');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(5);
  await expect(page.locator('.page-fournisseurs [data-role="phrase-liste"]')).not.toContainText('5 fournisseurs');
  await capturer(page, 'N4-13-illisible-liste');
});
