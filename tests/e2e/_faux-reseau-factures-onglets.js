// Faux réseau du module Achats « Factures » pour les tests des onglets (PR P6) : copie fidèle de celui de achatsfactures-appli.spec.js (retiré le 23/12/2026), exportée ;
// une option en plus : `toutesAValider` (les 8 factures à valider de tests/_donnees-achatsfactures.js). Le crochet `window.__accesBase` ne marche qu'avec les émulateurs.
// Fausses données inventées (dépôt public) : tests/_donnees-achatsfactures.js ; fournisseur de la fiche : « Point Q Matériaux » (a1 et a14 sont reconnues par son SIREN, les autres sont sans fournisseur reconnu).
import { listeComplete } from '../_donnees-achatsfactures.js';
import { poserFauxPreferences } from './_faux-preferences.js';

export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai',
  webhooks: { actions: https('hooks.exemple.test', '/actions'), validation: https('hooks.exemple.test', '/validation'), ajoutFacture: https('hooks.exemple.test', '/ajout'), suggestions: https('hooks.exemple.test', '/suggestions') } });

/** Un petit PDF d'une page, fabriqué ici (décalages calculés). */
function pdfFictif() {
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', null];
  const flux = '0.9 g 20 20 260 360 re f';
  objets[3] = `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`;
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}

// Numéros inventés mais valides (clé de l'IBAN) : aucune vraie donnée.
const SIRET_PP = '50000000500008';
export const SIREN_PP = SIRET_PP.slice(0, 9);
const IBAN_CONFIRME = 'FR7830004000010000012345678';
const IBAN_NOUVEAU = 'FR4810278000010002000000001';
const AGENCES = [{ id: 'ag1', fournisseur_id: 'fo1', siret: SIRET_PP, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }];
export const FOURNISSEURS = [{ id: 'fo1', siren: SIREN_PP, nom: 'Point Q Matériaux', statut: 'actif' }];
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline', client: 'Client fictif', adresse: '1 rue des essais 75000 Valmoran', statut: 'en_cours', code: 'CH-1', archive: false }];
const REFERENCES = [{ id: 'r1', nom: 'Ciment gris 35 kg', unite_reference: 'sac', actif: true }, { id: 'r2', nom: 'Sable fin', unite_reference: 't', actif: true }];
const ARTICLES = [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'REF-1', designation: 'Ciment fictif 35 kg', unite: 'sac' }];
const LIGNES_A1 = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: `REF-${p}`, designation: `Article fictif ${p}`, quantite: p, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100 * p, taux_tva: 20 }));
const IBANS = [{ id: 'ib1', fournisseur_id: 'fo1', siren: SIREN_PP, iban: IBAN_CONFIRME, facture_id: 'h9', moyen_verification: 'Appel au numéro connu', confirme_par: 'test@exemple.example', confirme_le: '2026-06-01T08:00:00Z', revoque_le: null, motif_revocation: null }];

/** Trois factures à valider : a1 (Point Q Matériaux, fournisseur connu), a14 (Point Q Matériaux, doublon), a12 (Ferronnerie du Verdon, fournisseur INCONNU de la table). Les factures décidées sont anciennes. */
const ARRIVEES = { a1: '2026-11-18T08:00:00Z', a14: '2026-11-19T08:00:00Z', a12: '2026-11-20T08:00:00Z' };
const lignesTable = ({ sansAValider = false, retouches = {}, toutesAValider = false } = {}) => listeComplete()
  .filter((f) => (f.statut === 'a_valider' ? !sansAValider && (toutesAValider || f.id in ARRIVEES) : true))
  .map((f) => { const { chantiers, etablissements_fournisseur, ...r } = { ...f, ...(retouches[f.id] ?? {}) };
    return { ...r, created_at: ARRIVEES[f.id] ?? '2025-03-01T08:00:00Z', date_decision: r.date_decision ? '2025-03-03T08:00:00Z' : null, chantier_id: null, etablissement_id: r.etablissement_id ?? null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: null, email_message_id: null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null }; });

/**
 * Faux réseau posé AVANT le chargement : lectures filtrées comme le ferait la base, stockage, tickets, webhook de validation et actions métier (rouvrir, revoquer_iban, creer_agence, modifier_chantier, creer_chantier),
 * et la porte de la base (/action/iban_exact, /action/iban_faux, /action/iban_change : les gestes IBAN, PR A15-2). `ibansFaux` : la table des IBAN faux (absente par défaut : 404).
 * `options` (PERF1 · P5 : `pageFacture`, absent = l'écran ne demande jamais l'action) : { toutesAValider (les 8 factures « à valider » de la liste, pas seulement 3), sansAValider, decideesCeMois (h1 acceptée et h2 refusée « maintenant »), fournisseursEnPanne, retouches ({ idFacture: champs remplacés }), ibans }. Les décisions sont datées de l'instant du test (bilan du jour).
 * Pendant le test : `window.__faux.fournisseursEnPanne` / `chantiersEnPanne` (pannes), et `retenir` / `lacher` (une réponse retenue le temps de regarder l'écran qui attend).
 */
export async function poserFauxReseau(page, options = {}) {
  await poserFauxPreferences(page); // PR P8 : la fausse porte des préférences (aucune préférence enregistrée)
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, articles, ibans, ibansFaux, lignesA1, decideesCeMois, fournisseursEnPanne, modeEmploi, references, emailAbsent, ibansSaisis, etatsSaisis, couts, negociation, affectation, pageFacture }) => {
    const maintenant = () => new Date().toISOString();
    const faux = { factures: structuredClone(factures), chantiers: structuredClone(chantiers), agences: structuredClone(agences), fournisseurs: structuredClone(fournisseurs), articles, ibans: structuredClone(ibans), ibansFaux: ibansFaux ? structuredClone(ibansFaux) : null, references: structuredClone(references), fournisseursEnPanne, chantiersEnPanne: false, attentes: [], ibansSaisis: structuredClone(ibansSaisis ?? []), etatsSaisis: etatsSaisis ? structuredClone(etatsSaisis) : null, couts: couts ? structuredClone(couts) : null, negociation: negociation ? structuredClone(negociation) : null, pageFacture };
    if (decideesCeMois) for (const f of faux.factures) {
      if (f.id === 'h1') Object.assign(f, { date_decision: maintenant(), created_at: new Date(Date.now() - 24 * 3600 * 1000).toISOString() });
      if (f.id === 'h2') Object.assign(f, { date_decision: maintenant(), archivee_le: null });
    }
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const filtre = (lignes, u, cles) => lignes.filter((l) => cles.every((k) => {
      const v = u.searchParams.get(k);
      if (!v) return true;
      if (v.startsWith('eq.')) return String(l[k]) === v.slice(3);
      if (v.startsWith('neq.')) return String(l[k]) !== v.slice(4);
      if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(l[k])); // spec 10 (PR 10c) : numéros des factures rejetées comme doublon
      return true;
    }));
    const trier = (lignes, u) => (u.searchParams.get('order')?.startsWith('created_at.asc') ? [...lignes].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) : lignes);
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const pref = window.__fauxPreferences?.traiter(u, init);
      if (pref) return pref;
      const corps = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, chemin: u.pathname, corps, id: u.searchParams.get('id'), q: u.search });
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
        window.__faux.pageFactureLectures = j.lectures; // V1 : ce que l'action a rendu (aucun GET restant ne doit le redemander)
        return rep({ ok: true, lectures: j.lectures });
      }
      // PR A1 (29/11/2026) : les gestes des Achats passent par la porte (POST /action/<nom>, sans ticket ni webhook). Le faux réseau leur applique la règle de
      // l'ancien webhook (appel interne, jamais noté dans __appels) et rend un refus sous la forme de la porte ({ code, message }).
      // Spec 10, PR 10c : rejeter et annuler le rejet (migration 113), la règle de la porte en petit (statut vu, déjà rejetée, retour à l'état d'avant).
      // `faux.refusRejet` / `faux.refusAnnulation` : la porte refuse ({ code, message }) ; `faux.rejets` : les factures rejetées comme doublon (vue factures_rejets, `original_de`).
      if ((u.pathname === '/action/rejeter_facture' || u.pathname === '/action/annuler_rejet_facture') && init.method === 'POST' && !init.interne) {
        for (const a of [...faux.attentes]) if (a.chemin === u.pathname) await a.promesse; // réponse retenue par le test
        const fr = faux.factures.find((x) => x.id === corps.facture_id);
        if (!fr) return rep({ code: 'facture_introuvable', message: 'Facture introuvable.' }, 404);
        if (u.pathname === '/action/rejeter_facture') {
          if (faux.refusRejet) return rep({ ok: false, ...faux.refusRejet }, 409);
          if (fr.statut === 'refusee') return rep({ code: 'deja_rejetee', message: 'Cette facture est déjà rejetée.' }, 409);
          if (fr.statut !== corps.ancien_statut_vu) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
          (faux.rejetsRecus ??= []).push(structuredClone(corps));
          const avant = fr.statut;
          Object.assign(fr, { avant_rejet: avant, statut: 'refusee', motif_refus: corps.phrase ? `${corps.motif_type} : ${corps.phrase}` : corps.motif_type, date_decision: maintenant(), decide_par: 'test@exemple.example' });
          // Spec 10, PR 10d : la ligne de la vue `factures_rejets` (motif, phrase, original et son numéro, date, auteur), comme la migration 113 ; l'annulation la retire.
          const libelle = { fraude: 'Fraude', erreur: 'Erreur', pas_une_facture: 'Ce n\'est pas une facture', doublon: 'Doublon' }[corps.motif_type];
          const original = corps.original_id ? faux.factures.find((x) => x.id === corps.original_id) ?? null : null;
          faux.rejets = [...(faux.rejets ?? []).filter((x) => x.facture_id !== fr.id || x.original_de), { facture_id: fr.id, motif_type: corps.motif_type, motif_refus: corps.phrase ? `${libelle} : ${corps.phrase}` : libelle,
            original_id: original?.id ?? null, original_numero: original?.numero ?? null, rejetee_le: fr.date_decision, rejetee_par: 'test@exemple.example' }];
          return rep({ ok: true, statut: 'refusee', ancien_statut: avant, suivis_en_cours: 0 });
        }
        if (faux.refusAnnulation) return rep({ ok: false, ...faux.refusAnnulation }, 409);
        if (fr.statut !== 'refusee') return rep({ code: 'facture_non_rejetee', message: 'Cette facture n’est pas rejetée : il n’y a rien à annuler.' }, 409);
        (faux.annulationsRecues ??= []).push(structuredClone(corps));
        const avant = fr.avant_rejet ?? 'a_valider';
        faux.rejets = (faux.rejets ?? []).filter((x) => x.facture_id !== fr.id || x.original_de);
        Object.assign(fr, { statut: avant, motif_refus: null, date_decision: avant === 'acceptee' ? maintenant() : null, decide_par: avant === 'acceptee' ? 'test@exemple.example' : null });
        return rep({ ok: true, retour: avant === 'acceptee' ? 'acceptee' : 'a_traiter', raison: faux.raisonAnnulation ?? null }) // `faux.raisonAnnulation` : l'agence ou le chantier d'avant a disparu (C11);
      }
      // 198 (R9d) : « Ce sont deux factures différentes ». `faux.memeConfirmees` : les lignes de la vue (absente par défaut : 404, base sans 198) ; `faux.defaire` : la réponse de la porte ;
      // `faux.refusDefaire` = { code, message } : la porte refuse ; `faux.defaireEnPanne` : 500 sans phrase. Après un clic réussi, la ligne n'est plus rendue.
      if (u.pathname === '/rest/v1/v_factures_meme_confirmees') return faux.memeConfirmees ? liste(filtre(faux.memeConfirmees, u, ['autre_id'])) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/action/defaire_meme_facture' && init.method === 'POST' && !init.interne) {
        for (const a of [...faux.attentes]) if (a.chemin === u.pathname) await a.promesse;
        if (faux.defaireEnPanne) return rep({}, 500);
        if (faux.refusDefaire) return rep({ ok: false, ...faux.refusDefaire }, 409);
        (faux.defairesRecus ??= []).push(structuredClone(corps));
        faux.memeConfirmees = (faux.memeConfirmees ?? []).filter((x) => x.autre_id !== corps.autre_id);
        const fr = faux.factures.find((x) => x.id === corps.autre_id);
        if (fr?.statut === 'refusee') { Object.assign(fr, { statut: faux.defaire?.recue_retour === 'acceptee' ? 'acceptee' : 'a_valider', motif_refus: null, date_decision: null, decide_par: null }); faux.rejets = (faux.rejets ?? []).filter((x) => x.facture_id !== fr.id); }
        return rep({ ok: true, deja_fait: false, lignes_archivees: 0, champs_remis: [], ...(faux.defaire ?? {}) });
      }
      if (u.pathname === '/rest/v1/factures_rejets') return liste(filtre(faux.rejets ?? [], u, ['facture_id']));
      // Spec 10, PR 10d : la vue de l'état calculé (104). Absente par défaut (base sans 104 : l'étiquette prend le mot de repli) ; `faux.etatsIa` = { idFacture: { cases_attendues, cases_decidees, marquee_traitee } } :
      // une ligne par facture connue (2 cases attendues, aucune décidée, sauf indication), avec le statut du moment ; `faux.etatIaEnPanne` : la lecture échoue (500).
      if (u.pathname === '/rest/v1/factures_etat_ia') {
        if (faux.etatIaEnPanne) return rep({ code: 'panne', message: 'Panne.' }, 500);
        if (!faux.etatsIa) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        return liste(filtre(faux.factures.map((x) => ({ facture_id: x.id, statut: x.statut, cases_attendues: 2, cases_decidees: 0, marquee_traitee: false, ...(faux.etatsIa[x.id] ?? {}) })), u, ['facture_id']));
      }
      const geste = /^\/action\/(refuser_facture|rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.exec(u.pathname);
      if (geste && init.method === 'POST' && !init.interne) {
        const decision = { refuser_facture: 'refuser' }[geste[1]];
        const ancien = decision ? ['/validation', { ...corps, decision }] : ['/actions', { ...corps, action: geste[1] === 'rouvrir_facture' ? 'rouvrir' : geste[1] }];
        const r = await fetchImpl(`${u.origin}${ancien[0]}`, { method: 'POST', body: JSON.stringify(ancien[1]), interne: true });
        if (r.ok) return r;
        const j = await r.json().catch(() => ({}));
        return rep({ code: j.code ?? 'refus_essai', message: j.erreur ?? j.message ?? (j.code === 'deja_traitee' ? 'Cette facture a déjà été traitée.' : 'Refusé.') }, r.status);
      }
      for (const a of [...faux.attentes]) if (a.chemin === u.pathname && (!a.id || u.searchParams.get('id') === `eq.${a.id}`) && (!a.factureId || corps?.facture_id === a.factureId)) await a.promesse; // réponse retenue par le test
      if (u.pathname === '/rest/v1/factures') {
        const select = u.searchParams.get('select') ?? '';
        if (select === 'id,extraction') return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        return liste(trier(filtre(faux.factures, u, ['id', 'statut', 'fournisseur_siren', 'iban_normalise']), u).map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (u.pathname === '/rest/v1/chantiers') return faux.chantiersEnPanne ? rep({ message: 'panne' }, 500) : liste(filtre(faux.chantiers, u, ['id']));
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(faux.agences);
      if (u.pathname === '/rest/v1/fournisseurs') {
        if (faux.fournisseursEnPanne) return rep({ message: 'panne' }, 500);
        // PR A18 : `emailAbsent` : base sans la migration 021, la colonne email n'existe pas (la porte refuse la lecture de cette colonne).
        if (emailAbsent && (u.searchParams.get('select') ?? '').split(',').includes('email')) return rep({ code: 'colonne_inconnue', message: 'Colonne inconnue.' }, 400);
        // PR LF-b : `faux.vendAbsent` : la colonne « vend » ne se lit pas (la ligne « Ce fournisseur vend » dit « – ⓘ », sans boutons).
        if (faux.vendAbsent && (u.searchParams.get('select') ?? '').split(',').includes('vend')) return rep({ code: 'colonne_inconnue', message: 'Colonne inconnue.' }, 400);
        return liste(faux.fournisseurs);
      }
      if (u.pathname === '/rest/v1/articles_reference') return faux.referencesEnPanne ? rep({ message: 'panne' }, 500) : liste(faux.references); // `faux.referencesEnPanne` : liste illisible
      if (u.pathname === '/rest/v1/articles_fournisseur') return liste(faux.articles);
      if (faux.pageFacture !== undefined && u.pathname === '/rest/v1/rapprochements_articles') return liste([]); // PERF1 · P5 : la table des rangements (vide), seulement pour les tests de l'appel unique
      if (u.pathname === '/rest/v1/courriels_recus') return liste([]);
      if (u.pathname === '/rest/v1/lignes_facture') return liste(u.searchParams.get('facture_id') === 'eq.a1' ? lignesA1 : []);
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste(faux.ibans);
      if (u.pathname === '/rest/v1/ibans_saisis') return liste(faux.ibansSaisis); // A48 (028)
      // A71 (033) : l'état des IBAN saisis écrit par la base (`etatsSaisis`) ; sans lui, la vue n'existe pas (404) et l'écran garde son calcul.
      // 206 : les pièces supprimées. `faux.supprimes` absent (par défaut) : base sans 206 (404).
      if (u.pathname === '/rest/v1/v_achats_supprimes') return faux.supprimes ? liste(faux.supprimes) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/rest/v1/v_ibans_saisis_etat') return faux.etatsSaisis ? liste(faux.etatsSaisis) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      // Mode d'emploi de la base (PR 2b) : absent par défaut (ancienne base : relation inconnue), 'refusee' (porte pas republiée : 403), ou { objets, champs }.
      if (u.pathname === '/rest/v1/mode_emploi_objets' || u.pathname === '/rest/v1/mode_emploi_champs') {
        if (modeEmploi === 'refusee') return rep({ message: 'Lecture refusée pour cette table.' }, 403);
        if (!modeEmploi || typeof modeEmploi !== 'object') return rep({ code: '42P01', message: 'relation inconnue' }, 404);
        return liste(u.pathname.endsWith('objets') ? modeEmploi.objets : modeEmploi.champs);
      }
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      const f = corps ? faux.factures.find((x) => x.id === corps.facture_id) : null;
      if (u.pathname === '/validation') {
        Object.assign(f, { statut: 'refusee', motif_refus: corps.motif, date_decision: maintenant(), decide_par: 'test@exemple.example' });
        return rep({ ok: true });
      }
      if (u.pathname === '/actions') {
        if (corps.action === 'rouvrir') { Object.assign(f, { statut: 'a_valider', date_decision: null, decide_par: null, motif_refus: null }); return rep({ ok: true }); }
        if (corps.action === 'revoquer_iban') { Object.assign(faux.ibans.find((x) => x.id === corps.id), { revoque_le: maintenant(), motif_revocation: corps.motif }); return rep({ ok: true }); }
        if (corps.action === 'confirmer_iban') { faux.ibans.unshift({ id: `ib-${faux.ibans.length + 1}`, fournisseur_id: corps.fournisseur_id, siren: (faux.fournisseurs.find((x) => x.id === corps.fournisseur_id) || {}).siren, iban: corps.iban, facture_id: corps.facture_id, moyen_verification: corps.moyen_verification, confirme_par: 'test@exemple.example', confirme_le: maintenant(), revoque_le: null, motif_revocation: null }); return rep({ ok: true, existait: false }); }
        if (corps.action === 'modifier_chantier') { Object.assign(faux.chantiers.find((x) => x.id === corps.id), corps.champs); return rep({ ok: true }); }
        if (corps.action === 'creer_chantier') { // modèle : tests/e2e/achatschantiers.spec.js ; `faux.refusChantier` : la base refuse (message du serveur)
          if (faux.refusChantier) return rep({ ok: false, code: 'refus_essai', erreur: faux.refusChantier }, 400);
          const n = faux.chantiers.length + 1;
          faux.chantiers.push({ id: `c${n}`, code: corps.code ?? `CH-000${n}`, client: null, adresse: null, archive: false, ...corps });
          return rep(faux.sansIdChantier ? { ok: true } : { ok: true, chantier_id: `c${n}` }); // `faux.sansIdChantier` : une réponse sans identifiant
        }
        if (corps.action === 'creer_agence') {
          const siren = corps.siren ?? (corps.siret ? corps.siret.slice(0, 9) : null);
          faux.fournisseurs.push({ id: 'fo-nouveau', siren, nom: corps.nom_fournisseur, statut: 'actif' });
          faux.agences.push({ id: 'ag-nouvelle', fournisseur_id: 'fo-nouveau', siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null });
          return rep({ ok: true, agence_id: 'ag-nouvelle' });
        }
        // PR A18 : chez Supabase, les articles de référence passent par le webhook (comme l'écran Articles).
        if (corps.action === 'creer_article_reference') { const id = `r${faux.references.length + 1}`; faux.references.push({ id, nom: corps.nom, unite_reference: corps.unite_reference, actif: true }); return rep({ ok: true, article_reference_id: id }); }
        if (corps.action === 'renommer_reference') { Object.assign(faux.references.find((x) => x.id === corps.article_reference_id), { nom: corps.nom }); return rep({ ok: true }); }
      }
      // Les gestes IBAN par la porte de la base (comme les vraies actions de la migration 019).
      if (u.pathname === '/action/iban_change') { Object.assign(faux.ibans.find((x) => x.id === corps.id), { revoque_le: maintenant(), motif_revocation: corps.motif, motif_revocation_type: 'iban_change' }); return rep({ ok: true }); }
      if (u.pathname === '/action/iban_exact' && faux.refusIbanExact) return rep({ ok: false, ...faux.refusIbanExact }, 409); // A71 : la porte refuse (code et phrase)
      if (u.pathname === '/action/iban_exact') { faux.ibans.unshift({ id: `ib-${faux.ibans.length + 1}`, fournisseur_id: corps.fournisseur_id, siren: (faux.fournisseurs.find((x) => x.id === corps.fournisseur_id) || {}).siren, iban: corps.iban, facture_id: corps.facture_id, moyen_verification: corps.reponse, confirme_par: 'test@exemple.example', confirme_le: maintenant(), revoque_le: null, motif_revocation: null }); return rep({ ok: true, existait: false }); }
      if (u.pathname === '/action/iban_faux') { (faux.ibansFaux = faux.ibansFaux || []).unshift({ id: `if-${Date.now()}`, fournisseur_id: corps.fournisseur_id, siren: (faux.fournisseurs.find((x) => x.id === corps.fournisseur_id) || {}).siren, iban: corps.iban, reponse: corps.reponse, declare_par: 'test@exemple.example', declare_le: maintenant() }); return rep({ ok: true }); }
      // PR A18 (migration 021) : fiches fournisseur et agence, articles de référence, par la porte. `faux.refusPorte` : la base refuse (code et message de la porte).
      if (u.pathname.startsWith('/action/') && faux.refusPorte) return rep({ ok: false, ...faux.refusPorte }, 400);
      // PR LF-b (110) : ce que changerait « Ce fournisseur vend » ; sans `faux.effetVend` la vue manque (404) et la fenêtre dit « – ⓘ ».
      if (u.pathname === '/rest/v1/v_fournisseurs_effet_vend') return faux.effetVend ? liste(filtre(faux.effetVend, u, ['fournisseur_id'])) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/action/modifier_fournisseur') { Object.assign(faux.fournisseurs.find((x) => x.id === corps.id), corps.champs); return rep({ ok: true }); }
      if (u.pathname === '/action/modifier_agence') { Object.assign(faux.agences.find((x) => x.id === corps.id), corps.champs); return rep({ ok: true }); }
      if (u.pathname === '/action/ajouter_agence') { const id = `ag${faux.agences.length + 1}`; faux.agences.push({ id, fournisseur_id: corps.fournisseur_id, siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null }); return rep({ ok: true, agence_id: id }); }
      if (u.pathname === '/action/creer_article_reference') { // comme la base : un nom déjà pris rend l'identifiant existant, sans erreur
        const deja = faux.references.find((x) => x.nom.toLowerCase() === corps.nom.toLowerCase());
        if (deja) return rep({ ok: true, article_reference_id: deja.id });
        const id = `r${faux.references.length + 1}`; faux.references.push({ id, nom: corps.nom, unite_reference: corps.unite_reference, actif: true }); return rep({ ok: true, article_reference_id: id });
      }
      if (u.pathname === '/action/renommer_reference') { Object.assign(faux.references.find((x) => x.id === corps.id), { nom: corps.nom }); return rep({ ok: true }); }
      // A48 et A49 (028), comme les vraies fonctions : un IBAN saisi n'est jamais vérifié d'office ; « suspect » s'il est vérifié pour un autre fournisseur ;
      // la case « Je viens de le vérifier avec lui au téléphone » trace une vérification ; un SIREN déjà connu est refusé avec l'identifiant de sa fiche.
      const sirenDe = (id) => (faux.fournisseurs.find((x) => x.id === id) || {}).siren;
      const etatSaisi = (iban, siren) => (faux.ibans.some((c) => c.iban === iban && !c.revoque_le && c.siren !== siren) ? 'suspect' : 'a_verifier');
      if (u.pathname === '/action/saisir_iban') {
        const siren = sirenDe(corps.fournisseur_id);
        faux.ibansSaisis.unshift({ id: `s-${faux.ibansSaisis.length + 1}`, fournisseur_id: corps.fournisseur_id, siren, iban: corps.iban, origine: 'fiche', saisi_le: maintenant() });
        return rep({ ok: true, existait: false, etat: etatSaisi(corps.iban, siren) });
      }
      if (u.pathname === '/action/chercher_entreprise') return rep({ ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', actif: true });
      if (u.pathname === '/action/creer_fournisseur') {
        const siren = corps.siren.slice(0, 9);
        const existe = faux.fournisseurs.find((x) => x.siren === siren);
        if (existe) return rep({ code: 'fournisseur_existe', message: 'Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.', details: existe.id, hint: null }, 409);
        const id = `fo-cree-${faux.fournisseurs.length + 1}`;
        faux.fournisseurs.push({ id, siren, nom: corps.nom, statut: 'a_verifier' });
        faux.agences.push({ id: `ag-${id}`, fournisseur_id: id, siret: corps.siren.length === 14 ? corps.siren : null, nom_agence: corps.siren.length === 14 ? null : corps.ville ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null });
        let etat = null;
        if (corps.iban) {
          faux.ibansSaisis.unshift({ id: `s-${faux.ibansSaisis.length + 1}`, fournisseur_id: id, siren, iban: corps.iban, origine: 'creation', saisi_le: maintenant() });
          etat = etatSaisi(corps.iban, siren);
          if (corps.verifie_au_telephone && etat === 'a_verifier') { faux.ibans.unshift({ id: `ib-${faux.ibans.length + 1}`, fournisseur_id: id, siren, iban: corps.iban, facture_id: null, moyen_verification: 'vérifié par téléphone à la création', confirme_par: 'test@exemple.example', confirme_le: maintenant(), revoque_le: null, motif_revocation: null }); etat = 'verifie'; }
        }
        return rep({ ok: true, fournisseur_id: id, agence_id: `ag-${id}`, etat_iban: etat });
      }
      // IBAN faux : sans `ibansFaux`, la table n'existe pas (019 pas installée) : la porte répond 404 avec le code relation_inconnue (seul cas, avec 403 lecture_refusee, lu comme « liste vide »).
      if (u.pathname === '/rest/v1/ibans_faux') return faux.ibansFaux ? liste(faux.ibansFaux) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      // Idée 33 (PR B) : les vues du surcoût par fournisseur (049), seulement si le test en pose ; sinon la vue manque (404) et le bloc dit « pas disponible pour l'instant ».
      // « Coût de la hausse » (carnets, 137) : les vues seulement si le test en pose (`couts`, voir coutsFiche) ; sinon elles manquent (404) et le bloc le dit ; 'panne' : elles répondent une erreur.
      const vueCout = { v_carnets_hausses_fournisseurs: 'fournisseurs', v_carnets_hausses_mois: 'mois', v_carnets_hausses: 'carnets', carnets_hausses_lignes: 'lignes' }[u.pathname.replace('/rest/v1/', '')];
      if (faux.couts && vueCout) {
        if (faux.couts === 'panne') return rep({ message: 'panne' }, 500);
        const egal = (x, c) => !u.searchParams.get(c) || `eq.${x[c]}` === u.searchParams.get(c);
        return liste((faux.couts[vueCout] ?? []).filter((x) => ['fournisseur_id', 'date_depart', 'sorte'].every((c) => egal(x, c)) && (!u.searchParams.get('carnet_id') || u.searchParams.get('carnet_id').includes(x.carnet_id))));
      }
      // Négociation (PR « fiche : corrections et blocs repliables ») : les vues du cadre « À négocier chez ce fournisseur », seulement si le test en pose `negociation` ({ negociations, totaux, calculs, factures }).
      if (faux.negociation) {
        const dans = (lignes, champ) => { const v = u.searchParams.get(champ); if (!v) return lignes; if (v.startsWith('eq.')) return lignes.filter((x) => String(x[champ]) === v.slice(3)); if (v.startsWith('in.')) { const ids = JSON.parse(`[${v.slice(4, -1)}]`).map(String); return lignes.filter((x) => ids.includes(String(x[champ]))); } return lignes; };
        if (u.pathname === '/rest/v1/v_negociations') return liste(dans(faux.negociation.negociations, 'fournisseur_id'));
        if (u.pathname === '/rest/v1/v_negociations_totaux') return liste(faux.negociation.totaux);
        if (u.pathname === '/rest/v1/v_contacts_fournisseur') return liste(faux.contacts ?? []); // N3 : la ligne « Contacts » de la fiche (aucun contact par défaut)
        if (u.pathname === '/rest/v1/v_hausses_calcul_surcout') return liste(dans(faux.negociation.calculs, 'article_fournisseur_id'));
        if (u.pathname === '/rest/v1/v_td_fournisseurs_factures') return liste(faux.negociation.factures ?? []);
      }
      // AF3b : les deux vues de l'affectation (migration 100), seulement avec `affectation: true` (sinon 404 : base sans 100, la fiche d'avant). Rien n'est posé :
      // chaque ligne de a1 est « à choisir » (venue de rien), les autres factures ont une rangée « toute la facture ».
      // Liste des factures (20/12/2026, migration 135) : l'avancement par facture. Sans `window.__faux.avancement` : 404 (base sans 135, la liste se replie) ; 'panne' : 500.
      // Une seule colonne « Chantier » (25/12/2026, migration 204) : la même rangée, avec les colonnes `etape_*`. `window.__faux.sans204` : 404 (base sans 204, la liste lit 135).
      if (u.pathname === '/rest/v1/v_factures_avancement_etape') return faux.avancement === 'panne' ? rep({ message: 'panne' }, 500) : faux.avancement && !faux.sans204 ? liste(faux.avancement) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/rest/v1/v_factures_avancement') return faux.avancement === 'panne' ? rep({ message: 'panne' }, 500) : faux.avancement ? liste(faux.avancement) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (affectation && u.pathname === '/rest/v1/v_affectation_endroits') return liste([]);
      if (affectation && u.pathname === '/rest/v1/v_affectation_lignes') {
        const id = (u.searchParams.get('facture_id') ?? '').replace(/^eq\./, '');
        const f = faux.factures.find((x) => x.id === id);
        if (!f) return liste([]);
        if (faux.affectationDe?.[id] === 'panne') return rep({ message: 'panne' }, 500);
        if (faux.affectationDe?.[id]) return liste(faux.affectationDe[id]);
        const rien = { facture_id: id, ou: 'a_choisir', chantier_id: null, ou_vient_de: 'rien', ou_ordre: null, partage_a_revoir: false };
        return liste(id === 'a1' ? lignesA1.map((l) => ({ ...rien, rangee: 'ligne', ligne_id: `a1-p${l.position}`, position: l.position, montant_ht: l.montant_ht, quantite: l.quantite, part_quantite: l.quantite, part_montant_ht: l.montant_ht }))
          : [{ ...rien, rangee: 'toute_la_facture', ligne_id: null, position: null, montant_ht: f.montant_ht, quantite: null, part_quantite: null, part_montant_ht: f.montant_ht }]);
      }
      // PERF1 · P5 (relecture Fable) : avec `pageFacture`, les vues lues par la page d'une facture existent (vides) comme dans une base à jour : l'appel unique les rend toutes.
      if (faux.pageFacture !== undefined && ['/rest/v1/v_factures_corrections_etat', '/rest/v1/v_historique_facture', '/rest/v1/v_historique_facture_total', '/rest/v1/v_lignes_prix_reference', '/rest/v1/v_ibans_reconnus',
        '/rest/v1/v_discussions', '/rest/v1/v_discussions_suivi', '/rest/v1/v_reprise_reouverture', '/rest/v1/v_factures_test', '/rest/v1/v_factures_comptage' /* A4 (vue 145) */,
        '/rest/v1/v_bl_facture', '/rest/v1/v_bl_rapprochement' /* 157 */, '/rest/v1/v_agences_lues_factures' /* 177 */, '/rest/v1/v_liens_ia_facture' /* 178 */, '/rest/v1/v_bons_deja_factures', '/rest/v1/v_bl_types' /* 179 */, '/rest/v1/v_bl_endroits' /* 222 */, '/rest/v1/v_bl_habitudes_facture' /* 225 */, '/rest/v1/v_bl_auto' /* 227 */, '/rest/v1/v_bl_ecritures_main' /* 180 */].includes(u.pathname)) return liste([]);
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, ...(pageFacture === undefined ? {} : { pageFacture: true }) };
  }, { factures: lignesTable(options), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, articles: ARTICLES, ibans: IBANS, ibansFaux: null, lignesA1: LIGNES_A1, decideesCeMois: false, fournisseursEnPanne: false, modeEmploi: null, references: REFERENCES, emailAbsent: false, ibansSaisis: [], etatsSaisis: null, couts: null, negociation: null, affectation: false, pageFacture: undefined, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}
