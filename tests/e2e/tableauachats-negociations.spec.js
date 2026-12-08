// Négociation des hausses, partie 1, PR B1 : l'entrée « Négociations » du menu, l'écran « Négociations » (filtres, tri, deux montants « Surcoût sur un an », « voir tout »), la fenêtre
// « Résultat de la négociation » et la zone de décision d'une carte de Prix et hausses. Un test par critère (le nom commence par son numéro), une capture par point.
// Le réseau est SIMULÉ (window.__accesBase) : aucun appel réseau réel ; les écritures passent par POST /action/noter_resultat_decision (la porte) et sont notées dans window.__actions.
// Données : tests/fixtures/achats/tableauachats.js (fictives) + des lignes de v_negociations posées par le test. Format ordinateur seulement (décision de Jérôme du 01/12/2026).
// Captures : par défaut tests/e2e/captures/tableauachats-negociations/ (non commitées) ; la variable CAPTURES_NEGOCIATION les range ailleurs.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, jour, ouvrirSectionReglages, cocherFiltre } from './outils.js';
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
    decide_par: 'achats@exemple.test', decide_le: `${jour(-3)}T09:00:00Z`, decision_archivee_le: null, resultat_id: null, resultat: null, prix_obtenu: null, date_fin: null, note: null, saisi_par: null, saisi_le: null,
    etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: jour(-3), jours_depuis: 3, en_retard: false, prix_avant: 105, date_avant: jour(-14), prix_moyen_avant: 101, mois_couverts_avant: 12,
    quantite_periode: 120, mois_couverts: 12, quantite_an: 120, surcout_an: 1200, surcout_an_moyen: 720, economies_an: null, economies_an_moyen: null, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'surcout',
    reference_decision_id: 'ref-1', ...x,
  };
}
const NOTE_LONGUE = 'Valable pour 10 palettes par commande, livraison franco à partir de 3 palettes, prix garanti jusqu’à la fin du trimestre, à revoir avec le commercial en janvier si le volume baisse. Les livraisons se font sur rendez-vous, le matin uniquement, avec un préavis de quarante-huit heures ouvrées.';
/** Six négociations : une négociée (Ciment), deux à négocier (Sable avec facture d'origine, Gravier sans rapprochement ni prix de référence), une « À négocier » de v_negociations déjà contactée (Béton : « En discussion » dans v_discussions), une refusée (Enduit), une terminée (Gravillon). */
const jeuNegociations = () => [
  ligneNeg({ decision_id: 'dn-ciment', article_fournisseur_id: 'art-ciment', designation: 'Ciment CEM II 35 kg', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, saisi_par: 'gestion@exemple.fr',
    saisi_le: `${jour(-1)}T10:00:00Z`, note: NOTE_LONGUE, economies_an: 1200, economies_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'economies', depuis: jour(-3) }),
  ligneNeg({ decision_id: 'dn-sable', article_fournisseur_id: 'art-sable', designation: 'Sable 0/4', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', en_jeu_an: 400, en_jeu_an_moyen: 300, surcout_an: 400, surcout_an_moyen: 300, prix_avant: 40, date_avant: jour(-4), prix_moyen_avant: 36, unite_prix: 'tonne' }),
  ligneNeg({ decision_id: 'dn-gravier', article_fournisseur_id: 'art-gravier', designation: 'Gravier 6/10', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', en_jeu_an: null, en_jeu_an_moyen: null, surcout_an: null, surcout_an_moyen: null,
    reference_decision_id: null, en_retard: true, jours_depuis: 17, depuis: jour(-17), genre_en_jeu: null }),
  ligneNeg({ decision_id: 'dn-discute', article_fournisseur_id: 'art-beton', designation: 'Béton prêt à l’emploi', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS', en_jeu_an: 250, en_jeu_an_moyen: 200, surcout_an: 250, surcout_an_moyen: 200, depuis: jour(-6), jours_depuis: 6 }),
  ligneNeg({ decision_id: 'dn-enduit', article_fournisseur_id: 'art-enduit', designation: 'Enduit de façade', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive', etat: 'refusee', resultat: 'refuse', saisi_par: 'gestion@exemple.fr',
    saisi_le: `${jour(-1)}T10:00:00Z`, en_jeu_an: 150, en_jeu_an_moyen: 100, surcout_an: 150, surcout_an_moyen: 100 }),
  ligneNeg({ decision_id: 'dn-gravillon', article_fournisseur_id: 'art-gravillon', designation: 'Gravillon', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive', etat: 'terminee', prix_obtenu: 99, resultat: 'obtenu',
    fin_le: jour(-2), date_fin: jour(-2), saisi_le: `${jour(-30)}T10:00:00Z`, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null }),
];
/** Ce que v_discussions (052) ajoute à une négociation : la facture d'origine, le prix de référence gardé, la somme remboursée, le contact. Les autres lignes n'en ont pas (venues de Prix et hausses). */
const EXTRA_DISCUSSIONS = () => ({
  'dn-ciment': { facture_origine_id: 'fa1042', facture_origine_numero: 'FA-1042', facture_origine_date: jour(-5), ligne_origine_id: 'l1', prix_facture_origine: 105, quantite_origine: 10, ecart_demande: 50, prix_reference_garde: 100, somme_remboursee: 50 },
  'dn-sable': { facture_origine_id: 'fa2001', facture_origine_numero: 'FA-2001', facture_origine_date: jour(-4), ligne_origine_id: 'l2', prix_facture_origine: 40, quantite_origine: 10, ecart_demande: 40, prix_reference_garde: 36 },
  'dn-discute': { etat: 'en_discussion', contacte_le: `${jour(-2)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr', prix_reference_garde: 80 },
});
/** La ligne de v_discussions d'une négociation : déduite de v_negociations (comme le ferait la base), plus ses données propres. */
const discussionDe = (n) => ({
  decision_id: n.decision_id, article_fournisseur_id: n.article_fournisseur_id,
  etat: n.decision_archivee_le || n.etat === 'terminee' ? 'terminee' : n.etat === 'negociee' ? 'accord' : n.etat === 'refusee' ? 'refusee' : 'a_negocier',
  decision_archivee_le: n.decision_archivee_le, decide_par: n.decide_par, decide_le: n.decide_le, prix_decision: n.prix_avant, contacte_le: null, contacte_par: null,
  facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, ligne_origine_id: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null,
  prix_reference_garde: null, resultat_id: n.resultat_id, resultat: n.resultat, prix_obtenu: n.prix_obtenu, somme_remboursee: null, ...(EXTRA_DISCUSSIONS()[n.decision_id] ?? {}),
});

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `modes` : negociations (lignes de v_negociations ; absent = vue absente, 404), discussions (lignes de v_discussions, migration 052 :
 * les cinq états ; absent = déduites des négociations (discussionDe), `null` = base SANS 052 : la vue n'existe pas, 404), panneDiscussions (500), aTraiter (nombre de v_negociations_a_traiter),
 * suivis (lignes de v_discussions_suivi, migration 053 ; absent = base SANS 053, 404), panneSuivi (500), panneNegociations (500), refus ({ code, message } : la porte refuse le geste), hausses (lignes de v_hausses_etat à la place du jeu), agence ({ nom_agence, ville } de la facture d'origine).
 * Un résultat noté (POST /action/noter_resultat_decision) met la ligne de v_negociations ET celle de v_discussions à jour comme le ferait la base ; un contact noté
 * (POST /action/noter_contact_decision) passe la discussion « en_discussion ». Puis la relecture le montre.
 */
async function poserBase(page, modes = {}) {
  await page.addInitScript(() => { window.__negociationsAncienne = true; window.__haussesAncienne = true; }); // ce fichier teste les ANCIENNES pages Négociations et Prix et hausses (code gardé en sommeil) : les pages livrées sont les pages à vues
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  const m = { negociations: jeuNegociations(), ...modes };
  if (!('discussions' in modes) && Array.isArray(m.negociations)) m.discussions = m.negociations.map(discussionDe); // 052 : déduites des négociations, comme le ferait la base
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const moi = 'gestion@exemple.fr';
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: moi },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname.startsWith('/action/')) {
          const corps = JSON.parse(init.body || '{}');
          window.__actions.push({ action: u.pathname.slice('/action/'.length), corps });
          if (window.__mode.refus) return rep(409, window.__mode.refus);
          const n = (window.__mode.negociations ?? []).find((x) => x.decision_id === corps.decision_id);
          const d = (window.__mode.discussions ?? []).find((x) => x.decision_id === corps.decision_id);
          if (u.pathname.endsWith('/noter_contact_decision') && d) Object.assign(d, { etat: 'en_discussion', contacte_le: new Date().toISOString(), contacte_par: moi });
          // 053 : la note de suivi seule : la ligne GARDE son état ; v_discussions_suivi la montre ensuite (une nouvelle note remplace l'ancienne).
          if (u.pathname.endsWith('/noter_suivi_decision')) {
            const liste = (window.__mode.suivis = window.__mode.suivis ?? []);
            const i = liste.findIndex((x) => x.decision_id === corps.decision_id);
            const s = { decision_id: corps.decision_id, article_fournisseur_id: n?.article_fournisseur_id ?? null, facture_origine_id: d?.facture_origine_id ?? null, note_suivi: corps.note, note_suivi_le: new Date().toISOString(), note_suivi_par: moi };
            if (i >= 0) liste[i] = s; else liste.push(s);
          }
          if (u.pathname.endsWith('/noter_resultat_decision')) {
            if (n) Object.assign(n, corps.resultat === 'obtenu'
              ? { etat: 'negociee', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, date_fin: corps.date_fin ?? null, note: corps.note ?? null, saisi_par: moi, saisi_le: new Date().toISOString(), economies_an: 1200, economies_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'economies' }
              : { etat: 'refusee', resultat: 'refuse', note: corps.note ?? null, saisi_par: moi, saisi_le: new Date().toISOString() });
            if (d) Object.assign(d, corps.resultat === 'obtenu'
              ? { etat: 'accord', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, somme_remboursee: corps.somme_remboursee ?? null }
              : { etat: 'refusee', resultat: 'refuse', prix_obtenu: null, somme_remboursee: null });
          }
          return rep(200, { ok: true, decision_id: `dec-${window.__actions.length}` });
        }
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        const page1 = (lignes, total = lignes.length) => { const part = lignes.slice(debut, debut + lot); return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${total}` : `*/${total}` }); };
        if (vue === 'v_negociations' || vue === 'v_negociations_a_traiter') {
          if (window.__mode.panneNegociations) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.negociations) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const toutes = window.__mode.negociations;
          const lignes = vue === 'v_negociations' ? toutes : toutes.filter((x) => x.etat === 'a_negocier').map((x) => ({ decision_id: x.decision_id }));
          return page1(lignes, vue === 'v_negociations_a_traiter' ? (window.__mode.aTraiter ?? lignes.length) : lignes.length);
        }
        // 052 : les cinq états, la facture d'origine, le prix de référence gardé, la somme remboursée. `discussions` null = base sans 052 (404) ; `panneDiscussions` = 500.
        if (vue === 'v_discussions' || vue === 'v_discussions_resultats') {
          if (window.__mode.panneDiscussions) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.discussions) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const toutes = window.__mode.discussions;
          return page1(vue === 'v_discussions' ? toutes : toutes.filter((x) => x.somme_remboursee > 0).map((x) => ({ id: `s-${x.decision_id}`, decision_id: x.decision_id, somme_remboursee: x.somme_remboursee, archive_le: null })));
        }
        // 053 : les notes de suivi. `suivis` absent = base SANS 053 (404), `panneSuivi` = 500.
        // Le chiffre « Négociations » du menu (07/12/2026) lit aussi les « À décider » (menuADecider : aucun ; sinon la vue est absente, comme avant).
        if (vue === 'v_hausses_a_traiter' && window.__mode.menuADecider) return page1([]);
        if (vue === 'v_discussions_suivi') {
          if (window.__mode.panneSuivi) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.suivis) return rep(404, { code: '42P01', message: 'relation inconnue' });
          return page1(window.__mode.suivis);
        }
        // L'agence de la facture d'origine, lue à l'ouverture de la fenêtre « Contacter le fournisseur ».
        if (vue === 'factures') return window.__mode.agence === null ? rep(404, { message: 'inconnu' }) : page1([{ id: 'fa2001', etablissement_id: 'et1' }]);
        if (vue === 'etablissements_fournisseur') return page1([{ id: 'et1', nom_agence: window.__mode.agence?.nom_agence ?? 'Agence Nord', ville: window.__mode.agence?.ville ?? 'Ville-A' }]);
        if (vue === 'v_resultats_decisions') {
          return page1([{ saisi_le: '2026-11-30T10:00:00Z', fournisseur: 'Aciers Essai SAS', designation: 'Ciment CEM II 35 kg', resultat: 'obtenu', prix_obtenu: 95, prix_avant: 105, saisi_par: moi, par_ou: 'ecran' }], 1);
        }
        if (vue === 'v_hausses_etat' && window.__mode.hausses) return rep(200, window.__mode.hausses, { 'Content-Range': `0-${window.__mode.hausses.length - 1}/${window.__mode.hausses.length}` });
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        return page1(lignes);
      },
    };
  }, [jeu, m]);
}
const ROUTE = 'tableauachats/negociations';
const ouvrir = async (page, route = ROUTE) => { await connecter(page, undefined, { route }); };
const ecran = (page) => page.locator('.page-negociations');
const lignes = (page) => ecran(page).locator('tr.neg-ligne');
const ligne = (page, id) => ecran(page).locator(`tr.neg-ligne[data-decision="${id}"]`);
/** Menu élargi (titres visibles) ; le menu replié est le menu de départ des essais. */
const elargirMenu = async (page) => { if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Élargir le menu' }).click(); await page.waitForTimeout(800); }; // 800 ms : on mesure la mise en page FINIE (la barre latérale s'anime)
const replierMenu = async (page) => { if (await page.locator('.coquille[data-menu="elargi"]').count()) await page.getByRole('button', { name: /Replier le menu|Réduire le menu/ }).click(); };
const ouvrirEcran = async (page) => { await ouvrir(page); await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible(); await expect(lignes(page).first()).toBeVisible(); };
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const jjmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
// N3-A (règle de Jérôme du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase dans la case).
const BULLES = {
  nonRapproche: 'Pas assez de données pour le calculer (article pas rapproché d’un article interne : rien à comparer).',
  // Reste c de la PR 909 : la bulle cite le VRAI nom du bouton de la ligne ; aucun bouton cité quand la ligne n'en a pas.
  pasEncore: 'Pas encore de résultat : note-le avec le bouton « Noter le résultat ».',
  pasEncoreSansBouton: 'Pas encore de résultat : aucun prix convenu n’est noté pour l’instant.',
  sansResultat: 'Terminée sans résultat : aucun prix convenu n’a été noté.',
  zero: 'Le prix convenu n’est pas plus bas que le prix moyen d’avant.',
  prixReference: 'Pas encore de prix de référence : aucun prix n’a été accepté ni convenu pour cet article.',
  sommeVide: 'Aucune somme remboursée notée.',
  remplacee: 'Une décision plus récente a remplacé cette négociation.',
  pasInstalle: 'Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison.',
  pasDEconomie: 'Pas d’économie : le prix convenu n’est pas plus bas.',
  prixMoyen: 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.',
  dernierPrix: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  prixFacture: 'Prix facturé inconnu : il n’a pas pu être lu sur la facture.',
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

const propre = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

test('N1 menu : « Négociations » juste sous « Hausses de prix », nombre jaune des fournisseurs avec une négociation en cours (2), visible menu replié ET menu élargi, le clic ouvre l\'écran et allume l\'entrée', async ({ page }, info) => {
  await poserBase(page, { aTraiter: 4, menuADecider: true });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  const entree = page.locator('.menu .menu-entree[data-chemin="achatsfournisseurs/liste/negociations"]'); // le nombre jaune (06/12/2026 : l'entrée « Négociations » ouvre la liste des fournisseurs)
  const ancien = page.locator('.menu .menu-entree[data-chemin="tableauachats/negociations"]'); // l'ancien écran garde son entrée le temps des essais
  // Menu replié (le menu de départ, 1440 x 900) : l'icône et le nombre jaune sont là, « Tous les articles » aussi (mêmes entrées que le menu élargi, 02/12/2026).
  await expect(page.locator('.coquille[data-menu="replie"]')).toHaveCount(1);
  await expect(entree).toBeVisible();
  await expect(entree.locator('[data-role="compteur-menu"]')).toBeVisible();
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('2');
  await expect(entree.locator('[data-role="compteur-menu"]')).toHaveClass(/menu-compteur-jaune/);
  await expect(page.locator('.menu .menu-entree[data-chemin="achatsarticles/liste"]')).toBeVisible();
  await capturer(page, info, 'N1-menu-replie');
  await elargirMenu(page);
  const entrees = page.locator('.menu .menu-entree > .menu-texte');
  await expect(entrees.filter({ hasText: /^(Hausses de prix|Négociations|Négociations \(ancien écran\))$/ })).toHaveText(['Hausses de prix', 'Négociations', 'Négociations (ancien écran)']);
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('2');
  await expect(page.locator('.menu .menu-entree[data-chemin="achatsarticles/liste"]')).toBeVisible();
  await capturer(page, info, 'N1-menu-elargi');
  await ancien.click();
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(ancien).toHaveAttribute('aria-current', 'page');
  await capturer(page, info, 'N1-ecran-allume');
});

test('N1b base sans la vue de 048 : aucun nombre au menu (jamais un faux 0) et l\'écran dit « Aucune négociation pour l\'instant »', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  const entree = page.locator('.menu .menu-entree[data-chemin="achatsfournisseurs/liste/negociations"]'); // le nombre jaune (06/12/2026 : l'entrée « Négociations » ouvre la liste des fournisseurs)
  const ancien = page.locator('.menu .menu-entree[data-chemin="tableauachats/negociations"]'); // l'ancien écran garde son entrée le temps des essais
  await expect(entree).toBeVisible();
  await attendreCalme(page);
  await expect(entree.locator('[data-role="compteur-menu"]:visible')).toHaveCount(0);
  await ancien.click();
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune négociation pour l’instant.');
  await capturer(page, info, 'N1b-sans-vue');
});

// ------------------------------------------------------------------ PR 3a (03/12/2026) : « À négocier », la table des négociations (dessin validé « table-negociations-contacter-le-fournisseur »). Un test et une capture par point A1 à A7.
test('A1 lecture et jointure : l\'état vient de v_discussions (une ligne « À négocier » de v_negociations déjà contactée est « En discussion ») ; seule la lecture, aucune écriture', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ligne(page, 'dn-discute')).toHaveAttribute('data-etat', 'en_discussion');
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-pastille"]')).toHaveText('En négociation');
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-sous-pastille"]')).toHaveText(`contacté le ${jjmm(jour(-2))}`);
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('À négocier');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  const req = await page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/rest/v1/v_negociations') || r.chemin.startsWith('/rest/v1/v_discussions')));
  expect(req.some((r) => r.chemin === '/rest/v1/v_discussions')).toBe(true);
  expect(req.every((r) => !r.methode || r.methode === 'GET')).toBe(true);
  expect(await page.evaluate(() => window.__actions)).toHaveLength(0);
  await capturer(page, info, 'A1-jointure-etats');
});

test('A2 cinq états : au départ « en cours » (À négocier, En discussion, Accord obtenu), « Refusée » et « Terminée » cachées et comptées ; « N à traiter · M en cours » ; pas de bouton de vue ni d\'Archives', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours');
  await expect(ecran(page).locator('.bascule-vues')).toHaveCount(0); // ni Kanban, ni Liste, ni Archives
  await expect(ecran(page).getByText('Archives')).toHaveCount(0);
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : en cours \(À négocier, En négociation\) et Terminé/);
  await expect(lignes(page)).toHaveCount(4);
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('4 lignes · 2 autres cachées par le filtre État');
  // La fenêtre « Filtres » : les cinq états, les trois « en cours » d'abord (dessin), pas de filtre « Type ».
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  await expect(fenetre.locator('input[data-cle="etats"]')).toHaveCount(5);
  await expect(fenetre.locator('[data-groupe="etat"] label.case')).toHaveText(['À négocier', 'En négociation', 'Terminé', 'Terminé (sans nouveau prix)', 'Terminé (remplacé)']);
  await expect(fenetre.locator('[data-groupe="type"]')).toHaveCount(0);
  await capturer(page, info, 'A2-filtre-cinq-etats');
});

test('A3 colonnes (ordre validé) : Article, Fourn., Prix de réf., Prix facturé, Prix convenu, Somme remboursée, Surcoût sur un an ×2, Depuis, État, Action ; plus de « Type » ; facture d\'origine en lien ; « – ⓘ » avec sa raison', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const entetes = await ecran(page).locator('thead th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne));
  expect(entetes).toEqual(['article', 'fournisseur', 'prix_reference', 'prix_avant', 'prix_obtenu', 'somme_remboursee', 'en_jeu', 'en_jeu_moyen', 'depuis', 'etat', 'action']);
  const titres = await ecran(page).locator('thead th .tri').allInnerTexts();
  expect(titres.map((x) => x.replace(/\s+/g, ' ').trim().toLowerCase())).toEqual(['Article fournisseur', 'Fourn.', 'Prix de réf.', 'Prix facturé', 'Prix convenu', 'Somme remboursée', 'Surcoût sur un an dernier prix', 'Surcoût sur un an prix moyen', 'Depuis', 'État', 'Action'].map((x) => x.toLowerCase()));
  await expect(ecran(page).locator('th[data-colonne="type"]')).toHaveCount(0);
  // La facture d'origine : sous le nom de l'article, en lien vers la facture ; une ligne venue de Prix et hausses n'en a pas.
  const facture = ligne(page, 'dn-sable').locator('[data-role="neg-facture"]');
  await expect(facture).toHaveText(`facture FA-2001 du ${jjmm(jour(-4))}`);
  await expect(facture).toHaveAttribute('href', /achatsfactures\/examiner\/fa2001$/);
  await expect(ligne(page, 'dn-gravier').locator('[data-role="neg-facture"]')).toHaveCount(0);
  // Prix de référence et somme remboursée : la valeur, ou « – ⓘ » avec sa raison (jamais une case vide).
  expect(await texteVisible(ligne(page, 'dn-sable').locator('td[data-role="prix-reference"]'))).toBe('36,00 € / tonne');
  expect(await texteVisible(ligne(page, 'dn-ciment').locator('td[data-role="somme-remboursee"]'))).toBe('50,00 €');
  await attendreManque(ligne(page, 'dn-gravier').locator('td[data-role="prix-reference"]'), BULLES.prixReference);
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="somme-remboursee"]'), BULLES.pasEncore);
  await attendreManque(ligne(page, 'dn-ciment').locator('td[data-role="prix-reference"]'), BULLES.prixReference, 0);
  expect(await texteVisible(ligne(page, 'dn-ciment').locator('td[data-role="prix-obtenu"]'))).toContain('95,00 €');
  await ligne(page, 'dn-gravier').locator('td[data-role="prix-reference"] button[data-role="info"]').hover();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A3-colonnes');
});

test('N2 écran : légende des lettres, lettre de la ligne, trait orange du retard, « moy. 12 mois », ordre de départ complet, suite du prix convenu, lectures en GET seulement', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours');
  // Ordre de départ (au dernier prix, du plus gros au plus petit) : Ciment 1 200, Sable 400, la discussion 250 ; la ligne sans montant (Gravier) en bas.
  await expect(lignes(page)).toHaveCount(4);
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-ciment');
  await expect(lignes(page).nth(1)).toHaveAttribute('data-decision', 'dn-sable');
  await expect(lignes(page).nth(2)).toHaveAttribute('data-decision', 'dn-discute');
  await expect(lignes(page).nth(3)).toHaveAttribute('data-decision', 'dn-gravier');
  // Les fournisseurs sont des lettres, avec leur légende en cadre.
  const legende = ecran(page).locator('[data-role="neg-legende"]');
  await expect(legende.locator('.neg-legende-item')).toHaveCount(2);
  await expect(legende.locator('.neg-legende-titre')).toHaveText('Les fournisseurs de cette liste, classés par dépense sur 12 mois :');
  await expect(legende.locator('.neg-legende-item').first().locator('.cg-lettre')).toHaveCSS('background-color', /rgb/); // la feuille commune est chargée (pastille de la lettre)
  expect(await legende.locator('.neg-legende-item').first().locator('.cg-lettre').evaluate((el) => getComputedStyle(el).borderRadius)).not.toBe('0px');
  await expect(ligne(page, 'dn-ciment').locator('[data-role="lettre"]')).toHaveText(/^[A-Z]$/);
  await expect(ligne(page, 'dn-ciment').locator('[data-role="prix-avant"] .neg-sous').last()).toHaveText('moy. 12 mois');
  // « À négocier » depuis plus de 14 jours : trait orange et mots sous la pastille.
  await expect(ligne(page, 'dn-gravier')).toHaveClass(/neg-retard/);
  await expect(ligne(page, 'dn-gravier').locator('[data-role="neg-sous-pastille"]')).toHaveText('plus de 14 jours sans résultat');
  // La suite du prix convenu.
  await expect(ligne(page, 'dn-ciment').locator('[data-role="prix-obtenu"]')).toContainText('sans date limite');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'N2-ecran');
  // Lecture seule : que des GET sur les vues de négociation et les factures par fournisseur, aucune écriture.
  const req = await page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/rest/v1/v_negociations') || r.chemin.startsWith('/rest/v1/v_discussions') || r.chemin.includes('v_td_fournisseurs_factures')));
  expect(req.length).toBeGreaterThan(0);
  expect(req.every((r) => !r.methode || r.methode === 'GET')).toBe(true);
  expect(await page.evaluate(() => window.__actions)).toHaveLength(0);
});

test('A4 action par état : « À négocier » = bouton jaune « Contacter le fournisseur » + lien « Noter le résultat » ; « En discussion » = « Noter le résultat » ; « Accord obtenu » et « Refusée » = « changer » ; « Terminée » = « – ⓘ »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click(); // tous les états
  await expect(lignes(page)).toHaveCount(6);
  const contacter = (id) => ligne(page, id).locator('[data-action="contacter-fournisseur"]');
  const noter = (id) => ligne(page, id).locator('[data-action="noter-resultat"]');
  const changer = (id) => ligne(page, id).locator('[data-action="changer-resultat"]');
  await expect(contacter('dn-sable')).toHaveText('Contacter le fournisseur');
  await expect(contacter('dn-sable')).toHaveClass(/bouton-principal/);
  await expect(noter('dn-sable')).toHaveText('Noter le résultat');
  await expect(contacter('dn-gravier')).toBeVisible();
  await expect(contacter('dn-discute')).toHaveCount(0);
  await expect(noter('dn-discute')).toHaveText('Noter le résultat');
  await expect(changer('dn-ciment')).toHaveText('changer');
  await expect(changer('dn-enduit')).toHaveText('changer');
  for (const id of ['dn-ciment', 'dn-enduit', 'dn-gravillon']) { await expect(contacter(id)).toHaveCount(0); await expect(noter(id)).toHaveCount(0); }
  await expect(changer('dn-gravillon')).toHaveCount(0);
  await attendreManque(ligne(page, 'dn-gravillon').locator('td[data-role="action"]'), BULLES.remplacee);
  await ligne(page, 'dn-gravillon').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A4-actions-par-etat');
});

test('A5 fenêtre « Contacter le fournisseur » : informations (agence sans téléphone), phrase « Rien n\'est envoyé », texte prêt et modifiable, « Annuler » ne change rien, « ✓ C\'est fait » passe la ligne « En discussion » par la porte', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  const f = page.locator('.dialogue-contact');
  await expect(f).toBeVisible();
  await expect(f.getByRole('heading')).toHaveText('Contacter le fournisseur');
  const champ = (cle) => f.locator(`[data-champ="${cle}"] .ct-valeur`);
  expect(await texteVisible(champ('fournisseur'))).toMatch(/^[A-C] · Béton Exemple SARL$/);
  expect(await texteVisible(champ('agence'))).toBe('Agence Nord · Ville-A');
  expect(await texteVisible(champ('article'))).toContain('Sable 0/4');
  expect(await texteVisible(champ('facture'))).toBe(`FA-2001 du ${jjmm(jour(-4))}`);
  expect(await texteVisible(champ('prix-reference'))).toBe('36,00 € HT la tonne');
  expect(await texteVisible(champ('prix-facture'))).toBe('40,00 € HT la tonne');
  expect(await texteVisible(champ('ecart'))).toBe('+4,00 € × 10 tonnes = +40,00 € HT');
  await expect(f.locator('[data-role="rien-envoye"]')).toHaveText('Rien n’est envoyé : copie le texte et envoie-le toi-même, ou sers-t’en pour l’appel.');
  expect(await f.innerText()).not.toMatch(/\d{2} \d{2} \d{2} \d{2}|téléphone|tél\./i); // jamais de téléphone
  const texte = f.locator('[data-role="texte-contact"]');
  await expect(texte).toHaveValue(/Jusqu’ici, cet article nous était facturé 36,00\s€\sHT la tonne\./);
  await texte.fill(`${await texte.inputValue()}\nMerci de répondre avant vendredi.`); // le texte est modifiable
  await expect(f.getByRole('button', { name: 'Copier le texte' })).toBeVisible();
  // Dessin validé : « Rien n'est envoyé » en texte gris simple (pas de bandeau), « Prix facturé » de la couleur du texte normal, tout le texte visible sans défiler, une espace après la coche.
  const styles = await f.evaluate((el) => {
    const c = (sel) => getComputedStyle(el.querySelector(sel));
    return { fond: c('[data-role="rien-envoye"]').backgroundColor, gris: c('[data-role="rien-envoye"]').color, normal: c('[data-champ="article"] .ct-valeur').color, facture: c('[data-champ="prix-facture"] .ct-valeur').color,
      coupe: el.querySelector('[data-role="texte-contact"]').scrollHeight > el.querySelector('[data-role="texte-contact"]').clientHeight + 1 };
  });
  expect(styles.fond).toBe('rgba(0, 0, 0, 0)');
  expect(styles.gris).not.toBe(styles.normal);
  expect(styles.facture).toBe(styles.normal);
  expect(styles.coupe).toBe(false);
  expect(await f.getByRole('button', { name: '✓ C’est fait, je l’ai contacté' }).innerText()).toMatch(/^✓[\s\u2002]C’est/);
  await capturer(page, info, 'A5-fenetre-contacter');
  // « Annuler » : la ligne reste « À négocier », rien n'est écrit.
  await f.getByRole('button', { name: 'Annuler' }).click();
  await expect(f).toBeHidden();
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('À négocier');
  expect(await page.evaluate(() => window.__actions)).toHaveLength(0);
  // « ✓ C'est fait, je l'ai contacté » : la porte reçoit seulement la décision (jamais d'identité), la ligne passe « En discussion ».
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  await page.locator('.dialogue-contact').getByRole('button', { name: '✓ C’est fait, je l’ai contacté' }).click();
  await expect(page.locator('.dialogue-contact')).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toEqual([{ action: 'noter_contact_decision', corps: { decision_id: 'dn-sable' } }]);
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('En négociation');
  await expect(ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]')).toHaveCount(0);
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat');
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours'); // le nombre ne change pas : « En discussion » reste à traiter
  await capturer(page, info, 'A5-apres-contact');
});

test('A5b sans facture d\'origine : « – ⓘ » (venue de Prix et hausses), le texte parle du dernier prix ; la porte refuse : sa phrase est dite, la fenêtre reste ouverte', async ({ page }, info) => {
  await poserBase(page, { refus: { code: 'decision_changee', message: 'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.' } });
  await ouvrirEcran(page);
  await ligne(page, 'dn-gravier').locator('[data-action="contacter-fournisseur"]').click();
  const f = page.locator('.dialogue-contact');
  await attendreManque(f.locator('[data-champ="facture"] .ct-valeur'), 'Mis à négocier depuis Prix et hausses.');
  await attendreManque(f.locator('[data-champ="prix-reference"] .ct-valeur'), 'Pas de prix de référence avant cette négociation.');
  const texte = await f.locator('[data-role="texte-contact"]').inputValue();
  expect(texte).toMatch(/Le dernier prix de Gravier 6\/10 est de 105,00\s€\sHT la palette\./);
  expect(texte).not.toContain('Jusqu’ici');
  await f.getByRole('button', { name: '✓ C’est fait, je l’ai contacté' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toContainText('La décision a changé');
  await expect(f).toBeVisible();
  await capturer(page, info, 'A5b-sans-facture-refus');
});

test('A6 « Noter le résultat » : la fenêtre « Résultat » commune (06/12 : une question de prix et une note) ; la porte reçoit le résultat sans identité ; la ligne devient « Négociation terminée » ; « changer » la rouvre pré-remplie', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f).toBeVisible();
  await expect(f.getByRole('heading')).toHaveText('Résultat de la négociation');
  await expect(f.locator('[data-role="resultat-prix-avant"]')).toContainText('Dernier prix : 100,00 €');
  await expect(f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ })).toBeEnabled(); // le bouton est actif : sans choix, le refus est dit sous la case (jamais un bouton grisé muet)
  await expect(f.getByText(/À quel prix la négociation a-t-elle abouti/)).toBeVisible();
  await expect(f.locator('input[type="radio"], input[type="date"], [data-champ="somme-remboursee"]')).toHaveCount(0);
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('100,00'); // pré-rempli avec le dernier prix payé (v_hausses_etat), pas celui de la décision (105)
  await f.locator('[data-champ="prix-convenu"]').fill('94,5');
  await f.locator('[data-champ="note"]').fill('valable 10 palettes');
  await capturer(page, info, 'A6-fenetre-resultat');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'dn-discute', resultat: 'obtenu', prix_obtenu: 94.5, note: 'valable 10 palettes' } }]);
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 à traiter · 4 en cours');
  // « changer » : la fenêtre s'ouvre avec le prix retenu et la note.
  await ligne(page, 'dn-discute').locator('[data-action="changer-resultat"]').click();
  await expect(page.locator('.dialogue-resultat [data-champ="prix-convenu"]')).toHaveValue('94,50');
  await expect(page.locator('.dialogue-resultat [data-champ="note"]')).toHaveValue('valable 10 palettes');
  await capturer(page, info, 'A6-changer-prerempli');
});

test('A6b un refus de la porte est dit dans la fenêtre, qui reste ouverte avec la saisie ; avec une facture d\'origine la fenêtre rappelle l\'écart', async ({ page }, info) => {
  await poserBase(page, { refus: { code: 'decision_changee', message: 'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.' } });
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-role="ecart-rappel"]')).toContainText('40,00');
  await f.locator('[data-champ="prix-convenu"]').fill('90');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toContainText('La décision a changé');
  await expect(f).toBeVisible();
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('90');
  await capturer(page, info, 'A6b-refus');
});

test('A7 économies : un accord dont le prix convenu n\'est pas plus bas montre « – ⓘ » « Pas d\'économie : le prix convenu n\'est pas plus bas. » (jamais une économie négative) ; la case du Dirigeant ne dit plus « non calculable »', async ({ page }, info) => {
  const jeu = [...jeuNegociations(), ligneNeg({ decision_id: 'dn-pas-moins', article_fournisseur_id: 'art-pm', designation: 'Parpaing 20', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 105, prix_avant: 105,
    saisi_le: `${jour(-1)}T10:00:00Z`, saisi_par: 'gestion@exemple.fr', en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null })];
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  const l = ligne(page, 'dn-pas-moins');
  await attendreManque(l.locator('td[data-role="en-jeu"]'), BULLES.pasDEconomie);
  await attendreManque(l.locator('td[data-role="en-jeu-moyen"]'), BULLES.pasDEconomie);
  expect(await texteVisible(l)).not.toMatch(/pas assez de données/i);
  await l.locator('td[data-role="en-jeu"] button[data-role="info"]').hover();
  await l.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-pas-d-economie');
});

/** Chaque en-tête tient dans sa colonne (texte sur 2 ou 3 lignes, rien de coupé) et chaque ⓘ et entonnoir est visible, dans le tableau, et cliquable. */
async function verifierEntetes(page) {
  await verifierEntetesUnPassage(page);
  await page.addStyleTag({ content: '.tableau-negociations thead .tri { zoom: 1.12; }' }); // polices plus larges (GitHub, Linux) : TOUTES les vérifications doivent tenir avec des textes 12 % plus larges
  try { await verifierEntetesUnPassage(page); } finally { await page.evaluate(() => { for (const st of document.querySelectorAll('style')) if (st.textContent.includes('zoom: 1.12')) st.remove(); }); }
}
async function verifierEntetesUnPassage(page) {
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
    // Aucun mot d'en-tête ne chevauche le mot d'une colonne voisine (constaté sur la capture : « SOMME REMBOURSÉE » touchait « DERNIER PRIX »).
    const textes = [...table.querySelectorAll('thead th .entete-colonne > .tri')].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return { nom: e.textContent.trim().slice(0, 24), r: g.getBoundingClientRect() }; });
    const chevauchent = [];
    for (let i = 0; i < textes.length; i += 1) for (let j = i + 1; j < textes.length; j += 1) {
      const a = textes[i].r; const b = textes[j].r;
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) chevauchent.push(`${textes[i].nom} / ${textes[j].nom}`);
    }
    return { chevauchent, sorties, debordent, debordeTableau: table.scrollWidth > table.clientWidth + 1 || zone.right > window.innerWidth + 1 };
  });
  for (const x of r.sorties) { expect(x.horsCadre, `en-tête « ${x.nom} » hors de sa colonne`).toBe(false); expect(x.texteCoupe, `en-tête « ${x.nom} » coupé`).toBe(false); }
  expect(r.chevauchent, 'en-têtes qui se chevauchent').toEqual([]);
  expect(r.debordeTableau).toBe(false);
  expect(r.debordent, 'cases ou en-têtes dont un mot déborde').toEqual([]);
  for (const col of ['article', 'fournisseur', 'etat', 'depuis', 'prix_avant', 'prix_obtenu', 'en_jeu', 'en_jeu_moyen']) {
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

test('N3 les lignes fermées se voient en cochant leurs états : une refusée garde son surcoût orange et son « changer » ; une terminée dit « plus comptées » et « – ⓘ » ; le pied dit combien sont cachées', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  for (const e of ['a_negocier', 'en_discussion', 'accord']) await cocherFiltre(fenetre.locator(`input[data-cle="etats"][data-valeur="${e}"]`), false);
  await cocherFiltre(fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]'));
  await cocherFiltre(fenetre.locator('input[data-cle="etats"][data-valeur="refusee"]'));
  await capturer(page, info, 'N3-filtres');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"]')).toContainText('surcoût');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="en-jeu"] .neg-jeu-surcout')).toBeVisible();
  // Reste b de la PR 909 : « plus comptées depuis le JJ/MM » est une information : elle reste ÉCRITE dans les deux cases « En jeu », sans « – ⓘ ».
  for (const role of ['en-jeu', 'en-jeu-moyen']) {
    expect(await texteVisible(ligne(page, 'dn-gravillon').locator(`[data-role="${role}"]`))).toMatch(/^plus comptées depuis le \d{2}\/\d{2}( voir tout)?$/);
    await expect(ligne(page, 'dn-gravillon').locator(`[data-role="${role}"] [data-role="donnee-manquante"]`)).toHaveCount(0);
  }
  // Cas 4 tranché par Jérôme : « refusée : le prix reste 105,00 € » est une information, elle reste écrite dans la case (pas de « – ⓘ »).
  expect(await texteVisible(ligne(page, 'dn-enduit').locator('[data-role="prix-obtenu"]'))).toBe('le prix reste 105,00 €');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="prix-obtenu"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 lignes fermées');
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-acceptee/); // « Terminé » : une seule couleur (07/12/2026)
  await expect(ligne(page, 'dn-enduit').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await expect(ligne(page, 'dn-enduit').locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-acceptee/); // refusée : « Terminé », la même couleur (07/12/2026)
  await expect(ligne(page, 'dn-gravillon').locator('[data-role="neg-fin"]')).toContainText('Le prix convenu a pris fin le');
  await expect(ligne(page, 'dn-enduit').locator('[data-action="changer-resultat"]')).toBeVisible();
  await attendreManque(ligne(page, 'dn-gravillon').locator('td[data-role="action"]'), BULLES.remplacee); // terminée : plus de « changer » (une décision plus récente la remplace)
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('2 lignes · 4 autres cachées par le filtre État');
  await expect(ecran(page).locator('.pastille-filtre')).toHaveText(/État : Terminé \(sans nouveau prix\), Terminé \(remplacé\)/);
  await capturer(page, info, 'N3-fermees');
  // Retirer la pastille d'état : tous les états.
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click();
  await expect(lignes(page)).toHaveCount(6);
});

test('N4 tri : un clic sur « Prix moyen » trie au prix moyen ; « Trier par » et la flèche inversent ; une ligne sans montant reste en bas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('th[data-colonne="en_jeu_moyen"] button.tri').click();
  await expect(ecran(page).locator('th[data-colonne="en_jeu_moyen"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-ciment');
  await ecran(page).locator('[data-action="inverser-tri"]').click();
  await expect(lignes(page).nth(0)).toHaveAttribute('data-decision', 'dn-discute');
  await expect(lignes(page).nth(3)).toHaveAttribute('data-decision', 'dn-gravier'); // sans montant : toujours en bas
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
  await ligne(page, 'dn-sable').locator('[data-action="voir-tout"]:visible').click();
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
  await expect(g.locator('[data-role="donnee-manquante"]')).toHaveCount(6); // cas 12 tranché : 6 ⓘ sur la ligne (prix de réf., prix convenu, somme remboursée, prix moyen, deux « En jeu »), on passe en « – ⓘ » quand même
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
  // R-c : une ligne « Accord obtenu » sans prix lu n'a pas de bouton « Noter… » : la bulle n'en cite aucun.
  await expect(ligne(page, 'dn-sans-prix').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await attendreManque(ligne(page, 'dn-sans-prix').locator('td[data-role="prix-obtenu"]'), BULLES.pasEncoreSansBouton);
  // … et une ligne « À négocier » cite le nom exact de son bouton.
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat');
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="prix-obtenu"]'), BULLES.pasEncore);
  await zero.locator('button[data-role="info"]').hover();
  await capturer(page, info, 'R-e-zero-euro-avec-info');
  // R-d : toutes les lignes (les fermées aussi), puis la ligne terminée sans résultat.
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  await cocherFiltre(fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  const sr = ligne(page, 'dn-sans-resultat');
  for (const role of ['prix-obtenu', 'en-jeu', 'en-jeu-moyen']) await attendreManque(sr.locator(`td[data-role="${role}"]`), BULLES.sansResultat);
  await sr.locator('td[data-role="en-jeu"] button[data-role="info"]').hover();
  await capturer(page, info, 'R-d-terminee-sans-resultat');
});

test('M10 « prix moyen inconnu », « dernier prix inconnu », « date inconnue » : chaque case montre « – ⓘ » avec sa bulle, la ligne reste', async ({ page }, info) => {
  const jeu = jeuNegociations().map((x) => (x.decision_id === 'dn-sable' ? { ...x, prix_avant: null, date_avant: null, prix_moyen_avant: null, mois_couverts_avant: null, depuis: null, jours_depuis: null } : x));
  await poserBase(page, { negociations: jeu });
  await ouvrirEcran(page);
  const sable = ligne(page, 'dn-sable');
  await attendreManque(sable.locator('td[data-role="depuis"]'), BULLES.date);
  await attendreManque(sable.locator('td[data-role="prix-avant"] [data-role="dernier-prix-manquant"]'), BULLES.dernierPrix);
  await attendreManque(sable.locator('td[data-role="prix-avant"] [data-role="prix-moyen-manquant"]'), BULLES.prixMoyen);
  expect(await texteVisible(sable.locator('td[data-role="prix-avant"]'))).toBe('– –');
  expect(await texteVisible(sable.locator('td[data-role="depuis"]'))).toBe('–');
  // Une négociation complète n'a aucun « – ⓘ » dans « Prix facturé » ni « Depuis ».
  await expect(ligne(page, 'dn-ciment').locator('td[data-role="prix-avant"] [data-role="donnee-manquante"], td[data-role="depuis"] [data-role="donnee-manquante"]')).toHaveCount(0);
  expect(await texteVisible(sable)).not.toMatch(/inconnu/i);
  await sable.locator('td[data-role="prix-avant"] [data-role="dernier-prix-manquant"] button[data-role="info"]').hover();
  await capturer(page, info, 'M10-prix-et-date-inconnus');
});

test('N8 cas vide : aucune négociation (texte du dessin, bouton « Ouvrir les hausses de prix »), plus un mot « contestation »', async ({ page }, info) => {
  await poserBase(page, { negociations: [] });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('Aucune négociation pour l’instant.');
  await expect(ecran(page).locator('[data-etat="vide"]')).toContainText('clique « À négocier »');
  expect(await ecran(page).locator('[data-etat="vide"]').innerText()).not.toMatch(/contest/i);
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

test('N8c rien en cours : seules des négociations fermées ; l\'écran dit combien sont cachées par le filtre État et propose « Voir toutes les lignes »', async ({ page }, info) => {
  await poserBase(page, { negociations: jeuNegociations().filter((x) => ['refusee', 'terminee'].includes(x.etat)) });
  await ouvrir(page);
  await expect(ecran(page).locator('[data-etat="vide"][data-filtre="en-cours"]')).toContainText('Aucune négociation en cours.');
  await expect(ecran(page).locator('[data-role="neg-cachees"]')).toHaveText('2 lignes fermées (« Terminé ») sont cachées par le filtre État.');
  await expect(ecran(page).locator('[data-etat="vide"] [data-action="tout-effacer"]')).toHaveText('Voir toutes les lignes');
  await capturer(page, info, 'N8c-rien-en-cours');
  await ecran(page).locator('[data-etat="vide"] [data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(2);
});

// ------------------------------------------------------------------ E : base SANS 052 (v_discussions absente) : la table reste utilisable, l'état se déduit de v_negociations, seules les cases nouvelles disent « pas encore installé »
test('E base sans 052 : l\'état exact vient de v_negociations (À négocier, Accord obtenu, Refusée, Terminée) ; seules les cases nouvelles sont « – ⓘ » « pas encore installé » ; les boutons restent ; « C\'est fait » affiche la phrase du serveur', async ({ page }, info) => {
  await poserBase(page, { discussions: null, refus: { code: 'pas_installe', message: 'Cette fonction n’est pas encore installée dans votre base.' } });
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours');
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('À négocier');
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-pastille"]')).toHaveText('À négocier'); // sans 052, personne n'est « en négociation »
  await expect(ligne(page, 'dn-ciment').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="prix-reference"]'), BULLES.pasInstalle);
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="somme-remboursee"]'), BULLES.pasInstalle);
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-facture"]')).toHaveCount(0); // la facture d'origine vient de 052
  await expect(ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]')).toBeVisible();
  await expect(ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]')).toBeVisible();
  await expect(ligne(page, 'dn-ciment').locator('[data-action="changer-resultat"]')).toHaveCount(0); // sans le détail du résultat, pas de correction (elle effacerait la somme remboursée)
  await expect(ligne(page, 'dn-ciment').locator('td[data-role="action"] [data-role="donnee-manquante"]')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E-sans-052');
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  const f = page.locator('.dialogue-contact');
  await f.getByRole('button', { name: '✓ C’est fait, je l’ai contacté' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toContainText('pas encore installé');
  await expect(f).toBeVisible();
});

test('E base dont la lecture de v_discussions est en panne : la table s\'affiche avec l\'état de v_negociations, un avis le dit, les cases nouvelles disent « n\'a pas pu être lu »', async ({ page }, info) => {
  await poserBase(page, { panneDiscussions: true });
  await ouvrirEcran(page);
  await expect(ecran(page).locator('[data-role="neg-avis-etats"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(4);
  await attendreManque(ligne(page, 'dn-sable').locator('td[data-role="prix-reference"]'), 'Pas disponible pour l’instant : l’état de la négociation n’a pas pu être lu. Recharge la page pour réessayer.');
  await capturer(page, info, 'E-panne-052');
});

// ---- La carte de Prix et hausses : le bouton « À négocier » et le résultat (Treillis : « À négocier » décidé par une autre personne ; Béton : en baisse).
const carteArticle = (page, id) => page.locator(`.ta-prix-carte[data-article="${id}"]`);
const zoneHausse = (page, id) => carteArticle(page, id).locator('[data-role="hausse"]');
async function ouvrirCarte(page, cleGroupe) {
  await ouvrir(page, 'tableauachats/tableau/hausses');
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await page.locator(`.ta-grille[data-onglet="prix"] tr[data-groupe="${cleGroupe}"]`).click();
  await expect(page.locator('[data-role="detail-groupe"]')).toBeVisible();
}
const negTreillis = (x = {}) => ligneNeg({ decision_id: 'dec-treillis', article_fournisseur_id: 'art-treillis', designation: 'Treillis soudé ST25', unite_prix: 'panneau', prix_avant: 70, date_avant: jour(-8), prix_moyen_avant: 66, ...x });

test('B1 B3 carte : la pastille « À négocier », le bouton « Noter le résultat » ouvre la fenêtre COMMUNE ; un accord le remplace par « Accord obtenu · 66,00 € · par toi le … » en vert', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  await expect(zone.locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat');
  await expect(zone.locator('[data-action="contacter-groupe"]')).toBeVisible(); // 07/12/2026 : « Contacter le fournisseur » est aussi sur la carte
  await expect(zoneHausse(page, 'art-rond')).toHaveCount(0); // un autre groupe n'est pas affiché
  await capturer(page, info, 'B3-bouton-noter');
  await zone.locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat');
  await expect(fenetre.getByRole('heading')).toHaveText('Résultat de la négociation');
  await fenetre.locator('[data-champ="prix-convenu"]').fill('66');
  await fenetre.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(fenetre).toBeHidden();
  const pastille = zone.locator('[data-role="hausse-pastille"]');
  await expect(pastille).toHaveText(new RegExp(`^Négociation terminée · .*66,00 €.* · par toi le ${jjmm(jour(0))}$`.replace(/ /g, '\\s')));
  await expect(pastille).toHaveClass(/ta-hausse-acceptee/);
  await expect(zone.locator('[data-action="noter-resultat"]')).toHaveCount(0);
  const actions = await page.evaluate(() => window.__actions);
  expect(actions.map((a) => a.action)).toEqual(['noter_resultat_decision']);
  expect(actions[0].corps).toEqual({ decision_id: 'dec-treillis', resultat: 'obtenu', prix_obtenu: 66 });
  await capturer(page, info, 'B3-negociation-terminee');
  // « changer » rouvre les deux boutons de décision ET « Noter le résultat » (corriger un résultat : la fenêtre s'ouvre pré-remplie).
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(2);
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
});

// B1 (deux boutons « ✓ Accepter le nouveau prix » et « À négocier » sur une carte sans décision) : testé dans tableauachats.spec.js (carte art-rond).

test('B3 carte : article plus en hausse mais en accord : la pastille du résultat reste seule ; « changer » ne propose que « Noter le résultat »', async ({ page }, info) => {
  const ligneBeton = (x) => ligneNeg({ decision_id: 'dec-beton', article_fournisseur_id: 'art-beton', designation: 'Béton C25/30', prix_avant: 110, date_avant: jour(-60), ...x });
  await poserBase(page, { negociations: [ligneBeton({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 100, saisi_par: 'gestion@exemple.fr', saisi_le: `${jour(-1)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await expect(zone).toBeVisible();
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveText(new RegExp(`^Négociation terminée · .*100,00 €.* · par toi le ${jjmm(jour(-1))}$`.replace(/ /g, '\\s')));
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0);
  await zone.locator('[data-action="hausse-changer"]').click();
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(0); // la base refuserait (pas_en_hausse)
  await capturer(page, info, 'B3-plus-en-hausse');
});

test('B3 carte : un refus est une pastille orange « Refusée », une négociation terminée une pastille grise pleine « Terminée »', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis({ etat: 'refusee', resultat: 'refuse', saisi_par: 'gestion@exemple.fr', saisi_le: `${jour(-1)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const pastille = zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]');
  await expect(pastille).toContainText('Négociation terminée · Prix retenu');
  await expect(pastille).toHaveClass(/ta-hausse-negocier/);
  await capturer(page, info, 'B3-refusee-orange');
});

test('B3 carte : un résultat « Terminée » est une pastille grise pleine', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis({ etat: 'terminee', resultat: 'obtenu', prix_obtenu: 66, fin_le: jour(-2), date_fin: jour(-2), saisi_le: `${jour(-30)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const pastille = zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]');
  await expect(pastille).toContainText('Négociation terminée');
  await expect(pastille).toHaveClass(/ta-hausse-terminee/);
  expect(await pastille.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await capturer(page, info, 'B3-terminee-grise');
});

test('B3 carte : après un résultat noté, « Résultat enregistré » ; si la relecture échoue, la carte le dit au lieu de garder « Noter » en silence', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await zone.locator('[data-action="noter-resultat"]').click();
  const fenetre = page.locator('.dialogue-resultat');
  await page.evaluate(() => { window.__mode.panneNegociations = true; }); // la relecture des négociations tombe en panne
  await fenetre.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(page.getByText('Résultat enregistré', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('la liste n’a pas pu être relue')).toBeVisible();
  await capturer(page, info, 'B3-relecture-echec');
});

test('B2 carte : l\'article revient « à décider » parce que le dernier prix dépasse le prix de référence ; la phrase le dit en tête, les deux boutons sont là', async ({ page }, info) => {
  const jeu = jeuTableauAchats(jour);
  const hausses = jeu.v_hausses_etat.map((x) => (x.decision_id === 'dec-treillis' ? { ...x, a_traiter: true } : x));
  await poserBase(page, { hausses, negociations: [negTreillis({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 66, saisi_par: 'gestion@exemple.fr', saisi_le: `${jour(-12)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone).toHaveAttribute('data-etat', 'boutons');
  expect(await propre(zone)).toMatch(new RegExp(`Le dernier prix \\(70,00 €( / [^)]+)?\\) dépasse le prix de référence du ${jjmm(jour(-12))} \\(66,00 €\\)`));
  expect(await propre(zone)).not.toMatch(/prix négocié/);
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveText(['✓ Accepter le nouveau prix', 'À négocier']);
  await zone.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B2-carte-prix-de-reference-depasse');
});

test('B3 carte : sans la vue de 048 la carte garde son état d\'avant : pastille « À négocier », pas de bouton « Noter le résultat »', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await ouvrirCarte(page, 'art:art-treillis');
  await expect(zoneHausse(page, 'art-treillis').locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  await expect(zoneHausse(page, 'art-treillis').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await capturer(page, info, 'B3-sans-vue-carte');
});

test('N11 carte : article en baisse SANS négociation : pas de pastille de résultat ; depuis 060, « À négocier » seul (jamais « Accepter le nouveau prix »)', async ({ page }, info) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await ouvrirCarte(page, 'art:art-beton');
  await expect(zoneHausse(page, 'art-beton')).toHaveAttribute('data-etat', 'negocier_seul');
  await expect(zoneHausse(page, 'art-beton').locator('[data-decision="acceptee"]')).toHaveCount(0);
  await expect(zoneHausse(page, 'art-beton').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await page.locator('.ta-grille[data-onglet="prix"] [data-role="articles"]').first().waitFor();
  await capturer(page, info, 'N11-sans-negociation');
});

// ------------------------------------------------------------------ C2 : l'export de la table et les sauvegardes des Réglages
test('C2 export de la table : plus de colonne « Type », « Prix convenu », « Facture d\'origine » et les colonnes nouvelles à la fin ; les cinq libellés d\'état ; la note entière', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click(); // tous les états
  const [telechargement] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^tableau-achats-negociations-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = (await readFile(await telechargement.path(), 'utf8')).replace(/^﻿/, '');
  const entetes = contenu.split('\n')[0].split(';');
  expect(entetes).not.toContain('Type');
  expect(entetes).not.toContain('Facture contestée');
  expect(entetes).toContain('Prix convenu');
  expect(entetes.slice(-11).map((x) => x.trim())).toEqual(['Facture d’origine', 'Date de la facture', 'Prix de référence', 'Prix facturé sur la facture d’origine', 'Écart demandé', 'Somme remboursée', 'Quantité', 'Contacté le', 'Contacté par', 'Prix de référence avant la négociation', 'Note de suivi']);
  expect(contenu).toMatch(/Sable 0\/4;;[A-C];Béton Exemple SARL;À négocier;/);
  expect(contenu).toMatch(/Béton prêt à l’emploi;;[A-C];Aciers Essai SAS;En négociation;/);
  expect(contenu).toMatch(/Ciment CEM II 35 kg;;[A-C];Aciers Essai SAS;Terminé;/);
  expect(contenu).toMatch(/;Terminé \(sans nouveau prix\);/);
  expect(contenu).toMatch(/;Terminé \(remplacé\);/);
  expect(contenu).toContain('FA-2001');
  expect(contenu).toContain(NOTE_LONGUE); // l'export garde la note ENTIÈRE
  expect(contenu).not.toMatch(/Contestée|Avoir obtenu|Négociée/);
  await capturer(page, info, 'C2-export');
});

test('C2 Réglages : la sauvegarde du module a ses tables « Décisions sur les hausses » et « Résultats des négociations » (colonnes nouvelles à la fin) ; les deux tables « Contestations » restent, vides, jusqu\'à la PR 4', async ({ page }, info) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'reglages' });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click();
  const resultats = page.locator('[data-action="exporter-resultats-negociations"]');
  await expect(resultats).toBeVisible();
  await expect(page.locator('[data-action="exporter-decisions-hausses"]')).toBeVisible();
  await expect(page.locator('[data-action="exporter-contestations"]')).toBeVisible();
  await resultats.scrollIntoViewIfNeeded();
  await capturer(page, info, 'C2-reglages');
  const [t1] = await Promise.all([page.waitForEvent('download'), resultats.click()]);
  expect(t1.suggestedFilename()).toMatch(/resultats-negociations-\d{4}-\d{2}-\d{2}\.csv$/);
  const c1 = (await readFile(await t1.path(), 'utf8')).replace(/^﻿/, '');
  expect(c1.split('\n')[0].split(';').at(-1).trim()).toBe('Somme remboursée');
  expect(c1).not.toContain('@');
  const [t2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-decisions-hausses"]').click()]);
  const c2 = (await readFile(await t2.path(), 'utf8')).replace(/^﻿/, '');
  expect(c2.split('\n')[0].split(';').slice(-11).map((x) => x.trim())).toEqual(['Facture d’origine', 'Date de la facture', 'Prix de référence gardé', 'Prix facturé sur la facture d’origine', 'Quantité', 'Écart demandé', 'Contacté le', 'Contacté par', 'Note de suivi', 'Note de suivi écrite le', 'Note de suivi écrite par']);
});

// ------------------------------------------------------------------ Ce qui était noté avec l'ancienne notion « contestation » : plus à l'écran
test('E7 plus aucune ligne de contestation dans la table : l\'écran ne lit plus les vues de contestation, aucun mot « contestation », « Contestée » ou « Type »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click();
  const req = await page.evaluate(() => window.__requetes.map((r) => r.chemin));
  expect(req.filter((c) => c.includes('v_contestations'))).toEqual([]);
  const visible = await propre(ecran(page));
  expect(visible).not.toMatch(/contest|Avoir obtenu|Négociée|Prévoir une négociation/i);
  await expect(ecran(page).locator('tr.neg-ligne[data-type="contestation"]')).toHaveCount(0);
  await expect(ecran(page).locator('[data-role="type"]')).toHaveCount(0);
  await capturer(page, info, 'E7-plus-de-contestation');
});

test('E8 le nombre jaune du menu « Négociations » = les fournisseurs avec une négociation en cours (2) ; il est recompté sans recharger après un résultat noté (l’ancien écran, lui, passe à 2 à traiter)', async ({ page }, info) => {
  await poserBase(page, { menuADecider: true });
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  const entree = page.locator('.menu .menu-entree[data-chemin="achatsfournisseurs/liste/negociations"]'); // le nombre jaune (06/12/2026 : l'entrée « Négociations » ouvre la liste des fournisseurs)
  const ancien = page.locator('.menu .menu-entree[data-chemin="tableauachats/negociations"]'); // l'ancien écran garde son entrée le temps des essais
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('2');
  await ancien.click();
  await expect(lignes(page).first()).toBeVisible();
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  await expect(entree.locator('[data-role="compteur-menu"]')).toContainText('2');
  await expect(ecran(page).locator('[data-role="neg-compteur"]')).toHaveText('2 à traiter · 4 en cours');
  await capturer(page, info, 'E8-nombre-jaune');
});

test('E13 l\'accord valable jusqu\'au une date passée n\'est qu\'une information : le Gravillon reste « Négociation terminée » (vert), « jusqu\'au … », économies en vert', async ({ page }, info) => {
  const lignesJeu = jeuNegociations().map((x) => (x.decision_id === 'dn-gravillon' ? { ...x, etat: 'negociee', fin_le: null, date_fin: jour(-7), saisi_le: `${jour(-60)}T10:00:00Z`, economies_an: 480, economies_an_moyen: 240, en_jeu_an: 480, en_jeu_an_moyen: 240, genre_en_jeu: 'economies' } : x));
  await poserBase(page, { negociations: lignesJeu });
  await ouvrirEcran(page);
  const g = ligne(page, 'dn-gravillon');
  await expect(g).toBeVisible(); // elle reste dans le filtre « en cours »
  await expect(g.locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await expect(g.locator('[data-role="neg-pastille"]')).toHaveClass(/ta-hausse-acceptee/);
  const d = jour(-7);
  expect(await propre(g.locator('[data-role="prix-obtenu"]'))).toBe(`99,00 € / palette accord valable jusqu’au ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`);
  await expect(g.locator('[data-role="en-jeu"]')).toHaveAttribute('data-genre', 'economies');
  expect(await propre(g.locator('[data-role="en-jeu"]'))).toBe('≈ 480 € économies');
  await g.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E13-accord-valable-jusqu-au-passe');
});

// =====================================================================================================================================================================================
// Retouches du 03/12/2026 (après l'essai réel du propriétaire) : R1 « Voir dans les négociations », R2 colonne « État », R3 fenêtre de contact sans facture, R4 en-têtes, R6 avertissements.
// =====================================================================================================================================================================================
const NEG_R6 = (x = {}) => ligneNeg({ decision_id: 'dn-barre', article_fournisseur_id: 'art-barre', designation: 'Barre d’acier', unite_prix: 'barre', prix_avant: 5.05, date_avant: '2026-11-20', prix_moyen_avant: 4.9, mois_couverts_avant: 12, ...x });
/** Comme la vraie base (052, v_negociations) : `prix_avant` vaut TOUJOURS `prix_decision` (le dernier prix payé qui a ouvert la ligne : ici 5,05). Le cas du propriétaire : on tape 7,05, plus haut. */
const discussionsR6 = (negs, extra = {}) => negs.map((n) => ({ ...discussionDe(n), ...(extra[n.decision_id] ?? {}) }));
const AVERT_PRIX = 'Attention, le prix que tu renseignes est plus haut que le dernier prix payé.';

test('R6 depuis la TABLE : un prix convenu plus haut que le dernier prix payé (7,05 contre 5,05) affiche l’avertissement sous la case, et « Enregistrer » enregistre quand même', async ({ page }, info) => {
  const negs = [NEG_R6()];
  await poserBase(page, { negociations: negs, discussions: discussionsR6(negs) });
  await ouvrirEcran(page);
  await ligne(page, 'dn-barre').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-role="resultat-prix-avant"]')).toContainText('Dernier prix : 5,05 €');
  const avert = f.locator('[data-avertissement="prix"]');
  await f.locator('[data-champ="prix-convenu"]').fill('7,05');
  await expect(avert).toBeVisible();
  await expect(avert).toHaveText(AVERT_PRIX);
  await expect(avert.locator('svg')).toHaveCount(1); // D1 : icône d'alerte devant le texte (jamais la couleur seule)
  await expect(avert).toHaveClass(/ct-avertissement/);
  expect(await avert.evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).borderTopWidth])).toEqual(['500', '1px']); // texte en poids moyen, cadre dans la couleur « attention »
  await capturer(page, info, 'R6-table-avertissement-prix');
  await f.locator('[data-champ="prix-convenu"]').fill('5');
  await expect(avert).toBeHidden();
  await f.locator('[data-champ="prix-convenu"]').fill('7,05');
  await expect(avert).toBeVisible();
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click(); // un seul clic : l'avertissement ne bloque pas
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'dn-barre', resultat: 'obtenu', prix_obtenu: 7.05 } }]);
});

test('R6 depuis la TABLE (06/12) : l’écart de la facture d’origine est rappelé quand il est connu ; ni somme ni date de fin ne sont saisies', async ({ page }, info) => {
  const negs = [NEG_R6({ decision_id: 'dn-facture', article_fournisseur_id: 'art-facture', designation: 'Cornière', prix_avant: 5.05 }), NEG_R6({ decision_id: 'dn-seule', article_fournisseur_id: 'art-seule', designation: 'Rondelle', prix_avant: 5.05 })];
  const extra = { 'dn-facture': { facture_origine_id: 'fa-r6', facture_origine_numero: 'FA-R6', facture_origine_date: jour(-5), ligne_origine_id: 'l-r6', prix_facture_origine: 7.05, quantite_origine: 10, ecart_demande: 20, prix_reference_garde: 5.05 } };
  await poserBase(page, { negociations: negs, discussions: discussionsR6(negs, extra) });
  await ouvrirEcran(page);
  await ligne(page, 'dn-facture').locator('[data-action="noter-resultat"]').click();
  let f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-role="ecart-rappel"]')).toContainText('+20,00');
  await expect(f.locator('input[type="date"], [data-champ="somme-remboursee"]')).toHaveCount(0);
  await capturer(page, info, 'R6-table-ecart-rappele');
  await f.getByRole('button', { name: 'Annuler' }).click();
  await expect(f).toBeHidden();
  await ligne(page, 'dn-seule').locator('[data-action="noter-resultat"]').click();
  f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-role="ecart-rappel"]')).toHaveCount(0);
});

test('R6 depuis la CARTE de Prix et hausses : le même avertissement (prix plus haut que le dernier prix payé), et « Enregistrer » enregistre quand même', async ({ page }, info) => {
  const negs = [negTreillis()]; // dernier prix payé 70 = prix_decision = prix_avant (comme la vraie base)
  await poserBase(page, { negociations: negs, discussions: negs.map((n) => discussionDe(n)) });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await zone.locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-role="resultat-prix-avant"]')).toContainText('Dernier prix : 70,00 €');
  await f.locator('[data-champ="prix-convenu"]').fill('80');
  await expect(f.locator('[data-avertissement="prix"]')).toHaveText(AVERT_PRIX);
  await capturer(page, info, 'R6-carte-avertissements');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions.map((a) => a.corps)).toEqual([{ decision_id: 'dec-treillis', resultat: 'obtenu', prix_obtenu: 80 }]);
});

test('R1 carte : « Voir dans les négociations » à côté de « changer » ; il ouvre la table sur CETTE ligne seule (identifiant de la décision, nom d’article avec « % », « # » et deux espaces), le dit, et « Voir toutes les lignes » ramène la table', async ({ page }, info) => {
  const treillis = negTreillis({ designation: 'Treillis 100 % #5  soudé' });
  await poserBase(page, { negociations: [treillis, ligneNeg({ decision_id: 'dec-autre', article_fournisseur_id: 'art-autre', designation: 'Sable fin', prix_avant: 30 })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone.locator('[data-action="hausse-changer"]')).toBeVisible();
  const lien = zone.locator('[data-action="voir-dans-negociations"]');
  await expect(lien).toHaveText('Voir dans les négociations');
  await capturer(page, info, 'R1-carte-lien');
  await lien.click();
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toContainText('Ligne ouverte depuis Prix et hausses');
  await expect(lignes(page)).toHaveCount(1);
  await expect(ligne(page, 'dec-treillis')).toBeVisible();
  await expect(ecran(page).locator('[data-role="neg-pied"]')).toHaveText('1 ligne'); // D3 : pas de « autre cachée par le filtre État » (les cinq états sont cochés)
  await capturer(page, info, 'R1-table-decision');
  await ecran(page).locator('[data-role="neg-avis-decision"] [data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(2);
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toBeHidden();
});

test('R1 identifiant inconnu : la table normale s’affiche avec la phrase « Cette négociation est introuvable »', async ({ page }) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrir(page, 'tableauachats/negociations/decision/inconnu-99');
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toContainText('Cette négociation est introuvable');
  await expect(ligne(page, 'dec-treillis')).toBeVisible();
});

test('R1 carte : une négociation « Refusée » garde le lien, et la ligne se retrouve dans la table (les cinq états sont cochés à l’arrivée) ; « Terminée » : pas de lien', async ({ page }, info) => {
  const refusee = negTreillis({ etat: 'refusee', resultat: 'refuse', saisi_par: 'gestion@exemple.fr', saisi_le: `${jour(-1)}T10:00:00Z` });
  await poserBase(page, { negociations: [refusee] });
  await ouvrirCarte(page, 'art:art-treillis');
  await zoneHausse(page, 'art-treillis').locator('[data-action="voir-dans-negociations"]').click();
  await expect(ligne(page, 'dec-treillis')).toBeVisible();
  await expect(ligne(page, 'dec-treillis').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
});

test('R4 en-têtes : plus de sur-titre « Surcoût sur un an » ; deux colonnes « Surcoût sur un an (dernier prix) » et « Surcoût sur un an (prix moyen) » (le nombre de mois dans la bulle ⓘ) ; « moy. 12 mois » sur une seule ligne ; rien ne chevauche menu replié ET élargi', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('thead tr')).toHaveCount(1);
  await expect(ecran(page).locator('.neg-tete-groupe')).toHaveCount(0);
  expect((await ecran(page).locator('thead th .tri').allInnerTexts()).join(' ')).not.toContain('En jeu');
  await expect(ecran(page).locator('th[data-colonne="en_jeu"] .tri')).toContainText('Surcoût sur un an dernier prix');
  await expect(ecran(page).locator('th[data-colonne="en_jeu_moyen"] .tri')).toContainText('Surcoût sur un an prix moyen');
  await expect(ecran(page).locator('th[data-colonne="en_jeu_moyen"] .tri')).not.toContainText('mois');
  await ecran(page).locator('th[data-colonne="en_jeu_moyen"] .bouton-info').click();
  await expect(page.getByText(/prix moyen sur 12 mois/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  for (const menu of ['replie', 'elargi']) {
    if (menu === 'elargi') await elargirMenu(page);
    await verifierEntetes(page);
    for (const col of ['en_jeu', 'en_jeu_moyen']) { // C9 : le titre tient sur TROIS lignes au plus (« Surcoût sur un an », nom plus long, sur deux lignes, puis « dernier prix » / « prix moyen »)
      const lignesTitre = await ecran(page).locator(`th[data-colonne="${col}"] .tri`).evaluate((el) => { const tops = new Set(); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); for (const x of r.getClientRects()) if (x.width > 0) tops.add(Math.round(x.top)); } return tops.size; });
      expect(lignesTitre, `titre de ${col} sur trois lignes au plus (menu ${menu})`).toBeLessThanOrEqual(3);
    }
    const mesurerChevauchement = () => ecran(page).locator('thead').evaluate((thead) => { // C9 : aucun texte d'en-tête ne recouvre celui d'une autre colonne
      const boites = []; const w = document.createTreeWalker(thead, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); for (const x of r.getClientRects()) if (x.width > 0) boites.push({ t: n.textContent.trim(), th: n.parentElement.closest('th')?.cellIndex, x }); }
      const o = []; for (let i = 0; i < boites.length; i += 1) for (let j = i + 1; j < boites.length; j += 1) { const a = boites[i]; const b = boites[j]; if (a.th === b.th) continue; if (a.x.left < b.x.right + 8 && b.x.left < a.x.right + 8 && a.x.top < b.x.bottom - 1 && b.x.top < a.x.bottom - 1) o.push([a.t, b.t]); }
      return o; });
    const chevauchement = await mesurerChevauchement();
    expect(chevauchement, `au moins 8 px entre deux textes d'en-tête (menu ${menu})`).toEqual([]);
    await page.addStyleTag({ content: '.tableau-negociations thead .tri { zoom: 1.12; }' }); // polices plus larges (GitHub, Linux) : la marge doit tenir avec des textes 12 % plus larges
    expect(await mesurerChevauchement(), `au moins 8 px même avec des polices 12 % plus larges (menu ${menu})`).toEqual([]);
    await page.evaluate(() => { for (const st of document.querySelectorAll('style')) if (st.textContent.includes('zoom: 1.12')) st.remove(); });
    const hauteurs = await ecran(page).locator('td[data-role="prix-avant"] .neg-sous').evaluateAll((els) => els.filter((e) => /moy\./.test(e.textContent)).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length; }));
    expect(hauteurs.length).toBeGreaterThan(0);
    for (const n of hauteurs) expect(n, '« moy. 12 mois » tient sur une ligne').toBe(1);
    await capturer(page, info, `R4-entetes-menu-${menu}`);
  }
});

test('R3 fenêtre « Contacter le fournisseur » SANS facture d’origine : texte « passé de … à … entre … et …, soit +8,5 % », cases Premier prix / Dernier prix / Hausse (plus de « – ⓘ »), zone de texte à la hauteur du texte ; avec une facture, rien ne change', async ({ page }, info) => {
  const hausses = [{ article_fournisseur_id: 'art-gravier', nb_dates: 3, date_premier: '2025-11-12', date_dernier: '2026-11-03', prix_premier: 118, prix_dernier: 128, variation_pct: 8.47, en_hausse: true, a_traiter: false, decision_id: 'dn-gravier', decision: 'a_negocier' }];
  await poserBase(page, { hausses });
  await ouvrirEcran(page);
  await ligne(page, 'dn-gravier').locator('[data-action="contacter-fournisseur"]').click();
  const f = page.locator('.dialogue-contact');
  await expect(f.locator('[data-champ="premier-prix"] .ct-valeur')).toContainText('118,00');
  await expect(f.locator('[data-champ="premier-prix"] .ct-valeur')).toContainText('novembre 2025');
  await expect(f.locator('[data-champ="dernier-prix"] .ct-valeur')).toContainText('128,00');
  await expect(f.locator('[data-champ="dernier-prix"] .ct-valeur')).toContainText('novembre 2026');
  await expect(f.locator('[data-champ="hausse"] .ct-valeur')).toHaveText(/^\+8,5\s%$/);
  for (const cle of ['agence', 'facture', 'ecart', 'prix-reference']) await expect(f.locator(`[data-champ="${cle}"]`)).toHaveCount(0);
  await expect(f.locator('.bouton-info')).toHaveCount(0); // plus aucune case « – ⓘ »
  const texte = (await f.locator('[data-role="texte-contact"]').inputValue()).replace(/[\u00a0\u202f]/g, ' ');
  expect(texte).toContain('Le prix de Gravier 6/10 est passé de 118,00 € à 128,00 € HT la palette entre novembre 2025 et novembre 2026, soit +8,5 %.');
  expect(texte.endsWith('Cordialement,')).toBe(true);
  const lignesZone = await f.locator('[data-role="texte-contact"]').evaluate((e) => e.rows);
  expect(lignesZone).toBeGreaterThanOrEqual(6); expect(lignesZone).toBeLessThanOrEqual(12);
  await capturer(page, info, 'R3-contact-sans-facture');
  await f.getByRole('button', { name: 'Annuler' }).click();
  // Avec une facture d'origine : les sept cases et le texte d'avant.
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  await expect(f.locator('[data-champ="facture"] .ct-valeur')).toContainText('FA-2001');
  await expect(f.locator('[data-champ="premier-prix"]')).toHaveCount(0);
});

test('R2 liste de « Prix et hausses » : une colonne « État » à droite de « Var. », pastille avec un mot (À décider, À négocier…) ; case vide sans hausse ni décision ; rien ne déborde ; le tri par État met le plus urgent d’abord', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrir(page, 'tableauachats/tableau/hausses');
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  const table = page.locator('.ta-grille[data-onglet="prix"] .ta-prix-tableau');
  await expect(table).toBeVisible();
  const entetes = await table.locator('thead th').allInnerTexts();
  expect(entetes.map((x) => x.replace(/[▲▼]/g, '').trim()).slice(-2)).toEqual(['Var.', 'État']);
  const etats = await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => ({ nom: tr.querySelector('td')?.textContent ?? '', etat: tr.querySelector('td[data-role="etat"]')?.textContent.trim() ?? null })));
  expect(etats.find((x) => /Treillis/.test(x.nom)).etat).toBe('À négocier');
  expect(etats.some((x) => x.etat === 'À décider')).toBe(true);
  expect(etats.some((x) => x.etat === '')).toBe(true); // article sans hausse ni décision : case vide, jamais « – »
  expect(etats.every((x) => x.etat === null || x.etat.length <= 15)).toBe(true);
  await expect(table.locator('td[data-role="etat"] [data-etat="a_negocier"]')).toHaveClass(/ta-hausse-negocier/);
  const deborde = await page.evaluate(() => { const t = document.querySelector('.ta-prix-tableau'); const z = t.closest('.ta-defile'); return [t.scrollWidth > z.clientWidth + 1, document.documentElement.scrollWidth > document.documentElement.clientWidth + 1]; });
  expect(deborde).toEqual([false, false]);
  const chevauche = await page.evaluate(() => { const ths = [...document.querySelectorAll('.ta-prix-tableau thead th button')].map((b) => { const g = document.createRange(); g.selectNodeContents(b); return g.getBoundingClientRect(); }); const o = []; for (let i = 0; i < ths.length; i += 1) for (let j = i + 1; j < ths.length; j += 1) if (ths[i].left < ths[j].right - 0.5 && ths[j].left < ths[i].right - 0.5 && ths[i].top < ths[j].bottom - 0.5 && ths[j].top < ths[i].bottom - 0.5) o.push([i, j]); return o; });
  expect(chevauche).toEqual([]);
  // Règle d'état (065) : le ⓘ de la colonne « État » dit quand un article revient « À décider ».
  await table.locator('thead th').last().locator('button.bouton-info').hover();
  await expect(table.locator('thead th').last().getByRole('tooltip')).toHaveText('Un article ne revient « À décider » que s\'il est en hausse sur la période.');
  await expect(table.locator('thead th').last().getByRole('tooltip')).toBeVisible();
  await capturer(page, info, 'R2-colonne-etat');
  await table.locator('thead th').last().locator('button:not(.bouton-info)').click();
  const premier = await table.locator('tbody tr').first().locator('td[data-role="etat"]').innerText();
  expect(premier.trim()).not.toBe('');
});

const ouvrirPrix = async (page) => {
  await ouvrir(page, 'tableauachats/tableau/hausses');
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.ta-grille[data-onglet="prix"] .ta-prix-tableau')).toBeVisible();
};
const etatTreillis = (page) => page.locator('.ta-prix-tableau tbody tr').filter({ hasText: 'Treillis' }).locator('td[data-role="etat"]');

test('R9 R8 ligne des filtres de Prix et hausses : « À négocier 1 » pour une ligne à négocier ; « Voir toutes les lignes » (avec sa bulle) seulement quand un filtre est actif ; tout tient sur UNE ligne menu replié ET élargi', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirPrix(page);
  await expect(page.locator('[data-role="a-negocier"]')).toHaveText('À négocier1');
  await expect(page.locator('[data-role="en-discussion"]')).toBeHidden();
  const effacer = page.getByRole('button', { name: 'Voir toutes les lignes' });
  await effacer.click(); // « Poids € » part sur A : un filtre est actif, le bouton est là ; le treillis (C) n'apparaît qu'après
  await expect(effacer).toBeHidden();
  await expect(etatTreillis(page)).toHaveText('À négocier');
  await page.locator('[data-role="a-negocier"]').click();
  await expect(effacer).toBeVisible();
  await expect(effacer).toHaveAttribute('title', 'Retire les filtres et montre toutes les lignes');
  await expect(page.locator('[data-role="a-negocier"]')).toHaveAttribute('title', 'Ne garder que les articles à négocier (fournisseur pas encore contacté).');
  await expect(page.locator('.ta-prix-tableau tbody tr')).toHaveCount(1);
  for (const menu of ['replie', 'elargi']) {
    if (menu === 'elargi') await elargirMenu(page);
    const ecartVertical = await page.locator('.ta-prix-pastilles').evaluate((z) => { const c = [...z.children].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }); return Math.max(...c) - Math.min(...c); });
    expect(ecartVertical, `pastilles sur une seule ligne : centres alignés (menu ${menu})`).toBeLessThan(10);
    await capturer(page, info, `R9-filtres-menu-${menu}`);
  }
  await effacer.click();
  await expect(effacer).toBeHidden();
});

test('R9 « En discussion 1 » : une ligne contactée est comptée en discussion, plus « À négocier » ; la colonne « État » dit « En discussion »', async ({ page }, info) => {
  const negs = [negTreillis()];
  await poserBase(page, { negociations: negs, discussions: negs.map((n) => ({ ...discussionDe(n), etat: 'en_discussion', contacte_le: `${jour(-1)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr' })) });
  await ouvrirPrix(page);
  await expect(page.locator('[data-role="en-discussion"]')).toHaveText('En discussion1');
  await expect(page.locator('[data-role="a-negocier"]')).toBeHidden();
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(etatTreillis(page)).toHaveText('En discussion');
  await page.locator('[data-role="en-discussion"]').click();
  await expect(page.locator('.ta-prix-tableau tbody tr')).toHaveCount(1);
  await capturer(page, info, 'R9-en-discussion');
});

test('R9 un accord obtenu n’est compté ni « À négocier » ni « En discussion » (avant : il restait « À négocier ») ; la colonne dit « Accord obtenu »', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 66, saisi_par: 'gestion@exemple.fr', saisi_le: `${jour(-1)}T10:00:00Z` })] });
  await ouvrirPrix(page);
  await expect(page.locator('[data-role="a-negocier"]')).toBeHidden();
  await expect(page.locator('[data-role="en-discussion"]')).toBeHidden();
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(etatTreillis(page)).toHaveText('Négociation terminée');
});

test('R7 colonne « Prix de réf. » de la table : l’accord montre le prix convenu avec « avant : … » ; À négocier et En discussion le prix gardé ; sans prix « – ⓘ » avec la bulle « Pas encore de prix de référence… » ; la fenêtre « Contacter » dit le même prix', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const cellule = (id) => ligne(page, id).locator('td[data-role="prix-reference"]');
  expect(await propre(cellule('dn-ciment'))).toBe('95,00 € / palette avant : 100,00 € / palette');
  await expect(cellule('dn-ciment').locator('[data-role="prix-reference-avant"]')).toHaveText('avant : 100,00 € / palette');
  expect(await propre(cellule('dn-sable'))).toBe('36,00 € / tonne');
  await expect(cellule('dn-sable').locator('[data-role="prix-reference-avant"]')).toHaveCount(0);
  expect(await propre(cellule('dn-discute'))).toBe('80,00 € / palette');
  await attendreManque(cellule('dn-gravier'), 'Pas encore de prix de référence : aucun prix n’a été accepté ni convenu pour cet article.');
  await capturer(page, info, 'R7-prix-reference-actuel');
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  await expect(page.locator('.dialogue-contact [data-champ="prix-reference"] .ct-valeur')).toContainText('36,00');
});

test('C4 colonne « État » : avec le filtre Fournisseur posé, la case compte les articles de la ligne AFFICHÉE (pas du groupe entier), au premier dessin comme après l’arrivée des négociations', async ({ page }) => {
  const negs = [ligneNeg({ decision_id: 'dec-rond-negoce', article_fournisseur_id: 'art-rond-negoce', designation: 'Rond béton 10 (barre 12 m)', fournisseur_id: 'f-negoce', fournisseur: 'Négoce Imaginaire', prix_avant: 5.05 })];
  await poserBase(page, { negociations: negs });
  await ouvrirPrix(page);
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  const ligneRond = page.locator('.ta-prix-tableau tbody tr[data-groupe]').filter({ hasText: 'Rond à béton 10 mm' });
  await expect(ligneRond.locator('td[data-role="etat"]')).toContainText('+1'); // groupe entier : « À décider +1 »
  await page.locator('.ta-grille[data-onglet="prix"] .ta-fb-item[data-filtre="fournisseur"] .ta-fb-bouton').first().click();
  await page.locator('.ta-fb-menu').getByLabel('Négoce Imaginaire', { exact: true }).check();
  await page.locator('.ta-fb-menu .ta-fb-valider').click();
  await expect(ligneRond.locator('td[data-role="etat"]')).toHaveText('À négocier'); // un seul article affiché : son état, sans « +N »
  await expect(ligneRond.locator('td[data-role="etat"] [data-plus]')).toHaveAttribute('data-plus', '0');
});

test('C5 carte d’un article « À négocier » qui n’est pas en hausse sur la période : la pastille « À négocier », « Noter le résultat » et « Voir dans les négociations » (comme la colonne État)', async ({ page }, info) => {
  const negs = [ligneNeg({ decision_id: 'dec-beton', article_fournisseur_id: 'art-beton', designation: 'Béton C25/30', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', prix_avant: 100 })];
  await poserBase(page, { negociations: negs });
  await ouvrirCarte(page, 'art:art-beton');
  const zone = zoneHausse(page, 'art-beton');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toHaveText('À négocier');
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
  await expect(zone.locator('[data-action="voir-dans-negociations"]')).toBeVisible();
  await capturer(page, info, 'C5-carte-sans-hausse');
});

test('C6 pastilles « À négocier » et « En discussion » allumées ensemble : la RÉUNION des deux (OU), pas l’intersection', async ({ page }) => {
  const negs = [negTreillis(), ligneNeg({ decision_id: 'dec-beton', article_fournisseur_id: 'art-beton', designation: 'Béton C25/30', fournisseur_id: 'f-beton', fournisseur: 'Béton Exemple SARL', prix_avant: 100 })];
  const discussions = negs.map((n) => (n.decision_id === 'dec-beton' ? { ...discussionDe(n), etat: 'en_discussion', contacte_le: `${jour(-1)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr' } : discussionDe(n)));
  await poserBase(page, { negociations: negs, discussions });
  await ouvrirPrix(page);
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(page.locator('[data-role="a-negocier"]')).toHaveText('À négocier1');
  await expect(page.locator('[data-role="en-discussion"]')).toHaveText('En discussion1');
  await page.locator('[data-role="a-negocier"]').click();
  await expect(page.locator('.ta-prix-tableau tbody tr[data-groupe]')).toHaveCount(1);
  await page.locator('[data-role="en-discussion"]').click();
  await expect(page.locator('.ta-prix-tableau tbody tr[data-groupe]')).toHaveCount(2);
  await page.locator('[data-role="a-negocier"]').click(); // reste « En discussion » seule
  await expect(page.locator('.ta-prix-tableau tbody tr[data-groupe]')).toHaveCount(1);
});

test('C7 table des négociations : « Voir toutes les lignes » dès qu’UN filtre cache des lignes (le filtre État de départ compris) ; il retire aussi la recherche, dans la barre comme dans la fenêtre « Filtres »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const pastilles = ecran(page).locator('.pastilles-actives');
  const voir = pastilles.getByRole('button', { name: 'Voir toutes les lignes' });
  await expect(voir).toBeVisible(); // le filtre État de départ cache les lignes fermées
  await capturer(page, info, 'C7-voir-toutes-les-lignes');
  await voir.click();
  await expect(lignes(page)).toHaveCount(6);
  await expect(voir).toBeHidden();
  const recherche = ecran(page).locator('input[type="search"]');
  await recherche.fill('Sable');
  await expect(lignes(page)).toHaveCount(1);
  await expect(voir).toBeVisible();
  await voir.click();
  await expect(recherche).toHaveValue('');
  await expect(lignes(page)).toHaveCount(6);
  await recherche.fill('Sable');
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(recherche).toHaveValue('');
  await expect(lignes(page)).toHaveCount(6);
});

test('C2 une ligne « Terminée » ne montre plus de prix de référence actuel : « – ⓘ » avec la bulle « Remplacée par une décision plus récente : regarde la ligne en cours. »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await fenetre.locator('[data-groupe="etat"] .liste-a-cases-bouton').click();
  await cocherFiltre(fenetre.locator('input[data-cle="etats"][data-valeur="terminee"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  const cellule = ligne(page, 'dn-gravillon').locator('td[data-role="prix-reference"]');
  await attendreManque(cellule, 'Remplacée par une décision plus récente : regarde la ligne en cours.');
  await ligne(page, 'dn-gravillon').scrollIntoViewIfNeeded();
  await capturer(page, info, 'C2-terminee-prix-reference');
});

// ------------------------------------------------------------------ « À négocier » : la NOTE DE SUIVI (053, PR B des écrans, 03/12/2026). Tests NS1 à NS9 (NS pour « note de suivi » : les N1, N2… de ce fichier sont ceux d'autres briefs).
const SUIVI_SABLE = { decision_id: 'dn-sable', article_fournisseur_id: 'art-sable', facture_origine_id: 'fa2001', note_suivi: '3 déc. email envoyé', note_suivi_le: `${jour(-1)}T09:00:00Z`, note_suivi_par: 'gestion@exemple.fr' };
const boutonEnregistrer = (f) => f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ });
const actionsFaites = (page) => page.evaluate(() => window.__actions);

test('NS1 note seule : une note puis « Garder la note, on négocie encore » enregistre la note seule (porte noter_suivi_decision, sans identité) ; la ligne garde son état ; « Note enregistrée » ; un double clic n’écrit qu’une fois', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const avant = await texteVisible(ecran(page).locator('[data-role="neg-compteur"]'));
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(boutonEnregistrer(f)).toBeEnabled();
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé');
  await capturer(page, info, 'NS1-fenetre-note-seule');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).dblclick();
  await expect(f).toBeHidden();
  expect(await actionsFaites(page)).toEqual([{ action: 'noter_suivi_decision', corps: { decision_id: 'dn-sable', note: '3 déc. email envoyé' } }]);
  await expect(page.getByText('Note enregistrée', { exact: true }).first()).toBeVisible();
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('À négocier');
  await expect(ligne(page, 'dn-sable').locator('[data-role="note-suivi"]')).toHaveText('Note : 3 déc. email envoyé');
  expect(await texteVisible(ecran(page).locator('[data-role="neg-compteur"]'))).toBe(avant);
  await capturer(page, info, 'NS1-note-sur-la-ligne');
  // « En discussion » : la ligne reste « En discussion » (une note n'est pas un contact).
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  await f.locator('[data-champ="note"]').fill('relancé par téléphone');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f).toBeHidden();
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-pastille"]')).toHaveText('En négociation');
  expect((await actionsFaites(page)).map((a) => a.action)).toEqual(['noter_suivi_decision', 'noter_suivi_decision']);
});

test('NS2 « Garder la note » sans note (ou des espaces seuls) : « Écris la note à enregistrer. » une seule fois, rien n’est envoyé ; la phrase part dès qu’on écrit', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-gravier').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f.locator('[data-erreur-champ="note"]')).toHaveText('Écris la note à enregistrer.');
  await expect(f.locator('[data-erreur="fenetre"]')).toBeHidden();
  await expect(page.getByText('Écris la note à enregistrer.')).toHaveCount(1);
  await capturer(page, info, 'NS2-sans-note');
  await f.locator('[data-champ="note"]').fill('   ');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(page.getByText('Écris la note à enregistrer.')).toHaveCount(1);
  expect(await actionsFaites(page)).toEqual([]);
  await f.locator('[data-champ="note"]').fill('a');
  await expect(f.locator('[data-erreur-champ="note"]')).toBeHidden();
});

test('NS3 la note de suivi se montre sous l’état de la ligne (3 lignes au plus, « voir tout » sous le texte coupé, texte entier dans la ligne ouverte), sur la carte de Prix et hausses (une ligne grise « Note : … ») ; rien dès qu’un résultat existe', async ({ page }, info) => {
  const NOTE_TRES_LONGUE = `${NOTE_LONGUE} ${NOTE_LONGUE} ${NOTE_LONGUE}`; // coupée à 3 lignes quelle que soit la largeur des colonnes (le prix dit son unité : elles se répartissent autrement)
  const suivis = [{ ...SUIVI_SABLE, note_suivi: NOTE_TRES_LONGUE }, { ...SUIVI_SABLE, decision_id: 'dn-ciment', article_fournisseur_id: 'art-ciment', note_suivi: 'ancienne note, avant l’accord' }];
  await poserBase(page, { suivis });
  await ouvrirEcran(page);
  const note = ligne(page, 'dn-sable').locator('[data-role="note-suivi"]');
  await expect(note).toContainText('Valable pour 10 palettes');
  await expect(ligne(page, 'dn-sable').locator('[data-action="voir-tout"]:visible')).toHaveCount(1);
  const lignesAffichees = await note.evaluate((e) => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)));
  expect(lignesAffichees).toBeLessThanOrEqual(3);
  await ligne(page, 'dn-sable').scrollIntoViewIfNeeded();
  await capturer(page, info, 'NS3-table-note-coupee');
  await ligne(page, 'dn-sable').locator('[data-action="voir-tout"]:visible').click();
  await expect(ecran(page).locator('tr[data-role="neg-detail"][data-decision="dn-sable"] [data-role="note-suivi-entiere"]')).toContainText(NOTE_LONGUE);
  await capturer(page, info, 'NS3-table-voir-tout');
  // Accord obtenu : seule la note du résultat (« Note : … »), jamais la note de suivi (pas de doublon).
  await expect(ligne(page, 'dn-ciment').locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(ligne(page, 'dn-ciment').locator('[data-role="note"]')).toContainText('Valable pour 10 palettes');
});

test('NS3b carte de Prix et hausses : une ligne grise « Note : … » sous la pastille (3 lignes au plus) ; le texte entier se lit dans la fenêtre', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()], suivis: [{ decision_id: 'dec-treillis', article_fournisseur_id: 'art-treillis', facture_origine_id: null, note_suivi: NOTE_LONGUE, note_suivi_le: `${jour(-1)}T09:00:00Z`, note_suivi_par: 'gestion@exemple.fr' }] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  const note = zone.locator('[data-role="hausse-note"]');
  await expect(note).toContainText('Note : Valable pour 10 palettes');
  const lignesAffichees = await note.evaluate((e) => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)));
  expect(lignesAffichees).toBeLessThanOrEqual(3);
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  await capturer(page, info, 'NS3b-carte-note');
  await zone.locator('[data-action="noter-resultat"]').click();
  await expect(page.locator('.dialogue-resultat [data-champ="note"]')).toHaveValue(NOTE_LONGUE);
  await page.keyboard.press('Escape');
  // Note enregistrée depuis la carte : « Note enregistrée », la carte garde sa pastille et montre la nouvelle note.
  await zone.locator('[data-action="noter-resultat"]').click();
  await page.locator('.dialogue-resultat [data-champ="note"]').fill('relance prévue lundi');
  await page.locator('.dialogue-resultat').getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(page.getByText('Note enregistrée', { exact: true }).first()).toBeVisible();
  await expect(zone.locator('[data-role="hausse-note"]')).toHaveText('Note : relance prévue lundi');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  expect((await actionsFaites(page)).map((a) => a.action)).toEqual(['noter_suivi_decision']);
});

test('NS4 rouvrir la fenêtre sur une ligne qui a une note de suivi : la case « Note » est pré-remplie ; on corrige et on ré-enregistre seule : la nouvelle remplace l’ancienne (une seule note à l’écran)', async ({ page }, info) => {
  await poserBase(page, { suivis: [SUIVI_SABLE] });
  await ouvrirEcran(page);
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
  await capturer(page, info, 'NS4-prerempli');
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé ; réponse attendue lundi');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f).toBeHidden();
  expect(await actionsFaites(page)).toEqual([{ action: 'noter_suivi_decision', corps: { decision_id: 'dn-sable', note: '3 déc. email envoyé ; réponse attendue lundi' } }]);
  await expect(ligne(page, 'dn-sable').locator('[data-role="note-suivi"]')).toHaveCount(1);
  await expect(ligne(page, 'dn-sable').locator('[data-role="note-suivi"]')).toHaveText('Note : 3 déc. email envoyé ; réponse attendue lundi');
});

test('NS5 un résultat est enfin noté : la note de la fenêtre (pré-remplie par la note de suivi, modifiable) devient la note du RÉSULTAT ; la note de suivi n’est plus montrée à part (pas de doublon)', async ({ page }, info) => {
  await poserBase(page, { suivis: [{ ...SUIVI_SABLE, decision_id: 'dn-discute', article_fournisseur_id: 'art-beton', facture_origine_id: null }] });
  await ouvrirEcran(page);
  await expect(ligne(page, 'dn-discute').locator('[data-role="note-suivi"]')).toHaveText('Note : 3 déc. email envoyé');
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé ; refus par téléphone le 5');
  await capturer(page, info, 'NS5-resultat-avec-note');
  await boutonEnregistrer(f).click();
  await expect(f).toBeHidden();
  const actions = await actionsFaites(page);
  expect(actions).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'dn-discute', resultat: 'obtenu', prix_obtenu: 100, note: '3 déc. email envoyé ; refus par téléphone le 5' } }]);
  await expect(page.getByText('Résultat enregistré', { exact: true }).first()).toBeVisible();
  await page.getByText('Voir toutes les lignes', { exact: true }).click(); // une ligne terminée sort du filtre « en cours »
  await expect(ligne(page, 'dn-discute').locator('[data-role="neg-pastille"]')).toHaveText('Terminé');
  await expect(ligne(page, 'dn-discute').locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(ligne(page, 'dn-discute').locator('[data-role="note"]')).toHaveText('Note : 3 déc. email envoyé ; refus par téléphone le 5');
  await capturer(page, info, 'NS5-note-du-resultat');
});

test('NS6 « Accord obtenu » et « Refusée » : pas de note de suivi (la note appartient au résultat, lien « changer » : la fenêtre s’ouvre sur la note du résultat) ; « Terminée » sans résultat garde sa note, en lecture seule (aucun bouton pour l’écrire)', async ({ page }, info) => {
  const sansResultat = ligneNeg({ decision_id: 'dn-fermee', article_fournisseur_id: 'art-fermee', designation: 'Parpaing 20', etat: 'terminee', terminee_sans_resultat: true, decision_archivee_le: `${jour(-2)}T10:00:00Z`, fin_le: jour(-2), en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null });
  const suivis = ['dn-ciment', 'dn-enduit', 'dn-fermee'].map((id) => ({ ...SUIVI_SABLE, decision_id: id, note_suivi: `note de suivi de ${id}` }));
  await poserBase(page, { negociations: [...jeuNegociations(), sansResultat], suivis });
  await ouvrirEcran(page);
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click(); // tous les états
  for (const id of ['dn-ciment', 'dn-enduit']) await expect(ligne(page, id).locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(ligne(page, 'dn-fermee').locator('[data-role="note-suivi"]')).toHaveText('Note : note de suivi de dn-fermee');
  await expect(ligne(page, 'dn-fermee').locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await ligne(page, 'dn-fermee').scrollIntoViewIfNeeded();
  await capturer(page, info, 'NS6-terminee-lecture-seule');
  await ligne(page, 'dn-ciment').locator('[data-action="changer-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue(/\d/);
  await expect(f.locator('[data-champ="note"]')).toHaveValue(NOTE_LONGUE);
});

test('NS7 l’export de la table a une colonne « Note de suivi » à la fin (la note affichée) ; (la sauvegarde « Décisions » et ses trois colonnes : test C2 et NS5 en node)', async ({ page }, info) => {
  const suivis = [SUIVI_SABLE, { ...SUIVI_SABLE, decision_id: 'dn-ciment', article_fournisseur_id: 'art-ciment', note_suivi: 'note avant l’accord' }];
  await poserBase(page, { suivis });
  await ouvrirEcran(page);
  await ecran(page).locator('.pastille-filtre .pastille-retrait').click();
  const [t1] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  const contenu = (await readFile(await t1.path(), 'utf8')).replace(/^﻿/, '');
  const [entete, ...corps] = contenu.split('\n').filter(Boolean);
  expect(entete.split(';').at(-1).trim()).toBe('Note de suivi');
  const cases = (re) => corps.find((l) => re.test(l)).split(';');
  expect(cases(/^"?Sable 0\/4/).at(-1).replace(/"/g, '').trim()).toBe('3 déc. email envoyé');
  expect(cases(/^"?Ciment CEM II/).at(-1).replace(/"/g, '').trim()).toBe('', 'un accord : la note de suivi n’est pas répétée à côté de la note du résultat');
});

test('NS8 base sans 053 : la note seule est refusée avec une phrase vraie, la fenêtre reste ouverte et la saisie est gardée ; le reste marche (un résultat s’enregistre) ; vue des notes en panne : la page se lit, sans note et sans phrase fausse', async ({ page }, info) => {
  await poserBase(page, { refus: { code: 'pas_installe', message: 'Cette fonction n’est pas encore installée dans votre base.' } });
  await ouvrirEcran(page);
  await expect(lignes(page).first()).toBeVisible();
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('La note seule n’est pas encore installée dans la base de cette maison. Ta note n’est pas perdue : réessaie plus tard, ou clos la négociation avec un prix.');
  await expect(f.locator('[data-erreur="fenetre"]')).not.toContainText('accepter le nouveau prix');
  await expect(f).toBeVisible();
  await expect(f.locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
  await capturer(page, info, 'NS8-sans-053');
});

test('NS8b vue des notes en panne (500) : la table s’affiche, aucune note, aucune phrase d’erreur', async ({ page }, info) => {
  await poserBase(page, { panneSuivi: true, suivis: [SUIVI_SABLE] });
  await ouvrirEcran(page);
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  await capturer(page, info, 'NS8-lecture-en-panne');
});

test('NS9 ligne des titres : le texte en haut (deux lignes au plus, trois pour « Surcoût sur un an »), et l’entonnoir et le ⓘ sur UNE même ligne du bas, à 2 px près, menu replié ET élargi, avec les textes agrandis de 12 %', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirEcran(page);
  const mesurer = () => ecran(page).locator('thead').evaluate((thead) => {
    const entonnoirs = [...thead.querySelectorAll('.entonnoir-colonne')].map((e) => e.getBoundingClientRect());
    const infos = [...thead.querySelectorAll('.bouton-info')].map((e) => e.getBoundingClientRect());
    const textes = [...thead.querySelectorAll('th .entete-colonne > .tri')].map((e) => { const r = []; const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (!n.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(n); r.push(...[...g.getClientRects()].filter((x) => x.width > 0)); } return { nom: e.textContent.trim().slice(0, 20), haut: Math.min(...r.map((x) => x.top)), bas: Math.max(...r.map((x) => x.bottom)), lignes: r.map((x) => x.top).sort((a, b) => a - b).reduce((n, t, i, l) => (i === 0 || t - l[i - 1] > 5 ? n + 1 : n), 0) }; }); /* lignes : tops regroupés à 5 px près (un sous-titre en petits caractères est plus bas de 2 px sur la même ligne) */
    const hauts = (l) => l.map((r) => r.bottom);
    const icones = [...entonnoirs, ...infos];
    return { entonnoirsBas: hauts(entonnoirs), infosBas: hauts(infos), nbEntonnoirs: entonnoirs.length, textes, hautIcones: Math.min(...icones.map((r) => r.top)) };
  });
  const verifier = async (menu) => {
    const m = await mesurer();
    expect(m.nbEntonnoirs, `entonnoirs (menu ${menu})`).toBeGreaterThanOrEqual(8);
    const tous = [...m.entonnoirsBas, ...m.infosBas];
    expect(Math.max(...tous) - Math.min(...tous), `tous les entonnoirs et les ⓘ ont le même bas (menu ${menu})`).toBeLessThanOrEqual(2);
    for (const t of m.textes) {
      expect(t.lignes, `« ${t.nom} » : trop de lignes (menu ${menu})`).toBeLessThanOrEqual(/^surcoût/i.test(t.nom) ? 3 : 2);
      expect(t.bas, `« ${t.nom} » reste au-dessus de la ligne des icônes (menu ${menu})`).toBeLessThanOrEqual(m.hautIcones + 1);
    }
    const hauts = m.textes.map((t) => t.haut);
    expect(Math.max(...hauts) - Math.min(...hauts), `les textes commencent tous en haut (menu ${menu})`).toBeLessThanOrEqual(12);
  };
  await verifier('replie');
  await capturer(page, info, 'NS9-titres-menu-replie');
  await elargirMenu(page);
  await expect(lignes(page).first()).toBeVisible();
  await verifier('elargi');
  await page.addStyleTag({ content: '.tableau-negociations thead .tri { zoom: 1.12; }' });
  await verifier('elargi +12 %');
  await capturer(page, info, 'NS9-titres-menu-elargi');
});

test('N33 écran Négociations : en-têtes, fenêtre « Filtres » et export disent « Surcoût sur un an », « En jeu » n’est plus écrit', async ({ page }) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(ecran(page).locator('th[data-colonne="en_jeu"] .tri')).toContainText('Surcoût sur un an dernier prix');
  await expect(ecran(page)).not.toContainText(/en jeu/i);
  await page.screenshot({ path: fileURLToPath(new URL('./captures/vue-negociations/N33-surcout.png', import.meta.url)), animations: 'disabled' });
  const [telechargement] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  const fichier = await readFile(await telechargement.path(), 'utf8');
  expect(fichier).toContain('Surcoût sur un an : au dernier prix');
  expect(fichier).not.toMatch(/En jeu/);
  await ecran(page).locator('[data-action="filtres"]').click();
  const filtres = page.locator('.dialogue-filtres');
  await expect(filtres).toContainText('Surcoût sur un an : au prix moyen');
  await expect(filtres).not.toContainText(/en jeu/i);
  await filtres.getByText('Surcoût sur un an : au prix moyen').scrollIntoViewIfNeeded();
  await filtres.screenshot({ path: fileURLToPath(new URL('./captures/vue-negociations/N33-surcout-filtres.png', import.meta.url)), animations: 'disabled' });
});

// ------------------------------------------------------------------ Clore une négociation est toujours explicite (07/12/2026).
const recette = (loc, nom) => (process.env.CAPTURES_RECETTE ? loc.screenshot({ path: `${process.env.CAPTURES_RECETTE}/${nom}.png`, animations: 'disabled' }) : null);

test('1 fenêtre « Résultat de la négociation » : trois boutons, le principal dit le prix tapé, grisé sans prix ; Entrée n’écrit rien ; en correction, pas de « Garder la note »', async ({ page }) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  const boutons = f.locator('.dialogue-pied button');
  await expect(f.getByRole('heading')).toHaveText('Résultat de la négociation');
  await expect(f.locator('input[type="checkbox"]')).toHaveCount(0);
  const prix = f.locator('[data-champ="prix-convenu"]');
  await prix.fill('');
  await expect(boutons.last()).toBeDisabled();
  await expect(boutons.last()).toHaveText(/^✓\s+Clore la négociation$/);
  await prix.fill('94,5');
  await expect(boutons).toHaveText(['Annuler', 'Garder la note, on négocie encore', /^✓\s+Clore la négociation à 94,50\s€$/]);
  await prix.press('Enter');
  await expect(f).toBeVisible();
  expect(await actionsFaites(page)).toEqual([]);
  await recette(f, '1-fenetre-resultat');
  await boutons.last().click();
  await expect(f).toBeHidden();
  await ligne(page, 'dn-discute').locator('[data-action="changer-resultat"]').click();
  await expect(boutons).toHaveText(['Annuler', /^✓\s+Corriger le prix : 94,50\s€$/]);
  await recette(f, '1-fenetre-correction');
});

test('2 carte avec une négociation ouverte : « Accepter le prix et clore la négociation » demande d’abord ; « Annuler » n’écrit rien', async ({ page }) => {
  await poserBase(page, { negociations: [negTreillis()] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await zone.locator('[data-action="hausse-changer"]').click();
  const accepter = zone.locator('[data-decision="acceptee"]');
  await expect(accepter).toHaveText('✓ Accepter le prix et clore la négociation');
  await recette(zone, '2-carte-bouton');
  await accepter.click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('La négociation sera close, sans retour possible.');
  await recette(d, '2-carte-confirmation');
  await d.getByRole('button', { name: 'Annuler' }).click();
  expect(await actionsFaites(page)).toEqual([]);
  await accepter.click();
  await d.getByRole('button', { name: 'Accepter le prix et clore la négociation' }).click();
  await expect.poll(async () => (await actionsFaites(page)).map((a) => `${a.action}:${a.corps.decision}`)).toEqual(['decider_hausse:acceptee']);
});

test('3 carte : « À négocier » qui remplace une négociation terminée demande d’abord ; « Annuler » n’écrit rien', async ({ page }) => {
  const hausses = jeuTableauAchats(jour).v_hausses_etat.map((x) => (x.decision_id === 'dec-treillis' ? { ...x, a_traiter: true } : x));
  await poserBase(page, { hausses, negociations: [negTreillis({ etat: 'negociee', resultat: 'obtenu', prix_obtenu: 66, saisi_le: `${jour(-12)}T10:00:00Z` })] });
  await ouvrirCarte(page, 'art:art-treillis');
  await zoneHausse(page, 'art-treillis').locator('[data-decision="a_negocier"]').click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('L’ancienne négociation sera remplacée et ses économies ne compteront plus.');
  await recette(d, '3-carte-confirmation');
  await d.getByRole('button', { name: 'Annuler' }).click();
  expect(await actionsFaites(page)).toEqual([]);
});


test('1 le prix écrit sur le bouton est celui qui part : jusqu’à 4 décimales, comme la case', async ({ page }) => {
  await poserBase(page);
  await ouvrirEcran(page);
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  const principal = f.locator('.dialogue-pied button').last();
  await f.locator('[data-champ="prix-convenu"]').fill('1234,5');
  await expect(principal).toHaveText(/ à 1234,50\s€$/);
  await f.locator('[data-champ="prix-convenu"]').fill('12,345678');
  await expect(principal).toHaveText(/ à 12,3457\s€$/);
  await principal.click();
  await expect(f).toBeHidden();
  expect((await actionsFaites(page))[0].corps.prix_obtenu).toBe(12.3457);
});

test('2 carte sans les négociations lues : une décision « À négocier » demande la confirmation de clôture', async ({ page }) => {
  await poserBase(page, { negociations: undefined });
  await page.addInitScript(() => { window.__mode.negociations = undefined; });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await zone.locator('[data-action="hausse-changer"]').click();
  const accepter = zone.locator('[data-decision="acceptee"]');
  await expect(accepter).toHaveText('✓ Accepter le prix et clore la négociation');
  await accepter.click();
  await expect(page.getByRole('dialog')).toContainText('La négociation sera close, sans retour possible.');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  expect(await actionsFaites(page)).toEqual([]);
});

// ------------------------------------------------------------------ La carte d'un article (07/12/2026, dessin validé) : contacter, note, liens du bas
const DOSSIER_CARTE = process.env.CAPTURES_CARTE ? `${process.env.CAPTURES_CARTE.replace(/\/?$/, '/')}` : `${DOSSIER}carte-`;
async function capturerCarte(page, info, id, nom) {
  await page.waitForTimeout(500);
  await carteArticle(page, id).screenshot({ path: `${DOSSIER_CARTE}${nom}-${info.project.name}.png`, animations: 'disabled' });
}
const bas = (page, id) => carteArticle(page, id).locator('[data-role="carte-pied"]');
const discussionTreillis = (x = {}) => ({ ...discussionDe(negTreillis()), ...x });

test('C1 carte « À décider » : « Contacter le fournisseur » grisé avec la raison ; « Ouvrir la facture » du dernier prix et « Fiche du fournisseur » en bas', async ({ page }, info) => {
  await poserBase(page, { negociations: [] });
  await ouvrirCarte(page, 'ref:ref-rond');
  const zone = zoneHausse(page, 'art-rond');
  await expect(zone.locator('[data-action="contacter-groupe"]')).toBeDisabled();
  await expect(zone.locator('[data-role="carte-raison"]')).toHaveText('Marque d’abord l’article « À négocier ».');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(2);
  await expect(bas(page, 'art-rond').locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\//);
  await expect(bas(page, 'art-rond').locator('[data-role="fiche-fournisseur"]')).toHaveAttribute('href', /achatsfactures\/fournisseur\//);
  await capturerCarte(page, info, 'art-rond', 'C1-a-decider');
});

test('C2 carte « À négocier » : accepter actif (clôture), « À négocier » grisé avec la phrase, le texte à copier s’ouvre DANS la carte sans case ni « Préparer l’appel » ; « C’est fait » et la note passent par les portes', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()], discussions: [discussionTreillis({ facture_origine_id: 'fa2001', facture_origine_numero: 'F-2041', facture_origine_date: jour(-8), prix_facture_origine: 70, prix_reference_garde: 65 })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone.locator('[data-decision="acceptee"]')).toBeEnabled();
  await expect(zone.locator('[data-decision="acceptee"]')).toHaveText('✓ Accepter le prix et clore la négociation');
  await expect(zone.locator('button[data-decision="a_negocier"]')).toBeDisabled();
  await expect(zone.locator('[data-role="carte-raison"]')).toHaveText('Déjà « À négocier » : « changer » permet de revenir sur la décision.');
  await expect(zone.locator('[data-action="preparer-appel"]')).toHaveCount(0);
  await expect(bas(page, 'art-treillis').locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fa2001/);
  await capturerCarte(page, info, 'art-treillis', 'C2-a-negocier');
  await zone.locator('[data-action="contacter-groupe"]').click();
  const texte = zone.locator('[data-role="texte-contact"]');
  await expect(texte).toHaveValue(/Votre facture F-2041 .* compte le Treillis soudé ST25/);
  await expect(zone.locator('[data-role="case-article"]')).toHaveCount(0);
  await expect(zone.locator('[data-action="contact-fait"]')).toHaveText('✓ C’est fait, je l’ai contacté');
  await capturerCarte(page, info, 'art-treillis', 'C2-texte-ouvert');
  await zone.locator('[data-action="contact-fait"]').click();
  await zone.locator('[data-champ="note-globale"]').fill('Rappeler jeudi pour la remise.');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('En discussion');
  await zone.locator('[data-action="enregistrer-note-globale"]').click();
  await expect(zone.locator('[data-role="hausse-note"]')).toHaveText('Note : Rappeler jeudi pour la remise.');
  await expect(zone.locator('[data-action="contacter-groupe"]')).toBeEnabled();
  await expect(zone.locator('[data-action="noter-resultat"]')).toBeVisible();
  expect((await page.evaluate(() => window.__actions)).map((a) => a.action)).toEqual(['noter_contact_decision', 'noter_suivi_decision']);
  await capturerCarte(page, info, 'art-treillis', 'C2-en-discussion-note');
});

test('C3 carte « En discussion » sans note ni facture d’origine : « Note : – ⓘ », « Ouvrir la facture » retombe sur celle du dernier prix, la fiche du fournisseur reste', async ({ page }, info) => {
  await poserBase(page, { negociations: [negTreillis()], discussions: [discussionTreillis({ etat: 'en_discussion', contacte_le: `${jour(-2)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr' })] });
  await ouvrirCarte(page, 'art:art-treillis');
  const zone = zoneHausse(page, 'art-treillis');
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('En discussion');
  await expect(zone.locator('[data-action="contacter-groupe"]')).toBeEnabled();
  await expect(zone.locator('[data-role="hausse-note"]')).toContainText('Note : –');
  await expect(bas(page, 'art-treillis').locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/(?!fa2001)/);
  await expect(bas(page, 'art-treillis').locator('[data-role="facture-absente"]')).toHaveCount(0);
  await expect(bas(page, 'art-treillis').locator('[data-role="fiche-fournisseur"]')).toBeVisible();
  await capturerCarte(page, info, 'art-treillis', 'C3-sans-facture');
});

test('LARGEUR « À négocier » à 900 px de fenêtre : « Article » reste lisible, le tableau défile dans son cadre, pas la page', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await poserBase(page);
  await ouvrirEcran(page);
  await expect(lignes(page).first()).toBeVisible();
  await expect.poll(() => page.locator('.tableau-negociations th[data-colonne="article"]').evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(200);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});
