// Faux réseau de l'onglet « Prix et hausses » pour les tests de la page à vues (PR P9) : copie fidèle EXPORTÉE de `poserBase` de tests/e2e/tableauachats.spec.js (qui n'est pas modifié ; modes
// panne, pannePrix, vide, plafond, hausses, c8, calcul, sansHausses, poidsAbsent, refusHausse, lignesEnPlus, evolutionEnPlus, `window.__actions` pour la porte), plus : les lectures des négociations
// (v_negociations, v_discussions, comme tests/e2e/tableauachats-negociations.spec.js), un mode `negociationsLentes` (la réponse attend `window.__libererNegociations()`), un mode `plafondPrix`
// (v_td_prix_lignes plafonnée) et un jeu qui contient tous les cas de la page à vues. Aucun crochet d'autres écrans. Données inventées (dépôt public) : fournisseurs de fixtures/achats/tableauachats.js.
import { ecrireDocument, jour } from './outils.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { jeuTableauAchats, haussesLigne } from '../fixtures/achats/tableauachats.js';
import { FICHE, ligneNeg, discussionDe } from './_faux-reseau-negociations.js';

export { FICHE };

const ROND = { id: 'art-rond', refId: 'ref-rond', coef: 0.62 };
const ROND_N = { id: 'art-rond-negoce', refId: 'ref-rond', coef: 0.62 };
const VIS = { id: 'art-vis' };
const TREILLIS = { id: 'art-treillis' };
const BETON = { id: 'art-beton' };

/** Un article de plus dans le groupe « Rond à béton 10 mm », acheté UNE seule fois (sa variation n'est pas calculable : « – ⓘ »). */
export const ARTICLE_UNE_DATE = () => ({
  fiche: { article_fournisseur_id: 'art-rond-x', fournisseur: 'Quincaillerie Fictive', reference_fournisseur: 'RX10', designation: 'Rond béton 10 (lot)', unite: 'barre', article_reference_id: 'ref-rond', libelle_reference: 'Rond à béton 10 mm', unite_reference: 'kg', coefficient: 0.62, rapproche: true, origine_rapprochement: 'valide' },
  ligne: { ligne_id: 'li-x-001', facture_id: 'fa-x', numero: 'F-9001', date_prix: jour(-12), fournisseur: 'Quincaillerie Fictive', etablissement_id: null, nom_agence: null, ville: null, chantier_id: null, chantier: null, article_fournisseur_id: 'art-rond-x', reference_fournisseur: 'RX10', designation: 'Rond béton 10 (lot)', unite: 'barre', unite_normalisee: 'barre', quantite: 10, montant_ht: 70, prix_net: 7, article_reference_id: 'ref-rond', libelle_reference: 'Rond à béton 10 mm', unite_reference: 'kg', coefficient: 0.62, prix_unite_reference: 4.34, rapproche: true, origine_rapprochement: 'valide' },
});
/** `n` articles de plus, sans groupe, achetés une fois (pour avoir une 2e page : 20 lignes par page). Noms inventés. */
export function articlesEnPlus(n = 22) {
  const evolution = [], lignes = [];
  for (let i = 1; i <= n; i += 1) {
    const id = `art-p-${String(i).padStart(2, '0')}`;
    const fiche = { article_fournisseur_id: id, fournisseur: 'Quincaillerie Fictive', reference_fournisseur: null, designation: `Fixation ${String(i).padStart(2, '0')}`, unite: 'boîte', article_reference_id: null, libelle_reference: null, unite_reference: null, coefficient: null, rapproche: false, origine_rapprochement: null };
    evolution.push(fiche);
    lignes.push({ ligne_id: `li-p-${i}`, facture_id: `fa-p-${i}`, numero: `F-8${String(i).padStart(3, '0')}`, date_prix: jour(-20), fournisseur: 'Quincaillerie Fictive', etablissement_id: null, nom_agence: null, ville: null, chantier_id: null, chantier: null,
      article_fournisseur_id: id, reference_fournisseur: null, designation: fiche.designation, unite: 'boîte', unite_normalisee: 'boîte', quantite: 1, montant_ht: 1, prix_net: 1, article_reference_id: null, libelle_reference: null, unite_reference: null, coefficient: null, prix_unite_reference: null, rapproche: false, origine_rapprochement: null });
  }
  return { evolutionEnPlus: evolution, lignesEnPlus: lignes };
}

/**
 * Le jeu de la page à vues : « À décider » = le rond de l'Aciers et le rond du Négoce (un seul groupe, 2 articles) ; « À négocier » = le treillis (décision « À négocier », aucune négociation lue) ;
 * « En discussion » = les vis (négociation lue, fournisseur contacté) ; le béton est en baisse (aucune décision) ; le groupe « Rond à béton 10 mm » a un 3e article acheté une seule date.
 */
export function modesDeLaPageAVues() {
  const hausses = [
    haussesLigne(ROND, { nb_dates: 3, date_premier: jour(-300), date_dernier: jour(-20), prix_premier: 3.1, prix_dernier: 3.72, variation_pct: 20, en_hausse: true, a_traiter: true }),
    haussesLigne(ROND_N, { nb_dates: 2, date_premier: jour(-100), date_dernier: jour(-10), prix_premier: 3.4, prix_dernier: 3.534, variation_pct: 3.94, en_hausse: true, a_traiter: true }),
    haussesLigne(TREILLIS, { nb_dates: 2, date_premier: jour(-60), date_dernier: jour(-8), prix_premier: 65, prix_dernier: 70, variation_pct: 7.69, en_hausse: true, a_traiter: false,
      decision_id: 'dec-treillis', decision: 'a_negocier', prix_decision: 70, date_prix_decision: jour(-8), decide_par: 'achats@exemple.test', decide_le: `${jour(-2)}T09:00:00Z` }),
    haussesLigne(VIS, { nb_dates: 2, date_premier: jour(-90), date_dernier: jour(-30), prix_premier: 7, prix_dernier: 8, variation_pct: 14.3, en_hausse: true, a_traiter: false,
      decision_id: 'dec-vis', decision: 'a_negocier', prix_decision: 8, date_prix_decision: jour(-30), decide_par: 'achats@exemple.test', decide_le: `${jour(-5)}T09:00:00Z` }),
    haussesLigne(BETON, { nb_dates: 3, date_premier: jour(-200), date_dernier: jour(-40), prix_premier: 110, prix_dernier: 100, variation_pct: -9.09, en_hausse: false, a_traiter: false }),
  ];
  const c8 = {
    periode: 12,
    cartes: [
      { article_fournisseur_id: 'art-rond', periode_mois: 12, prix_dernier: 3.72, date_dernier: jour(-20), montant_periode: 1650, nb_achats_periode: 3, article_moins_cher_id: 'art-rond-negoce', fournisseur_moins_cher: 'Négoce Imaginaire', prix_moins_cher: 3.534, date_moins_cher: jour(-10), ecart_moins_cher_pct: 5.26, surcout_an: 84.6 },
      { article_fournisseur_id: 'art-rond-negoce', periode_mois: 12, prix_dernier: 3.534, date_dernier: jour(-10), montant_periode: 585, nb_achats_periode: 2, article_moins_cher_id: null, fournisseur_moins_cher: null, prix_moins_cher: null, date_moins_cher: null, ecart_moins_cher_pct: null, surcout_an: null },
    ],
    aTraiter: [{ article_fournisseur_id: 'art-rond' }, { article_fournisseur_id: 'art-rond-negoce' }],
  };
  const negociations = [ligneNeg({ decision_id: 'dec-vis', article_fournisseur_id: 'art-vis', designation: 'Vis inox 5x50 (boîte)', fournisseur_id: 'f-quinc', fournisseur: 'Quincaillerie Fictive', en_jeu_an: 80, en_jeu_an_moyen: 60, surcout_an: 80, surcout_an_moyen: 60, depuis: jour(-5) })];
  const discussions = negociations.map((n) => ({ ...discussionDe(n), etat: 'en_discussion', contacte_le: `${jour(-2)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr', prix_reference_garde: 7 }));
  return { hausses, c8, negociations, discussions, ...articlesDeLaPageAVues() };
}
function articlesDeLaPageAVues() {
  const x = ARTICLE_UNE_DATE();
  return { evolutionEnPlus: [x.fiche], lignesEnPlus: [x.ligne] };
}

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `modes` complète (ou remplace) `modesDeLaPageAVues()` : panne, pannePrix, vide, plafond (v_td_factures), plafondPrix (v_td_prix_lignes),
 * hausses, sansHausses (v_hausses_etat absente), c8 (absent : v_hausses_a_traiter en 404), calcul, poidsAbsent, refusHausse, lignesEnPlus, evolutionEnPlus, negociations (lignes de v_negociations ;
 * `null` = vue absente), discussions, negociationsLentes (les deux vues attendent window.__libererNegociations()). Les décisions passent par POST /action/decider_hausse (window.__actions).
 */
export async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, modes.preferences ?? {}); // PR P8 : la fausse porte des préférences (aucune préférence par défaut)
  const jeu = jeuTableauAchats(jour);
  const m = { ...modesDeLaPageAVues(), ...modes };
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const pref = window.__fauxPreferences?.traiter(u, init);
        if (pref) return pref;
        window.__requetes.push({ hote: u.hostname, chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method, autorisation: (init.headers || {}).Authorization });
        if (u.pathname.startsWith('/action/')) {
          if (u.pathname.endsWith('/suggerer_negociation')) { const c = JSON.parse(init.body || '{}'); (window.__propositions ??= []).push(c); const p = await window.__fausseProposition?.(c); return p ? rep(p.statut, p.corps) : rep(404, { code: 'pas_installe', message: 'pas installé' }); } // étape 3 : une lecture ; sans fausse porte, une base pas encore à jour
          // E5 (27/12/2026) : l'état de la boîte d'envoi des e-mails et le suivi des envois sont des LECTURES (comme la proposition) : ici, une boîte pas branchée et aucun envoi.
          if (u.pathname.endsWith('/courriel_etat')) return rep(200, { ok: true, branche: false, de: null, restant_aujourd_hui: null });
          if (u.pathname.endsWith('/courriel_suivi')) return rep(200, { ok: true, envois: [] });
          const corps = JSON.parse(init.body || '{}');
          window.__actions.push({ action: u.pathname.slice('/action/'.length), corps, autorisation: (init.headers || {}).Authorization });
          if (window.__mode.refusHausse) return rep(409, window.__mode.refusHausse);
          if (window.__mode.retarderDecision) await new Promise((r) => { window.__libererDecision = r; });
          if (u.pathname.endsWith('/noter_resultat_decision')) { // un résultat noté met les deux lignes à jour comme la base (voir tableauachats-negociations.spec.js)
            const n = (window.__mode.negociations ?? []).find((x) => x.decision_id === corps.decision_id), d = (window.__mode.discussions ?? []).find((x) => x.decision_id === corps.decision_id);
            const fin = corps.resultat === 'obtenu';
            if (n) Object.assign(n, fin ? { etat: 'negociee', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu } : { etat: 'refusee', resultat: 'refuse' });
            if (d) Object.assign(d, fin ? { etat: 'accord', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu } : { etat: 'refusee', resultat: 'refuse' });
          }
          // La base prend la décision : l'article quitte « à décider » (le chiffre du menu, relu, baisse comme chez le vrai serveur).
          const art = corps.article_fournisseur_id ?? corps.articleId ?? corps.article_id;
          if (art && window.__mode.c8?.aTraiter) window.__mode.c8 = { ...window.__mode.c8, aTraiter: window.__mode.c8.aTraiter.filter((x) => x.article_fournisseur_id !== art) };
          // `creerNegociation` : comme la base, « À négocier » fait naître la négociation de cette décision.
          if (window.__mode.creerNegociation && (corps.decision === 'a_negocier' || u.pathname.endsWith('/ouvrir_negociation'))) {
            const id = `dec-${window.__actions.length}`, k = window.__mode.creerNegociation;
            window.__mode.negociations = [...window.__mode.negociations, { ...k.negociation, decision_id: id }];
            window.__mode.discussions = [...window.__mode.discussions, { ...k.discussion, decision_id: id }];
          }
          return rep(200, { ok: true, decision_id: `dec-${window.__actions.length}` });
        }
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        if (window.__mode.panneNegociations && (vue === 'v_negociations' || vue === 'v_negociations_etats' || vue === 'v_discussions')) return rep(400, { message: 'panne simulée' });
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
        // M5 : la lecture des lignes de prix plafonnée (20 pages) : `donnees.tronque` des prix devient vrai.
        if (window.__mode.plafondPrix && vue === 'v_td_prix_lignes') {
          const modele = donnees.v_td_prix_lignes[0];
          const part = Array.from({ length: lot }, (_, i) => ({ ...modele, ligne_id: `plafond-prix-${debut + i}` }));
          return rep(200, part, { 'Content-Range': `${debut}-${debut + lot - 1}/500000` });
        }
        if (vue === 'v_hausses_etat' || vue === 'v_decisions_hausses') {
          if (window.__mode.sansHausses) return rep(404, { code: '42P01', message: 'relation inconnue' });
          if (vue === 'v_hausses_etat' && window.__mode.hausses) return rep(200, window.__mode.hausses, { 'Content-Range': `0-${window.__mode.hausses.length - 1}/${window.__mode.hausses.length}` });
        }
        // `menuADecider` : le chiffre « Négociations » du menu (07/12/2026) lit les « À décider » (aucun ici).
        if (vue === 'v_hausses_a_traiter' && window.__mode.menuADecider) return rep(200, [], { 'Content-Range': '*/0' });
        if (window.__mode.c8 && (vue === 'v_reglages_achats' || vue === 'v_hausses_cartes' || vue === 'v_hausses_a_traiter')) {
          if (vue === 'v_hausses_cartes' && window.__mode.panneCartes) return rep(500, { message: 'panne simulée' });
          const l8 = vue === 'v_reglages_achats' ? [{ periode_mois: window.__mode.c8.periode }] : vue === 'v_hausses_cartes' ? window.__mode.c8.cartes : window.__mode.c8.aTraiter;
          return rep(200, l8, { 'Content-Range': l8.length ? `0-${l8.length - 1}/${l8.length}` : '*/0' });
        }
        // Négociations : v_negociations et v_discussions (états). `null` = vue absente (404). Lentes : la réponse attend window.__libererNegociations().
        // 106 (P3) : la vue légère v_negociations_etats rend les mêmes lignes que v_negociations, avec les mêmes pannes et la même lenteur.
        if (vue === 'v_negociations' || vue === 'v_negociations_etats' || vue === 'v_negociations_a_traiter' || vue === 'v_discussions' || vue === 'v_discussions_resultats' || vue === 'v_discussions_suivi') {
          if (window.__mode.negociationsLentes && (vue === 'v_negociations' || vue === 'v_negociations_etats' || vue === 'v_discussions')) await new Promise((r) => { (window.__attentesNeg ??= []).push(r); window.__libererNegociations = () => { window.__mode.negociationsLentes = false; window.__attentesNeg.splice(0).forEach((f) => f()); }; });
          const liste = vue === 'v_negociations' || vue === 'v_negociations_etats' || vue === 'v_negociations_a_traiter' ? window.__mode.negociations : vue === 'v_discussions' || vue === 'v_discussions_resultats' ? window.__mode.discussions : [];
          if (!liste) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const lignesN = vue === 'v_negociations_a_traiter' ? liste.filter((x) => x.etat === 'a_negocier').map((x) => ({ decision_id: x.decision_id })) : vue === 'v_discussions_resultats' ? [] : liste;
          const partN = lignesN.slice(debut, debut + lot);
          return rep(200, partN, { 'Content-Range': partN.length ? `${debut}-${debut + partN.length - 1}/${lignesN.length}` : `*/${lignesN.length}` });
        }
        if (vue === 'v_hausses_calcul_surcout' || vue === 'v_hausses_surcout_lignes') {
          const k = window.__mode.calcul;
          if (!k) return rep(404, { code: '42P01', message: 'relation inconnue' });
          if ((vue === 'v_hausses_calcul_surcout' && k.panne) || (vue === 'v_hausses_surcout_lignes' && k.panneDetail)) return rep(500, { message: 'panne simulée' });
          const lk = (vue === 'v_hausses_calcul_surcout' ? k.lignes : k.detail) ?? [];
          return rep(200, lk, { 'Content-Range': lk.length ? `0-${lk.length - 1}/${lk.length}` : '*/0' });
        }
        // `tables` : des tables entières données par un test (la fiche d'un article, « Prix en hausse »).
        if (window.__mode.tables?.[vue]) { const t = window.__mode.tables[vue].slice(debut, debut + lot); return rep(200, t, { 'Content-Range': t.length ? `${debut}-${debut + t.length - 1}/${window.__mode.tables[vue].length}` : `*/${window.__mode.tables[vue].length}` }); }
        const enPlus = vue === 'v_td_prix_lignes' ? window.__mode.lignesEnPlus : vue === 'v_td_prix_evolution' ? window.__mode.evolutionEnPlus : null;
        const lignes = enPlus ? [...donnees[vue], ...enPlus] : donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        const part = lignes.slice(debut, debut + lot);
        return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, [jeu, m]);
}
