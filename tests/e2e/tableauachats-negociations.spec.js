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
          // Partie 2 (051) : le résultat d'une contestation met la ligne de v_contestations à jour, comme le ferait la base.
          if (u.pathname.endsWith('/noter_resultat_contestation') && window.__mode.contestations) {
            const c = window.__mode.contestations.find((x) => x.contestation_id === corps.contestation_id);
            if (c) Object.assign(c, corps.resultat === 'avoir_obtenu'
              ? { etat: 'avoir_obtenu', resultat: 'avoir_obtenu', montant_obtenu: corps.montant_obtenu, note: corps.note ?? null, saisi_par: 'alice.martin@exemple.test', saisi_le: new Date().toISOString() }
              : { etat: 'refusee', resultat: 'refuse', montant_obtenu: null, note: corps.note ?? null, saisi_par: 'alice.martin@exemple.test', saisi_le: new Date().toISOString() });
            return rep(200, { ok: true, resultat_id: 'rc-1' });
          }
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
        // Partie 2 (051) : les contestations. `contestations` absent = vue absente (404, base sans 051) ; `panneContestations` = 500.
        if (vue === 'v_contestations' || vue === 'v_contestations_a_traiter' || vue === 'v_resultats_contestations') {
          if (window.__mode.panneContestations) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.contestations) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const toutes = window.__mode.contestations;
          const lignes = vue === 'v_contestations' ? toutes : vue === 'v_contestations_a_traiter' ? toutes.filter((x) => x.etat === 'contestee').map((x) => ({ contestation_id: x.contestation_id }))
            : toutes.filter((x) => x.resultat).map((x) => ({ id: `r-${x.contestation_id}`, contestation_id: x.contestation_id, fournisseur: x.fournisseur, designation: x.designation, resultat: x.resultat, montant_obtenu: x.montant_obtenu, montant_demande: x.montant_demande, saisi_par: x.saisi_par, saisi_le: x.saisi_le, par_ou: 'ecran' }));
          const part = lignes.slice(debut, debut + lot);
          return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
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
// N3-A (règle de Jérôme du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase dans la case).
const BULLES = {
  nonRapproche: 'Pas assez de données pour le calculer (article pas rapproché d’un article de référence : rien à comparer).',
  // Reste c de la PR 909 : la bulle cite le VRAI nom du bouton de la ligne ; aucun bouton cité quand la ligne n'en a pas.
  pasEncore: 'Pas encore de résultat : note-le avec le bouton « Noter le résultat de la négociation ».',
  pasEncoreContestation: 'Pas encore de résultat : note-le avec le bouton « Noter le résultat de la contestation ».',
  pasEncoreSansBouton: 'Pas encore de résultat : aucun prix obtenu n’est noté pour l’instant.',
  sansResultat: 'Terminée sans résultat : aucun prix obtenu n’a été noté.',
  zero: 'Le prix obtenu n’est pas plus bas que le prix moyen d’avant.',
  contestation: 'Contestation : pas sur un an.',
  prixMoyen: 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.',
  dernierPrix: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  prixFacture: 'Prix facturé inconnu : il n’a pas pu être lu sur la facture.',
  prixNegocie: 'Prix négocié inconnu : aucun prix obtenu n’est enregistré pour cet article.',
  date: 'Date inconnue : la date de la décision n’est pas enregistrée.',
};
/** La zone contient `nombre` « – ⓘ » ; chacun montre « – » (seul texte visible) et sa bulle dit `bulle`. */
async function attendreManque(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
const texteVisible = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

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
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : en cours \(À négocier, Contestée, Négociée\)/); // partie 2 : « Contestée » est un état « en cours »
  // Ciment (1 200, économies) puis Sable (400, surcoût) ; Gravier sans montant en bas, avec sa raison.
  await expect(lignes(page)).toHaveCount(3);
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-ciment');
  await expect(lignes(page).nth(1)).toHaveAttribute('data-decision', 'dn-sable');
  await expect(lignes(page).nth(2)).toHaveAttribute('data-decision', 'dn-gravier');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="en-jeu"]')).toContainText('économies');
  await expect(ligne(page, 'dn-sable').locator('[data-role="en-jeu"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-sable').locator('[data-role="en-jeu-moyen"]')).toContainText('surcoût');
  await attendreManque(ligne(page, 'dn-gravier').locator('[data-role="en-jeu"]'), BULLES.nonRapproche); // sans montant : « – ⓘ », la raison entière dans la bulle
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
  await attendreManque(ligne(page, 'dn-sable').locator('[data-role="prix-obtenu"]'), BULLES.pasEncore);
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
  await fenetre.locator('input[data-cle="etats"][data-valeur="contestee"]').uncheck(); // partie 2 : le filtre de départ a trois états « en cours »
  await fenetre.locator('input[data-cle="etats"][data-valeur="negociee"]').uncheck();
  await fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]').check();
  await fenetre.locator('input[data-cle="etats"][data-valeur="refusee"]').check();
  await capturer(page, info, 'N3-filtres');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"] .neg-jeu-surcout')).toBeVisible();
  // Reste b de la PR 909 : « plus comptées depuis le JJ/MM » est une information (comme « refusée : le prix reste… ») : elle reste ÉCRITE dans les deux cases « En jeu », sans « – ⓘ ».
  for (const role of ['en-jeu', 'en-jeu-moyen']) {
    expect(await texteVisible(ligne(page, 'dn-gravillon').locator(`[data-role="${role}"]`))).toMatch(/^plus comptées depuis le \d{2}\/\d{2}$/);
    await expect(ligne(page, 'dn-gravillon').locator(`[data-role="${role}"] [data-role="donnee-manquante"]`)).toHaveCount(0);
  }
  // Cas 4 tranché par Jérôme : « refusée : le prix reste 105,00 € » est une information, elle reste écrite dans la case (pas de « – ⓘ »).
  expect(await texteVisible(ligne(page, 'dn-enduit').locator('[data-role="prix-obtenu"]'))).toBe('refusée : le prix reste 105,00 €');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="prix-obtenu"] [data-role="donnee-manquante"]')).toHaveCount(0);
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

test('N5b « voir tout » vient de la MESURE, pas d\'un nombre de caractères : un nom d\'article long coupé à 3 lignes a le lien ; la ligne ouverte montre l\'article entier, plus les raisons (cas 5 : la bulle les dit)', async ({ page }, info) => {
  const LONG = 'Treillis soudé galvanisé à chaud ST25C maille 150 x 150 mm, panneau de 2,40 m x 3,60 m, fil de 7 mm, livré avec cales et notice de pose pour dalle de garage';
  const jeu = jeuNegociations().map((x) => (x.decision_id === 'dn-sable' ? { ...x, designation: LONG } : x.decision_id === 'dn-gravier' ? { ...x, note: NOTE_LONGUE } : x));
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  const nom = ligne(page, 'dn-sable').locator('[data-role="article-nom"]');
  expect(await nom.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true); // coupé avec « … »
  await expect(ligne(page, 'dn-sable').locator('[data-role="article"] [data-action="voir-tout"]')).toBeVisible();
  // Les cases sans valeur ne portent plus de phrase : rien à couper, donc pas de « voir tout » dans ces cases.
  for (const role of ['en-jeu', 'en-jeu-moyen', 'prix-obtenu']) await expect(ligne(page, 'dn-gravier').locator(`td[data-role="${role}"] [data-action="voir-tout"]`)).toHaveCount(0);
  await ligne(page, 'dn-sable').locator('[data-action="voir-tout"]').first().click();
  await expect(ecran(page).locator('[data-role="article-entier"]')).toContainText(LONG);
  await capturer(page, info, 'N5b-nom-long-ouvert');
  await ecran(page).locator('[data-action="reduire"]').first().click();
  // Cas 5 tranché par Jérôme (02/12/2026) : la ligne ouverte d'une négociation non rapprochée garde l'article et la note, plus les trois blocs de raison.
  await ligne(page, 'dn-gravier').locator('td[data-role="etat"] [data-action="voir-tout"]').click();
  const detail = ecran(page).locator('tr.neg-detail[data-decision="dn-gravier"]');
  await expect(detail.locator('[data-role="article-entier"]')).toContainText('Gravier 6/10');
  await expect(detail.locator('[data-role="note-entiere"]')).toContainText(NOTE_LONGUE);
  await expect(detail.locator('[data-role="jeu-entier"]')).toHaveCount(0);
  await expect(detail.locator('[data-role="obtenu-entier"]')).toHaveCount(0);
  await expect(detail.locator('.neg-detail-bloc')).toHaveCount(2);
  await capturer(page, info, 'M9-voir-tout-sans-les-raisons');
  await detail.locator('[data-action="reduire"]').click();
});

// ------------------------------------------------------------------ N3-A (02/12/2026) : donnée manquante = « – » suivi d'un ⓘ (docs/consignes-ui.md)
test('M9 négociation non rapprochée : les deux cases « En jeu » en « – ⓘ », la bulle dit la raison ENTIÈRE ; le tri par « En jeu » la garde en bas dans les deux sens ; jusqu\'à 4 ⓘ sur la ligne', async ({ page }, info) => {
  const jeu = jeuNegociations().map((x) => (x.decision_id === 'dn-gravier' ? { ...x, prix_moyen_avant: null, mois_couverts_avant: null } : x));
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  const g = ligne(page, 'dn-gravier');
  await attendreManque(g.locator('td[data-role="en-jeu"]'), BULLES.nonRapproche);
  await attendreManque(g.locator('td[data-role="en-jeu-moyen"]'), BULLES.nonRapproche);
  await expect(g.locator('td[data-role="en-jeu"]')).toHaveAttribute('data-genre', 'manquant');
  await attendreManque(g.locator('td[data-role="prix-obtenu"]'), BULLES.pasEncore);
  await attendreManque(g.locator('td[data-role="prix-avant"] [data-role="prix-moyen-manquant"]'), BULLES.prixMoyen);
  await expect(g.locator('[data-role="donnee-manquante"]')).toHaveCount(4); // cas 12 tranché : 4 ⓘ sur la ligne, on passe en « – ⓘ » quand même
  expect(await texteVisible(g.locator('td[data-role="en-jeu"]'))).toBe('–');
  expect(await texteVisible(g)).not.toMatch(/pas assez de données|rien à comparer|pas encore de résultat|inconnu/i); // plus aucune phrase dans les cases
  await expect(g.locator('[data-action="noter-resultat"]')).toBeVisible(); // la ligne reste entière, avec son bouton
  // La bulle s'ouvre au survol : la raison entière, mêmes mots que la base et l'assistant.
  await g.locator('td[data-role="en-jeu"] button[data-role="info"]').hover();
  await expect(g.locator('td[data-role="en-jeu"] [role="tooltip"]')).toBeVisible();
  await capturer(page, info, 'M9-negociation-non-rapprochee-bulle-ouverte');
  await page.mouse.move(2, 2);
  // Tri : une case « – ⓘ » va toujours en bas, dans les deux sens (cas 11 tranché).
  for (const col of ['en_jeu', 'en_jeu_moyen']) {
    await ecran(page).locator(`th[data-colonne="${col}"] button.tri`).click();
    await expect(lignes(page).last()).toHaveAttribute('data-decision', 'dn-gravier');
    await ecran(page).locator('[data-action="inverser-tri"]').click();
    await expect(lignes(page).last()).toHaveAttribute('data-decision', 'dn-gravier');
  }
  // La recherche ne lit pas le texte des bulles.
  await ecran(page).getByLabel('Rechercher un article').fill('pas assez de données');
  await expect(lignes(page)).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('R-cde restes de la PR 909 : « Terminée sans résultat » dit le même texte complet dans ses trois cases ; « 0 € » reste écrit avec un ⓘ ; sans bouton, la bulle n’en cite pas', async ({ page }, info) => {
  const jeu = [
    ...jeuNegociations(),
    ligneNeg({ decision_id: 'dn-sans-resultat', article_fournisseur_id: 'art-sr', designation: 'Parpaing creux', etat: 'terminee', terminee_sans_resultat: true, fin_le: jour(-2), en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null }),
    ligneNeg({ decision_id: 'dn-zero', article_fournisseur_id: 'art-zero', designation: 'Treillis soudé', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, prix_moyen_avant: 94, saisi_le: `${jour(-1)}T10:00:00Z`, en_jeu_an: 1200, en_jeu_an_moyen: 0, genre_en_jeu: 'economies' }),
    ligneNeg({ decision_id: 'dn-sans-prix', article_fournisseur_id: 'art-sp', designation: 'Chaux hydraulique', etat: 'negociee', resultat: 'obtenu', prix_obtenu: null, saisi_le: `${jour(-1)}T10:00:00Z`, genre_en_jeu: 'economies' }),
  ];
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  // R-e : « 0 € » est une valeur connue : écrite, puis le ⓘ (pas de « – ») ; la parenthèse d'avant est dans la bulle.
  const zero = ligne(page, 'dn-zero').locator('td[data-role="en-jeu-moyen"]');
  expect(await texteVisible(zero)).toBe('0 €');
  await expect(zero.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(zero.locator('button[data-role="info"] [role="tooltip"]')).toHaveText(BULLES.zero);
  await expect(ligne(page, 'dn-zero').locator('td[data-role="en-jeu"] .neg-jeu-economies')).toBeVisible(); // au dernier prix : le montant
  // R-c : une ligne « Négociée » sans prix lu n'a pas de bouton « Noter… » : la bulle n'en cite aucun.
  await expect(ligne(page, 'dn-sans-prix').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await attendreManque(ligne(page, 'dn-sans-prix').locator('td[data-role="prix-obtenu"]'), BULLES.pasEncoreSansBouton);
  // … et une ligne « À négocier » cite le nom exact de son bouton.
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat de la négociation');
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="prix-obtenu"]'), BULLES.pasEncore);
  await zero.locator('button[data-role="info"]').hover();
  await capturer(page, info, 'R-e-zero-euro-avec-info');
  // R-d : toutes les lignes (les fermées aussi), puis la ligne terminée sans résultat.
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  await fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]').check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  const sr = ligne(page, 'dn-sans-resultat');
  for (const role of ['prix-obtenu', 'en-jeu', 'en-jeu-moyen']) await attendreManque(sr.locator(`td[data-role="${role}"]`), BULLES.sansResultat);
  await sr.locator('td[data-role="en-jeu"] button[data-role="info"]').hover();
  await capturer(page, info, 'R-d-terminee-sans-resultat');
});

test('M10 « prix moyen inconnu », « dernier prix inconnu », « date inconnue » : chaque case montre « – ⓘ » avec sa bulle, la ligne reste', async ({ page }, info) => {
  const jeu = jeuNegociations().map((x) => (x.decision_id === 'dn-sable' ? { ...x, prix_avant: null, date_avant: null, prix_moyen_avant: null, mois_couverts_avant: null, depuis: null, jours_depuis: null } : x));
  await poserBase(page, { negociations: jeu, contestations: [ligneContestation({ prix_facture: null, prix_negocie: null, ecart_pct: null, depuis: null, jours_depuis: null })] });
  await ouvrirEcran(page);
  const sable = ligne(page, 'dn-sable');
  await attendreManque(sable.locator('td[data-role="depuis"]'), BULLES.date);
  await attendreManque(sable.locator('td[data-role="prix-avant"] [data-role="dernier-prix-manquant"]'), BULLES.dernierPrix);
  await attendreManque(sable.locator('td[data-role="prix-avant"] [data-role="prix-moyen-manquant"]'), BULLES.prixMoyen);
  expect(await texteVisible(sable.locator('td[data-role="prix-avant"]'))).toBe('– –');
  expect(await texteVisible(sable.locator('td[data-role="depuis"]'))).toBe('–');
  // Une négociation complète n'a aucun « – ⓘ » dans « Prix avant » ni « Depuis ».
  await expect(ligne(page, 'dn-ciment').locator('td[data-role="prix-avant"] [data-role="donnee-manquante"], td[data-role="depuis"] [data-role="donnee-manquante"]')).toHaveCount(0);
  // Une contestation : prix facturé et prix négocié inconnus, date inconnue.
  const c = ligneCont(page, 'c-ciment');
  await attendreManque(c.locator('td[data-role="depuis"]'), BULLES.date);
  await attendreManque(c.locator('td[data-role="prix-avant"] [data-role="prix-facture-manquant"]'), BULLES.prixFacture);
  await attendreManque(c.locator('td[data-role="prix-avant"] [data-role="prix-negocie-manquant"]'), BULLES.prixNegocie);
  for (const l of [sable, c]) expect(await texteVisible(l)).not.toMatch(/inconnu/i);
  await sable.locator('td[data-role="prix-avant"] [data-role="dernier-prix-manquant"] button[data-role="info"]').hover();
  await capturer(page, info, 'M10-prix-et-date-inconnus');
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
  await expect(fenetre.locator('[data-role="resultat-principe"]')).toHaveText('Le prix obtenu devient le prix négocié. Si une facture arrive plus chère, Factures te le signale.'); // E9 : la phrase est revenue avec la partie 2
  await expect(fenetre).toContainText('Factures te le signale'); // E9 (partie 2) : la phrase est revenue (avant : retirée tant que les contestations n'étaient pas codées)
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
  await expect(ecran(page).locator('[data-role="neg-cachees"]')).toHaveText('2 lignes fermées (terminées, refusées ou avoir obtenu) sont cachées par le filtre État.');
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

// ------------------------------------------------------------------ Négociation des hausses, partie 2 (PR 2, 02/12/2026) : les CONTESTATIONS dans l'écran, le nombre jaune, la carte, la sauvegarde
/** Une ligne de v_contestations (migration 051) : le Ciment de la facture FA-1042 (négocié 95,00 €, facturé 100,00 € les 10 palettes), contestée, sans résultat. */
function ligneContestation(x = {}) {
  return {
    contestation_id: 'c-ciment', ligne_id: 'l1', facture_id: 'fa1042', numero: 'FA-1042', date_facture: jour(-3), article_fournisseur_id: 'art-ciment', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS',
    designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', prix_negocie: 95, negocie_le: jour(-5), prix_facture: 100, quantite: 10, ecart_unitaire: 5, ecart_pct: 5.26, montant_demande: 50,
    conteste_par: 'alice.martin@exemple.test', conteste_le: `${jour(-3)}T09:00:00Z`, depuis: jour(-3), jours_depuis: 3, resultat_id: null, resultat: null, montant_obtenu: null, note: null, saisi_par: null, saisi_le: null,
    etat: 'contestee', ...x,
  };
}
const NOTE_CONTESTATION = 'Appel à l’agence : le prix de 95,00 € ne vaudrait que pour plus de 10 palettes par commande. À vérifier sur le devis signé, puis rappeler le commercial lundi matin avec le devis sous les yeux.';
/** Deux contestations : FA-1042 contestée (Aciers), FA-7731 avoir obtenu 40,00 € (Quincaillerie). */
const jeuContestations = () => [ligneContestation(),
  ligneContestation({ contestation_id: 'c-treillis', facture_id: 'fa7731', numero: 'FA-7731', date_facture: jour(-10), article_fournisseur_id: 'art-treillis', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive',
    designation: 'Treillis soudé ST25', reference_fournisseur: null, prix_negocie: 98, negocie_le: jour(-17), prix_facture: 100, quantite: 20, ecart_unitaire: 2, ecart_pct: 2.04, montant_demande: 40, depuis: jour(-10), jours_depuis: 10,
    resultat: 'avoir_obtenu', montant_obtenu: 40, note: NOTE_CONTESTATION, saisi_par: 'alice.martin@exemple.test', saisi_le: `${jour(-7)}T10:00:00Z`, etat: 'avoir_obtenu' })];
const ligneCont = (page, id) => ecran(page).locator(`tr.neg-ligne[data-contestation="${id}"]`);
const propre = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

test('E7 l\'écran « Négociations » montre aussi les contestations : même tableau, type « Contestation », facture, « avoir demandé », prix facturé et négocié, « +5,3 % », « contestation : pas sur un an »', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations() });
  await ouvrirEcran(page);
  // En-tête : à traiter = 2 à négocier + 1 contestée ; en cours = 3 + 1.
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours');
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : en cours \(À négocier, Contestée, Négociée\)/);
  const l = ligneCont(page, 'c-ciment');
  await expect(l).toHaveAttribute('data-etat', 'contestee');
  await expect(l.locator('[data-role="type"]')).toHaveText('Contestation');
  await expect(ligne(page, 'dn-sable').locator('[data-role="type"]')).toHaveText('Négociation');
  expect(await propre(l.locator('[data-role="article"]'))).toBe(`Ciment CEM II 35 kg facture FA-1042 du ${jjmm(jour(-3))}`);
  await expect(l.locator('[data-role="lettre"]')).toHaveText(/^[A-C]$/);
  await expect(l.locator('[data-role="neg-pastille"]')).toHaveText('⚑ Contestée');
  await expect(l.locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-negocier/);
  expect(await propre(l.locator('[data-role="neg-sous-pastille"]'))).toBe('avoir demandé : 50,00 €');
  await expect(l.locator('[data-action="noter-resultat-contestation"]')).toHaveText('Noter le résultat de la contestation');
  expect(await propre(l.locator('[data-role="prix-avant"]'))).toBe(`100,00 € facturé le ${jjmm(jour(-3))} 95,00 € négocié le ${jjmm(jour(-5))} +5,3 %`);
  await expect(l.locator('[data-role="neg-ecart"]')).toHaveAttribute('data-fort', 'true'); // rouge à partir de 5 %, comme partout
  await expect(l.locator('[data-role="neg-ecart"]')).toHaveClass(/ta-mauvais/);
  // N3-A (règle du 02/12/2026) : ces trois cases montrent « – » et le ⓘ ; la bulle dit pourquoi (test « M8 » ci-dessous).
  for (const role of ['prix-obtenu', 'en-jeu', 'en-jeu-moyen']) expect(await propre(l.locator(`[data-role="${role}"]`))).toBe('–');
  // Tri de départ « En jeu au dernier prix » : une contestation va en bas (comme une ligne sans montant).
  const ordre = await lignes(page).evaluateAll((els) => els.map((e) => [e.dataset.contestation ?? e.dataset.decision, e.querySelector('[data-role="en-jeu"]').dataset.genre]));
  expect(ordre.findIndex((x) => x[0] === 'c-ciment')).toBeGreaterThan(ordre.findLastIndex((x) => x[1] !== 'manquant')); // après toutes les lignes qui ont un montant
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('4 lignes · 3 autres cachées par le filtre État');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await l.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E7-negociations-avec-contestations');
});

test('M8 ligne de contestation : « En jeu au dernier prix », « En jeu au prix moyen » et « Prix obtenu » (sans résultat) montrent « – ⓘ » ; la bulle dit pourquoi ; aucune phrase dans la case', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations() });
  await ouvrirEcran(page);
  const l = ligneCont(page, 'c-ciment');
  await attendreManque(l.locator('td[data-role="en-jeu"]'), BULLES.contestation);
  await attendreManque(l.locator('td[data-role="en-jeu-moyen"]'), BULLES.contestation);
  await attendreManque(l.locator('td[data-role="prix-obtenu"]'), BULLES.pasEncoreContestation);
  await expect(l.locator('[data-action="noter-resultat-contestation"]')).toHaveText('Noter le résultat de la contestation'); // le bouton que la bulle cite existe, sous ce nom
  await expect(l.locator('[data-role="donnee-manquante"]')).toHaveCount(3);
  expect(await propre(l)).not.toMatch(/pas sur un an|pas encore de résultat/i);
  await expect(l.locator('[data-action="noter-resultat-contestation"]')).toBeVisible(); // la ligne reste entière
  await l.scrollIntoViewIfNeeded();
  await l.locator('td[data-role="prix-obtenu"] button[data-role="info"]').focus(); // au clavier
  await expect(l.locator('td[data-role="prix-obtenu"] [role="tooltip"]')).toBeVisible();
  await capturer(page, info, 'M8-contestation-tiret-info-bulle-ouverte');
  await page.keyboard.press('Escape');
  await expect(l.locator('td[data-role="prix-obtenu"] [role="tooltip"]')).toBeHidden();
  // Cas 5 : la ligne ouverte d'une contestation sans résultat ne répète pas « pas encore de résultat » ; une information (« avoir 40,00 € ») garde son texte entier.
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click(); // tous les états
  const t = ligneCont(page, 'c-treillis');
  expect(await propre(t.locator('[data-role="prix-obtenu"]'))).toBe('avoir 40,00 €');
  await expect(t.locator('td[data-role="prix-obtenu"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await t.locator('td[data-role="etat"] [data-action="voir-tout"]').click();
  await expect(ecran(page).locator('tr.neg-detail [data-role="obtenu-entier"]')).toContainText('avoir 40,00');
});

test('E7 filtres : 6 états (À négocier, Contestée, Négociée | Terminée, Refusée, Avoir obtenu), 2 types ; les lignes fermées montrent « Avoir obtenu · 40,00 € » en vert et sa note sur 3 lignes', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations() });
  await ouvrirEcran(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await expect(fenetre.locator('[data-groupe="type"] label.case')).toHaveText(['Négociation', 'Contestation']);
  await fenetre.locator('[data-groupe="etat"] button').first().click();
  await expect(fenetre.locator('input[data-cle="etats"]')).toHaveCount(6);
  expect(await fenetre.locator('input[data-cle="etats"]').evaluateAll((els) => els.map((e) => e.dataset.valeur))).toEqual(['a_negocier', 'contestee', 'negociee', 'terminee', 'refusee', 'avoir_obtenu']);
  expect(await fenetre.locator('input[data-cle="etats"]').evaluateAll((els) => els.filter((e) => e.checked).map((e) => e.dataset.valeur))).toEqual(['a_negocier', 'contestee', 'negociee']);
  await capturer(page, info, 'E7-filtres-six-etats');
  for (const e of ['a_negocier', 'contestee', 'negociee']) await fenetre.locator(`input[data-cle="etats"][data-valeur="${e}"]`).uncheck();
  for (const e of ['terminee', 'refusee', 'avoir_obtenu']) await fenetre.locator(`input[data-cle="etats"][data-valeur="${e}"]`).check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : Terminée, Refusée, Avoir obtenu/);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 lignes fermées');
  const t = ligneCont(page, 'c-treillis');
  expect(await propre(t.locator('[data-role="neg-pastille"]'))).toBe('Avoir obtenu · 40,00 €');
  await expect(t.locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-acceptee/);
  expect(await propre(t.locator('[data-role="neg-sous-pastille"]'))).toBe(`le ${jjmm(jour(-7))}`);
  expect(await propre(t.locator('[data-role="prix-obtenu"]'))).toBe('avoir 40,00 €');
  await expect(t.locator('[data-role="neg-ecart"]')).toHaveAttribute('data-fort', 'false'); // +2,0 % : sous 5 %, pas en rouge
  await expect(t.locator('[data-action="noter-resultat-contestation"]')).toHaveCount(0);
  // La note : 3 lignes au plus, puis « voir tout » (comme les négociations).
  await expect(t.locator('[data-role="note"]')).toContainText('Note : Appel à l’agence');
  await expect(t.locator('td[data-role="etat"] [data-action="voir-tout"]')).toBeVisible();
  await capturer(page, info, 'E7-lignes-fermees-avoir-obtenu');
  await t.locator('td[data-role="etat"] [data-action="voir-tout"]').click();
  await expect(ecran(page).locator('tr.neg-detail [data-role="note-entiere"]')).toContainText(NOTE_CONTESTATION);
  await expect(ecran(page).locator('tr.neg-detail [data-role="note-entiere"] .neg-detail-titre')).toHaveText('Note de la contestation (texte entier)');
  // Filtre Type : seulement les contestations.
  await ecran(page).locator('.pastille-filtre .pastille-retrait').first().click();
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres input[data-cle="types"][data-valeur="contestation"]').check();
  await page.locator('.dialogue-filtres').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  expect(await lignes(page).evaluateAll((els) => els.every((e) => e.dataset.type === 'contestation'))).toBe(true);
});

test('E7 « Noter le résultat de la contestation » depuis l\'écran : la fenêtre commune, l\'action noter_resultat_contestation (jamais d\'identité), la ligne devient « Avoir obtenu » ; l\'export a le type', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations() });
  await ouvrirEcran(page);
  await ligneCont(page, 'c-ciment').locator('[data-action="noter-resultat-contestation"]').click();
  const f = page.locator('.dialogue-resultat-contestation');
  await expect(f.getByRole('heading')).toHaveText('Résultat de la contestation');
  await expect(f.locator('[data-role="resultat-entete"]')).toHaveText('Facture FA-1042 · Ciment CEM II 35 kg · Aciers Essai SAS');
  expect(await propre(f.locator('[data-role="resultat-ligne"]'))).toBe(`Contestée par toi le ${jjmm(jour(-3))} · négocié 95,00 €, facturé 100,00 € · écart +50,00 € HT`);
  await expect(f.locator('[data-champ="montant-obtenu"]')).toHaveValue('50,00');
  await capturer(page, info, 'E7-fenetre-resultat-depuis-negociations');
  await f.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toEqual([{ action: 'noter_resultat_contestation', corps: { contestation_id: 'c-ciment', resultat: 'avoir_obtenu', montant_obtenu: 50 } }]);
  // La ligne n'est plus « en cours » : elle sort du filtre de départ ; l'en-tête le dit sans recharger.
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 à traiter · 3 en cours');
  await expect(ligneCont(page, 'c-ciment')).toHaveCount(0);
  // L'export de l'écran contient les contestations (colonne Type remplie).
  await ecran(page).locator('.pastille-filtre .pastille-retrait').first().click();
  const [telechargement] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  const contenu = (await readFile(await telechargement.path(), 'utf8')).replace(/^﻿/, '');
  expect(contenu.split('\n')[0]).toContain('Type');
  expect(contenu).toMatch(/Ciment CEM II 35 kg;CIM35;[A-C];Aciers Essai SAS;Contestation;Avoir obtenu/);
  expect(contenu).toMatch(/Sable 0\/4;;[A-C];Béton Exemple SARL;Négociation;À négocier/);
});

test('E7 cas vide et cas d\'erreur : aucune négociation ni contestation → la phrase du dessin + « Une contestation naît… » ; contestations illisibles → le tableau des négociations et une ligne qui le dit', async ({ page }, info) => {
  await poserBase(page, { negociations: [], contestations: [] });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune négociation pour l’instant.');
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Une contestation naît du bouton « Contester » d’une facture.');
  await capturer(page, info, 'E7-cas-vide');
  await page.evaluate(() => { window.__mode.negociations = null; });
});
test('E7 cas d\'erreur : les contestations ne se lisent pas alors que les négociations se lisent → « Les contestations n\'ont pas pu être lues : recharge la page. » (jamais un tableau qui les oublie en silence)', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations(), panneContestations: true });
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-avis-contestations"]')).toHaveText('Les contestations n’ont pas pu être lues : recharge la page.');
  await expect(lignes(page)).toHaveCount(3); // les négociations en cours sont là
  await expect(ecran(page).locator('tr.neg-ligne[data-type="contestation"]')).toHaveCount(0);
  await capturer(page, info, 'E7-cas-erreur-contestations-illisibles');
});
test('E7 base sans 051 (vue des contestations absente) : l\'écran est comme avant, sans erreur ni avis', async ({ page }) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-avis-contestations"]')).toBeHidden();
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 à traiter · 3 en cours');
  await expect(lignes(page)).toHaveCount(3);
});

test('E8 le nombre jaune du menu « Négociations » = à négocier + contestées sans résultat (4 + 1 = 5) ; il baisse sans recharger après un résultat ; base sans 051 : le nombre d\'avant (4)', async ({ page }, info) => {
  await poserBase(page, { aTraiter: 4, contestations: jeuContestations() });
  await ouvrirEcran(page);
  const entree = page.locator('.menu .menu-entree', { hasText: 'Négociations' });
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('5');
  await expect(entree.locator('[data-role="compteur-menu"]')).toHaveClass(/menu-compteur-jaune/);
  await elargirMenu(page);
  await capturer(page, info, 'E8-nombre-jaune-du-menu');
  await replierMenu(page);
  // Après un geste (le résultat de la contestation), le nombre est recompté par le MÊME calcul : 4 + 0.
  await ligneCont(page, 'c-ciment').locator('[data-action="noter-resultat-contestation"]').click();
  await page.locator('.dialogue-resultat-contestation').getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('4');
});
test('E8 base sans 051 : le nombre jaune d\'avant (4), sans erreur', async ({ page }) => {
  await poserBase(page, { aTraiter: 4 });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  await expect(page.locator('.menu .menu-entree', { hasText: 'Négociations' }).locator('[data-role="compteur-menu"]')).toContainText('4');
});

test('E9 la fenêtre « Résultat de la négociation » : la phrase « …Si une facture arrive plus chère, Factures te le signale. » est revenue ; E13 la date de fin est « une simple information »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat-negociation');
  await fenetre.locator('input[data-resultat="obtenu"]').check();
  await expect(fenetre.locator('[data-role="resultat-principe"]')).toHaveText('Le prix obtenu devient le prix négocié. Si une facture arrive plus chère, Factures te le signale.');
  await expect(fenetre.locator('[data-role="date-fin-information"]')).toHaveText('Une simple information : elle ne change rien aux alertes.');
  await capturer(page, info, 'E9-E13-fenetre-resultat-de-la-negociation');
});

test('E10 (X5) carte de Prix et hausses : l\'article revient « à traiter » parce que le dernier prix dépasse le prix NÉGOCIÉ ; la phrase le dit, les deux boutons sont là', async ({ page }, info) => {
  const jeu = jeuTableauAchats(jour);
  const hausses = jeu.v_hausses_etat.map((x) => (x.decision_id === 'dec-treillis' ? { ...x, a_traiter: true } : x));
  await poserBase(page, { hausses, negociations: [negTreillis({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 66, saisi_par: 'alice.martin@exemple.test', saisi_le: `${jour(-12)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone).toHaveAttribute('data-etat', 'boutons');
  expect(await propre(zone)).toMatch(new RegExp(`Le dernier prix \\(70,00 €( / [^)]+)?\\) dépasse le prix négocié le ${jjmm(jour(-12))} \\(66,00 €\\)`));
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveText(['✓ Accepter le nouveau prix', '⚑ Prévoir une négociation']);
  await zone.scrollIntoViewIfNeeded();
  await capturer(page, info, 'X5-E10-carte-prix-negocie-depasse');
});

test('E11 Réglages : la sauvegarde du module a ses tables « Contestations » et « Résultats des contestations »', async ({ page }, info) => {
  await poserBase(page, { contestations: jeuContestations() });
  await connecter(page, undefined, { route: 'reglages' });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click();
  const bouton = page.locator('[data-action="exporter-contestations"]');
  await expect(bouton).toBeVisible();
  await expect(page.locator('[data-action="exporter-resultats-contestations"]')).toBeVisible();
  await bouton.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E11-reglages-sauvegarde-contestations');
  const [t1] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(t1.suggestedFilename()).toMatch(/tableau-achats-contestations-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = (await readFile(await t1.path(), 'utf8')).replace(/^﻿/, '');
  expect(contenu).toContain('FA-1042');
  expect(contenu).toContain('Avoir obtenu');
  expect(contenu).not.toContain('@');
  const [t2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-resultats-contestations"]').click()]);
  expect(t2.suggestedFilename()).toMatch(/tableau-achats-resultats-contestations-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('E13 la date de fin n\'est plus qu\'une information : le Gravillon « jusqu\'au … » (date passée), lu avec l\'état « négociée », reste en cours, pastille verte, économies en vert', async ({ page }, info) => {
  const lignesJeu = jeuNegociations().map((x) => (x.decision_id === 'dn-gravillon' ? { ...x, etat: 'negociee', fin_le: null, date_fin: jour(-7), saisi_le: `${jour(-60)}T10:00:00Z`, economies_an: 480, economies_an_moyen: 240, en_jeu_an: 480, en_jeu_an_moyen: 240, genre_en_jeu: 'economies' } : x));
  await poserBase(page, { negociations: lignesJeu });
  await ouvrirEcran(page);
  const g = ligne(page, 'dn-gravillon');
  await expect(g).toBeVisible(); // elle reste dans le filtre « en cours »
  expect(await propre(g.locator('[data-role="neg-pastille"]'))).toBe('🤝 Négociée à 99,00 €');
  await expect(g.locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-acceptee/);
  const d = jour(-7);
  expect(await propre(g.locator('[data-role="prix-obtenu"]'))).toBe(`99,00 € jusqu’au ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`);
  await expect(g.locator('[data-role="en-jeu"]')).toHaveAttribute('data-genre', 'economies');
  expect(await propre(g.locator('[data-role="en-jeu"]'))).toBe('≈ 480 € économies');
  await g.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E13-date-de-fin-passee-reste-negociee');
});

