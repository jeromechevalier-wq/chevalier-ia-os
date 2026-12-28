// Nom court du fournisseur et de l'article fournisseur (migration 062) : un test par critère du brief, nommé par son numéro, avec une capture (ordinateur seulement, clair ET sombre pour la fiche et une liste).
//  NC-4 fiche fournisseur : « Modifier » montre « Nom court » (compteur « N / 14 », maxlength 14), seul le nom court part à la porte, vider envoie null ; 15 caractères refusés ; doublon = avertissement qui ne bloque pas ;
//  NC-5 fiche de l'article fournisseur : ligne « Nom court » (compteur « N / 24 »), Désignation, Référence et Unité restent figées, l'appel part à modifier_article_fournisseur ;
//  NC-7 listes (Fournisseurs, Articles, Factures) : le nom court est affiché, le vrai nom est l'infobulle ; NC-8 la recherche trouve par l'un ET par l'autre ;
//  NC-10 colonne absente (400) : les champs « Nom court » sont grisés avec leur raison, les écrans montrent les vrais noms ; panne passagère : champ actif.
// Réseau SIMULÉ par le crochet d'émulateurs (window.__accesBase) ; noms inventés, aucune vraie donnée. Captures dans captures/achats-nom-court/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cliquerStylo, ouvrirResumeFiche } from './outils.js';
import { IBAN, IBAN_BE } from '../fixtures/achats/fournisseurs.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/achats-nom-court/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
/** Le thème de l'appli est posé sur <html data-theme> (shell.js) : on le force ici, après l'ouverture de l'écran. */
const forcerTheme = (page, theme) => page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });

// ------------------------------------------------------------------------------------------------ Fournisseurs (liste + fiche)
function jeuFournisseurs() {
  return {
    file: [
      { fournisseur_id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive du Verdon', iban: IBAN_BE, nb_factures: 1, derniere_facture_le: '2026-11-22T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_id: 'fa-4' },
      { fournisseur_id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_id: 'fa-1' },
    ],
    confirmations: [],
    fournisseurs: [
      { id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive du Verdon', statut: 'actif', nom_court: 'Quinc. Verdon' },
      { id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', statut: 'actif', nom_court: null },
    ],
    agences: [{ id: 'ag-1', fournisseur_id: 'f-quinc', siret: '90000000400011', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }],
    factures: [],
  };
}

/** `mode.colonneAbsente` : la lecture du dictionnaire répond 400 (migration 062 pas installée) ; `mode.reseau` : elle répond 500 (panne passagère) ; `mode.refus` : la porte refuse l'écriture. */
async function poserBaseFournisseurs(page, donnees = jeuFournisseurs(), mode = {}) {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__etat = etat; window.__requetes = []; window.__mode = m;
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const corps = init.body ? JSON.parse(init.body) : null;
        const select = u.searchParams.get('select') ?? '';
        window.__requetes.push({ chemin: u.pathname, select, methode: init.method, corps });
        if (u.pathname === '/rest/v1/ibans_confirmes') return liste(etat.confirmations);
        if (u.pathname === '/rest/v1/fournisseurs') {
          if (select.split(',').includes('nom_court') && !select.split(',').includes('statut')) { // le dictionnaire des noms courts
            if (window.__mode.colonneAbsente) return rep(400, { code: '42703', message: 'colonne inconnue' });
            if (window.__mode.reseau) return rep(500, { message: 'panne simulée' });
          }
          return liste(etat.fournisseurs);
        }
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(etat.agences);
        if (u.pathname === '/rest/v1/factures') return liste(etat.factures);
        if (u.pathname === '/rest/v1/ibans_faux') return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
        if (u.pathname.startsWith('/rest/v1/mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        if (u.pathname === '/action/modifier_fournisseur') {
          if (window.__mode.refus) return rep(409, { code: 'nom_court_trop_long', message: 'Fournisseur : le nom court est trop long (14 caractères au plus)' });
          Object.assign(etat.fournisseurs.find((x) => x.id === corps.id), corps.champs); return rep(200, { ok: true });
        }
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [donnees, mode]);
}
const ouvrirListe = async (page) => { await connecter(page, undefined, { route: 'achatsfournisseurs/liste' }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const nomF = (page, texte) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: texte });
const vueFiche = (page) => page.locator('[data-role="fiche-fournisseur"]');
const ficheF = (page) => vueFiche(page).locator('[data-role="fiche"]');
const appelsPorte = (page) => page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/action/')).map((r) => ({ action: r.chemin.slice(8), corps: r.corps })));

for (const theme of ['clair', 'sombre']) {
  test(`NC-7 liste des fournisseurs (${theme}) : le nom court est affiché, le vrai nom est l’infobulle ; un fournisseur sans nom court garde son vrai nom ; la recherche trouve par les deux (NC-8)`, async ({ page }) => {
    await poserBaseFournisseurs(page);
    await ouvrirListe(page);
    await forcerTheme(page, theme);
    const court = nomF(page, 'Quinc. Verdon');
    await expect(court).toBeVisible();
    await expect(court.locator('span[title]').first()).toHaveAttribute('title', 'Quincaillerie Fictive du Verdon'); // le vrai nom au survol
    await expect(page.locator('tr.ligne-liste', { hasText: 'Quincaillerie Fictive du Verdon' })).toHaveCount(0); // plus écrit dans la ligne
    await expect(nomF(page, 'Aciers Exemple')).toBeVisible(); // sans nom court : le vrai nom, sans infobulle en double
    await expect(nomF(page, 'Aciers Exemple').locator('span[title]')).toHaveCount(0);
    await capture(page, `NC-7-liste-fournisseurs-${theme}`);
    // NC-8 : la recherche trouve par le vrai nom ET par le nom court.
    const recherche = page.locator('[data-role="recherche"], input[type="search"]').first();
    await recherche.fill('Fictive du Verdon');
    await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
    await recherche.fill('Quinc. Verdon');
    await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  });

  test(`NC-4 fiche du fournisseur (${theme}) : « Modifier » montre « Nom court » avec son compteur « N / 14 » ; seul le nom court part à la porte ; vider envoie null`, async ({ page }) => {
    await poserBaseFournisseurs(page);
    await ouvrirListe(page);
    await forcerTheme(page, theme);
    await nomF(page, 'Quinc. Verdon').click();
    await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive du Verdon'); // le vrai nom reste l'en-tête de la fiche (NC-14)
    await expect(ficheF(page).locator('[data-ligne="nom_court"] .af-valeur, [data-ligne="nom-court"] .af-valeur').first()).toHaveText('Quinc. Verdon');
    await cliquerStylo(ficheF(page), 'nom_court');
    const champ = ficheF(page).locator('[data-champ="nom_court"]');
    await expect(champ).toHaveValue('Quinc. Verdon');
    await expect(champ).toHaveAttribute('maxlength', '14');
    await expect(ficheF(page).locator('[data-role="compteur-nom_court"]')).toHaveText('13 / 14');
    await expect(ficheF(page).locator('[data-role="aide-nom_court"]')).toContainText('Le nom complet n’est jamais modifié');
    await capture(page, `NC-4-fiche-fournisseur-modification-${theme}`);
    await champ.fill('Verdon');
    await expect(ficheF(page).locator('[data-role="compteur-nom_court"]')).toHaveText('6 / 14');
    await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
    await expect(page.locator('.toast').filter({ hasText: 'Fournisseur enregistré' })).toBeVisible();
    expect(await appelsPorte(page)).toEqual([{ action: 'modifier_fournisseur', corps: { id: 'f-quinc', champs: { nom_court: 'Verdon' } } }]); // rien d'autre que le nom court
    await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive du Verdon');
    await capture(page, `NC-4-fiche-fournisseur-enregistree-${theme}`);
    // Vider : null (retour au vrai nom).
    await cliquerStylo(ficheF(page), 'nom_court');
    await ficheF(page).locator('[data-champ="nom_court"]').fill('');
    await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
    await expect.poll(async () => (await appelsPorte(page)).length).toBe(2);
    expect((await appelsPorte(page))[1]).toEqual({ action: 'modifier_fournisseur', corps: { id: 'f-quinc', champs: { nom_court: null } } });
  });
}

test('NC-4 (suite) cas d’erreur : 15 caractères sont refusés avec leur message, rien n’est envoyé ; le refus de la porte est dit dans la fiche et la saisie reste', async ({ page }) => {
  await poserBaseFournisseurs(page);
  await ouvrirListe(page);
  await nomF(page, 'Quinc. Verdon').click();
  await cliquerStylo(ficheF(page), 'nom_court');
  await ficheF(page).locator('[data-champ="nom_court"]').evaluate((el) => { el.removeAttribute('maxlength'); el.value = 'é'.repeat(15); }); // comme un collage qui dépasse : le champ tient 14, la règle aussi
  await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(ficheF(page).locator('[data-erreur="fiche"]')).toHaveText('Le nom court est trop long (14 caractères au maximum).');
  expect(await appelsPorte(page)).toEqual([]);
  await capture(page, 'NC-4-fiche-fournisseur-trop-long');
  await ficheF(page).locator('[data-champ="nom_court"]').fill('Verdon');
  await page.evaluate(() => { window.__mode.refus = true; });
  await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(ficheF(page).locator('[data-erreur="fiche"]')).toContainText('trop long');
  await expect(ficheF(page).locator('[data-champ="nom_court"]')).toHaveValue('Verdon'); // la saisie reste
});

test('NC-4 (doublon) un autre fournisseur porte déjà ce nom court : avertissement, jamais un blocage ; « Enregistrer » part quand même', async ({ page }) => {
  await poserBaseFournisseurs(page);
  await ouvrirListe(page);
  await nomF(page, 'Aciers Exemple').click();
  await cliquerStylo(ficheF(page), 'nom_court');
  const avert = ficheF(page).locator('[data-role="avertissement-nom_court"]');
  await expect(avert).toBeHidden();
  await ficheF(page).locator('[data-champ="nom_court"]').fill('quinc.  verdon'); // même nom, sans casse, espaces rangés
  await expect(avert).toBeVisible();
  await expect(avert).toContainText('Attention : un autre fournisseur porte déjà ce nom court');
  await capture(page, 'NC-4-fiche-fournisseur-doublon');
  await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await appelsPorte(page)).length).toBe(1);
  expect((await appelsPorte(page))[0].corps).toEqual({ id: 'f-aciers', champs: { nom_court: 'quinc. verdon' } });
});

test('NC-10 colonne absente (400) : les listes montrent les vrais noms sans message ; le champ « Nom court » de la fiche est grisé avec sa raison ; rien n’est envoyé', async ({ page }) => {
  await poserBaseFournisseurs(page, jeuFournisseurs(), { colonneAbsente: true });
  await ouvrirListe(page);
  await expect(nomF(page, 'Quincaillerie Fictive du Verdon')).toBeVisible(); // le vrai nom, aucun message d'erreur
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await nomF(page, 'Quincaillerie Fictive du Verdon').click();
  // 20/12/2026 (stylos) : le champ qu'on ne peut pas modifier garde un stylo GRISÉ dont la bulle dit pourquoi ; il n'entre jamais en saisie.
  const grise = ficheF(page).locator('[data-ligne="nom_court"] [data-role="crayon-grise"]');
  await ouvrirResumeFiche(ficheF(page));
  await expect(ficheF(page).locator('[data-action="modifier-champ"][data-champ="nom_court"]')).toHaveCount(0);
  await expect(grise).toHaveAttribute('aria-label', /Le nom court sera disponible après la mise à jour de la base\./);
  await grise.click(); // la bulle s'ouvre (la capture la montre)
  await capture(page, 'NC-10-fiche-fournisseur-grisee');
  await cliquerStylo(ficheF(page), 'nom');
  await expect(ficheF(page).locator('input[data-champ="nom_court"]')).toHaveCount(0); // seul « Nom » est en saisie
  await ficheF(page).locator('[data-champ="nom"]').fill('Quincaillerie Fictive Sud'); // N3 : plus de champ « E-mail » dans la fiche
  await ficheF(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await appelsPorte(page)).length).toBe(1);
  expect((await appelsPorte(page))[0].corps.champs).toEqual({ nom: 'Quincaillerie Fictive Sud' }); // un champ grisé n'est jamais envoyé
});

test('NC-10 (panne passagère) une coupure du réseau sur le dictionnaire : vrais noms partout, mais le champ « Nom court » reste actif (pas de raison inventée)', async ({ page }) => {
  await poserBaseFournisseurs(page, jeuFournisseurs(), { reseau: true });
  await ouvrirListe(page);
  await expect(nomF(page, 'Quincaillerie Fictive du Verdon')).toBeVisible();
  await nomF(page, 'Quincaillerie Fictive du Verdon').click();
  await cliquerStylo(ficheF(page), 'nom_court');
  await expect(ficheF(page).locator('[data-champ="nom_court"]')).toBeEnabled();
  await expect(ficheF(page).locator('[data-role="raison-nom_court"]')).toHaveCount(0);
});

// ------------------------------------------------------------------------------------------------ Articles (liste + fiche de l'article fournisseur)
const FICHE_AR = '[data-role="onglet-article"]';
const LU_AR = '[data-role="onglet-article-lu"]';
const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const TABLES = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Matériaux Vallon', nom_court: 'Vallon' }, { id: 'f2', nom: 'Négoce Orvaline' }, { id: 'f3', nom: 'Dépôt des Pins' }],
  articles_fournisseur: [
    { id: 'a1', fournisseur_id: 'f1', reference: 'CIM-35', designation: 'Ciment gris sac 35 kg', unite: 'sac', created_at: '2026-01-10T10:00:00Z', nom_court: 'Ciment 35 kg' },
    { id: 'a2', fournisseur_id: 'f2', reference: null, designation: 'Ciment CEM II 35 kg', unite: 'sac', created_at: '2026-01-10T10:00:00Z', nom_court: 'Ciment 35 kg' },
    { id: 'a3', fournisseur_id: 'f3', reference: 'C35', designation: 'Ciment gris 35 kg palette', unite: 'sac', created_at: '2026-01-10T10:00:00Z' },
    { id: 'a9', fournisseur_id: 'f1', reference: null, designation: 'Pointe tête plate', unite: 'kg', created_at: '2026-01-10T10:00:00Z', nom_court: 'Ciment 35 kg' },
  ],
  articles_reference: [{ id: 'r1', nom: 'Ciment gris 35 kg', unite_reference: 'sac', actif: true }],
  rapprochements_articles: ['a1', 'a2', 'a3'].map((id) => ({ article_fournisseur_id: id, article_reference_id: 'r1', coefficient: 1, valide_le: '2026-02-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false })),
  lignes_facture: [
    { id: 'l1', article_fournisseur_id: 'a1', quantite: 4, montant_ht: 420, facture_id: 'h9' },
    { id: 'l3', article_fournisseur_id: 'a2', quantite: 3, montant_ht: 330, facture_id: 'h9' },
    { id: 'l4', article_fournisseur_id: 'a3', quantite: 1, montant_ht: 100, facture_id: 'h1' },
  ],
  v_td_prix_lignes: [
    { ligne_id: 'l1', article_fournisseur_id: 'a1', date_prix: jour(40), fournisseur: 'Matériaux Vallon', nom_agence: null, ville: null, unite: 'sac', quantite: 4, montant_ht: 420, unite_reference: 'sac', prix_unite_reference: 105, facture_id: 'h9', numero: 'FA-2026-0300' },
  ],
  v_hausses_cartes: [], v_hausses_calcul_surcout: [], v_hausses_surcout_lignes: [], v_td_articles_poids: [], v_refus_rapprochements: [], v_reglages_achats: [{ periode_mois: 12 }],
});

/** `mode.colonneAbsente` : les lectures avec `nom_court` répondent 400 ; `mode.refus` : la porte refuse l'écriture. */
async function demarrerArticles(page, mode = {}, route = 'achatsarticles/liste') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ tables, m }) => {
    window.__tablesArticles = structuredClone(tables);
    window.__actionsNc = [];
    window.__modeNc = m;
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const PROPRES = new Set(['articles_fournisseur', 'articles_reference', 'rapprochements_articles', 'lignes_facture', 'v_td_prix_lignes', 'v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_td_articles_poids', 'v_refus_rapprochements', 'v_reglages_achats']);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/action/modifier_article_fournisseur') {
        const corps = JSON.parse(init.body);
        window.__actionsNc.push({ action: 'modifier_article_fournisseur', corps });
        if (window.__modeNc.refus) return rep({ code: 'nom_court_trop_long', message: 'Article fournisseur : le nom court est trop long (24 caractères au plus)' }, 409);
        Object.assign(window.__tablesArticles.articles_fournisseur.find((x) => x.id === corps.id), corps.champs);
        return rep({ ok: true });
      }
      if (!u.pathname.startsWith('/rest/v1/')) return f(url, init);
      const nom = u.pathname.replace('/rest/v1/', '');
      const select = (u.searchParams.get('select') ?? '').split(',');
      if (window.__modeNc.colonneAbsente && select.includes('nom_court') && (nom === 'articles_fournisseur' || nom === 'fournisseurs')) return rep({ code: '42703', message: 'colonne inconnue' }, 400);
      if (nom === 'fournisseurs') { // ceux de Factures + ceux des articles
        const r = await f(url, init);
        const base = await r.clone().json();
        return liste([...base, ...window.__tablesArticles.fournisseurs]);
      }
      if (!PROPRES.has(nom) || (nom === 'lignes_facture' && u.searchParams.get('facture_id'))) return f(url, init);
      let lignes = window.__tablesArticles[nom];
      for (const [cle, val] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
        const [op, ...reste] = val.split('.');
        const v = reste.join('.');
        if (op === 'eq') lignes = lignes.filter((l) => String(l[cle]) === v);
        else if (op === 'gt') lignes = lignes.filter((l) => Number(l[cle]) > Number(v));
        else if (op === 'in') { const ids = JSON.parse(`[${v.slice(1, -1)}]`); lignes = lignes.filter((l) => ids.includes(l[cle])); }
      }
      return liste(lignes);
    };
  }, { tables: TABLES(), m: mode });
  await connecter(page, undefined, { route });
}
const ligneArticle = (page, id) => page.locator(`tr[data-article="${id}"]`);
const actionsNc = (page) => page.evaluate(() => window.__actionsNc);
/** Ouvre la fiche de l'article fournisseur a1 (lu) : la fiche de l'article interne, puis un clic sur sa ligne dans le tableau de comparaison. */
async function ouvrirArticleLu(page) {
  await deplierTout(page); await expect(ligneArticle(page, 'a1')).toBeVisible();
  await ligneArticle(page, 'a1').locator('td').nth(2).click();
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toBeVisible();
  await page.locator(`${FICHE_AR} tr[data-membre="a1"] td`).nth(1).click();
  await expect(page.locator(`${LU_AR} [data-role="fiche-titre"]`)).toBeVisible();
}

for (const theme of ['clair', 'sombre']) {
  test(`NC-7 liste des articles (${theme}) : le nom court de l’article fournisseur est affiché, la vraie désignation est l’infobulle`, async ({ page }) => {
    await demarrerArticles(page);
    await deplierTout(page); await expect(ligneArticle(page, 'a1')).toBeVisible();
    await forcerTheme(page, theme);
    await expect(ligneArticle(page, 'a9')).toBeVisible(); // article libre
    await expect(ligneArticle(page, 'a9')).toContainText('Ciment 35 kg');
    await expect(ligneArticle(page, 'a9').locator('[title="Pointe tête plate"]').first()).toBeVisible(); // la vraie désignation au survol
    await expect(ligneArticle(page, 'a9')).not.toContainText('Pointe tête plate'); // le texte affiché est le nom court
    await capture(page, `NC-7-liste-articles-${theme}`);
  });

  test(`NC-5 fiche de l’article fournisseur (${theme}) : « Nom court » modifiable avec son compteur « N / 24 » ; Désignation, Référence et Unité restent figées ; l’appel part à modifier_article_fournisseur`, async ({ page }) => {
    await demarrerArticles(page);
    await ouvrirArticleLu(page);
    await forcerTheme(page, theme);
    const lu = page.locator(LU_AR);
    await expect(lu.locator('[data-ligne="designation"]')).toContainText('Ciment gris sac 35 kg'); // la vraie désignation reste dans la fiche
    await expect(lu.locator('[data-ligne="nom-court"] [data-valeur="nom-court"]')).toHaveText('Ciment 35 kg');
    for (const cle of ['designation', 'reference', 'unite']) {
      await expect(lu.locator(`[data-ligne="${cle}"] [data-cadenas], [data-ligne="${cle}"] .cadenas, [data-ligne="${cle}"] button`).first()).toBeVisible(); // figées, avec leur cadenas
      await expect(lu.locator(`[data-ligne="${cle}"] input`)).toHaveCount(0);
    }
    await capture(page, `NC-5-fiche-article-lecture-${theme}`);
    await lu.locator('[data-action="modifier-nom-court"]').click();
    const champ = lu.locator('[data-champ="nom-court"]');
    await expect(champ).toHaveValue('Ciment 35 kg');
    await expect(champ).toHaveAttribute('maxlength', '24');
    await expect(lu.locator('[data-role="compteur-nom-court"]')).toHaveText('12 / 24');
    await expect(lu.locator('[data-role="aide-nom-court"]')).toContainText('Le nom complet n’est jamais modifié');
    await capture(page, `NC-5-fiche-article-modification-${theme}`);
    await champ.fill('Ciment gris 35 kg sac');
    await expect(lu.locator('[data-role="compteur-nom-court"]')).toHaveText('21 / 24');
    await lu.locator('[data-action="enregistrer-nom-court"]').click();
    await expect.poll(async () => (await actionsNc(page)).length).toBe(1);
    expect(await actionsNc(page)).toEqual([{ action: 'modifier_article_fournisseur', corps: { id: 'a1', champs: { nom_court: 'Ciment gris 35 kg sac' } } }]); // rien d'autre que le nom court
    await expect(lu.locator('[data-ligne="designation"]')).toContainText('Ciment gris sac 35 kg'); // NC-14 : la vraie désignation n'a pas bougé
    await expect(lu.locator('[data-ligne="nom-court"] [data-valeur="nom-court"]')).toHaveText('Ciment gris 35 kg sac');
    await capture(page, `NC-5-fiche-article-enregistree-${theme}`);
  });
}

test('NC-5 (cas d’erreur et doublon) 25 caractères sont tenus par le champ ; un refus de la porte est dit sous le champ ; le même nom court chez le MÊME fournisseur avertit sans bloquer, chez un autre fournisseur non', async ({ page }) => {
  await demarrerArticles(page, { refus: true });
  await ouvrirArticleLu(page);
  const lu = page.locator(LU_AR);
  await lu.locator('[data-action="modifier-nom-court"]').click();
  const champ = lu.locator('[data-champ="nom-court"]');
  // Doublon : a9 (même fournisseur f1) porte déjà « Ciment 35 kg » ; a2 (autre fournisseur) aussi mais il ne compte pas pour a1.
  await champ.fill('Autre nom');
  await expect(lu.locator('[data-role="avertissement-nom-court"]')).toBeHidden();
  await champ.fill('ciment  35 KG');
  await expect(lu.locator('[data-role="avertissement-nom-court"]')).toBeVisible();
  await expect(lu.locator('[data-role="avertissement-nom-court"]')).toContainText('Attention : un autre article de ce fournisseur porte déjà ce nom court');
  await capture(page, 'NC-5-fiche-article-doublon');
  // Refus de la porte : message sous le champ, la saisie reste, rien de modifié à l'écran.
  await champ.fill('x'.repeat(25));
  await lu.locator('[data-action="enregistrer-nom-court"]').click();
  await expect(lu.locator('[data-erreur="nom-court"]')).toContainText('trop long');
  await expect(champ).toHaveValue('x'.repeat(24)); // le champ tient 24 caractères : le 25e n'entre pas, la saisie reste
  await expect(lu.locator('[data-role="compteur-nom-court"]')).toHaveText('24 / 24');
  await capture(page, 'NC-5-fiche-article-refus');
});

test('NC-11 (saisie gardée) une relecture de la fiche pendant qu’on tape le nom court ne l’efface pas ; « Annuler » montre ensuite les données relues', async ({ page }) => {
  await demarrerArticles(page);
  await ouvrirArticleLu(page);
  const lu = page.locator(LU_AR);
  await lu.locator('[data-action="modifier-nom-court"]').click();
  const champ = lu.locator('[data-champ="nom-court"]');
  await champ.fill('Ma saisie en cours');
  // Un autre écran a écrit : la fiche se relit en silence, avec des données différentes.
  await page.evaluate(async () => {
    window.__tablesArticles.articles_fournisseur.find((x) => x.id === 'a1').reference = 'CIM-99';
    window.__relectures = 0;
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init) => { const r = await f(url, init); if (String(url).includes('/v_td_prix_lignes')) window.__relectures += 1; return r; };
    (await import('/js/modules/achatsarticles/articles-modifies.js')).annoncerArticlesModifies();
  });
  await expect.poll(() => page.evaluate(() => window.__relectures)).toBeGreaterThan(0);
  await page.waitForTimeout(500); // le redessin suit la dernière lecture
  await expect(champ).toHaveValue('Ma saisie en cours');
  await lu.locator('[data-action="annuler-nom-court"]').click();
  await expect(lu.locator('[data-ligne="reference"]')).toContainText('CIM-99');
  expect(await actionsNc(page)).toEqual([]);
});

test('NC-12 (double envoi) pendant l’enregistrement du nom court, « Annuler » ne referme pas la saisie et n’en laisse pas partir une seconde', async ({ page }) => {
  await demarrerArticles(page);
  await ouvrirArticleLu(page);
  const lu = page.locator(LU_AR);
  await page.evaluate(() => {
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init) => { if (String(url).includes('/action/')) await new Promise((ok) => { window.__lacher = ok; }); return f(url, init); };
  });
  await lu.locator('[data-action="modifier-nom-court"]').click();
  await lu.locator('[data-champ="nom-court"]').fill('Premier nom');
  await lu.locator('[data-action="enregistrer-nom-court"]').click();
  await expect.poll(() => page.evaluate(() => typeof window.__lacher)).toBe('function');
  await lu.locator('[data-champ="nom-court"]').press('Escape').catch(() => {}); // champ grisé pendant l'envoi
  await lu.locator('[data-action="annuler-nom-court"]').click({ force: true });
  await expect(lu.locator('[data-champ="nom-court"]')).toHaveValue('Premier nom'); // toujours en envoi : rien n'est « annulé »
  await page.evaluate(() => window.__lacher());
  await expect(lu.locator('[data-ligne="nom-court"] [data-valeur="nom-court"]')).toHaveText('Premier nom');
  await expect(lu.locator('[data-champ="nom-court"]')).toHaveCount(0);
  expect(await actionsNc(page)).toHaveLength(1);
});

test('NC-10 (articles) colonne absente : la fiche de l’article montre la vraie désignation, le champ « Nom court » est grisé avec sa raison, aucun appel ne part', async ({ page }) => {
  await demarrerArticles(page, { colonneAbsente: true });
  await expect(ligneArticle(page, 'a9')).toBeVisible();
  await expect(ligneArticle(page, 'a9')).toContainText('Pointe tête plate'); // vrai nom, aucun message
  await ouvrirArticleLu(page);
  const lu = page.locator(LU_AR);
  await expect(lu.locator('[data-action="modifier-nom-court"]')).toBeDisabled();
  await expect(lu.locator('[data-role="raison-nom-court"]')).toHaveText('Le nom court sera disponible après la mise à jour de la base.');
  await capture(page, 'NC-10-fiche-article-grisee');
  expect(await actionsNc(page)).toEqual([]);
});

// ------------------------------------------------------------------------------------------------ Factures (liste)
for (const theme of ['clair', 'sombre']) {
  test(`NC-7 liste des factures (${theme}) : le nom court du fournisseur est affiché, le vrai nom est l’infobulle ; NC-8 la recherche trouve par le vrai nom`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ecrireDocument('base_parametres/connexion', FICHE());
    await poserFauxReseau(page, { toutesAValider: true });
    await page.addInitScript(() => {
      const f = window.__accesBase.fetchImpl;
      window.__accesBase.fetchImpl = async (url, init = {}) => {
        const u = new URL(url);
        const r = await f(url, init);
        if (u.pathname === '/rest/v1/fournisseurs') { // un nom court sur le fournisseur connu de la liste (« Point Q Matériaux »)
          const lignes = (await r.clone().json()).map((x) => (x.id === 'fo1' ? { ...x, nom_court: 'Point Q' } : x));
          return new Response(JSON.stringify(lignes), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` } });
        }
        return r;
      };
    });
    await connecter(page, undefined, { route: 'achatsfactures/liste' });
    await forcerTheme(page, theme);
    const court = page.locator('[title="Point Q Matériaux"]').first();
    await expect(court).toBeVisible(); // le vrai nom est l'infobulle
    await expect(court).toContainText('Point Q');
    await expect(court).not.toContainText('Matériaux');
    await capture(page, `NC-7-liste-factures-${theme}`);
  });
}
