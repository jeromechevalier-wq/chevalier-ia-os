// Kanban des négociations par fournisseur (07/12/2026) : un test par critère du brief (K1 à K12), une capture par critère. Réseau SIMULÉ (window.__accesBase). Fournisseurs inventés.
// Exemple chiffré : prix 100 € puis 110 €, 10 unités par an : (110 − 100) × 10 = 100 € par an ; accord à 105 € : 50 €.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/kanban-negociations/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const MENU_NEG = 'achatsfournisseurs/liste/negociations';
const MENU_FOURN = 'achatsfournisseurs/liste';

const FOURNISSEURS = [['f-un', 'Fournisseur un', '900000001'], ['f-deux', 'Fournisseur deux', '900000002'], ['f-trois', 'Fournisseur trois', '900000003'], ['f-quatre', 'Fournisseur quatre', '900000004']];

/** `mode` : 'ok' | 'vide' | 'panne' (v_negociations) | 'panne-prix' ; `silence` : jours sans nouvelles de la négociation d1. */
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
  await page.addInitScript(([fournisseurs, lignes, jrn, candidats, m, iban]) => {
    const vide = m === 'vide';
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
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
        if (vue === 'fournisseurs_a_verifier') return liste(fournisseurs.map(([fournisseur_id, nom, siren]) => ({ fournisseur_id, nom, siren, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false })));
        if (vue === 'fournisseurs') return liste(fournisseurs.map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })));
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_td_fournisseurs_factures', 'v_hausses_surcout_fournisseurs'].includes(vue)) return liste([]);
        if (vue === 'v_negociations') return m === 'panne' ? rep(500, { message: 'panne' }) : liste(negs);
        if (vue === 'v_discussions') return liste(negs.map((l) => ({ decision_id: l.decision_id, article_fournisseur_id: l.article_fournisseur_id, etat: l.discussion, decision_archivee_le: null, contacte_le: null })));
        if (vue === 'v_hausses_a_traiter') return liste(cands.filter((c) => c[2] === 'A').map(([article_fournisseur_id]) => ({ article_fournisseur_id })));
        if (vue === 'v_td_articles_poids') return liste(cands.map(([article_fournisseur_id, , poids]) => ({ article_fournisseur_id, poids })));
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
  }, [FOURNISSEURS, negos, journal, aDecider, mode, IBAN]);
}

const entree = (page, chemin) => page.locator(`.menu .menu-entree[data-chemin="${chemin}"]`);
const colonne = (page, s) => page.locator(`.kanban-negociations .colonne[data-colonne="${s}"]`);
const tete = (page, s) => colonne(page, s).locator('.colonne-tete h2');
const cartes = (page, s) => colonne(page, s).locator('.carte-negociation');
const carte = (page, s, f) => colonne(page, s).locator(`.carte-negociation[data-fournisseur="${f}"]`);
const montant = (z) => z.locator('[data-role="montant"]');
const euros = (n) => new RegExp(`^Hausse sur un an : ≈ ${n}\\s€`);
const vue = (page, v) => page.locator(`.page-fournisseurs .bascule-vue[data-vue="${v}"]`);
async function ouvrir(page, route = MENU_NEG) {
  await connecter(page, undefined, { route });
  await expect(page.locator('.page-fournisseurs')).toBeVisible();
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Élargir le menu' }).click();
}

test('K1 : le menu « Négociations » ouvre le Kanban, quatre colonnes, « Colonnes » grisé avec sa raison', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, MENU_FOURN);
  await entree(page, MENU_NEG).click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations$/);
  await expect(vue(page, 'kanban')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.kanban-negociations .colonne-tete h2')).toHaveText(['À décider · 2', 'À négocier · 1', 'En négociation · 1', 'Terminé']);
  await expect(montant(carte(page, 'a_negocier', 'f-un'))).toHaveText(euros(200));
  await expect(page.locator('[data-action="colonnes"]')).toBeDisabled();
  await expect(page.locator('[data-role="colonnes-grisees"] [role="tooltip"]')).toContainText('passe en « Liste »');
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres · 3 statuts');
  await expect(page.locator('table.tableau-fournisseurs')).toHaveCount(0);
  await expect(page.locator('[draggable="true"]', { has: page.locator('.carte-titre') })).toHaveCount(0);
  await capturer(page, 'K1-kanban');
});

test('K2 : « Liste » montre le tableau, « Kanban » revient ; le choix est gardé après un rechargement ; une vue enregistrée n’a pas la bascule', async ({ page }) => {
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  await vue(page, 'liste').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await expect(page.locator('[data-action="filtres"]')).toHaveText('Filtres');
  await capturer(page, 'K2-liste');
  await page.reload();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await vue(page, 'kanban').click();
  await expect(cartes(page, 'a_decider')).toHaveCount(2);
  // Une vue enregistrée depuis le Kanban est une liste, sans la bascule.
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Mes relances');
  await page.locator('.dialogue-nouvelle-vue').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.page-fournisseurs h1.titre-vue .bouton-vue-nom')).toHaveText('Mes relances');
  await expect(page.locator('.page-fournisseurs .bascule-vues')).toHaveCount(0);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(page.locator('.kanban-negociations')).toHaveCount(0);
});

test('K3 et K4 : un même fournisseur dans plusieurs colonnes, avec ses nombres et un montant par colonne ; la bulle dit ce qu’est le montant', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  for (const [s, n, e] of [['a_decider', '1 article', 100], ['a_negocier', '2 articles', 200], ['en_negociation', '1 article', 100]]) {
    await expect(carte(page, s, 'f-un').locator('[data-role="nombre"]')).toHaveText(n);
    await expect(montant(carte(page, s, 'f-un'))).toHaveText(euros(e));
  }
  await expect(montant(carte(page, 'a_decider', 'f-deux'))).toHaveText(euros(300));
  await expect(carte(page, 'en_negociation', 'f-un').locator('[data-role="contact"]')).toHaveText(`contacté le ${jour(-2).slice(8, 10)}/${jour(-2).slice(5, 7)}`);
  await montant(carte(page, 'a_decider', 'f-un')).locator('.bouton-info').click();
  await expect(montant(carte(page, 'a_decider', 'f-un')).locator('[role="tooltip"]')).toHaveText('Ce que la hausse coûte en plus par an.');
  await expect(page).toHaveURL(/liste\/negociations$/); // le ⓘ n'ouvre pas la fiche
  await capturer(page, 'K4-montants');
});

test('K5 : « Terminé » est vide et dit pourquoi, puis se remplit quand on le coche (accord à 105 € : 50 € par an)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(colonne(page, 'termine').locator('.colonne-vide')).toHaveText('Cachés par le filtre Statut.');
  await page.locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="negociation"] [data-action="ouvrir-liste-a-cases"]').click();
  await page.locator('.dialogue-filtres input[data-cle="statuts"][data-valeur="termine"]').check();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(tete(page, 'termine')).toHaveText('Terminé · 1');
  await expect(montant(carte(page, 'termine', 'f-trois'))).toHaveText(euros(50));
  await capturer(page, 'K5-termine');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('deux');
  await expect(tete(page, 'a_decider')).toHaveText('À décider · 1');
  await expect(colonne(page, 'a_negocier').locator('.colonne-vide')).toHaveText('Aucun fournisseur');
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
  await expect(tete(page, 'a_decider')).toHaveText('À décider · 3');
  await expect(montant(carte(page, 'a_decider', 'f-quatre'))).toHaveText(euros(100));
  await expect(tete(page, 'a_negocier')).toHaveText('À négocier · 1');
  await expect(tete(page, 'en_negociation')).toHaveText('En négociation · 1');
  await expect(chiffre).toContainText('2 fournisseurs');
  await capturer(page, 'K6-poids');
  await page.keyboard.press('Escape');
  await vue(page, 'liste').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(3);
  await expect(chiffre).toContainText('2 fournisseurs');
  await entree(page, MENU_FOURN).click();
  await expect(page.locator('.page-fournisseurs [data-action="ouvrir-poids"]')).toBeHidden();
  await expect(page.locator('tr.ligne-liste[data-cle="f-quatre"] .sn-statut')).toHaveCount(0);
});

test('K7 : clic ou Entrée sur une carte ouvre le fournisseur ; l’adresse sous « negociations » mène à lui', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await carte(page, 'a_negocier', 'f-un').locator('.carte-titre').click();
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-un/);
  await capturer(page, 'K7-fiche');
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations'; });
  await carte(page, 'a_decider', 'f-deux').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-deux/);
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations/f-un'; });
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/f-un/);
});

test('K7 sans onglets : l’adresse est achatsfournisseurs/liste/negociations/<id>', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await carte(page, 'a_negocier', 'f-un').click();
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

test('K9 prix illisibles : les cartes restent, le montant dit « – ⓘ »', async ({ page }) => {
  await poserBase(page, 'panne-prix');
  await ouvrir(page);
  await expect(montant(carte(page, 'a_negocier', 'f-un')).locator('[role="tooltip"]')).toHaveText('Montant pas disponible pour l’instant : les prix n’ont pas pu être lus.');
});

test('K4 partiel : un article avec une seule date d’achat n’est pas compté « 0 € » ; la carte le dit', async ({ page }) => {
  await poserBase(page, 'une-date');
  await ouvrir(page);
  await expect(montant(carte(page, 'a_negocier', 'f-un'))).toHaveText(/^Hausse sur un an : ≈ 100\s€ · 1 sans calcul/);
  await expect(montant(carte(page, 'a_negocier', 'f-un')).locator('[role="tooltip"]')).toContainText('Pas de prix d’avant sur la période');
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
    await expect(montant(carte(page, 'a_negocier', 'f-un'))).toHaveText(euros(200));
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
    await expect(montant(carte(page, 'a_negocier', 'f-un'))).toHaveText(euros(200));
    await expect(carte(page, 'a_negocier', 'f-un').locator('[data-role="relancer"]')).toHaveCount(present);
    if (present) { await expect(carte(page, 'a_negocier', 'f-un').locator('[data-role="relancer"]')).toHaveText('⚠ à relancer'); await capturer(page, 'K12-a-relancer'); }
  });
}

test('H1 : « Hausse sur un an » : le même montant sur les cartes, dans la liste et dans la fiche (100 + 200 + 100 = 400 €)', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 900 });
  await poserBase(page);
  await poserFauxPreferences(page);
  await ouvrir(page);
  for (const [s, e] of [['a_decider', 100], ['a_negocier', 200], ['en_negociation', 100]]) await expect(montant(carte(page, s, 'f-un'))).toHaveText(euros(e));
  await vue(page, 'liste').click();
  const dansLaListe = page.locator('tr.ligne-liste[data-cle="f-un"] td.col-hausse');
  await expect(dansLaListe.locator('[data-role="hausse-montant"]')).toHaveText(/^≈ 400\s€$/);
  await expect(page.locator('table.tableau-fournisseurs th[data-colonne="avoir"]')).toHaveCount(0);
  await capturer(page, 'H1-liste-fournisseurs');
  await page.locator('tr.ligne-liste[data-cle="f-un"] [data-action="ouvrir-fiche"]').click();
  const fiche = page.locator('[data-role="negociation-fiche"]').filter({ visible: true });
  // La fiche « négociation simplifiée » (N3) dit le même montant dans sa phrase (plus de cartes par article) ; l'avoir est dans « Pour toi seulement ».
  await expect(fiche.locator('[data-role="phrase-hausse"]')).toContainText(/environ 400\s€ par an/);
  await fiche.locator('[data-action="contacter-groupe"]').click();
  await expect(fiche.locator('[data-role="pour-toi-avoir"]')).toBeVisible();
  await fiche.screenshot({ path: `${DOSSIER}H1-fiche.png`, animations: 'disabled' });
});
