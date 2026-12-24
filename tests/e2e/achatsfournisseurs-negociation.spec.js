// Négociations dans la fiche du fournisseur (écran Fournisseurs) : « négociation simplifiée » (N3, 11/12/2026, dessins « parcours complet » étapes 1 à 8). Un test et une capture par critère N3-01 à N3-20 ; les tests des anciennes cartes
// (B4, B5, AV, F1 à F22, 2) sont réécrits plus bas pour le nouvel écran (la PR liste pour chacun le test qui vérifie la même chose).
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs, contacts et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Captures : par défaut tests/e2e/captures/achatsfournisseurs-negociation/ ; la variable CAPTURES_NEGOCIATION_B2 les range ailleurs (elles ne se commitent jamais).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour, retenirResumeEtDetailsOuverts } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = process.env.CAPTURES_NEGOCIATION_B2 ? `${process.env.CAPTURES_NEGOCIATION_B2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/achatsfournisseurs-negociation/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';
const esp = (s) => String(s).replace(/[  ]/g, ' ');

const NOM_A = 'Établissements Marchand Matériaux du Sud';
const NOM_B = 'Comptoir Provençal des Matériaux de Construction';
const NOM_C = 'Négoce Durance Bois, Béton et Agrégats';
const fourn = (id, nom, siren) => ({ fournisseur_id: id, siren, nom, iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'f-a', fournisseur: NOM_A, designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20',
  prix_moyen_avant: 103, mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100,
  reference_decision_id: 'ref-1', ...x });
const calc = (x) => ({ fournisseur_id: 'f-a', fournisseur: NOM_A, mois_couverts: 12, periode_mois: 12, nb_achats_periode: 3, ...x });

/** Le jeu des dessins : A (ce fournisseur) a 2 articles à négocier (700 € et 220 €) et 1 négocié (1 200 € et 720 €) ; B est le moins cher des deux, C pour le sable au prix moyen. */
function jeu(x = {}) {
  return {
    fournisseurs: [['f-a', NOM_A, '999000111'], ['f-b', NOM_B, '999000222'], ['f-c', NOM_C, '999000333']].map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })),
    file: [fourn('f-a', NOM_A, '999000111'), fourn('f-b', NOM_B, '999000222'), fourn('f-c', NOM_C, '999000333')],
    negociations: [
      neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20', reference_fournisseur: 'PAR20', unite_prix: 'palette' }),
      neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', reference_fournisseur: 'SAB04', unite_prix: 'tonne', prix_avant: 106, date_avant: '2026-11-22', prix_moyen_avant: 102, quantite_periode: 80,
        quantite_an: 80, surcout_an: 400, surcout_an_moyen: 120, en_jeu_an: 400, en_jeu_an_moyen: 120, reference_decision_id: 'ref-2' }),
      neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment CEM II 35 kg', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, saisi_le: '2026-12-02T09:00:00Z', prix_avant: 105, date_avant: '2026-11-18', prix_moyen_avant: 101,
        quantite_periode: 120, quantite_an: 120, economies_an: 1200, economies_an_moyen: 720, surcout_an: null, surcout_an_moyen: null, en_jeu_an: 1200, en_jeu_an_moyen: 720 }),
    ],
    totaux: [{ fournisseur_id: 'f-a', fournisseur: NOM_A, total: false, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 1200, economies_an_moyen: 720, nb_sans_economies: 0 },
      { fournisseur_id: null, fournisseur: null, total: true, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 1200, economies_an_moyen: 720, nb_sans_economies: 0 }],
    calculs: [
      calc({ article_fournisseur_id: 'art-par', article_reference_id: 'g1', quantite_periode: 50, article_moins_cher_id: 'art-parB', fournisseur_moins_cher: NOM_B, prix_dernier: 108, prix_moins_cher: 102, ecart_unitaire: 6, surcout_an: 300, prix_moyen: 103,
        article_moins_cher_moyen_id: 'art-parB', fournisseur_moins_cher_moyen: NOM_B, prix_moyen_moins_cher: 101, ecart_unitaire_moyen: 2, surcout_an_moyen: 100, unite: 'palette' }),
      calc({ article_fournisseur_id: 'art-sab', article_reference_id: 'g2', quantite_periode: 80, article_moins_cher_id: 'art-sabB', fournisseur_moins_cher: NOM_B, prix_dernier: 106, prix_moins_cher: 101, ecart_unitaire: 5, surcout_an: 400, prix_moyen: 102,
        article_moins_cher_moyen_id: 'art-sabC', fournisseur_moins_cher_moyen: NOM_C, prix_moyen_moins_cher: 100.5, ecart_unitaire_moyen: 1.5, surcout_an_moyen: 120, unite: 'tonne' }),
    ],
    factures: [['f-a', NOM_A, 38400], ['f-b', NOM_B, 21700], ['f-c', NOM_C, 9800]].map(([id, nom, m], i) => ({ facture_id: `ff-${i}`, fournisseur_id: id, fournisseur: nom, date_ref: jour(-20 - i), montant_ht: m })),
    ...x,
  };
}

/** Pose la connexion et le faux réseau. `window.__mode` : negociations ('panne' | 'absente'), calculs ('panne' | 'absente'), factures ('panne'), totaux ('panne'), journal ('panne' ; absent si le jeu n'en a pas) ; `window.__lectures` compte les lectures par vue. */
async function poserBase(page, donnees = jeu(), modes = {}) {
  await retenirResumeEtDetailsOuverts(page); // NG2 : Résumé et Détails sont repliés au départ
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__requetes = [];
    window.__lectures = {};
    window.__actions = [];
    window.__mode = { ...m };
    window.__etat = etat;
    // Le jour de PARIS, comme la base (079 : « jour de Paris + 7 ») : jamais toISOString (UTC), qui donne la veille entre minuit et 1 h (2 h l'été).
    const jourParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const dans7 = () => { const d = new Date(`${jourParis()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); };
    const maintenantIso = () => new Date().toISOString();
    let compteur = 0;
    /** La porte simulée (N1, N2, N3) : les écritures changent `etat`, la relecture les montre comme le ferait la base. */
    async function porte(nom, corps) {
      if (window.__mode.attente) await new Promise((r) => setTimeout(r, window.__mode.attente));
      const refus = window.__mode.refus?.[nom];
      if (refus) return rep(refus.statut ?? 409, { code: 'P0001', message: refus.message, details: refus.details ?? 'refus' });
      etat.journal = etat.journal ?? [];
      etat.contacts = etat.contacts ?? [];
      const disc = (id) => (etat.discussions ?? []).find((x) => x.decision_id === id);
      const nego = (id) => (etat.negociations ?? []).find((x) => x.decision_id === id);
      const ecrit = (x) => etat.journal.unshift({ id: `j-${++compteur}-${Date.now()}`, ecrit_le: maintenantIso(), auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false, ...x });
      if (nom === 'noter_contacts_groupes') {
        const appel = `ac-${++compteur}`;
        for (const id of corps.decision_ids) { const d = disc(id); if (d) Object.assign(d, { etat: 'en_discussion', contacte_le: maintenantIso(), contacte_par: 'gestion@exemple.fr' }); ecrit({ decision_id: id, article_fournisseur_id: nego(id)?.article_fournisseur_id, type: 'contact', appel_id: appel }); }
        return rep(200, { ok: true, appel_id: appel });
      }
      if (nom === 'annuler_contacts_groupes') {
        for (const id of corps.decision_ids) {
          const i = etat.journal.findIndex((x) => x.decision_id === id && x.type === 'contact' && (!corps.appel_id || x.appel_id === corps.appel_id));
          if (i < 0) continue;
          etat.journal.splice(i, 1);
          const reste = etat.journal.some((x) => x.decision_id === id && x.type === 'contact');
          const d = disc(id); if (d && !reste) Object.assign(d, { etat: 'a_negocier', contacte_le: null, contacte_par: null });
        }
        return rep(200, { ok: true });
      }
      if (nom === 'noter_appel_fournisseur') {
        const appel = `ap-${++compteur}`;
        const articles = [];
        const noms = (etat.negociations ?? []).filter((n) => n.fournisseur_id === corps.fournisseur_id && n.etat === 'a_negocier' && !n.decision_archivee_le);
        if (corps.note) for (const n of noms) ecrit({ decision_id: n.decision_id, article_fournisseur_id: n.article_fournisseur_id, type: 'suivi', texte: corps.note, appel_id: appel });
        for (const n of noms) {
          const p = (corps.prix ?? []).find((x) => x.decision_id === n.decision_id);
          if (p) {
            Object.assign(n, { etat: 'negociee', resultat: 'obtenu', prix_obtenu: p.prix, saisi_le: maintenantIso(), saisi_par: 'gestion@exemple.fr' });
            const d = disc(n.decision_id); if (d) Object.assign(d, { etat: 'accord', resultat: 'obtenu', prix_obtenu: p.prix });
            ecrit({ decision_id: n.decision_id, article_fournisseur_id: n.article_fournisseur_id, type: 'resultat', prix_obtenu: p.prix, appel_id: appel });
            articles.push({ decision_id: n.decision_id, ferme: true, prix: p.prix, a_relancer_le: null });
          } else articles.push({ decision_id: n.decision_id, ferme: false, prix: null, a_relancer_le: dans7() });
        }
        return rep(200, { ok: true, appel_id: appel, articles });
      }
      if (nom === 'decider_hausse') {
        const id = corps.article_fournisseur_id;
        etat.aDecider = (etat.aDecider ?? []).filter((x) => x !== id);
        const h = (etat.haussesEtat ?? []).find((x) => x.article_fournisseur_id === id); if (h) Object.assign(h, { a_traiter: false, decision: corps.decision });
        if (corps.decision === 'a_negocier') {
          const did = `d-${id}`;
          etat.negociations.push({ ...etat.negociations[0], decision_id: did, article_fournisseur_id: id, designation: etat.nomsHausses?.[id] ?? id, etat: 'a_negocier', resultat: null, prix_obtenu: null, saisi_le: null, depuis: jour0(), prix_avant: corps.prix_dernier, date_avant: corps.date_prix_dernier });
          (etat.discussions = etat.discussions ?? []).push({ decision_id: did, article_fournisseur_id: id, etat: 'a_negocier', decision_archivee_le: null, decide_par: 'gestion@exemple.fr', decide_le: maintenantIso(), prix_decision: corps.prix_dernier, contacte_le: null, contacte_par: null, facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, ligne_origine_id: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null, prix_reference_garde: null, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null });
        }
        return rep(200, { ok: true, decision_id: `dec-${++compteur}` });
      }
      if (nom === 'ajouter_contact_fournisseur') { const c = { id: `c-${++compteur}`, fournisseur_id: corps.fournisseur_id, nom: corps.nom ?? null, telephone: corps.telephone ?? null, email: corps.email ?? null, principal: corps.principal === true || etat.contacts.filter((x) => x.fournisseur_id === corps.fournisseur_id).length === 0, cree_le: maintenantIso() }; if (c.principal) for (const x of etat.contacts) if (x.fournisseur_id === c.fournisseur_id) x.principal = false; etat.contacts.push(c); return rep(200, { ok: true, id: c.id }); }
      if (nom === 'modifier_contact_fournisseur') { const c = etat.contacts.find((x) => x.id === corps.id); if (c) { if (corps.champs.principal) for (const x of etat.contacts) if (x.fournisseur_id === c.fournisseur_id) x.principal = false; Object.assign(c, corps.champs); } return rep(200, { ok: true }); }
      if (nom === 'retirer_contact_fournisseur') { const c = etat.contacts.find((x) => x.id === corps.id); if (c) { etat.retires = (etat.retires ?? []).concat(c); etat.contacts = etat.contacts.filter((x) => x.id !== corps.id); } return rep(200, { ok: true }); }
      if (nom === 'remettre_contact_fournisseur') { const c = (etat.retires ?? []).find((x) => x.id === corps.id); if (c) etat.contacts.push(c); return rep(200, { ok: true }); }
      return rep(200, { ok: true });
    }
    const jour0 = () => jourParis();
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    const inconnu = () => rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
    const selon = (mode) => (mode === 'panne' ? rep(500, { message: 'panne simulée' }) : mode === 'absente' ? inconnu() : null);
    const filtrer = (lignes, u, champ) => {
      const f = u.searchParams.get(champ);
      if (!f) return lignes;
      if (f.startsWith('in.')) { const ids = JSON.parse(`[${f.slice(4, -1)}]`).map(String); return lignes.filter((x) => ids.includes(String(x[champ]))); }
      if (f.startsWith('eq.')) return lignes.filter((x) => String(x[champ]) === f.slice(3));
      return lignes;
    };
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const vue = u.pathname.replace('/rest/v1/', '');
        // Étape 4 des hausses : les carnets (posés par tests/e2e/_faux-carnets.js) ; sans eux, une base qui n'a pas la migration 137.
        const carnets = window.__lireCarnets?.(vue, u.searchParams);
        if (carnets) return Array.isArray(carnets.corps) ? liste(carnets.corps) : rep(carnets.statut, carnets.corps);
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname.startsWith('/action/')) { const nom = u.pathname.slice('/action/'.length); const corps = JSON.parse(init.body || '{}'); 
          // Étape 3 : la proposition est une LECTURE (window.__propositions). Sans fausse porte posée (tests/_fausse-proposition.js) : une base pas encore à jour, donc le geste d'avant.
          if (nom === 'suggerer_negociation') { (window.__propositions ??= []).push(corps); const p = await window.__fausseProposition?.(corps); return p ? rep(p.statut, p.corps) : rep(404, { code: 'pas_installe', message: 'pas installé' }); }
          window.__actions.push({ action: nom, corps });
          if (nom === 'ouvrir_negociation' && window.__proposition?.refusOuvrir) return rep(409, window.__proposition.refusOuvrir);
          if (nom === 'ouvrir_negociation') { await porte('decider_hausse', { ...corps, decision: 'a_negocier' }); return rep(200, { ok: true, decision_id: `dec-${corps.article_fournisseur_id}`, deja_ouverte: window.__proposition?.dejaOuverte === true }); }
          return porte(nom, corps); }
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket-1');
        if (u.pathname.startsWith('/rest/v1/')) window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        if (vue === 'factures') return liste(factsDe(etat.file));
        if (vue === 'ibans_confirmes') return liste([]);
        if (vue === 'fournisseurs') return liste(etat.fournisseurs);
        if (vue === 'etablissements_fournisseur') return liste([]);
        if (vue === 'factures') return liste([]);
        if (vue === 'ibans_faux') return inconnu();
        if (vue === 'v_hausses_a_traiter') return selon(window.__mode.aDecider) ?? liste((etat.aDecider ?? []).map((id) => ({ article_fournisseur_id: id })));
        if (vue === 'v_hausses_etat' && etat.haussesEtat) return liste(filtrer(etat.haussesEtat, u, 'article_fournisseur_id'));
        // 132 : le prix d'AVANT (v_hausses_passage) ; pour ces jeux à plusieurs dates, le prix d'avant est le premier prix, le passage est le dernier jour.
        if (vue === 'v_hausses_passage' && etat.haussesEtat) return liste(filtrer(etat.haussesEtat.map((h) => ({ article_fournisseur_id: h.article_fournisseur_id, nb_dates: h.nb_dates, date_avant: h.date_premier ?? null, prix_avant: h.nb_dates >= 2 ? h.prix_premier : null, date_passage: h.date_dernier ?? null })), u, 'article_fournisseur_id'));
        if (vue === 'articles_fournisseur' && etat.articlesFournisseur) return liste(filtrer(etat.articlesFournisseur, u, 'id'));
        if (vue === 'v_hausses_cartes' && etat.cartes) return liste(filtrer(etat.cartes, u, 'article_fournisseur_id'));
        if (vue === 'v_td_prix_lignes' && etat.prixLignes) return liste(etat.prixLignes);
        if (vue === 'v_discussions' && etat.discussions) return liste(filtrer(etat.discussions, u, 'article_fournisseur_id'));
        if (vue === 'v_discussions_suivi' && etat.discussions) return liste([]);
        if (vue === 'v_negociations') return selon(window.__mode.negociations) ?? liste(filtrer(etat.negociations, u, 'fournisseur_id'));
        if (vue === 'v_negociations_totaux') return selon(window.__mode.totaux) ?? liste(etat.totaux);
        if (vue === 'v_hausses_calcul_surcout') return selon(window.__mode.calculs) ?? liste(filtrer(etat.calculs, u, 'article_fournisseur_id'));
        // 078 : les contacts du fournisseur (`mode.contacts` : 'panne' | 'absente' ; sinon la liste du jeu, principal d'abord).
        if (vue === 'v_contacts_fournisseur') return selon(window.__mode.contacts) ?? (etat.contacts ? liste(filtrer(etat.contacts, u, 'fournisseur_id').sort((a, b) => Number(b.principal) - Number(a.principal))) : inconnu());
        // 079 : sans elle, les colonnes appel_id / annule_id / annule n'existent pas : la lecture qui les demande est refusée (400), celle d'avant passe.
        if (vue === 'v_journal_negociation' && window.__mode.sans079 && /appel_id/.test(u.searchParams.get('select') ?? '')) return rep(400, { code: '42703', message: 'colonne inconnue' });
        if (vue === 'v_journal_negociation') return selon(window.__mode.journal) ?? (etat.journal ? liste(filtrer(etat.journal, u, 'article_fournisseur_id')) : inconnu());
        if (vue === 'v_avoirs_envisageables') return selon(window.__mode.avoirs) ?? (etat.avoirs ? liste(filtrer(etat.avoirs, u, 'fournisseur_id').filter((x) => !u.searchParams.get('rang') || x.rang === 1)) : inconnu());
        if (vue === 'v_td_fournisseurs_factures') return selon(window.__mode.factures) ?? liste(etat.factures);
        if (vue === 'v_reglages_achats') return inconnu();
        if (vue === 'v_hausses_surcout_fournisseurs' || vue === 'v_hausses_surcout_mois') return liste([]);
        if (vue.startsWith('mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [donnees, modes]);
}
// 20/12/2026 : la fiche du fournisseur ne montre plus qu'une carte « Négociations » ; son lien ouvre l'écran Négociations de ce fournisseur, où vit le cadre complet (étapes, gestes, historique).
const ouvrirFicheSeule = async (page, nom) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: nom }).click();
};
const ouvrirFiche = async (page, nom) => {
  await ouvrirFicheSeule(page, nom);
  await page.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]').click();
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
};
const cadre = (page) => page.locator('[data-role="negociation-fiche"]');
// 24/12/2026 (N2, liste à onglets) : « Contacter » et « Noter un appel » s'ouvrent dans une fenêtre, posée sur la page et non plus dans le cadre.
const fen = (page) => page.locator('.nf-dialogue');
const allerOnglet = async (page, onglet) => { await cadre(page).locator(`[data-onglet="${onglet}"]`).first().click(); await expect(cadre(page).locator(`[data-role="onglet-contenu"][data-onglet="${onglet}"]`)).toBeVisible(); };
const ouvrirNote = async (page) => { await cadre(page).locator('[data-action="noter-appel"]').click(); await expect(fen(page).locator('[data-role="note-appel"]')).toBeVisible(); };
const fermerFenetre = async (page) => { await page.keyboard.press('Escape'); await expect(fen(page)).toHaveCount(0); };
const rogner = async (page, info, nom) => { await page.waitForTimeout(400); await cadre(page).screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' }); };
const ouvrirBulle = async (page, role) => {
  const d = page.locator(`[data-role="negociation-fiche"] [data-role="${role}"], .nf-dialogue [data-role="${role}"]`);
  await d.locator('summary').click();
  await expect(d.locator('[data-role="bulle-calcul"]')).toBeVisible();
  return d;
};


const maintenant = () => new Date().toISOString();
const discussion = (x) => ({ decision_id: 'd-par', article_fournisseur_id: 'art-par', etat: 'en_discussion', decision_archivee_le: null, decide_par: 'gestion@exemple.fr', decide_le: maintenant(), prix_decision: 31.5, contacte_le: maintenant(), contacte_par: 'gestion@exemple.fr',
  facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, ligne_origine_id: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null, prix_reference_garde: null, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x });
const etatHausse = (id, x = {}) => ({ article_fournisseur_id: id, nb_dates: 3, date_premier: jour(-300), date_dernier: jour(-20), prix_premier: 24, prix_dernier: 29, variation_pct: 20, en_hausse: true, a_traiter: true, ...x });
// ------------------------------------------------------------------ N3 (11/12/2026) : la fiche fournisseur « négociation simplifiée » (dessins « parcours complet », étapes 1 à 8).
// Un test et une capture par critère (N3-01 à N3-18 du brief) ; les tests des cartes (F1 à F22) sont réécrits ici (la PR liste pour chacun le test qui vérifie la même chose).
const NOM_PAR = 'Parpaing creux 20';
const NOM_CIM = 'Ciment CEM II 35 kg';
const enDiscussion3 = (x) => discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', prix_decision: 12, contacte_le: `${jour(-7)}T09:00:00Z`, decide_le: `${jour(-9)}T09:00:00Z`, ...x });
const contactJournal = (decision, article, joursAvant, plus = {}) => ({ id: `jc-${decision}-${joursAvant}`, decision_id: decision, article_fournisseur_id: article, type: 'contact', ecrit_le: `${jour(-joursAvant)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false, ...plus });
/** Le cas du dessin : Parpaing creux (en cours, pas encore contacté), Ciment (contacté il y a 7 jours), deux nouvelles hausses ; deux contacts. Noms et montants inventés. */
function jeuN3(x = {}) {
  const base = jeu();
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null, quantite_periode: 100, quantite_an: 100 };
  const haussesEtat = [etatHausse('art-par', { prix_premier: 25, prix_dernier: 30, a_traiter: false, decision: 'a_negocier' }), etatHausse('art-cim', { prix_premier: 10, prix_dernier: 12, a_traiter: false, decision: 'a_negocier' }),
    etatHausse('art-h1', { prix_premier: 20, prix_dernier: 24 }), etatHausse('art-h2', { prix_premier: 8, prix_dernier: 9 })];
  return {
    ...base,
    negociations: [
      neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: NOM_PAR, unite_prix: 'lot', depuis: jour(-1), jours_depuis: 1, prix_avant: 30, date_avant: jour(-1), prix_moyen_avant: 26, ...sans }),
      neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: NOM_CIM, unite_prix: 'sac', depuis: jour(-9), jours_depuis: 9, prix_avant: 12, date_avant: jour(-9), prix_moyen_avant: 10.5, ...sans }),
    ],
    totaux: [], calculs: [],
    journal: [contactJournal('d-cim', 'art-cim', 7)],
    discussions: [discussion({ decision_id: 'd-par', article_fournisseur_id: 'art-par', etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-1)}T09:00:00Z`, prix_decision: 30 }), enDiscussion3({ prix_reference_garde: 10 })],
    aDecider: ['art-h1', 'art-h2'], haussesEtat, nomsHausses: { 'art-h1': 'Brique rouge 5', 'art-h2': 'Mortier colle' },
    articlesFournisseur: [{ id: 'art-h1', fournisseur_id: 'f-a', designation: 'Brique rouge 5', unite: 'lot' }, { id: 'art-h2', fournisseur_id: 'f-a', designation: 'Mortier colle', unite: 'sac' }],
    cartes: haussesEtat.map((e) => ({ article_fournisseur_id: e.article_fournisseur_id, quantite_periode: 100 })),
    prixLignes: [{ date_prix: jour(-700) }],
    contacts: [
      { id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Accueil', telephone: '04 00 00 00 01', email: 'accueil@exemple.test', principal: false, cree_le: `${jour(-30)}T09:00:00Z` },
      { id: 'c2', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` },
    ],
    ...x,
  };
}
// Étape 4 des hausses (22/12/2026) : les montants viennent des carnets. Mêmes enjeux qu'avant : (30 − 25) × 100 = 500 €, (12 − 10) × 100 = 200 € ; à décider : 4 × 100 et 1 × 100 (rangés avec leur coût depuis janvier).
const CARNETS_N3 = () => carnetsSimples({ par: { reference: 25, dernier: 30, avant: 60, apres: 40 }, cim: { reference: 10, dernier: 12, avant: 50, apres: 50 } }, { annuels: { 'art-h1': { total: 200, enjeu: 400 }, 'art-h2': { total: 50, enjeu: 100 } } });
/** Les deux articles de « Pour toi seulement » : (108 − 102) × 50 = 300 € et (106 − 101) × 80 = 400 €, donc 700 €. */
const CARNETS_POUR_TOI = () => carnetsSimples({ par: { reference: 102, dernier: 108, avant: 10, apres: 50 }, sab: { reference: 101, dernier: 106, avant: 10, apres: 80 } });
// `carnets: 'absente'` : une base sans la migration 137 (le message, l'avoir et la facture d'avant). Sans la porte 156 : « Négocier » garde le geste d'avant.
const ouvrirN3 = async (page, donnees = jeuN3(), modes = {}) => {
  await poserFauxCarnets(page, CARNETS_N3(), { sans156: true, lecture: modes.carnets });
  await page.setViewportSize({ width: 1280, height: 1100 });
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveCount(0);
};
/** « dans 7 jours » au format JJ/MM, jour de Paris (comme la base), lu dans la page (horloge de la page, figée ou non). */
const jjmmDans7Paris = (page) => page.evaluate(() => {
  const [a, m, j] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + 7));
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
});
const actionsVues = (page) => page.evaluate(() => window.__actions.map((a) => a.action));
const ouvrirContacter = async (page) => { await cadre(page).locator('[data-action="contacter-groupe"]').click(); await expect(fen(page).locator('[data-role="texte-contact"]')).toBeVisible(); };
const ligneDe = (page, nom) => cadre(page).locator('[data-role="ligne-en-cours"]').filter({ hasText: nom });
/** NG3 : l'état de contact d'un article se lit sur la ligne « auj. » de son fil (l'ancienne ligne « contacté … » est devenue cette ligne). */
const etatContact = (page, nom) => ligneDe(page, nom).locator('[data-role="etat-article"], [data-role="a-relancer"]'); // 24/12/2026 : la pastille « Où on en est » de la ligne (le fil est dans la fiche de l'article)
const volet = (page) => page.locator('[data-role="volet-article"]');
const ouvrirArticle = async (page, nom) => { await ligneDe(page, nom).locator('[data-action="ouvrir-fiche-article"]').click(); await expect(volet(page)).toBeVisible(); };
const autoriserPressePapiers = (page) => page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

test('N3-01 les deux cases « En négociation : avoir demandé » et « À décider : coût de la hausse récente » (textes du 22/12/2026) remplacent la phrase « Leurs hausses te coûtent… » ; les trois cases de chiffres n’existent plus', async ({ page }, info) => {
  await ouvrirN3(page);
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"]')).toContainText(/En négociation : avoir demandé\s*:?\s*300,00\s€[\s·]*Enjeu par an \(estimation\) : ≈\s*700\s€/);
  await allerOnglet(page, 'a-decider');
  await expect(cadre(page).locator('[data-role="chiffre-a-decider"]')).toContainText(/À décider : coût de la hausse récente\s*:?\s*250,00\s€[\s·]*Enjeu par an \(estimation\) : ≈\s*500\s€/);
  await expect(cadre(page).locator('[data-role="phrase-hausse"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="chiffres"]')).toHaveCount(0);
  await rogner(page, info, 'N3-01-phrase');
});

test('N3-02 « Contacter le fournisseur » ouvre l’encart sous le bouton ; le principal est en premier avec son badge', async ({ page }, info) => {
  await ouvrirN3(page);
  await expect(fen(page).locator('[data-role="encart-contact"]')).toHaveCount(0);
  await ouvrirContacter(page);
  const contacts = fen(page).locator('[data-role="contact"]');
  await expect(contacts).toHaveCount(2);
  await expect(contacts.first()).toContainText('Contact Comptoir');
  await expect(contacts.first().locator('[data-role="contact-principal"]')).toContainText('principal');
  await expect(contacts.first().locator('a[href^="tel:"]')).toHaveAttribute('href', 'tel:0400000002');
  await expect(contacts.first().locator('a[href^="mailto:"]')).toHaveAttribute('href', 'mailto:comptoir@exemple.test');
  await expect(fen(page).locator('[data-role="pour-toi"]')).toContainText('Pour toi seulement, jamais envoyé');
  await rogner(page, info, 'N3-02-encart');
});

test('N3-03 « + Ajouter un contact » ajoute un contact visible tout de suite ; « Rendre principal » le met en premier', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirContacter(page);
  await fen(page).locator('[data-action="contact-ajouter"]').click();
  await fen(page).locator('[data-champ="contact-nom"]').fill('Contact Livraisons');
  await fen(page).locator('[data-champ="contact-email"]').fill('livraisons@exemple.test');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  const ligne = fen(page).locator('[data-role="contact"]').filter({ hasText: 'Contact Livraisons' });
  await expect(ligne).toBeVisible();
  expect((await actionsVues(page))).toContain('ajouter_contact_fournisseur');
  await ligne.locator('[data-action="contact-rendre-principal"]').click();
  await expect(fen(page).locator('[data-role="contact"]').first()).toContainText('Contact Livraisons');
  await expect(fen(page).locator('[data-role="contact"]').first().locator('[data-role="contact-principal"]')).toBeVisible();
  await rogner(page, info, 'N3-03-ajout-principal');
});

test('N3-03b une adresse e-mail invalide est refusée par la porte : sa phrase est dite, la saisie reste (remplace le contrôle de l’ancien champ « E-mail » de la fiche)', async ({ page }, info) => {
  await ouvrirN3(page, jeuN3(), { refus: { ajouter_contact_fournisseur: { message: 'Cette adresse e-mail n’est pas valide.' } } });
  await ouvrirContacter(page);
  await fen(page).locator('[data-action="contact-ajouter"]').click();
  await fen(page).locator('[data-champ="contact-email"]').fill('pas-une-adresse');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  await expect(fen(page).locator('[data-role="contact-erreur"]')).toHaveText('Cette adresse e-mail n’est pas valide.');
  await expect(fen(page).locator('[data-champ="contact-email"]')).toHaveValue('pas-une-adresse');
  await rogner(page, info, 'N3-03b-adresse-invalide');
});

test('N3-04 la croix retire un contact après confirmation ; « Annuler » du bandeau le remet', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirContacter(page);
  const ligne = fen(page).locator('[data-role="contact"]').filter({ hasText: 'Contact Accueil' });
  await ligne.locator('[data-action="contact-retirer"]').click();
  await expect(page.locator('.dialogue:not(.nf-dialogue)')).toContainText('Retirer ce contact');
  await page.locator('.dialogue:not(.nf-dialogue) button', { hasText: 'Retirer' }).click();
  await expect(fen(page).locator('[data-role="contact"]').filter({ hasText: 'Contact Accueil' })).toHaveCount(0);
  await page.locator('[data-action="toast-action"]').click();
  await expect(fen(page).locator('[data-role="contact"]').filter({ hasText: 'Contact Accueil' })).toBeVisible();
  expect(await actionsVues(page)).toEqual(expect.arrayContaining(['retirer_contact_fournisseur', 'remettre_contact_fournisseur']));
  await rogner(page, info, 'N3-04-retire-remis');
});

test('N3-05 le texte copié ne contient aucun chiffre de « Pour toi seulement » (surcoût, moins cher, dépense) ; NGmsg : seule la demande d’avoir y est, sans montant quand un article n’a pas de calcul', async ({ page }, info) => {
  await ouvrirN3(page, jeuN3({ avoirs: AVOIRS() }), { carnets: 'absente' });
  await ouvrirContacter(page);
  const message = await fen(page).locator('[data-role="texte-contact"]').inputValue();
  expect(message).toContain(NOM_PAR);
  expect(message).toContain(NOM_CIM);
  expect(message).not.toMatch(/surcoût|moins cher|dépense/i);
  expect(message).toMatch(/Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse \?/); // un article (le ciment) n'a aucun calcul d'avoir : demande sans montant, aucun total
  await rogner(page, info, 'N3-05-message-sans-interne');
});

test('N3-05 (montants) avec les carnets : aucun montant de « Pour toi seulement » dans le texte envoyé (texte réel, espaces insécables comprises)', async ({ page }) => {
  // Sans carnets (test au-dessus), « Pour toi » ne porte aucun montant : le contrôle des montants se fait ici, avec les carnets et les autres fournisseurs.
  await poserFauxCarnets(page, CARNETS_POUR_TOI());
  const j = jeu(); // avec l’état de chaque négociation en cours, sans quoi le message ne se prépare pas
  await poserBase(page, { ...j, discussions: j.negociations.filter((n) => n.etat === 'a_negocier').map((n) => discussion({ decision_id: n.decision_id, article_fournisseur_id: n.article_fournisseur_id, etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-9)}T09:00:00Z`, prix_decision: n.prix_avant })), journal: [] });
  await ouvrirFiche(page, NOM_A);
  await ouvrirEncart(page);
  const plat = (t) => t.replace(/[\u00a0\u202f]/g, ' ');
  const envoye = plat(await fen(page).locator('[data-role="texte-contact"]').inputValue());
  // L’avoir demandé est dans le message par décision ; le reste de « Pour toi » (moins cher ailleurs, dépense, déjà négocié) ne doit jamais y être.
  const internes = await fen(page).locator('[data-role="pour-toi"]').evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll('[data-role="pour-toi-avoir"], button').forEach((x) => x.remove()); return c.textContent; });
  const montants = plat(internes).match(/\d[\d ]*(,\d+)?\s?€/g) ?? [];
  expect(montants.length).toBeGreaterThan(3);
  // Les lignes « Prix de référence » du message portent le prix du fournisseur lui-même (il peut valoir celui d’un concurrent, par hasard) : elles sont mises à part.
  const hors = envoye.split('\n').filter((l) => !l.startsWith('Prix de référence')).join('\n');
  for (const chiffre of montants) expect(hors.includes(chiffre.trim()), chiffre).toBe(false);
  expect(envoye).not.toContain(NOM_B);
});

test('N3-06 « Copier » note le contact des articles cochés et dit « C’est noté » ; « Annuler » les remet « pas encore contacté » (avec l’appel_id)', async ({ page }, info) => {
  await autoriserPressePapiers(page);
  await ouvrirN3(page);
  await ouvrirContacter(page);
  await fen(page).locator('li[data-decision="d-cim"] [data-role="case-article"]').uncheck(); // seul le Parpaing est copié
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toContainText('C’est noté : on considère que tu as contacté le fournisseur.');
  await expect(etatContact(page, NOM_PAR)).toContainText('Réponse attendue');
  const action = await page.evaluate(() => window.__actions.find((a) => a.action === 'noter_contacts_groupes'));
  expect(action.corps.decision_ids).toEqual(['d-par']);
  await rogner(page, info, 'N3-06-copie-notee');
  await fen(page).locator('[data-action="annuler-copie"]').click();
  await expect(etatContact(page, NOM_PAR)).toContainText('À contacter');
  const annul = await page.evaluate(() => window.__actions.find((a) => a.action === 'annuler_contacts_groupes'));
  expect(annul.corps).toEqual({ decision_ids: ['d-par'], appel_id: expect.stringMatching(/^ac-/) });
});

test('N3-06b « Annuler » grisé dès le clic : un double clic n’envoie qu’UN appel ; « Enregistrer » aussi', async ({ page }, info) => {
  await autoriserPressePapiers(page);
  await ouvrirN3(page, jeuN3(), { attente: 600 });
  await ouvrirContacter(page);
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-action="annuler-copie"]')).toBeVisible({ timeout: 15000 });
  await fen(page).locator('[data-action="annuler-copie"]').dblclick();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toHaveCount(0, { timeout: 15000 });
  expect((await actionsVues(page)).filter((a) => a === 'annuler_contacts_groupes')).toHaveLength(1);
  await fermerFenetre(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Il rappelle demain.');
  await fen(page).locator('[data-action="enregistrer-appel"]').dblclick();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toBeVisible({ timeout: 15000 });
  expect((await actionsVues(page)).filter((a) => a === 'noter_appel_fournisseur')).toHaveLength(1);
});

test('N3-07 copie refusée : « C’est noté, je l’ai copié » note le contact', async ({ page }, info) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refusé')) }, configurable: true }); });
  await ouvrirN3(page);
  await ouvrirContacter(page);
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-role="copie-impossible"]')).toHaveText('Copie impossible ici : copie le texte sélectionné avec Cmd+C.');
  expect(await actionsVues(page)).not.toContain('noter_contacts_groupes');
  await rogner(page, info, 'N3-07-copie-refusee');
  await fen(page).locator('[data-action="copie-faite"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toBeVisible();
  expect(await actionsVues(page)).toContain('noter_contacts_groupes');
});

test('N3-08 « Noter un appel » (en fenêtre depuis le 24/12/2026) : une case prix vide par article en cours ; « (payé : X €) » met X dans la case', async ({ page }, info) => {
  await ouvrirN3(page);
  await expect(fen(page)).toHaveCount(0);
  await ouvrirNote(page);
  await expect(fen(page).locator('[data-role="note-appel"]')).toBeVisible();
  await expect(fen(page).locator('[data-role="prix-article"]')).toHaveCount(2);
  for (const c of await fen(page).locator('[data-role="prix-article"]').all()) await expect(c).toHaveValue('');
  await fen(page).locator('[data-action="prix-paye"][data-decision="d-par"]').click();
  await expect(fen(page).locator('[data-role="prix-article"][data-decision="d-par"]')).toHaveValue('30');
  await rogner(page, info, 'N3-08-note-ouverte');
});

test('N3-09 « Enregistrer » est grisé sans note ni prix, avec sa raison', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  await expect(fen(page).locator('[data-action="enregistrer-appel"]')).toBeDisabled();
  await expect(fen(page).locator('[data-role="raison-enregistrer"]')).toHaveText('Écris ce qu’il t’a dit ou un prix.');
  await fen(page).locator('[data-role="note-appel"]').fill('Il rappelle demain.');
  await expect(fen(page).locator('[data-action="enregistrer-appel"]')).toBeEnabled();
  await fen(page).locator('[data-role="note-appel"]').fill('');
  await expect(fen(page).locator('[data-action="enregistrer-appel"]')).toBeDisabled();
  await rogner(page, info, 'N3-09-enregistrer-grise');
});

test('N3-10 dès qu’un prix est tapé, l’avertissement « sera fermée à … » apparaît ; il disparaît si on vide la case', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  const champ = fen(page).locator('[data-role="prix-article"][data-decision="d-par"]');
  await champ.fill('28');
  await expect(fen(page).locator('[data-role="avertissement-prix"]')).toHaveText(`⚠ En enregistrant, la négociation du ${NOM_PAR} sera fermée à 28,00 €. Il ne sera plus dans tes négociations.`);
  await rogner(page, info, 'N3-10-avertissement');
  await champ.fill('');
  await expect(fen(page).locator('[data-role="avertissement-prix"]')).toHaveCount(0);
});

test('N3-11 note + un prix sur 2 articles : le résumé, « Négociations terminées », l’autre reste en cours « contacté aujourd’hui » ; à relancer dans 7 jours', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Il baisse le parpaing, le ciment reste à voir.');
  await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  const resume = cadre(page).locator('[data-role="resume-appel"]');
  await expect(resume).toContainText('✓ Enregistré.');
  await expect(resume).toContainText(`${NOM_PAR} : fermé à 28,00 €.`);
  const dans7 = await jjmmDans7Paris(page);
  await expect(resume).toContainText(`${NOM_CIM} : en cours ; à relancer le ${dans7} s’il ne rappelle pas.`);
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'terminees'); // une note qui ferme une négociation mène à « Terminées »
  await allerOnglet(page, 'en-cours');
  await expect(ligneDe(page, NOM_PAR)).toHaveCount(0);
  await expect(ligneDe(page, NOM_CIM)).toBeVisible();
  await expect(ligneDe(page, NOM_CIM)).toContainText(`à relancer le ${dans7}`); // NG3 : la note d'appel est une nouvelle : la date de relance repart de zéro (le contact, lui, date toujours de 7 jours)
  await expect(cadre(page).locator('[data-onglet="terminees"]').first()).toContainText('(1)');
  await ouvrirNote(page);
  await expect(fen(page).locator('[data-role="note-appel"]')).toHaveValue('');
  await rogner(page, info, 'N3-11-resume');
});

test('N3-11b à 00:30 heure de Paris, « à relancer le » compte 7 jours depuis le jour de Paris (pas la veille en UTC)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T00:30:00+01:00')); // 23:30 le 15/12 en UTC : l'ancien calcul donnait le 22/12
  await ouvrirN3(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Il baisse le parpaing, le ciment reste à voir.');
  await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  expect(await jjmmDans7Paris(page)).toBe('23/12');
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText(`${NOM_CIM} : en cours ; à relancer le 23/12 s’il ne rappelle pas.`);
});

test('N3-12 un prix plus cher que le dernier payé est enregistré sans blocage ni question', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('35');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText(`${NOM_PAR} : fermé à 35,00 €.`);
  await expect(page.locator('.dialogue')).toHaveCount(0);
  const a = await page.evaluate(() => window.__actions.find((x) => x.action === 'noter_appel_fournisseur'));
  expect(a.corps.prix).toEqual([{ decision_id: 'd-par', prix: 35 }]);
  await rogner(page, info, 'N3-12-prix-plus-cher');
});

test('N3-13b un appel avec une note ET un prix sur 2 articles : la note une seule fois, « Nom : fermé à X » sans date ni auteur répétés', async ({ page }) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Il fait un effort sur les deux.');
  await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
  await fen(page).locator('[data-role="prix-article"][data-decision="d-cim"]').fill('11');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toBeVisible();
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'terminees');
  await allerOnglet(page, 'historique');
  const histo = cadre(page).locator('[data-role="negociation-historique"]');
  const lignes = histo.locator('[data-role="historique-ligne"]');
  await expect(lignes.filter({ hasText: 'Il fait un effort sur les deux.' })).toHaveCount(1);
  await expect(lignes.filter({ hasText: `${NOM_PAR} : fermé à 28,00` })).toHaveCount(1);
  await expect(lignes.filter({ hasText: `${NOM_CIM} : fermé à 11,00` })).toHaveCount(1);
  await expect(lignes.filter({ hasText: `${NOM_PAR} : fermé à 28,00` })).not.toContainText('·'); // ni date ni auteur
});

test('N3-13 la note d’un appel qui touche 2 articles apparaît UNE fois dans « Historique » ; un contact annulé n’y est pas', async ({ page }, info) => {
  const donnees = jeuN3();
  donnees.journal = [
    ...donnees.journal,
    { ...contactJournal('d-cim', 'art-cim', 2, { id: 'jx1', appel_id: 'ac-vieux', annule: true }) },
    { id: 'jx2', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact_annule', ecrit_le: `${jour(-2)}T10:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, appel_id: null, annule_id: 'jx1', annule: false },
  ];
  await ouvrirN3(page, donnees);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Appel du matin, rien de précis.');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toBeVisible();
  const histo = cadre(page).locator('[data-role="negociation-historique"]');
  await allerOnglet(page, 'historique');
  await expect(histo.locator('[data-role="historique-ligne"]').filter({ hasText: 'Appel du matin, rien de précis.' })).toHaveCount(1);
  await expect(histo).not.toContainText('contact_annule');
  await expect(histo.locator('[data-role="historique-ligne"]').filter({ hasText: /^\s*$/ })).toHaveCount(0);
  await rogner(page, info, 'N3-13-historique');
});

test('N3-14 une note tapée n’est pas perdue après « Négocier » sur une nouvelle hausse', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="note-appel"]').fill('Brouillon à garder.');
  await fen(page).locator('[data-role="prix-article"][data-decision="d-cim"]').fill('11');
  await fermerFenetre(page);
  await allerOnglet(page, 'a-decider');
  await cadre(page).locator('[data-role="ligne-nouvelle-hausse"]').filter({ hasText: 'Brique rouge 5' }).locator('[data-action="negocier-hausse"]').click();
  await allerOnglet(page, 'en-cours');
  await expect(ligneDe(page, 'Brique rouge 5')).toBeVisible();
  await ouvrirNote(page);
  await expect(fen(page).locator('[data-role="note-appel"]')).toHaveValue('Brouillon à garder.');
  await expect(fen(page).locator('[data-role="prix-article"][data-decision="d-cim"]')).toHaveValue('11');
  await rogner(page, info, 'N3-14-brouillon-garde');
});

test('N3-15 « Négocier » et « Accepter » d’une nouvelle hausse marchent depuis la fiche', async ({ page }, info) => {
  await ouvrirN3(page);
  await allerOnglet(page, 'a-decider');
  const lignes = cadre(page).locator('[data-role="ligne-nouvelle-hausse"]');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.first()).toContainText('20,00 € → 24,00 €');
  await expect(lignes.first()).toContainText('+20 %'); // NG3 : la colonne « % » remplace le mot « nouvelle hausse »
  await rogner(page, info, 'N3-15-nouvelles-hausses');
  await lignes.filter({ hasText: 'Brique rouge 5' }).locator('[data-action="negocier-hausse"]').click();
  await allerOnglet(page, 'en-cours');
  await expect(etatContact(page, 'Brique rouge 5')).toContainText('À contacter');
  await allerOnglet(page, 'a-decider');
  await lignes.filter({ hasText: 'Mortier colle' }).locator('[data-action="accepter-hausse"]').click();
  await expect(cadre(page).locator('[data-role="ligne-nouvelle-hausse"]')).toHaveCount(0);
  const corps = await page.evaluate(() => window.__actions.filter((a) => a.action === 'decider_hausse').map((a) => [a.corps.article_fournisseur_id, a.corps.decision]));
  expect(corps).toEqual([['art-h1', 'a_negocier'], ['art-h2', 'acceptee']]);
});

test('N3-16 à 7 jours sans nouvelles, la ligne montre « contacté il y a 7 jours ⚠ à relancer » ; la plus en retard est en premier', async ({ page }, info) => {
  await ouvrirN3(page);
  const premiere = cadre(page).locator('[data-role="ligne-en-cours"]').first();
  await expect(premiere).toContainText(NOM_CIM);
  await expect(premiere.locator('[data-role="a-relancer"]')).toHaveText('⚠ À relancer · 7 j'); // la pastille de « Où on en est », avec les jours
  await expect(ligneDe(page, NOM_PAR).locator('[data-role="a-relancer"]')).toHaveCount(0);
  await expect(ligneDe(page, NOM_CIM)).toContainText('10,00 € → 12,00 € / sac');
  await rogner(page, info, 'N3-16-a-relancer');
});

test('N3-17 aucun texte de l’écran (les quatre onglets et la fenêtre « Contacter ») ne contient « refus », « refusé », « perdu » ni « Terminer »', async ({ page }, info) => {
  await ouvrirN3(page);
  // 22/12/2026 : la colonne « Perdu / an » est devenue « Enjeu par an (estimation) », il n'y a plus aucun « perdu » à excuser.
  for (const onglet of ['a-decider', 'en-cours', 'terminees', 'historique']) {
    await allerOnglet(page, onglet);
    expect(await cadre(page).innerText()).not.toMatch(/refus|perdu|Terminer/i);
  }
  await ouvrirContacter(page);
  expect(await fen(page).innerText()).not.toMatch(/refus|perdu|Terminer/i);
  await rogner(page, info, 'N3-17-aucun-mot-interdit');
});

test.describe('N3-18 cas vides et erreurs', () => {
  test('N3-18a aucune hausse ni négociation : une seule phrase, pas de note d’appel ; « Contacter le fournisseur » reste et ouvre les contacts (liste, ajouter)', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3({ negociations: [], discussions: [], aDecider: [], haussesEtat: [], articlesFournisseur: [], journal: [] }));
    await expect(cadre(page).locator('[data-role="negociation-vide"]')).toHaveText('Aucune hausse à décider ni négociation chez ce fournisseur.'); // NG3 : plus replié d'office
    for (const role of ['phrase-hausse', 'note-appel']) await expect(cadre(page).locator(`[data-role="${role}"]`)).toHaveCount(0);
    await cadre(page).locator('[data-action="contacter-groupe"]').click(); // B2 : toujours là, même sans rien à négocier
    await expect(fen(page).locator('[data-role="contacts"]')).toBeVisible();
    await expect(fen(page).locator('[data-action="contact-ajouter"]')).toBeVisible();
    for (const role of ['pour-toi', 'message']) await expect(cadre(page).locator(`[data-role="${role}"]`)).toHaveCount(0);
    await rogner(page, info, 'N3-18a-vide');
  });
  test('N3-18b seulement des nouvelles hausses : pas de note d’appel, « Contacter » reste, le message dit de cliquer « Négocier »', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3({ negociations: [], discussions: [], journal: [] }));
    await expect(fen(page).locator('[data-role="note-appel"]')).toHaveCount(0);
    await cadre(page).locator('[data-action="contacter-groupe"]').click();
    await expect(fen(page).locator('[data-role="message-vide"]')).toHaveText('Clique d’abord « Négocier » sur une hausse : le message se prépare ensuite.');
    await expect(fen(page).locator('[data-role="contact"]')).toHaveCount(2);
    await rogner(page, info, 'N3-18b-seulement-nouvelles');
  });
  test('N3-18c aucun contact, contacts illisibles, 078 absente', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3({ contacts: [] }));
    await ouvrirContacter(page);
    await expect(fen(page).locator('[data-role="contacts-vide"]')).toHaveText('Aucun contact saisi pour ce fournisseur.');
    // 20/12/2026 : la ligne « Contacts » de la fiche (« – ⓘ », bulle « … dans les négociations de ce fournisseur. ») n'est plus sur cet écran : elle est vérifiée dans la fiche (N3-20b ci-dessous, H9 de fiche-fournisseur-harmonisee).
    await expect(fen(page).locator('[data-action="contact-ajouter"]')).toHaveText('+ Ajouter un contact');
    await rogner(page, info, 'N3-18c-aucun-contact');
  });
  test('N3-18d contacts illisibles : « – ⓘ » avec sa bulle', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3(), { contacts: 'panne' });
    await ouvrirContacter(page);
    const ligne = fen(page).locator('[data-role="contacts-illisibles"]');
    await expect(ligne.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas disponible pour l’instant : les contacts n’ont pas pu être lus\./);
    await rogner(page, info, 'N3-18d-contacts-illisibles');
  });
  test('N3-18e « payé » inconnu et ancien prix inconnu : « – ⓘ » et la case prix reste utilisable', async ({ page }, info) => {
    const d = jeuN3();
    d.haussesEtat = d.haussesEtat.filter((e) => e.article_fournisseur_id !== 'art-par');
    d.negociations[0] = { ...d.negociations[0], prix_avant: null, date_avant: null };
    d.discussions[1] = { ...d.discussions[1], prix_reference_garde: null };
    await ouvrirN3(page, d);
    await expect(ligneDe(page, NOM_PAR).locator('[data-role="prix-fleche"] [data-role="donnee-manquante"]').first()).toBeVisible();
    await ouvrirNote(page);
    await expect(fen(page).locator('[data-role="ligne-prix"][data-decision="d-par"] [data-role="paye-inconnu"] [data-role="info"]')).toHaveAttribute('aria-label', /Dernier prix inconnu : aucun achat de cet article n’a été retrouvé\./);
    await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
    await expect(fen(page).locator('[data-action="enregistrer-appel"]')).toBeEnabled();
    await rogner(page, info, 'N3-18e-prix-inconnus');
  });
  test('N3-18f écriture refusée : la phrase de la porte au-dessus de « Enregistrer », la note et le prix restent remplis', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3(), { refus: { noter_appel_fournisseur: { message: 'Cet appel ne peut pas être noté : la négociation est déjà fermée.' } } });
    await ouvrirNote(page);
    await fen(page).locator('[data-role="note-appel"]').fill('Il baisse.');
    await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
    await fen(page).locator('[data-action="enregistrer-appel"]').click();
    await expect(fen(page).locator('[data-role="erreur-appel"]')).toHaveText('Cet appel ne peut pas être noté : la négociation est déjà fermée.');
    await expect(fen(page).locator('[data-role="note-appel"]')).toHaveValue('Il baisse.');
    await expect(fen(page).locator('[data-role="prix-article"][data-decision="d-par"]')).toHaveValue('28');
    await rogner(page, info, 'N3-18f-ecriture-refusee');
  });
  test('N3-18g 079 absente : « Enregistrer » grisé avec « Pas disponible pour l’instant. » ; l’écran reste lisible', async ({ page }, info) => {
    await ouvrirN3(page, jeuN3(), { sans079: true });
    await ouvrirNote(page);
    await fen(page).locator('[data-role="note-appel"]').fill('Il baisse.');
    await expect(fen(page).locator('[data-action="enregistrer-appel"]')).toBeDisabled();
    await expect(fen(page).locator('[data-role="raison-enregistrer"]')).toHaveText('Pas disponible pour l’instant.');
    await fermerFenetre(page);
    await expect(ligneDe(page, NOM_CIM)).toBeVisible();
    await rogner(page, info, 'N3-18g-079-absente');
  });
  test('N3-18h cadre illisible : « Les négociations n’ont pas pu être lues. » + « Réessayer »', async ({ page }, info) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });
    await ouvrirN3(page, jeuN3(), { negociations: 'panne' });
    await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toContainText('Les négociations n’ont pas pu être lues.');
    await expect(cadre(page).locator('[data-action="reessayer-negociation"]')).toBeVisible();
    await rogner(page, info, 'N3-18h-illisible');
  });
  test('N3-18i hausse non calculable : la phrase le dit', async ({ page }, info) => {
    await poserFauxCarnets(page, { achats: {}, annuels: {}, decisions: { 'd-par': { article: 'art-par', sans: true }, 'd-cim': { article: 'art-cim', sans: true } } }); // aucun carnet : rien de calculable
    await ouvrirN3(page, jeuN3({ haussesEtat: [], cartes: [] }));
    await expect(cadre(page).locator('[data-role="chiffre-en-cours"] [data-role="donnee-manquante"]')).toHaveCount(2); // « – ⓘ » avec la raison, pour chacun des deux montants
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"] [role="tooltip"]').first()).toContainText('pas de carnet');
    await rogner(page, info, 'N3-18i-hausse-non-calculable');
  });
});

test('N3-19 étape 8 : « obtenu 28,00 € → facturé 30,00 € · nouvelle hausse » après un prix obtenu', async ({ page }, info) => {
  const d = jeuN3();
  d.negociations = [neg({ decision_id: 'd-fin', article_fournisseur_id: 'art-h1', designation: 'Brique rouge 5', unite_prix: 'lot', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 28, saisi_le: `${jour(-3)}T10:00:00Z`, prix_avant: 30, date_avant: jour(-30) }), ...d.negociations];
  d.discussions = [discussion({ decision_id: 'd-fin', article_fournisseur_id: 'art-h1', etat: 'accord', resultat: 'obtenu', prix_obtenu: 28 }), ...d.discussions];
  d.haussesEtat = d.haussesEtat.map((e) => (e.article_fournisseur_id === 'art-h1' ? { ...e, prix_dernier: 30, prix_premier: 25 } : e));
  await ouvrirN3(page, d);
  await allerOnglet(page, 'a-decider');
  await expect(cadre(page).locator('[data-role="ligne-nouvelle-hausse"][data-article="art-h1"] [data-role="obtenu-facture"]')).toHaveText('obtenu 28,00 € / lot → facturé 30,00 €');
  await rogner(page, info, 'N3-19-obtenu-facture');
});

test('N3-20b (20/12/2026) sans contact, la ligne « Contacts » de la fiche reste avec « – ⓘ » ; sa bulle renvoie aux négociations de ce fournisseur', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await poserBase(page, jeuN3({ contacts: [] }));
  await ouvrirFicheSeule(page, NOM_A);
  await expect(page.locator('[data-role="fiche"] [data-ligne="contacts"] dd [role="tooltip"]')).toHaveText('Aucun contact saisi : ajoute-le avec « Contacter le fournisseur », dans les négociations de ce fournisseur.');
});

test('N3-20 la fiche remplace le champ « E-mail » par les contacts (le principal en résumé)', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await poserBase(page, jeuN3());
  await ouvrirFicheSeule(page, NOM_A); // 20/12/2026 : la FICHE (la carte « Négociations » lit les contacts, comme le cadre avant elle)
  await expect(page.locator('[data-role="contacts-fiche"]')).toContainText('Contact Comptoir · 04 00 00 00 02 · comptoir@exemple.test');
  await expect(page.locator('.fiche-lignes, [data-ligne]').filter({ hasText: /^E-mail/ })).toHaveCount(0);
  await page.locator('[data-role="contacts-autres"] > summary').click(); // « (+ 1 autre) » montre la liste
  await expect(page.locator('[data-role="contacts-autres"] li')).toContainText('Contact Accueil');
  await page.locator('section[data-role="fiche-bloc-resume"]').screenshot({ path: `${DOSSIER}N3-20-fiche-contacts-ordinateur.png`, animations: 'disabled' }); // la ligne Contacts de la fiche (pas le cadre)
});

// ------------------------------------------------------------------ Les anciens critères (B4, B5, AV, N32, F, 2), réécrits pour l'écran N3 : mêmes vérifications, nouvel écran.
const ouvrirEncart = async (page) => { await cadre(page).locator('[data-action="contacter-groupe"]').click(); await expect(fen(page).locator('[data-role="encart-contact"]')).toBeVisible(); };
const sansDefilement = (page) => sansDefilementHorizontal(page);
const ligneAvoir = (x) => ({ decision_id: 'd-par', fournisseur_id: 'f-a', unite_prix: 'palette', prix_reference: 100, depuis: `${new Date().getFullYear()}-11-05`, raison: null, total: 280, nb_factures: 2, rang: 1, reference_source: 'factures', reference_date: `${new Date().getFullYear()}-10-02`, reference_numero: 'FA-1002',
  ligne_id: 'l1', facture_id: 'fa1', numero: 'FA-1101', date_facture: `${new Date().getFullYear()}-11-05`, prix_facture: 108, quantite: 10, ecart_unitaire: 8, montant: 80, ...x });
const AVOIRS = () => [ligneAvoir({}), ligneAvoir({ rang: 2, ligne_id: 'l2', facture_id: 'fa2', numero: 'FA-1203', date_facture: `${new Date().getFullYear()}-12-02`, prix_facture: 110, quantite: 20, ecart_unitaire: 10, montant: 200 }),
  ligneAvoir({ decision_id: 'd-sab', prix_reference: null, depuis: null, raison: 'refusee', total: null, nb_factures: null, ligne_id: null })];
async function attendreTiretInfo(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
test('B4-1 « Pour toi seulement » : l’avoir demandé (« Surcoût sur un an » retiré le 22/12/2026), le moins cher ailleurs avec son nom (écrit en toutes lettres), le dernier prix de chaque article dans son ⓘ (plus de prix moyen ni de comparaison dans cette bulle)', async ({ page }, info) => {
  await poserFauxCarnets(page, CARNETS_POUR_TOI());
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('h3')).toHaveText('Négociations chez ce fournisseur');
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  await ouvrirEncart(page);
  const pour = fen(page).locator('[data-role="pour-toi"]');
  await expect(pour.locator('[data-role="pour-toi-avoir"]')).toContainText(/Avoir demandé : 700,00\s*€/);
  await expect(pour.locator('[data-role="pour-toi-surcout"]')).toHaveCount(0);
  const parpaing = pour.locator('[data-role="pour-toi-moins-cher"]').filter({ hasText: 'Parpaing creux 20' });
  await expect(parpaing).toContainText('102,00');
  await expect(parpaing).toContainText(`chez ${NOM_B}`);
  await expect(pour.locator('[data-role="pour-toi-moins-cher"]').filter({ hasText: 'Sable 0/4' })).toContainText(NOM_B);
  await fermerFenetre(page);
  await ouvrirArticle(page, 'Parpaing creux 20');
  const detail = volet(page).locator('[data-role="volet-detail"]');
  await expect(detail).toContainText(/108,00\s*€/);
  await expect(detail).toContainText('le 20/11');
  await expect(detail).not.toContainText(/103,00|prix moyen|moins cher ailleurs|surcoût/i); // 22/12/2026
  expect(await sansDefilement(page)).toBe(true);
  await rogner(page, info, 'B4-1-pour-toi');
});

test('B4-2 « Négociations terminées » (repliées) : les économies obtenues aux deux prix et l’article négocié', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('button[data-action="preparer-appel"]')).toHaveCount(0); // « Préparer l'appel » est remplacé par « Contacter le fournisseur »
  await allerOnglet(page, 'terminees');
  const eco = cadre(page).locator('[data-role="economies-fiche"]');
  await expect(eco).toContainText('Économies obtenues chez ce fournisseur :');
  await expect(eco.locator('[data-role="economies-dernier-total"]')).toContainText(/≈\s*1\s*200\s*€\/an\s*au dernier prix/);
  await expect(eco.locator('[data-role="economies-moyen-total"]')).toContainText(/≈\s*720\s*€\/an\s*au prix moyen sur 12 mois/);
  await expect(cadre(page).locator('[data-role="negociees-liste"]')).toContainText(/1 article négocié : Ciment CEM II 35 kg, 105,00\s*€ → 95,00\s*€ le 02\/12\./);
  await rogner(page, info, 'B4-2-economies');
});

test('B4-3 cas vide : un fournisseur sans hausse ni négociation dit une seule phrase, bloc replié, sans montant inventé', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_B);
  await expect(cadre(page).locator('[data-role="bloc-resume"]')).toHaveCount(0); // 24/12/2026 : pas de second compteur au-dessus de la phrase
  // NG3 : le cadre n'est plus replié d'office (la phrase se lit tout de suite) ; « 0 € / an » est un vrai zéro, aucun montant n'est inventé.
  await expect(cadre(page).locator('[data-role="negociation-vide"]')).toHaveText('Aucune hausse à décider ni négociation chez ce fournisseur.');
  expect(await cadre(page).innerText()).not.toMatch(/[1-9]\d*\s*€/);
  await rogner(page, info, 'B4-3-cas-vide');
});

test('B4-4 cas d’erreur : la lecture des négociations échoue, le cadre le dit avec « Réessayer » (la fiche reste), puis se redessine sur place', async ({ page }, info) => {
  await poserBase(page, jeu(), { negociations: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toContainText('Les négociations n’ont pas pu être lues.');
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText(NOM_A);
  await rogner(page, info, 'B4-4-erreur');
  await page.evaluate(() => { window.__mode.negociations = null; });
  await cadre(page).locator('[data-action="reessayer-negociation"]').click();
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
});

test('B4-5 donnée manquante : calculs absents, prix moyen inconnu : « – ⓘ » avec sa bulle, jamais une ligne cachée ni un montant inventé', async ({ page }, info) => {
  const d = jeu();
  d.negociations[1] = { ...d.negociations[1], prix_moyen_avant: null, surcout_an_moyen: null, en_jeu_an_moyen: null };
  d.totaux[0] = { ...d.totaux[0], surcout_a_negocier_an_moyen: null };
  await poserBase(page, d, { calculs: 'absente' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2); // la ligne reste
  await ouvrirEncart(page);
  const sable = fen(page).locator('[data-role="pour-toi-moins-cher-tous"]'); // une cause = un seul « – ⓘ » pour tous les articles
  await attendreTiretInfo(sable, 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  await attendreTiretInfo(fen(page).locator('[data-role="pour-toi"] [data-role="pour-toi-avoir"]'), 'Le coût des hausses n\'est pas encore installé dans la base de cette maison.'); // la ligne reste, avec sa raison
  await fermerFenetre(page);
  await ouvrirArticle(page, 'Sable 0/4');
  const detail = volet(page).locator('[data-role="volet-detail"]');
  await expect(detail).toContainText(/Dernier prix\s+106,00\s*€/); // la bulle reste, sans prix moyen (22/12/2026) : rien n'y manque plus
  await expect(detail.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await rogner(page, info, 'B4-5-donnee-manquante');
});

test('B4-6 la liste et la fiche s’affichent d’abord : le cadre dit « Lecture des négociations… » puis se remplit sur place', async ({ page }, info) => {
  await poserBase(page);
  await page.addInitScript(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (u, i) => { if (String(u).includes('/v_negociations?') || String(u).endsWith('/v_negociations')) await new Promise((r) => { (window.__attentes ??= []).push(r); }); return f(u, i); }; window.__liberer = () => (window.__attentes ?? []).splice(0).forEach((r) => r()); });
  await ouvrirFiche(page, NOM_A);
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText(NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveText('Lecture des négociations…');
  await page.evaluate(() => window.__liberer());
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  const lectures = await page.evaluate(() => window.__lectures);
  expect(lectures.v_negociations).toBe(2); // une lecture partagée par le menu et la liste, une pour le cadre de la fiche
  expect(lectures.v_contacts_fournisseur ?? 0).toBeLessThanOrEqual(1); // les contacts : une seule lecture par ouverture de fiche
  await rogner(page, info, 'B4-6-lecture-puis-cadre');
});

test('B5-1 ⓘ de l’avoir demandé (dans « Pour toi seulement ») : le calcul achat par achat, et le même total que la case du haut (remplace le ⓘ du surcoût, retiré le 22/12/2026)', async ({ page }, info) => {
  await poserFauxCarnets(page, CARNETS_POUR_TOI());
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await ouvrirEncart(page);
  const bulle = await ouvrirBulle(page, 'voir-calcul-avoir');
  await expect(bulle.locator('[data-role="avoir-de-l-article"]')).toHaveText([/^Parpaing creux 20 : 300,00\s€$/, /^Sable 0\/4 : 400,00\s€$/]);
  const lignes = bulle.locator('[data-role="ligne-avoir"]');
  await expect(lignes).toHaveCount(2);
  expect(esp(await lignes.nth(0).textContent())).toBe('20/11/26 · FA-PAR-2 : 50 unités × 6,00 € = 300,00 €');
  expect(esp(await lignes.nth(1).textContent())).toBe('20/11/26 · FA-SAB-2 : 80 unités × 5,00 € = 400,00 €');
  await fermerFenetre(page);
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"]')).toContainText(/700,00\s€/);
  await rogner(page, info, 'B5-1-bulle-avoir');
});

test('B5-2 ⓘ de l’avoir demandé : un achat moins cher que la référence est dit avec son signe moins, et il baisse l’avoir de cet article seulement', async ({ page }, info) => {
  const c = CARNETS_POUR_TOI();
  c.achats['art-sab'].push({ facture_id: 'fc-sab-2', numero: 'FA-SAB-3', date: '2026-12-01', prix: 100, quantite: 100 }); // (100 − 101) × 100 = −100 €
  await poserFauxCarnets(page, c);
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await ouvrirEncart(page);
  const bulle = await ouvrirBulle(page, 'voir-calcul-avoir');
  await expect(bulle.locator('[data-role="avoir-de-l-article"]')).toHaveText([/^Parpaing creux 20 : 300,00\s€$/, /^Sable 0\/4 : 300,00\s€$/]);
  expect(esp(await bulle.locator('[data-role="ligne-avoir"]').nth(2).textContent())).toBe('01/12/26 · FA-SAB-3 : 100 unités × −1,00 € = −100,00 €');
  await expect(fen(page).locator('[data-role="pour-toi-avoir"]')).toContainText(/Avoir demandé : 600,00\s€/);
  await bulle.scrollIntoViewIfNeeded();
  await rogner(page, info, 'B5-2-bulle-achat-moins-cher');
});

test('B5-3 ⓘ des économies au dernier prix : (dernier prix au moment de la décision − prix convenu) × quantité, avec les dates, total de la base', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await allerOnglet(page, 'terminees');
  const bulle = await ouvrirBulle(page, 'voir-calcul-economies-dernier-total');
  await expect(bulle.locator('[data-role="voir-calcul-economies-dernier-total-titre"]')).toContainText(/Économies au dernier prix ≈\s*1\s*200\s*€\/an/);
  await expect(bulle.locator('[data-role="ligne-bulle"]').first()).toContainText(/Ciment CEM II 35 kg : \(105,00\s*€ le 18\/11 − 95,00\s*€ obtenu le 02\/12\) × 120 palettes × 12 ÷ 12 = 1\s*200\s*€/);
  await expect(bulle.locator('[data-role="total-bulle"]')).toContainText(/Total : 1\s*200\s*€\./);
  await bulle.scrollIntoViewIfNeeded();
  await rogner(page, info, 'B5-3-bulle-economies-dernier');
});

test('B5-4 ⓘ des économies au prix moyen ; les ⓘ de calcul sont de vrais <details> (HTML natif, sans JavaScript)', async ({ page }, info) => {
  await poserFauxCarnets(page, CARNETS_POUR_TOI());
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await allerOnglet(page, 'terminees');
  const bulle = await ouvrirBulle(page, 'voir-calcul-economies-moyen-total');
  await expect(bulle.locator('[data-role="voir-calcul-economies-moyen-total-titre"]')).toContainText(/Économies au prix moyen sur 12 mois ≈\s*720\s*€\/an/);
  await expect(bulle.locator('[data-role="ligne-bulle"]').first()).toContainText(/Ciment CEM II 35 kg : \(101,00\s*€ − 95,00\s*€ obtenu le 02\/12\) × 120 palettes × 12 ÷ 12 = 720\s*€/);
  // Au moins trois ⓘ de calcul, comme avant : les deux économies (onglet « Terminées ») et l’avoir demandé (fenêtre « Contacter », 24/12/2026).
  await expect(cadre(page).locator('details.cs-calcul[data-role^="voir-calcul-"]')).toHaveCount(2);
  await bulle.scrollIntoViewIfNeeded();
  await rogner(page, info, 'B5-4-bulle-economies-moyen');
  await ouvrirEncart(page);
  await expect(fen(page).locator('details.cs-calcul[data-role="voir-calcul-avoir"]')).toHaveCount(1);
});

const ev = (x) => ({ id: 'j0', decision_id: 'd-par', article_fournisseur_id: 'art-par', type: 'contact', ecrit_le: '2026-12-04T09:00:00Z', auteur: 'compta@exemple.test', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false, ...x });

test('N32-journal-absent la fiche se dessine comme avant sans la table du journal ou quand sa lecture tombe en panne : pas d’historique, pas d’erreur', async ({ page }) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => window.__lectures.v_journal_negociation ?? 0)).toBeGreaterThan(0);
  // NG3 : le tiroir « Historique » est toujours là ; journal illisible : « – ⓘ » avec sa raison, jamais de ligne qui disparaît.
  await allerOnglet(page, 'historique');
  await expect(cadre(page).locator('[data-role="negociation-historique"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="historique-non-lu"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
  await allerOnglet(page, 'terminees');
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toHaveCount(1);
  await cadre(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}N32-fiche-sans-journal.png`, animations: 'disabled' });
});

test('N32-journal-panne la lecture du journal tombe en panne : la fiche reste entière, sans historique ni erreur', async ({ page }) => {
  await poserBase(page, jeu({ journal: [ev({})] }), { journal: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => window.__lectures.v_journal_negociation ?? 0)).toBeGreaterThan(0);
  // NG3 : le tiroir « Historique » est toujours là ; journal illisible : « – ⓘ » avec sa raison, jamais de ligne qui disparaît.
  await allerOnglet(page, 'historique');
  await expect(cadre(page).locator('[data-role="negociation-historique"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="historique-non-lu"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
});

test('N32-historique avec le journal : une ligne par appel (jamais une par article), du plus récent au plus ancien, l’auteur lu dans les données', async ({ page }) => {
  await poserBase(page, jeu({ journal: [
    ev({ id: 'j4', article_fournisseur_id: 'art-cim', decision_id: 'd-cim', type: 'resultat', ecrit_le: '2026-12-05T09:00:00Z', prix_obtenu: 95, texte: 'accord par téléphone', appel_id: 'ap-9' }),
    ev({ id: 'j3', type: 'suivi', ecrit_le: '2026-12-04T11:00:00Z', texte: 'rappeler lundi', appel_id: 'ap-8' }),
    ev({ id: 'j2', decision_id: 'd-sab', article_fournisseur_id: 'art-sab', type: 'suivi', ecrit_le: '2026-12-04T11:00:00Z', texte: 'rappeler lundi', appel_id: 'ap-8' }),
    ev({ id: 'j1' }),
  ] }));
  await ouvrirFiche(page, NOM_A);
  const historique = cadre(page).locator('[data-role="negociation-historique"]');
  await allerOnglet(page, 'historique');
  const lignes = (await historique.locator('[data-role="historique-ligne"]').allTextContents()).map(esp);
  expect(lignes.filter((t) => t.includes('rappeler lundi'))).toHaveLength(1); // l'appel du 04/12 touche 2 articles : une seule ligne
  expect(lignes.some((t) => t.includes('95,00'))).toBe(true);
  expect(await sansDefilement(page)).toBe(true);
  await historique.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}N32-fiche-avec-journal.png`, animations: 'disabled' });
});

test('AV-1 « Avoir demandé » (dans « Pour toi seulement », « Avoir possible » avant le 22/12/2026) : le total, le détail ligne par ligne dans le ⓘ, d’où vient le prix de référence', async ({ page }, info) => {
  const c = carnetsSimples({ par: { reference: 100, dernier: 108, avant: 5, apres: 10 } });
  c.achats['art-par'].push({ facture_id: 'fc-par-2', numero: 'FA-1203', date: '2026-12-02', prix: 110, quantite: 20 });
  c.decisions['d-sab'] = { article: 'art-sab', sans: true };
  await poserFauxCarnets(page, c);
  await poserBase(page, jeu({ avoirs: AVOIRS(), journal: [], discussions: [discussion({ decision_id: 'd-par', article_fournisseur_id: 'art-par' }), discussion({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab' })] }));
  await ouvrirFiche(page, NOM_A);
  await ouvrirEncart(page);
  const avoir = fen(page).locator('[data-role="pour-toi-avoir"]');
  await expect(avoir).toContainText(/Avoir demandé\s*:?[\s\S]*280,00\s*€ · 1 sans calcul/);
  await avoir.locator('details summary').first().click();
  await expect(avoir.locator('[data-role="ligne-avoir"]')).toHaveCount(2);
  await expect(avoir.locator('[data-role="ligne-avoir"]').first()).toContainText(/20\/11\/26 · FA-PAR-2 : 10 unités × 8,00\s€ = 80,00\s*€/);
  await expect(avoir.locator('[data-role="ligne-avoir"]').last()).toContainText(/02\/12\/26 · FA-1203 : 20 unités × 10,00\s€ = 200,00\s*€/);
  await expect(avoir.locator('[data-role="avoir-de-l-article"]').last()).toContainText('Sable 0/4 : Négociation ouverte avant le nouveau calcul');
  // d'où vient le prix : la date et le prix de référence sont sous l'article, sa facture dans le message
  await expect(fen(page).locator('input[data-champ="prix-reference"][data-decision="d-par"]')).toHaveValue('100,00');
  expect(esp(await fen(page).locator('[data-role="texte-contact"]').inputValue())).toContain('Prix de référence : 100,00 € l’unité, facture FA-PAR-1 du 01/09/26');
  await rogner(page, info, 'AV-1-avoir');
});

test('AV-2 base sans le calcul : « – » avec son ⓘ sans jargon, le cadre garde ses lignes', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  await ouvrirEncart(page);
  await attendreTiretInfo(fen(page).locator('[data-role="pour-toi-avoir"]'), 'Le coût des hausses n\'est pas encore installé dans la base de cette maison.');
  await rogner(page, info, 'AV-2-sans-calcul');
});

test('2 sans nouvelles : « ⚠ à relancer » à partir de 7 jours (N2-11), la note remet à zéro, plus aucun « 14 jours »', async ({ page }, info) => {
  const d = jeuN3();
  d.discussions[1] = { ...d.discussions[1], contacte_le: `${jour(-6)}T09:00:00Z` };
  d.journal = [contactJournal('d-cim', 'art-cim', 6)];
  await ouvrirN3(page, d);
  await expect(ligneDe(page, NOM_CIM).locator('[data-role="a-relancer"]')).toHaveCount(0);
  await expect(cadre(page)).not.toContainText('14 jours');
  await rogner(page, info, '2-six-jours');
});

test('F2 le titre résume « 2 en cours · 1 à relancer · 2 à décider » ; dans l’écran Négociations du fournisseur le cadre est toujours ouvert (20/12/2026 : plus de bloc à replier)', async ({ page }, info) => {
  await ouvrirN3(page);
  await expect(cadre(page).locator('[data-role="compteur-negociations"]')).toHaveText('2 hausses à décider · 2 négociations en cours, dont 1 à relancer');
  await expect(cadre(page).locator('[data-role="bloc-resume"]')).toHaveCount(0); // 24/12/2026 : pas de second compteur
  await expect(cadre(page).locator('[data-action="basculer-bloc"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  await rogner(page, info, 'F2-replie');
});

test('F13 la dépense reste dans « Détails » de la fiche ; les autres fournisseurs et leur dépense sont dans « Pour toi seulement »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFicheSeule(page, NOM_A); // la fiche : la carte « Négociations » remplit la ligne « Dépensé sur N mois » (comme le cadre avant elle)
  const ligneD = page.locator('[data-ligne="depense"]');
  await expect(ligneD).toContainText('Dépensé sur 12 mois');
  await expect(ligneD).toContainText(/38\s*400\s*€\s*HT/);
  await page.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]').click(); // 20/12/2026 : « Pour toi seulement » est dans l'écran Négociations du fournisseur
  await ouvrirEncart(page);
  const autres = fen(page).locator('[data-role="pour-toi-autres"]');
  await expect(autres).toContainText(NOM_B);
  await expect(autres).toContainText(/21\s*700\s*€\s*HT sur 12 mois/);
  await expect(autres).toContainText(NOM_C);
  await page.screenshot({ path: `${DOSSIER}F13-depense-et-pour-toi-${info.project.name}.png`, fullPage: true, animations: 'disabled' });
});

test('F14 facture d’origine : sans elle, aucun lien ; avec elle, « Ouvrir la facture » dans le ⓘ de l’article', async ({ page }, info) => {
  await ouvrirN3(page, jeuN3(), { carnets: 'absente' });
  await ouvrirArticle(page, NOM_CIM);
  await expect(volet(page).locator('[data-role="ouvrir-facture"]')).toHaveCount(0);
  await rogner(page, info, 'F14-sans-facture');
});
test('F14 bis avec une facture d’origine : le numéro et « Ouvrir la facture »', async ({ page }, info) => {
  const d = jeuN3();
  d.discussions[1] = { ...d.discussions[1], facture_origine_id: 'fac-1', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-11-20', prix_facture_origine: 31.5, prix_reference_garde: 24 };
  await ouvrirN3(page, d, { carnets: 'absente' });
  await ouvrirArticle(page, NOM_CIM);
  const ligne = volet(page);
  await expect(ligne).toContainText('FA-1042');
  await expect(ligne.locator('[data-role="ouvrir-facture"]')).toHaveText('Ouvrir la facture');
  await rogner(page, info, 'F14-avec-facture');
});

test('F17 aucune négociation terminée : une seule phrase, ni « Aucun prix convenu » ni « (0) »', async ({ page }, info) => {
  await ouvrirN3(page);
  await allerOnglet(page, 'terminees');
  await expect(cadre(page).locator('[data-role="terminees-vide"]')).toHaveText('Aucune négociation terminée chez ce fournisseur.');
  await expect(cadre(page)).not.toContainText('Aucun prix convenu');
  await expect(cadre(page).locator('[data-onglet="terminees"]').first()).toContainText('(0)'); // l'onglet reste là, avec son « (0) »
  await rogner(page, info, 'F17-aucune-terminee');
});

test('F18 « Terminées (1) » est un onglet (24/12/2026, avant : un tiroir replié) : les économies obtenues puis la liste avec « Changer le prix »', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-onglet="terminees"]').first()).toContainText('Terminées (1)');
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toHaveCount(0);
  await allerOnglet(page, 'terminees');
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toContainText(/≈\s*1\s*200\s*€\/an/);
  await expect(cadre(page).locator('[data-role="negociation-terminee"]')).toHaveCount(1);
  await rogner(page, info, 'F18-terminees');
});

test('F19 « Historique (N) » est un onglet (24/12/2026, avant : un tiroir replié)', async ({ page }, info) => {
  await ouvrirN3(page, jeuN3({ journal: [contactJournal('d-par', 'art-par', 0)] }));
  await expect(cadre(page).locator('[data-onglet="historique"]').first()).toContainText('Historique (1)');
  await expect(cadre(page).locator('[data-role="historique-ligne"]')).toHaveCount(0);
  await allerOnglet(page, 'historique');
  await expect(cadre(page).locator('[data-role="historique-ligne"]')).toHaveCount(1);
  await rogner(page, info, 'F19-historique');
});

test('F22 le cas du dessin tient avec peu de ⓘ visibles, en mode sombre et en mode clair', async ({ page }, info) => {
  await ouvrirN3(page);
  const n = await cadre(page).locator('[data-role="donnee-manquante"], details.cs-calcul, [data-role="info"]:not([data-role="donnee-manquante"] [data-role="info"])').filter({ visible: true }).count();
  expect(n).toBeLessThanOrEqual(8);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await rogner(page, info, 'F22-sombre');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await rogner(page, info, 'F22-clair');
});

// ------------------------------------------------------------------ Compléments N3 (remplacent les tests des anciennes cartes : N23, N24, N25, 1 à 5, N26, N27)
test('N3-06c la porte refuse de noter la copie : la phrase de la porte est dite, rien n’est marqué contacté, le texte reste', async ({ page }, info) => {
  await autoriserPressePapiers(page);
  await ouvrirN3(page, jeuN3(), { refus: { noter_contacts_groupes: { message: 'Pas possible : la négociation a changé.' } } });
  await ouvrirContacter(page);
  const avant = await fen(page).locator('[data-role="texte-contact"]').inputValue();
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toHaveCount(0);
  await expect(page.locator('.toast-erreur')).toContainText('Pas possible : la négociation a changé.');
  await expect(etatContact(page, NOM_PAR)).toContainText('À contacter');
  await expect(fen(page).locator('[data-role="texte-contact"]')).toHaveValue(avant);
  await rogner(page, info, 'N3-06c-copie-refusee-par-la-porte');
});

test('N3-06d les cases du message : toutes cochées au départ ; le texte suit les cases ; aucune case = « Copier » grisé', async ({ page }, info) => {
  await ouvrirN3(page);
  await ouvrirContacter(page);
  const cases = fen(page).locator('[data-role="case-article"]');
  await expect(cases).toHaveCount(2);
  for (const c of await cases.all()) await expect(c).toBeChecked();
  const zone = fen(page).locator('[data-role="texte-contact"]');
  await fen(page).locator('li[data-decision="d-cim"] [data-role="case-article"]').uncheck();
  await expect(zone).toHaveValue(new RegExp(NOM_PAR));
  await expect(zone).not.toHaveValue(new RegExp(NOM_CIM));
  await fen(page).locator('li[data-decision="d-par"] [data-role="case-article"]').uncheck();
  await expect(fen(page).locator('[data-action="copier-texte"]')).toBeDisabled();
  await rogner(page, info, 'N3-06d-aucune-case');
});

test('N3-05b « Copier pour moi » copie la fiche interne (articles, autres fournisseurs) ; ce texte n’est jamais celui du message', async ({ page }, info) => {
  await autoriserPressePapiers(page);
  await ouvrirN3(page, jeuN3({ avoirs: AVOIRS() }));
  await ouvrirContacter(page);
  await fen(page).locator('[data-action="copier-pour-moi"]').click();
  const copie = await page.evaluate(() => navigator.clipboard.readText());
  expect(copie).toContain(NOM_PAR);
  expect(copie).toContain(NOM_CIM);
  expect(copie).not.toBe(await fen(page).locator('[data-role="texte-contact"]').inputValue());
  expect(await actionsVues(page)).not.toContain('noter_contacts_groupes'); // copier pour soi n'écrit rien
  await rogner(page, info, 'N3-05b-copier-pour-moi');
});

test('N3-11b le dernier prix noté : le cadre reste ouvert, dit « aucune en cours · 1 terminée » et « plus rien à négocier » ; les terminées montrent l’article', async ({ page }, info) => {
  const d = jeuN3({ aDecider: [], haussesEtat: [], discussions: [jeuN3().discussions[0]] });
  d.negociations = [d.negociations[0]];
  d.journal = [];
  await ouvrirN3(page, d);
  await ouvrirNote(page);
  await fen(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('28');
  await fen(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText(`${NOM_PAR} : fermé à 28,00 €.`);
  await expect(cadre(page).locator('[data-role="plus-rien"]')).toBeVisible();
  await expect(cadre(page).locator('[data-role="compteur-negociations"]')).toContainText('1 terminée');
  await expect(cadre(page).locator('[data-role="ecran-negociation"], [data-role="plus-rien"]').first()).toBeVisible(); // 20/12/2026 : le cadre de l'écran Négociations ne se replie pas
  await rogner(page, info, 'N3-11b-plus-rien');
});
