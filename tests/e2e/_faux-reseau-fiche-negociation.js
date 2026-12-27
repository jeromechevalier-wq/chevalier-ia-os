// Faux réseau PARTAGÉ des tests de l'écran de négociation d'un fournisseur (NG3, 18/12/2026) : copie de celui de achatsfournisseurs-negociation.spec.js (un spec n'en importe pas un autre),
// avec la porte `accepter_hausses` en plus (succès ; refus simulé par `window.__mode.refus` ; base sans 118 par `window.__mode.sans118`). Données inventées, aucun nom réel.
import { expect, connecter, ecrireDocument, jour, retenirResumeEtDetailsOuverts } from './outils.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';

export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
export const ROUTE = 'achatsfournisseurs/liste';
const esp = (s) => String(s).replace(/[  ]/g, ' ');

export const NOM_A = 'Établissements Marchand Matériaux du Sud';
export const NOM_B = 'Comptoir Provençal des Matériaux de Construction';
export const NOM_C = 'Négoce Durance Bois, Béton et Agrégats';
export const fourn = (id, nom, siren) => ({ fournisseur_id: id, siren, nom, iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
export const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'f-a', fournisseur: NOM_A, designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20',
  prix_moyen_avant: 103, mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100,
  reference_decision_id: 'ref-1', ...x });
export const calc = (x) => ({ fournisseur_id: 'f-a', fournisseur: NOM_A, mois_couverts: 12, periode_mois: 12, nb_achats_periode: 3, ...x });

/** Le jeu des dessins : A (ce fournisseur) a 2 articles à négocier (700 € et 220 €) et 1 négocié (1 200 € et 720 €) ; B est le moins cher des deux, C pour le sable au prix moyen. */
export function jeu(x = {}) {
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
export async function poserBase(page, donnees = jeu(), modes = {}) {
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
      if (nom === 'accepter_hausses') {
        if (window.__mode.sans118) return rep(404, { code: 'pas_installe', message: 'pas installé' });
        const ids = (corps.hausses ?? []).map((x) => x.article_fournisseur_id);
        etat.aDecider = (etat.aDecider ?? []).filter((x) => !ids.includes(x));
        for (const id of ids) { const h = (etat.haussesEtat ?? []).find((x) => x.article_fournisseur_id === id); if (h) Object.assign(h, { a_traiter: false, decision: 'acceptee' }); }
        return rep(200, { ok: true, decision_ids: ids.map((id) => `dec-${id}`), nb: ids.length });
      }
      if (nom === 'noter_contacts_groupes') {
        const appel = `ac-${++compteur}`;
        window.__copierCarnets?.(corps.decision_ids); // étape 4 des hausses : la copie garde l'avoir demandé du moment (tests/e2e/_faux-carnets.js)
        for (const id of corps.decision_ids) { const d = disc(id); if (d) Object.assign(d, { etat: 'en_discussion', contacte_le: maintenantIso(), contacte_par: 'gestion@exemple.fr' }); ecrit({ decision_id: id, article_fournisseur_id: nego(id)?.article_fournisseur_id, type: 'contact', appel_id: appel }); }
        return rep(200, { ok: true, appel_id: appel });
      }
      if (nom === 'annuler_contacts_groupes') {
        for (const id of corps.decision_ids) {
          const i = etat.journal.findIndex((x) => x.decision_id === id && x.type === 'contact' && !x.annule_par && (!corps.appel_id || x.appel_id === corps.appel_id));
          if (i < 0) continue;
          // E5 : le contact noté par un e-mail parti reste dans le journal, avec sa ligne d'annulation (comme dans la base) : l'historique garde « e-mail envoyé ».
          if ((etat.envois ?? []).some((e) => e.reference === etat.journal[i].appel_id)) { const c = etat.journal[i]; c.annule_par = true; ecrit({ decision_id: id, article_fournisseur_id: c.article_fournisseur_id, type: 'contact_annule', annule_id: c.id }); }
          else etat.journal.splice(i, 1);
          const reste = etat.journal.some((x) => x.decision_id === id && x.type === 'contact' && !x.annule_par);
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
      if (nom === 'ajouter_contact_fournisseur') { const c = { id: `c-${++compteur}`, fournisseur_id: corps.fournisseur_id, nom: corps.nom ?? null, telephone: corps.telephone ?? null, email: corps.email ?? null, principal: corps.principal === true || etat.contacts.filter((x) => x.fournisseur_id === corps.fournisseur_id).length === 0, cree_le: maintenantIso(), ...(corps.etablissement_id ? { etablissement_id: corps.etablissement_id } : {}) }; if (c.principal) for (const x of etat.contacts) if (x.fournisseur_id === c.fournisseur_id) x.principal = false; etat.contacts.push(c); return rep(200, { ok: true, id: c.id }); }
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
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname.startsWith('/action/')) { const nom = u.pathname.slice('/action/'.length); const corps = JSON.parse(init.body || '{}'); 
          // Étape 3 : la proposition est une LECTURE (window.__propositions). Sans fausse porte posée (tests/_fausse-proposition.js) : une base pas encore à jour, donc le geste d'avant.
          if (nom === 'suggerer_negociation') { (window.__propositions ??= []).push(corps); const p = await window.__fausseProposition?.(corps); return p ? rep(p.statut, p.corps) : rep(404, { code: 'pas_installe', message: 'pas installé' }); }
          // E5 : l'état de la boîte d'envoi et le suivi des e-mails partis sont des LECTURES (window.__courriel.lectures) ; sans réglage posé par le test : une boîte pas branchée.
          // `window.__courriel` : { etat (réponse, ou 'panne' | 'absente'), refus: { statut, code } pour `courriel_envoyer`, metier }.
          if (nom === 'courriel_etat' || nom === 'courriel_suivi') {
            const c = (window.__courriel ??= {}); (c.lectures ??= []).push({ action: nom, corps });
            if (nom === 'courriel_suivi') return rep(200, { ok: true, envois: (etat.envois ?? []).filter((e) => (corps.references ?? []).includes(e.reference)) });
            if (c.etat === 'panne') return rep(500, { message: 'panne simulée' });
            if (c.etat === 'absente') return rep(404, { code: 'action_inconnue', message: 'Action inconnue.' });
            return rep(200, c.etat ?? { ok: true, branche: false, de: null, restant_aujourd_hui: null });
          }
          window.__actions.push({ action: nom, corps });
          // E5 : l'envoi simulé. Aucun e-mail ne part : le contact est noté comme le ferait le serveur (même transaction que l'issue), et l'envoi est gardé pour `courriel_suivi`.
          if (nom === 'courriel_envoyer') {
            const c = window.__courriel ?? {};
            if (c.porte) await c.porte; // l'envoi reste « en cours » tant que le test ne le lâche pas
            if (c.refus) return rep(c.refus.statut ?? 409, { code: c.refus.code, message: 'refus simulé' });
            const metier = c.metier ?? 'fait';
            const parti = maintenantIso();
            if (metier === 'fait') { const r = await (await porte('noter_contacts_groupes', { decision_ids: corps.cible.decision_ids })).json(); (etat.envois ??= []).push({ reference: r.appel_id, parti_le: parti, destinataires: corps.a }); }
            return rep(200, { ok: true, etat: 'parti', parti_le: parti, refusees: [], metier });
          }
          if (nom === 'ouvrir_negociation' && window.__proposition?.refusOuvrir) return rep(409, window.__proposition.refusOuvrir);
          if (nom === 'ouvrir_negociation') { await porte('decider_hausse', { ...corps, decision: 'a_negocier' }); return rep(200, { ok: true, decision_id: `dec-${corps.article_fournisseur_id}`, deja_ouverte: window.__proposition?.dejaOuverte === true }); }
          if (nom === 'regler_reference_negociation') { const p = window.__reglerReference?.(corps); return p ? rep(p.statut, p.corps) : rep(404, { code: 'pas_installe', message: 'pas installé' }); }
          return porte(nom, corps); }
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket-1');
        if (u.pathname.startsWith('/rest/v1/')) window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        // Étape 4 : les carnets du coût des hausses (posés par tests/e2e/_faux-carnets.js) ; sans eux, une base qui n'a pas la migration 137.
        const carnets = window.__lireCarnets?.(vue, u.searchParams);
        if (carnets) return Array.isArray(carnets.corps) ? liste(carnets.corps) : rep(carnets.statut, carnets.corps);
        // « Factures citées dans ce message » : la lecture des chemins (`etat.fichiers` : identifiant → chemin ou null ; `mode.fichiers` : 'panne'), le lien signé, puis le fichier (`mode.telechargement` : 'panne').
        if (vue === 'factures' && (u.searchParams.get('select') ?? '') === 'id,fichier_path') return selon(window.__mode.fichiers) ?? liste(filtrer(Object.entries(etat.fichiers ?? {}).map(([id, fichier_path]) => ({ id, fichier_path })), u, 'id'));
        if (u.pathname.startsWith('/storage/v1/object/sign/')) {
          if (init.method === 'POST') return rep(200, { signedURL: `/object/sign/${u.pathname.slice('/storage/v1/object/sign/'.length)}?token=essai` });
          if (window.__mode.telechargement === 'panne') return rep(404, { code: 'introuvable', message: 'Fichier introuvable.' });
          return new Response(new Blob(['%PDF-1.4 essai'], { type: 'application/pdf' }), { status: 200 });
        }
        // E5 : les agences (`etat.agences` : [{ id, fournisseur_id, nom_agence, ville, actif }], `etat.agencesFactures` : identifiant de facture → agence). Sans elles : une base sans le lien contact → agence.
        if (vue === 'factures' && (u.searchParams.get('select') ?? '') === 'id,etablissement_id' && etat.agencesFactures) return liste(filtrer(Object.entries(etat.agencesFactures).map(([id, etablissement_id]) => ({ id, etablissement_id })), u, 'id'));
        if (vue === 'v_contacts_fournisseur_agence') {
          if (!etat.agences || !etat.contacts) return inconnu();
          const agence = (id) => etat.agences.find((a) => a.id === id);
          return liste(filtrer(etat.contacts, u, 'fournisseur_id').sort((a, b) => Number(b.principal) - Number(a.principal)).map((c) => ({ ...c, etablissement_id: c.etablissement_id ?? null, agence_nom: agence(c.etablissement_id)?.nom_agence ?? null, agence_ville: agence(c.etablissement_id)?.ville ?? null, agence_active: agence(c.etablissement_id)?.actif ?? null })));
        }
        if (vue === 'factures') return liste(factsDe(etat.file));
        if (vue === 'ibans_confirmes') return liste([]);
        if (vue === 'fournisseurs') return liste(etat.fournisseurs);
        if (vue === 'etablissements_fournisseur') return liste(filtrer(filtrer(etat.agences ?? [], u, 'id'), u, 'fournisseur_id'));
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
export const ouvrirFicheSeule = async (page, nom) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: nom }).click();
};
export const ouvrirFiche = async (page, nom) => {
  await ouvrirFicheSeule(page, nom);
  await page.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]').click();
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
};
export const cadre = (page) => page.locator('[data-role="negociation-fiche"]');
export const maintenant = () => new Date().toISOString();
export const discussion = (x) => ({ decision_id: 'd-par', article_fournisseur_id: 'art-par', etat: 'en_discussion', decision_archivee_le: null, decide_par: 'gestion@exemple.fr', decide_le: maintenant(), prix_decision: 31.5, contacte_le: maintenant(), contacte_par: 'gestion@exemple.fr',
  facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, ligne_origine_id: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null, prix_reference_garde: null, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x });
export const etatHausse = (id, x = {}) => ({ article_fournisseur_id: id, nb_dates: 3, date_premier: jour(-300), date_dernier: jour(-20), prix_premier: 24, prix_dernier: 29, variation_pct: 20, en_hausse: true, a_traiter: true, ...x });
