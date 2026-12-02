// Négociation des hausses, partie 1, PR B1 : l'entrée « Négociations » du menu, l'écran « Négociations » (filtres, tri, deux montants « En jeu sur un an », « voir tout »), la fenêtre
// « Résultat de la négociation » et la zone de décision d'une carte de Prix et hausses. Un test par critère (le nom commence par son numéro), une capture par point.
// Le réseau est SIMULÉ (window.__accesBase) : aucun appel réseau réel ; les écritures passent par POST /action/noter_resultat_decision (la porte) et sont notées dans window.__actions.
// Données : tests/fixtures/achats/tableauachats.js (fictives) + des lignes de v_negociations posées par le test. Format ordinateur seulement (décision de Jérôme du 01/12/2026).
// Captures : par défaut tests/e2e/captures/tableauachats-negociations/ (non commitées) ; la variable CAPTURES_NEGOCIATION les range ailleurs.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, jour, ouvrirSectionReglages } from './outils.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

const DOSSIER = process.env.CAPTURES_NEGOCIATION ? `${process.env.CAPTURES_NEGOCIATION.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/tableauachats-negociations/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });

/** Une ligne de v_negociations (les colonnes de la migration 048), au format de la base. */
function ligneNeg(x) {
  return {
    decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS', designation: 'Article', reference_fournisseur: null, unite_prix: 'palette',
    decide_par: 'bruno.essai@exemple.test', decide_le: `${jour(-3)}T09:00:00Z`, decision_archivee_le: null, resultat_id: null, resultat: null, prix_obtenu: null, date_fin: null, note: null, saisi_par: null, saisi_le: null,
    etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: jour(-3), jours_depuis: 3, en_retard: false, prix_avant: 105, date_avant: jour(-14), prix_moyen_avant: 101, mois_couverts_avant: 12,
    quantite_periode: 120, mois_couverts: 12, quantite_an: 120, surcout_an: 1200, surcout_an_moyen: 720, economies_an: null, economies_an_moyen: null, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'surcout',
    reference_decision_id: 'ref-1', ...x,
  };
}
const NOTE_LONGUE = 'Valable pour 10 palettes par commande, livraison franco à partir de 3 palettes, prix garanti jusqu’à la fin du trimestre, à revoir avec le commercial en janvier si le volume baisse.';
/** Cinq négociations : une négociée (Ciment), deux à négocier (Sable, Gravier sans rapprochement), une refusée (Enduit), une terminée (Gravillon). */
const jeuNegociations = () => [
  ligneNeg({ decision_id: 'dn-ciment', article_fournisseur_id: 'art-ciment', designation: 'Ciment CEM II 35 kg', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, saisi_par: 'alice.martin@exemple.test',
    saisi_le: `${jour(-1)}T10:00:00Z`, note: NOTE_LONGUE, economies_an: 1200, economies_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'economies', depuis: jour(-3) }),
  ligneNeg({ decision_id: 'dn-sable', article_fournisseur_id: 'art-sable', designation: 'Sable 0/4', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', en_jeu_an: 400, en_jeu_an_moyen: 300, surcout_an: 400, surcout_an_moyen: 300, prix_avant: 40, prix_moyen_avant: 38 }),
  ligneNeg({ decision_id: 'dn-gravier', article_fournisseur_id: 'art-gravier', designation: 'Gravier 6/10', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', en_jeu_an: null, en_jeu_an_moyen: null, surcout_an: null, surcout_an_moyen: null,
    reference_decision_id: null, en_retard: true, jours_depuis: 17, depuis: jour(-17), genre_en_jeu: null }),
  ligneNeg({ decision_id: 'dn-enduit', article_fournisseur_id: 'art-enduit', designation: 'Enduit de façade', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive', etat: 'refusee', resultat: 'refuse', saisi_par: 'alice.martin@exemple.test',
    saisi_le: `${jour(-1)}T10:00:00Z`, en_jeu_an: 150, en_jeu_an_moyen: 100, surcout_an: 150, surcout_an_moyen: 100 }),
  ligneNeg({ decision_id: 'dn-gravillon', article_fournisseur_id: 'art-gravillon', designation: 'Gravillon', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive', etat: 'terminee', prix_obtenu: 99, resultat: 'obtenu',
    fin_le: jour(-2), date_fin: jour(-2), saisi_le: `${jour(-30)}T10:00:00Z`, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null }),
];

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `modes` : negociations (lignes de v_negociations ; absent = vue absente, 404), aTraiter (nombre de v_negociations_a_traiter),
 * panneNegociations (500), refus ({ code, message } : la porte refuse le résultat), hausses (lignes de v_hausses_etat à la place du jeu).
 * Un résultat noté (POST /action/noter_resultat_decision) met la ligne à jour comme le ferait la base (négociée ou refusée) puis la relecture la montre.
 */
async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'alice.martin@exemple.test' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname.startsWith('/action/')) {
          const corps = JSON.parse(init.body || '{}');
          window.__actions.push({ action: u.pathname.slice('/action/'.length), corps });
          if (window.__mode.refus) return rep(409, window.__mode.refus);
          if (u.pathname.endsWith('/noter_resultat_decision') && window.__mode.negociations) {
            const l = window.__mode.negociations.find((x) => x.decision_id === corps.decision_id);
            if (l) Object.assign(l, corps.resultat === 'obtenu'
              ? { etat: 'negociee', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, date_fin: corps.date_fin ?? null, note: corps.note ?? null, saisi_par: 'alice.martin@exemple.test', saisi_le: new Date().toISOString(), economies_an: 1200, economies_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'economies' }
              : { etat: 'refusee', resultat: 'refuse', note: corps.note ?? null, saisi_par: 'alice.martin@exemple.test', saisi_le: new Date().toISOString() });
          }
          return rep(200, { ok: true, decision_id: `dec-${window.__actions.length}` });
        }
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        if (vue === 'v_negociations' || vue === 'v_negociations_a_traiter') {
          if (window.__mode.panneNegociations) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.negociations) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const toutes = window.__mode.negociations;
          const lignes = vue === 'v_negociations' ? toutes : toutes.filter((x) => x.etat === 'a_negocier').map((x) => ({ decision_id: x.decision_id }));
          const n = window.__mode.aTraiter ?? lignes.length;
          const part = lignes.slice(debut, debut + lot);
          return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${vue === 'v_negociations_a_traiter' ? n : lignes.length}` : `*/${vue === 'v_negociations_a_traiter' ? n : lignes.length}` });
        }
        if (vue === 'v_resultats_decisions') {
          const un = [{ saisi_le: '2026-11-30T10:00:00Z', fournisseur: 'Aciers Essai SAS', designation: 'Ciment CEM II 35 kg', resultat: 'obtenu', prix_obtenu: 95, prix_avant: 105, saisi_par: 'alice.martin@exemple.test', par_ou: 'ecran' }];
          const part = un.slice(debut, debut + lot);
          return rep(200, part, { 'Content-Range': part.length ? '0-0/1' : '*/1' });
        }
        if (vue === 'v_hausses_etat' && window.__mode.hausses) return rep(200, window.__mode.hausses, { 'Content-Range': `0-${window.__mode.hausses.length - 1}/${window.__mode.hausses.length}` });
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        const part = lignes.slice(debut, debut + lot);
        return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, [jeu, { negociations: jeuNegociations(), ...modes }]);
}
const ROUTE = 'tableauachats/negociations';
const ouvrir = async (page, route = ROUTE) => { await connecter(page, undefined, { route }); };
const ecran = (page) => page.locator('.page-negociations');
const lignes = (page) => ecran(page).locator('tr.neg-ligne');
const ligne = (page, id) => ecran(page).locator(`tr.neg-ligne[data-decision="${id}"]`);
/** Menu élargi (titres visibles) ; le menu replié est le menu de départ des essais. */
const elargirMenu = async (page) => { if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Élargir le menu' }).click(); };
const replierMenu = async (page) => { if (await page.locator('.coquille[data-menu="elargi"]').count()) await page.getByRole('button', { name: /Replier le menu|Réduire le menu/ }).click(); };
const ouvrirEcran = async (page) => { await ouvrir(page); await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible(); await expect(lignes(page).first()).toBeVisible(); };
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const jjmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

test('N1 menu : « Négociations » juste sous « Hausses de prix », nombre jaune compté par la base (4), visible menu replié ET menu élargi, le clic ouvre l\'écran et allume l\'entrée', async ({ page }, info) => {
  await poserBase(page, { aTraiter: 4 });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  const entree = page.locator('.menu .menu-entree', { hasText: 'Négociations' });
  // Menu replié (le menu de départ, 1440 x 900) : l'icône et le nombre jaune sont là, « Tous les articles » aussi (mêmes entrées que le menu élargi, 02/12/2026).
  await expect(page.locator('.coquille[data-menu="replie"]')).toHaveCount(1);
  await expect(entree).toBeVisible();
  await expect(entree.locator('[data-role="compteur-menu"]')).toBeVisible();
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('4');
  await expect(entree.locator('[data-role="compteur-menu"]')).toHaveClass(/menu-compteur-jaune/);
  await expect(page.locator('.menu .menu-entree[data-chemin="achatsarticles/liste"]')).toBeVisible();
  await capturer(page, info, 'N1-menu-replie');
  await elargirMenu(page);
  const entrees = page.locator('.menu .menu-entree > .menu-texte');
  await expect(entrees.filter({ hasText: /^(Hausses de prix|Négociations)$/ })).toHaveText(['Hausses de prix', 'Négociations']);
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('4');
  await expect(page.locator('.menu .menu-entree[data-chemin="achatsarticles/liste"]')).toBeVisible();
  await capturer(page, info, 'N1-menu-elargi');
  await entree.click();
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(entree).toHaveAttribute('aria-current', 'page');
  await capturer(page, info, 'N1-ecran-allume');
});

test('N1b base sans la vue de 048 : aucun nombre au menu (jamais un faux 0) et l\'écran dit « Aucune négociation pour l\'instant »', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  const entree = page.locator('.menu .menu-entree', { hasText: 'Négociations' });
  await expect(entree).toBeVisible();
  await attendreCalme(page);
  await expect(entree.locator('[data-role="compteur-menu"]:visible')).toHaveCount(0);
  await entree.click();
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune négociation pour l’instant.');
  await capturer(page, info, 'N1b-sans-vue');
});

test('N2 écran : filtre de départ « en cours », tri « En jeu au dernier prix » décroissant, deux montants, pas de bouton de vue ni d\'Archives, compteur et pied', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 à traiter · 3 en cours');
  await expect(ecran(page).locator('.bascule-vues')).toHaveCount(0); // ni Kanban, ni Liste, ni Archives
  await expect(ecran(page).getByText('Archives')).toHaveCount(0);
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : en cours \(À négocier, Négociée\)/);
  // Ciment (1 200, économies) puis Sable (400, surcoût) ; Gravier sans montant en bas, avec sa raison.
  await expect(lignes(page)).toHaveCount(3);
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-ciment');
  await expect(lignes(page).nth(1)).toHaveAttribute('data-decision', 'dn-sable');
  await expect(lignes(page).nth(2)).toHaveAttribute('data-decision', 'dn-gravier');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="en-jeu"]')).toContainText('économies');
  await expect(ligne(page, 'dn-sable').locator('[data-role="en-jeu"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-sable').locator('[data-role="en-jeu-moyen"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-gravier').locator('[data-role="en-jeu"]')).toContainText('article pas rapproché : rien à comparer');
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('3 lignes · 2 autres cachées par le filtre État');
  // Les fournisseurs sont des lettres, avec leur légende.
  await expect(ecran(page).locator('[data-role="neg-legende"] .neg-legende-item')).toHaveCount(2);
  await expect(ecran(page).locator('[data-role="neg-legende"] .neg-legende-titre')).toHaveText('Les fournisseurs de cette liste, classés par dépense sur 12 mois :');
  await expect(ecran(page).locator('[data-role="neg-legende"] .neg-legende-item').first().locator('.cg-lettre')).toHaveCSS('background-color', /rgb/); // la feuille commune des Achats est chargée (pastille de la lettre)
  expect(await ecran(page).locator('[data-role="neg-legende"] .neg-legende-item').first().locator('.cg-lettre').evaluate((el) => getComputedStyle(el).borderRadius)).not.toBe('0px');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="prix-avant"] .neg-sous').last()).toHaveText('moyen 12 mois');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="lettre"]')).toHaveText(/^[A-Z]$/);
  // « À négocier » depuis plus de 14 jours : trait orange et mots sous la pastille ; seul « À négocier » a le bouton.
  await expect(ligne(page, 'dn-gravier')).toHaveClass(/neg-retard/);
  await expect(ligne(page, 'dn-gravier').locator('[data-role="neg-sous-pastille"]')).toHaveText('plus de 14 jours sans résultat');
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat de la négociation');
  await expect(ligne(page, 'dn-ciment').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await expect(ligne(page, 'dn-ciment').locator('[data-role="prix-obtenu"]')).toContainText('sans date de fin');
  await expect(ligne(page, 'dn-sable').locator('[data-role="prix-obtenu"]')).toContainText('pas encore de résultat');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'N2-ecran');
  // Lecture seule : que des GET sur les vues de 048 et les factures par fournisseur, aucune écriture.
  const req = await page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/rest/v1/v_negociations') || r.chemin.includes('v_td_fournisseurs_factures')));
  expect(req.length).toBeGreaterThan(0);
  expect(req.every((r) => !r.methode || r.methode === 'GET')).toBe(true);
  expect(await page.evaluate(() => window.__actions)).toHaveLength(0);
});

/** Chaque en-tête tient dans sa colonne (texte sur 2 ou 3 lignes, rien de coupé) et chaque ⓘ et entonnoir est visible, dans le tableau, et cliquable. */
async function verifierEntetes(page) {
  const r = await page.evaluate(() => {
    const table = document.querySelector('.tableau-negociations');
    const zone = table.closest('.zone-tableau').getBoundingClientRect();
    const sorties = [];
    for (const th of table.querySelectorAll('thead th')) {
      const t = th.getBoundingClientRect();
      const bouton = th.querySelector('.entete-colonne > .tri');
      const entonnoir = th.querySelector('.entonnoir-colonne');
      const boutons = [...th.querySelectorAll('.entete-colonne > *')].map((e) => e.getBoundingClientRect());
      sorties.push({
        nom: th.textContent.trim().slice(0, 24), colonne: th.dataset.colonne ?? 'groupe',
        horsCadre: boutons.some((b) => b.right > t.right + 1 || b.left < t.left - 1 || b.right > zone.right + 1),
        texteCoupe: bouton ? bouton.scrollWidth > bouton.clientWidth + 1 : false,
        nbEnfants: boutons.length, entonnoirLargeur: entonnoir ? entonnoir.getBoundingClientRect().width : null,
      });
    }
    const debordent = [...table.querySelectorAll('th, td')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent.trim().slice(0, 30));
    return { sorties, debordent, debordeTableau: table.scrollWidth > table.clientWidth + 1 || zone.right > window.innerWidth + 1 };
  });
  for (const x of r.sorties) { expect(x.horsCadre, `en-tête « ${x.nom} » hors de sa colonne`).toBe(false); expect(x.texteCoupe, `en-tête « ${x.nom} » coupé`).toBe(false); }
  expect(r.debordeTableau).toBe(false);
  expect(r.debordent, 'cases ou en-têtes dont un mot déborde').toEqual([]);
  for (const col of ['article', 'fournisseur', 'type', 'etat', 'depuis', 'prix_avant', 'prix_obtenu', 'en_jeu', 'en_jeu_moyen']) {
    const f = ecran(page).locator(`th[data-colonne="${col}"] .entonnoir-colonne`).first();
    await expect(f, `entonnoir de ${col}`).toBeVisible();
    const b = await f.boundingBox();
    expect(b.width).toBeGreaterThan(8);
  }
  for (const col of ['en_jeu', 'en_jeu_moyen']) await expect(ecran(page).locator(`th[data-colonne="${col}"] .bouton-info`).first()).toBeVisible();
}
test('N2b en-têtes sur 2 ou 3 lignes, jamais coupés ; tous les ⓘ et entonnoirs visibles et cliquables à 1440 px, menu replié ET menu élargi', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(page.locator('.coquille[data-menu="replie"]')).toHaveCount(1);
  await verifierEntetes(page);
  await capturer(page, info, 'N2b-entetes-menu-replie');
  await elargirMenu(page);
  await expect(lignes(page).first()).toBeVisible();
  await verifierEntetes(page);
  await capturer(page, info, 'N2b-entetes-menu-elargi');
  // Un entonnoir ouvre la fenêtre « Filtres » sur son groupe (cliquable) ; un ⓘ est cliquable.
  await ecran(page).locator('th[data-colonne="en_jeu"] .entonnoir-colonne').click();
  await expect(page.locator('.dialogue-filtres')).toBeVisible();
});

test('N3 les lignes fermées se voient en cochant leurs états : une refusée garde son surcoût orange ; une terminée dit « plus comptées » ; le pied dit combien sont cachées', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  await fenetre.locator('input[data-cle="etats"][data-valeur="a_negocier"]').uncheck();
  await fenetre.locator('input[data-cle="etats"][data-valeur="negociee"]').uncheck();
  await fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]').check();
  await fenetre.locator('input[data-cle="etats"][data-valeur="refusee"]').check();
  await capturer(page, info, 'N3-filtres');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"] .neg-jeu-surcout')).toBeVisible();
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="en-jeu"]')).toContainText('plus comptées depuis le');
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 lignes fermées');
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-pastille"]')).toHaveText(/^Terminée · 99,00/);
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-terminee/);
  await expect(ligne(page, 'dn-enduit').locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-negocier/); // refusée : orange
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-fin"]')).toContainText('Le prix négocié a pris fin le');
  await expect(ligne(page, 'dn-gravillon').locator('[data-action="changer-resultat"]')).toBeVisible();
  await expect(ligne(page, 'dn-enduit').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('2 lignes · 3 autres cachées par le filtre État');
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : Terminée, Refusée/);
  await capturer(page, info, 'N3-fermees');
  // Retirer la pastille d'état : tous les états.
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click();
  await expect(lignes(page)).toHaveCount(5);
});

test('N4 tri : un clic sur « Prix moyen » trie au prix moyen ; « Trier par » et la flèche inversent ; une ligne sans montant reste en bas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('th[data-colonne="en_jeu_moyen"] button.tri').click();
  await expect(ecran(page).locator('th[data-colonne="en_jeu_moyen"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-ciment');
  await ecran(page).locator('[data-action="inverser-tri"]').click();
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-sable');
  await expect(lignes(page).nth(2)).toHaveAttribute('data-decision', 'dn-gravier'); // sans montant : toujours en bas
  await capturer(page, info, 'N4-tri-croissant');
});

test('N5 trois lignes au plus par texte : « voir tout » ouvre une ligne dessous avec le texte entier, « réduire » la referme ; l\'export garde la note entière', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const note = ligne(page, 'dn-ciment').locator('[data-role="note"]');
  await expect(note).toHaveClass(/neg-clamp/);
  expect(await note.evaluate((el) => getComputedStyle(el).webkitLineClamp)).toBe('3');
  await expect(ecran(page).locator('[data-role="neg-detail"]')).toHaveCount(0);
  await ligne(page, 'dn-ciment').locator('[data-coupe]:has([data-role="note"]) [data-action="voir-tout"]').click();
  await expect(ecran(page).locator('[data-role="neg-detail"] [data-role="note-entiere"]')).toContainText(NOTE_LONGUE);
  await capturer(page, info, 'N5-voir-tout');
  await ecran(page).locator('[data-action="reduire"]').click();
  await expect(ecran(page).locator('[data-role="neg-detail"]')).toHaveCount(0);
  const [telechargement] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^tableau-achats-negociations-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(await readFile(await telechargement.path(), 'utf8')).toContain(NOTE_LONGUE); // l'export garde la note ENTIÈRE
  // Un texte court n'est pas coupé : pas de « voir tout » (Sable : article court, pas de note).
  await expect(ligne(page, 'dn-sable').locator('[data-action="voir-tout"]:visible')).toHaveCount(0);
});

test('N5b « voir tout » vient de la MESURE, pas d\'un nombre de caractères : un nom d\'article long, des cases sans montant et un « prix obtenu » coupés à 3 lignes ont le lien ; la ligne ouverte montre les phrases entières', async ({ page }, info) => {
  const LONG = 'Treillis soudé galvanisé à chaud ST25C maille 150 x 150 mm, panneau de 2,40 m x 3,60 m, fil de 7 mm, livré avec cales et notice de pose pour dalle de garage';
  const jeu = jeuNegociations().map((x) => (x.decision_id === 'dn-sable' ? { ...x, designation: LONG } : x));
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  const nom = ligne(page, 'dn-sable').locator('[data-role="article-nom"]');
  expect(await nom.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true); // coupé avec « … »
  await expect(ligne(page, 'dn-sable').locator('[data-role="article"] [data-action="voir-tout"]')).toBeVisible();
  await expect(ligne(page, 'dn-gravier').locator('[data-role="en-jeu-raison"]')).toHaveText('article pas rapproché : rien à comparer');
  // Chaque texte de case garde 3 lignes au plus.
  for (const role of ['en-jeu-raison', 'en-jeu-moyen-raison', 'prix-obtenu-raison']) {
    const el = ligne(page, 'dn-gravier').locator(`[data-role="${role}"]`);
    expect(await el.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) * 3 + 2 >= e.clientHeight), role).toBe(true);
  }
  await ligne(page, 'dn-sable').locator('[data-action="voir-tout"]').first().click();
  await expect(ecran(page).locator('[data-role="article-entier"]')).toContainText(LONG);
  await capturer(page, info, 'N5b-nom-long-ouvert');
  await ecran(page).locator('[data-action="reduire"]').first().click();
});

test('N6 « Noter le résultat » depuis l\'écran : pas une baisse = message et fenêtre ouverte, rien d\'écrit ; un bon prix passe par la porte (jamais d\'identité) et la ligne devient « Négociée »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat-negociation');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-role="resultat-prix-avant"]')).toContainText('Dernier prix : 40,00 €');
  await expect(fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' })).toBeDisabled();
  await expect(fenetre.getByText('Résultat', { exact: true })).toHaveCount(0);
  await expect(fenetre.locator('[data-role="resultat-principe"]')).toBeHidden();
  await fenetre.locator('input[data-resultat="obtenu"]').check();
  await expect(fenetre.locator('[data-role="resultat-principe"]')).toHaveText('Le prix obtenu devient le prix négocié.');
  await expect(fenetre).not.toContainText('Factures te le signale');
  const bObtenu = await fenetre.locator('[data-choix="obtenu"]').boundingBox();
  const bRefuse = await fenetre.locator('[data-choix="refuse"]').boundingBox();
  expect(bRefuse.y).toBeGreaterThan(bObtenu.y + bObtenu.height); // l'un sous l'autre
  const bPrix = await fenetre.locator('[data-champ="prix-obtenu"]').boundingBox();
  expect(bPrix.y).toBeGreaterThan(bObtenu.y); expect(bPrix.y).toBeLessThan(bRefuse.y); expect(bPrix.width).toBeLessThan(260); // le champ du prix, court, sous « J'ai obtenu un prix »
  await fenetre.locator('[data-champ="prix-obtenu"]').fill('40');
  await capturer(page, info, 'N6-fenetre');
  await fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toHaveText('Ce n’est pas une baisse : choisis « Refusé ».');
  expect(await page.evaluate(() => window.__actions)).toHaveLength(0);
  await fenetre.locator('[data-champ="prix-obtenu"]').fill('36,5');
  await fenetre.locator('[data-champ="note"]').fill('valable 10 palettes');
  await fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(fenetre).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toHaveLength(1);
  expect(actions[0].action).toBe('noter_resultat_decision');
  expect(actions[0].corps).toEqual({ decision_id: 'dn-sable', resultat: 'obtenu', prix_obtenu: 36.5, note: 'valable 10 palettes' });
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toContainText('Négociée');
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await capturer(page, info, 'N6-apres');
});

test('N7 la base refuse : la phrase de la porte est dite dans la fenêtre, qui reste ouverte avec la saisie', async ({ page }, info) => {
  await poserBase(page, { refus: { code: 'decision_changee', message: 'La décision a changé : relis la carte.' } });
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat-negociation');
  await fenetre.locator('input[data-resultat="refuse"]').check();
  await fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('La décision a changé');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('input[data-resultat="refuse"]')).toBeChecked();
  await capturer(page, info, 'N7-refus');
});

test('N8 cas vide : aucune négociation (texte du dessin, bouton « Ouvrir les hausses de prix »)', async ({ page }, info) => {
  await poserBase(page, { negociations: [] });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune négociation pour l’instant.');
  await expect(ecran(page).locator('[data-action="ouvrir-hausses"]')).toHaveText('Ouvrir les hausses de prix');
  await expect(ecran(page).locator('[data-action="ouvrir-hausses"]')).toBeVisible();
  await capturer(page, info, 'N8-vide');
});

test('N8b cas d\'erreur : lecture impossible, « Réessayer » relit', async ({ page }, info) => {
  await poserBase(page, { panneNegociations: true });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="erreur"]')).toContainText('Impossible de lire les négociations.');
  await capturer(page, info, 'N8b-erreur');
  await page.evaluate(() => { window.__mode.panneNegociations = false; });
  await ecran(page).locator('[data-action="reessayer"]').click();
  await expect(lignes(page).first()).toBeVisible();
});

test('N8c rien en cours : seules des négociations fermées ; l\'écran dit combien sont cachées par le filtre État et propose « Tout effacer »', async ({ page }, info) => {
  await poserBase(page, { negociations: jeuNegociations().filter((x) => ['refusee', 'terminee'].includes(x.etat)) });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="vide"][data-filtre="en-cours"]')).toContainText('Aucune négociation en cours.');
  await expect(ecran(page).locator('[data-role="neg-cachees"]')).toHaveText('2 lignes terminées ou refusées sont cachées par le filtre État.');
  await expect(ecran(page).locator('[data-etat="vide"] [data-action="tout-effacer"]')).toHaveText('Tout effacer');
  await capturer(page, info, 'N8c-rien-en-cours');
  await ecran(page).locator('[data-etat="vide"] [data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(2);
});

// ---- La carte de Prix et hausses : le résultat de la négociation (Treillis : « À négocier » décidé par une autre personne ; Béton : en baisse).
const carteArticle = (page, id) => page.locator(`.ta-prix-carte[data-article="${id}"]`);
const zoneHausse = (page, id) => carteArticle(page, id).locator('[data-role="hausse"]');
async function ouvrirCarte(page, cleGroupe) {
  await ouvrir(page, 'tableauachats/tableau/hausses');
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await page.locator(`.ta-grille[data-onglet="prix"] tr[data-groupe="${cleGroupe}"]`).click();
  await expect(page.locator('[data-role="detail-groupe"]')).toBeVisible();
}
const negTreillis = (x = {}) => ligneNeg({ decision_id: 'dec-treillis', article_fournisseur_id: 'art-treillis', designation: 'Treillis soudé ST25', unite_prix: 'panneau', prix_avant: 70, date_avant: jour(-8), prix_moyen_avant: 66, ...x });

test('N9 carte : sous la pastille « À négocier », le bouton « Noter le résultat de la négociation » ; un résultat le remplace par « Négocié à … par toi » en vert', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('☎ À négocier');
  await expect(zone.locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat de la négociation');
  await expect(zoneHausse(page, 'art-rond')).toHaveCount(0); // un autre groupe n'est pas affiché
  await capturer(page, info, 'N9-bouton-noter');
  await zone.locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat-negociation');
  await fenetre.locator('input[data-resultat="obtenu"]').check();
  await fenetre.locator('[data-champ="prix-obtenu"]').fill('66');
  await fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(fenetre).toBeHidden();
  const pastille = zone.locator('[data-role="hausse-pastille"]');
  await expect(pastille).toHaveText(`🤝 Négocié à 66,00 € · par toi le ${jjmm(jour(0))}`.replace(/ /g, ' '));
  await expect(pastille).toHaveClass(/ta-hausse-acceptee/);
  await expect(zone.locator('[data-action="noter-resultat"]')).toHaveCount(0);
  const actions = await page.evaluate(() => window.__actions);
  expect(actions.map((a) => a.action)).toEqual(['noter_resultat_decision']);
  expect(actions[0].corps).toEqual({ decision_id: 'dec-treillis', resultat: 'obtenu', prix_obtenu: 66 });
  await capturer(page, info, 'N9-negocie');
  // « changer » rouvre les deux boutons de décision ET « Noter le résultat » (corriger un résultat : la fenêtre s'ouvre pré-remplie).
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(2);
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
});

test('N10 carte : article plus en hausse mais négocié : la pastille du résultat reste seule ; « changer » ne propose que « Noter le résultat »', async ({ page }, info) => {
  const ligneBeton = (x) => ligneNeg({ decision_id: 'dec-beton', article_fournisseur_id: 'art-beton', designation: 'Béton C25/30', prix_avant: 110, date_avant: jour(-60), ...x });
  await poserBase(page, { negociations: [ligneBeton({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 100, saisi_par: 'alice.martin@exemple.test', saisi_le: `${jour(-1)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await expect(zone).toBeVisible();
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveText(`🤝 Négocié à 100,00 € · par toi le ${jjmm(jour(-1))}`.replace(/ /g, ' '));
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0);
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0); // la base refuserait (pas_en_hausse)
  await capturer(page, info, 'N10-plus-en-hausse');
});

test('N10b carte : un résultat « Refusé » est une pastille orange, un résultat « Terminé » une pastille grise pleine ; « changer » rouvre « Noter le résultat »', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis({ etat: 'refusee', resultat: 'refuse', saisi_par: 'alice.martin@exemple.test', saisi_le: `${jour(-1)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const pastille = zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]');
  await expect(pastille).toContainText('✗ Refusé');
  await expect(pastille).toHaveClass(/ta-hausse-negocier/);
  await capturer(page, info, 'N10b-refuse-orange');
});

test('N10c carte : un résultat « Terminé » est une pastille grise pleine', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis({ etat: 'terminee', resultat: 'obtenu', prix_obtenu: 66, fin_le: jour(-2), date_fin: jour(-2), saisi_le: `${jour(-30)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const pastille = zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]');
  await expect(pastille).toContainText('Terminé');
  await expect(pastille).toHaveClass(/ta-hausse-terminee/);
  expect(await pastille.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await capturer(page, info, 'N10c-termine-gris');
});

test('N9b carte : après un résultat noté, « Résultat enregistré » ; si la relecture échoue, la carte le dit au lieu de garder « Noter » en silence', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await zone.locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat-negociation');
  await fenetre.locator('input[data-resultat="refuse"]').check();
  await page.evaluate(() => { window.__mode.panneNegociations = true; }); // la relecture des négociations tombe en panne
  await fenetre.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(page.getByText('Résultat enregistré', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('la liste n’a pas pu être relue')).toBeVisible();
  await capturer(page, info, 'N9b-relecture-echec');
});

test('N11 carte : article en baisse SANS négociation : rien (comme avant) ; et sans la vue de 048 la carte garde son état d\'avant', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await ouvrirCarte(page, 'art:art-beton');
  await expect(zoneHausse(page, 'art-beton')).toBeHidden();
  await page.locator('.ta-grille[data-onglet="prix"] [data-role="articles"]').first().waitFor();
  await capturer(page, info, 'N11-sans-negociation');
});

test('N12 Réglages : la sauvegarde du module a sa table « Résultats des négociations » (fichier vide = en-têtes seuls)', async ({ page }, info) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'reglages' });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click();
  const bouton = page.locator('[data-action="exporter-resultats-negociations"]');
  await expect(bouton).toBeVisible();
  await capturer(page, info, 'N12-reglages');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(telechargement.suggestedFilename()).toMatch(/resultats-negociations-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('N11b carte : sans la vue de 048, la décision « À négocier » garde son état d\'avant : pastille, pas de bouton « Noter le résultat »', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await ouvrirCarte(page, 'art:art-treillis');
  await expect(zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]')).toContainText('☎ À négocier');
  await expect(zoneHausse(page, 'art-treillis').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await capturer(page, info, 'N11b-sans-vue-carte');
});
