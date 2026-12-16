// Faux réseau de l'écran « Négociations » pour les tests de la page à vues (PR P7) : copie fidèle EXPORTÉE de `poserBase` de tests/e2e/tableauachats-negociations.spec.js (qui n'est pas modifié),
// plus la lecture des fiches des fournisseurs (table `fournisseurs`, lue par l'onglet du fournisseur) et une panne simulée `fournisseursEnPanne`. Aucun crochet de Factures (`__pileFactures`, `__facturesVues`).
// Fausses données inventées (dépôt public) : fournisseurs f-aciers, f-beton, f-quinc.
import { ecrireDocument, jour } from './outils.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
/** Les fiches des trois fournisseurs du jeu (id, siren inventé, nom, statut). */
export const FOURNISSEURS_FICHES = () => [
  { id: 'f-aciers', siren: '500000005', nom: 'Aciers Essai SAS', statut: 'actif' },
  { id: 'f-beton', siren: '500000013', nom: 'Béton Exemple SARL', statut: 'actif' },
  { id: 'f-quinc', siren: '500000021', nom: 'Quincaillerie Fictive', statut: 'actif' },
];

/** Une ligne de v_negociations (les colonnes de la migration 048), au format de la base. */
export function ligneNeg(x) {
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
export const jeuNegociations = () => [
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
export const EXTRA_DISCUSSIONS = () => ({
  'dn-ciment': { facture_origine_id: 'fa1042', facture_origine_numero: 'FA-1042', facture_origine_date: jour(-5), ligne_origine_id: 'l1', prix_facture_origine: 105, quantite_origine: 10, ecart_demande: 50, prix_reference_garde: 100, somme_remboursee: 50 },
  'dn-sable': { facture_origine_id: 'fa2001', facture_origine_numero: 'FA-2001', facture_origine_date: jour(-4), ligne_origine_id: 'l2', prix_facture_origine: 40, quantite_origine: 10, ecart_demande: 40, prix_reference_garde: 36 },
  'dn-discute': { etat: 'en_discussion', contacte_le: `${jour(-2)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr', prix_reference_garde: 80 },
});
/** La ligne de v_discussions d'une négociation : déduite de v_negociations (comme le ferait la base), plus ses données propres. */
export const discussionDe = (n) => ({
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
export async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, modes.preferences ?? {}); // PR P8 : la fausse porte des préférences (aucune préférence par défaut)
  const jeu = jeuTableauAchats(jour);
  const m = { negociations: jeuNegociations(), fournisseurs: FOURNISSEURS_FICHES(), ...modes };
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
        const pref = window.__fauxPreferences?.traiter(u, init);
        if (pref) return pref;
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
        // 106 (P3) : la vue légère v_negociations_etats rend les mêmes lignes que v_negociations (le navigateur ne lit que ses douze colonnes) ; mêmes pannes, même absence.
        if (vue === 'v_negociations' || vue === 'v_negociations_etats' || vue === 'v_negociations_a_traiter') {
          if (window.__mode.panneNegociations) return rep(500, { message: 'panne simulée' });
          if (!window.__mode.negociations) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const toutes = window.__mode.negociations;
          const lignes = vue !== 'v_negociations_a_traiter' ? toutes : toutes.filter((x) => x.etat === 'a_negocier').map((x) => ({ decision_id: x.decision_id }));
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
        // Le chiffre « Négociations » du menu (07/12/2026) lit aussi les « À décider » : ici aucun.
        if (vue === 'v_hausses_a_traiter') return page1([]);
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
        // P7 : `panneDepenses` : la lecture des dépenses par fournisseur échoue (les lettres suivent l'ordre alphabétique et l'écran le dit, M11).
        if (vue === 'v_td_fournisseurs_factures' && window.__mode.panneDepenses) return rep(500, { message: 'panne simulée' });
        // P7 : la fiche d'un fournisseur (onglet ouvert par un clic de ligne) lit la table `fournisseurs` ; `fournisseursEnPanne` : 500 ; `fournisseurs` : les fiches (id, siren, nom, statut).
        if (vue === 'fournisseurs') {
          if (window.__mode.fournisseursEnPanne) return rep(500, { message: 'panne simulée' });
          return page1(window.__mode.fournisseurs ?? []);
        }
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        return page1(lignes);
      },
    };
  }, [jeu, m]);
}
