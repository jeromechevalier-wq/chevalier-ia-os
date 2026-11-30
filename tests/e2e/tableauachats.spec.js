// Module Achats « Tableau de bord 2 » (PR 9) : un test par critère (le nom commence par son numéro), en format ordinateur ET téléphone, avec une capture par point.
//  T1 Dirigeant (chiffres, graphique, tableau, clair et sombre) ; T2 lecture seule (que des GET sur des vues v_td_*, colonnes nommées, badge seul) ; T3 filtres : Période et Chantier communs, mémoire par onglet ;
//  T4 Liste des factures (rappel « à valider », période cachée dite, export CSV) ; T5 Prix et hausses (tableau, courbe, détail, hausses seulement, pont automatique) ; T6 Lignes et articles (vues, total, recherche) ;
//  T7 Fournisseurs et agences (liste complète, détail) ; T8 cas vide de chaque écran ; T9 cas d'erreur (panne de lecture, « Réessayer », panne des seuls prix) ; T10 plafond de pages dit à l'écran ;
//  T11 Réglages > Achats > Sauvegarde ; T12 accès non réglé : aucune donnée ; T13 plein écran.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase, voir js/os/acces-base.js) : aucun appel réseau réel. Données : tests/fixtures/achats/tableauachats.js (fictives).
// Captures dans tests/e2e/captures/tableauachats/ (non commitées), une par point, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, jour, ouvrirSectionReglages, estTelephone } from './outils.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(700); // laisse finir l'animation des graphiques (300 ms) avant la capture
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const ROUTE = 'tableauachats/tableau';
const onglet = (page, cle) => page.locator(`.ta-onglets [data-onglet="${cle}"]`);
const panneau = (page, cle) => page.locator(`.ta-grille[data-onglet="${cle}"]`);
const clair = (page) => page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
const sombre = (page) => page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
const graphiquesPrets = (page, n = 1) => expect(page.locator('[data-role="graphique"][data-pret="1"]')).toHaveCount(n);

/** Pose la connexion (réglages enregistrés) et le faux réseau de la base AVANT l'ouverture de l'appli. `modes` : panne | pannePrix | vide | plafond (changeables ensuite dans window.__mode). */
async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ hote: u.hostname, chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method, autorisation: (init.headers || {}).Authorization });
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        if (window.__mode.panne) return rep(500, { message: 'panne simulée' });
        if (window.__mode.pannePrix && vue.startsWith('v_td_prix')) return rep(500, { message: 'panne simulée' });
        if (window.__mode.panneRapprochements && vue === 'rapprochements_articles') return rep(500, { message: 'panne simulée' });
        if (window.__mode.poidsAbsent && vue === 'v_td_articles_poids') return rep(404, { message: 'relation inconnue' });
        if (window.__mode.pannePoids && vue === 'v_td_articles_poids') return rep(500, { message: 'panne simulée' });
        if (window.__mode.vide) return rep(200, [], { 'Content-Range': '*/0' });
        if (window.__mode.plafond && vue === 'v_td_factures') {
          const modele = donnees.v_td_factures[0];
          const part = Array.from({ length: lot }, (_, i) => ({ ...modele, facture_id: `plafond-${debut + i}` }));
          return rep(200, part, { 'Content-Range': `${debut}-${debut + lot - 1}/500000` });
        }
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        const part = lignes.slice(debut, debut + lot);
        return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, [jeu, modes]);
}
const ouvrir = async (page) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(panneau(page, 'dirigeant')).toBeVisible();
};
const aller = async (page, cle) => { await onglet(page, cle).click(); await expect(onglet(page, cle)).toHaveAttribute('aria-pressed', 'true'); };
const requetes = (page) => page.evaluate(() => window.__requetes);
const filtre = (page, id) => page.locator(`.ta-fb-item[data-filtre="${id}"]`);
async function choisirDansFiltre(page, id, valeurs) {
  await filtre(page, id).locator('.ta-fb-bouton').first().click();
  for (const v of valeurs) await page.locator('.ta-fb-menu').getByLabel(v, { exact: true }).check();
  await page.locator('.ta-fb-menu .ta-fb-valider').click();
}

test('T1 Dirigeant : les quatre chiffres, le résumé du jour, le graphique des achats par mois et les chantiers en cours, en clair et en sombre', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.ta-onglets .ta-bouton')).toHaveText(['Dirigeant', 'Pilotage', 'Liste des factures', 'Prix et hausses', 'Lignes et articles', 'Fournisseurs et agences']);
  await expect(onglet(page, 'dirigeant')).toHaveAttribute('aria-pressed', 'true');
  const chiffres = panneau(page, 'dirigeant').locator('[data-role="chiffre"]');
  await expect(chiffres).toHaveCount(4);
  await expect(chiffres.nth(0)).toContainText('À décider');
  await expect(chiffres.nth(0)).toContainText('2 factures');
  await expect(chiffres.nth(1)).toContainText('Achats du mois');
  await expect(chiffres.nth(2)).toContainText('Chantiers à surveiller');
  await expect(chiffres.nth(3)).toContainText('Les 3 premiers fournisseurs');
  await expect(panneau(page, 'dirigeant').getByText('Résumé du jour')).toBeVisible();
  await expect(panneau(page, 'dirigeant').locator('[data-role="tableau"] tbody tr')).toHaveCount(3);
  await graphiquesPrets(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T1-dirigeant-sombre');
  await clair(page);
  await graphiquesPrets(page); // le thème change : le graphique est redessiné avec les couleurs du thème clair
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T1-dirigeant-clair');
  await sombre(page);
  await graphiquesPrets(page);
});

test('T2 lecture seule : que des lectures (GET) de vues v_td_* (et, A87, de la table des rapprochements), colonnes nommées (jamais « * »), tri donné, le badge seul comme clé, aucune écriture', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  for (const cle of ['pilotage', 'liste', 'prix', 'lignes', 'fournisseurs']) { await aller(page, cle); await attendreCalme(page); }
  const r = await requetes(page);
  expect(r.length).toBeGreaterThan(5);
  // Le menu Achats rangé par métiers (30/11/2026) lit ses nombres une fois après son premier affichage : factures à examiner, suggestions d'articles
  // (tables des modules Factures et Articles) et hausses de prix (lecture des prix reprise ensuite par l'écran). Elles restent des lectures nommées.
  // `rapprochements_articles` est lu aussi par l'écran (A87) : il reste dans la liste attendue.
  const TABLES_MENU = ['factures', 'articles_fournisseur'];
  const ecran = r.filter((x) => !TABLES_MENU.includes(x.chemin.replace('/rest/v1/', '')));
  const vues = new Set(ecran.map((x) => x.chemin.replace('/rest/v1/', '')));
  expect([...vues].sort()).toEqual(['rapprochements_articles', 'v_td_articles_poids', 'v_td_chantiers', 'v_td_factures', 'v_td_fournisseurs_agences', 'v_td_fournisseurs_factures', 'v_td_fournisseurs_fiches', 'v_td_prix_evolution', 'v_td_prix_lignes', 'v_td_prix_ponts']);
  for (const x of r) {
    expect(x.methode).toBe('GET');
    expect(x.hote).toBe('base.exemple.test');
    expect(x.requete.select).toMatch(/^[a-z_]+(,[a-z_]+)*$/);
    expect(x.requete.select).not.toContain('*');
  }
  for (const x of ecran) {
    expect(x.requete.order).toBeTruthy();
    expect(x.requete.or).toBeUndefined();
    expect(x.autorisation).toBe('Bearer jeton-fictif');
  }
  // Chaque vue n'est lue qu'une fois (les lignes d'achat sont partagées par Prix, Lignes et Fournisseurs, et avec le nombre « Hausses de prix » du menu :
  // l'écran reprend la lecture faite par le menu à son affichage).
  expect(r.filter((x) => x.chemin.endsWith('/v_td_prix_lignes')).length).toBe(1);
});

test('T3 filtres : Période et Chantier sont communs à Pilotage, Liste, Prix, Lignes et Fournisseurs ; Statut et Fournisseur sont propres à la Liste ; Dirigeant n\'en a pas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.ta-fb-barre')).toHaveCount(0);
  await aller(page, 'pilotage');
  await expect(filtre(page, 'periode')).toContainText('12 mois glissants');
  await expect(page.locator('.ta-fb-item')).toHaveCount(2);
  await choisirDansFiltre(page, 'chantier', ['Maison Essai']);
  await expect(filtre(page, 'chantier')).toContainText('Maison Essai');
  await capturer(page, info, 'T3-filtres-pilotage');
  await aller(page, 'liste');
  await expect(page.locator('.ta-fb-item')).toHaveCount(4); // Période, Chantier, Statut, Fournisseur
  await expect(filtre(page, 'chantier')).toContainText('Maison Essai');
  await choisirDansFiltre(page, 'statut', ['Refusée']);
  await expect(panneau(page, 'liste').locator('tbody tr')).toHaveCount(1);
  await aller(page, 'prix');
  await expect(filtre(page, 'chantier')).toContainText('Maison Essai');
  await expect(page.locator('.ta-fb-item[data-filtre="statut"]')).toHaveCount(0);
  await aller(page, 'liste');
  await expect(filtre(page, 'statut')).toContainText('Refusée'); // la mémoire de la Liste est gardée
  await page.getByRole('button', { name: 'Réinitialiser' }).click();
  await expect(filtre(page, 'chantier')).not.toContainText('Maison Essai');
  await expect(page.locator('.ta-fb-item[data-filtre="periode"] .ta-fb-actif')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('T4 Liste des factures : le rappel « à valider » dit les factures cachées par la période, l\'export CSV ne contient que ce qui est affiché (jamais une refusée archivée)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'liste');
  const lignes = panneau(page, 'liste').locator('[data-role="tableau"] tbody tr');
  await expect(lignes).toHaveCount(16); // 18 factures dans le jeu, dont 1 refusée archivée (cachée) et 1 trop ancienne pour la période
  await expect(page.locator('[data-role="rappel-a-valider"]')).toContainText('2 à valider');
  await expect(page.locator('[data-role="rappel-a-valider"]')).toContainText('1 facture à valider hors de la période.');
  await capturer(page, info, 'T4-liste-rappel');
  await page.locator('[data-action="n-a-valider"]').click();
  await expect(lignes).toHaveCount(2);
  await expect(filtre(page, 'statut')).toContainText('À valider');
  await expect(page.locator('[data-role="rappel-a-valider"]')).toHaveCount(1);
  await capturer(page, info, 'T4-liste-a-valider');
  await expect(page.locator('[data-action="toutes-periodes"]')).toHaveCount(0); // la période est déjà retirée : plus rien de caché
  await page.getByRole('button', { name: 'Réinitialiser' }).click();
  await expect(lignes).toHaveCount(16);
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^tableau-achats-factures-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = (await readFile(await telechargement.path(), 'utf8'));
  expect(texte.startsWith('﻿Date;Fournisseur;Numéro;Chantier;Statut;Montant HT;Alertes')).toBe(true);
  expect(texte.trim().split('\r\n')).toHaveLength(17);
  expect(texte).not.toContain('F-1018'); // la refusée archivée
  expect(texte).not.toMatch(/iban|@/i);
  expect(texte).toContain('-300,00'); // l'avoir
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

/** A87 : « Poids € » part sur A (comme Articles). Les tests d'avant A87 regardent toutes les lignes : on attend le départ sur A, puis « Tout afficher ». */
async function allerPrixTout(page) {
  await aller(page, 'prix');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : A');
  await panneau(page, 'prix').locator('[data-action="tout-afficher"]').click();
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(4);
}

test('T5 Prix et hausses : une ligne par groupe (article interne), la variation en rouge ou en vert, au clic la liste des articles et leur courbe en base 100, le détail des achats, « hausses seulement », le pont automatique', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  await expect(lignes).toHaveCount(4); // le groupe « Rond à béton 10 mm » (2 articles) + 3 articles sans groupe
  await expect(panneau(page, 'prix').locator('[data-role="resume"]')).toContainText('4 lignes sur la sélection (articles internes et articles sans groupe), dont 2 en hausse');
  const rond = panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]');
  await expect(rond).toContainText('Rond à béton 10 mm');
  await expect(rond).toContainText('2 articles');
  await expect(rond).toContainText('▲ +13,5'); // +20 % (1 650 €) et −5 % (585 €), pondérées par la dépense
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"]')).toContainText('sans groupe');
  await capturer(page, info, 'T5-prix-tableau');
  await rond.click();
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  await expect(detail).toBeVisible();
  await graphiquesPrets(page);
  await expect(detail.locator('.ta-prix-carte')).toHaveCount(2);
  await expect(detail.locator('.ta-prix-carte').first()).toContainText('Rapprochement validé');
  await expect(panneau(page, 'prix').locator('[data-role="achats-article"] tbody tr')).toHaveCount(5);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T5-prix-detail-sombre');
  await clair(page);
  await rond.click(); await rond.click(); // redessine la courbe aux couleurs du thème clair
  await graphiquesPrets(page);
  await capturer(page, info, 'T5-prix-detail-clair');
  await sombre(page);
  await panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"]').click();
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"] .ta-prix-carte')).toContainText('Peu de données');
  await panneau(page, 'prix').locator('tr[data-groupe="art:art-treillis"]').click();
  await expect(panneau(page, 'prix').locator('.ta-prix-pont')).toContainText('Rapprochement automatique');
  await page.locator('[data-role="hausses"]').click();
  await expect(page.locator('[data-role="hausses"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(lignes).toHaveCount(2);
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(lignes).toHaveCount(4);
});

// D16 (30/11/2026) : courbe des prix d'un groupe dans Statistiques > Prix et hausses (le même composant que la fenêtre « Groupe » des Articles). Le nom commence par le numéro du point du brief.
test('12 Prix et hausses : une ligne par groupe (article interne) avec « N articles » ; un article sans groupe garde sa ligne ; colonnes Article interne, Dépense, Var.', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const tableau = panneau(page, 'prix').locator('[data-role="articles"]');
  await expect(tableau.locator('thead th')).toHaveText(['Article interne', 'Dépense ▼', 'Moins cher', 'Plus cher', 'Écart', 'Var.']); // A87 : trois colonnes de plus
  await expect(tableau.locator('tbody tr').first()).toHaveAttribute('data-groupe', 'art:art-beton'); // la plus grosse dépense en haut (3 300 €)
  await expect(tableau.locator('tbody tr').nth(1)).toHaveAttribute('data-groupe', 'ref:ref-rond');
  await expect(tableau.locator('tbody tr').nth(1)).toContainText('2 235 €'); // 1 650 € + 585 €
  await expect(panneau(page, 'prix').locator('.ta-prix-choisir')).toHaveText('Clique sur une ligne pour voir la courbe des prix de ses articles.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '12-stats-une-ligne-par-groupe');
});

test('13 Prix et hausses : cliquer un groupe affiche dessous ses articles (pastille, lettre, fournisseur, réf., chiffres) et leur courbe en base 100 ; la case masque seulement la courbe', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]').click();
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  await expect(detail.locator('.ta-prix-panneau-titre')).toHaveText('Rond à béton 10 mm · 2 articles');
  await expect(detail.locator('[data-role="lettre"]')).toHaveText(['A', 'B']);
  await expect(detail.locator('.ta-prix-carte').nth(0)).toContainText('Aciers Essai SAS');
  await expect(detail.locator('.ta-prix-carte').nth(0)).toContainText('Réf. RB10');
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="chiffres"]')).toContainText('Dépense1 650 €');
  // Premier, Dernier et Variation = ceux de la courbe, en unité de référence (5 € la barre × 0,62 = 3,10 €/kg), comme la note du 100.
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="premier"]')).toContainText('3,10 €/kg');
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="dernier"]')).toContainText('3,72 €/kg');
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="variation"]')).toContainText('+20');
  await expect(detail.locator('.ta-prix-carte').nth(1)).toContainText('Négoce Imaginaire');
  await expect(detail).toContainText('Ici, décocher cache seulement la courbe.');
  await graphiquesPrets(page);
  const corps = detail.locator('.cg-courbe-corps');
  await expect(corps).toHaveAttribute('data-courbes', 'A,B');
  await expect(detail.locator('[data-role="note-100"]')).toContainText('100 % = A (Aciers Essai SAS), le moins cher des premiers prix : 3,10');
  // A87 (relecture Fable 10) : le détail s'ouvre SOUS le tableau, qui garde toute sa largeur (six colonnes lisibles, rien qui défile de côté).
  const t = await panneau(page, 'prix').locator('.ta-prix-table').boundingBox(), d = await detail.boundingBox();
  expect(d.y).toBeGreaterThan(t.y + t.height - 2);
  const tableau = await panneau(page, 'prix').locator('[data-role="articles"]').boundingBox();
  expect(tableau.width).toBeLessThanOrEqual(t.width + 1); // le tableau tient dans sa zone, sans barre de défilement
  expect(await panneau(page, 'prix').locator('.ta-prix-table .ta-defile').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '13-stats-groupe-choisi');
  await detail.locator('[data-role="masquer-courbe"]').first().uncheck();
  await expect(corps).toHaveAttribute('data-courbes', 'B');
  await expect(detail.locator('[data-role="note-100"]')).toContainText('100 % = B (Négoce Imaginaire)');
  await expect(page.locator('[data-role="masquer-courbe"]')).toHaveCount(2); // rien d'autre ne change (lecture seule)
  await capturer(page, info, '13-stats-une-courbe-masquee');
});

// Relecture Fable de la PR 871 : rien de perdu dans « Prix et hausses ». Le nom commence par le numéro du point de la relecture (F1, F2…).
test('F1 F2 F3 F7 F12 Prix et hausses : la carte garde la désignation, les dates des prix et le nombre d’achats ; un article sans groupe montre son fournisseur ; les hausses se comptent sur les lignes ; l’aide parle des 12 mois', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await expect(panneau(page, 'prix').locator('[data-role="resume"]')).toHaveText('4 lignes sur la sélection (articles internes et articles sans groupe), dont 2 en hausse.');
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-beton"] .ta-prix-designation .ta-prix-date')).toHaveText(/^sans groupe · \S/);
  await expect(panneau(page, 'prix').locator('.bulle-info').first()).toContainText('Dans le détail, les prix des cartes et la courbe portent sur les 12 derniers mois de la sélection.');
  await panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]').click();
  const carteA = panneau(page, 'prix').locator('[data-role="detail-groupe"] .ta-prix-carte').nth(0);
  await expect(carteA).toContainText('Réf. RB10 · « Rond à béton HA10 »');
  await expect(carteA.locator('[data-role="date-premier"]')).toHaveText(/^le \d{1,2}\/\d{2}\/\d{4}$/);
  await expect(carteA.locator('[data-role="date-dernier"]')).toHaveText(/^le \d{1,2}\/\d{2}\/\d{4}$/);
  await expect(carteA.locator('[data-role="achats"]')).toHaveText('3 achats');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('F6 Prix et hausses : « Exporter » donne un article par ligne, comme avant (mêmes filtres)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  let [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter"]').click()]);
  let texte = await readFile(await telechargement.path(), 'utf8');
  expect(texte.startsWith('\ufeffFournisseur;Référence;Désignation;Dépense HT;Premier prix;Dernier prix;Variation %;Achats')).toBe(true);
  expect(texte.trim().split('\r\n')).toHaveLength(6); // 5 articles (les deux articles du groupe « Rond à béton 10 mm » ont chacun leur ligne)
  expect(texte).toContain('Rond béton 10 (barre 12 m)');
  await panneau(page, 'prix').locator('[data-role="hausses"]').click();
  [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter"]').click()]);
  texte = await readFile(await telechargement.path(), 'utf8');
  expect(texte.trim().split('\r\n')).toHaveLength(3); // « hausses seulement » : les 2 articles en hausse (le rond chez Aciers, le treillis)
});

// A87 (dessin validé par Jérôme le 30/11/2026) : les pastilles de l'écran Articles, le badge « Peu de données », les colonnes Moins cher / Plus cher / Écart.
const pastille = (page, id) => panneau(page, 'prix').locator(`[data-role="pastilles-prix"] [data-filtre="${id}"]`);
test('A87-1 Prix et hausses : les pastilles d’Articles (À rapprocher, ✦ Suggestions IA à valider, Rapprochés, Poids € : A ▾, ▲ Hausses seulement), dans cet ordre, avec leur nombre ; « Poids € » part sur A ; un clic allume, un second éteint ; elles se combinent', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'prix');
  const zone = panneau(page, 'prix').locator('[data-role="pastilles-prix"]');
  await expect(zone.locator(':scope > .filtre-rapide, :scope > .poids-euros')).toHaveCount(5);
  await expect(zone.locator('.filtre-rapide')).toHaveText(['À rapprocher3', 'Suggestions IA à valider1', 'Rapprochés1', '▲Hausses seulement2']);
  await expect(pastille(page, 'suggere').locator('svg')).toHaveCount(1); // l'étincelle, comme Articles
  // Relecture Fable 9 : « Poids € » part sur A, comme le dessin et l'écran Articles (le béton et le groupe du rond).
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : A');
  await expect(lignes).toHaveCount(2);
  // La rangée est sous la recherche (dessin : une rangée à elle).
  const r = await panneau(page, 'prix').locator('[data-role="recherche"]').boundingBox(), z = await zone.boundingBox();
  expect(z.y).toBeGreaterThan(r.y + r.height - 1);
  await capturer(page, info, 'A87-1-depart-poids-a');
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : tous');
  await expect(lignes).toHaveCount(4);
  await pastille(page, 'a_rapprocher').click();
  await expect(pastille(page, 'a_rapprocher')).toHaveAttribute('aria-pressed', 'true');
  await expect(lignes).toHaveCount(3);
  await capturer(page, info, 'A87-1-pastille-a-rapprocher');
  await pastille(page, 'suggere').click();
  await expect(pastille(page, 'a_rapprocher')).toHaveAttribute('aria-pressed', 'false'); // une seule à la fois, comme Articles
  await expect(lignes).toHaveCount(1);
  await expect(lignes.first()).toHaveAttribute('data-groupe', 'ref:ref-rond');
  await capturer(page, info, 'A87-1-pastille-suggestions');
  await pastille(page, 'valide').click();
  await expect(lignes).toHaveCount(1);
  await capturer(page, info, 'A87-1-pastille-rapproches');
  await pastille(page, 'valide').click(); // second clic : éteinte
  await expect(lignes).toHaveCount(4);
  // « Poids € » : le même menu A / B / C qu'Articles ; A garde le béton et le groupe du rond (un de ses articles est A).
  await zone.locator('[data-action="ouvrir-poids"]').click();
  await zone.locator('.poids-euros-panneau input[data-classe="A"]').check();
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : A');
  await expect(lignes).toHaveCount(2);
  await expect(zone.locator('.poids-euros-case[data-classe="A"]')).toContainText('2 articles');
  await capturer(page, info, 'A87-1-pastille-poids-a');
  await page.keyboard.press('Escape');
  await pastille(page, 'hausses').click();
  await expect(pastille(page, 'hausses')).toHaveAttribute('aria-pressed', 'true');
  await expect(lignes).toHaveCount(1); // A et en hausse : le groupe du rond
  await capturer(page, info, 'A87-1-pastille-hausses');
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(lignes).toHaveCount(4);
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : tous');
  // Rien de perdu : recherche et filtre Fournisseur restent là.
  await expect(panneau(page, 'prix').locator('.ta-fb-item[data-filtre="fournisseur"]')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('A87-1 Prix et hausses : la lecture des rapprochements échoue : les trois pastilles d’état sont grisées avec leur raison, le reste marche ; « Poids € » absent de la base : grisé avec sa raison', async ({ page }, info) => {
  await poserBase(page, { panneRapprochements: true, poidsAbsent: true });
  await ouvrir(page);
  await aller(page, 'prix');
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  await expect(lignes).toHaveCount(4);
  for (const id of ['a_rapprocher', 'suggere', 'valide']) {
    await expect(pastille(page, id)).toHaveAttribute('aria-disabled', 'true');
    await expect(pastille(page, id)).toHaveAttribute('title', /État des rapprochements indisponible/);
  }
  await pastille(page, 'valide').click({ force: true });
  await expect(lignes).toHaveCount(4); // sans effet
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toHaveAttribute('aria-label', /Pas encore possible avec cette base/);
  await pastille(page, 'hausses').click();
  await expect(lignes).toHaveCount(2);
  await capturer(page, info, 'A87-1-pastilles-grisees');
});

test('A87-2 Prix et hausses : plus de case « Cacher peu de données » : un badge « Peu de données » sur la ligne', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await expect(panneau(page, 'prix').locator('[data-role="cacher-peu"]')).toHaveCount(0);
  await expect(panneau(page, 'prix').getByText('Cacher « peu de données »')).toHaveCount(0);
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"] [data-role="badge-peu"]')).toHaveText('Peu de données');
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-treillis"] [data-role="badge-peu"]')).toHaveCount(1);
  await expect(panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"] [data-role="badge-peu"]')).toHaveCount(0); // 3 achats chez Aciers
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(4); // la ligne reste
  await panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"]').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A87-2-badge-peu-de-donnees');
});

test('A87-3 Prix et hausses : colonnes Moins cher / Plus cher / Écart sur le dernier prix de chaque article du groupe, avec le fournisseur ; « N articles · N fournisseurs » ; tri par Écart', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const rond = panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]');
  await expect(rond.locator('.ta-prix-date').first()).toHaveText('2 articles · 2 fournisseurs');
  // Derniers prix en unité de l'article interne : Négoce 285 € / 50 × 0,62 = 3,53 €/kg ; Aciers 600 € / 100 × 0,62 = 3,72 €/kg ; écart (3,72 − 3,534) ÷ 3,534 = 5,3 %.
  await expect(rond.locator('[data-role="moins-cher"]')).toContainText('3,53');
  await expect(rond.locator('[data-role="moins-cher"]')).toContainText('kg');
  await expect(rond.locator('[data-role="moins-cher"]')).toContainText('Négoce Imaginaire');
  await expect(rond.locator('[data-role="plus-cher"]')).toContainText('3,72');
  await expect(rond.locator('[data-role="plus-cher"]')).toContainText('Aciers Essai SAS');
  await expect(rond.locator('[data-role="ecart"]')).toHaveText('+5,3 %');
  // Un article sans groupe : son dernier prix dans « Moins cher », rien à comparer ailleurs.
  const vis = panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"]');
  await expect(vis.locator('[data-role="moins-cher"]')).toContainText('8,00');
  await expect(vis.locator('[data-role="plus-cher"]')).toHaveText('—');
  await expect(vis.locator('[data-role="ecart"]')).toHaveText('—');
  await panneau(page, 'prix').locator('[data-role="articles"] thead th', { hasText: 'Écart' }).locator('button').click();
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr').first()).toHaveAttribute('data-groupe', 'ref:ref-rond');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A87-3-colonnes-moins-plus-cher-ecart');
  await rond.click(); // la courbe du groupe s'ouvre toujours au clic
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toBeVisible();
});

test('A87-4 Prix et hausses : « Poids € » en erreur : grisé avec sa raison et « Réessayer » ; après « Réessayer », il part sur A', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue du poids répond 500 exprès' });
  await poserBase(page, { pannePoids: true });
  await ouvrir(page);
  await aller(page, 'prix');
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  const bouton = panneau(page, 'prix').locator('[data-action="ouvrir-poids"]');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');
  await expect(bouton).toHaveAttribute('aria-label', /Poids € indisponible pour l’instant/);
  await expect(lignes).toHaveCount(4); // le reste de l'écran marche, aucun filtre de poids
  const reessayer = panneau(page, 'prix').locator('[data-action="poids-reessayer"]');
  await expect(reessayer).toBeVisible();
  await capturer(page, info, 'A87-4-poids-erreur');
  await page.evaluate(() => { window.__mode = {}; });
  await reessayer.click();
  await expect(bouton).toContainText('Poids € : A');
  await expect(bouton).toHaveAttribute('aria-disabled', 'false');
  await expect(lignes).toHaveCount(2);
});

test('A87-4 Prix et hausses : une ligne ouverte : le détail (cartes, courbe) s’ouvre sous le tableau, qui garde ses six colonnes lisibles', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]').click();
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  await expect(detail).toBeVisible();
  await graphiquesPrets(page);
  for (const role of ['moins-cher', 'plus-cher', 'ecart']) await expect(panneau(page, 'prix').locator(`tr[data-groupe="ref:ref-rond"] [data-role="${role}"]`)).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await panneau(page, 'prix').locator('[data-role="pastilles-prix"]').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A87-4-detail-ouvert');
  await detail.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A87-4-detail-ouvert-dessous');
});

test('14 Prix et hausses : plus de courbe par agence (un article acheté dans deux agences = une seule courbe) ; le détail des achats garde date, agence, quantité, prix, chantier et facture', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await panneau(page, 'prix').locator('tr[data-groupe="art:art-beton"]').click();
  await graphiquesPrets(page);
  await expect(panneau(page, 'prix').locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A');
  const achats = panneau(page, 'prix').locator('[data-role="achats-article"]');
  await expect(achats.locator('thead th')).toHaveText(['Art.', 'Date', 'Agence', 'Quantité', 'Prix net', 'Chantier', 'Facture']);
  await expect(achats.locator('tbody tr')).toHaveCount(3);
  await expect(achats).toContainText('Agence Nord (Ville-A)'); await expect(achats).toContainText('Agence Sud (Ville-B)');
  await capturer(page, info, '14-stats-une-courbe-sans-agences');
});

test('T6 Lignes et articles : six présentations (par article de référence d\'abord), le total de la sélection, la recherche, le graphique et le tableau de chaque présentation', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'lignes');
  await expect(page.locator('.ta-lignes-vues .ta-fb-bouton')).toHaveText(['Par article de référence', 'Par article', 'Par chantier', 'Par fournisseur', 'Par mois', 'Lignes']);
  await expect(page.locator('[data-vue="reference"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-role="total"]')).toContainText('12 lignes');
  await graphiquesPrets(page);
  await capturer(page, info, 'T6-lignes-reference');
  for (const vue of ['article', 'chantier', 'fournisseur', 'mois']) {
    await page.locator(`[data-vue="${vue}"]`).click();
    await expect(page.locator(`[data-vue="${vue}"]`)).toHaveAttribute('aria-pressed', 'true');
    await graphiquesPrets(page);
    await expect(panneau(page, 'lignes').locator('[data-role="tableau"]')).toHaveCount(1);
  }
  await page.locator('[data-vue="lignes"]').click();
  await expect(panneau(page, 'lignes').locator('[data-role="lignes-achat"] tbody tr')).toHaveCount(12);
  await page.locator('[data-role="recherche"]').fill('treillis');
  await expect(panneau(page, 'lignes').locator('[data-role="lignes-achat"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-role="total"]')).toContainText('2 lignes');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T6-lignes-recherche');
  await page.locator('[data-role="recherche"]').fill('introuvable-xyz');
  await expect(panneau(page, 'lignes').locator('[data-role="tuile-vide"]')).toContainText('Aucune ligne avec ces filtres');
  await page.locator('[data-action="tout-afficher"]').click();
  await expect(panneau(page, 'lignes').locator('[data-role="lignes-achat"] tbody tr')).toHaveCount(12);
});

test('T7 Fournisseurs et agences : tous les fournisseurs enregistrés (même sans facture), le détail au clic : agences, dépenses par agence et articles', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'fournisseurs');
  const lignes = panneau(page, 'fournisseurs').locator('[data-role="fournisseurs"] tbody tr');
  await expect(lignes).toHaveCount(4);
  await expect(panneau(page, 'fournisseurs').locator('tr[data-fournisseur="f:f-negoce"]')).toContainText('Négoce Imaginaire');
  await expect(panneau(page, 'fournisseurs').locator('[data-role="resume"]')).toContainText('4 fournisseurs, dont 3 avec au moins une facture acceptée');
  await capturer(page, info, 'T7-fournisseurs');
  await panneau(page, 'fournisseurs').locator('tr[data-fournisseur="f:f-beton"]').click();
  const detail = page.locator('[data-role="detail-fournisseur"]');
  await expect(detail).toBeVisible();
  await expect(detail.getByText('Béton Exemple SARL : ses agences')).toBeVisible();
  await graphiquesPrets(page);
  await expect(detail.locator('[data-role="tableau"]').first().locator('tbody tr')).toHaveCount(2);
  await expect(detail.locator('[data-role="articles-fournisseur"], [data-role="tableau"]').last()).toContainText('Béton C25/30');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T7-fournisseur-detail');
  await detail.getByRole('button', { name: 'Fermer le détail' }).click();
  await expect(detail).toHaveCount(0);
  await page.locator('[data-role="recherche"]').fill('999000111'); // le SIREN fictif d'un fournisseur
  await expect(lignes).toHaveCount(1);
});

test('T8 cas vide : chaque écran dit qu\'il n\'y a rien, sans graphique cassé ; « Exporter » sur une liste vide le dit', async ({ page }, info) => {
  await poserBase(page, { vide: true });
  await ouvrir(page);
  await expect(panneau(page, 'dirigeant').locator('[data-role="tuile-vide"]').first()).toHaveText('Pas encore de données.');
  await expect(panneau(page, 'dirigeant').locator('[data-role="chiffre"]').first()).toContainText('—');
  await capturer(page, info, 'T8-vide-dirigeant');
  await aller(page, 'pilotage');
  await expect(panneau(page, 'pilotage').locator('[data-role="tuile-vide"]').first()).toBeVisible();
  await aller(page, 'liste');
  await expect(panneau(page, 'liste').locator('[data-role="tuile-vide"]')).toContainText('Aucun résultat avec ces filtres'); // la période du haut est active
  await page.locator('[data-action="exporter"]').click();
  await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'Rien à exporter' }).first()).toBeVisible();
  await aller(page, 'prix');
  await expect(panneau(page, 'prix').locator('[data-role="tuile-vide"]')).toContainText('Aucun achat sur cette sélection.');
  await aller(page, 'lignes');
  await expect(panneau(page, 'lignes').locator('[data-role="tuile-vide"]')).toContainText('Aucune ligne d’achat sur cette sélection.');
  await aller(page, 'fournisseurs');
  await expect(panneau(page, 'fournisseurs').locator('[data-role="tuile-vide"]')).toContainText('Aucun fournisseur enregistré pour l’instant.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T8-vide-fournisseurs');
});

test('T9 cas d\'erreur : la lecture échoue : message clair et « Réessayer » ; une panne des seuls prix ne touche pas les autres onglets', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base répond 500 exprès' });
  await poserBase(page, { panne: true });
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les chiffres n’ont pas pu être lus. Réessaie dans un instant.');
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T9-erreur');
  await page.evaluate(() => { window.__mode = { pannePrix: true }; });
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(panneau(page, 'dirigeant')).toBeVisible();
  await aller(page, 'prix');
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les prix n’ont pas pu être lus. Réessaie dans un instant.');
  await aller(page, 'liste'); // les factures, elles, se lisent
  await expect(panneau(page, 'liste').locator('tbody tr').first()).toBeVisible();
  await capturer(page, info, 'T9-erreur-prix-seuls');
  await page.evaluate(() => { window.__mode = {}; });
  await aller(page, 'prix');
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids € : A'); // A87 : le poids se lit après les prix, puis part sur A
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(2);
});

test('T10 plafond de pages : quand la lecture atteint son plafond, l\'écran le dit (jamais une liste coupée présentée comme complète)', async ({ page }, info) => {
  await poserBase(page, { plafond: true });
  await ouvrir(page);
  await expect(page.locator('[data-role="plafond"]')).toContainText('Lecture limitée à 20 pages de 1000 lignes : la liste est peut-être incomplète.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T10-plafond');
});

test('T11 Réglages > Achats > Sauvegarde : « Exporter mes données » télécharge le fichier des factures', async ({ page }, info) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'reglages' });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click(); // depuis le 26/11/2026, la sauvegarde de chaque module est repliée sous « Sauvegardes séparées »
  await expect(page.locator('#reglages-export-tableauachats')).toBeVisible();
  await capturer(page, info, 'T11-reglages');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-tableauachats"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^tableau-achats-factures-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await readFile(await telechargement.path(), 'utf8');
  expect(texte).toContain('Aciers Essai SAS');
  expect(texte).not.toContain('F-1018'); // la refusée archivée
});

test('T12 accès non réglé : le titre et l\'état s\'affichent, aucun onglet, aucune donnée, aucune lecture', async ({ page }, info) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('.ta-onglets')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'T12-non-regle');
});

test('T13 plein écran : la zone des graphiques prend toute la fenêtre, « Quitter » et Échap la rendent', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await graphiquesPrets(page);
  await page.locator('[data-action="plein-ecran"]').click();
  await expect(page.locator('.ta-zone.ta-plein')).toBeVisible();
  await graphiquesPrets(page);
  await capturer(page, info, 'T13-plein-ecran');
  await page.locator('[data-action="quitter-plein"]').click();
  await expect(page.locator('.ta-zone.ta-plein')).toHaveCount(0);
  await page.locator('[data-action="plein-ecran"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ta-zone.ta-plein')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

// 30/11/2026 (Jérôme) : plus de paragraphe d'explication sous le titre, une icône ⓘ juste après le titre ; texte court (20 mots au plus), au survol, au focus clavier et au toucher.
test('I30-3 Tableau de bord 2 : l’icône ⓘ après le titre porte un texte court, lisible au focus et au toucher', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.page-explication')).toHaveCount(0);
  await expect(page.getByText('Lecture seule : ce tableau de bord ne modifie rien')).toHaveCount(0);
  const tete = page.locator('.page-tete .titre-avec-aide');
  const icone = tete.locator('[data-role="info"]');
  await expect(icone).toBeVisible();
  const bulle = icone.locator('.bulle-info');
  await expect(bulle).toBeHidden();
  await expect(bulle).toHaveText('Tes chiffres d’achats et de chantiers, tirés de tes factures. Ici, tu regardes seulement : rien n’est modifié.');
  expect('Tes chiffres d’achats et de chantiers, tirés de tes factures. Ici, tu regardes seulement : rien n’est modifié.'.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length).toBeLessThanOrEqual(20);
  await icone.focus(); // clavier
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  await icone.click(); // souris ou doigt
  await expect(bulle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'I30-3-info-titre');
});
