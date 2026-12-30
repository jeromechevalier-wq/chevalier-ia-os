// Faux réseau du module Achats « Factures » pour les tests de la page facture-dev (PR P2) : copie fidèle de celui de achatsfactures.spec.js (qui n'est pas modifié), exportée.
// La base et le webhook sont un faux réseau posé par le crochet de test `window.__accesBase` (émulateurs seulement). Données inventées : tests/_donnees-achatsfactures.js. Dépôt public.
import { listeComplete } from '../_donnees-achatsfactures.js';
import { poserFauxPreferences } from './_faux-preferences.js';
export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });
// Lignes de la table `factures` (les colonnes de la base, sans les jointures : le module les rattache lui-même).
const CHANTIER_DE = { a1: 'c1', a12: 'c1', a13: 'c2', h1: 'c1', h8: 'c2' };
export const LIGNES_TABLE = () => {
  const lignes = listeComplete().map((f) => { const { chantiers, etablissements_fournisseur, ...r } = f; return { ...r, chantier_id: CHANTIER_DE[f.id] ?? null, etablissement_id: null }; });
  const modele = lignes.find((l) => l.id === 'h1');
  // Un avoir accepté de 20 € : il se SOUSTRAIT dans le total de la colonne « Acceptées ».
  lignes.push({ ...modele, id: 'av1', numero: 'AV-1', numero_normalise: 'AV-1', type_document: 'avoir', montant_ht: 16.67, montant_tva: 3.33, montant_ttc: 20, fournisseur: 'Bricolo Dépôt', date_facture: '2026-11-21', extraction: null });
  return lignes;
};
/** 251 : on ne supprime qu'une facture rejetée : la même liste, avec ces factures rejetées. */
export const avecRejetees = (...ids) => LIGNES_TABLE().map((f) => (ids.includes(f.id) ? { ...f, statut: 'refusee', motif_refus: 'Erreur : essai', date_decision: '2026-12-20T09:00:00Z', decide_par: 'alice@exemple.test' } : f));
export const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline' }, { id: 'c2', nom: 'Atelier Lorvan' }];
export const NB_LIGNES = { a1: 3, a12: 1 };

/**
 * Faux réseau + badge simulé, posés AVANT le chargement de la page. `options` : { factures, favoris, lectureEnPanne, analysesEnPanne, refus, tronque, preferences }.
 * `preferences` (PR P8) : les options de la fausse porte des préférences (_faux-preferences.js) ; sans elle, aucune préférence enregistrée.
 * Les appels reçus sont gardés dans window.__appels ; les données vivent dans window.__faux (les actions les modifient comme le ferait n8n).
 */
export async function poserFauxReseau(page, options = {}) {
  const { preferences = {}, ...reste } = options;
  options = reste;
  await poserFauxPreferences(page, preferences);
  await page.addInitScript(({ factures, chantiers, nbLignes, favoris, lectureEnPanne, analysesEnPanne, refus, tronque, agences, fiches, testsFactures, refusTest, ibansFaux, pageFacture, avancement, recalculControles, supprimes }) => {
    const faux = { avancement: avancement ? structuredClone(avancement) : null, factures: structuredClone(factures), chantiers, favoris: [...favoris], lectureEnPanne, analysesEnPanne, refus, tests: testsFactures ? structuredClone(testsFactures) : null, refusTest, ibansFaux, pageFacture, supprimes: supprimes ? structuredClone(supprimes) : null, cachees: {}, trace: [] };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes, plus = 0) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length + plus}` });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const pref = window.__fauxPreferences?.traiter(u, init);
      if (pref) return pref;
      const corps = init.body ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, hote: u.hostname, chemin: u.pathname, select: u.searchParams.get('select'), corps });
      // PERF1 · P5 : l'action de lecture de la page d'une facture (`pageFacture` : true = la porte la connaît ; false = 404 ; 'panne' = 500 ; 'lent' = 6 s). Elle joue le MÊME plan
      // (js/modules/achatsfactures/lectures-page.js, importé dans la page) contre les fausses tables de ce fichier, par des lectures internes jamais notées dans __appels.
      if (u.pathname === '/action/page_facture' && init.method === 'POST' && !init.interne) {
        const mode = window.__faux.pageFacture;
        if (mode === 'panne') return rep({ code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' }, 500);
        if (mode !== true && mode !== 'lent') return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        if (mode === 'lent') await new Promise((ok) => { setTimeout(ok, 6000); });
        if (!window.__clientPageFacture) {
          const [{ creerClient }] = await Promise.all([import('/js/os/supabase.js')]);
          const interne = (url2, init2 = {}) => fetchImpl(url2, { ...init2, interne: true });
          window.__clientPageFacture = creerClient({ lireConnexion: () => ({ adresseBase: u.origin, clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} }),
            obtenirBadge: async () => ({ jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }), fetchImpl: interne });
        }
        const { jouerPlan } = await import('/js/modules/achatsfactures/lectures-page.js');
        const j = await jouerPlan(window.__clientPageFacture, corps.facture_id);
        window.__faux.pageFactureRendues = (window.__faux.pageFactureRendues ?? 0) + j.rendues;
        return rep({ ok: true, lectures: j.lectures });
      }
      // A2a : la demande de recalcul des contrôles (`recalculControles: true` ouvre le garde ; 'muet' : la porte ne répond jamais).
      if (u.pathname === '/action/recalculer_controles' && init.method === 'POST') return recalculControles === 'muet' ? new Promise(() => {}) : rep({ ok: true, traitees: 0, restantes: 0 });
      if (u.pathname === '/rest/v1/factures') {
        const analyses = (u.searchParams.get('select') ?? '') === 'id,extraction';
        if (analyses) {
          if (faux.analysesEnPanne) return rep({ message: 'panne' }, 500);
          return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        }
        if (faux.lectureEnPanne) return rep({ message: 'panne' }, 500);
        const decalage = Number(u.searchParams.get('offset') ?? 0);
        const lignes = decalage > 0 ? (tronque ? [{ ...faux.factures.find((x) => x.id === 'h2'), id: `suite-${decalage}`, numero: `S-${decalage}`, numero_normalise: `S-${decalage}`, extraction: null }].map(({ extraction, ...r }) => r) : []) : faux.factures.map((f) => { const { extraction, ...r } = f; return r; });
        return tronque ? rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${faux.factures.length + 5000}` }) : liste(lignes);
      }
      if (u.pathname === '/rest/v1/chantiers') return liste(faux.chantiers);
      // Liste des factures (20/12/2026) : la vue de l'avancement (migration 135) ; absente (null) = « relation inconnue », comme une base sans 135 (l'écran se replie).
      if (u.pathname === '/rest/v1/v_factures_avancement_etape') return faux.avancement ? liste(faux.avancement) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/rest/v1/v_factures_avancement') return faux.avancement ? liste(faux.avancement) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      // A64 : la vue des factures de test (036) ; absente (null) = la base répond « relation inconnue », comme une base sans 036.
      if (u.pathname === '/rest/v1/v_factures_test') return faux.tests ? liste(faux.tests) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      const test = /^\/action\/((?:de)?marquer_test_facture)$/.exec(u.pathname);
      if (test && init.method === 'POST') {
        if (!faux.tests) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        if (faux.refusTest) return rep({ code: 'refus_essai', message: faux.refusTest }, 409);
        const voulu = test[1] === 'marquer_test_facture';
        const l = faux.tests.find((x) => x.facture_id === corps.facture_id);
        if (!voulu && l?.par_fournisseur) return rep({ code: 'test_par_fournisseur', message: 'Cette facture est celle d\'un fournisseur de test : elle reste une facture de test.' }, 409);
        if (voulu && !l) faux.tests.push({ facture_id: corps.facture_id, marquee: true, par_fournisseur: false });
        else if (l) l.marquee = voulu;
        faux.tests = faux.tests.filter((x) => x.marquee || x.par_fournisseur);
        return rep({ ok: true });
      }
      // 206 : « Supprimer » avec une trace ; `supprimes: null` (par défaut) = une base sans 206.
      if (u.pathname === '/rest/v1/v_achats_supprimes') return faux.supprimes ? liste(faux.supprimes) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/action/supprimer_facture' && faux.supprimes) {
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (f.statut !== 'refusee') return rep({ code: 'rejeter_avant_supprimer', message: 'Rejette d’abord cette facture, puis supprime-la.' }, 409); // 251
        faux.cachees[f.id] = f;
        faux.factures = faux.factures.filter((x) => x.id !== f.id);
        faux.supprimes.unshift({ objet_type: 'facture', objet_id: f.id, supprime_le: '2026-12-25T09:00:00Z', supprime_par: 'alice@exemple.test', raison: corps.raison ?? null,
          fournisseur: f.fournisseur, numero: f.numero, date_piece: f.date_facture, montant_ttc: f.montant_ttc, nom_fichier: null });
        faux.trace.push({ geste: 'supprimer', facture_id: f.id, raison: corps.raison ?? null, fournisseur: f.fournisseur, numero: f.numero, montant_ttc: f.montant_ttc });
        return rep({ ok: true });
      }
      if (u.pathname === '/action/remettre_facture' && faux.supprimes) {
        faux.factures.push(faux.cachees[corps.facture_id]);
        faux.supprimes = faux.supprimes.filter((x) => x.objet_id !== corps.facture_id);
        faux.trace.push({ ...faux.trace.findLast((x) => x.facture_id === corps.facture_id), geste: 'remettre', raison: null });
        return rep({ ok: true });
      }
      // 29/12/2026 : l'écran « Historique » (on récupère là une pièce supprimée) ; la réponse vient de la VRAIE fonction du serveur, posée par l'essai (`window.__historiqueSuppressions`).
      if (u.pathname === '/action/historique_achats' && window.__historiqueSuppressions) return rep(await window.__historiqueSuppressions(faux.trace));
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(agences ?? []);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(fiches ?? []); // aucune fiche : le filtre garde le nom lu sur chaque facture (A38)
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste([]);
      if (u.pathname === '/rest/v1/lignes_facture') {
        const ids = (u.searchParams.get('facture_id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).filter(Boolean);
        return liste(ids.flatMap((id) => Array.from({ length: nbLignes[id] ?? 0 }, (_, i) => ({ facture_id: id, position: i + 1 }))));
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep(faux.favoris);
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        const i = faux.favoris.findIndex((f) => f.genre === corps.p_genre && f.cle === corps.p_cle);
        if (i >= 0) { faux.favoris.splice(i, 1); return rep(false); }
        faux.favoris.push({ genre: corps.p_genre, cle: corps.p_cle });
        return rep(true);
      }
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      // IBAN faux (019 pas installée) : la porte répond 404 avec le code relation_inconnue (seul cas, avec 403 lecture_refusee, lu comme « liste vide »).
      if (u.pathname === '/rest/v1/ibans_faux' && faux.ibansFaux) return liste(faux.ibansFaux); // A80 : déclarations posées par le test
      if (u.pathname === '/rest/v1/ibans_faux') return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, ...(pageFacture === undefined ? {} : { pageFacture: true }), ...(recalculControles ? { recalculControles: true } : {}) };
  }, { factures: LIGNES_TABLE(), chantiers: CHANTIERS, nbLignes: NB_LIGNES, favoris: [], lectureEnPanne: false, analysesEnPanne: false, refus: '', tronque: false, agences: [], fiches: null, testsFactures: null, refusTest: '', ibansFaux: null, pageFacture: undefined, avancement: null, recalculControles: false, supprimes: null, ...options });
}
export const appels = (page) => page.evaluate(() => window.__appels);
export const appelsActions = async (page) => (await appels(page)).filter((a) => a.chemin === '/actions').map((a) => a.corps);
export const appelsPorte = async (page) => (await appels(page)).filter((a) => a.chemin.startsWith('/action/')).map((a) => ({ nom: a.chemin.slice('/action/'.length), hote: a.hote, corps: a.corps }));
const tickets = async (page) => (await appels(page)).filter((a) => a.chemin === '/rest/v1/rpc/demander_ticket_n8n');
