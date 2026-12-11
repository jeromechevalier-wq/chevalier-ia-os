// « L'application Factures » (27/11/2026, maquette v3 validée) : routes achatsfactures/pile, achatsfactures/tableau, achatsfactures/reglages.
// Pile DÉBRANCHÉE le 30/11/2026 (un seul type d'affichage) : ces tests la joignent par le crochet window.__pileFactures (émulateurs seulement) ; le débranchement : tests/e2e/achatsfactures-pile.spec.js (D). Un test par critère (le nom commence par son numéro).
// Aucun réseau réel : faux réseau du crochet de test `window.__accesBase` (émulateurs seulement) et un PDF fictif fabriqué ici. Fausses données : tests/_donnees-achatsfactures.js.
//  1 en-tête (maison › Factures ; statistiques puis roue dentée ; ni menu ni tuiles) ; 2 tableau de bord des factures ; 3 volet (à droite ; du bas sur téléphone) ; 4 fiche : plus de boutons de choix ;
//  5 clic sur le fournisseur d'une facture ; 6 fiche : la mise en page ne bouge pas en modification ; 7 IBAN modifié : alerte orange ; 8 « Nouveau fournisseur détecté » et « + Fournisseur » ;
//  9 plein écran et touches V, R, P, Échap ; 10 bilan de fin de pile ; 11 animations ; 12 la règle générale tient sur les trois écrans de l'appli.
// Corrections de la relecture (27/11/2026), un test par défaut, nommé « C<numéro> » : C1 double clic sur « Annuler » ; C2 relecture silencieuse après une écriture du volet ;
//  C3 changement d'IBAN signalé (tests 6 et 7) ; C4 « Annuler » pendant qu'une décision s'écrit ; C5 focus, Échap et fenêtre du volet ; C6 fournisseur non reconnu ; C7 roue du volet ;
//  C8 alerte IBAN (tests unitaires) ; C9 relecture en échec après un enregistrement réussi ; C10 bandeaux de la facture précédente ; C11 touche V pendant un chargement ou une écriture.
// Captures dans tests/e2e/captures/achatsfactures-appli/ (non commitées), nommées avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, PROJET, FIRESTORE, ECRAN_PARCOURS, villageParDefaut } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

// Depuis le 28/11/2026 l'accueil par défaut est le menu classique : ces parcours du village remettent le village par défaut (crochet de test, docs/accueil-village.md).
test.beforeEach(async ({ page }) => { await villageParDefaut(page); });

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-appli/', import.meta.url));
async function capturer(page, info, nom, options = {}) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled', ...options });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai',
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
const SIREN_PP = SIRET_PP.slice(0, 9);
const IBAN_CONFIRME = 'FR7830004000010000012345678';
const IBAN_NOUVEAU = 'FR4810278000010002000000001';
const AGENCES = [{ id: 'ag1', fournisseur_id: 'fo1', siret: SIRET_PP, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }];
const FOURNISSEURS = [{ id: 'fo1', siren: SIREN_PP, nom: 'Point Q Matériaux', statut: 'actif' }];
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline', client: 'Client fictif', adresse: '1 rue des essais 75000 Valmoran', statut: 'en_cours', code: 'CH-1', archive: false }];
const REFERENCES = [{ id: 'r1', nom: 'Ciment gris 35 kg', unite_reference: 'sac', actif: true }, { id: 'r2', nom: 'Sable fin', unite_reference: 't', actif: true }];
const ARTICLES = [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'REF-1', designation: 'Ciment fictif 35 kg', unite: 'sac' }];
const LIGNES_A1 = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: `REF-${p}`, designation: `Article fictif ${p}`, quantite: p, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100 * p, taux_tva: 20 }));
const IBANS = [{ id: 'ib1', fournisseur_id: 'fo1', siren: SIREN_PP, iban: IBAN_CONFIRME, facture_id: 'h9', moyen_verification: 'Appel au numéro connu', confirme_par: 'test@exemple.example', confirme_le: '2026-06-01T08:00:00Z', revoque_le: null, motif_revocation: null }];

/** Trois factures à valider : a1 (Point Q Matériaux, fournisseur connu), a14 (Point Q Matériaux, doublon), a12 (Ferronnerie du Verdon, fournisseur INCONNU de la table). Les factures décidées sont anciennes. */
const ARRIVEES = { a1: '2026-11-18T08:00:00Z', a14: '2026-11-19T08:00:00Z', a12: '2026-11-20T08:00:00Z' };
const lignesTable = ({ sansAValider = false, retouches = {} } = {}) => listeComplete()
  .filter((f) => (f.statut === 'a_valider' ? !sansAValider && f.id in ARRIVEES : true))
  .map((f) => { const { chantiers, etablissements_fournisseur, ...r } = { ...f, ...(retouches[f.id] ?? {}) };
    return { ...r, created_at: ARRIVEES[f.id] ?? '2025-03-01T08:00:00Z', date_decision: r.date_decision ? '2025-03-03T08:00:00Z' : null, chantier_id: null, etablissement_id: r.etablissement_id ?? null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: null, email_message_id: null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null }; });

/**
 * Faux réseau posé AVANT le chargement : lectures filtrées comme le ferait la base, stockage, tickets, webhook de validation et actions métier (rouvrir, revoquer_iban, creer_agence, modifier_chantier, creer_chantier),
 * et la porte de la base (/action/iban_exact, /action/iban_faux, /action/iban_change : les gestes IBAN, PR A15-2). `ibansFaux` : la table des IBAN faux (absente par défaut : 404).
 * `options` : { sansAValider, decideesCeMois (h1 acceptée et h2 refusée « maintenant »), fournisseursEnPanne, retouches ({ idFacture: champs remplacés }), ibans }. Les décisions sont datées de l'instant du test (bilan du jour).
 * Pendant le test : `window.__faux.fournisseursEnPanne` / `chantiersEnPanne` (pannes), et `retenir` / `lacher` (une réponse retenue le temps de regarder l'écran qui attend).
 */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; }); // ce fichier teste l'ANCIENNE page Factures (Kanban, code gardé en sommeil) : la liste livrée est la page à vues
  await page.addInitScript(() => { window.__pileFactures = true; }); // pile débranchée le 30/11/2026 : crochet de test (émulateurs seulement), l'appli gardée reste testée
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, articles, ibans, ibansFaux, lignesA1, decideesCeMois, fournisseursEnPanne, modeEmploi, references, emailAbsent, ibansSaisis, etatsSaisis, surcout }) => {
    const maintenant = () => new Date().toISOString();
    const faux = { factures: structuredClone(factures), chantiers: structuredClone(chantiers), agences: structuredClone(agences), fournisseurs: structuredClone(fournisseurs), articles, ibans: structuredClone(ibans), ibansFaux: ibansFaux ? structuredClone(ibansFaux) : null, references: structuredClone(references), fournisseursEnPanne, chantiersEnPanne: false, attentes: [], ibansSaisis: structuredClone(ibansSaisis ?? []), etatsSaisis: etatsSaisis ? structuredClone(etatsSaisis) : null, surcout: surcout ? structuredClone(surcout) : null };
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
      return true;
    }));
    const trier = (lignes, u) => (u.searchParams.get('order')?.startsWith('created_at.asc') ? [...lignes].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) : lignes);
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, chemin: u.pathname, corps, id: u.searchParams.get('id') });
      // PR A1 (29/11/2026) : les gestes des Achats passent par la porte (POST /action/<nom>, sans ticket ni webhook). Le faux réseau leur applique la règle de
      // l'ancien webhook (appel interne, jamais noté dans __appels) et rend un refus sous la forme de la porte ({ code, message }).
      const geste = /^\/action\/(accepter_facture|refuser_facture|rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.exec(u.pathname);
      if (geste && init.method === 'POST' && !init.interne) {
        const decision = { accepter_facture: 'accepter', refuser_facture: 'refuser' }[geste[1]];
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
        return liste(faux.fournisseurs);
      }
      if (u.pathname === '/rest/v1/articles_reference') return faux.referencesEnPanne ? rep({ message: 'panne' }, 500) : liste(faux.references); // `faux.referencesEnPanne` : liste illisible
      if (u.pathname === '/rest/v1/articles_fournisseur') return liste(faux.articles);
      if (u.pathname === '/rest/v1/courriels_recus') return liste([]);
      if (u.pathname === '/rest/v1/lignes_facture') return liste(u.searchParams.get('facture_id') === 'eq.a1' ? lignesA1 : []);
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste(faux.ibans);
      if (u.pathname === '/rest/v1/ibans_saisis') return liste(faux.ibansSaisis); // A48 (028)
      // A71 (033) : l'état des IBAN saisis écrit par la base (`etatsSaisis`) ; sans lui, la vue n'existe pas (404) et l'écran garde son calcul.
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
        if (corps.decision === 'accepter') Object.assign(f, { statut: 'acceptee', etablissement_id: corps.etablissement_id, date_decision: maintenant(), decide_par: 'test@exemple.example' });
        else Object.assign(f, { statut: 'refusee', motif_refus: corps.motif, date_decision: maintenant(), decide_par: 'test@exemple.example' });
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
      if (faux.surcout && u.pathname === '/rest/v1/v_hausses_surcout_fournisseurs') return liste(faux.surcout.fournisseurs.filter((x) => !u.searchParams.get('fournisseur_id') || `eq.${x.fournisseur_id}` === u.searchParams.get('fournisseur_id')));
      if (faux.surcout && u.pathname === '/rest/v1/v_hausses_surcout_mois') return liste(faux.surcout.mois.filter((x) => `eq.${x.fournisseur_id}` === u.searchParams.get('fournisseur_id')));
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: lignesTable(options), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, articles: ARTICLES, ibans: IBANS, ibansFaux: null, lignesA1: LIGNES_A1, decideesCeMois: false, fournisseursEnPanne: false, modeEmploi: null, references: REFERENCES, emailAbsent: false, ibansSaisis: [], etatsSaisis: null, surcout: null, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}
const appelsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
/** PR A1 : les gestes partis par la porte (POST /action/<nom>), remis sous la forme de l'ancien webhook (`decision` ou `action` ajouté) pour comparer aux corps d'avant. */
const decisionsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(accepter|refuser)_facture$/.test(a.chemin)).map((a) => ({ ...a.corps, decision: a.chemin.includes('accepter') ? 'accepter' : 'refuser' })));
const gestesPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.test(a.chemin))
  .map((a) => ({ ...a.corps, action: a.chemin === '/action/rouvrir_facture' ? 'rouvrir' : a.chemin.slice('/action/'.length) })));
/** Retient les réponses du faux réseau pour ce chemin (et cette facture) jusqu'à `lacher(page, cle)` : le test regarde l'écran pendant qu'il attend. */
const retenir = (page, cle, filtre) => page.evaluate(({ cle, filtre }) => {
  let ouvrir; const promesse = new Promise((r) => { ouvrir = r; });
  window.__faux.attentes.push({ cle, ...filtre, promesse, ouvrir });
}, { cle, filtre });
const lacher = (page, cle) => page.evaluate((c) => { const f = window.__faux; for (const a of f.attentes.filter((x) => x.cle === c)) a.ouvrir(); f.attentes = f.attentes.filter((x) => x.cle !== c); }, cle);
const lecturesFacture = (page, id) => page.evaluate((i) => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.id === `eq.${i}`).length, id);
const fenetre = (page) => page.locator('.voile-dialogue .dialogue'); // les fenêtres (le volet est lui aussi une fenêtre sur téléphone : `getByRole('dialog')` ne suffit plus)
const focusDans = (page) => page.evaluate(() => { const a = document.activeElement; return { volet: !!a?.closest?.('[data-role="volet"]'), role: a?.dataset?.role ?? null, action: a?.dataset?.action ?? null, onglet: a?.dataset?.onglet ?? null, balise: a?.tagName ?? null }; });
const coupes = (loc) => loc.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));

async function ouvrirAppli(page, options = {}, route = 'achatsfactures/pile') {
  await ecrireDocument('base_parametres/connexion', FICHE(options.adresseBase));
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route });
  await expect(page.locator('[data-role="appli-factures"]')).toBeVisible();
  await expect(page.locator('[data-role="appli-factures"] [data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
const numero = (page) => page.locator('.page-examiner .compteur-liste');
const restantes = (page) => page.locator('[data-role="pile-restantes"]');
const volet = (page) => page.locator('[data-role="volet"]');
const fiche = (page) => volet(page).locator('[data-role="fiche"]');
async function versVerifications(page) { if (estTelephone(page)) await page.locator('[data-onglet="verifications"]').click(); }
/** Attend que la facture `num` soit affichée, lue (plus de chargement) et arrivée (plus d'animation d'entrée en attente). */
async function attendreFacture(page, num) {
  await expect(numero(page)).toContainText(num);
  await expect(page.locator('[data-role="pile"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="pile-facture"].af-attend')).toHaveCount(0);
}
const passer = (page) => page.locator('[data-action="passer"]').click();
async function accepter(page) { await versVerifications(page); await bloc(page, 'decision').locator('[data-action="accepter"]').click(); }
async function refuser(page, motif = 'Facture refusée pour essai') {
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="refuser"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="motif"]').fill(motif);
  await fenetre.getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
/** Le grand bouton « Fournisseurs, Chantiers, Articles » : dans l'en-tête sur ordinateur, en bas de l'écran sur téléphone. */
const grandBouton = (page) => page.locator(estTelephone(page) ? '[data-action="ouvrir-volet-telephone"]' : '[data-action="ouvrir-volet"]');
async function ouvrirVolet(page) {
  await grandBouton(page).click();
  await expect(volet(page)).toBeVisible();
  await expect(volet(page).locator('[data-etat="chargement"]')).toHaveCount(0);
  await volet(page).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished))); // l'animation d'arrivée est finie : les positions sont stables
}
async function ouvrirFicheFournisseur(page, nom = 'Point Q Matériaux') {
  await ouvrirVolet(page);
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: nom }).click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText(nom);
}
/** Position et taille (arrondies au demi-pixel) des éléments d'un sélecteur, dans l'ordre. */
const boites = (loc) => loc.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); const a = (n) => Math.round(n * 2) / 2; return { x: a(r.x), y: a(r.y), l: a(r.width), h: a(r.height) }; }));

// ---------------------------------------------------------------- maison avec un village (critère 1 : la maison ramène au village d'accueil)
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const semerVillage = () => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, configuration_crm: 'neutre', modules: ACHATS,
  besoins: [{ nom: 'Factures', phrase: 'Valider mes factures fournisseurs', batiment: 'banque', cible: '#/achatsfactures/pile' }] } });

test('1 en-tête : « maison › Factures » à gauche (la maison ramène au village, « Factures » à la pile), statistiques puis roue dentée à droite ; ni menu à gauche ni tuiles au-dessus de la pile', async ({ page }, info) => {
  await semerVillage();
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  const entete = page.locator('[data-role="appli-entete"]');
  const maison = entete.locator('[data-action="accueil"]');
  const nom = entete.locator('[data-action="vers-pile"]');
  await expect(maison).toBeVisible();
  await expect(maison).toHaveAttribute('aria-label', 'Revenir à l’accueil');
  await expect(nom).toHaveText('Factures');
  const [bm, bn] = [await maison.boundingBox(), await nom.boundingBox()];
  expect(bm.x).toBeLessThan(bn.x); // la maison d'abord, puis le nom
  expect(bn.x).toBeLessThan(page.viewportSize().width / 2); // à gauche
  // À droite : l'icône statistiques puis la roue dentée, tout au bout.
  const outils = await entete.locator('[data-role="appli-outils"] > [data-action]').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.dataset.action));
  expect(outils.slice(-2)).toEqual(['tableau-de-bord', 'reglages-factures']);
  expect(outils).toEqual(estTelephone(page) ? ['plein-ecran', 'tableau-de-bord', 'reglages-factures'] : ['ouvrir-volet', 'plein-ecran', 'tableau-de-bord', 'reglages-factures']);
  const roue = await entete.locator('[data-action="reglages-factures"]').boundingBox();
  expect(roue.x + roue.width).toBeGreaterThan(page.viewportSize().width - 40);
  // Pas de menu à gauche, pas de barre de la coque, pas de tuiles de chiffres au-dessus de la pile.
  await expect(page.locator('.coquille .menu')).toBeHidden();
  await expect(page.locator('.coquille .barre-haut')).toBeHidden();
  await expect(page.locator('[data-role="appli-factures"] .af-tuile')).toHaveCount(0);
  expect((await page.locator('[data-role="appli-factures"]').boundingBox()).x).toBe(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '1-entete-pile');
  // « Factures » ramène à la pile depuis une autre page de l'appli.
  await entete.locator('[data-action="reglages-factures"]').click();
  await expect(page).toHaveURL(/achatsfactures\/reglages$/);
  await page.locator('[data-role="appli-entete"] [data-action="vers-pile"]').click();
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  await attendreFacture(page, 'FA-2026-0412');
  // La maison ramène au village d'accueil, où la coque retrouve son menu.
  await page.locator('[data-role="appli-entete"] [data-action="accueil"]').click();
  await expect(page.locator('[data-role="village"]')).toBeVisible();
  await expect(page).toHaveURL(/#\/accueil$/);
  await expect(page.locator(estTelephone(page) ? '.coquille .barre-haut' : '.coquille .menu')).toBeVisible();
  await capturer(page, info, '1-retour-village');
});

test('2 l\'icône statistiques ouvre la page « Tableau de bord des factures » (chiffres des factures seulement), avec « ← Retour à la liste »', async ({ page }, info) => {
  await ouvrirAppli(page, { decideesCeMois: true });
  await attendreFacture(page, 'FA-2026-0412');
  await page.locator('[data-role="appli-entete"] [data-action="tableau-de-bord"]').click();
  await expect(page).toHaveURL(/achatsfactures\/tableau$/);
  const tableau = page.locator('[data-role="tableau-factures"]');
  await expect(tableau.getByRole('heading', { name: 'Tableau de bord des factures', level: 1 })).toBeVisible();
  await expect(tableau.locator('[data-etat="chargement"]')).toHaveCount(0);
  const tuile = (cle) => tableau.locator(`[data-tuile="${cle}"] .af-chiffre`);
  await expect(tuile('a-valider')).toHaveText('3');
  await expect(tuile('validees')).toHaveText('1');
  await expect(tuile('refusees')).toHaveText('1');
  await expect(tuile('montant')).toHaveText(/^120,00\s€$/);
  await expect(tuile('delai')).toHaveText('1 jour');
  await expect(tableau.locator('[data-bloc="top3"]')).toContainText('Bricolo Dépôt');
  await expect(tableau.locator('[data-bloc="semaines"] li')).toHaveCount(4);
  await expect(tableau.locator('.af-tuile')).toHaveCount(7); // cinq chiffres et deux blocs : rien d'autre que les factures
  await expect(page.locator('[data-role="appli-entete"] [data-action="tableau-de-bord"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.coquille .menu')).toBeHidden();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '2-tableau-de-bord');
  const retour = tableau.locator('[data-action="retour-pile"]');
  await expect(retour).toHaveText('Retour à la liste');
  await retour.click();
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  await attendreFacture(page, 'FA-2026-0412');
});

test('2 tableau de bord : cas vide (aucune facture : chiffres à zéro, délai « — ») ', async ({ page }, info) => {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page);
  await page.addInitScript(() => { window.__faux.factures = []; });
  await connecter(page, undefined, { route: 'achatsfactures/tableau' });
  const tableau = page.locator('[data-role="tableau-factures"]');
  await expect(tableau.locator('[data-etat="vide"]')).toContainText('Aucune facture pour l’instant');
  await expect(tableau.locator('[data-tuile="a-valider"] .af-chiffre')).toHaveText('0');
  // B9 (règle du 02/12/2026) : la tuile sans valeur montre « – » suivi du ⓘ ; la bulle dit pourquoi.
  await expect(tableau.locator('[data-tuile="delai"] .af-chiffre [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(tableau.locator('[data-tuile="delai"] .af-chiffre [role="tooltip"]')).toHaveText('Aucune facture validée ce mois : pas de délai à calculer.');
  await expect(tableau.locator('[data-bloc="top3"]')).toContainText('Aucune facture validée ce mois');
  await capturer(page, info, '2-tableau-cas-vide');
});

test('3 le grand bouton « Fournisseurs, Chantiers, Articles » ouvre le volet (à droite ; du bas sur téléphone) avec les trois boutons en haut ; la croix le ferme', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await expect(grandBouton(page)).toHaveText('Fournisseurs, Chantiers, Articles');
  expect((await grandBouton(page).boundingBox()).height).toBeGreaterThanOrEqual(40); // un GRAND bouton
  await expect(volet(page)).toBeHidden();
  await ouvrirVolet(page);
  const onglets = volet(page).locator('[data-role="volet-onglets"] button');
  await expect(onglets).toHaveText(['Fournisseurs', 'Chantiers', 'Articles']);
  await expect(onglets.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Point Q Matériaux');
  const v = await volet(page).boundingBox();
  const vue = page.viewportSize();
  if (estTelephone(page)) {
    expect(Math.round(v.y + v.height)).toBe(vue.height); // collé en bas
    expect(v.y).toBeGreaterThan(vue.height * 0.1); // il monte du bas, il ne couvre pas tout
    expect(Math.round(v.width)).toBe(vue.width);
    await expect(page.locator('[data-role="voile-volet"]')).toBeVisible();
  } else {
    expect(Math.round(v.x + v.width)).toBe(vue.width); // collé à droite
    expect(v.x).toBeGreaterThan(vue.width / 2);
    const carte = await page.locator('[data-role="pile-facture"]').boundingBox(); // la facture reste visible, à gauche du volet
    expect(carte.x + carte.width).toBeLessThanOrEqual(v.x + 1);
  }
  await capturer(page, info, '3-volet-fournisseurs');
  await onglets.nth(1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  await onglets.nth(2).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Ciment fictif 35 kg');
  await expect(onglets.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // La recherche filtre la liste ; rien ne correspond : un message, pas une liste vide muette.
  await volet(page).getByRole('searchbox').fill('introuvable');
  await expect(volet(page).locator('[data-etat="sans-resultat"]')).toHaveCount(2); // A18 : les deux parties de l'onglet Articles le disent chacune
  await expect(volet(page).locator('[data-etat="sans-resultat"][data-liste="articles"]')).toBeVisible();
  await volet(page).locator('[data-action="fermer-volet"]').click();
  await expect(volet(page)).toBeHidden();
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('3 volet : cas d\'erreur (fournisseurs illisibles) avec « Réessayer », et cas vide', async ({ page }, info) => {
  await ouvrirAppli(page, { fournisseursEnPanne: true });
  await attendreFacture(page, 'FA-2026-0412');
  await grandBouton(page).click();
  await expect(volet(page).locator('[data-etat="erreur"]')).toContainText('Impossible de lire les fournisseurs');
  await capturer(page, info, '3-volet-cas-erreur');
  await page.evaluate(() => { window.__faux.fournisseursEnPanne = false; window.__faux.fournisseurs = []; });
  await volet(page).locator('[data-action="reessayer"]').click();
  await expect(volet(page).locator('[data-etat="vide"]')).toContainText('Aucun fournisseur pour l’instant');
  await capturer(page, info, '3-volet-cas-vide');
});

test('4 une fiche ouverte dans le volet cache les trois boutons : il reste « ← » (retour à la liste) et la croix', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  for (const [rang, ligne, titre, retour] of [[0, 'Point Q Matériaux', 'Point Q Matériaux', 'Fournisseurs'], [1, 'Villa Orvaline', 'Villa Orvaline', 'Chantiers'], [2, 'Ciment fictif 35 kg', 'Ciment fictif 35 kg', 'Articles']]) {
    if (!(await volet(page).isVisible())) await ouvrirVolet(page);
    await volet(page).locator('[data-role="volet-onglets"] button').nth(rang).click();
    await volet(page).locator('[data-role="volet-liste"] button', { hasText: ligne }).click();
    await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText(titre);
    await expect(volet(page).locator('[data-role="volet-onglets"]')).toHaveCount(0);
    const boutons = await volet(page).locator('.af-volet-tete button').evaluateAll((els) => els.map((e) => e.dataset.action));
    expect(boutons).toEqual(['retour-liste-volet', 'fermer-volet']);
    if (rang === 0) await capturer(page, info, '4-fiche-sans-les-trois-boutons');
    await volet(page).locator('[data-action="retour-liste-volet"]').click(); // « ← » ramène à la bonne liste, avec ses trois boutons
    await expect(volet(page).locator('[data-role="volet-onglets"] button').nth(rang)).toHaveAttribute('aria-pressed', 'true');
    await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText(retour === 'Fournisseurs' ? 'Point Q Matériaux' : ligne);
  }
  // La croix ferme depuis une fiche ; le grand bouton rouvre sur la liste (pas d'onglet mémorisé).
  await volet(page).locator('[data-role="volet-liste"] button').first().click();
  await volet(page).locator('[data-action="fermer-volet"]').click();
  await expect(volet(page)).toBeHidden();
  await ouvrirVolet(page);
  await expect(volet(page).locator('[data-role="volet-onglets"] button').first()).toHaveAttribute('aria-pressed', 'true');
});

test('5 cliquer sur le nom du fournisseur d\'une facture ouvre directement sa fiche dans le volet', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  const nom = page.locator('.page-examiner h1 [data-action="fiche-fournisseur"]');
  await expect(nom).toHaveText('Point Q Matériaux');
  await expect(volet(page)).toBeHidden();
  await nom.click();
  await expect(volet(page)).toBeVisible();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await volet(page).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  await expect(volet(page).locator('[data-role="volet-onglets"]')).toHaveCount(0); // la fiche, pas la liste
  await expect(fiche(page).locator('[data-ligne="siren"] .af-valeur')).toHaveText(SIREN_PP); // A17 : le SIREN rempli porte son cadenas dans la même case
  await expect(fiche(page).locator('[data-ligne="agences"] [data-role="agences"]')).toHaveText('Agence Nord · Valmoran');
  await expect(fiche(page).locator('[data-ligne="nb"] dd')).toHaveText('3'); // a1, a14 et h9
  await expect(numero(page)).toContainText('FA-2026-0412'); // la facture reste derrière
  await capturer(page, info, '5-fiche-depuis-la-facture');
});

test('6 / I13 fiche fournisseur : en lecture seule, l\'IBAN masqué avec sa pastille et son cadenas, « Le fournisseur a changé d’IBAN » demande une validation ; y renoncer ne change rien et la mise en page ne bouge pas', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('dt')).toHaveText(['Nom', 'Nom court', 'SIREN', 'SIRET', 'Agence(s)', 'E-mail', 'IBAN', 'Nombre de factures', 'Dernière facture', 'Dépensé sur 12 mois']); // 09/12/2026 : la dépense passe du cadre de négociation à « Détails » ; A46 : plus de ligne « Adresse » ; 05/12/2026 : le SIRET avant les agences (dessins de la fiche harmonisée)
  await expect(fiche(page).locator('[data-ligne="iban"] [data-role="iban-montre"]')).toHaveText('FR78 •••• 5678'); // jamais l'IBAN entier
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(fiche(page).locator('[data-ligne="iban"] [data-role="cadenas"]')).toHaveCount(1); // l'IBAN ne se tape pas ici (phrase vue par I13 cadenas)
  expect(await coupes(fiche(page).locator('[data-ligne="iban"] .af-iban'))).toEqual([]); // rien n'est coupé dans sa case (ordinateur et téléphone)
  expect(await coupes(volet(page).locator('[data-role="historique-iban"] .af-iban'))).toEqual([]);
  // L'IBAN ne se saisit plus dans la fiche : aucun champ en lecture. Depuis A18 (migration 021), « Modifier » change le nom et l'e-mail (test V6), jamais l'IBAN.
  await expect(fiche(page).locator('input')).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toHaveCount(1);
  await expect(fiche(page).locator('[data-action="enregistrer-fiche"], [data-action="annuler-fiche"]')).toHaveCount(0);
  const signaler = fiche(page).locator('[data-action="iban-change"]');
  await expect(signaler).toHaveText('Le fournisseur a changé d’IBAN');
  await capturer(page, info, '6-fiche-lecture');
  await signaler.scrollIntoViewIfNeeded(); // sur téléphone le bouton est plus bas dans le volet : on mesure une fois le volet défilé jusqu'à lui
  const libellesAvant = await boites(fiche(page).locator('dt'));
  const valeursAvant = await boites(fiche(page).locator('dd > *'));
  const lignesAvant = await boites(fiche(page).locator('.af-fiche-ligne'));
  // Validation explicite (A47 : fenêtre courte) : un titre, une phrase, « Retour » et « Oui, il a changé d'IBAN » ; « Retour » n'envoie rien.
  await signaler.click();
  await expect(fenetre(page).getByRole('heading')).toHaveText('Nouvel IBAN pour Point Q Matériaux ?');
  await expect(fenetre(page).locator('[data-role="phrase-changement"]')).toHaveText('L’IBAN actuel (FR78 •••• 5678) ne sera plus le bon. Le nouveau sera lu sur la prochaine facture, et tu le vérifieras à ce moment-là.');
  await expect(fenetre(page).locator('input')).toHaveCount(0); // plus de champ « Nouvel IBAN annoncé »
  await expect(fenetre(page)).not.toContainText(/alerte orange|seulement de trace|Annuler/);
  await expect(fenetre(page).getByRole('button', { name: 'Retour' })).toBeVisible();
  await expect(fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' })).toBeVisible();
  await capturer(page, info, '6-fenetre-signaler-iban');
  await fenetre(page).getByRole('button', { name: 'Retour' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await gestesPorte(page)).toHaveLength(0);
  expect(await appelsVers(page, '/action/iban_change')).toHaveLength(0);
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  expect(await boites(fiche(page).locator('dt'))).toEqual(libellesAvant);
  expect(await boites(fiche(page).locator('dd > *'))).toEqual(valeursAvant);
  expect(await boites(fiche(page).locator('.af-fiche-ligne'))).toEqual(lignesAvant);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('6 fiche chantier : lecture, « Modifier », « Enregistrer » / « Annuler » ; en modification la mise en page ne bouge pas (libellés, valeurs et lignes aux mêmes positions) ; seul ce qui a changé est enregistré ; double clic : un seul envoi', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Villa Orvaline' }).click();
  await expect(fiche(page).locator('dt')).toHaveText(['Nom', 'Code', 'Client', 'Adresse', 'Statut']);
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('input')).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="enregistrer-fiche"], [data-action="annuler-fiche"]')).toHaveCount(0);
  const libellesAvant = await boites(fiche(page).locator('dt'));
  const valeursAvant = await boites(fiche(page).locator('dd > *'));
  const lignesAvant = await boites(fiche(page).locator('.af-fiche-ligne'));
  await capturer(page, info, '6-fiche-chantier-lecture');
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="enregistrer-fiche"]')).toHaveText('Enregistrer');
  await expect(fiche(page).locator('[data-action="annuler-fiche"]')).toHaveText('Annuler');
  // Texte long (règle commune du 27/11/2026) : une valeur lue sur plusieurs lignes (l'adresse, sur ordinateur) devient un champ sur plusieurs lignes (textarea) de la même hauteur.
  await expect(fiche(page).locator('input, textarea')).toHaveCount(3); // nom, client, adresse (A40 : le code reste affiché, avec son cadenas)
  await expect(fiche(page).locator('[data-ligne="code"] [data-role="cadenas"]')).toBeVisible();
  await expect(fiche(page).locator('[data-champ="client"]')).toHaveValue('Client fictif'); // modifiable sur place, avec sa valeur
  // LA MISE EN PAGE NE BOUGE PAS : mêmes positions et mêmes tailles, au demi-pixel, pour les libellés, les cases de valeur et les lignes.
  expect(await boites(fiche(page).locator('dt'))).toEqual(libellesAvant);
  expect(await boites(fiche(page).locator('dd > *'))).toEqual(valeursAvant);
  expect(await boites(fiche(page).locator('.af-fiche-ligne'))).toEqual(lignesAvant);
  // « Annuler » jette la saisie : la valeur d'origine revient, en lecture comme au prochain « Modifier » ; le focus revient sur « Modifier ».
  await fiche(page).locator('[data-champ="client"]').fill('Saisie jetée');
  await fiche(page).locator('[data-action="annuler-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('[data-ligne="client"] dd')).toHaveText('Client fictif');
  expect(await boites(fiche(page).locator('dt'))).toEqual(libellesAvant);
  expect((await focusDans(page)).action).toBe('modifier-fiche');
  // « Enregistrer » sans rien changer : retour à la lecture, rien n'est envoyé.
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page).locator('[data-champ="client"]')).toHaveValue('Client fictif');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  expect(await gestesPorte(page)).toHaveLength(0);
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  // Cas d'erreur : un nom vide est refusé avec une phrase, on reste en modification avec la saisie.
  await fiche(page).locator('[data-champ="nom"]').fill('');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Le nom du chantier est obligatoire.');
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await fiche(page).locator('[data-champ="nom"]').fill('Villa Orvaline');
  await fiche(page).locator('[data-champ="client"]').fill('Nouveau client fictif');
  await capturer(page, info, '6-fiche-chantier-modification');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').dblclick();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('[data-ligne="client"] dd')).toHaveText('Nouveau client fictif');
  expect(await gestesPorte(page)).toEqual([{ id: 'c1', champs: { client: 'Nouveau client fictif' }, action: 'modifier_chantier' }]);
});

test('7 / I14 « Le fournisseur a changé d’IBAN » dans la fiche : la porte iban_change, l\'IBAN devient « Ancien IBAN », le nouveau n\'est écrit nulle part en entier ; alerte orange sur les factures suivantes de ce fournisseur dans la pile, et sur celles-là seulement', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await expect(page.locator('[data-role="alerte-iban"]')).toHaveCount(0); // avant : aucune alerte
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator('[data-action="iban-change"]').click();
  // A47 : plus de champ « Nouvel IBAN annoncé » ; un seul bouton qui valide.
  await expect(fenetre(page).locator('[data-champ="nouvel-iban"]')).toHaveCount(0);
  await fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(volet(page).locator('[data-role="alerte-iban-fiche"]')).toContainText('L’IBAN a été changé le');
  // L'écriture passe par la porte (iban_change), jamais par un webhook ; le motif est celui d'un IBAN annoncé laissé vide (A47 : plus de champ).
  expect(await appelsVers(page, '/action/iban_change')).toEqual([{ id: 'ib1', motif: 'Le fournisseur a changé d’IBAN : signalé depuis la fiche du fournisseur.' }]);
  expect(await gestesPorte(page)).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(window.__appels).replace(/\s/g, ''))).not.toContain('FR4810278000010002000000001');
  await expect(page.locator('.toast').filter({ hasText: 'Ancien IBAN noté : le nouveau sera à vérifier à sa prochaine facture' })).toBeVisible();
  // La fiche montre l'ancien IBAN comme « Ancien IBAN », ne prétend pas connaître le nouveau, et n'offre plus « Le fournisseur a changé d'IBAN » ; l'historique garde la trace.
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).not.toHaveText('IBAN vérifié');
  await expect(fiche(page).locator('[data-role="ibans-fournisseur"] li[data-iban="FR7830004000010000012345678"], .af-iban-montre[data-iban="FR7830004000010000012345678"]').locator('[data-role="pastille-iban"]')).toHaveText('Ancien IBAN');
  await expect(volet(page)).not.toContainText('FR48');
  await expect(fiche(page).locator('[data-action="iban-change"]')).toHaveCount(0);
  await expect(volet(page).locator('[data-role="historique-iban"]')).toContainText('ancien IBAN depuis le');
  expect((await focusDans(page)).role).toBe('fiche-titre'); // après le redessin, le focus est sur le titre de la fiche (jamais derrière le volet)
  await capturer(page, info, '7-fiche-iban-change');
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await expect(volet(page).locator('[data-role="puce-iban"]')).toHaveText('IBAN changé');
  await volet(page).locator('[data-action="fermer-volet"]').click();
  // Dans la pile : alerte orange sur la facture de ce fournisseur…
  const alerte = page.locator('[data-role="alerte-iban"]');
  await attendreFacture(page, 'FA-2026-0412');
  await expect(alerte).toContainText('IBAN changé récemment : vérifie avant de payer');
  const couleurs = await alerte.locator('b').evaluate((e) => { // la couleur « attention » du thème (orange), jamais le rouge ni le jaune
    const temoin = document.createElement('span'); temoin.style.color = 'var(--attention)'; document.body.append(temoin);
    const r = { titre: getComputedStyle(e).color, attention: getComputedStyle(temoin).color }; temoin.remove(); return r; });
  expect(couleurs.titre).toBe(couleurs.attention);
  await capturer(page, info, '7-alerte-orange-pile');
  // … sur sa facture suivante aussi…
  await passer(page);
  await attendreFacture(page, 'FA-2026-0300');
  await expect(alerte).toBeVisible();
  // … mais pas sur la facture d'un autre fournisseur.
  await passer(page);
  await attendreFacture(page, 'FQ-100');
  await expect(alerte).toHaveCount(0);
  // « Voir la fiche » de l'alerte ouvre la fiche du fournisseur.
  await passer(page);
  await attendreFacture(page, 'FA-2026-0412');
  await alerte.locator('[data-action="voir-fiche-fournisseur"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
});

test('8 bandeau « Nouveau fournisseur détecté » sur une facture au fournisseur inconnu : formulaire pré-rempli depuis la facture ; et bouton « + Fournisseur » dans le volet', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  const bandeau = page.locator('[data-role="nouveau-fournisseur"]');
  await expect(bandeau).toHaveCount(0); // fournisseur connu : pas de bandeau
  await passer(page); await attendreFacture(page, 'FA-2026-0300');
  await passer(page); await attendreFacture(page, 'FQ-100');
  await expect(bandeau).toContainText('Nouveau fournisseur détecté : Ferronnerie du Verdon.');
  await capturer(page, info, '8-bandeau-nouveau-fournisseur');
  await bandeau.locator('[data-action="ajouter-fournisseur"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Nouveau fournisseur');
  await expect(volet(page).locator('[data-role="prerempli"]')).toContainText('Pré-rempli depuis la facture FQ-100');
  await expect(volet(page).locator('[data-role="volet-onglets"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-champ="nom_fournisseur"]')).toHaveValue('Ferronnerie du Verdon');
  await expect(fiche(page).locator('[data-champ="siret"]')).toHaveValue('50000002100005');
  await expect(fiche(page).locator('[data-champ="siren"]')).toHaveValue('500000021');
  await capturer(page, info, '8-formulaire-pre-rempli');
  await fiche(page).locator('[data-champ="nom_agence"]').fill('Agence du Lac');
  await fiche(page).locator('[data-champ="ville"]').fill('Valmoran');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche'); // la fiche du fournisseur créé s'ouvre
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Ferronnerie du Verdon');
  expect(await gestesPorte(page)).toEqual([{ nom_fournisseur: 'Ferronnerie du Verdon', siret: '50000002100005', siren: '500000021', nom_agence: 'Agence du Lac', ville: 'Valmoran', action: 'creer_agence' }]);
  await expect(bandeau).toHaveCount(0); // le fournisseur est connu : le bandeau disparaît
  // « + Fournisseur » dans le volet (A49 : derrière la porte, la fenêtre commune « Nouveau fournisseur ») : un numéro manquant est refusé avec une phrase ; on ferme sans rien créer.
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Ferronnerie du Verdon');
  const plus = volet(page).locator('[data-action="nouveau-fournisseur"]');
  await expect(plus).toHaveText('Fournisseur');
  await plus.click();
  const nouveau = page.locator('[data-role="fenetre-fournisseur"]');
  await expect(nouveau).toBeVisible();
  await expect(nouveau.locator('[data-champ="nom-fournisseur"]')).toHaveValue('');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(nouveau.locator('[data-erreur="fenetre"]')).toHaveText('Indique le SIREN (9 chiffres) ou le SIRET (14 chiffres).');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(nouveau).toHaveCount(0);
  await expect(volet(page)).toHaveAttribute('data-vue', 'liste');
  expect(await gestesPorte(page)).toHaveLength(1);
  expect(await appelsVers(page, '/action/creer_fournisseur')).toEqual([]);
});

test('9 plein écran « concentration » : bouton, touches V = valider, R = refuser, P = passer, Échap = sortir ; plus aucune touche n\'agit après la sortie', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  const appli = page.locator('[data-role="appli-factures"]');
  await page.locator('[data-action="plein-ecran"]').click();
  await expect(appli).toHaveClass(/af-focus/);
  await expect(page.locator('[data-role="focus-entete"]')).toContainText('Factures · concentration');
  await expect(page.locator('[data-action="quitter-plein-ecran"]')).toBeVisible();
  await expect(page.locator('[data-role="appli-entete"]')).toBeHidden();
  await expect(page.locator('[data-role="focus-restantes"]')).toHaveText('3 restantes');
  if (!estTelephone(page)) await expect(page.locator('[data-role="focus-touches"]')).toHaveText(/V\s*valider\s*R\s*refuser\s*P\s*passer\s*Échap\s*sortir/);
  const b = await appli.boundingBox();
  expect([Math.round(b.x), Math.round(b.y), Math.round(b.width)]).toEqual([0, 0, page.viewportSize().width]); // tout l'écran
  await capturer(page, info, '9-plein-ecran');
  // V = valider (la facture a1 est validable : son agence est proposée).
  await page.keyboard.press('v');
  await attendreFacture(page, 'FA-2026-0300');
  expect(await decisionsPorte(page)).toEqual([{ facture_id: 'a1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1' }]);
  await expect(page.locator('[data-role="focus-restantes"]')).toHaveText('2 restantes');
  // V sur une facture qui ne peut pas être validée tout de suite (doublon : il faut un motif) : un message, aucune décision.
  await page.keyboard.press('V');
  await expect(page.locator('.toast').filter({ hasText: 'ne peut pas être validée tout de suite' })).toBeVisible();
  expect(await decisionsPorte(page)).toHaveLength(1);
  // P = passer.
  await page.keyboard.press('p');
  await attendreFacture(page, 'FQ-100');
  // Une touche tapée dans un champ n'agit pas.
  await versVerifications(page);
  const champ = bloc(page, 'decision').locator('input').first();
  await champ.click();
  await page.keyboard.type('pvr');
  await expect(numero(page)).toContainText('FQ-100');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await champ.fill('');
  await page.locator('[data-role="focus-restantes"]').click(); // sortir du champ
  // R = refuser : la fenêtre du motif s'ouvre ; Échap ferme la fenêtre, PAS le mode.
  await page.keyboard.press('r');
  await expect(page.getByRole('dialog')).toContainText('Refuser la facture');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(appli).toHaveClass(/af-focus/);
  expect(await decisionsPorte(page)).toHaveLength(1);
  // Échap = sortir.
  await page.locator('[data-role="focus-restantes"]').click();
  await page.keyboard.press('Escape');
  await expect(appli).not.toHaveClass(/af-focus/);
  await expect(page.locator('[data-role="appli-entete"]')).toBeVisible();
  await expect(page.locator('[data-role="focus-entete"]')).toBeHidden();
  // Après la sortie : les touches ne font plus rien (aucun écouteur ne reste).
  await page.locator('[data-role="appli-entete"] .af-chevron').click({ force: true });
  await page.keyboard.press('p');
  await page.keyboard.press('v');
  await page.keyboard.press('r');
  await page.waitForTimeout(900); // plus long que l'animation de « Passer » (550 ms) et de sortie (700 ms)
  await expect(numero(page)).toContainText('FQ-100');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await decisionsPorte(page)).toHaveLength(1);
  // Le bouton « Quitter le plein écran » sort aussi du mode ; quitter l'écran en plein écran ne laisse rien derrière.
  await page.locator('[data-action="plein-ecran"]').click();
  await expect(appli).toHaveClass(/af-focus/);
  await page.locator('[data-action="quitter-plein-ecran"]').click();
  await expect(appli).not.toHaveClass(/af-focus/);
  await page.locator('[data-action="plein-ecran"]').click();
  await page.evaluate(() => { location.hash = '#/achatsfactures/tableau'; });
  await expect(page.locator('[data-role="tableau-factures"]')).toBeVisible();
  await page.keyboard.press('p');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/achatsfactures\/tableau$/);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

test('10 fin de pile : le bilan du jour (traitées, validées avec le montant, refusées) et un lien vers le tableau de bord', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await accepter(page);
  await attendreFacture(page, 'FA-2026-0300');
  await refuser(page, 'Doublon d’une facture déjà reçue.');
  await attendreFacture(page, 'FQ-100');
  await expect(restantes(page)).toHaveText('1 restante');
  await refuser(page);
  const fin = page.locator('[data-role="pile-finie"]');
  await expect(fin).toContainText('Toutes les factures sont traitées');
  await expect(fin.locator('[data-role="bilan"]')).toHaveText(/^3 factures traitées aujourd’hui · 1 validée \(1\s541,40\s€\) · 2 refusées$/);
  await expect(restantes(page)).toBeHidden();
  await expect(page.locator('[data-action="passer"]')).toHaveCount(0);
  await expect(fin.locator('[data-action="vers-liste"]')).toBeVisible();
  const lienTableau = fin.locator('[data-action="vers-tableau"]');
  await expect(lienTableau).toHaveText('Voir le tableau de bord');
  await capturer(page, info, '10-bilan-fin-de-pile');
  await lienTableau.click();
  await expect(page).toHaveURL(/achatsfactures\/tableau$/);
  await expect(page.getByRole('heading', { name: 'Tableau de bord des factures', level: 1 })).toBeVisible();
});

test('10 fin de pile : cas vide dès l\'ouverture (rien à valider, rien de traité aujourd\'hui)', async ({ page }, info) => {
  await ouvrirAppli(page, { sansAValider: true });
  const fin = page.locator('[data-role="pile-finie"]');
  await expect(fin).toContainText('Toutes les factures sont traitées');
  await expect(fin.locator('[data-role="bilan"]')).toHaveText('Aucune facture traitée aujourd’hui.');
  await expect(fin.locator('[data-action="vers-tableau"]')).toBeVisible();
  await capturer(page, info, '10-fin-cas-vide');
});

/** Note, à chaque changement de classe, l'animation réellement jouée par le navigateur (nom, durée, courbe) pour le tampon, la carte et le compteur. */
async function espionnerAnimations(page) {
  await page.evaluate(() => {
    window.__anims = [];
    const noter = (quoi, el) => { const s = getComputedStyle(el); if (s.animationName !== 'none') window.__anims.push({ quoi, nom: s.animationName, duree: s.animationDuration, courbe: s.animationTimingFunction }); };
    const voir = () => {
      document.querySelectorAll('.af-sort-valide .af-tampon-v, .af-sort-refuse .af-tampon-r').forEach((e) => noter('tampon', e));
      document.querySelectorAll('.af-sort-valide .af-carte, .af-sort-refuse .af-carte, .af-sort-passe .af-carte').forEach((e) => noter('sortie', e));
      document.querySelectorAll('.af-carte.af-entre').forEach((e) => noter('entree', e));
      document.querySelectorAll('[data-role="pile-restantes"].af-pulse').forEach((e) => noter('compteur', e));
    };
    new MutationObserver(voir).observe(document.querySelector('[data-role="appli-factures"]'), { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  });
}
const DUREE_PASSER_MAX_SANS_ANIMATION = 5000; // large : seule l'absence d'animation est vérifiée finement (aucune animation notée)
const animations = (page, quoi) => page.evaluate((q) => [...new Map(window.__anims.filter((a) => a.quoi === q).map((a) => [JSON.stringify(a), a])).values()], quoi);

test('11 animations de la maquette : tampon (−12°, 1,6× à 1×, 350 ms), glissement à gauche 700 ms, « Passer » 550 ms, suivante 450 ms, « Annuler » 3,2 s, compteur ×1,18 en 500 ms, fin 500 ms ; animations réduites respectées', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await espionnerAnimations(page);
  // Le tampon au repos : invisible, tourné de −12°, agrandi 1,6 fois.
  const matrice = (sel) => page.locator(sel).evaluate((e) => { const m = new DOMMatrixReadOnly(getComputedStyle(e).transform); return { echelle: Math.hypot(m.a, m.b), angle: Math.atan2(m.b, m.a) * 180 / Math.PI, opacite: getComputedStyle(e).opacity }; });
  const repos = await matrice('[data-role="tampon-validee"]');
  expect(repos.echelle).toBeCloseTo(1.6, 2);
  expect(repos.angle).toBeCloseTo(-12, 1);
  expect(repos.opacite).toBe('0');
  await expect(page.locator('[data-role="tampon-validee"]')).toHaveText('Validée');
  await expect(page.locator('[data-role="tampon-refusee"]')).toHaveText('Refusée');
  // « Passer » : la facture descend en 550 ms, la suivante arrive en 450 ms.
  const t0 = Date.now();
  await passer(page);
  await attendreFacture(page, 'FA-2026-0300');
  expect(Date.now() - t0).toBeGreaterThanOrEqual(500);
  expect(await animations(page, 'sortie')).toEqual([{ quoi: 'sortie', nom: 'af-sort-bas', duree: '0.55s', courbe: 'ease' }]);
  expect(await animations(page, 'entree')).toEqual([{ quoi: 'entree', nom: 'af-entre', duree: '0.45s', courbe: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }]);
  expect(await animations(page, 'compteur')).toEqual([]); // « Passer » ne fait pas battre le compteur
  await passer(page); await attendreFacture(page, 'FQ-100');
  await passer(page); await attendreFacture(page, 'FA-2026-0412');
  // Valider : tampon « Validée » en 350 ms, glissement à gauche en 700 ms, compteur qui bat en 500 ms.
  await page.evaluate(() => { window.__anims = []; });
  await accepter(page);
  const message = page.locator('.toast').filter({ hasText: 'Facture acceptée' });
  await expect(message).toBeVisible();
  const debut = Date.now();
  await expect(message.getByRole('button', { name: 'Annuler' })).toBeVisible();
  await attendreFacture(page, 'FA-2026-0300');
  await expect(restantes(page)).toHaveText('2 restantes');
  expect(await animations(page, 'tampon')).toEqual([{ quoi: 'tampon', nom: 'af-tampon', duree: '0.35s', courbe: 'ease' }]);
  expect(await animations(page, 'sortie')).toEqual([{ quoi: 'sortie', nom: 'af-sort-gauche', duree: '0.7s', courbe: 'ease' }]);
  expect(await animations(page, 'compteur')).toEqual([{ quoi: 'compteur', nom: 'af-pulse', duree: '0.5s', courbe: 'ease' }]);
  // Le message « Annuler » reste 3,2 s.
  await expect(page.locator('.toast:not(.sortie)').filter({ hasText: 'Facture acceptée' })).toHaveCount(0, { timeout: 6000 });
  const duree = Date.now() - debut;
  expect(duree).toBeGreaterThanOrEqual(2700);
  expect(duree).toBeLessThanOrEqual(4300);
  // Capture du tampon posé (animation figée à la fin du tampon, avant le glissement), puis du compteur à son plus gros.
  await page.evaluate(() => {
    document.querySelector('[data-role="pile-cartes"]').classList.add('af-sort-refuse');
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = a.animationName === 'af-tampon' ? 350 : 0; }
  });
  const pose = await matrice('[data-role="tampon-refusee"]');
  expect(pose.echelle).toBeCloseTo(1, 2);
  expect(pose.angle).toBeCloseTo(-12, 1);
  expect(pose.opacite).toBe('1');
  await capturer(page, info, '11-tampon-refusee', { animations: 'allow' });
  await page.evaluate(() => { for (const a of document.getAnimations()) a.cancel(); document.querySelector('[data-role="pile-cartes"]').classList.remove('af-sort-refuse'); });
  const battement = await page.evaluate(() => {
    const p = document.querySelector('[data-role="pile-restantes"]');
    p.classList.add('af-pulse');
    const a = p.getAnimations()[0]; a.pause(); a.currentTime = 200; // 40 % de 500 ms : le plus gros
    const m = new DOMMatrixReadOnly(getComputedStyle(p).transform); a.cancel(); p.classList.remove('af-pulse');
    return m.a;
  });
  expect(battement).toBeCloseTo(1.18, 2);
  // « Annuler » du message : la facture validée revient (action métier `rouvrir`), le compteur remonte.
  await accepterPuisAnnuler(page);
  // Refuser : tampon « Refusée », même glissement.
  await page.evaluate(() => { window.__anims = []; });
  await refuser(page, 'Doublon d’une facture déjà reçue.');
  await expect(page.locator('.toast').filter({ hasText: 'Facture refusée' }).getByRole('button', { name: 'Annuler' })).toBeVisible();
  await attendreFacture(page, 'FQ-100');
  expect(await animations(page, 'tampon')).toEqual([{ quoi: 'tampon', nom: 'af-tampon', duree: '0.35s', courbe: 'ease' }]);
  expect(await animations(page, 'sortie')).toEqual([{ quoi: 'sortie', nom: 'af-sort-gauche', duree: '0.7s', courbe: 'ease' }]);
  // Animations réduites (réglage de l'appareil) : aucune animation, et on n'attend pas.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.__anims = []; });
  const t1 = Date.now();
  await passer(page); // il ne reste que cette facture : elle revient tout de suite, sans descendre
  await expect(page.locator('[data-role="pile-cartes"]:not([class*="af-sort"]) [data-role="pile-facture"]:not(.af-attend)')).toBeVisible();
  await attendreFacture(page, 'FQ-100');
  expect(await page.evaluate(() => window.__anims)).toEqual([]);
  expect(Date.now() - t1).toBeLessThan(DUREE_PASSER_MAX_SANS_ANIMATION);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Écran de fin : il arrive en 500 ms.
  await refuser(page);
  const fin = page.locator('[data-role="pile-finie"]');
  await expect(fin).toBeVisible();
  await accepterDernier(page, fin);
});

/** Valide la facture affichée (a14 demande un motif : c'est un doublon), puis clique « Annuler » dans le message : elle revient, à valider. */
async function accepterPuisAnnuler(page) {
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-champ="motif-acceptation"]').fill('Vérifié avec le fournisseur : ce n’est pas un doublon.');
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  const message = page.locator('.toast').filter({ hasText: 'Facture acceptée' });
  await message.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Décision annulée : la facture est de nouveau à valider' })).toBeVisible();
  await attendreFacture(page, 'FA-2026-0300');
  await expect(restantes(page)).toHaveText('2 restantes');
  const actions = await gestesPorte(page);
  expect(actions).toEqual([{ facture_id: 'a14', motif: 'Décision annulée tout de suite depuis la pile (bouton « Annuler »).', action: 'rouvrir' }]);
  await expect(page.locator('[data-role="statut"]')).toHaveText('À valider');
}
/** L'écran de fin joue l'animation d'arrivée de 500 ms ; le bilan compte ce qui reste décidé (a1 validée ; a14 et a12 refusées). */
async function accepterDernier(page, fin) {
  const style = await fin.evaluate((e) => { const s = getComputedStyle(e); return { nom: s.animationName, duree: s.animationDuration }; });
  expect(style).toEqual({ nom: 'af-entre', duree: '0.5s' });
  await expect(fin.locator('[data-role="bilan"]')).toHaveText(/^3 factures traitées aujourd’hui · 1 validée \(1\s541,40\s€\) · 2 refusées$/);
}

test('12 la règle générale tient sur les trois écrans de l\'appli : même haut de page, et la roue dentée ne montre QUE les réglages des factures', async ({ page }, info) => {
  await ouvrirAppli(page, {}, 'achatsfactures/reglages');
  const reglages = page.locator('[data-role="reglages-factures"]');
  await expect(reglages.getByRole('heading', { name: 'Réglages des factures', level: 1 })).toBeVisible();
  await expect(reglages.locator('.carte-section')).toHaveCount(1); // seulement la section des factures (« Sauvegarde »), rien des autres modules ni de l'espace
  await expect(reglages.locator('#reglages-export-achatsfactures')).toContainText('Sauvegarde');
  await expect(reglages.locator('[data-action="retour-pile"]')).toHaveText('Retour à la liste');
  await capturer(page, info, '12-reglages-des-factures-seulement');
  for (const route of ['reglages', 'tableau', 'pile']) {
    await page.evaluate((r) => { location.hash = `#/achatsfactures/${r}`; }, route);
    await expect(page.locator(`[data-role="appli-factures"][data-vue="${route}"]`)).toBeVisible();
    const entete = page.locator('[data-role="appli-entete"]');
    await expect(entete.locator('.af-ariane > *')).toHaveCount(3); // maison, chevron, nom
    await expect(entete.locator('[data-action="accueil"]')).toBeVisible();
    await expect(entete.locator('[data-action="vers-pile"]')).toHaveText('Factures');
    const outils = await entete.locator('[data-role="appli-outils"] > [data-action]').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.dataset.action));
    expect(outils.slice(-2), route).toEqual(['tableau-de-bord', 'reglages-factures']);
    await expect(page.locator('.coquille .menu')).toBeHidden();
    await expect(page.locator('.coquille .barre-haut')).toBeHidden();
    expect(await sansDefilementHorizontal(page), route).toBe(true);
  }
  // « Retour à la liste » (adresse achatsfactures/pile, qui mène à la liste quand la pile est débranchée) depuis les réglages ramène à l'accueil de l'appli, pas à l'accueil de l'espace.
  await page.evaluate(() => { location.hash = '#/achatsfactures/reglages'; });
  await page.locator('[data-role="reglages-factures"] [data-action="retour-pile"]').click();
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  // Hors de l'appli (la liste des factures), la coque retrouve son menu.
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator(estTelephone(page) ? '.coquille .barre-haut' : '.coquille .menu')).toBeVisible();
});

// ================================================================ corrections de la relecture (27/11/2026) : un test par défaut, « C<numéro> »
const pageExaminer = (page) => page.locator('[data-role="pile"] .page-examiner');
/** Marque la page Examiner affichée : si elle est remontée (au lieu d'être relue en silence), la marque disparaît. */
const marquer = (page) => pageExaminer(page).evaluate((e) => { e.dataset.temoin = 'oui'; });

test('C1 double clic sur « Annuler » du message : un seul « rouvrir » part, la facture revient une seule fois', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await accepter(page);
  await page.locator('.toast').filter({ hasText: 'Facture acceptée' }).getByRole('button', { name: 'Annuler' }).dblclick();
  await expect(page.locator('.toast').filter({ hasText: 'Décision annulée : la facture est de nouveau à valider' })).toBeVisible();
  await attendreFacture(page, 'FA-2026-0412');
  await expect(restantes(page)).toHaveText('3 restantes');
  await page.waitForTimeout(500); // plus long que la sortie du message (250 ms) : un second envoi serait déjà parti
  expect(await gestesPorte(page)).toEqual([{ facture_id: 'a1', motif: 'Décision annulée tout de suite depuis la pile (bouton « Annuler »).', action: 'rouvrir' }]);
  await expect(page.locator('.toast').filter({ hasText: 'Décision annulée' })).toHaveCount(1);
  await expect(page.locator('.toast-erreur')).toHaveCount(0);
  await capturer(page, info, 'C1-annuler-double-clic');
});

test('C2 une écriture dans le volet relit la facture EN SILENCE : le chantier et le motif déjà choisis restent, la page n\'est pas remontée, le focus reste dans le volet', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await passer(page);
  await attendreFacture(page, 'FA-2026-0300'); // un doublon : il demande un motif
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await decision.locator('[data-champ="motif-acceptation"]').fill('Vérifié avec le fournisseur : ce n’est pas un doublon.');
  await decision.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /Villa Orvaline/ }).click();
  await expect(decision.getByRole('combobox').first()).toHaveValue(/Villa Orvaline/);
  await marquer(page);
  const lecturesAvant = await lecturesFacture(page, 'a14');
  // Dans le volet : on modifie le chantier (son client).
  await ouvrirVolet(page);
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Villa Orvaline' }).click();
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="client"]').fill('Nouveau client fictif');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-ligne="client"] dd')).toHaveText('Nouveau client fictif');
  await expect.poll(() => lecturesFacture(page, 'a14')).toBeGreaterThan(lecturesAvant); // la facture affichée a bien été relue
  await expect(page.locator('[data-role="pile"] [data-etat="chargement"]')).toHaveCount(0);
  // Le focus est sur le titre de la fiche, dans le volet : il n'est pas parti derrière.
  expect(await focusDans(page)).toMatchObject({ volet: true, role: 'fiche-titre' });
  await capturer(page, info, 'C2-volet-apres-ecriture');
  await volet(page).locator('[data-action="fermer-volet"]').click();
  // La page Examiner est la même (pas remontée) et rien de ce qui était choisi n'a été effacé.
  await expect(pageExaminer(page)).toHaveAttribute('data-temoin', 'oui');
  await expect(numero(page)).toContainText('FA-2026-0300');
  await expect(decision.getByRole('combobox').first()).toHaveValue(/Villa Orvaline/);
  await expect(decision.locator('[data-champ="motif-acceptation"]')).toHaveValue('Vérifié avec le fournisseur : ce n’est pas un doublon.');
  await expect(decision.locator('[data-action="accepter"]')).toBeEnabled();
  await capturer(page, info, 'C2-choix-gardes');
});

test('C4 « Annuler » pendant qu\'une décision s\'écrit sur la facture suivante : cette écriture va au bout (son résultat n\'est pas perdu), puis la facture rouverte revient', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // sans animation : le message « Annuler » (3,2 s) est encore là quand la décision suivante s'écrit
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await passer(page); await attendreFacture(page, 'FA-2026-0300');
  await passer(page); await attendreFacture(page, 'FQ-100'); // ordre de la séance : FQ-100, puis FA-2026-0412, puis FA-2026-0300
  await retenir(page, 'validation-a1', { chemin: '/validation', factureId: 'a1' });
  await refuser(page);
  const annuler = page.locator('.toast').filter({ hasText: 'Facture refusée' }).getByRole('button', { name: 'Annuler' });
  await attendreFacture(page, 'FA-2026-0412');
  await marquer(page);
  await accepter(page); // l'écriture part, et reste en attente
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
  await annuler.click();
  await expect(page.locator('.toast').filter({ hasText: 'Décision annulée : la facture est de nouveau à valider' })).toBeVisible();
  // La page qui écrit n'est ni arrêtée ni remplacée.
  await expect(pageExaminer(page)).toHaveAttribute('data-temoin', 'oui');
  await expect(numero(page)).toContainText('FA-2026-0412');
  await lacher(page, 'validation-a1');
  // Sa décision aboutit, avec son message ; puis la facture rouverte est de retour dans la pile.
  await expect(page.locator('.toast').filter({ hasText: 'Facture acceptée' })).toBeVisible();
  await attendreFacture(page, 'FQ-100');
  await expect(page.locator('[data-role="statut"]')).toHaveText('À valider');
  await expect(restantes(page)).toHaveText('2 restantes');
  expect((await decisionsPorte(page)).map((c) => [c.facture_id, c.decision])).toEqual([['a12', 'refuser'], ['a1', 'accepter']]);
  expect((await gestesPorte(page)).map((c) => [c.facture_id, c.action])).toEqual([['a12', 'rouvrir']]);
});

test('C5 volet : focus sur le premier bouton à l\'ouverture, sur le titre après chaque redessin d\'une fiche, retour au bouton d\'origine à la fermeture ; Échap ferme le volet (sauf fenêtre ouverte) ; sur téléphone c\'est une fenêtre et la page ne défile pas derrière', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  const origine = estTelephone(page) ? 'ouvrir-volet-telephone' : 'ouvrir-volet';
  const defilement = () => page.evaluate(() => getComputedStyle(document.documentElement).overflowY);
  expect(await defilement()).toBe('visible');
  await ouvrirVolet(page);
  // Ouverture : le premier bouton du volet (la liste « Fournisseurs »).
  expect(await focusDans(page)).toMatchObject({ volet: true, onglet: 'fournisseurs', balise: 'BUTTON' });
  if (estTelephone(page)) {
    await expect(volet(page)).toHaveAttribute('role', 'dialog');
    await expect(volet(page)).toHaveAttribute('aria-modal', 'true');
    expect(await defilement()).toBe('hidden'); // la page ne défile pas derrière
    // Fenêtre sur téléphone : Tab (et Maj+Tab) tourne dans le volet, sans jamais partir dans la page derrière.
    for (let i = 0; i < 12; i += 1) { await page.keyboard.press('Tab'); expect((await focusDans(page)).volet, `Tab ${i + 1}`).toBe(true); }
    for (let i = 0; i < 12; i += 1) { await page.keyboard.press('Shift+Tab'); expect((await focusDans(page)).volet, `Maj+Tab ${i + 1}`).toBe(true); }
    await volet(page).locator('[data-role="volet-onglets"] button').first().focus();
  } else {
    expect(await volet(page).getAttribute('role')).toBeNull(); // sur ordinateur la facture reste utilisable à côté : ce n'est pas une fenêtre
  }
  await capturer(page, info, 'C5-volet-focus-ouverture');
  // Changer de liste : le focus suit le bouton de la liste active ; ouvrir une fiche : son titre ; retour : le bouton de la liste.
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  expect(await focusDans(page)).toMatchObject({ volet: true, onglet: 'chantiers' });
  await volet(page).locator('[data-role="volet-onglets"] button').nth(0).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Point Q Matériaux' }).click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  expect(await focusDans(page)).toMatchObject({ volet: true, role: 'fiche-titre' });
  await capturer(page, info, 'C5-volet-focus-fiche');
  // Une fenêtre ouverte par-dessus : Échap ferme la fenêtre, PAS le volet.
  await fiche(page).locator('[data-action="iban-change"]').click();
  await expect(fenetre(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
  await expect(volet(page)).toBeVisible();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  // Échap ferme le volet ; le focus revient au bouton d'où il a été ouvert ; la page défile de nouveau.
  await page.keyboard.press('Escape');
  await expect(volet(page)).toBeHidden();
  expect((await focusDans(page)).action).toBe(origine);
  expect(await defilement()).toBe('visible');
  // Ouvert depuis le nom du fournisseur de la facture : la croix rend le focus à ce nom.
  await page.locator('.page-examiner h1 [data-action="fiche-fournisseur"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await volet(page).locator('[data-action="fermer-volet"]').click();
  expect((await focusDans(page)).action).toBe('fiche-fournisseur');
  // Après la fermeture, Échap ne fait plus rien (l'écouteur est retiré) et quitter l'écran volet ouvert ne laisse pas la page figée.
  await page.keyboard.press('Escape');
  await expect(numero(page)).toContainText('FA-2026-0412');
  await ouvrirVolet(page);
  await page.evaluate(() => { location.hash = '#/achatsfactures/tableau'; });
  await expect(page.locator('[data-role="tableau-factures"]')).toBeVisible();
  expect(await defilement()).toBe('visible');
});

test('C6 SIREN non lu : pas de « Nouveau fournisseur détecté » à tort ; le fournisseur est retrouvé par son nom exact (fiche et alerte IBAN), sinon « Fournisseur non reconnu »', async ({ page }, info) => {
  const sansSiren = { fournisseur_siren: null, extraction: null };
  await ouvrirAppli(page, { retouches: { a14: sansSiren, a12: sansSiren }, ibans: [{ ...IBANS[0], revoque_le: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(), motif_revocation: 'Changement signalé' }] });
  await attendreFacture(page, 'FA-2026-0412');
  const nouveau = page.locator('[data-role="nouveau-fournisseur"]');
  const nonReconnu = page.locator('[data-role="fournisseur-non-reconnu"]');
  const alerte = page.locator('[data-role="alerte-iban"]');
  await expect(alerte).toBeVisible(); // SIREN lu : alerte IBAN, comme avant
  // Même fournisseur, SIREN non lu sur cette facture : retrouvé par son nom exact. Ni « nouveau », ni « non reconnu » ; l'alerte IBAN le suit.
  await passer(page); await attendreFacture(page, 'FA-2026-0300');
  await expect(alerte).toBeVisible();
  await expect(nouveau).toHaveCount(0);
  await expect(nonReconnu).toHaveCount(0);
  await page.locator('.page-examiner h1 [data-action="fiche-fournisseur"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche'); // sa fiche, pas le formulaire « Nouveau fournisseur »
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await volet(page).locator('[data-action="fermer-volet"]').click();
  // SIREN non lu et nom inconnu : « Fournisseur non reconnu », jamais « nouveau » ; le bouton montre la liste (pas de création en double).
  await passer(page); await attendreFacture(page, 'FQ-100');
  await expect(nonReconnu).toContainText('Fournisseur non reconnu. Son SIREN n’a pas été lu sur la facture');
  await expect(nouveau).toHaveCount(0);
  await expect(alerte).toHaveCount(0);
  await capturer(page, info, 'C6-fournisseur-non-reconnu');
  await nonReconnu.locator('[data-action="voir-fournisseurs"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'liste');
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Point Q Matériaux');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('C7 volet : la roue d\'une liste ne reste jamais bloquée quand on passe à une autre liste pendant sa lecture', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  const onglets = volet(page).locator('[data-role="volet-onglets"] button');
  await retenir(page, 'chantiers', { chemin: '/rest/v1/chantiers' });
  await onglets.nth(1).click(); // Chantiers : la lecture part et attend
  await expect(volet(page).locator('[data-etat="chargement"]')).toBeVisible();
  await onglets.nth(2).click(); // Articles : lus pendant ce temps
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Ciment fictif 35 kg');
  await onglets.nth(1).click(); // retour à Chantiers : toujours en lecture
  await expect(volet(page).locator('[data-etat="chargement"]')).toBeVisible();
  await lacher(page, 'chantiers');
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline'); // la liste arrive : la roue s'arrête
  await expect(volet(page).locator('[data-etat="chargement"]')).toHaveCount(0);
  await capturer(page, info, 'C7-liste-chantiers-arrivee');
});

test('C9 relecture en échec après un enregistrement réussi : jamais « fiche introuvable » ; le fournisseur dit « impossible de lire » avec « Réessayer », le chantier garde ses lignes', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  // Chantier : l'enregistrement réussit, la relecture échoue. La fiche montre la nouvelle valeur, avec un mot et « Réessayer ».
  await ouvrirVolet(page);
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Villa Orvaline' }).click();
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="client"]').fill('Nouveau client fictif');
  await page.evaluate(() => { window.__faux.chantiersEnPanne = true; });
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Chantier enregistré' })).toBeVisible();
  const perimee = volet(page).locator('[data-role="liste-perimee"]');
  await expect(perimee).toContainText('La liste n’a pas pu être relue');
  // « Réessayer » de cette note ne jette jamais une saisie en cours : pendant une modification, il ne fait rien.
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="adresse"]').fill('Saisie en cours');
  await perimee.locator('[data-action="reessayer"]').click();
  await page.waitForTimeout(300);
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-champ="adresse"]')).toHaveValue('Saisie en cours');
  await fiche(page).locator('[data-action="annuler-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('[data-ligne="client"] dd')).toHaveText('Nouveau client fictif');
  await expect(volet(page)).not.toContainText('introuvable');
  await capturer(page, info, 'C9-chantier-relecture-en-echec');
  await page.evaluate(() => { window.__faux.chantiersEnPanne = false; });
  await perimee.locator('[data-action="reessayer"]').click();
  await expect(perimee).toHaveCount(0);
  await expect(fiche(page).locator('[data-ligne="client"] dd')).toHaveText('Nouveau client fictif');
  // Fournisseur : « Le fournisseur a changé d'IBAN », puis la relecture échoue. Ni « introuvable », ni l'ancien IBAN encore « vérifié » : un état d'erreur, et « Réessayer ».
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await volet(page).locator('[data-role="volet-onglets"] button').nth(0).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Point Q Matériaux' }).click();
  await fiche(page).locator('[data-action="iban-change"]').click();
  await page.evaluate(() => { window.__faux.fournisseursEnPanne = true; });
  await retenir(page, 'fournisseurs', { chemin: '/rest/v1/fournisseurs' });
  await fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Ancien IBAN noté' })).toBeVisible();
  await expect(fiche(page).locator('[data-action="iban-change"]')).toBeDisabled(); // pendant la relecture : pas de second geste
  await lacher(page, 'fournisseurs');
  const erreur = volet(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('Impossible de lire les fournisseurs');
  await expect(volet(page)).not.toContainText('introuvable');
  await expect(volet(page)).not.toContainText('IBAN vérifié');
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  await capturer(page, info, 'C9-fournisseur-relecture-en-echec');
  await page.evaluate(() => { window.__faux.fournisseursEnPanne = false; });
  await erreur.locator('[data-action="reessayer"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await expect(volet(page).locator('[data-role="alerte-iban-fiche"]')).toBeVisible();
  expect((await gestesPorte(page)).map((c) => c.action)).toEqual(['modifier_chantier']);
  expect(await appelsVers(page, '/action/iban_change')).toHaveLength(1); // le geste IBAN passe par la porte
});

test('C10 les bandeaux de la facture précédente ne restent pas au-dessus de la suivante pendant qu\'elle charge', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await passer(page); await attendreFacture(page, 'FA-2026-0300');
  await passer(page); await attendreFacture(page, 'FQ-100');
  const bandeau = page.locator('[data-role="nouveau-fournisseur"]');
  await expect(bandeau).toContainText('Ferronnerie du Verdon');
  await retenir(page, 'facture-a1', { chemin: '/rest/v1/factures', id: 'a1' });
  await passer(page);
  // La facture suivante se montre alors qu'elle charge encore (au bout de 1,5 s) : plus aucun bandeau de la précédente au-dessus.
  await expect(page.locator('[data-role="pile-facture"][data-facture="a1"]:not(.af-attend)')).toBeVisible();
  await expect(page.locator('[data-role="pile-facture"][data-facture="a1"] [data-etat="chargement"]')).toBeVisible();
  await expect(bandeau).toHaveCount(0);
  await expect(page.locator('[data-role="pile-bandeaux"] > *')).toHaveCount(0);
  await capturer(page, info, 'C10-suivante-en-chargement-sans-bandeau');
  await lacher(page, 'facture-a1');
  await attendreFacture(page, 'FA-2026-0412');
  await expect(bandeau).toHaveCount(0); // fournisseur connu : toujours rien
});

test('C11 touche V pendant qu\'une décision s\'écrit ou que la facture charge : aucun message rouge trompeur ; il reste dit quand il manque vraiment quelque chose', async ({ page }) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await page.locator('[data-action="plein-ecran"]').click();
  await expect(page.locator('[data-role="appli-factures"]')).toHaveClass(/af-focus/);
  const rouge = page.locator('.toast-erreur');
  await retenir(page, 'validation-a1', { chemin: '/validation', factureId: 'a1' });
  await retenir(page, 'facture-a14', { chemin: '/rest/v1/factures', id: 'a14' });
  // Pendant l'écriture : V une première fois lance la décision ; V de nouveau ne dit rien.
  await page.keyboard.press('v');
  await expect.poll(async () => (await decisionsPorte(page)).length).toBe(1);
  await page.keyboard.press('v');
  await page.waitForTimeout(300);
  await expect(rouge).toHaveCount(0);
  expect(await decisionsPorte(page)).toHaveLength(1);
  await lacher(page, 'validation-a1');
  // Pendant le chargement de la facture suivante : V ne dit rien non plus.
  await expect(page.locator('[data-role="pile-facture"][data-facture="a14"]')).toHaveCount(1);
  await page.keyboard.press('v');
  await page.waitForTimeout(300);
  await expect(rouge).toHaveCount(0);
  await lacher(page, 'facture-a14');
  await attendreFacture(page, 'FA-2026-0300');
  await page.keyboard.press('v'); // facture lue, mais il manque le motif (doublon) : là, le message est juste
  await expect(rouge.filter({ hasText: 'ne peut pas être validée tout de suite' })).toBeVisible();
  expect(await decisionsPorte(page)).toHaveLength(1);
});

test('C1 bis message avec « Annuler » : un clic pendant le fondu de sortie (250 ms) compte encore, et l\'action ne part qu\'une fois', async ({ page }) => {
  await ouvrirAppli(page);
  const r = await page.evaluate(async () => {
    const { toast } = await import(new URL('js/os/ui.js', document.baseURI).href);
    let n = 0;
    toast('Message d’essai', { duree: 30, action: { libelle: 'Annuler', surClic: () => { n += 1; } } });
    const message = [...document.querySelectorAll('.toast')].find((t) => t.textContent.includes('Message d’essai'));
    const debut = Date.now();
    while (!message.classList.contains('sortie') && Date.now() - debut < 2000) await new Promise((ok) => setTimeout(ok, 5));
    const enSortie = message.classList.contains('sortie') && message.isConnected; // le message s'efface, il est encore à l'écran
    const bouton = message.querySelector('[data-action="toast-action"]');
    bouton.click(); bouton.click(); bouton.click();
    return { enSortie, n };
  });
  expect(r).toEqual({ enSortie: true, n: 1 });
});


// PR 2b (27/11/2026) : le « + » et les champs cadenassés (avec leur phrase) viennent du MODE D'EMPLOI de la base (migration 013), lu par la porte ; la base fait foi.
// MD2 : mode d'emploi présent ; MD3 : sans mode d'emploi (ancienne base de la maison de Jérôme, migrations pas appliquées, porte pas republiée qui répond 403), l'écran reste comme avant.
const PHRASE_NOM = 'Phrase fictive : le nom du chantier vient du logiciel de chantier.';
const MODE_ESSAI = {
  objets: [{ objet: 'fournisseurs', creer: false, phrase_sans_creer: 'Phrase fictive : les fournisseurs naissent des factures.' }, { objet: 'chantiers', creer: true, phrase_sans_creer: null }, { objet: 'articles_fournisseur', creer: false, phrase_sans_creer: 'Phrase fictive : les articles naissent des lignes.' }],
  champs: [
    { objet: 'chantiers', champ: 'nom', modifiable: 'non', phrase_cadenas: PHRASE_NOM, archive_le: null },
    { objet: 'chantiers', champ: 'code', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
    { objet: 'chantiers', champ: 'client', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
    { objet: 'chantiers', champ: 'adresse', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
    { objet: 'fournisseurs', champ: 'siren', modifiable: 'tant_que_vide', phrase_cadenas: 'Phrase fictive : le SIREN se remplit une fois.', archive_le: null },
  ],
};
async function ficheChantier(page) {
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Villa Orvaline' }).click();
  await expect(fiche(page).locator('dt')).toHaveText(['Nom', 'Code', 'Client', 'Adresse', 'Statut']);
}

test('MD2 mode d\'emploi de la base : « + Fournisseur » retiré si la base ne le permet pas ; champ cadenassé avec sa phrase (survol, clic) ; il n\'est pas modifiable ni envoyé', async ({ page }, info) => {
  await ouvrirAppli(page, { modeEmploi: MODE_ESSAI });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await expect(volet(page).locator('[data-action="nouveau-fournisseur"]')).toHaveCount(0); // la base dit : on ne crée pas de fournisseur ici
  await expect(volet(page).locator('[data-role="sans-plus"] [data-role="info"]')).toHaveAttribute('aria-label', /les fournisseurs naissent des factures/); // à la place, la phrase de la base
  await capturer(page, info, 'MD2-liste-sans-plus');
  await volet(page).locator('[data-role="volet-onglets"] button').nth(2).click();
  await expect(volet(page).locator('[data-role="sans-plus"]')).toHaveCount(0); // une liste qui n'a jamais eu de « + » ne change pas
  await expect(volet(page).locator('[data-action^="nouveau-"]')).toHaveCount(0); // ni « + Fournisseur » ni « + Chantier » sur l'onglet Articles
  await expect(volet(page).locator('[data-action="nouvel-article"]')).toHaveText('Article interne'); // A18 : « + Article » (articles internes), toujours montré, sans dépendre du mode d'emploi
  await volet(page).locator('[data-role="volet-onglets"] button').nth(1).click();
  await expect(volet(page).locator('[data-action="nouveau-chantier"]')).toHaveText('Chantier'); // la base autorise la création des chantiers : « + Chantier » (PC1)
  await expect(volet(page).locator('[data-role="sans-plus"]')).toHaveCount(0);
  await volet(page).locator('[data-role="volet-onglets"] button').nth(0).click();
  const lectures = () => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/rest/v1/mode_emploi_')).length);
  expect(await lectures()).toBe(2); // lu une fois, par la porte
  await volet(page).locator('[data-action="fermer-volet"]').click();
  await ouvrirVolet(page);
  expect(await lectures()).toBe(2); // pas relu à chaque ouverture
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Point Q Matériaux' }).click();
  await expect(fiche(page).locator('[data-ligne="siren"] [data-role="cadenas"]')).toHaveAttribute('aria-label', /Le SIREN d.une entreprise se remplit une fois/); // A17 : la phrase figée de l'écran l'emporte sur celle du jour (jamais un cadenas qui change)
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ficheChantier(page);
  const cadenas = fiche(page).locator('[data-ligne="nom"] [data-role="cadenas"]');
  await expect(cadenas).toBeVisible();
  await expect(cadenas).toHaveAttribute('aria-label', new RegExp(PHRASE_NOM.slice(0, 30)));
  await cadenas.click();
  await expect(cadenas.locator('[role="tooltip"]')).toBeVisible();
  await expect(cadenas.locator('[role="tooltip"]')).toHaveText(PHRASE_NOM);
  await capturer(page, info, 'MD2-fiche-cadenas-phrase');
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page).locator('[data-champ="nom"]')).toHaveCount(0); // cadenassé : pas de champ
  await expect(fiche(page).locator('input, textarea')).toHaveCount(2); // A40 : le code non plus n'a pas de champ
  await expect(fiche(page).locator('[data-ligne="nom"] [data-role="cadenas"]')).toBeVisible();
  await capturer(page, info, 'MD2-fiche-modification-cadenas');
  await fiche(page).locator('[data-champ="client"]').fill('Client MD2');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await gestesPorte(page)).find((c) => c.action === 'modifier_chantier')?.champs).toEqual({ client: 'Client MD2' }); // le nom cadenassé n'est jamais envoyé
  expect(await sansDefilementHorizontal(page)).toBe(true);
  // L'autre porte de création, le bandeau « Nouveau fournisseur détecté » de la facture, suit aussi la base : pas de bouton « Ajouter ».
  await volet(page).locator('[data-action="fermer-volet"]').click();
  await passer(page); await attendreFacture(page, 'FA-2026-0300');
  await passer(page); await attendreFacture(page, 'FQ-100');
  await expect(page.locator('[data-role="nouveau-fournisseur"]')).toContainText('Nouveau fournisseur détecté : Ferronnerie du Verdon.');
  await expect(page.locator('[data-action="ajouter-fournisseur"]')).toHaveCount(0);
  await capturer(page, info, 'MD2-bandeau-sans-ajouter');
});

for (const [nom, modeEmploi, quand] of [['MD3a', null, 'ancienne base (maison de Jérôme) : la table n\'existe pas'], ['MD3b', 'refusee', 'porte pas encore republiée : 403 « lecture refusée »'], ['MD3c', { objets: [], champs: [] }, 'migrations pas appliquées : mode d\'emploi vide']]) {
  test(`${nom} sans mode d'emploi (${quand}) : l'écran reste exactement comme avant, sans message d'erreur`, async ({ page }, info) => {
    await ouvrirAppli(page, { modeEmploi });
    await attendreFacture(page, 'FA-2026-0412');
    await ouvrirVolet(page);
    await expect.poll(() => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/rest/v1/mode_emploi_')).length)).toBe(2); // la lecture a bien été faite (les deux tables)
    await page.waitForTimeout(300); // le temps que la réponse soit traitée : rien ne doit changer
    await expect(volet(page).locator('[data-action="nouveau-fournisseur"]')).toBeVisible(); // « + Fournisseur » comme aujourd'hui
    await ficheChantier(page);
    await expect(fiche(page).locator('[data-role="cadenas"]')).toHaveCount(1); // A40 : seul le code, figé dans l'écran (comme le SIREN), avec ou sans mode d'emploi
    await expect(fiche(page).locator('[data-ligne="code"] [data-role="cadenas"]')).toHaveCount(1);
    await expect(page.locator('[role="alert"]:visible, .erreur:visible, [data-etat="erreur"], .toast')).toHaveCount(0); // aucun message d'erreur, ni dans le volet ni sur l'écran (pas de « Reconnecte-toi »)
    await fiche(page).locator('[data-action="modifier-fiche"]').click();
    await expect(fiche(page).locator('input, textarea')).toHaveCount(3); // nom, client, adresse : comme avant, sauf le code (A40)
    await capturer(page, info, `${nom}-sans-mode-d-emploi`);
  });
}
test('K10 clés sous cadenas (A17), sans mode d\'emploi : le SIRET de l\'agence et le SIREN portent le cadenas et leur phrase (survol, clavier) ; la liste Articles a sa bulle ; la fiche article a le cadenas sur le fournisseur, la référence, la désignation et l\'unité', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page).locator('[data-ligne^="siret"] .af-valeur')).toHaveText(SIRET_PP);
  const siret = fiche(page).locator('[data-ligne^="siret"] [data-role="cadenas"]');
  await expect(siret).toBeVisible();
  await expect(siret).toHaveAttribute('aria-label', /Le SIRET d.une agence se remplit une fois\u00a0; ensuite il ne change plus\./);
  await expect(fiche(page).locator('[data-ligne="siren"] [data-role="cadenas"]')).toHaveAttribute('aria-label', /Le SIREN d.une entreprise se remplit une fois/);
  await siret.hover();
  await expect(siret.locator('[role="tooltip"]')).toBeVisible();
  await expect(siret.locator('[role="tooltip"]')).toHaveText('Le SIRET d\'une agence se remplit une fois\u00a0; ensuite il ne change plus.');
  await capturer(page, info, 'K10-fiche-fournisseur-siret-cadenas');
  await page.mouse.move(0, 0);
  await siret.focus(); // au clavier aussi
  await expect(siret.locator('[role="tooltip"]')).toBeVisible();
  await expect(fiche(page).locator('input')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  // Liste Articles : une seule bulle, à côté de la recherche.
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ongletVolet(page, 2).click();
  const bulle = volet(page).locator('[data-cadenas="articles"]');
  await expect(bulle).toHaveCount(1);
  await expect(bulle).toHaveAttribute('aria-label', /La référence, la désignation et l.unité viennent des factures du fournisseur : elles ne se modifient pas\./);
  await bulle.click();
  await expect(bulle.locator('[role="tooltip"]')).toBeVisible();
  await capturer(page, info, 'K10-liste-articles-bulle');
  await volet(page).locator('[data-role="volet-liste"] button.af-ligne', { hasText: 'Ciment fictif 35 kg' }).click();
  for (const l of ['fournisseur', 'reference', 'designation', 'unite']) await expect(fiche(page).locator(`[data-ligne="${l}"] [data-role="cadenas"]`)).toBeVisible();
  await expect(fiche(page).locator('[data-ligne="designation"] dt')).toContainText('Désignation');
  await expect(fiche(page).locator('input, textarea, [data-action="modifier-fiche"]')).toHaveCount(0);
  await capturer(page, info, 'K10-fiche-article-cadenas');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

// « + Chantier » dans le volet (28/11/2026, décision de Jérôme) : PC1 le bouton suit la liste active ; PC2 le formulaire « Nouveau chantier » ; PC3 après la création ;
// PC4 refus de la base ou de n8n ; PC5 cas vide. Le chemin d'écriture est l'action existante `creer_chantier` (la même que le module Chantiers).
const ongletVolet = (page, n) => volet(page).locator('[data-role="volet-onglets"] button').nth(n);
async function nouveauChantier(page) {
  await ongletVolet(page, 1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  await volet(page).locator('[data-action="nouveau-chantier"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Nouveau chantier');
}

test('PC1 / V8 le bouton « + » suit la liste active : « + Fournisseur », « + Chantier », « + Article » (A18 : articles de référence) ; sans mode d\'emploi : affiché', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  const plus = volet(page).locator('[data-action^="nouveau-"]');
  await expect(plus).toHaveCount(1);
  await expect(plus).toHaveAttribute('data-action', 'nouveau-fournisseur');
  await expect(plus).toHaveText('Fournisseur');
  await ongletVolet(page, 1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  await expect(plus).toHaveCount(1);
  await expect(plus).toHaveAttribute('data-action', 'nouveau-chantier');
  await expect(plus).toHaveText('Chantier');
  await capturer(page, info, 'PC1-liste-chantiers-plus-chantier');
  await ongletVolet(page, 2).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Ciment fictif 35 kg');
  await expect(plus).toHaveCount(0); // ni « + Fournisseur » ni « + Chantier »
  await expect(volet(page).locator('[data-action="nouvel-article"]')).toHaveText('Article interne'); // A18 : « + Article » crée un article interne
  await expect(volet(page).locator('[data-role="sans-plus"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('PC1 bis la base dit « chantiers.creer = false » : « + Chantier » est caché et la phrase de la base est à sa place', async ({ page }, info) => {
  const mode = { objets: [{ objet: 'chantiers', creer: false, phrase_sans_creer: 'Phrase fictive : les chantiers viennent du logiciel de chantier.' }], champs: [] };
  await ouvrirAppli(page, { modeEmploi: mode });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await expect(volet(page).locator('[data-action="nouveau-fournisseur"]')).toBeVisible(); // pas de ligne pour les fournisseurs : comme avant
  await ongletVolet(page, 1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  await expect(volet(page).locator('[data-action="nouveau-chantier"]')).toHaveCount(0);
  await expect(volet(page).locator('[data-role="sans-plus"] [data-role="info"]')).toHaveAttribute('aria-label', /les chantiers viennent du logiciel de chantier/);
  await capturer(page, info, 'PC1-bis-sans-plus-chantier');
});

test('PC2 formulaire « Nouveau chantier » : nom, code (A40 : facultatif, « ne pourra plus être changé »), client, adresse ; le nom est obligatoire ; « Annuler » ramène à la liste sans rien écrire', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  await expect(volet(page).locator('[data-role="volet-onglets"]')).toHaveCount(0); // « ← » et la croix seulement
  await expect(fiche(page).locator('dt')).toHaveText(['Nom', 'Code (facultatif, ne pourra plus être changé)', 'Client', 'Adresse']);
  await expect(fiche(page).locator('input, textarea')).toHaveCount(4);
  await expect(fiche(page).locator('[data-champ="code"]')).toBeVisible(); // A40 : le code se tape encore à la création (décision prise seul, à confirmer par Jérôme)
  await expect(fiche(page).locator('[data-champ="code"]')).toBeEditable();
  await expect(fiche(page).locator('[data-champ="code"]')).toHaveAttribute('placeholder', 'Facultatif');
  await expect(fiche(page).locator('[data-role="cadenas"]')).toHaveCount(0);
  await capturer(page, info, 'PC2-formulaire-nouveau-chantier');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Le nom du chantier est obligatoire.');
  await capturer(page, info, 'PC2-nom-obligatoire');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await fiche(page).locator('[data-action="annuler-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'liste');
  await expect(volet(page)).toHaveAttribute('data-onglet', 'chantiers');
  expect(await gestesPorte(page)).toHaveLength(0);
});

test('A42 volet, « + Chantier » : le champ Client propose dès 3 lettres les clients des chantiers déjà lus (accents et majuscules ignorés) ; la suggestion choisie est enregistrée', async ({ page }, info) => {
  await ouvrirAppli(page, { chantiers: [...CHANTIERS, { ...CHANTIERS[0], id: 'c2', nom: 'Bureaux fictifs', code: 'CH-2', client: 'Société PROVENÇALE' }] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  const suggestions = volet(page).locator('.suggestions:not([hidden]) [role="option"]');
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive des essais');
  await fiche(page).locator('[data-champ="client"]').pressSequentially('pr');
  await expect(suggestions).toHaveCount(0); // sous 3 lettres : rien
  await fiche(page).locator('[data-champ="client"]').pressSequentially('o');
  await expect(suggestions).toHaveText(['Société PROVENÇALE']);
  await capturer(page, info, 'A42-volet-suggestions-client');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await suggestions.first().click();
  await expect(fiche(page).locator('[data-champ="client"]')).toHaveValue('Société PROVENÇALE');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  expect(await gestesPorte(page)).toEqual([{ nom: 'Maison fictive des essais', statut: 'en_preparation', client: 'Société PROVENÇALE', action: 'creer_chantier' }]);
});

test('PC3 après la création : la liste est relue, la fiche du nouveau chantier s\'ouvre (code attribué par la base) et la facture est relue en silence', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  const avant = await lecturesFacture(page, 'a1');
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive des essais');
  await fiche(page).locator('[data-champ="client"]').fill('Client fictif bis');
  await fiche(page).locator('[data-champ="adresse"]').fill('2 rue des essais 75000 Valmoran');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Maison fictive des essais');
  await expect(fiche(page).locator('[data-valeur="code"]')).toHaveText('CH-0002'); // code vide : attribué par la base
  await expect(fiche(page).locator('[data-valeur="statut"]')).toHaveText('En préparation');
  expect(await gestesPorte(page)).toEqual([{ nom: 'Maison fictive des essais', statut: 'en_preparation', client: 'Client fictif bis', adresse: '2 rue des essais 75000 Valmoran', action: 'creer_chantier' }]);
  await expect.poll(() => lecturesFacture(page, 'a1')).toBeGreaterThan(avant); // surEcriture : la facture affichée est relue
  await capturer(page, info, 'PC3-fiche-nouveau-chantier');
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Maison fictive des essais');
});

test('PC4 refus de la base ou de n8n : le message clair sous le formulaire, la saisie reste remplie ; un nouvel essai réussit', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await page.evaluate(() => { window.__faux.refusChantier = 'Ce chantier existe déjà : choisis un autre nom.'; });
  await nouveauChantier(page);
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive refusée');
  await fiche(page).locator('[data-champ="client"]').fill('Client fictif refusé');
  await fiche(page).locator('[data-champ="code"]').fill('CH-1');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Ce chantier existe déjà : choisis un autre nom.');
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau');
  await expect(fiche(page).locator('[data-champ="nom"]')).toHaveValue('Maison fictive refusée');
  await expect(fiche(page).locator('[data-champ="client"]')).toHaveValue('Client fictif refusé');
  await expect(fiche(page).locator('[data-champ="code"]')).toHaveValue('CH-1');
  await expect(fiche(page).locator('[data-action="enregistrer-fiche"]')).toBeEnabled();
  await capturer(page, info, 'PC4-refus-formulaire-garde');
  await page.evaluate(() => { window.__faux.refusChantier = null; });
  await fiche(page).locator('[data-champ="code"]').fill('');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Maison fictive refusée');
});

test('PC5 cas vide : aucun chantier, la liste invite à utiliser « + Chantier »', async ({ page }, info) => {
  await ouvrirAppli(page, { chantiers: [] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await ongletVolet(page, 1).click();
  await expect(volet(page).locator('[data-etat="vide"]')).toHaveText('Aucun chantier pour l’instant. Ajoute le premier avec le bouton « + Chantier ».');
  await expect(volet(page).locator('[data-action="nouveau-chantier"]')).toBeVisible();
  await capturer(page, info, 'PC5-cas-vide-chantiers');
});

// Corrections de la relecture Fable de la PR 778 : PC6 pas de second envoi pendant la relecture ; PC3 bis réponse sans `chantier_id` ; PC7 volet fermé puis rouvert pendant l'envoi ;
// PC8 relecture en échec après la création.
test('PC6 pendant la relecture qui suit la création, le formulaire reste grisé et rempli : aucun second chantier possible', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive unique');
  await retenir(page, 'chantiers', { chemin: '/rest/v1/chantiers' });
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await gestesPorte(page)).length).toBe(1);
  await page.waitForTimeout(300); // la relecture est partie et attend
  const enregistrer = fiche(page).locator('[data-action="enregistrer-fiche"]');
  await expect(enregistrer).toBeDisabled(); // fiche.js grise les boutons pendant l'envoi (le libellé reste « Enregistrer » : la fiche n'est pas redessinée)
  await expect(fiche(page).locator('[data-action="annuler-fiche"]')).toBeDisabled();
  await expect(fiche(page).locator('[data-champ="nom"]')).toHaveValue('Maison fictive unique'); // le formulaire n'est pas refait vide
  await expect(fiche(page).locator('[data-champ="nom"]')).toBeDisabled();
  await capturer(page, info, 'PC6-envoi-pendant-relecture');
  await enregistrer.click({ force: true }); // un clic de plus ne fait rien
  await lacher(page, 'chantiers');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Maison fictive unique');
  expect((await gestesPorte(page)).filter((c) => c.action === 'creer_chantier')).toHaveLength(1);
});

test('PC3 bis réponse sans `chantier_id` : la fiche est retrouvée par le nom exact dans la liste relue', async ({ page }) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await page.evaluate(() => { window.__faux.sansIdChantier = true; });
  await nouveauChantier(page);
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive sans identifiant');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Maison fictive sans identifiant');
});

test('PC7 volet fermé puis rouvert pendant l\'envoi : la fin de l\'envoi n\'écrase pas la nouvelle saisie', async ({ page }) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive première');
  await retenir(page, 'creation', { chemin: '/actions' });
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await gestesPorte(page)).length).toBe(1);
  await volet(page).locator('[data-action="fermer-volet"]').click();
  await ouvrirVolet(page);
  await nouveauChantier(page);
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive seconde');
  await lacher(page, 'creation');
  await expect(page.locator('.toast').filter({ hasText: 'Maison fictive première' })).toBeVisible(); // l'envoi est allé au bout
  await page.waitForTimeout(300);
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau'); // la nouvelle saisie est toujours là
  await expect(fiche(page).locator('[data-champ="nom"]')).toHaveValue('Maison fictive seconde');
  await expect(fiche(page).locator('[data-action="enregistrer-fiche"]')).toBeEnabled();
});

test('PC8 relecture en échec après la création : retour à la liste gardée, avec « Chantier créé » et « Réessayer » (jamais « fiche introuvable »)', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await nouveauChantier(page);
  await page.evaluate(() => { window.__faux.chantiersEnPanne = true; });
  await fiche(page).locator('[data-champ="nom"]').fill('Maison fictive en panne');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'liste');
  await expect(page.locator('.toast').filter({ hasText: 'Chantier créé' })).toBeVisible();
  await expect(volet(page).locator('[data-role="liste-perimee"]')).toContainText('La liste n’a pas pu être relue');
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline'); // les anciennes lignes sont gardées
  await expect(volet(page).getByText('Cette fiche est introuvable')).toHaveCount(0);
  await capturer(page, info, 'PC8-relecture-en-echec');
  await page.evaluate(() => { window.__faux.chantiersEnPanne = false; });
  await volet(page).locator('[data-role="liste-perimee"] [data-action="reessayer"]').click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Maison fictive en panne');
  await expect(volet(page).locator('[data-role="liste-perimee"]')).toHaveCount(0);
});

// Texte long (règle commune du 27/11/2026, docs/consignes-ui.md « Texte long : liste et fiche ») : T1 dans les listes du volet, 2 lignes au plus puis « … », texte entier au survol ;
// T2 au clic, la fiche montre le texte entier, jamais coupé. Données fictives aux noms très longs.
const LONG_FO = 'Société fictive des matériaux de construction et de la quincaillerie générale du plateau de Valmoran et des communes voisines';
const LONG_CH = 'Rénovation complète fictive de la grande maison de maître avec extension, piscine, pool house et aménagement paysager du parc';
const LONG_CLIENT = 'Client fictif au nom particulièrement long pour vérifier le retour à la ligne du détail, puis sa coupe après deux lignes, même sur un grand écran d’ordinateur';
const LONG_AR = 'Ciment fictif gris haute résistance pour fondations, dalles, chapes et maçonnerie courante, sac de trente-cinq kilogrammes';
const optionsLongues = () => ({
  fournisseurs: [{ ...FOURNISSEURS[0], nom: LONG_FO }],
  chantiers: [{ ...CHANTIERS[0], nom: LONG_CH, client: LONG_CLIENT, adresse: `${'12 chemin fictif des essais, lieu-dit très long, '.repeat(2)}75000 Valmoran` }],
  articles: [{ ...ARTICLES[0], designation: LONG_AR, reference: 'REF-FICTIVE-TRES-LONGUE-0123456789-ABCDEFGHIJ' }],
});
/** Pour chaque élément : nombre de lignes affichées (hauteur / hauteur d'une ligne), coupé ou non, et texte. */
const lignesDe = (loc) => loc.evaluateAll((els) => els.map((e) => { const s = getComputedStyle(e); const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
  return { lignes: Math.round(e.getBoundingClientRect().height / lh), coupe: e.scrollHeight > e.clientHeight + 1, texte: e.textContent }; }));

test('T1 texte long (règle commune) : dans les listes Fournisseurs, Chantiers et Articles, le titre et le détail vont à la ligne, 2 lignes au plus puis « … », le texte entier au survol', async ({ page }, info) => {
  await ouvrirAppli(page, optionsLongues());
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  const onglets = volet(page).locator('[data-role="volet-onglets"] button');
  const cas = [[0, LONG_FO, null], [1, LONG_CH, `En cours · ${LONG_CLIENT}`], [2, LONG_AR, null]];
  for (const [rang, titre, detail] of cas) {
    await onglets.nth(rang).click();
    const bouton = volet(page).locator('[data-role="volet-liste"] button.af-ligne').first();
    await expect(bouton.locator('[data-role="ligne-titre"]')).toHaveText(titre);
    const [t] = await lignesDe(bouton.locator('[data-role="ligne-titre"]'));
    expect(t.lignes).toBe(2); // deux lignes, pas une seule
    expect(t.coupe).toBe(true); // la suite est cachée derrière « … »
    expect(await bouton.locator('[data-role="ligne-titre"]').evaluate((e) => getComputedStyle(e).webkitLineClamp)).toBe('2');
    const [d] = await lignesDe(bouton.locator('[data-role="ligne-detail"]'));
    expect(d.lignes).toBeLessThanOrEqual(2);
    expect(await bouton.locator('[data-role="ligne-detail"]').evaluate((e) => getComputedStyle(e).webkitLineClamp)).toBe('2');
    if (detail) expect(d).toMatchObject({ lignes: 2, coupe: true }); // le détail long (chantier) est coupé après 2 lignes, puis « … »
    const infobulle = await bouton.getAttribute('title');
    expect(infobulle.split('\n')[0]).toBe(titre); // le texte entier au survol
    if (detail) expect(infobulle).toContain(detail);
    if (rang === 0) await capturer(page, info, 'T1-liste-fournisseurs-texte-long');
    if (rang === 1) await capturer(page, info, 'T1-liste-chantiers-texte-long');
    if (rang === 2) await capturer(page, info, 'T1-liste-articles-texte-long');
  }
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('T2 texte long (règle commune) : au clic la fiche s\'ouvre et montre le texte entier, jamais coupé (fournisseur, chantier, article) ; en modification la mise en page ne bouge pas, même avec des textes longs', async ({ page }, info) => {
  await ouvrirAppli(page, optionsLongues());
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  const onglets = volet(page).locator('[data-role="volet-onglets"] button');
  const ouvrir = async (rang) => { await onglets.nth(rang).click(); await volet(page).locator('[data-role="volet-liste"] button.af-ligne').first().click(); };
  const entiers = async (loc) => (await lignesDe(loc)).filter((x) => x.coupe || false);
  // Fournisseur : le titre et la valeur « Nom » entiers.
  await ouvrir(0);
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText(LONG_FO);
  await expect(fiche(page).locator('[data-ligne="nom"] .af-valeur')).toHaveText(LONG_FO);
  expect((await lignesDe(fiche(page).locator('[data-ligne="nom"] .af-valeur')))[0].lignes).toBeGreaterThan(1); // il va à la ligne
  expect(await entiers(fiche(page).locator('.af-valeur, dt'))).toEqual([]);
  expect(await coupes(fiche(page).locator('.af-valeur, dt'))).toEqual([]);
  await capturer(page, info, 'T2-fiche-fournisseur-texte-entier');
  // Chantier : nom, client et adresse entiers ; en modification, la ligne « Code » (courte) ne bouge pas de hauteur.
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ouvrir(1);
  await expect(fiche(page).locator('[data-ligne="nom"] .af-valeur')).toHaveText(LONG_CH);
  await expect(fiche(page).locator('[data-ligne="client"] .af-valeur')).toHaveText(LONG_CLIENT);
  expect(await entiers(fiche(page).locator('.af-valeur, dt'))).toEqual([]);
  expect(await coupes(fiche(page).locator('.af-valeur, dt'))).toEqual([]);
  await capturer(page, info, 'T2-fiche-chantier-texte-entier');
  // Positions relatives à la première ligne : sur téléphone, le volet défile quand le focus entre dans le premier champ (ce n'est pas la mise en page qui bouge).
  const relatives = async () => { const b = await boites(fiche(page).locator('.af-fiche-ligne')); return b.map((x) => ({ ...x, y: x.y - b[0].y })); };
  const lignesAvant = await relatives();
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page).locator('textarea[data-champ="nom"]')).toHaveValue(LONG_CH); // valeur longue : champ sur plusieurs lignes, texte entier
  await expect(fiche(page).locator('[data-ligne="code"] .af-valeur')).toHaveText('CH-1'); // A40 : le code reste affiché, jamais un champ
  expect(await relatives()).toEqual(lignesAvant); // la mise en page ne bouge pas, même avec des textes longs
  await capturer(page, info, 'T2-fiche-chantier-modification-texte-long');
  // Un texte collé sur plusieurs lignes est enregistré sur UNE ligne (aucun retour à la ligne n'arrive dans la base).
  await fiche(page).locator('textarea[data-champ="nom"]').fill('Nom fictif\nsur deux lignes');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect.poll(async () => (await gestesPorte(page)).find((c) => c.action === 'modifier_chantier')?.champs?.nom).toBe('Nom fictif sur deux lignes');
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  // Article : la désignation entière.
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ouvrir(2);
  await expect(fiche(page).locator('[data-ligne="designation"] .af-valeur')).toHaveText(LONG_AR);
  expect(await entiers(fiche(page).locator('.af-valeur, dt'))).toEqual([]);
  await capturer(page, info, 'T2-fiche-article-texte-entier');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('T1 IBAN (essai réel du 28/11/2026) : la facture porte le nouvel IBAN déjà confirmé ; l\'alerte orange le dit (sans « nouvel ») et garde « Vérifie avant de payer »', async ({ page }, info) => {
  const ilYa = (jours) => new Date(Date.now() - jours * 24 * 3600 * 1000).toISOString();
  const ibans = [{ ...IBANS[0], revoque_le: ilYa(5), motif_revocation: 'Changement signalé' },
    { ...IBANS[0], id: 'ib2', iban: IBAN_NOUVEAU, facture_id: 'a1', confirme_le: ilYa(4), revoque_le: null, motif_revocation: null }];
  await ouvrirAppli(page, { ibans, retouches: { a1: { iban_normalise: IBAN_NOUVEAU } } });
  await attendreFacture(page, 'FA-2026-0412');
  const alerte = page.locator('[data-role="alerte-iban"]');
  await expect(alerte).toContainText('IBAN changé récemment : cette facture porte l’IBAN vérifié à la main le');
  await expect(alerte).toContainText('Vérifie avant de payer.');
  await expect(alerte).not.toContainText('nouvel');
  await versVerifications(page);
  await expect(page.locator('[data-controle="iban-historique"]')).toContainText('Vérifié le');
  await expect(page.locator('[data-controle="iban-historique"]')).not.toContainText('Premier IBAN');
  await capturer(page, info, 'T1-iban-coherent');
});

// Décision de Jérôme du 28/11/2026 : IBAN différent de l'IBAN vérifié = ROUGE (sans bloquer « Accepter »). PR A15-1 : « ancien IBAN » (orange) seulement quand le fournisseur
// a changé d'IBAN (retrait de type iban_change) ; mots du lexique IBAN.
const ilYaJours = (jours) => new Date(Date.now() - jours * 24 * 3600 * 1000).toISOString();
const ANCIEN_IBAN = /^Ancien IBAN : le fournisseur a changé d’IBAN le \d{2}\/\d{2}\/\d{4} ; vérifier lequel payer$/;
const IBAN_SUSPECT = 'IBAN suspect : ce n’est pas l’IBAN vérifié de ce fournisseur';
const controleHistorique = (page) => page.locator('[data-controle="iban-historique"]');

test('C1 IBAN couleurs : IBAN inconnu alors qu\'un autre IBAN est vérifié : rouge « IBAN suspect », et « Accepter » marche après le motif', async ({ page }, info) => {
  await ouvrirAppli(page, { ibans: IBANS, retouches: { a1: { iban_normalise: IBAN_NOUVEAU } } });
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await expect(controleHistorique(page)).toHaveAttribute('data-etat', 'anomalie');
  await expect(controleHistorique(page)).toContainText('Anomalie');
  await expect(controleHistorique(page)).toContainText(IBAN_SUSPECT);
  await expect(page.locator('[data-role="synthese"]')).toContainText('anomalie');
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-action="accepter"]')).toBeDisabled();
  await decision.locator('[data-champ="motif-acceptation"]').fill('IBAN vérifié par téléphone avec le fournisseur.');
  await expect(decision.locator('[data-action="accepter"]')).toBeEnabled();
  await controleHistorique(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'IBAN-C1-rouge');
});

test('C2 IBAN couleurs : la facture porte l\'ancien IBAN (le fournisseur a changé d\'IBAN), un nouveau est vérifié : orange « Ancien IBAN… Vérifie lequel payer. »', async ({ page }, info) => {
  const ibans = [{ ...IBANS[0], revoque_le: ilYaJours(5), motif_revocation: 'Changement signalé', motif_revocation_type: 'iban_change' },
    { ...IBANS[0], id: 'ib2', iban: IBAN_NOUVEAU, facture_id: 'a1', confirme_le: ilYaJours(4), revoque_le: null, motif_revocation: null }];
  await ouvrirAppli(page, { ibans, retouches: { a1: { iban_normalise: IBAN_CONFIRME } } });
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await expect(controleHistorique(page)).toHaveAttribute('data-etat', 'alerte');
  await expect(controleHistorique(page).locator('.controle-phrase')).toHaveText(ANCIEN_IBAN);
  await controleHistorique(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'IBAN-C2-orange-ancien-revoque');
});

test('C3 IBAN couleurs : la facture porte l\'IBAN d\'une facture déjà acceptée (jamais vérifié), un autre est vérifié depuis : rouge « IBAN suspect » (A15-1)', async ({ page }, info) => {
  const ibans = [{ ...IBANS[0], id: 'ib2', iban: IBAN_NOUVEAU, facture_id: 'a1', confirme_le: ilYaJours(4) }];
  await ouvrirAppli(page, { ibans, retouches: { a1: { iban_normalise: IBAN_CONFIRME }, h9: { iban_normalise: IBAN_CONFIRME } } });
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await expect(controleHistorique(page)).toHaveAttribute('data-etat', 'anomalie');
  await expect(controleHistorique(page)).toContainText(IBAN_SUSPECT);
  await controleHistorique(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'IBAN-C3-rouge-suspect');
});

// PR A15-2 : la fiche fournisseur du volet. I13 champ IBAN (masqué, pastille, cadenas, « + N autres ») et « J'ai vérifié / J'ai appelé » par la porte ;
// I16 la maison de Jérôme (base Supabase, adresse .supabase.co inventée) : webhooks confirmer_iban / revoquer_iban, corps inchangés ; « L'IBAN est faux » grisé ; pas de table des IBAN faux.
const PHRASE_IBAN = 'L\'IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J\'ai vérifié / J\'ai appelé » (L\'IBAN est exact, L\'IBAN est faux, Le fournisseur a changé d\'IBAN).';
const AVEC_NOUVEL_IBAN = { retouches: { a1: { iban_normalise: IBAN_NOUVEAU } } }; // la facture a1 porte un autre IBAN que celui vérifié : « IBAN suspect »

test('I13 fiche fournisseur : l’IBAN montré est le vérifié ; « + 1 autre » déplie ses IBAN (pastille, raison, date) ; le cadenas dit que l’IBAN ne se tape pas ici (survol, clavier) ; le SIREN garde son cadenas', async ({ page }, info) => {
  await ouvrirAppli(page, AVEC_NOUVEL_IBAN);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  const iban = fiche(page).locator('[data-ligne="iban"]');
  await expect(iban.locator('[data-role="iban-montre"]')).toHaveText('FR78 •••• 5678');
  await expect(iban.locator('.af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  const autres = iban.locator('[data-action="autres-iban"]');
  await expect(autres).toHaveText('+ 1 autre');
  await expect(autres).toHaveAttribute('aria-expanded', 'false');
  await expect(iban.locator('[data-role="ibans-fournisseur"]')).toBeHidden();
  // Le cadenas de l'IBAN : sa phrase au survol et au clavier.
  const cadenas = iban.locator('[data-role="cadenas"]');
  await expect(cadenas).toHaveAttribute('aria-label', /L'IBAN ne se tape pas ici/);
  await cadenas.hover();
  await expect(cadenas.locator('[role="tooltip"]')).toBeVisible();
  await expect(cadenas.locator('[role="tooltip"]')).toHaveText(PHRASE_IBAN);
  await capturer(page, info, 'I13-fiche-iban-cadenas');
  await page.mouse.move(0, 0);
  await cadenas.focus();
  await expect(cadenas.locator('[role="tooltip"]')).toBeVisible();
  await expect(fiche(page).locator('[data-ligne="siren"] [data-role="cadenas"]')).toHaveAttribute('aria-label', /Le SIREN d.une entreprise se remplit une fois/);
  // B-10 (A78 b) : repliée, la ligne est celle d'avant (pas de date) ; « + 1 autre » déplie l'AUTRE IBAN seulement (masqué, pastille, raison), et la date de l'IBAN montré
  // s'écrit sur la ligne de résumé : l'IBAN montré n'apparaît qu'une fois dans la fiche.
  const date = iban.locator('[data-role="date-iban-montre"]');
  await expect(date).toBeHidden();
  await capturer(page, info, 'B-10-iban-replie');
  await autres.click();
  await expect(autres).toHaveAttribute('aria-expanded', 'true');
  const liste = iban.locator('[data-role="ibans-fournisseur"]');
  await expect(liste.locator('li')).toHaveCount(1);
  const nouveau = liste.locator(`li[data-iban="${IBAN_NOUVEAU}"]`);
  await expect(nouveau).toContainText('FR48 •••• 0001');
  await expect(nouveau.locator('[data-role="pastille-iban"]')).toHaveText('IBAN suspect');
  await expect(nouveau.locator('[data-role="raison"]')).toHaveText('Ce n’est pas l’IBAN vérifié de ce fournisseur');
  await expect(nouveau.locator('[data-action="verifier-iban"]')).toHaveCount(0); // A78 (a) : plus de bouton dans les lignes
  await expect(liste.locator(`li[data-iban="${IBAN_CONFIRME}"]`)).toHaveCount(0);
  await expect(date).toBeVisible();
  await expect(date).toHaveText('vérifié le 01/06/2026');
  await expect(iban.locator('.af-iban-montre')).toHaveAttribute('data-iban', IBAN_CONFIRME);
  await expect(iban.locator('.af-iban-montre')).toHaveAttribute('data-etat', 'verifie');
  await expect(iban.getByText('FR78 •••• 5678')).toHaveCount(1); // l'IBAN montré une seule fois
  await expect(volet(page)).not.toContainText(IBAN_NOUVEAU); // jamais l'IBAN entier dans la fiche
  await expect(volet(page)).not.toContainText(/confirm|révoqu|retir/i);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I13-fiche-autres-iban');
  await capturer(page, info, 'B-10-iban-deplie');
  // A78 (a) : UN seul bouton « J'ai vérifié / J'ai appelé », en bas, pour l'IBAN à vérifier ; réponse 1 de Jérôme : « L'IBAN est faux » de l'IBAN vérifié dans le détail.
  await expect(fiche(page).locator('[data-action="verifier-iban"]')).toHaveCount(1);
  await expect(fiche(page).locator(`[data-action="verifier-iban"][data-iban="${IBAN_NOUVEAU}"]`)).toBeVisible();
  await expect(iban.locator(`[data-action="iban-faux-fiche"][data-iban="${IBAN_CONFIRME}"]`)).toBeVisible();
  // Replier cache la liste, la date et le bouton du détail.
  await autres.click();
  await expect(liste).toBeHidden();
  await expect(date).toBeHidden();
  await expect(iban.locator('[data-action="iban-faux-fiche"]')).toBeHidden();
});

test('I13 « J’ai vérifié / J’ai appelé » depuis la fiche : la fenêtre commune montre l’IBAN entier ; « L’IBAN est exact » part par la porte iban_exact (jamais un webhook) ; la fiche est relue', async ({ page }, info) => {
  await ouvrirAppli(page, AVEC_NOUVEL_IBAN);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator(`[data-action="verifier-iban"][data-iban="${IBAN_NOUVEAU}"]`).click(); // A78 (a) : le seul bouton, en bas de la fiche
  const f = fenetre(page);
  await expect(f).toContainText('J’ai vérifié / J’ai appelé');
  await expect(f.locator('[data-role="iban-complet"]')).toHaveText('FR48 1027 8000 0100 0200 0000 001');
  await expect(f.locator('[data-role="raison-iban"]')).toHaveText('Ce n’est pas l’IBAN vérifié de ce fournisseur');
  await capturer(page, info, 'I13-fenetre-depuis-fiche');
  await f.locator('[data-action="iban-exact"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('Comptable du fournisseur, numéro du site officiel');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'IBAN vérifié' })).toBeVisible();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([{ fournisseur_id: 'fo1', iban: IBAN_NOUVEAU, facture_id: 'a1', reponse: 'IBAN suspect (Ce n’est pas l’IBAN vérifié de ce fournisseur) : Comptable du fournisseur, numéro du site officiel' }]);
  expect(await gestesPorte(page)).toEqual([]);
  // Vérifié, il devient l'IBAN montré (ligne de résumé : A78 b).
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre')).toHaveAttribute('data-iban', IBAN_NOUVEAU);
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  expect((await focusDans(page)).role).toBe('fiche-titre');
});

test('I16 maison de Jérôme (base Supabase) : « L’IBAN est exact » et « Le fournisseur a changé d’IBAN » partent par les webhooks d’avant, corps inchangés ; « L’IBAN est faux » d’un IBAN jamais vérifié est grisé ; la table des IBAN faux n’est jamais demandée', async ({ page }, info) => {
  await ouvrirAppli(page, { ...AVEC_NOUVEL_IBAN, adresseBase: https('abcdefghijklmnop.supabase.co') });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator(`[data-action="verifier-iban"][data-iban="${IBAN_NOUVEAU}"]`).click(); // A78 (a) : le seul bouton, en bas de la fiche
  const f = fenetre(page);
  await expect(f.locator('[data-action="iban-faux"]')).toBeDisabled();
  await expect(f.locator('[data-role="raison-faux"]')).toHaveText('Pas encore possible avec cette base.');
  await capturer(page, info, 'I16-supabase-faux-grise');
  await f.locator('[data-action="iban-exact"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('Comptable du fournisseur');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/actions')).toEqual([{ fournisseur_id: 'fo1', iban: IBAN_NOUVEAU, facture_id: 'a1', moyen_verification: 'IBAN suspect (Ce n’est pas l’IBAN vérifié de ce fournisseur) : Comptable du fournisseur', action: 'confirmer_iban' }]);
  // « Le fournisseur a changé d'IBAN » : webhook revoquer_iban, motif préfixé.
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await fiche(page).locator('[data-action="iban-change"]').click();
  await fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const actions = await appelsVers(page, '/actions');
  expect(actions.at(-1)).toEqual({ id: actions.at(-1).id, motif: 'Le fournisseur a changé d’IBAN : signalé depuis la fiche du fournisseur.', action: 'revoquer_iban' });
  const chemins = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(chemins.filter((c) => c.startsWith('/action/'))).toEqual([]); // jamais la porte chez Supabase
  expect(chemins).not.toContain('/rest/v1/ibans_faux'); // pas de table des IBAN faux chez Supabase : jamais demandée, aucune erreur
  await expect(page.locator('[data-erreur]:visible, .toast-erreur')).toHaveCount(0); // aucun message d'erreur montré
});

// Relecture Fable PR 808 : un IBAN VÉRIFIÉ peut être déclaré faux depuis la fiche (porte et Supabase) ; l'historique suit l'état donné par etatIban.
// A78 (réponse 1 de Jérôme du 30/11/2026) : gardé, UNE fois, par le bouton « L'IBAN est faux » du détail de la ligne IBAN (plus de « J'ai vérifié / J'ai appelé »
// quand tout est vérifié : A-9) ; la fenêtre s'ouvre sur la question, « Retour » montre les deux boutons (« L'IBAN est exact » grisé).
test('I13 « L’IBAN est faux » sur l’IBAN vérifié montré de la fiche : bouton du détail, aucun « J’ai vérifié / J’ai appelé » ; « L’IBAN est exact » grisé (« Cet IBAN est déjà vérifié. ») ; la porte iban_faux ; la pastille passe à « IBAN faux »', async ({ page }, info) => {
  await ouvrirAppli(page, { ibansFaux: [] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(fiche(page).locator('[data-action="verifier-iban"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="iban-faux-fiche"]')).toHaveCount(1);
  await fiche(page).locator(`[data-action="iban-faux-fiche"][data-iban="${IBAN_CONFIRME}"]`).click();
  const f = fenetre(page);
  await expect(f.locator('[data-champ="reponse-iban"]')).toBeVisible();
  await f.locator('[data-action="retour-iban"]').click();
  await expect(f.locator('[data-action="iban-exact"]')).toBeDisabled();
  await expect(f.locator('[data-role="raison-exact"]')).toHaveText('Cet IBAN est déjà vérifié.');
  await expect(f.locator('[data-action="iban-faux"]')).toBeEnabled();
  await capturer(page, info, 'I13-verifie-faux-choix');
  await f.locator('[data-action="iban-faux"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('Le fournisseur dit que ce compte est fermé');
  await f.locator('[data-action="valider-iban-faux"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const envois = await appelsVers(page, '/action/iban_faux');
  expect(envois).toHaveLength(1);
  expect(envois[0]).toMatchObject({ fournisseur_id: 'fo1', iban: IBAN_CONFIRME, reponse: 'Le fournisseur dit que ce compte est fermé' });
  expect(await gestesPorte(page)).toEqual([]);
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN faux');
  await capturer(page, info, 'I13-verifie-devenu-faux');
});

test('I16 maison de Jérôme (Supabase) : « L’IBAN est faux » sur un IBAN vérifié part par le webhook revoquer_iban { id, motif: « IBAN faux : … » } ; la pastille passe à « IBAN faux », l’historique dit « IBAN faux depuis le »', async ({ page }, info) => {
  await ouvrirAppli(page, { adresseBase: https('abcdefghijklmnop.supabase.co') });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator(`[data-action="iban-faux-fiche"][data-iban="${IBAN_CONFIRME}"]`).click(); // A78 : le bouton du détail ; la fenêtre s'ouvre sur la question
  const f = fenetre(page);
  await f.locator('[data-champ="reponse-iban"]').fill('Compte fermé, dit le fournisseur');
  await f.locator('[data-action="valider-iban-faux"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/actions')).toEqual([{ id: 'ib1', motif: 'IBAN faux : Compte fermé, dit le fournisseur', action: 'revoquer_iban' }]);
  const chemins = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(chemins.filter((c) => c.startsWith('/action/'))).toEqual([]);
  await expect(fiche(page).locator('[data-ligne="iban"] .af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN faux');
  await expect(volet(page).locator('[data-role="historique-iban"]')).toContainText('IBAN faux depuis le');
  await expect(volet(page).locator('[data-role="alerte-iban-fiche"]')).toHaveCount(0); // un IBAN faux n'est pas un « IBAN changé »
  await capturer(page, info, 'I16-supabase-verifie-devenu-faux');
});

test('I14 historique des IBAN de la fiche : « ancien IBAN depuis le » (changement), « IBAN faux depuis le » (faux), « vérification annulée le » (autre retrait)', async ({ page }, info) => {
  const retire = (id, iban, type) => ({ ...IBANS[0], id, iban, revoque_le: '2026-07-01T08:00:00Z', motif_revocation: 'Motif d’essai', motif_revocation_type: type });
  await ouvrirAppli(page, { ibans: [IBANS[0], retire('ib2', 'FR7630006000011234567890189', 'iban_change'), retire('ib3', 'DE89370400440532013000', 'faux'), retire('ib4', 'GB29NWBK60161331926819', 'non_precise')] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  const histo = volet(page).locator('[data-role="historique-iban"] li');
  await expect(histo).toHaveCount(4);
  await expect(histo.filter({ hasText: 'FR76' })).toContainText('ancien IBAN depuis le 01/07/2026');
  await expect(histo.filter({ hasText: 'DE89' })).toContainText('IBAN faux depuis le 01/07/2026');
  await expect(histo.filter({ hasText: 'GB29' })).toContainText('vérification annulée le 01/07/2026');
  await expect(histo.filter({ hasText: 'FR78' })).toContainText('vérifié le 01/06/2026');
  await capturer(page, info, 'I14-historique-trois-cas');
});

// ─── PR A18 (migration 021) : fiche fournisseur modifiable (nom, e-mail), agences (crayon, « + Agence »), articles de référence (« + Article », renommer). ───
// V6 fiche fournisseur ; V7 agences ; V8 onglet Articles ; V9 téléphone sans défilement horizontal ; V10 base Supabase et base sans 021 ; V11 onglet Chantiers inchangé.
const SANS_SIREN = { id: 'fo2', siren: null, nom: 'Atelier sans numéro', statut: 'actif' };
const appelsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/') && !a.chemin.startsWith('/action/iban')).map((a) => ({ action: a.chemin.slice(8), corps: a.corps })));
const rechercheVolet = (page) => volet(page).locator('[data-role="volet-corps"] input, .af-volet-outils input').first();

test('V6 fiche fournisseur : « Modifier » le nom et l\'e-mail ; seul ce qui a changé part à la porte (modifier_fournisseur) ; e-mail invalide refusé avec une phrase ; sans e-mail saisi, « – ⓘ » (jamais celui d\'une facture)', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  // PR A d'Achats (A.5, D36) : sans e-mail saisi à la main, la case montre « – » + ⓘ (jamais l'adresse d'envoi d'une facture).
  await expect(fiche(page).locator('[data-ligne="email"] dd [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(fiche(page).locator('[data-ligne="email"] dd [role="tooltip"]')).toHaveText('Aucun e-mail saisi : ajoute-le à la main dans la fiche du fournisseur.');
  await capturer(page, info, 'V6-fiche-fournisseur-sans-email');
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-champ="nom"]')).toHaveValue('Point Q Matériaux');
  await expect(fiche(page).locator('[data-champ="email"]')).toHaveValue('');
  await expect(fiche(page).locator('[data-champ="iban"], [data-champ="siren"]')).toHaveCount(0); // l'IBAN et le SIREN ne se tapent jamais ici
  // Cas d'erreur : une adresse invalide est refusée, rien n'est envoyé, la saisie reste.
  await fiche(page).locator('[data-champ="email"]').fill('pas-une-adresse');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Cette adresse e-mail n’est pas valide.');
  expect(await appelsPorte(page)).toEqual([]);
  await fiche(page).locator('[data-champ="email"]').fill('compta@exemple.test');
  await capturer(page, info, 'V6-fiche-fournisseur-modification');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  await expect(fiche(page).locator('[data-ligne="email"] dd')).toHaveText('compta@exemple.test');
  expect(await appelsPorte(page)).toEqual([{ action: 'modifier_fournisseur', corps: { id: 'fo1', champs: { email: 'compta@exemple.test' } } }]); // le nom n'a pas changé : il ne part pas
  // Puis le nom seul.
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="nom"]').fill('Point Q Matériaux Sud');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux Sud');
  expect((await appelsPorte(page))[1]).toEqual({ action: 'modifier_fournisseur', corps: { id: 'fo1', champs: { nom: 'Point Q Matériaux Sud' } } });
  expect(await gestesPorte(page)).toHaveLength(0); // jamais par le webhook n8n
  await capturer(page, info, 'V6-fiche-fournisseur-enregistree');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('V7 agences : le crayon ouvre la fenêtre (SIRET rempli sous cadenas, non modifiable) ; « + Agence » contrôle le SIRET ; fournisseur sans SIREN : l\'agence s\'ajoute sans SIRET', async ({ page }, info) => {
  await ouvrirAppli(page, { fournisseurs: [...FOURNISSEURS, SANS_SIREN] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator('[data-action="modifier-agence"][data-agence="ag1"]').click();
  const f = fenetre(page);
  await expect(f.locator('[data-champ="nom-agence"]')).toHaveValue('Agence Nord');
  await expect(f.locator('[data-champ="ville-agence"]')).toHaveValue('Valmoran');
  await expect(f.locator('[data-champ="siret-agence"]')).toHaveCount(0); // SIRET rempli : il ne change plus
  await expect(f.locator('[data-role="siret-fige"]')).toContainText(SIRET_PP);
  await expect(f.locator('[data-role="siret-fige"] [data-role="cadenas"]')).toBeVisible();
  await capturer(page, info, 'V7-fenetre-modifier-agence');
  await f.locator('[data-champ="ville-agence"]').fill('Valmoran Est');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(fiche(page).locator('[data-ligne="agences"] [data-role="agences"]')).toHaveText('Agence Nord · Valmoran Est');
  expect(await appelsPorte(page)).toEqual([{ action: 'modifier_agence', corps: { id: 'ag1', champs: { ville: 'Valmoran Est' } } }]);
  // « + Agence » : SIRET mal formé refusé dans la fenêtre (rien n'est envoyé), puis ajout.
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await f.locator('[data-champ="nom-agence"]').fill('Agence Sud');
  await f.locator('[data-champ="siret-agence"]').fill('123');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le SIRET doit avoir 14 chiffres.');
  expect(await appelsPorte(page)).toHaveLength(1);
  await f.locator('[data-champ="siret-agence"]').fill('500 000 005 00016');
  await capturer(page, info, 'V7-fenetre-nouvelle-agence');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(fiche(page).locator('[data-ligne="agences"] dd')).toContainText('Agence Sud');
  expect((await appelsPorte(page))[1]).toEqual({ action: 'ajouter_agence', corps: { fournisseur_id: 'fo1', nom_agence: 'Agence Sud', siret: '50000000500016' } });
  await capturer(page, info, 'V7-fiche-deux-agences');
  // Fournisseur sans SIREN : pas de champ SIRET, la phrase le dit.
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: SANS_SIREN.nom }).click();
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await expect(f.locator('[data-champ="siret-agence"]')).toHaveCount(0);
  await expect(f.locator('[data-role="sans-siren"]')).toHaveText('Ce fournisseur n’a pas de SIREN connu : l’agence s’ajoute sans SIRET.');
  await f.getByRole('button', { name: 'Annuler' }).click();
  expect(await appelsPorte(page)).toHaveLength(2);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('V8 onglet Articles : « Articles internes » puis « Articles fournisseurs » ; « + Article » (nom déjà pris : le message, rien n\'est créé) ; la fiche créée : unité sous cadenas, le nom se modifie', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await ongletVolet(page, 2).click();
  const refs = volet(page).locator('[data-role="partie-references"]');
  await expect(refs.locator('h3')).toHaveText('Articles internes');
  await expect(refs.locator('[data-role="volet-liste-references"] button')).toHaveCount(2);
  await expect(refs).toContainText('Ciment gris 35 kg');
  await expect(volet(page).locator('[data-role="partie-articles"] h3')).toContainText('Articles fournisseurs');
  await expect(volet(page).locator('[data-role="partie-articles"] [data-role="volet-liste"]')).toContainText('Ciment fictif 35 kg');
  await capturer(page, info, 'V8-onglet-articles-deux-parties');
  // La recherche filtre les deux parties.
  await rechercheVolet(page).fill('sable');
  await expect(refs.locator('[data-role="volet-liste-references"] button')).toHaveCount(1);
  await expect(volet(page).locator('[data-role="partie-articles"] [data-etat="sans-resultat"]')).toBeVisible();
  await rechercheVolet(page).fill('');
  // « + Article » : nom déjà pris (majuscules et espaces ne comptent pas).
  await volet(page).locator('[data-action="nouvel-article"]').click();
  const f = fenetre(page);
  await f.locator('[data-champ="nom-reference"]').fill(' CIMENT  gris 35 KG ');
  await f.locator('[data-champ="unite-reference"]').fill('sac');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Ce nom est déjà pris par un autre article interne.');
  expect(await appelsPorte(page)).toEqual([]);
  await capturer(page, info, 'V8-nom-deja-pris');
  await f.locator('[data-champ="nom-reference"]').fill('Gravier fin');
  await f.locator('[data-champ="unite-reference"]').fill('t');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsPorte(page)).toEqual([{ action: 'creer_article_reference', corps: { nom: 'Gravier fin', unite_reference: 't' } }]);
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Gravier fin'); // la fiche du nouvel article s'ouvre
  await expect(fiche(page).locator('[data-ligne="unite_reference"] .af-valeur')).toHaveText('t');
  await expect(fiche(page).locator('[data-ligne="unite_reference"] [data-role="cadenas"]')).toHaveAttribute('aria-label', /L’unité de référence se choisit à la création\./);
  // Renommer : un nom pris par un autre article est refusé ; ensuite le nouveau nom part à la porte (`id`).
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page).locator('[data-champ="unite_reference"]')).toHaveCount(0);
  await fiche(page).locator('[data-champ="nom"]').fill('sable FIN');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Ce nom est déjà pris par un autre article interne.');
  await fiche(page).locator('[data-champ="nom"]').fill('Gravier roulé');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Gravier roulé');
  expect((await appelsPorte(page))[1]).toEqual({ action: 'renommer_reference', corps: { id: 'r3', nom: 'Gravier roulé' } });
  expect(await gestesPorte(page)).toHaveLength(0);
  await capturer(page, info, 'V8-fiche-article-reference');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('V9 pas de défilement horizontal : fiche fournisseur en modification et onglet Articles (deux captures, ordinateur et téléphone)', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="email"]').fill('une-adresse-tres-longue-pour-voir@exemple.test');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect(await coupes(fiche(page).locator('dt'))).toEqual([]);
  await capturer(page, info, 'V9-fiche-fournisseur-modification');
  await fiche(page).locator('[data-action="annuler-fiche"]').click();
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ongletVolet(page, 2).click();
  await expect(volet(page).locator('[data-role="volet-liste-references"]')).toContainText('Sable fin');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'V9-onglet-articles');
});

test('V10 base Supabase (maison de Jérôme) : « Modifier » grisé avec sa bulle, ni crayon ni « + Agence » ; les articles de référence passent par le webhook « actions » (corps inchangés)', async ({ page }, info) => {
  await ouvrirAppli(page, { adresseBase: https('abcdefghijklmnop.supabase.co') });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  const bloque = fiche(page).locator('[data-role="modifier-bloque"]');
  await expect(bloque.locator('[data-action="modifier-fiche"]')).toBeDisabled();
  await expect(bloque.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas encore possible avec cette base\./);
  await expect(fiche(page).locator('[data-action="modifier-agence"], [data-action="ajouter-agence"]')).toHaveCount(0);
  await capturer(page, info, 'V10-supabase-modifier-grise');
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await ongletVolet(page, 2).click();
  await expect(volet(page).locator('[data-role="volet-liste-references"]')).toContainText('Sable fin');
  await volet(page).locator('[data-action="nouvel-article"]').click();
  await fenetre(page).locator('[data-champ="nom-reference"]').fill('Gravier fin');
  await fenetre(page).locator('[data-champ="unite-reference"]').fill('t');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Gravier fin');
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await fiche(page).locator('[data-champ="nom"]').fill('Gravier roulé');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Gravier roulé');
  expect(await appelsVers(page, '/actions')).toEqual([{ action: 'creer_article_reference', nom: 'Gravier fin', unite_reference: 't' }, { action: 'renommer_reference', article_reference_id: 'r3', nom: 'Gravier roulé' }]);
  expect(await appelsPorte(page)).toEqual([]);
  await capturer(page, info, 'V10-supabase-article-reference');
});

test('V10 base sans la migration 021 (colonne e-mail absente) : la liste et la fiche se lisent sans erreur ; « Modifier » grisé avec sa bulle', async ({ page }, info) => {
  // Les deux blocs de droite se lisent (sans données) : une lecture qui échoue vraiment s'affiche désormais en erreur (rouge, role alert), ce que ce test ne cherche pas.
  await ouvrirAppli(page, { emailAbsent: true, negociation: { negociations: [], totaux: [], calculs: [], factures: [] }, surcout: { fournisseurs: [], mois: [] } });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page).locator('[data-ligne="nb"] dd')).toHaveText('3');
  await expect(fiche(page).locator('[data-role="modifier-bloque"] [data-action="modifier-fiche"]')).toBeDisabled();
  await expect(fiche(page).locator('[data-action="modifier-agence"], [data-action="ajouter-agence"]')).toHaveCount(0);
  await expect(page.locator('[role="alert"]:visible, [data-etat="erreur"], .toast')).toHaveCount(0);
  await capturer(page, info, 'V10-sans-021-modifier-grise');
});

test('V11 onglet Chantiers inchangé : même liste, même « + Chantier », même fiche (libellés), pas de partie « référence »', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await ongletVolet(page, 1).click();
  await expect(volet(page).locator('[data-role="volet-liste"]')).toContainText('Villa Orvaline');
  await expect(volet(page).locator('[data-action="nouveau-chantier"]')).toHaveText('Chantier');
  await expect(volet(page).locator('[data-action="nouvel-article"], [data-role^="partie-"]')).toHaveCount(0);
  await volet(page).locator('[data-role="volet-liste"] button', { hasText: 'Villa Orvaline' }).click();
  await expect(fiche(page).locator('dt')).toHaveText(['Nom', 'Code', 'Client', 'Adresse', 'Statut']);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/articles_reference').length)).toBe(0); // lue seulement pour l'onglet Articles
  await capturer(page, info, 'V11-fiche-chantier');
});

test('V8 bis « + Article » quand la liste n\'est pas lue (relecture Fable PR 809) : elle est relue avant l\'envoi ; illisible, rien n\'est créé ; nom pris ailleurs entre-temps : le message, jamais « ajouté »', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await page.evaluate(() => { window.__faux.referencesEnPanne = true; });
  await ouvrirVolet(page);
  await ongletVolet(page, 2).click();
  await expect(volet(page).locator('[data-etat="erreur"][data-liste="references"]')).toBeVisible();
  const f = fenetre(page);
  // 1. La liste reste illisible : rien n'est créé, la phrase le dit.
  await volet(page).locator('[data-action="nouvel-article"]').click();
  await f.locator('[data-champ="nom-reference"]').fill('Ciment gris 35 kg');
  await f.locator('[data-champ="unite-reference"]').fill('sac');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('La liste des articles internes n’a pas pu être lue : rien n’a été créé. Réessaie dans un instant.');
  expect(await appelsPorte(page)).toEqual([]);
  // 2. La liste redevient lisible : relue avant l'envoi, le nom déjà pris est refusé (et rien n'est envoyé).
  await page.evaluate(() => { window.__faux.referencesEnPanne = false; });
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Ce nom est déjà pris par un autre article interne.');
  expect(await appelsPorte(page)).toEqual([]);
  await capturer(page, info, 'V8bis-liste-relue-nom-pris');
  // 3. La liste est relue (« Réessayer »), puis un article du même nom est créé AILLEURS (unité différente) : la base rend l'existant ; relu, l'écran dit « déjà pris », pas « ajouté ».
  await f.getByRole('button', { name: 'Annuler' }).click();
  await volet(page).locator('[data-etat="erreur"][data-liste="references"] [data-action="reessayer"]').click();
  await expect(volet(page).locator('[data-role="volet-liste-references"] button')).toHaveCount(2);
  await page.evaluate(() => { window.__faux.references.push({ id: 'r-ailleurs', nom: 'Gravier fin', unite_reference: 'kg', actif: true }); });
  await volet(page).locator('[data-action="nouvel-article"]').click();
  await f.locator('[data-champ="nom-reference"]').fill('Gravier fin');
  await f.locator('[data-champ="unite-reference"]').fill('t');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Ce nom est déjà pris par un autre article interne.');
  expect(await appelsPorte(page)).toEqual([{ action: 'creer_article_reference', corps: { nom: 'Gravier fin', unite_reference: 't' } }]);
  await expect(page.locator('.toast', { hasText: 'Article interne ajouté' })).toHaveCount(0);
  await f.getByRole('button', { name: 'Annuler' }).click();
  await expect(volet(page).locator('[data-role="volet-liste-references"]')).toContainText('Gravier fin'); // la liste relue est montrée
});

// ---------------------------------------------------------------- A46 (29/11/2026) : l'adresse appartient à l'agence
test('A46-1 fiche fournisseur : plus de ligne « Adresse » (lecture et modification) ; l’adresse lue sur une facture de l’agence s’écrit sous cette agence, sinon rien', async ({ page }, info) => {
  const a1 = listeComplete().find((f) => f.id === 'a1');
  const ADRESSE = '3 rue des essais 75000 Valmoran';
  await ouvrirAppli(page, { retouches: { a1: { etablissement_id: 'ag1', extraction: { ...a1.extraction, fournisseur: { ...(a1.extraction?.fournisseur ?? {}), adresse: ADRESSE } } } } });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  expect(await fiche(page).locator('dt').allTextContents()).not.toContain('Adresse');
  await expect(fiche(page).locator('[data-ligne="adresse"]')).toHaveCount(0);
  const agence = fiche(page).locator('[data-ligne="agences"] span.af-agence[data-agence="ag1"]');
  await expect(agence).toContainText('Agence Nord · Valmoran');
  await expect(agence.locator('[data-role="adresse-agence"]')).toHaveText(ADRESSE);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A46-1-adresse-sous-agence');
  // En modification : toujours aucune ligne « Adresse ».
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-ligne="adresse"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-champ="adresse"]')).toHaveCount(0);
});

test('A46-1 sans adresse lue sur ses factures, rien ne s’écrit sous l’agence', async ({ page }) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page).locator('[data-role="adresse-agence"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-ligne="agences"] [data-role="agences"]')).toHaveText('Agence Nord · Valmoran');
});

// ---------------------------------------------------------------- A47 (29/11/2026) : fenêtre « Nouvel IBAN » courte, fiche sans phrase sur le SIREN
test('A47-1 « Le fournisseur a changé d’IBAN » : titre « Nouvel IBAN pour … ? », une seule phrase avec l’IBAN masqué, aucun champ, « Retour » et « Oui, il a changé d’IBAN »', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await fiche(page).locator('[data-action="iban-change"]').click();
  await expect(fenetre(page).getByRole('heading')).toHaveText('Nouvel IBAN pour Point Q Matériaux ?');
  await expect(fenetre(page).locator('p:visible')).toHaveText(['L’IBAN actuel (FR78 •••• 5678) ne sera plus le bon. Le nouveau sera lu sur la prochaine facture, et tu le vérifieras à ce moment-là.']);
  await expect(fenetre(page).locator('input, textarea')).toHaveCount(0);
  await expect(fenetre(page).getByRole('button', { name: 'Retour' })).toBeVisible();
  await expect(fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' })).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A47-1-fenetre-nouvel-iban');
  await fenetre(page).getByRole('button', { name: 'Retour' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/action/iban_change')).toHaveLength(0);
});

test('A47-2 bas de la fiche fournisseur : plus la phrase « Le SIREN et l’IBAN ne se modifient pas ici » (les cadenas le disent)', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page);
  await expect(fiche(page)).not.toContainText('ne se modifient pas ici');
  await expect(fiche(page).locator('[data-ligne="siren"] [data-role="cadenas"], [data-ligne="iban"] [data-role="cadenas"]')).toHaveCount(2);
  await fiche(page).locator('.af-fiche-note').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A47-2-bas-de-fiche');
});

// A48 et A49 (29/11/2026, migration 028) : créer un fournisseur avant sa première facture, puis saisir son IBAN à la main (RIB reçu à part). IBAN et SIREN d'essai inventés.
const IBAN_SAISI = 'FR7619901000010000000000113';
test('A48-A49 volet : « + Fournisseur » (annuaire, sans IBAN), puis « Saisir l’IBAN (RIB reçu à part) » : clé fausse refusée, « IBAN à vérifier » saisi à la main, vérifiable sans facture ; après « Oui, il a changé d’IBAN », le bouton revient ; un IBAN vérifié ailleurs arrive « IBAN suspect »', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await volet(page).locator('[data-action="nouveau-fournisseur"]').click();
  const nouveau = page.locator('[data-role="fenetre-fournisseur"]');
  await nouveau.locator('[data-champ="numero-fournisseur"]').fill('123456782');
  await expect(nouveau.locator('[data-champ="nom-fournisseur"]')).toHaveValue('MATERIAUX ESSAI');
  await capturer(page, info, 'A49-volet-fenetre');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(nouveau).toHaveCount(0);
  expect(await appelsVers(page, '/action/creer_fournisseur')).toEqual([{ siren: '123456782', nom: 'MATERIAUX ESSAI', verifie_au_telephone: false, ville: 'VALMORAN' }]);
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche'); // la fiche du fournisseur créé s'ouvre
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('MATERIAUX ESSAI');
  await expect(fiche(page).locator('[data-role="agences"]')).toHaveText('VALMORAN'); // sans SIRET, la ville sert de nom à l'agence : écrite une seule fois
  const saisir = fiche(page).locator('[data-action="saisir-iban"]');
  await expect(saisir).toHaveText('Saisir l’IBAN'); // 05/12/2026 (réponse 3 de Jérôme) : bouton court ; « RIB reçu à part » est dans le titre de la fenêtre (vérifié plus bas)
  await expect(saisir).toBeEnabled();
  await capturer(page, info, 'A48-fiche-sans-iban');
  // Clé fausse : refusée dans la fenêtre, rien n'est envoyé.
  await saisir.click();
  const f = fenetre(page);
  await expect(f).toContainText('Saisir l’IBAN (RIB reçu à part)');
  await f.locator('[data-champ="iban-saisi"]').fill('FR76 1990 1000 0100 0000 0000 114');
  await f.getByRole('button', { name: 'Enregistrer l’IBAN' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cet IBAN n\'est pas valide : vérifie-le chiffre par chiffre.');
  expect(await appelsVers(page, '/action/saisir_iban')).toEqual([]);
  await capturer(page, info, 'A48-cle-fausse');
  await f.locator('[data-champ="iban-saisi"]').fill('FR76 1990 1000 0100 0000 0000 113');
  await f.getByRole('button', { name: 'Enregistrer l’IBAN' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const fo = (await appelsVers(page, '/action/saisir_iban'))[0].fournisseur_id;
  expect(await appelsVers(page, '/action/saisir_iban')).toEqual([{ fournisseur_id: fo, iban: IBAN_SAISI }]);
  await expect(fiche(page).locator('[data-role="iban-montre"]')).toBeVisible();
  await expect(fiche(page).locator('.af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN à vérifier'); // jamais vérifié d'office
  await expect(fiche(page).locator('.af-iban-montre [data-role="iban-saisi"]')).toHaveText('saisi à la main');
  await expect(fiche(page).locator('[data-action="saisir-iban"]')).toHaveCount(0);
  await capturer(page, info, 'A48-iban-saisi');
  // « J'ai vérifié / J'ai appelé » : « L'IBAN est exact » sans facture.
  await fiche(page).locator(`[data-action="verifier-iban"][data-iban="${IBAN_SAISI}"]`).last().click();
  await expect(fenetre(page).locator('[data-action="iban-exact"]')).toBeEnabled();
  await fenetre(page).locator('[data-action="iban-exact"]').click();
  await fenetre(page).locator('[data-champ="reponse-iban"]').fill('Appel au numéro de son site');
  await fenetre(page).locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([{ fournisseur_id: fo, iban: IBAN_SAISI, reponse: 'Appel au numéro de son site' }]);
  await expect(fiche(page).locator('.af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  // « Oui, il a changé d'IBAN » : plus d'IBAN en cours, le bouton revient ; un IBAN déjà vérifié pour un autre fournisseur arrive « IBAN suspect ».
  await fiche(page).locator('[data-action="iban-change"]').click();
  await fenetre(page).getByRole('button', { name: 'Oui, il a changé d’IBAN' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="saisir-iban"]')).toBeVisible();
  await fiche(page).locator('[data-action="saisir-iban"]').click();
  await fenetre(page).locator('[data-champ="iban-saisi"]').fill(IBAN_CONFIRME);
  await fenetre(page).getByRole('button', { name: 'Enregistrer l’IBAN' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('IBAN suspect');
  await expect(fiche(page).locator(`[data-role="ibans-fournisseur"] li[data-iban="${IBAN_CONFIRME}"], .af-iban-montre[data-iban="${IBAN_CONFIRME}"]`).locator('[data-role="pastille-iban"]')).toHaveText('IBAN suspect');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A48-apres-changement');
  await expect(volet(page)).not.toContainText(/confirm|révoqu/i);
});

test('A49-3 volet : SIREN déjà connu refusé, « Ouvrir sa fiche » ouvre la fiche existante ; case cochée = « IBAN vérifié » dès la création', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await volet(page).locator('[data-action="nouveau-fournisseur"]').click();
  const nouveau = page.locator('[data-role="fenetre-fournisseur"]');
  await nouveau.locator('[data-champ="numero-fournisseur"]').fill(SIREN_PP);
  await nouveau.locator('[data-champ="nom-fournisseur"]').fill('Doublon Essai');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(nouveau.locator('[data-erreur="fenetre"]')).toContainText('Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.');
  await capturer(page, info, 'A49-volet-doublon');
  await nouveau.locator('[data-action="ouvrir-fiche-existante"]').click();
  await expect(nouveau).toHaveCount(0);
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await volet(page).locator('[data-action="nouveau-fournisseur"]').click();
  await nouveau.locator('[data-champ="numero-fournisseur"]').fill('123456782');
  await expect(nouveau.locator('[data-champ="nom-fournisseur"]')).toHaveValue('MATERIAUX ESSAI');
  await nouveau.locator('[data-champ="iban-fournisseur"]').fill(IBAN_SAISI);
  await nouveau.locator('[data-champ="verifie-telephone"]').check();
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(nouveau).toHaveCount(0);
  expect((await appelsVers(page, '/action/creer_fournisseur')).at(-1)).toEqual({ siren: '123456782', nom: 'MATERIAUX ESSAI', verifie_au_telephone: true, ville: 'VALMORAN', iban: IBAN_SAISI });
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('MATERIAUX ESSAI');
  await expect(fiche(page).locator('.af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(volet(page).locator('[data-role="historique-iban"] li')).toHaveCount(1); // la vérification faite à la création est tracée
  await capturer(page, info, 'A49-volet-verifie');
});

test('A48-A49 maison de Jérôme (base Supabase) : « Saisir l’IBAN » grisé avec sa raison dessous ; « + Fournisseur » garde le formulaire d’avant ; rien ne part par la porte', async ({ page }, info) => {
  await ouvrirAppli(page, { adresseBase: https('abcdefghijklmnop.supabase.co'), fournisseurs: [...FOURNISSEURS, { id: 'fo2', siren: '222222226', nom: 'Bois Essai', statut: 'actif' }] });
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirFicheFournisseur(page, 'Bois Essai');
  await expect(fiche(page).locator('[data-action="saisir-iban"]')).toBeDisabled();
  await expect(fiche(page).locator('[data-role="raison-saisir"]')).toHaveText('Pas encore possible avec cette base.');
  await capturer(page, info, 'A48-supabase-grise');
  await volet(page).locator('[data-action="retour-liste-volet"]').click();
  await volet(page).locator('[data-action="nouveau-fournisseur"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau'); // le formulaire d'avant (webhook de n8n)
  await expect(page.locator('[data-role="fenetre-fournisseur"]')).toHaveCount(0);
  const chemins = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(chemins.filter((c) => c.startsWith('/action/'))).toEqual([]);
  expect(chemins).not.toContain('/rest/v1/ibans_saisis');
});

// Relecture Fable PR 831 (règle « ne rien perdre ») : le formulaire d'avant reste ouvert depuis la nouvelle fenêtre, pour un fournisseur sans SIREN ou une agence au nom libre.
test('A49-6 volet : « Fournisseur sans SIREN (étranger, particulier) » ouvre le formulaire d’avant ; un fournisseur sans SIREN, avec un nom d’agence libre, se crée encore', async ({ page }, info) => {
  await ouvrirAppli(page);
  await attendreFacture(page, 'FA-2026-0412');
  await ouvrirVolet(page);
  await volet(page).locator('[data-action="nouveau-fournisseur"]').click();
  const nouveau = page.locator('[data-role="fenetre-fournisseur"]');
  await expect(nouveau.locator('[data-action="sans-siren"]')).toHaveText('Fournisseur sans SIREN (étranger, particulier)');
  await capturer(page, info, 'A49-6-lien-sans-siren');
  await nouveau.locator('[data-action="sans-siren"]').click();
  await expect(nouveau).toHaveCount(0);
  await expect(volet(page)).toHaveAttribute('data-vue', 'nouveau');
  await fiche(page).locator('[data-champ="nom_fournisseur"]').fill('Atelier Étranger Essai');
  await fiche(page).locator('[data-champ="nom_agence"]').fill('Dépôt du Port');
  await fiche(page).locator('[data-champ="ville"]').fill('Valmoran');
  await capturer(page, info, 'A49-6-formulaire-avant');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(volet(page)).toHaveAttribute('data-vue', 'fiche');
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Atelier Étranger Essai');
  const gestes = await gestesPorte(page);
  expect(gestes.at(-1)).toMatchObject({ nom_fournisseur: 'Atelier Étranger Essai', nom_agence: 'Dépôt du Port', ville: 'Valmoran', action: 'creer_agence' });
  expect(gestes.at(-1).siren ?? null).toBeNull();
  expect(await appelsVers(page, '/action/creer_fournisseur')).toEqual([]);
});

// PR A41 (29/11/2026) : le fournisseur de test (« d'essai » avant A64). L'étiquette se voit sur la facture (pile) et dans le volet (liste et fiche) ; la case se montre au compte de Jérôme
// (titulaire des parcours) et passe par la porte `modifier_fournisseur` (le serveur et la base la réservent aussi à Jérôme : tests/base-porte-action.test.js, outils/base).
// A64 (30/11/2026) : un seul mot, « test » : l'étiquette [TEST] orange (la même que les fiches du mode test), la case « Fournisseur de test » ; ses factures sont des factures de test.
// Ici la base n'a pas la vue v_factures_test : l'écran retombe sur le fournisseur de test (affichage seulement) ; la règle de la base est vérifiée par outils/base/tests/38.
test('A41-2 A64-2 fournisseur de test : étiquette [TEST] sur la facture (Examiner) et dans le volet, case cochée dans la fiche ; la décocher passe par la porte et retire l’étiquette', async ({ page }, info) => {
  await ouvrirAppli(page, { fournisseurs: [{ ...FOURNISSEURS[0], essai: true }] });
  await attendreFacture(page, 'FA-2026-0412');
  const essaiFacture = page.locator('[data-champ="fournisseur"] [data-badge="test"]');
  await expect(essaiFacture).toHaveCount(1);
  await expect(essaiFacture).toHaveText('[TEST]');
  await expect(page.locator('main')).not.toContainText('ESSAI');
  await capturer(page, info, 'A64-2-examiner-facture-de-test');
  await ouvrirFicheFournisseur(page);
  await expect(volet(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await expect(volet(page).locator('.ff-titre [data-badge="test"]')).toHaveCount(1); // l'étiquette sous le titre de la fiche
  // 07/12/2026 : et chacune de ses factures, dans le bloc « Factures de ce fournisseur », porte la sienne.
  const lignesFactures = volet(page).locator('section[data-role="factures-fournisseur"] tr[data-facture]');
  await expect(lignesFactures).toHaveCount(3);
  await expect(lignesFactures.locator('[data-badge="test"]')).toHaveCount(3);
  // 05/12/2026 (réponse 5 de Jérôme) : la case « Fournisseur de test » est dans le menu « … » de la fiche (entrée à cocher), plus dans le corps de la fiche.
  await expect(volet(page).locator('.ff-grille [data-role="case-essai"]')).toHaveCount(0);
  await volet(page).locator('[data-action="menu-fiche"]').click();
  const caseEssai = page.getByRole('menuitemcheckbox', { name: 'Fournisseur de test' });
  await expect(caseEssai).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.menu-pop')).toContainText('Fournisseur fictif, pour les tests');
  await expect(volet(page)).not.toContainText(/\bessais?\b|ESSAI|d’essai/);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'a41-fournisseur-essai');
  await caseEssai.click();
  await expect.poll(() => appelsVers(page, '/action/modifier_fournisseur')).toEqual([{ id: 'fo1', champs: { essai: false } }]);
  await expect(volet(page).locator('[data-badge="test"]')).toHaveCount(0);
  await volet(page).locator('[data-action="menu-fiche"]').click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Fournisseur de test' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await capturer(page, info, 'A64-2-fournisseur-decoche');
});

// A71 (29/11/2026, migration 033) : dans le volet (fiche commune), un fournisseur créé avant sa première facture et trois IBAN saisis à la main.
// L'état vient de la base (vue v_ibans_saisis_etat) : « vu ailleurs », « déclaré faux ailleurs », « vérifié ailleurs ». IBAN et SIREN d'essai inventés (banque 199xx).
const IBAN_A71_VU = 'FR7619901000010000000000113';
const IBAN_A71_FAUX = 'FR7619902000020000000000203';
const IBAN_A71_AILLEURS = 'FR7619903000030000000000390';
const OPTIONS_A71 = {
  fournisseurs: [...FOURNISSEURS, { id: 'fo71', siren: '123456782', nom: 'Négoce Essai A71', statut: 'a_verifier' }],
  ibans: [...IBANS, { id: 'ib71', fournisseur_id: 'fo-titulaire', siren: '900000071', iban: IBAN_A71_AILLEURS, facture_id: null, moyen_verification: 'Appel au numéro connu', confirme_par: 'test@exemple.example', confirme_le: '2026-11-20T08:00:00Z', revoque_le: null, motif_revocation: null }],
  ibansSaisis: [
    { id: 's71-vu', fournisseur_id: 'fo71', siren: '123456782', iban: IBAN_A71_VU, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z' },
    { id: 's71-faux', fournisseur_id: 'fo71', siren: '123456782', iban: IBAN_A71_FAUX, origine: 'fiche', saisi_le: '2026-11-29T08:10:00Z' },
    { id: 's71-ail', fournisseur_id: 'fo71', siren: '123456782', iban: IBAN_A71_AILLEURS, origine: 'creation', saisi_le: '2026-11-29T08:20:00Z' },
  ],
  etatsSaisis: [{ id: 's71-vu', etat: 'suspect', code: 'vu_ailleurs' }, { id: 's71-faux', etat: 'suspect', code: 'faux_ailleurs' }, { id: 's71-ail', etat: 'suspect', code: 'verifie_ailleurs' }],
};
// A78 (b) : l'IBAN montré est sur la ligne de résumé (`.af-iban-montre`), les AUTRES dans la liste dépliée.
const ibanDeFiche = (page, iban) => fiche(page).locator(`[data-role="ibans-fournisseur"] li[data-iban="${iban}"], .af-iban-montre[data-iban="${iban}"]`);
// A78 (a) : un seul bouton « J'ai vérifié / J'ai appelé », en bas, pour l'IBAN le plus à risque : on vérifie qu'il vise bien `iban`, puis on clique.
async function verifierIbanDeListe(page, iban) {
  const bouton = fiche(page).locator('[data-action="verifier-iban"]');
  await expect(bouton).toHaveCount(1);
  await expect(bouton).toHaveAttribute('data-iban', iban);
  await bouton.click();
}
// A78 : le même jeu, mais l'IBAN « déclaré faux ailleurs » est le plus récent (donc le plus à risque, visé par le bouton du bas).
const OPTIONS_A71_FAUX_DABORD = { ...OPTIONS_A71, ibansSaisis: OPTIONS_A71.ibansSaisis.map((x) => (x.id === 's71-faux' ? { ...x, saisi_le: '2026-11-29T08:30:00Z' } : x)) };

test('A71-2 volet : les IBAN saisis « suspects » pour la base sont montrés « IBAN suspect » avec leur raison (lue dans la base, aucune facture d’un autre fournisseur lue)', async ({ page }, info) => {
  await ouvrirAppli(page, OPTIONS_A71);
  await ouvrirFicheFournisseur(page, 'Négoce Essai A71');
  for (const iban of [IBAN_A71_VU, IBAN_A71_FAUX, IBAN_A71_AILLEURS]) await expect(ibanDeFiche(page, iban).locator('[data-role="pastille-iban"]')).toHaveText('IBAN suspect');
  await expect(ibanDeFiche(page, IBAN_A71_VU)).toContainText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  await expect(ibanDeFiche(page, IBAN_A71_FAUX)).toContainText('Cet IBAN a été déclaré faux pour un autre fournisseur');
  expect((await appelsVers(page, '/rest/v1/v_ibans_saisis_etat')).length).toBeGreaterThan(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A71-2-volet-suspects-de-la-base');
});

test('A71-1 volet : déclaré faux pour un autre fournisseur, sans facture : l’avertissement d’abord, puis la porte iban_exact avec malgre_alerte et raisons_alerte ["faux_ailleurs"]', async ({ page }, info) => {
  await ouvrirAppli(page, OPTIONS_A71_FAUX_DABORD);
  await ouvrirFicheFournisseur(page, 'Négoce Essai A71');
  await verifierIbanDeListe(page, IBAN_A71_FAUX);
  const f = fenetre(page);
  await expect(f.locator('[data-action="iban-exact"]')).toBeEnabled();
  await f.locator('[data-action="iban-exact"]').click();
  await expect(f.locator('[data-role="avertissement-iban"]')).toHaveText('Cet IBAN a été déclaré faux pour un autre fournisseur : as-tu appelé le fournisseur pour en être sûr ?');
  await capturer(page, info, 'A71-1-avertissement-faux-ailleurs');
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([]);
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('M. Martin, au numéro de l’annuaire');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([{ fournisseur_id: 'fo71', iban: IBAN_A71_FAUX,
    reponse: 'IBAN suspect (Cet IBAN a été déclaré faux pour un autre fournisseur) : M. Martin, au numéro de l’annuaire', malgre_alerte: true, raisons_alerte: ['faux_ailleurs'] }]);
});

test('A71-3 volet : déjà vérifié pour un autre fournisseur, sans facture : « L’IBAN est exact » grisé avec la phrase en français', async ({ page }, info) => {
  await ouvrirAppli(page, OPTIONS_A71);
  await ouvrirFicheFournisseur(page, 'Négoce Essai A71');
  await verifierIbanDeListe(page, IBAN_A71_AILLEURS);
  const f = fenetre(page);
  await expect(f.locator('[data-action="iban-exact"]')).toBeDisabled();
  await expect(f.locator('[data-role="raison-exact"]')).toHaveText('Cet IBAN est déjà vérifié pour un autre fournisseur, et aucune facture de ce fournisseur ne le porte : il ne peut pas être vérifié ici. Appelle le fournisseur sur un numéro que tu connais déjà ; l’IBAN se vérifiera depuis une facture de ce fournisseur qui le porte.');
  await expect(f).not.toContainText(/iban_deja_confirme_ailleurs|Annuler »/);
  await capturer(page, info, 'A71-3-volet-ailleurs-sans-facture');
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([]);
});

test('A71-3 bis volet : un refus de la porte sur « L’IBAN est exact » est dit en français dans la fenêtre, jamais son code', async ({ page }) => {
  // Un autre IBAN (déclaré faux ailleurs, le plus à risque ici) refusé par la porte : la fenêtre dit sa phrase, jamais le code.
  await ouvrirAppli(page, OPTIONS_A71_FAUX_DABORD);
  await ouvrirFicheFournisseur(page, 'Négoce Essai A71');
  await page.evaluate(() => { window.__faux.refusIbanExact = { code: 'iban_deja_confirme_ailleurs', message: 'Cet IBAN est déjà vérifié pour un autre fournisseur, et aucune facture de ce fournisseur ne le porte : il ne peut pas être vérifié ici. Appelle le fournisseur sur un numéro que tu connais déjà ; l’IBAN se vérifiera depuis une facture de ce fournisseur qui le porte.' }; });
  await verifierIbanDeListe(page, IBAN_A71_FAUX);
  await fenetre(page).locator('[data-action="iban-exact"]').click();
  await fenetre(page).locator('[data-action="accepter-avertissement-iban"]').click();
  await fenetre(page).locator('[data-champ="reponse-iban"]').fill('M. Martin, au numéro de l’annuaire');
  await fenetre(page).locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toContainText('aucune facture de ce fournisseur ne le porte');
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).not.toContainText('iban_deja_confirme_ailleurs');
});

// ---- A78 (037) : un IBAN vu SEULEMENT sur une facture refusée de ce fournisseur (données inventées). « L'IBAN est exact » est possible avec l'avertissement A78,
// la porte reçoit raisons_alerte ["facture_refusee"] SANS facture_id (la base choisit la facture refusée). Décision de Jérôme du 30/11 : déjà vérifié pour un autre
// fournisseur → cliquable avec une SECONDE confirmation qui nomme les deux fournisseurs.
const IBAN_A78 = 'FR4219907000070000000000780';
const SIREN_A78 = '111111118';
const AVERTISSEMENT_A78 = 'Cet IBAN vient seulement d’une facture refusée. Tu l’as vérifié par téléphone auprès du fournisseur ?';
function optionsA78({ verifieAilleurs = false } = {}) {
  const lignes = lignesTable();
  const modele = lignes.find((f) => f.id === 'h2');
  const refusee = { ...modele, id: 'r78', fournisseur: 'Négoce Essai A78', fournisseur_siren: SIREN_A78, numero: 'NE-78', numero_normalise: 'NE78', iban_normalise: IBAN_A78,
    extraction: { ...modele.extraction, iban: IBAN_A78, numero: 'NE-78' }, archivee_le: null, motif_refus: 'Montant à revoir.' };
  return {
    factures: [...lignes, refusee],
    fournisseurs: [...FOURNISSEURS, { id: 'fo78', siren: SIREN_A78, nom: 'Négoce Essai A78', statut: 'a_verifier' }],
    ibans: verifieAilleurs ? [...IBANS, { id: 'ib78', fournisseur_id: 'fo1', siren: SIREN_PP, iban: IBAN_A78, facture_id: null, moyen_verification: 'Appel au numéro connu', confirme_par: 'test@exemple.example', confirme_le: '2026-11-20T08:00:00Z', revoque_le: null, motif_revocation: null }] : IBANS,
  };
}

test('A78-7 volet : IBAN vu seulement sur une facture refusée : le bouton du bas, « L’IBAN est exact » possible avec l’avertissement A78 ; Annuler n’envoie rien ; Confirmer → la porte iban_exact avec raisons_alerte ["facture_refusee"], sans facture', async ({ page }, info) => {
  await ouvrirAppli(page, optionsA78());
  await ouvrirFicheFournisseur(page, 'Négoce Essai A78');
  const bouton = fiche(page).locator('[data-action="verifier-iban"]');
  await expect(bouton).toHaveCount(1);
  await expect(bouton).toHaveAttribute('data-iban', IBAN_A78);
  await bouton.click();
  const f = fenetre(page);
  await expect(f.locator('[data-action="iban-exact"]')).toBeEnabled();
  await f.locator('[data-action="iban-exact"]').click();
  await expect(f.locator('[data-role="avertissement-iban"]')).toContainText(AVERTISSEMENT_A78);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A78-7-avertissement-facture-refusee');
  // « Annuler » : retour aux deux boutons, rien n'est envoyé.
  await f.locator('[data-action="annuler-avertissement-iban"]').click();
  await expect(f.locator('[data-action="iban-exact"]')).toBeVisible();
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([]);
  // « Confirmer » : la question, puis l'envoi par la porte, sans facture_id.
  await f.locator('[data-action="iban-exact"]').click();
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('M. Martin, au numéro de l’annuaire');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const envois = await appelsVers(page, '/action/iban_exact');
  expect(envois).toHaveLength(1);
  expect(envois[0]).toMatchObject({ fournisseur_id: 'fo78', iban: IBAN_A78, malgre_alerte: true, raisons_alerte: ['facture_refusee'] });
  expect(envois[0].reponse).toContain('M. Martin, au numéro de l’annuaire');
  expect('facture_id' in envois[0]).toBe(false);
  await expect(fiche(page).locator('.af-iban-montre [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await capturer(page, info, 'A78-7-iban-verifie');
});

test('A78-7 volet, cas d’erreur : un refus de la porte est dit en français dans la fenêtre, qui reste ouverte avec la saisie', async ({ page }, info) => {
  await ouvrirAppli(page, optionsA78());
  await ouvrirFicheFournisseur(page, 'Négoce Essai A78');
  await page.evaluate(() => { window.__faux.refusIbanExact = { code: 'facture_obligatoire', message: 'Cet IBAN se vérifie depuis une facture de ce fournisseur qui le porte.' }; });
  await fiche(page).locator('[data-action="verifier-iban"]').click();
  const f = fenetre(page);
  await f.locator('[data-action="iban-exact"]').click();
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('M. Martin, au numéro de l’annuaire');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cet IBAN se vérifie depuis une facture de ce fournisseur qui le porte.');
  await expect(f.locator('[data-champ="reponse-iban"]')).toHaveValue('M. Martin, au numéro de l’annuaire');
  await expect(f).not.toContainText('facture_obligatoire');
  await capturer(page, info, 'A78-7-refus-porte');
});

test('A78-7 volet, décision de Jérôme du 30/11 : déjà vérifié pour un autre fournisseur ET vu seulement sur une facture refusée : une seconde confirmation qui nomme les deux fournisseurs, puis raisons_alerte ["verifie_ailleurs","facture_refusee"]', async ({ page }, info) => {
  await ouvrirAppli(page, optionsA78({ verifieAilleurs: true }));
  await ouvrirFicheFournisseur(page, 'Négoce Essai A78');
  await fiche(page).locator('[data-action="verifier-iban"]').click();
  const f = fenetre(page);
  await expect(f.locator('[data-action="iban-exact"]')).toBeEnabled();
  await f.locator('[data-action="iban-exact"]').click();
  await expect(f.locator('[data-role="avertissement-iban"]')).toContainText(AVERTISSEMENT_A78);
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  // La seconde confirmation, seule, avec les mêmes boutons ; rien n'est encore envoyé.
  await expect(f.locator('[data-role="avertissement-fort-iban"]')).toHaveText('Cet IBAN est déjà vérifié pour Point Q Matériaux. Tu as vérifié par téléphone que Négoce Essai A78 utilise bien ce compte ?');
  await expect(f.locator('[data-champ="reponse-iban"]')).toHaveCount(0);
  expect(await appelsVers(page, '/action/iban_exact')).toEqual([]);
  await capturer(page, info, 'A78-7-seconde-confirmation');
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('M. Martin, au numéro de l’annuaire');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const envois = await appelsVers(page, '/action/iban_exact');
  expect(envois).toHaveLength(1);
  expect(envois[0]).toMatchObject({ fournisseur_id: 'fo78', iban: IBAN_A78, malgre_alerte: true });
  expect([...envois[0].raisons_alerte].sort()).toEqual(['facture_refusee', 'verifie_ailleurs']);
  expect('facture_id' in envois[0]).toBe(false);
});

// Idée 33 (PR B) : le volet de Factures montre LE MÊME bloc « Payé en trop, mois par mois » que l'écran Fournisseurs (fiche commune), lu à part.
test('S33-B5b le volet montre le même bloc « Payé en trop, mois par mois » (graphique, totaux sur un an, ⓘ qui ne lit rien avant le clic)', async ({ page }, info) => {
  const ligne = { fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 1, nb_plus_chers_moyen: 1,
    surcout_periode: 600, surcout_an: 800, surcout_periode_moyen: 300, surcout_an_moyen: 400, periode_mois: 12, mois_couverts: 9 };
  const mois = (m, q) => ({ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', article_fournisseur_id: 'ar1', article_reference_id: 'r1', mois: m, nb_achats: 1, quantite: q, unite: 'sac', ecart_unitaire: 2, ecart_unitaire_moyen: 1, surcout_mois: q * 2, surcout_mois_moyen: q, periode_mois: 12, mois_couverts: 9 });
  await ouvrirAppli(page, { surcout: { fournisseurs: [ligne], mois: [mois('2026-08', 100), mois('2026-10', 200)] } });
  await ouvrirFicheFournisseur(page);
  const bloc = volet(page).locator('[data-role="surcout-fiche"]');
  await expect(bloc).toBeVisible();
  await expect(bloc).toContainText('Payé en trop, mois par mois');
  await expect(bloc.locator('[data-role="totaux-fournisseur"]')).toBeVisible();
  await expect(bloc.locator('[data-role="total-an-valeur"]').first()).toContainText('≈ 800 €'); // le chiffre de la colonne de l'écran Fournisseurs (même ligne de la vue)
  await expect(bloc.locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  const lecturesDetail = () => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_hausses_calcul_surcout').length);
  expect(await lecturesDetail()).toBe(0); // l'ⓘ ne lit rien avant le clic
  await capturer(page, info, 'S33-B5b-volet-bloc-surcout');
});
