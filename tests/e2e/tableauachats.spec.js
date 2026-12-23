// Module Achats « Tableau de bord 2 » (PR 9) : un test par critère (le nom commence par son numéro), en format ordinateur ET téléphone, avec une capture par point.
//  T1 Dirigeant (chiffres, graphique, tableau, clair et sombre) ; T2 lecture seule (que des GET sur des vues v_td_*, colonnes nommées, badge seul) ; T3 filtres : Période et Chantier communs, mémoire par onglet ;
//  T4 Liste des factures (rappel « à valider », période cachée dite, export CSV) ; T5 Prix et hausses (tableau, courbe, détail, hausses seulement, pont automatique) ; T6 Lignes et articles (vues, total, recherche) ;
//  T7 Fournisseurs et agences (liste complète, détail) ; T8 cas vide de chaque écran ; T9 cas d'erreur (panne de lecture, « Réessayer », panne des seuls prix) ; T10 plafond de pages dit à l'écran ;
//  T11 Réglages > Achats > Sauvegarde ; T12 accès non réglé : aucune donnée ; T13 plein écran.
//  043 (idée 13) : H-1 à H-5, la décision sur une hausse dans la carte d'un article (boutons, pastilles, « par toi », phrase « le prix a remonté », filtres, erreur, export).
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase, voir js/os/acces-base.js) : aucun appel réseau réel. Données : tests/fixtures/achats/tableauachats.js (fictives).
// Captures dans tests/e2e/captures/tableauachats/ (non commitées), une par point, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, jour, ouvrirSectionReglages, estTelephone } from './outils.js';
import { jeuTableauAchats, haussesLigne } from '../fixtures/achats/tableauachats.js';
import { lettresCommunes, fichesLettresCommunes } from '../fixtures/achats/lettres-communes.js';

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

/**
 * Pose la connexion (réglages enregistrés) et le faux réseau de la base AVANT l'ouverture de l'appli. `modes` : panne | pannePrix | vide | plafond (changeables ensuite dans window.__mode) ;
 * 043 : hausses (lignes de v_hausses_etat à la place du jeu) | lignesEnPlus (lignes d'achat ajoutées au jeu) | sansHausses (vue absente : 043 pas installée) | refusHausse ({ code, message } : la porte refuse la décision).
 * Les décisions passent par POST /action/decider_hausse (la porte) : notées dans window.__actions.
 * C12 (047) : calcul ({ lignes, detail, panne, panneDetail } : v_hausses_calcul_surcout et v_hausses_surcout_lignes ; sans `calcul`, ces vues manquent (404), comme
 * une base sans 047) | evolutionEnPlus (fiches d'articles ajoutées à v_td_prix_evolution).
 */
async function poserBase(page, modes = {}) {
  await page.addInitScript(() => { window.__negociationsAncienne = true; window.__haussesAncienne = true; }); // ce fichier teste les ANCIENNES pages Négociations et Prix et hausses (code gardé en sommeil) : les pages livrées sont les pages à vues
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      interrupteurComptage: m.sansValidation !== undefined, // « plus de validation » : ce faux réseau connaît la lecture de l'interrupteur seulement si le test le demande
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ hote: u.hostname, chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method, autorisation: (init.headers || {}).Authorization });
        if (u.pathname.startsWith('/action/')) {
          if (u.pathname.endsWith('/suggerer_negociation')) { const c = JSON.parse(init.body || '{}'); (window.__propositions ??= []).push(c); const p = await window.__fausseProposition?.(c); return p ? rep(p.statut, p.corps) : rep(404, { code: 'pas_installe', message: 'pas installé' }); } // étape 3 : une lecture ; sans fausse porte, une base pas encore à jour
          // « Plus de validation » (PR B3) : lire l'interrupteur de l'espace est une LECTURE (aucune écriture) ; éteint sauf si le test l'allume.
          if (u.pathname === '/action/comptage_interrupteur') return rep(200, { ok: true, allume: window.__mode.sansValidation === true });
          const corps = JSON.parse(init.body || '{}');
          window.__actions.push({ action: u.pathname.slice('/action/'.length), corps, autorisation: (init.headers || {}).Authorization });
          if (window.__mode.refusHausse) return rep(409, window.__mode.refusHausse);
          // Q65 : décision « lente » : la réponse attend window.__libererDecision() (une décision en cours quand le calcul 047 arrive).
          if (window.__mode.retarderDecision) await new Promise((r) => { window.__libererDecision = r; });
          return rep(200, { ok: true, decision_id: `dec-${window.__actions.length}` });
        }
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
        if (vue === 'v_hausses_etat' || vue === 'v_decisions_hausses') {
          if (window.__mode.sansHausses) return rep(404, { code: '42P01', message: 'relation inconnue' });
          if (vue === 'v_hausses_etat' && window.__mode.hausses) return rep(200, window.__mode.hausses, { 'Content-Range': `0-${window.__mode.hausses.length - 1}/${window.__mode.hausses.length}` });
        }
        // 044 (plan C8) : `c8` = { periode, cartes, aTraiter } ; sans `c8`, ces vues manquent (404), comme une base encore en 043. `panneCartes` : v_hausses_cartes en panne.
        if (window.__mode.c8 && (vue === 'v_reglages_achats' || vue === 'v_hausses_cartes' || vue === 'v_hausses_a_traiter')) {
          if (vue === 'v_hausses_cartes' && window.__mode.panneCartes) return rep(500, { message: 'panne simulée' });
          const l8 = vue === 'v_reglages_achats' ? [{ periode_mois: window.__mode.c8.periode }] : vue === 'v_hausses_cartes' ? window.__mode.c8.cartes : window.__mode.c8.aTraiter;
          return rep(200, l8, { 'Content-Range': l8.length ? `0-${l8.length - 1}/${l8.length}` : '*/0' });
        }
        // C12 (047) : les deux vues du calcul du surcoût en deux montants ; le filtre « in » sur les articles est appliqué comme la base.
        if (vue === 'v_hausses_calcul_surcout' || vue === 'v_hausses_surcout_lignes') {
          const k = window.__mode.calcul;
          if (!k) return rep(404, { code: '42P01', message: 'relation inconnue' });
          // Q65 : vue 047 « lente » : la réponse attend que le test la libère (window.__libererCalcul()), puis panne ou lignes selon le mode.
          if (vue === 'v_hausses_calcul_surcout' && k.attendre) await new Promise((r) => { (window.__attentesCalcul ??= []).push(r); window.__libererCalcul = () => window.__attentesCalcul.splice(0).forEach((f) => f()); });
          if ((vue === 'v_hausses_calcul_surcout' && k.panne) || (vue === 'v_hausses_surcout_lignes' && k.panneDetail)) return rep(500, { message: 'panne simulée' });
          let lk = (vue === 'v_hausses_calcul_surcout' ? k.lignes : k.detail) ?? [];
          const f = u.searchParams.get('article_fournisseur_id');
          if (f && f.startsWith('in.')) { const ids = JSON.parse(`[${f.slice(4, -1)}]`).map(String); lk = lk.filter((x) => ids.includes(String(x.article_fournisseur_id))); }
          return rep(200, lk, { 'Content-Range': lk.length ? `0-${lk.length - 1}/${lk.length}` : '*/0' });
        }
        // AF2 (103) : `tables` = des vues entières données par un test (le cas de la facture partagée).
        if (window.__mode.tables?.[vue]) { const t = window.__mode.tables[vue]; return rep(200, t, { 'Content-Range': t.length ? `0-${t.length - 1}/${t.length}` : '*/0' }); }
        const enPlus = vue === 'v_td_prix_lignes' ? window.__mode.lignesEnPlus : vue === 'v_td_prix_evolution' ? window.__mode.evolutionEnPlus : null;
        const lignes = enPlus ? [...donnees[vue], ...enPlus] : donnees[vue];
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
  await expect(page.locator('.ta-onglets .ta-bouton')).toHaveText(['Dirigeant', 'Pilotage', 'Liste des factures', 'Prix et hausses', 'Lignes et articles fournisseurs', 'Fournisseurs et agences']);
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
  // Favoris (23/12/2026) : `lister_favoris_os` est une LECTURE, par une fonction de la base (donc un POST) ; l'écriture `basculer_favori_os`, elle, ferait échouer ce test.
  const r = (await requetes(page)).filter((x) => x.chemin !== '/rest/v1/rpc/lister_favoris_os');
  expect(r.length).toBeGreaterThan(5);
  // Le menu Achats rangé par métiers (30/11/2026) lit ses nombres une fois après son premier affichage : factures à examiner, suggestions d'articles
  // (tables des modules Factures et Articles) et hausses de prix (plan C8 : compte de v_hausses_a_traiter, lue aussi par l'écran). Elles restent des lectures nommées.
  // `rapprochements_articles` est lu aussi par l'écran (A87) : il reste dans la liste attendue.
  // `v_factures_avancement` (vue 135, PR 1286) : le chiffre « Factures en cours » du menu lit l'avancement de chaque facture (compteur-menu.js, lireAvancement) : une lecture du menu, pas de l'écran.
  const TABLES_MENU = ['factures', 'articles_fournisseur', 'v_factures_avancement'];
  const ecran = r.filter((x) => !TABLES_MENU.includes(x.chemin.replace('/rest/v1/', '')));
  const vues = new Set(ecran.map((x) => x.chemin.replace('/rest/v1/', '')));
  // Négociation (B7) : la case « Économies obtenues » du Dirigeant lit v_negociations et v_negociations_totaux (lectures seules).
  // 043 : l'onglet Prix lit aussi l'état des hausses (v_hausses_etat), calculé par la base ; ouvrir les onglets n'écrit toujours rien.
  // Plan C8 (044) : la période de l'espace (v_reglages_achats), les chiffres des cartes (v_hausses_cartes) et les hausses à décider (v_hausses_a_traiter, aussi comptées pour le menu).
  // Note de suivi (053) : les notes sont lues dans v_discussions_suivi, en parallèle de v_discussions (lecture seule, absente ou en panne : la page se lit sans note).
  // Négociation des hausses (048, B1) : les négociations (v_negociations, lues après l'affichage pour les cartes) le chiffre « Négociations » du menu (07/12/2026) lit v_negociations, v_discussions et les hausses à décider : des lectures.
  // PERF1 · P3 (106) : le menu demande d'abord la vue légère v_negociations_etats ; absente ici (404), il relit v_negociations.
  // C12 (047) : la vue des deux montants (v_hausses_calcul_surcout) est lue avec les autres ; celle des achats du calcul seulement au clic sur « Voir les achats ».
  // AF2 (103) : les parts des factures affectées à la main (v_td_factures_chantiers, filtre affectee = vrai) : une lecture de plus.
  expect([...vues].sort()).toEqual(['fournisseurs', 'rapprochements_articles', 'v_discussions', 'v_discussions_suivi', 'v_hausses_a_traiter', 'v_hausses_calcul_surcout', 'v_hausses_cartes', 'v_hausses_etat', 'v_hausses_passage', 'v_negociations', 'v_negociations_etats', 'v_negociations_totaux', 'v_reglages_achats', 'v_td_articles_poids', 'v_td_chantiers', 'v_td_factures', 'v_td_factures_chantiers', 'v_td_fournisseurs_agences', 'v_td_fournisseurs_factures', 'v_td_fournisseurs_fiches', 'v_td_prix_evolution', 'v_td_prix_lignes', 'v_td_prix_ponts']);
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
  // Les lignes d'achat ne sont lues qu'une fois (partagées par Prix, Lignes et Fournisseurs). Plan C8 : le nombre « Prix en hausse » du menu ne les lit plus
  // (il compte v_hausses_a_traiter dans la base).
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

/** A87 : « Poids € » part sur A (comme Articles). Les tests d'avant A87 regardent toutes les lignes : on attend le départ sur A, puis « Voir toutes les lignes ». */
async function allerPrixTout(page) {
  await aller(page, 'prix');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
  await panneau(page, 'prix').locator('[data-action="tout-afficher"]').click();
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(4);
}

test('T5 Prix et hausses : une ligne par groupe (article interne), la variation en rouge ou en vert, au clic la liste des articles et leur courbe en base 100, le détail des achats, « hausses seulement », le pont automatique', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  await expect(lignes).toHaveCount(4); // l’article interne « Rond à béton 10 mm » (2 articles) + 3 articles sans groupe
  await expect(panneau(page, 'prix').locator('[data-role="resume"]')).toContainText('4 lignes sur la sélection (articles internes et articles fournisseurs sans article interne), dont 2 en hausse');
  const rond = panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]');
  await expect(rond).toContainText('Rond à béton 10 mm');
  await expect(rond).toContainText('2 articles');
  await expect(rond).toContainText('▲ +13,5'); // +20 % (1 650 €) et −5 % (585 €), pondérées par la dépense
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"]')).toContainText('sans article interne');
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
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(lignes).toHaveCount(4);
});

// D16 (30/11/2026) : courbe des prix d'un groupe dans Statistiques > Prix et hausses (le même composant que la fenêtre « Groupe » des Articles). Le nom commence par le numéro du point du brief.
test('12 Prix et hausses : une ligne par groupe (article interne) avec « N articles » ; un article sans groupe garde sa ligne ; colonnes Article interne, Dépense, Var.', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const tableau = panneau(page, 'prix').locator('[data-role="articles"]');
  await expect(tableau.locator('thead th > button:not(.bouton-info)')).toHaveText(['Article interne', 'Dépense ▼', 'Moins cher', 'Plus cher', 'Écart', 'Var.', 'État']); // A87 : trois colonnes de plus ; R2 (03/12/2026) : « État »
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
  await expect(detail.locator('.ta-prix-panneau-titre')).toHaveText('Rond à béton 10 mm · 2 articles fournisseurs');
  await expect(detail.locator('[data-role="lettre"]')).toHaveText(['A', 'B']);
  await expect(detail.locator('.ta-prix-carte').nth(0)).toContainText('Aciers Essai SAS');
  await expect(detail.locator('.ta-prix-carte').nth(0)).toContainText('Réf. RB10');
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="chiffres"]')).toContainText('Dépense1 650 €');
  // Premier, Dernier et Variation = ceux de la courbe, en unité de référence (5 € la barre × 0,62 = 3,10 €/kg), comme la note du 100.
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="premier"]')).toContainText('3,10 € / kg');
  await expect(detail.locator('.ta-prix-carte').nth(0).locator('[data-role="dernier"]')).toContainText('3,72 € / kg');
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
  await expect(panneau(page, 'prix').locator('[data-role="resume"]')).toHaveText('4 lignes sur la sélection (articles internes et articles fournisseurs sans article interne), dont 2 en hausse.');
  await expect(panneau(page, 'prix').locator('tr[data-groupe="art:art-beton"] .ta-prix-designation .ta-prix-date')).toHaveText(/^sans article interne · \S/);
  await expect(panneau(page, 'prix').locator('.bulle-info').first()).toContainText('Dans le détail, les prix des cartes et la courbe portent sur les 12 derniers mois (la période de l’espace).') // plan C8 : base encore en 043 = 12 mois;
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
  expect(texte.trim().split('\r\n')).toHaveLength(6); // 5 articles (les deux articles de l’article interne « Rond à béton 10 mm » ont chacun leur ligne)
  expect(texte).toContain('Rond béton 10 (barre 12 m)');
  await panneau(page, 'prix').locator('[data-role="hausses"]').click();
  [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter"]').click()]);
  texte = await readFile(await telechargement.path(), 'utf8');
  expect(texte.trim().split('\r\n')).toHaveLength(3); // « hausses seulement » : les 2 articles en hausse (le rond chez Aciers, le treillis)
});

// A87 (dessin validé par Jérôme le 30/11/2026) : les pastilles de l'écran Articles, le badge « Peu de données », les colonnes Moins cher / Plus cher / Écart.
const pastille = (page, id) => panneau(page, 'prix').locator(`[data-role="pastilles-prix"] [data-filtre="${id}"]`);
test('A87-1 Prix et hausses : les pastilles d’Articles (À rapprocher, ✦ Suggestions IA à valider, Rapprochés, Poids : Fort ▾, ▲ Hausses seulement), dans cet ordre, avec leur nombre ; « Poids € » part sur A ; un clic allume, un second éteint ; elles se combinent', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'prix');
  const zone = panneau(page, 'prix').locator('[data-role="pastilles-prix"]');
  // 043 : la pastille « À négocier (N) » suit « Hausses seulement » (le jeu a une décision « À négocier » sur le treillis).
  await expect(zone.locator(':scope > .filtre-rapide:not([hidden]), :scope > .poids-euros')).toHaveCount(6);
  await expect(zone.locator('.filtre-rapide:not([hidden])')).toHaveText(['À rapprocher3', 'Suggestions IA à valider1', 'Rapprochés1', '▲Hausses seulement2', 'À négocier1']);
  await expect(pastille(page, 'suggere').locator('svg')).toHaveCount(1); // l'étincelle, comme Articles
  // Relecture Fable 9 : « Poids € » part sur A, comme le dessin et l'écran Articles (le béton et le groupe du rond).
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
  await expect(lignes).toHaveCount(2);
  // La rangée est sous la recherche (dessin : une rangée à elle).
  const r = await panneau(page, 'prix').locator('[data-role="recherche"]').boundingBox(), z = await zone.boundingBox();
  expect(z.y).toBeGreaterThan(r.y + r.height - 1);
  await capturer(page, info, 'A87-1-depart-poids-a');
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids : tous');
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
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
  await expect(lignes).toHaveCount(2);
  await expect(zone.locator('.poids-euros-case[data-classe="A"]')).toContainText('2 articles');
  await capturer(page, info, 'A87-1-pastille-poids-a');
  await page.keyboard.press('Escape');
  await pastille(page, 'hausses').click();
  await expect(pastille(page, 'hausses')).toHaveAttribute('aria-pressed', 'true');
  await expect(lignes).toHaveCount(1); // A et en hausse : l’article interne du rond
  await capturer(page, info, 'A87-1-pastille-hausses');
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(lignes).toHaveCount(4);
  await expect(zone.locator('[data-action="ouvrir-poids"]')).toContainText('Poids : tous');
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
    await expect(pastille(page, id).locator('.filtre-rapide-nombre')).toHaveText('–'); // P5 : le nombre manque, « – » dans le bouton (pas de ⓘ dans un bouton)
    await expect(pastille(page, id).locator('button')).toHaveCount(0);
  }
  // P5, cas 7 tranché par Jérôme : UN seul ⓘ, posé juste après les trois boutons ; sa bulle dit pourquoi les nombres manquent.
  const zone = panneau(page, 'prix').locator('[data-role="pastilles-prix"]');
  await expect(zone.locator('[data-role="info-etats"]')).toHaveCount(1);
  await expect(zone.locator('[data-role="info-etats"] button[data-role="info"]')).toHaveCount(1); // (« Poids € », grisé lui aussi dans ce test, garde son propre ⓘ, plus loin)
  expect(await zone.evaluate((z) => [...z.children].map((e) => e.dataset.filtre ?? e.dataset.role ?? '').slice(0, 4))).toEqual(['a_rapprocher', 'suggere', 'valide', 'info-etats']);
  await zone.locator('[data-role="info-etats"] button[data-role="info"]').click();
  await expect(zone.locator('[data-role="info-etats"] [role="tooltip"]')).toBeVisible();
  await expect(zone.locator('[data-role="info-etats"] [role="tooltip"]')).toHaveText('État des rapprochements indisponible pour l’instant : clique sur « Actualiser ».');
  await capturer(page, info, 'P5-un-seul-info-apres-les-trois-boutons');
  await page.keyboard.press('Escape');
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
  // P4, cas 6 tranché par Jérôme : le badge reste ÉCRIT (pas de « – ») ; un clic sur le badge ouvre sa bulle, sans ouvrir le détail de la ligne.
  const badge = panneau(page, 'prix').locator('tr[data-groupe="art:art-vis"] [data-role="badge-peu"]');
  await expect(badge).toHaveText('Peu de données', { useInnerText: true });
  await expect(badge.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(badge).toHaveAttribute('title', 'Moins de 3 achats par article sur la sélection : la variation est peu fiable.'); // le survol des mots montre encore l'explication
  await expect(badge.locator('[role="tooltip"]')).toBeHidden();
  await badge.click({ position: { x: 12, y: 8 } }); // sur le mot, pas sur le ⓘ
  await expect(badge.locator('[role="tooltip"]')).toBeVisible();
  await expect(badge.locator('[role="tooltip"]')).toHaveText('Moins de 3 achats par article sur la sélection : la variation est peu fiable.');
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toHaveCount(0); // la ligne ne s'est pas ouverte
  await capturer(page, info, 'P4-badge-peu-de-donnees-bulle');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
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
  await expect(rond.locator('.ta-prix-date').first()).toHaveText('2 articles fournisseurs · 2 fournisseurs');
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
  // P1, P2 (règle du 02/12/2026) : « – » suivi du ⓘ, la bulle dit la raison (avant : « — » muet, la raison au survol seulement).
  await attendreManque(vis.locator('[data-role="plus-cher"]'), 'Un seul prix : rien à comparer.');
  await attendreManque(vis.locator('[data-role="ecart"]'), 'Un seul prix : rien à comparer.');
  expect(await panneau(page, 'prix').locator('[data-role="articles"] tbody').evaluate((t) => /[—]/.test(t.innerText))).toBe(false); // plus aucun « — » dans le tableau
  // Le ⓘ d'une case ouvre sa bulle, jamais le détail de la ligne.
  await vis.locator('[data-role="ecart"] button[data-role="info"]').click();
  await expect(vis.locator('[data-role="ecart"] [role="tooltip"]')).toBeVisible();
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toHaveCount(0);
  await capturer(page, info, 'P1-P2-moins-cher-plus-cher-ecart-tiret-info');
  await page.keyboard.press('Escape');
  await panneau(page, 'prix').locator('[data-role="articles"] thead th', { hasText: 'Écart' }).locator('button').click();
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr').first()).toHaveAttribute('data-groupe', 'ref:ref-rond');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A87-3-colonnes-moins-plus-cher-ecart');
  await rond.click(); // la courbe de l’article interne s'ouvre toujours au clic
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toBeVisible();
});

test('P-tri cas 11 : dans Prix et hausses, une case « – ⓘ » reste en bas dans les deux sens du tri (Plus cher, Écart, Var.) ; la recherche ne lit pas le texte des bulles', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const tableau = panneau(page, 'prix').locator('[data-role="articles"]');
  const colonnes = [['Plus cher', 'td[data-role="plus-cher"]'], ['Écart', 'td[data-role="ecart"]'], ['Var.', 'td[data-libelle="Var."]']];
  for (const [titre, cellule] of colonnes) {
    const sens = [];
    for (let clic = 0; clic < 2; clic += 1) {
      await tableau.locator('thead th', { hasText: titre }).locator('button').click();
      await expect(tableau.locator('thead th', { hasText: titre })).not.toHaveAttribute('aria-sort', sens[0] ?? 'none');
      sens.push(await tableau.locator('thead th', { hasText: titre }).getAttribute('aria-sort'));
      const manques = await tableau.locator('tbody tr').evaluateAll((trs, c) => trs.map((tr) => Boolean(tr.querySelector(`${c} [data-role="donnee-manquante"]`))), cellule);
      expect(manques.length).toBe(4);
      expect(manques.includes(true), titre).toBe(true);
      expect(manques.slice(manques.indexOf(true)).every(Boolean), `${titre} ${sens.at(-1)} : ${manques}`).toBe(true);
    }
    expect([...sens].sort()).toEqual(['ascending', 'descending']);
  }
  const recherche = panneau(page, 'prix').locator('[data-role="recherche"]');
  for (const mots of ['rien à comparer', 'non calculable', 'peu fiable']) {
    await recherche.fill(mots);
    await expect(panneau(page, 'prix').locator('[data-role="tuile-vide"]')).toHaveText('Aucun article avec ces filtres.');
  }
  await recherche.fill('vis inox');
  await expect(tableau.locator('tbody tr')).toHaveCount(1);
});

test('A87-4 Prix et hausses : « Poids € » en erreur : grisé avec sa raison et « Réessayer » ; après « Réessayer », il part sur A', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue du poids répond 500 exprès' });
  await poserBase(page, { pannePoids: true });
  await ouvrir(page);
  await aller(page, 'prix');
  const lignes = panneau(page, 'prix').locator('[data-role="articles"] tbody tr');
  const bouton = panneau(page, 'prix').locator('[data-action="ouvrir-poids"]');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');
  await expect(bouton).toHaveAttribute('aria-label', /Poids indisponible pour l’instant/);
  await expect(lignes).toHaveCount(4); // le reste de l'écran marche, aucun filtre de poids
  const reessayer = panneau(page, 'prix').locator('[data-action="poids-reessayer"]');
  await expect(reessayer).toBeVisible();
  await capturer(page, info, 'A87-4-poids-erreur');
  await page.evaluate(() => { window.__mode = {}; });
  await reessayer.click();
  await expect(bouton).toContainText('Poids : Fort');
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
  await expect(achats.locator('thead th')).toHaveText(['Art.', 'Date', 'Agence', 'Quantité', 'Prix', 'Chantier', 'Facture']); // plan C8 : une seule colonne de prix quand aucun achat n'est converti
  await expect(achats.locator('tbody tr')).toHaveCount(3);
  await expect(achats).toContainText('Agence Nord (Ville-A)'); await expect(achats).toContainText('Agence Sud (Ville-B)');
  await capturer(page, info, '14-stats-une-courbe-sans-agences');
});

test('T6 Lignes et articles : six présentations (par article de référence d\'abord), le total de la sélection, la recherche, le graphique et le tableau de chaque présentation', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await aller(page, 'lignes');
  await expect(page.locator('.ta-lignes-vues .ta-fb-bouton')).toHaveText(['Par article interne', 'Par article fournisseur', 'Par chantier', 'Par fournisseur', 'Par mois', 'Lignes']);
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
  // B6 (règle du 02/12/2026) : le fournisseur sans facture acceptée garde sa ligne ; « Dernière facture » montre « – » suivi du ⓘ, la bulle dit pourquoi ; plus aucun « — ».
  const sansFacture = lignes.filter({ has: page.locator('td[data-libelle="Dernière facture"] [data-role="donnee-manquante"]') });
  await expect(sansFacture).toHaveCount(1);
  await expect(sansFacture.locator('td[data-libelle="Dernière facture"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(sansFacture.locator('td[data-libelle="Dernière facture"] [role="tooltip"]')).toHaveText('Pas de dernière facture : aucune facture acceptée sur la sélection.');
  expect(await panneau(page, 'fournisseurs').locator('[data-role="fournisseurs"] tbody').evaluate((t) => t.innerText.includes('—'))).toBe(false);
  // Le ⓘ ouvre sa bulle, jamais le détail de la ligne.
  await sansFacture.locator('td[data-libelle="Dernière facture"] button[data-role="info"]').click();
  await expect(sansFacture.locator('td[data-libelle="Dernière facture"] [role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-role="detail-fournisseur"]')).toHaveCount(0);
  await capturer(page, info, 'T7-fournisseurs');
  await page.keyboard.press('Escape');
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
  // B5 (règle du 02/12/2026) : une tuile sans chiffre montre « – » suivi du ⓘ ; la bulle dit pourquoi. La tuile vide d'un bloc (« Pas encore de données. ») ne change pas.
  const tuile = panneau(page, 'dirigeant').locator('[data-role="chiffre"]').first();
  await expect(tuile.locator('[data-role="chiffre-manquant"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(tuile.locator('[data-role="chiffre-manquant"] [role="tooltip"]')).toHaveText('Pas de chiffre sur cette période.');
  expect(await panneau(page, 'dirigeant').evaluate((e) => [...e.querySelectorAll('[data-role="chiffre"]')].some((t) => t.innerText.includes('—')))).toBe(false);
  await tuile.locator('[data-role="chiffre-manquant"] button[data-role="info"]').hover();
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
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort'); // A87 : le poids se lit après les prix, puis part sur A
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

// ---- 043 (idée 13, proposition A) : décider d'une hausse depuis la carte d'un article. Données : tests/fixtures/achats/tableauachats.js (Rond : en hausse sans décision ;
// Treillis : « À négocier » décidé par une autre personne ; Béton : en baisse). La personne connectée est gestion@exemple.fr (badge simulé).
const carteArticle = (page, id) => panneau(page, 'prix').locator(`.ta-prix-carte[data-article="${id}"]`);
const zoneHausse = (page, id) => carteArticle(page, id).locator('[data-role="hausse"]');
const ouvrirGroupe = async (page, cle) => { await panneau(page, 'prix').locator(`tr[data-groupe="${cle}"]`).click(); await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toBeVisible(); };
const jjmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

test('H-1 Prix et hausses : un article en hausse sans décision a deux boutons (C8-14) ; une décision d\'une autre personne est une pastille « par Achats » ; en baisse : rien ; la pastille « À négocier » filtre', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await ouvrirGroupe(page, 'ref:ref-rond');
  await expect(zoneHausse(page, 'art-rond').locator('[data-action="decider-hausse"]')).toHaveText(['À négocier', 'Accepter la hausse du prix']); // C8-14 : « Changer de fournisseur » retiré à la demande de Jérôme
  await expect(zoneHausse(page, 'art-rond-negoce')).toHaveAttribute('data-etat', 'sans_achat'); // 060 : sans ligne dans la vue (aucun achat) : la zone reste, bouton grisé et « – ⓘ » (test 6)
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'H-1-deux-boutons');
  await ouvrirGroupe(page, 'art:art-treillis');
  const pastille = zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]');
  await expect(pastille).toHaveText(`À négocier · par Achats le ${jjmm(jour(-2))}`);
  await expect(pastille).toHaveClass(/ta-hausse-negocier/);
  // 07/12/2026 : sur un article « À négocier », la rangée reste : « Accepter » et « À négocier » (grisé), avec le lien « Voir la négociation → » (lot 2 de SIMPLIF-FICHE : plus de « Contacter le fournisseur » sur la carte).
  await expect(zoneHausse(page, 'art-treillis').locator('button[data-decision="a_negocier"]')).toBeDisabled();
  await expect(zoneHausse(page, 'art-treillis').locator('[data-role="voir-negociation"]')).toBeVisible();
  await expect(zoneHausse(page, 'art-treillis').locator('[data-action="contacter-groupe"]')).toHaveCount(0);
  await capturer(page, info, 'H-1-decision-autre-personne');
  await ouvrirGroupe(page, 'art:art-beton');
  await expect(zoneHausse(page, 'art-beton')).toHaveAttribute('data-etat', 'negocier_seul'); // 060 : la base dit « pas en hausse » : « À négocier » seul, sans « Accepter la hausse du prix » (test 2)
  const puce = page.locator('[data-role="a-negocier"]');
  await expect(puce).toHaveText('À négocier1');
  await puce.click();
  await expect(puce).toHaveAttribute('aria-pressed', 'true');
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(1);
  await capturer(page, info, 'H-1-puce-a-negocier');
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(4);
});

// ---- 060 (« À négocier » sur TOUT article, décision ferme de Jérôme du 06/12/2026) : le numéro de chaque test est celui du point du brief (2 la carte, 6 la donnée manquante).
// Captures de la carte seule (rognée) : tests/e2e/captures/tableauachats/NT-*.png (non commitées).
const capturerCarte = async (page, info, id, nom) => {
  await page.waitForTimeout(500);
  await carteArticle(page, id).screenshot({ path: `${DOSSIER}NT-${nom}-${info.project.name}.png`, animations: 'disabled' });
};

test('2 Prix et hausses : (39-2, 39-3) un article en baisse a le bouton « À négocier » seul, sans phrase grise ; « Accepter la hausse du prix » n\'y est pas ; un clic décide par la porte', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await ouvrirGroupe(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await expect(zone).toHaveAttribute('data-etat', 'negocier_seul');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveText(['À négocier']);
  await expect(zone.locator('[data-decision="acceptee"]')).toHaveCount(0); // « Accepter la hausse du prix » reste réservé aux hausses
  await expect(zone.locator('[data-role="hausse-avertissement"]')).toHaveCount(0); // 39-3 (20/12/2026) : plus de phrase grise sous « À négocier »
  await expect(zone).not.toContainText('classé en hausse');
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeEnabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await sombre(page);
  await capturerCarte(page, info, 'art-beton', '2-baisse-bouton-seul-sombre');
  await clair(page);
  await capturerCarte(page, info, 'art-beton', '2-baisse-bouton-seul-clair');
  await sombre(page);
  await zone.locator('[data-decision="a_negocier"]').click();
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveText(`À négocier · par toi le ${jjmm(jour(0))}`);
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveClass(/ta-hausse-negocier/);
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toHaveLength(1);
  expect(actions[0].action).toBe('decider_hausse');
  expect(actions[0].corps).toEqual({ article_fournisseur_id: 'art-beton', decision: 'a_negocier', date_prix_dernier: jour(-40), prix_dernier: 100 });
  await expect(page.locator('[data-role="a-negocier"]')).toHaveText('À négocier2'); // le compteur suit : l'article en baisse compte comme les autres
  await capturerCarte(page, info, 'art-beton', '2-baisse-apres-clic');
  // « changer » rouvre le bouton seul, marqué comme choisi.
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-decision="a_negocier"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(zone.locator('[data-decision]')).toHaveCount(1);
});

test('2 Prix et hausses : un article en hausse garde ses deux boutons (rien de perdu) ; un refus de la base sur un article en baisse s\'affiche et rend le bouton', async ({ page }) => {
  await poserBase(page, { refusHausse: { code: 'prix_change', message: 'Le prix a changé depuis l’affichage : relis-le.' } });
  await ouvrir(page);
  await allerPrixTout(page);
  await ouvrirGroupe(page, 'ref:ref-rond');
  await expect(zoneHausse(page, 'art-rond').locator('[data-action="decider-hausse"]')).toHaveText(['À négocier', 'Accepter la hausse du prix']);
  await ouvrirGroupe(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await zone.locator('[data-decision="a_negocier"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Le prix a changé depuis l’affichage : relis-le.' })).toBeVisible();
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeEnabled();
});

test('6 Prix et hausses : un article sans aucun achat sur la période garde sa zone : bouton « À négocier » grisé, « – ⓘ » et sa bulle (jamais une zone qui disparaît)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await ouvrirGroupe(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond-negoce');
  await expect(zone).toBeVisible();
  await expect(zone).toHaveAttribute('data-etat', 'sans_achat');
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeDisabled();
  expect(Number(await zone.locator('[data-decision="a_negocier"]').evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1); // réellement grisé
  const manque = zone.locator('[data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(1);
  await expect(manque).toHaveText('–', { useInnerText: true });
  await expect(manque.locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Aucun achat de cet article sur la période de l’espace : il n’y a pas de prix à négocier pour l’instant.');
  await expect(zone.locator('[data-decision="acceptee"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect(await page.evaluate(() => window.__actions ?? [])).toHaveLength(0);
  await manque.locator('button[data-role="info"]').click();
  await sombre(page);
  await capturerCarte(page, info, 'art-rond-negoce', '6-sans-achat-sombre');
  await clair(page);
  await capturerCarte(page, info, 'art-rond-negoce', '6-sans-achat-clair');
});

test('2 Prix et hausses : un filtre Chantier empêche aussi de décider sur un article en baisse : « Retire les filtres pour décider », aucun bouton (même règle que les hausses)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  await choisirDansFiltre(page, 'chantier', ['Garage Démo']);
  await ouvrirGroupe(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await expect(zone.locator('[data-role="hausse-filtres"]')).toHaveText('Retire les filtres pour décider');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0);
});

test('H-2 Prix et hausses : un clic décide par la porte (ce que la personne a vu, jamais son identité) ; pastille « par toi » de la bonne couleur ; « changer » rouvre les boutons', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await ouvrirGroupe(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond');
  await zone.locator('[data-decision="acceptee"]').click();
  const pastille = zone.locator('[data-role="hausse-pastille"]');
  await expect(pastille).toHaveText(`✓ Hausse acceptée · par toi le ${jjmm(jour(0))}`);
  await expect(pastille).toHaveClass(/ta-hausse-acceptee/);
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toHaveLength(1);
  expect(actions[0].action).toBe('decider_hausse');
  expect(actions[0].corps).toEqual({ article_fournisseur_id: 'art-rond', decision: 'acceptee', date_prix_dernier: jour(-20), prix_dernier: 3.72 });
  expect(actions[0].autorisation).toBe('Bearer jeton-fictif');
  await capturer(page, info, 'H-2-pastille-acceptee');
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-decision="acceptee"]')).toHaveAttribute('aria-pressed', 'true');
  await zone.locator('[data-decision="a_negocier"]').click();
  await expect(pastille).toHaveClass(/ta-hausse-negocier/);
  await expect(page.locator('[data-role="a-negocier"]')).toHaveText('À négocier2'); // le compteur suit sans relire la base
  await capturer(page, info, 'H-2-pastille-negocier');
  expect((await page.evaluate(() => window.__actions)).map((a) => a.corps.decision)).toEqual(['acceptee', 'a_negocier']);
});

test('H-3 Prix et hausses : le prix a remonté depuis la décision : la phrase au-dessus des boutons', async ({ page }, info) => {
  const { v_hausses_etat: lignes } = jeuTableauAchats(jour);
  const rond = { ...lignes[0], decision_id: 'dec-vieille', decision: 'acceptee', prix_decision: 3.41, date_prix_decision: jour(-150), reference_decision: 'ref-rond', coefficient_decision: 0.62, decide_par: 'gestion@exemple.fr', decide_le: `${jour(-140)}T09:00:00Z`, a_traiter: true };
  await poserBase(page, { hausses: [rond, ...lignes.slice(1)] });
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await ouvrirGroupe(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond');
  await expect(zone.locator('[data-role="hausse-phrase"]')).toHaveText(new RegExp(`^Le dernier prix \\(3,72\\s€ / kg\\) dépasse le prix de référence du ${jjmm(jour(-140))} \\(3,41\\s€\\)$`));
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(2);
  await capturer(page, info, 'H-3-prix-a-remonte');
});

test('H-4 Prix et hausses : un filtre Chantier ou une autre période : « Retire les filtres pour décider », aucun bouton', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await choisirDansFiltre(page, 'chantier', ['Garage Démo']);
  await ouvrirGroupe(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond');
  await expect(zone.locator('[data-role="hausse-filtres"]')).toHaveText('Retire les filtres pour décider');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'H-4-retire-les-filtres');
});

test('H-6 Prix et hausses : un achat entre le début de la Période « 12 mois glissants » et le même jour il y a un an compte dans la carte comme dans la base : mêmes deux bouts, les boutons', async ({ page }, info) => {
  const jeu = jeuTableauAchats(jour);
  const modele = jeu.v_td_prix_lignes.find((l) => l.article_fournisseur_id === 'art-rond');
  // jour(-365) : toujours dans la fenêtre de la base (même jour il y a un an → aujourd'hui), toujours avant le 1er du mois il y a 11 mois (début de la Période).
  const bande = { ...modele, ligne_id: 'li-bande', facture_id: 'fa-bande', numero: 'F-BANDE', date_prix: jour(-365), montant_ht: 450, prix_net: 4.5, prix_unite_reference: 4.5 * 0.62 };
  const rond = { ...jeu.v_hausses_etat[0], nb_dates: 4, date_premier: jour(-365), prix_premier: 4.5 * 0.62, variation_pct: 33.33 };
  await poserBase(page, { lignesEnPlus: [bande], hausses: [rond, ...jeu.v_hausses_etat.slice(1)] });
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await ouvrirGroupe(page, 'ref:ref-rond');
  const carteRond = carteArticle(page, 'art-rond');
  const jjmmaaaa = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  await expect(carteRond.locator('[data-role="date-premier"]')).toHaveText(`le ${jjmmaaaa(jour(-365))}`); // le premier prix de la carte = celui de la base
  await expect(zoneHausse(page, 'art-rond').locator('[data-action="decider-hausse"]')).toHaveCount(2);
  // Le détail des achats suit toujours la Période : l'achat de la bande n'y est pas.
  await expect(panneau(page, 'prix').locator('[data-role="achats-article"] tbody tr').filter({ hasText: jjmmaaaa(jour(-365)) })).toHaveCount(0);
  await capturer(page, info, 'H-6-fenetre-de-la-base');
});

test('H-5 Prix et hausses : un refus de la porte s\'affiche et rend les boutons ; sans la vue (043 pas installée) l\'onglet marche sans boutons ; l\'export des décisions garde ses en-têtes', async ({ page }, info) => {
  await poserBase(page, { refusHausse: { code: 'prix_change', message: 'Le prix a changé depuis l’affichage : relis-le.' } });
  await ouvrir(page);
  await allerPrixTout(page); // A87 : « Poids € » part sur A ; le treillis (C) n'est visible qu'avec « Voir toutes les lignes »
  await ouvrirGroupe(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond');
  const lecturesAvant = (await requetes(page)).filter((r) => r.chemin === '/rest/v1/v_hausses_etat').length;
  await zone.locator('[data-decision="a_negocier"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Le prix a changé depuis l’affichage : relis-le.' })).toBeVisible();
  // « le prix a changé » : l'onglet relit les prix pour que la carte soit à jour (le groupe ouvert le reste).
  await expect.poll(async () => (await requetes(page)).filter((r) => r.chemin === '/rest/v1/v_hausses_etat').length).toBeGreaterThan(lecturesAvant);
  await attendreCalme(page);
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toBeVisible();
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeEnabled();
  await expect(zone.locator('[data-decision="a_negocier"]')).toHaveText('À négocier');
  await capturer(page, info, 'H-5-refus');
  await page.evaluate(() => { window.__mode = { sansHausses: true }; });
  await page.locator('[data-action="actualiser"]').click();
  await attendreCalme(page);
  await expect(panneau(page, 'prix').locator('[data-role="detail-groupe"]')).toBeVisible(); // l’article interne ouvert le reste après « Actualiser »
  await expect(panneau(page, 'prix').locator('.ta-prix-carte')).toHaveCount(2);
  await expect(panneau(page, 'prix').locator('[data-role="hausse"]')).toHaveCount(0);
  await expect(page.locator('[data-role="a-negocier"]')).toBeHidden();
  await capturer(page, info, 'H-5-sans-la-vue');
  await page.evaluate(() => { window.__mode = {}; window.location.hash = '#/reglages'; }); // déjà connecté : on change de page sans recharger
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click();
  await expect(page.locator('#reglages-export-decisions-hausses')).toBeVisible();
  const exporter = async () => {
    const [t] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-decisions-hausses"]').click()]);
    expect(t.suggestedFilename()).toMatch(/^tableau-achats-decisions-hausses-\d{4}-\d{2}-\d{2}\.csv$/);
    return (await readFile(await t.path(), 'utf8')).trim().split('\r\n');
  };
  const toutes = await exporter(); // tout l'historique, la décision remplacée comprise
  expect(toutes[0]).toContain('Décidé le;Fournisseur');
  expect(toutes).toHaveLength(3);
  expect(toutes.join('\n')).toContain('À négocier');
  expect(toutes.join('\n')).toContain('Hausse acceptée');
  expect(toutes.join('\n')).not.toContain('@'); // jamais d'adresse e-mail : la personne s'écrit par son prénom
  await page.evaluate(() => { window.__mode.sansHausses = true; });
  expect(await exporter()).toHaveLength(1); // vue absente (043 pas installée) : en-têtes seuls, jamais d'erreur
  await capturer(page, info, 'H-5-export-decisions');
});

// Plan C8 (migration 044, dessin validé par Jérôme le 30/11/2026) : la période de l'espace (24 mois), les chiffres des cartes lus dans la base, la pastille « À décider »,
// la phrase du surcoût, le ⓘ de la courbe, la colonne de prix, le bouton jaune, les ronds et le filtre « 24 mois glissants ». Un test par point (le nom commence par C8-N).
// L'espace est réglé sur 24 mois ; le rond (A, Aciers) est en hausse et plus cher que le rond du Négoce (B) ; le Négoce, le moins cher, n'a pas de phrase.
const dateFr = (d) => { const [a, m, j] = d.split('-'); return `${j}/${m}/${a}`; };
/** Texte d'un élément, espaces (insécables comprises) ramenées à une seule. */
const texteDe = async (loc) => (await loc.evaluate((x) => { const c = x.cloneNode(true); c.querySelectorAll('.bulle-info').forEach((e) => e.remove()); return c.textContent; })).replace(/[\s\u00a0\u202f]+/g, ' ').trim();
// N3-B (règle de Jérôme du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase ni de tiret seul dans la case).
/** La zone contient `nombre` « – ⓘ » ; chacun montre « – » (seul texte visible) et sa bulle dit `bulle`. */
async function attendreManque(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
const C8 = () => ({
  periode: 24,
  cartes: [
    { article_fournisseur_id: 'art-rond', periode_mois: 24, prix_dernier: 3.72, date_dernier: jour(-20), montant_periode: 2480, nb_achats_periode: 5, article_moins_cher_id: 'art-rond-negoce',
      fournisseur_moins_cher: 'Négoce Imaginaire', prix_moins_cher: 3.534, date_moins_cher: jour(-45), ecart_moins_cher_pct: 5.26, surcout_an: 84.6 },
    { article_fournisseur_id: 'art-rond-negoce', periode_mois: 24, prix_dernier: 3.534, date_dernier: jour(-10), montant_periode: 585, nb_achats_periode: 2, article_moins_cher_id: null,
      fournisseur_moins_cher: null, prix_moins_cher: null, date_moins_cher: null, ecart_moins_cher_pct: null, surcout_an: null },
  ],
  aTraiter: [{ article_fournisseur_id: 'art-rond' }],
});
// Un achat du rond d'il y a 500 jours : hors des 12 mois, dans les 24.
const ACHAT_ANCIEN = () => [{ ...jeuTableauAchats(jour).v_td_prix_lignes[0], ligne_id: 'li-ancien', facture_id: 'fa-ancien', numero: 'F-ANCIEN', date_prix: jour(-500), montant_ht: 450, prix_net: 4.5, prix_unite_reference: 4.5 * 0.62 }];
async function choisirPeriode(page, libelle) {
  await filtre(page, 'periode').locator('.ta-fb-bouton').first().click();
  await page.locator('.ta-fb-menu').getByRole('button', { name: libelle, exact: true }).click();
  await expect(filtre(page, 'periode')).toContainText(libelle);
}
const carteDe = (page, id) => panneau(page, 'prix').locator(`[data-role="detail-groupe"] .ta-prix-carte[data-article="${id}"]`);
async function ouvrirRond(page) {
  await allerPrixTout(page);
  await panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]').click();
  await graphiquesPrets(page);
}
const optionsCourbePrix = (page) => page.evaluate(async () => {
  const e = await import('/assets/vendor/echarts/echarts.esm.min.js');
  const o = e.getInstanceByDom(document.querySelector('[data-role="detail-groupe"] [data-role="graphique"]')).getOption();
  return o.series.filter((x) => x.name !== '100 %').map((x) => ({ nom: x.name, tailles: x.data.map((d) => d.symbolSize), ronds: x.data.every((d) => d.symbol === 'circle') }));
});

test('C8-10 période de 24 mois : le filtre Période part sur « 24 mois glissants » dans TOUS les onglets (Prix et hausses, Pilotage, Liste…)', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await aller(page, 'prix');
  await expect(filtre(page, 'periode')).toContainText('24 mois glissants');
  await filtre(page, 'periode').locator('.ta-fb-bouton').first().click();
  await expect(page.locator('.ta-fb-menu')).toContainText('24 mois glissants');
  await expect(page.locator('.ta-fb-menu')).toContainText('12 mois glissants');
  await capturer(page, info, 'C8-10-filtre-24-mois');
  await page.keyboard.press('Escape');
  await aller(page, 'pilotage');
  await expect(filtre(page, 'periode')).toContainText('24 mois glissants'); // décision de Jérôme (30/11/2026) : le même défaut dans tous les onglets
  await expect(page.locator('[data-action="reinitialiser"], .ta-fb-reinit')).toHaveCount(0); // au défaut : pas de « Réinitialiser »
  await aller(page, 'liste');
  await expect(filtre(page, 'periode')).toContainText('24 mois glissants');
  await capturer(page, info, 'C8-10-liste-24-mois');
});

test('C8-1 C8-9 la courbe porte sur 24 mois (l\'achat d\'il y a 500 jours y est), son titre le dit ; un rond sur chaque achat, le premier plus gros', async ({ page }, info) => {
  await poserBase(page, { c8: C8(), lignesEnPlus: ACHAT_ANCIEN() });
  await ouvrir(page);
  await ouvrirRond(page);
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  await expect(detail.locator('[data-role="titre-courbe"]')).toContainText('Prix sur 24 mois, base 100');
  const series = await optionsCourbePrix(page);
  expect(series.find((x) => x.nom === 'A').tailles).toEqual([8, 6, 6, 6]); // 4 achats du rond A sur 24 mois (3 + celui d'il y a 500 jours)
  for (const x of series) { expect(x.ronds).toBe(true); expect(x.tailles[0]).toBe(8); }
  await capturer(page, info, 'C8-9-courbe-ronds-24-mois');
});

test('C8-2 avec les filtres par défaut, les chiffres des cartes viennent de la base (Dépense et achats de la période) ; une autre Période : le calcul de l\'écran, comme avant', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  await expect(carteDe(page, 'art-rond').locator('[data-role="achats"]')).toHaveText('5 achats');
  await expect(carteDe(page, 'art-rond').locator('[data-role="depense"]')).toContainText(/2\s?480/);
  await capturer(page, info, 'C8-2-cartes-base');
  await choisirPeriode(page, '12 mois glissants');
  if (!(await carteDe(page, 'art-rond').count())) await panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]').click();
  await expect(carteDe(page, 'art-rond').locator('[data-role="achats"]')).toHaveText('3 achats');
});

test('C8-5 la phrase du surcoût sous la carte en hausse : écart, deux prix (date du moins cher : plus d\'un mois), surcoût sur un an ; rien sous le moins cher', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const phrase = carteDe(page, 'art-rond').locator('[data-role="surcout"]');
  await expect(phrase).toBeVisible();
  // C12 (PR 2) : la 1re phrase inchangée, puis les deux montants en puces ; sans la vue 047 (cas C5), le montant d'aujourd'hui et « pas disponible pour l'instant ».
  expect(await texteDe(phrase.locator('.ta-surcout-phrase'))).toBe(`Aujourd’hui 5 % plus cher que B (3,72 € contre 3,53 € le ${dateFr(jour(-45))}).`);
  expect(await texteDe(phrase.locator('[data-role="puce-dernier"]'))).toBe('au dernier prix : ≈ 85 €');
  expect(await texteDe(phrase.locator('[data-role="puce-moyen"]'))).toBe('au prix moyen : –'); // B3 : « – ⓘ », la raison (C5) dans la bulle
  await attendreManque(phrase.locator('[data-role="puce-moyen"]'), 'Pas disponible pour l’instant : le calcul au prix moyen n’a pas pu être lu.');
  await expect(carteDe(page, 'art-rond-negoce').locator('[data-role="surcout"]')).toHaveCount(0);
  await carteDe(page, 'art-rond').scrollIntoViewIfNeeded();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'C8-5-surcout');
});

// P6 (règle du 02/12/2026) : avant, toute la boîte du surcoût disparaissait ; maintenant elle reste et dit « Surcoût sur un an : – ⓘ ».
test('C8-5 cas d\'erreur P6 : v_hausses_cartes en panne : la boîte du surcoût de l\'article en hausse reste, « Surcoût sur un an : – ⓘ » ; les cartes gardent le calcul de l\'écran', async ({ page }, info) => {
  await poserBase(page, { c8: C8(), panneCartes: true });
  await ouvrir(page);
  await ouvrirRond(page);
  const boite = carteDe(page, 'art-rond').locator('[data-role="surcout"]');
  await expect(boite).toHaveCount(1);
  await expect(boite).toHaveAttribute('data-etat', 'non-lu');
  expect(await texteDe(boite)).toBe('Surcoût sur un an : –');
  await attendreManque(boite, 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  await expect(boite.locator('.ta-surcout-phrase')).toHaveCount(0); // pas de phrase inventée sans les chiffres
  await expect(carteDe(page, 'art-rond-negoce').locator('[data-role="surcout"]')).toHaveCount(0); // pas en hausse : pas de boîte, comme avant
  await expect(carteDe(page, 'art-rond').locator('[data-role="achats"]')).toHaveText('3 achats');
  await boite.locator('button[data-role="info"]').hover();
  await carteDe(page, 'art-rond').scrollIntoViewIfNeeded();
  await capturer(page, info, 'P6-surcout-non-lu');
});

test('C8-5 cas d\'erreur P6b : v_hausses_cartes en panne mais la vue de calcul a répondu : la boîte montre les DEUX montants (pas « – ⓘ »), sans la première phrase', async ({ page }, info) => {
  await poserBase(page, { ...modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC() }), panneCartes: true });
  await ouvrir(page);
  await ouvrirBloc(page);
  const boite = boiteBleu(page);
  await expect(boite).not.toHaveAttribute('data-etat', 'non-lu');
  await expect(boite.locator('[data-role="surcout-non-lu"]')).toHaveCount(0);
  await expect(boite.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await expect(boite.locator('.ta-surcout-phrase')).toHaveCount(0); // la phrase « Aujourd’hui N % plus cher que… » a besoin des cartes : pas inventée
  await expect(boite.locator('summary.cs-info')).toHaveCount(1); // le ⓘ « Voir le calcul » est là
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'P6b-cartes-en-panne-calcul-lu');
});

test('C8-4 « À décider 1 » juste après « Hausses seulement » : un clic ne garde que les hausses à décider ; base en 043 : pas de pastille', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await allerPrixTout(page);
  const zone = panneau(page, 'prix').locator('[data-role="pastilles-prix"]');
  await expect(zone.locator('.filtre-rapide:not([hidden])')).toHaveText(['À rapprocher3', 'Suggestions IA à valider1', 'Rapprochés1', '▲Hausses seulement2', 'À décider1', 'À négocier1']);
  await pastille(page, 'a-traiter').click();
  await expect(pastille(page, 'a-traiter')).toHaveAttribute('aria-pressed', 'true');
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(1);
  await expect(panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]')).toBeVisible();
  await capturer(page, info, 'C8-4-a-traiter');
});

test('C8-4 base en 043 (v_hausses_a_traiter absente) : pas de pastille « À décider » du tout, les autres pastilles restent', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await allerPrixTout(page);
  const zone = panneau(page, 'prix').locator('[data-role="pastilles-prix"]');
  await expect(zone.locator('[data-role="a-traiter"]')).toHaveCount(0);
  await expect(zone.locator('.filtre-rapide:not([hidden])')).toHaveText(['À rapprocher3', 'Suggestions IA à valider1', 'Rapprochés1', '▲Hausses seulement2', 'À négocier1']);
});

test('C8-6 le ⓘ à côté du titre de la courbe donne les deux phrases (décocher ; base 100 sur la période) ; elles ne sont plus écrites sous la courbe', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  // C9-6 : une fois la courbe dessinée, la bulle porte aussi la phrase « 100 % = … » (son rôle devient note-100) : on la lit par sa classe.
  await graphiquesPrets(page);
  const info8 = detail.locator('.cg-titre-ligne .bulle-info');
  await expect(info8).toContainText('Ici, décocher cache seulement la courbe.');
  await expect(info8).toContainText('Courbe en base 100 sur les 24 derniers mois');
  await expect(detail.locator('.ta-note')).toHaveCount(0);
  await detail.locator('.cg-titre-ligne [data-role="info"]').click();
  await expect(info8).toBeVisible();
  await capturer(page, info, 'C8-6-info-ouvert');
});

// C9-6 (règle de Jérôme « cohérence entre les écrans ») : comme dans la fenêtre « Groupe » des Articles, la phrase « 100 % = … » est dans le ⓘ du titre de la courbe, plus sous la courbe.
test('C9-6 Prix et hausses : la phrase « 100 % = … » est dans l’icône ⓘ du titre de la courbe, plus écrite sous la courbe (comme la fenêtre « Groupe »)', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const detail = panneau(page, 'prix').locator('[data-role="detail-groupe"]');
  await graphiquesPrets(page);
  await expect(detail.locator('.cg-note')).toHaveCount(0);
  const icone = detail.locator('.cg-titre-ligne [data-role="info"]');
  await expect(icone).toHaveCount(1);
  await expect(icone).toHaveAttribute('aria-label', /100 % = [A-Z] \(.+\), le moins cher des premiers prix : .+ Ici, décocher cache seulement la courbe\./);
  await expect(detail.locator('[data-role="note-100"]')).toContainText('Ici, décocher cache seulement la courbe.');
  await icone.click();
  await expect(detail.locator('[data-role="note-100"]')).toBeVisible();
  await page.waitForTimeout(700);
  await capturer(page, info, 'C9-6-info-100-prix-et-hausses');
});

test('C8-7 détail des achats : deux colonnes de prix quand l\'achat est converti (coefficient ≠ 1), une seule « Prix » sinon (test 14)', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const achats = panneau(page, 'prix').locator('[data-role="achats-article"]');
  await expect(achats.locator('thead th')).toHaveText(['Art.', 'Date', 'Agence', 'Quantité', 'Prix payé', 'Prix au kg', 'Chantier', 'Facture']);
  await achats.scrollIntoViewIfNeeded();
  await capturer(page, info, 'C8-7-deux-prix');
});

test('C8-8 bouton « À négocier » : contour jaune, fond transparent', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const bouton = carteDe(page, 'art-rond').locator('.ta-hausse-bouton-negocier');
  await expect(bouton).toBeVisible();
  const { bord, fond, accent } = await bouton.evaluate((b) => {
    const t = document.createElement('span'); t.style.color = 'var(--accent-trait)'; document.body.append(t); const accent = getComputedStyle(t).color; t.remove();
    const s = getComputedStyle(b); return { bord: s.borderTopColor, fond: s.backgroundColor, accent };
  });
  expect(bord).toBe(accent);
  expect(fond).toBe('rgba(0, 0, 0, 0)');
  await bouton.scrollIntoViewIfNeeded();
  await capturer(page, info, 'C8-8-bouton-jaune');
});

test('C8-13 ouvert depuis le menu « Prix en hausse » : « À décider » allumée ET « Poids : Fort » (le filtre posé par le menu n\'est pas un choix de la personne)', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await connecter(page, undefined, { route: `${ROUTE}/hausses` });
  await expect(onglet(page, 'prix')).toHaveAttribute('aria-pressed', 'true');
  await expect(pastille(page, 'a-traiter')).toHaveAttribute('aria-pressed', 'true');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
  await expect(panneau(page, 'prix').locator('[data-role="articles"] tbody tr')).toHaveCount(1);
  await capturer(page, info, 'C8-13-menu-poids-a');
  // Un clic de la personne sur « À décider » reste son choix : l'éteindre puis la rallumer garde le Poids € choisi.
  await pastille(page, 'a-traiter').click();
  await expect(pastille(page, 'a-traiter')).toHaveAttribute('aria-pressed', 'false');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
});

test('C8-14 « ⇄ Changer de fournisseur » retiré à la demande de Jérôme (on gère des achats, pas des commandes) : deux boutons seulement ; une ancienne décision de ce type se lit toujours', async ({ page }, info) => {
  const { v_hausses_etat: lignes } = jeuTableauAchats(jour);
  const treillis = { ...lignes[1], decision_id: 'dec-ancienne-changer', decision: 'changer_fournisseur', decide_par: 'achats@exemple.test', decide_le: `${jour(-2)}T09:00:00Z` };
  await poserBase(page, { c8: C8(), hausses: [lignes[0], treillis, ...lignes.slice(2)] });
  await ouvrir(page);
  await ouvrirRond(page);
  const zone = carteDe(page, 'art-rond');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveText(['À négocier', 'Accepter la hausse du prix']);
  await expect(zone.locator('[data-decision="changer_fournisseur"]')).toHaveCount(0);
  await expect(panneau(page, 'prix')).not.toContainText('Changer de fournisseur');
  await zone.scrollIntoViewIfNeeded();
  await capturer(page, info, 'C8-14-deux-boutons');
  // Lecture d'une ancienne décision « Changer de fournisseur » (le treillis) : sa pastille la nomme, rien ne casse.
  await panneau(page, 'prix').locator('tr[data-groupe="art:art-treillis"]').click();
  await expect(panneau(page, 'prix').locator('[data-role="hausse-pastille"][data-decision="changer_fournisseur"]')).toContainText('⇄ Changer de fournisseur · par Achats');
});

test('C8-15 les prix des écrans Achats s\'écrivent avec 2 décimales (décision de Jérôme du 30/11/2026) : « 3,53 € », jamais « 3,534 € »', async ({ page }, info) => {
  await poserBase(page, { c8: C8() });
  await ouvrir(page);
  await ouvrirRond(page);
  const ligneRond = panneau(page, 'prix').locator('tr[data-groupe="ref:ref-rond"]');
  await expect(ligneRond).toContainText(/3,53\s€\s\/\skg/);
  await expect(panneau(page, 'prix')).not.toContainText('3,534');
  await expect(carteDe(page, 'art-rond-negoce').locator('[data-role="dernier"]')).toContainText(/3,53\s€/);
  await ligneRond.scrollIntoViewIfNeeded();
  await capturer(page, info, 'C8-15-prix-2-decimales');
});

// C12 (PR 2, dessin validé par Jérôme le 01/12/2026, diapos 1 et 2, verif2.png) : le surcoût sur un an en DEUX montants sous la carte, la bulle ⓘ, « Voir les achats »
// et l'export. Exemple des dessins (règle des 100 €), groupe « Bloc béton 20 » sur 9 mois : Fournisseur Bleu 150 u. à 100 € (15 000 €), Fournisseur Vert 80 u. à 95 €
// puis 20 u. à 90 € au dernier achat (9 400 €, prix moyen 94 €), Fournisseur Rouge 90 u. à 97 € (8 730 €). Lettres par poids (Q10) : A = Bleu, B = Vert, C = Rouge.
// Bleu est mis EN HAUSSE dans la base simulée (premier prix 95 €, dernier 100 €) : sinon sa carte n'aurait pas de boîte (condition d'aujourd'hui, inchangée).
// Les chantiers des lignes servent à CS-20 : avec le filtre « Garage Démo », Vert dépense plus que Bleu, et la lettre de Bleu ne bouge pas.
const BLOC = { ref: 'ref-bloc', nom: 'Bloc béton 20', bleu: 'art-bloc-bleu', vert: 'art-bloc-vert', rouge: 'art-bloc-rouge' };
const FOURN_BLOC = { [BLOC.bleu]: 'Fournisseur Bleu', [BLOC.vert]: 'Fournisseur Vert', [BLOC.rouge]: 'Fournisseur Rouge' };
const LIGNES_BLOC = () => {
  const modele = jeuTableauAchats(jour).v_td_prix_lignes[0];
  const garage = { chantier_id: 'c-garage', chantier: 'Garage Démo' }, maison = { chantier_id: 'c-maison', chantier: 'Maison Essai' };
  const l = (id, art, d, q, prix, ch) => ({ ...modele, ligne_id: `li-${id}`, facture_id: `fa-${id}`, numero: `F-${id}`, date_prix: jour(-d), fournisseur: FOURN_BLOC[art], article_fournisseur_id: art,
    reference_fournisseur: id.toUpperCase(), designation: `Bloc béton 20 (${FOURN_BLOC[art]})`, unite: 'u', unite_normalisee: 'u', quantite: q, montant_ht: q * prix, prix_net: prix,
    article_reference_id: BLOC.ref, libelle_reference: BLOC.nom, unite_reference: 'u', coefficient: 1, prix_unite_reference: prix, rapproche: true, origine_rapprochement: 'valide', ...ch });
  return [
    l('b1', BLOC.bleu, 260, 50, 100, garage), l('b2', BLOC.bleu, 160, 60, 100, maison), l('b3', BLOC.bleu, 20, 40, 100, maison),
    l('v1', BLOC.vert, 270, 40, 95, garage), l('v2', BLOC.vert, 150, 40, 95, garage), l('v3', BLOC.vert, 10, 20, 90, garage),
    l('r1', BLOC.rouge, 200, 45, 97, maison), l('r2', BLOC.rouge, 40, 45, 97, maison),
  ];
};
const FICHES_BLOC = () => [BLOC.bleu, BLOC.vert, BLOC.rouge].map((id) => ({ article_fournisseur_id: id, fournisseur: FOURN_BLOC[id], reference_fournisseur: null, designation: `Bloc béton 20 (${FOURN_BLOC[id]})`,
  unite: 'u', article_reference_id: BLOC.ref, libelle_reference: BLOC.nom, unite_reference: 'u', coefficient: 1, rapproche: true, origine_rapprochement: 'valide' }));
const CARTE_BLOC = (id, x) => ({ article_fournisseur_id: id, periode_mois: 24, prix_dernier: 100, date_dernier: jour(-20), montant_periode: 15000, nb_achats_periode: 3, article_moins_cher_id: BLOC.vert,
  fournisseur_moins_cher: 'Fournisseur Vert', prix_moins_cher: 90, date_moins_cher: jour(-10), ecart_moins_cher_pct: 11.11, surcout_an: 2000, ...x });
const C8_BLOC = () => {
  const c = C8();
  c.cartes.push(CARTE_BLOC(BLOC.bleu, {}),
    CARTE_BLOC(BLOC.vert, { prix_dernier: 90, date_dernier: jour(-10), montant_periode: 9400, article_moins_cher_id: null, fournisseur_moins_cher: null, prix_moins_cher: null, date_moins_cher: null, ecart_moins_cher_pct: null, surcout_an: null }),
    CARTE_BLOC(BLOC.rouge, { prix_dernier: 97, date_dernier: jour(-40), montant_periode: 8730, nb_achats_periode: 2, ecart_moins_cher_pct: 7.78, surcout_an: 840 }));
  return c;
};
// Une ligne de v_hausses_calcul_surcout (047), mêmes colonnes que la base.
const CALCUL_BLOC = (id, x) => ({ article_fournisseur_id: id, article_reference_id: BLOC.ref, fournisseur_id: `f-${id}`, fournisseur: FOURN_BLOC[id], quantite_periode: 150, montant_periode: 15000,
  nb_achats_periode: 3, periode_mois: 24, mois_couverts: 9, article_moins_cher_id: BLOC.vert, fournisseur_moins_cher: 'Fournisseur Vert', prix_dernier: 100, date_dernier: jour(-20), prix_moins_cher: 90,
  date_moins_cher: jour(-10), ecart_unitaire: 10, surcout_periode: 1500, surcout_an: 2000, prix_moyen: 100, article_moins_cher_moyen_id: BLOC.vert, fournisseur_moins_cher_moyen: 'Fournisseur Vert',
  montant_periode_moins_cher_moyen: 9400, quantite_periode_moins_cher_moyen: 100, prix_moyen_moins_cher: 94, ecart_unitaire_moyen: 6, surcout_periode_moyen: 900, surcout_an_moyen: 1200, unite: 'u', ...x });
const CALCULS_BLOC = () => [CALCUL_BLOC(BLOC.bleu, {}),
  CALCUL_BLOC(BLOC.rouge, { quantite_periode: 90, montant_periode: 8730, nb_achats_periode: 2, prix_dernier: 97, ecart_unitaire: 7, surcout_periode: 630, surcout_an: 840, prix_moyen: 97,
    ecart_unitaire_moyen: 3, surcout_periode_moyen: 270, surcout_an_moyen: 360 })];
const DETAIL_BLOC = () => {
  const d = (id, art, jours, q, ea, eb) => ({ article_fournisseur_id: art, article_reference_id: BLOC.ref, fournisseur_id: `f-${art}`, fournisseur: FOURN_BLOC[art], ligne_id: `li-${id}`, facture_id: `fa-${id}`,
    numero: `F-${id}`, date_prix: jour(-jours), quantite: q, montant_ht: q * (art === BLOC.bleu ? 100 : 97), unite: 'u', ecart_unitaire: ea, surcout_ligne: q * ea, ecart_unitaire_moyen: eb,
    surcout_ligne_moyen: eb === null ? null : q * eb, article_moins_cher_id: BLOC.vert, article_moins_cher_moyen_id: BLOC.vert, mois_couverts: 9 });
  return [d('b1', BLOC.bleu, 260, 50, 10, 6), d('b2', BLOC.bleu, 160, 60, 10, 6), d('b3', BLOC.bleu, 20, 40, 10, 6), d('r1', BLOC.rouge, 200, 45, 7, 3), d('r2', BLOC.rouge, 40, 45, 7, 3)];
};
const HAUSSES_BLOC = () => [...jeuTableauAchats(jour).v_hausses_etat,
  haussesLigne({ id: BLOC.bleu, refId: BLOC.ref, coef: 1 }, { nb_dates: 3, date_premier: jour(-260), date_dernier: jour(-20), prix_premier: 95, prix_dernier: 100, variation_pct: 5.26, en_hausse: true, a_traiter: true }),
  haussesLigne({ id: BLOC.vert, refId: BLOC.ref, coef: 1 }, { nb_dates: 3, date_premier: jour(-270), date_dernier: jour(-10), prix_premier: 95, prix_dernier: 90, variation_pct: -5.26, en_hausse: false }),
  haussesLigne({ id: BLOC.rouge, refId: BLOC.ref, coef: 1 }, { nb_dates: 2, date_premier: jour(-200), date_dernier: jour(-40), prix_premier: 97, prix_dernier: 97, variation_pct: 0, en_hausse: false })];
const modesBloc = (calcul = { lignes: CALCULS_BLOC(), detail: DETAIL_BLOC() }) => ({ c8: C8_BLOC(), lignesEnPlus: LIGNES_BLOC(), evolutionEnPlus: FICHES_BLOC(), hausses: HAUSSES_BLOC(), ...(calcul ? { calcul } : {}) });
async function ouvrirBloc(page, { attendreCalcul = true } = {}) {
  await aller(page, 'prix');
  await expect(panneau(page, 'prix').locator('[data-action="ouvrir-poids"]')).toContainText('Poids : Fort');
  await panneau(page, 'prix').locator('[data-action="tout-afficher"]').click();
  await panneau(page, 'prix').locator(`tr[data-groupe="ref:${BLOC.ref}"]`).click();
  await graphiquesPrets(page);
  // Q65 : le calcul 047 arrive après l'affichage ; les tests des deux montants attendent qu'il soit arrivé (plus de « … »).
  if (attendreCalcul) await expect(panneau(page, 'prix').locator('[data-role="deux-montants-lecture"]')).toHaveCount(0);
}
const boiteBleu = (page) => carteDe(page, BLOC.bleu).locator('[data-role="surcout"]');
/** Textes des éléments, sans le ⓘ ni la bulle qu'il ouvre, espaces ramenées à une seule. */
const textes = (loc) => loc.evaluateAll((l) => l.map((x) => { const c = x.cloneNode(true); c.querySelectorAll('.cs-bulle, .cs-info, .bulle-info').forEach((e) => e.remove()); return c.textContent.replace(/[\s  ]+/g, ' ').trim(); }));
const ouvrirBulle = async (page) => { await boiteBleu(page).locator('summary.cs-info').click(); await expect(boiteBleu(page).locator('[data-role="bulle-calcul"]')).toBeVisible(); };
const CAPTURES_C12 = fileURLToPath(new URL('./captures/tableauachats/', import.meta.url));
async function capturerZone(page, info, loc, nom) {
  await loc.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await loc.screenshot({ path: `${CAPTURES_C12}${nom}-${info.project.name}.png`, animations: 'disabled' });
}

test('CS-14 carte de Bleu (A) : « plus cher que B », deux puces ≈ 2 000 € puis ≈ 1 200 € (au prix moyen sur 9 mois), même couleur, un seul ⓘ', async ({ page }, info) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await expect(carteDe(page, BLOC.bleu).locator('[data-role="lettre"]')).toHaveText('A');
  const boite = boiteBleu(page);
  await expect(boite).toBeVisible();
  expect(await texteDe(boite.locator('.ta-surcout-phrase'))).toBe('Aujourd’hui 11 % plus cher que B (100,00 € contre 90,00 €).');
  expect(await texteDe(boite.locator('.cs-montants-titre'))).toBe('Surcoût sur un an au même volume :');
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  const couleurs = await boite.locator('.cs-puce').evaluateAll((l) => l.map((x) => getComputedStyle(x).color));
  expect(couleurs[0]).toBe(couleurs[1]); // les deux puces de la même couleur (orange de la boîte)
  await expect(boite.locator('summary.cs-info')).toHaveCount(1); // un seul ⓘ, en fin de 2e puce
  await expect(boite.locator('[data-role="puce-moyen"] summary.cs-info')).toHaveCount(1);
  await expect(boite.locator('[data-role="bulle-calcul"]')).toBeHidden(); // fermé au départ, fixe (pas de clignotement)
  // Les boutons de décision restent sous la boîte, inchangés.
  expect(await carteDe(page, BLOC.bleu).evaluate((c) => { const b = c.querySelector('[data-role="surcout"]'); const z = c.querySelector('[data-action="decider-hausse"]'); return !!z && !!(b.compareDocumentPosition(z) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'CS-14-carte');
});

test('CS-15 bulle : deux blocs de 3 étapes (diapo 2), phrase grise « a baissé récemment », « Voir les 3 achats → », 2e clic referme', async ({ page }, info) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await ouvrirBulle(page);
  const bulle = boiteBleu(page).locator('[data-role="bulle-calcul"]');
  expect(await texteDe(bulle.locator('.cs-bulle-titre'))).toBe('Comment on arrive à ces deux montants');
  expect(await texteDe(bulle.locator('[data-role="bloc-dernier"] .cs-bloc-titre'))).toBe('Au dernier prix : ≈ 2 000 €');
  expect(await textes(bulle.locator('[data-role="bloc-dernier"] .cs-etape'))).toEqual([
    'Écart : 100 € (dernier prix chez A · Fournisseur Bleu) − 90 € (dernier prix chez B · Fournisseur Vert) = 10 € par unité',
    '150 unités sur 9 mois × 10 € = 1 500 €',
    'Ramené à un an : 1 500 € × 12 ÷ 9 = 2 000 €',
  ]);
  expect(await texteDe(bulle.locator('[data-role="bloc-moyen"] .cs-bloc-titre'))).toBe('Au prix moyen sur 9 mois : ≈ 1 200 €');
  expect(await textes(bulle.locator('[data-role="bloc-moyen"] .cs-etape'))).toEqual([
    'Prix moyen = total payé ÷ quantité. A · Fournisseur Bleu : 15 000 € ÷ 150 = 100 €. B · Fournisseur Vert : 9 400 € ÷ 100 = 94 €',
    'Écart : 100 € − 94 € = 6 € par unité',
    '150 unités × 6 € = 900 €, ramené à un an : 900 € × 12 ÷ 9 = 1 200 €',
  ]);
  expect(await texteDe(bulle.locator('[data-role="phrase-grise"]'))).toBe('Le dernier prix suit la situation d’aujourd’hui ; le prix moyen ne bouge pas à chaque facture. Ici, le moins cher a baissé récemment. 9 mois = depuis le premier achat.');
  expect(await texteDe(bulle.locator('[data-role="voir-achats"] > summary'))).toBe('Voir les 3 achats →');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'CS-15-bulle');
  // Rien n'est lu avant le clic sur « Voir les achats ».
  expect((await requetes(page)).some((r) => r.chemin.endsWith('/v_hausses_surcout_lignes'))).toBe(false);
  await boiteBleu(page).locator('summary.cs-info').click();
  await expect(bulle).toBeHidden();
});

test('CS-16 « Voir les 3 achats » : totaux = Σ des lignes pour les deux montants, « Ramené à un an », unité de la base, lu au clic seulement', async ({ page }, info) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await ouvrirBulle(page);
  await boiteBleu(page).locator('[data-role="voir-achats"] > summary').click();
  const detail = boiteBleu(page).locator('[data-role="detail-calcul"]');
  await expect(detail.locator('[data-role="detail-table"] tbody tr')).toHaveCount(3);
  expect(await texteDe(detail.locator('.cs-detail-titre'))).toBe('Détail du calcul · A · Fournisseur Bleu');
  expect(await textes(detail.locator('thead th'))).toEqual(['Date', 'Qté', 'Surcoût (dernier prix)', 'Surcoût (prix moyen)']);
  expect(await textes(detail.locator('[data-role="surcout-ligne"]'))).toEqual(['500 €', '600 €', '400 €']);
  expect(await textes(detail.locator('[data-role="surcout-ligne-moyen"]'))).toEqual(['300 €', '360 €', '240 €']);
  expect(await textes(detail.locator('tbody td:nth-child(2)'))).toEqual(['50 unités', '60 unités', '40 unités']); // unité de la base « u » : « unités » (Q2)
  expect(await texteDe(detail.locator('[data-role="total-dernier"]'))).toBe('1 500 €'); // 500 + 600 + 400
  expect(await texteDe(detail.locator('[data-role="total-moyen"]'))).toBe('900 €'); // 300 + 360 + 240
  expect(await texteDe(detail.locator('[data-role="an-dernier"]'))).toBe('Ramené à un an (au dernier prix) : 1 500 € × 12 ÷ 9 = ≈ 2 000 €');
  expect(await texteDe(detail.locator('[data-role="an-moyen"]'))).toBe('Ramené à un an (au prix moyen sur 9 mois) : 900 € × 12 ÷ 9 = ≈ 1 200 €');
  const lu = (await requetes(page)).filter((r) => r.chemin.endsWith('/v_hausses_surcout_lignes'));
  expect(lu).toHaveLength(1);
  expect(lu[0].requete.article_fournisseur_id).toBe(`in.("${BLOC.bleu}")`);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'CS-16-detail');
});

test('CS-17 export .csv du détail : colonnes, lignes, totaux et « Ramené à un an » des deux montants', async ({ page }) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await ouvrirBulle(page);
  await boiteBleu(page).locator('[data-role="voir-achats"] > summary').click();
  const bouton = boiteBleu(page).locator('[data-action="exporter-detail-calcul"]');
  await expect(bouton).toHaveText('⬇ Exporter le détail (Excel)');
  const [t] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(t.suggestedFilename()).toMatch(/^calcul-surcout-bloc-beton-20-fournisseur-bleu-\d{4}-\d{2}-\d{2}\.csv$/);
  const lignes = (await readFile(await t.path(), 'utf8')).replace(/^﻿/, '').trim().split('\r\n');
  expect(lignes[0]).toBe('Lettre;Article fournisseur;Fournisseur;Date;Facture;Quantité;Unité;Écart au dernier prix (€);Surcoût au dernier prix (€);Écart au prix moyen (€);Surcoût au prix moyen (€)');
  expect(lignes).toHaveLength(6); // en-têtes, 3 achats, total, ramené à un an
  expect(lignes[1]).toBe(`A;Bloc béton 20 (Fournisseur Bleu);Fournisseur Bleu;${dateFr(jour(-260))};F-b1;50,000;unités;10,0000;500,00;6,0000;300,00`);
  expect(lignes[4]).toBe(';Total sur 9 mois;;;;;;;1500,00;;900,00');
  expect(lignes[5]).toBe(';Ramené à un an (× 12 ÷ 9);;;;;;;2000,00;;1200,00');
});

test('CS-18 cas vide : un article pas en hausse (Vert, le moins cher ; Rouge) : pas de boîte, comme aujourd’hui', async ({ page }) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await expect(boiteBleu(page)).toBeVisible();
  await expect(carteDe(page, BLOC.vert).locator('[data-role="surcout"]')).toHaveCount(0);
  await expect(carteDe(page, BLOC.rouge).locator('[data-role="surcout"]')).toHaveCount(0);
});

test('CS-19 cas d’erreur : lecture des achats en échec → « Les achats n’ont pas pu être lus. » et « Réessayer », qui relit', async ({ page }) => {
  await poserBase(page, modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), panneDetail: true }));
  await ouvrir(page);
  await ouvrirBloc(page);
  await ouvrirBulle(page);
  await boiteBleu(page).locator('[data-role="voir-achats"] > summary').click();
  const erreur = boiteBleu(page).locator('[data-role="detail-erreur"]');
  await expect(erreur).toContainText('Les achats n’ont pas pu être lus.');
  await expect(erreur.locator('[data-action="reessayer-detail"]')).toHaveText('Réessayer');
  await page.evaluate(() => { window.__mode.calcul.panneDetail = false; });
  await erreur.locator('[data-action="reessayer-detail"]').click();
  await expect(boiteBleu(page).locator('[data-role="detail-table"] tbody tr')).toHaveCount(3);
});

test('CS-20 CS-24 la lettre de Bleu (A) et sa couleur ne changent pas avec les filtres Période / Chantier (règle commune des lettres, par poids)', async ({ page }) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  const lettreEtCouleur = () => carteDe(page, BLOC.bleu).evaluate((c) => [c.querySelector('[data-role="lettre"]').textContent, c.querySelector('.cg-pastille').style.background]);
  expect(await lettreEtCouleur()).toEqual(['A', 'var(--attention)']); // A = la plus grosse dépense, couleur du rang 0 (la même que la fenêtre « Groupe »)
  await expect(carteDe(page, BLOC.vert).locator('[data-role="lettre"]')).toHaveText('B');
  await expect(carteDe(page, BLOC.rouge).locator('[data-role="lettre"]')).toHaveText('C');
  await choisirPeriode(page, '12 mois glissants');
  if (!(await carteDe(page, BLOC.bleu).count())) await panneau(page, 'prix').locator(`tr[data-groupe="ref:${BLOC.ref}"]`).click();
  expect(await lettreEtCouleur()).toEqual(['A', 'var(--attention)']);
  // Chantier « Garage Démo » : Vert y dépense 9 400 €, Bleu 5 000 € : la lettre reste celle de la période de l'espace, sur toutes les lignes.
  await choisirDansFiltre(page, 'chantier', ['Garage Démo']);
  if (!(await carteDe(page, BLOC.bleu).count())) await panneau(page, 'prix').locator(`tr[data-groupe="ref:${BLOC.ref}"]`).click();
  await expect(carteDe(page, BLOC.vert)).toBeVisible();
  expect(await lettreEtCouleur()).toEqual(['A', 'var(--attention)']);
  await expect(carteDe(page, BLOC.vert).locator('[data-role="lettre"]')).toHaveText('B');
});

// Un test par cas de donnée manquante (règle de Jérôme du 01/12/2026, brief C12 section 6.6) : la ligne reste et dit pourquoi.
const UN_CALCUL = (x) => ({ lignes: [CALCUL_BLOC(BLOC.bleu, x), CALCULS_BLOC()[1]], detail: DETAIL_BLOC() });
const puces = (page) => textes(boiteBleu(page).locator('.cs-puce'));
test('CS-25-C2 écart au dernier prix arrondi à 0 : « au dernier prix : 0 € (au prix du moins cher) », ⓘ présent ; C6 : le bloc de la bulle garde sa place', async ({ page }) => {
  await poserBase(page, modesBloc(UN_CALCUL({ ecart_unitaire: null, surcout_periode: null, surcout_an: null })));
  await ouvrir(page);
  await ouvrirBloc(page);
  expect(await puces(page)).toEqual(['au dernier prix : 0 € (au prix du moins cher)', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await ouvrirBulle(page);
  const bloc = boiteBleu(page).locator('[data-role="bloc-dernier"]');
  expect(await texteDe(bloc.locator('.cs-bloc-titre'))).toBe('Au dernier prix : 0 € (au prix du moins cher)');
  await expect(bloc.locator('.cs-raison')).toHaveCount(1);
  await expect(bloc.locator('.cs-etape')).toHaveCount(0);
});
test('CS-25-C2b écart réel mais montant arrondi à 0 € : « au dernier prix : moins de 1 € » (jamais « au prix du moins cher » sous « 11 % plus cher »)', async ({ page }) => {
  await poserBase(page, modesBloc(UN_CALCUL({ ecart_unitaire: 0.002, surcout_periode: 0.3, surcout_an: 0.4 })));
  await ouvrir(page);
  await ouvrirBloc(page);
  expect(await texteDe(boiteBleu(page).locator('.ta-surcout-phrase'))).toBe('Aujourd’hui 11 % plus cher que B (100,00 € contre 90,00 €).');
  expect(await puces(page)).toEqual(['au dernier prix : moins de 1 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await ouvrirBulle(page);
  expect(await texteDe(boiteBleu(page).locator('[data-role="bloc-dernier"] .cs-bloc-titre'))).toBe('Au dernier prix : moins de 1 €');
});
test('CS-29 un filtre retire le moins cher de l’écran (Chantier « Maison Essai » : Vert n’y a rien acheté) : « plus cher que B · Fournisseur Vert », comme dans la bulle', async ({ page }) => {
  await poserBase(page, modesBloc());
  await ouvrir(page);
  await ouvrirBloc(page);
  await choisirDansFiltre(page, 'chantier', ['Maison Essai']);
  if (!(await carteDe(page, BLOC.bleu).count())) await panneau(page, 'prix').locator(`tr[data-groupe="ref:${BLOC.ref}"]`).click();
  await expect(boiteBleu(page)).toBeVisible();
  await expect(carteDe(page, BLOC.vert)).toHaveCount(0);
  expect(await texteDe(boiteBleu(page).locator('.ta-surcout-phrase'))).toBe('Aujourd’hui 11 % plus cher que B · Fournisseur Vert (100,00 € contre 90,00 €).');
});
test('CS-26 condition d’affichage élargie (décision de Jérôme du 01/12) : Vert, le moins cher au dernier prix mais plus cher au prix moyen, a sa boîte : « 0 € (le moins cher) » puis « ≈ 130 € », avec le ⓘ ; Rouge (plus cher, pas en hausse) ne change pas', async ({ page }, info) => {
  const vert = CALCUL_BLOC(BLOC.vert, { quantite_periode: 100, montant_periode: 9400, nb_achats_periode: 3, article_moins_cher_id: null, fournisseur_moins_cher: null, prix_dernier: 90,
    prix_moins_cher: null, ecart_unitaire: null, surcout_periode: null, surcout_an: null, prix_moyen: 94, article_moins_cher_moyen_id: BLOC.rouge, fournisseur_moins_cher_moyen: 'Fournisseur Rouge',
    prix_moyen_moins_cher: 93, montant_periode_moins_cher_moyen: 8370, quantite_periode_moins_cher_moyen: 90, ecart_unitaire_moyen: 1, surcout_periode_moyen: 100, surcout_an_moyen: 133.33 });
  await poserBase(page, modesBloc({ lignes: [...CALCULS_BLOC(), vert], detail: DETAIL_BLOC() }));
  await ouvrir(page);
  await ouvrirBloc(page);
  const boite = carteDe(page, BLOC.vert).locator('[data-role="surcout"]');
  await expect(boite).toBeVisible();
  await expect(boite.locator('.ta-surcout-phrase')).toHaveCount(0); // pas en hausse au dernier prix : pas de phrase « plus cher que »
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : 0 € (le moins cher)', 'au prix moyen sur 9 mois : ≈ 130 €']);
  await expect(boite.locator('summary.cs-info')).toHaveCount(1);
  await expect(carteDe(page, BLOC.rouge).locator('[data-role="surcout"]')).toHaveCount(0);
  await capturerZone(page, info, carteDe(page, BLOC.vert), 'CS-26-moyen-seul');
});
test('CS-25-C3 l’article est le moins cher au prix moyen : « au prix moyen sur 9 mois : 0 € (le moins cher) »', async ({ page }) => {
  await poserBase(page, modesBloc(UN_CALCUL({ article_moins_cher_moyen_id: BLOC.bleu, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null, prix_moyen_moins_cher: 100 })));
  await ouvrir(page);
  await ouvrirBloc(page);
  expect(await puces(page)).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : 0 € (le moins cher)']);
});
test('CS-25-C4 prix moyen impossible (quantités manquantes) : la puce reste avec sa raison ; D2 : « — » dans le détail et la raison dans le total', async ({ page }, info) => {
  await poserBase(page, modesBloc({ lignes: [CALCUL_BLOC(BLOC.bleu, { prix_moyen: null, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null }), CALCULS_BLOC()[1]],
    detail: DETAIL_BLOC().map((l) => ({ ...l, ecart_unitaire_moyen: null, surcout_ligne_moyen: null })) }));
  await ouvrir(page);
  await ouvrirBloc(page);
  expect(await puces(page)).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : –']); // B3 : « – ⓘ » dans la puce
  await attendreManque(boiteBleu(page).locator('[data-role="puce-moyen"] .cs-raison-courte'), 'Les quantités achetées manquent : le prix moyen ne peut pas être calculé.');
  await expect(boiteBleu(page).locator('[data-role="puce-moyen"] summary.cs-info')).toHaveCount(1); // le ⓘ « Voir le calcul » reste (la bulle du calcul garde ses étapes et le détail)
  await ouvrirBulle(page);
  await boiteBleu(page).locator('[data-role="voir-achats"] > summary').click();
  const detail = boiteBleu(page).locator('[data-role="detail-calcul"]');
  await expect(detail.locator('[data-role="detail-table"] tbody tr')).toHaveCount(3);
  expect(await textes(detail.locator('[data-role="surcout-ligne-moyen"]'))).toEqual(['—', '—', '—']);
  // Cas 8 tranché par Jérôme : DANS la bulle du calcul, pas de ⓘ ; la raison reste écrite en toutes lettres.
  expect(await texteDe(detail.locator('[data-role="total-moyen"]'))).toBe('pas assez de données pour le calculer (quantités manquantes)');
  await expect(boiteBleu(page).locator('[data-role="bulle-calcul"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'CS-25-C4');
});
for (const [cas, calcul] of [['pas installée (base sans 047)', null], ['en panne', { panne: true }]]) {
  test(`CS-25-C5 la vue de calcul ${cas} : le montant d’aujourd’hui, « au prix moyen : – ⓘ » (bulle : le calcul n’a pas pu être lu, sans jargon), pas de ⓘ « Voir le calcul »`, async ({ page }) => {
    await poserBase(page, modesBloc(calcul));
    await ouvrir(page);
    await ouvrirBloc(page);
    expect(await puces(page)).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen : –']);
    await attendreManque(boiteBleu(page).locator('[data-role="puce-moyen"]'), 'Pas disponible pour l’instant : le calcul au prix moyen n’a pas pu être lu.');
    expect(await boiteBleu(page).evaluate((b) => b.textContent)).not.toMatch(/install|base/i); // ni faux en cas de panne, ni jargon
    await expect(boiteBleu(page).locator('.cs-info')).toHaveCount(0);
  });
}

// Relecture Fable de la PR 892 : le même jeu de données que la fenêtre « Groupe » des Articles (tests/fixtures/achats/lettres-communes.js, test CS-27 de
// achatsarticles.spec.js) : les lettres sont les mêmes dans les deux écrans, par poids et à dépenses égales.
for (const cas of ['poids', 'egalite']) {
  test(`CS-27 lettres communes (${cas}) : Prix et hausses donne les mêmes lettres que la fenêtre « Groupe » sur le même jeu de données`, async ({ page }) => {
    const jeu = lettresCommunes(jour)[cas];
    await poserBase(page, { lignesEnPlus: jeu.lignes, evolutionEnPlus: fichesLettresCommunes() });
    await ouvrir(page);
    await aller(page, 'prix');
    await panneau(page, 'prix').locator('[data-action="tout-afficher"]').click();
    await panneau(page, 'prix').locator('tr[data-groupe="ref:r1"]').click();
    await graphiquesPrets(page);
    const lettres = await panneau(page, 'prix').locator('[data-role="detail-groupe"] .ta-prix-carte').evaluateAll((l) => l.map((x) => `${x.dataset.article}:${x.querySelector('[data-role="lettre"]').textContent}`));
    expect([...lettres].sort((x, y) => x.slice(-1).localeCompare(y.slice(-1)))).toEqual(jeu.attendu);
  });
}

// Q65 (suite de la relecture Fable de la PR 892, décision de Jérôme) : la vue 047 (v_hausses_calcul_surcout, tout l'espace) n'est plus attendue par « Prix et hausses ».
// L'onglet s'affiche d'abord ; la boîte du surcoût dit « Surcoût sur un an : … » pendant la lecture, puis les deux montants arrivent sur place.
test('Q65-1 Prix et hausses s’affiche avant la fin de la lecture du calcul 047, puis les deux montants arrivent', async ({ page }, info) => {
  await poserBase(page, modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), attendre: true }));
  await ouvrir(page);
  await ouvrirBloc(page, { attendreCalcul: false }); // le tableau, l’article interne et sa courbe s'ouvrent alors que la vue 047 n'a pas encore répondu
  const boite = boiteBleu(page);
  await expect(boite).toBeVisible();
  expect(await texteDe(boite.locator('.ta-surcout-phrase'))).toBe('Aujourd’hui 11 % plus cher que B (100,00 € contre 90,00 €).');
  await expect(boite.locator('[data-role="deux-montants-lecture"]')).toHaveText('Surcoût sur un an : …');
  await expect(boite.locator('.cs-puce')).toHaveCount(0);
  // La lecture est bien partie (elle attend) : elle ne bloque rien.
  expect((await requetes(page)).some((r) => r.chemin.endsWith('/v_hausses_calcul_surcout'))).toBe(true);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-1a-lecture-en-cours');
  // La recherche garde son focus quand les montants arrivent (redessin sur place, comme le « Poids € »).
  const recherche = panneau(page, 'prix').locator('[data-role="recherche"]');
  await recherche.focus();
  await page.evaluate(() => window.__libererCalcul());
  await expect(boite.locator('[data-role="deux-montants-lecture"]')).toHaveCount(0);
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await expect(boite.locator('summary.cs-info')).toHaveCount(1);
  await expect(recherche).toBeFocused();
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-1b-montants-arrives');
});

test('Q65-1 cas d’erreur : la vue 047 lente puis en panne : « … » pendant la lecture, puis le repli C5 (pas disponible pour l’instant)', async ({ page }, info) => {
  await poserBase(page, modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), attendre: true, panne: true }));
  await ouvrir(page);
  await ouvrirBloc(page, { attendreCalcul: false });
  const boite = boiteBleu(page);
  await expect(boite.locator('[data-role="deux-montants-lecture"]')).toHaveText('Surcoût sur un an : …');
  await page.evaluate(() => window.__libererCalcul());
  await expect(boite.locator('[data-role="puce-moyen"]')).toBeVisible();
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen : –']);
  await attendreManque(boite.locator('[data-role="puce-moyen"]'), 'Pas disponible pour l’instant : le calcul au prix moyen n’a pas pu être lu.');
  await expect(boite.locator('summary.cs-info')).toHaveCount(0);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-1c-panne-apres-attente');
});

test('Q65-3 décision pendant la lecture du calcul : « À négocier » aboutit, un seul appel, la courbe et son ⓘ ouvert restent quand les montants arrivent', async ({ page }, info) => {
  await poserBase(page, { ...modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), attendre: true }), retarderDecision: true });
  await ouvrir(page);
  await ouvrirBloc(page, { attendreCalcul: false });
  const boite = boiteBleu(page);
  await expect(boite.locator('[data-role="deux-montants-lecture"]')).toBeVisible();
  // La courbe et son ⓘ : marqués pour vérifier qu'ils ne sont pas refaits.
  const courbe = panneau(page, 'prix').locator('[data-role="courbe-groupe"]');
  await courbe.evaluate((c) => { c.dataset.marque = 'avant'; });
  const zone = carteDe(page, BLOC.bleu).locator('[data-role="hausse"]');
  await zone.locator('[data-decision="a_negocier"]').click(); // la décision part et attend sa réponse
  const info1 = courbe.locator('.bouton-info').first();
  await info1.click();
  await expect(info1).toHaveClass(/ouvert/);
  await page.evaluate(() => window.__libererCalcul());
  await expect(boite.locator('.cs-puce')).toHaveCount(2);
  expect(await textes(boite.locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await expect(courbe).toHaveAttribute('data-marque', 'avant'); // la courbe n'a pas été refaite
  await expect(info1).toHaveClass(/ouvert/); // son ⓘ est resté ouvert
  await capturerZone(page, info, panneau(page, 'prix').locator('[data-role="detail-groupe"]'), 'Q65-3a-montants-pendant-decision');
  await page.evaluate(() => window.__libererDecision());
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveClass(/ta-hausse-negocier/);
  const actions = await page.evaluate(() => window.__actions);
  expect(actions.map((a) => [a.action, a.corps.decision])).toEqual([['decider_hausse', 'a_negocier']]);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-3b-decision-aboutie');
});

test('Q65-4 « Actualiser » pendant la lecture du calcul, puis l’actualisation échoue : les montants arrivent quand même (jamais « … » pour toujours)', async ({ page }, info) => {
  await poserBase(page, modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), attendre: true }));
  await ouvrir(page);
  await ouvrirBloc(page, { attendreCalcul: false });
  await expect(boiteBleu(page).locator('[data-role="deux-montants-lecture"]')).toBeVisible();
  await page.evaluate(() => { window.__mode.pannePrix = true; });
  await page.locator('[data-action="actualiser"]').click();
  await expect(page.getByText('L’actualisation a échoué')).toBeVisible();
  await page.evaluate(() => window.__libererCalcul());
  await expect(boiteBleu(page).locator('.cs-puce')).toHaveCount(2);
  expect(await textes(boiteBleu(page).locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-4-actualiser-rate');
});

test('Q65-5 changer d’onglet pendant la lecture du calcul, puis revenir : les deux montants sont là', async ({ page }, info) => {
  await poserBase(page, modesBloc({ lignes: CALCULS_BLOC(), detail: DETAIL_BLOC(), attendre: true }));
  await ouvrir(page);
  await ouvrirBloc(page, { attendreCalcul: false });
  await expect(boiteBleu(page).locator('[data-role="deux-montants-lecture"]')).toBeVisible();
  await aller(page, 'lignes');
  await page.evaluate(() => window.__libererCalcul());
  await aller(page, 'prix');
  await expect(carteDe(page, BLOC.bleu)).toBeVisible(); // l’article interne ouvert le reste
  await expect(boiteBleu(page).locator('.cs-puce')).toHaveCount(2);
  expect(await textes(boiteBleu(page).locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 000 €', 'au prix moyen sur 9 mois : ≈ 1 200 €']);
  await expect(boiteBleu(page).locator('[data-role="deux-montants-lecture"]')).toHaveCount(0);
  await capturerZone(page, info, carteDe(page, BLOC.bleu), 'Q65-5-retour-onglet');
});

// AF2 (103) : le cas 4 (facture acceptée de 100 € HT, chantier A sur toute la facture ; ligne 1 de 60 € partagée A 3 / B 3 / Stock 4 ; ligne 2 de 40 € reprend A) : A 58, B 18, Stock 24.
function tablesAF2() {
  const fa = { facture_id: 'fa-p4', fournisseur: 'Fournisseur A', fournisseur_affiche: 'Fournisseur A', numero: 'F-P4', chantier_id: 'ch-a', chantier: 'Chantier A', sans_chantier: false, client: 'Client A',
    type_document: 'facture', statut: 'acceptee', statut_fr: 'Acceptée', montant_ht: 100, date_ref: jour(-5), mois: `${jour(-5).slice(0, 7)}-01`, created_at: `${jour(-5)}T08:00:00Z`,
    date_decision: `${jour(-5)}T10:00:00Z`, nb_alertes: 0, acceptee_malgre_alerte: false, jours_attente: null, date_future: false, siret_agence: null, archivee_le: null };
  const part = (ou, id, nom, montant) => ({ facture_id: 'fa-p4', ou, chantier_id: id, chantier: nom, sans_chantier: false, client: id ? 'Client A' : null, statut: 'acceptee', mois: fa.mois, date_ref: fa.date_ref,
    montant_ht: montant, affectee: true });
  const ch = (id, nom, accepte) => ({ chantier_id: id, chantier: nom, client: 'Client A', statut: 'en_cours', statut_fr: 'En cours', archive: false, budget_ht: 1000, budget_renseigne: true,
    accepte_ht: accepte, en_attente_ht: 0, reste_ht: 1000 - accepte, pct_budget_consomme: accepte / 10, niveau: 'ok' });
  return { v_td_factures: [fa], v_td_factures_chantiers: [part('chantier', 'ch-a', 'Chantier A', 58), part('chantier', 'ch-b', 'Chantier B', 18), part('stock', null, 'Stock', 24)],
    v_td_chantiers: [ch('ch-a', 'Chantier A', 58), ch('ch-b', 'Chantier B', 18)] };
}
const seriesDepensesChantier = (page) => page.evaluate(async () => {
  const e = await import('/assets/vendor/echarts/echarts.esm.min.js');
  const carteD = [...document.querySelectorAll('.ta-grille[data-onglet="pilotage"] [data-role="graphique-carte"]')].find((x) => x.textContent.includes('Dépenses par mois et par chantier'));
  const o = e.getInstanceByDom(carteD.querySelector('[data-role="graphique"]')).getOption();
  return Object.fromEntries(o.series.map((x) => [x.name, x.data.reduce((t, v) => t + (typeof v === 'object' && v !== null ? v.value : v), 0)]));
});

test('AF2.20 tableau de bord : « Dépenses par mois et par chantier » montre A 58, B 18, Stock 24 ; filtre « Chantier = B » : 18 € et 1 facture', async ({ page }, info) => {
  await poserBase(page, { tables: tablesAF2() });
  await ouvrir(page);
  await aller(page, 'pilotage');
  await expect.poll(() => page.locator('.ta-grille[data-onglet="pilotage"] [data-role="graphique"][data-pret="1"]').count()).toBeGreaterThan(0);
  await expect.poll(() => seriesDepensesChantier(page)).toEqual({ 'Chantier A': 58, Stock: 24, 'Chantier B': 18 });
  await capturer(page, info, 'AF2-20-depenses-mois-chantier');
  await choisirDansFiltre(page, 'chantier', ['Chantier B']);
  await expect.poll(() => seriesDepensesChantier(page)).toEqual({ 'Chantier B': 18 });
  await aller(page, 'liste');
  await expect(filtre(page, 'chantier')).toContainText('Chantier B');
  const lignes = panneau(page, 'liste').locator('tbody tr');
  await expect(lignes).toHaveCount(1);
  await expect(lignes.first()).toContainText(/18,00\s€/);
  const r = (await requetes(page)).filter((x) => x.chemin.endsWith('/v_td_factures_chantiers'));
  expect(r.length).toBeGreaterThan(0);
  for (const x of r) { expect(x.requete.affectee).toBe('eq.true'); expect(x.requete.order).toBeTruthy(); }
});

test('AF2.20 (suite) repli : base sans la nouvelle vue (404) : les chiffres d’avant, sans message d’erreur', async ({ page }) => {
  const t = tablesAF2();
  await poserBase(page, { tables: { v_td_factures: t.v_td_factures, v_td_chantiers: t.v_td_chantiers } });
  await page.addInitScript(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (url, init) => (new URL(url).pathname.endsWith('/v_td_factures_chantiers') ? new Response(JSON.stringify({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }), { status: 404, headers: { 'Content-Type': 'application/json' } }) : f(url, init)); });
  await ouvrir(page);
  await aller(page, 'pilotage');
  await expect.poll(() => seriesDepensesChantier(page)).toEqual({ 'Chantier A': 100 });
  await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
});

// ---- « Plus de validation » (dessin validé le 23/12/2026, 4 cases) : TB-1 allumé, TB-2 lecture en panne, TB-3 éteint = avant
async function capturerSansValidation(page, nom) { // seulement si CAPTURES_B2 est donné (dossier hors du dépôt)
  if (!process.env.CAPTURES_B2) return;
  await clair(page); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.CAPTURES_B2}/${nom}-clair.png`, fullPage: true, animations: 'disabled' });
  await sombre(page); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.CAPTURES_B2}/${nom}-sombre.png`, fullPage: true, animations: 'disabled' });
  await clair(page);
}
const CASES_CONTROLES = () => {
  const acceptees = jeuTableauAchats(jour).v_td_factures.filter((f) => f.statut === 'acceptee');
  const ceMois = `${jour(0)}T23:59:00Z`; // aujourd'hui : après l'arrivée de toutes les factures du jeu
  return { acceptees, tables: {
    // La 1re compte depuis ce mois-ci (par une personne) avec DEUX points acquittés ; la 2e est passée toute seule (pas une personne) ; les autres sont anciennes.
    v_factures_comptage: acceptees.map((f, i) => ({ facture_id: f.facture_id, comptee: true, comptee_le: i < 2 ? ceMois : '2020-01-01T08:00:00Z', comptee_par: i === 1 ? 'robot' : 'personne@exemple.fr' })),
    v_factures_points_acquittes: [{ facture_id: acceptees[0].facture_id }, { facture_id: acceptees[0].facture_id }],
  } };
};
const carteTitree = (page, cle, titre) => panneau(page, cle).locator(`section[aria-label="${titre}"]`);

test('TB-1 allumé : « Contrôles à passer », « Passées avec un point acquitté » (des factures), « Délai avant contrôles passés » (une personne), « Factures rejetées par mois » ; plus un mot de la validation', async ({ page }) => {
  const { tables } = CASES_CONTROLES();
  await poserBase(page, { sansValidation: true, tables });
  await ouvrir(page);
  await expect(panneau(page, 'dirigeant')).toContainText('Contrôles à passer');
  await expect(page.locator('[data-action="voir-a-decider"]')).toHaveText(/^Voir les \d+ factures? à contrôler$/);
  const MOTS = /Accept|À valider|à valider|À décider|à décider|Refusée|refusée|Taux de refus|malgré alerte|Délai de décision/;
  expect(await panneau(page, 'dirigeant').textContent()).not.toMatch(MOTS);
  await capturerSansValidation(page, 'TB-1-dirigeant');
  await aller(page, 'pilotage');
  const p = panneau(page, 'pilotage');
  for (const titre of ['Délai avant contrôles passés', 'Passées avec un point acquitté', 'Factures rejetées par mois', 'Factures par mois et par état']) await expect(p.getByRole('heading', { name: titre })).toHaveCount(1);
  await expect(carteTitree(page, 'pilotage', 'Passées avec un point acquitté')).toContainText('1facture de ce mois'); // deux points, UNE facture
  await expect(carteTitree(page, 'pilotage', 'Délai avant contrôles passés')).toContainText(/\d jours?1 facture, sur les 90 derniers jours/); // celle passée toute seule n'est pas comptée
  expect(await p.textContent()).not.toMatch(MOTS);
  await capturerSansValidation(page, 'TB-1-pilotage');
  await aller(page, 'dirigeant');
  await page.locator('[data-action="voir-a-decider"]').click();
  await expect(filtre(page, 'statut')).toContainText('Contrôles à passer');
  await expect(filtre(page, 'statut')).toContainText('État');
  expect(await panneau(page, 'liste').locator('[data-role="tableau"] tbody tr').count()).toBeGreaterThan(0); // le filtre trouve bien les factures sous leur nouveau mot
  expect(await page.locator('.page-tableauachats').textContent()).not.toMatch(MOTS);
  await capturerSansValidation(page, 'TB-1-liste');
});

test('TB-2 allumé, comptage illisible : le délai et les points acquittés disent « – ⓘ », jamais 0 ; le reste du tableau reste là', async ({ page }) => {
  await poserBase(page, { sansValidation: true }); // les deux vues répondent 404 dans ce faux réseau
  await ouvrir(page);
  await aller(page, 'pilotage');
  await capturerSansValidation(page, 'TB-2-illisible');
  for (const titre of ['Délai avant contrôles passés', 'Passées avec un point acquitté']) await expect(carteTitree(page, 'pilotage', titre).locator('[data-role="chiffre-manquant"]')).toHaveCount(1);
  await expect(panneau(page, 'pilotage')).toContainText('Factures rejetées par mois');
});

test('TB-3 éteint : les mots d’avant, et ni le comptage ni les points acquittés ne sont lus par l’écran', async ({ page }) => {
  await poserBase(page, { sansValidation: false });
  await ouvrir(page);
  await expect(panneau(page, 'dirigeant')).toContainText('À décider');
  await expect(page.locator('[data-action="voir-a-decider"]')).toContainText('à décider');
  await aller(page, 'pilotage');
  for (const titre of ['Délai de décision', 'Acceptées malgré alerte', 'Taux de refus par mois', 'Factures par mois et par statut']) await expect(panneau(page, 'pilotage').getByRole('heading', { name: titre })).toHaveCount(1);
  await capturerSansValidation(page, 'TB-3-pilotage-eteint');
  expect((await requetes(page)).filter((x) => /v_factures_comptage|v_factures_points_acquittes/.test(x.chemin))).toEqual([]);
});
