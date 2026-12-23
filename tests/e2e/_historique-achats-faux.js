// Faux réseau de l'écran « Historique » des Achats (H2, 18/12/2026) pour les essais dans le navigateur : la porte `historique_achats` et les deux gestes de « Défaire » (`annuler_rejet_facture`,
// `revenir_valeur_lue`), posés par le crochet de test `window.__accesBase` (émulateurs seulement). La réponse est CALCULÉE ICI, dans Node (page.exposeFunction), par la VRAIE fonction du serveur
// (construireHistoriqueAchats) à partir de lignes de journal inventées : l'écran reçoit exactement ce que le serveur rend. Le tri, le curseur et les bornes du jour rejouent ceux du SQL ;
// « Défaire » rejoue la règle de la base (un rejet se défait s'il est la dernière décision ; annuler le rejet d'une facture dont l'agence était choisie écrit DEUX décisions à la suite).
// Dates au jour RÉEL du test (heure de Paris). Aucune vraie base, aucune vraie identité. Données inventées (« Fournisseur A », 100 / 250 €).
import { ecrireDocument } from './outils.js';
import { construireHistoriqueAchats } from '../../functions/src/base/historique-achats.js';
import { quandParis, jourParis } from './_tresorerie-faux.js';

export { quandParis, jourParis };
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
export const ADRESSE = 'gestion@exemple.test';

const FORMAT_PARIS = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
/** L'instant (ms UTC) d'un « AAAA-MM-JJ HH:MM » heure de Paris. */
export function instantParis(texte) {
  const [j, h] = texte.split(' ');
  const [a, m, d] = j.split('-').map(Number);
  const [hh, mm] = h.split(':').map(Number);
  return [1, 2].map((dec) => Date.UTC(a, m - 1, d, hh, mm) - dec * 3600_000).find((t) => FORMAT_PARIS.format(new Date(t)).replace(',', '') === `${j} ${h}`);
}

/** Les factures du jeu : { id: { fournisseur, numero, montant_ttc, type_document } } ; une facture absente de la table n'est « pas retrouvée ». */
export const FACTURES = () => ({
  F1: { fournisseur: 'Fournisseur A', numero: 'FA-100', montant_ttc: '100.00', type_document: 'facture' },
  F2: { fournisseur: 'Fournisseur B', numero: 'FB-250', montant_ttc: '250.00', type_document: 'facture' },
  F3: { fournisseur: 'Fournisseur C', numero: 'FC-7', montant_ttc: '100.00', type_document: 'avoir' },
});
export const CHANTIERS = () => ({ C1: 'Chantier 1', C2: 'Chantier 2' });

let compteur = 0;
const base = (source, sur) => {
  compteur += 1;
  const rang = sur.rang ?? compteur;
  return { source, id: `${source[0]}${compteur}`, rang: String(rang), facture_id: 'F1', qui: ADRESSE, par_ou: 'ecran', instant: instantParis(sur.quand ?? quandParis(0, '09:00')), ...sur, quand: undefined };
};
/** Une décision : `decision` = accepter | refuser | rouverte | rejet_annule. */
export const decision = (sur = {}) => base('decision', { decision: 'refuser', motif: null, motif_type: null, malgre_alerte: false, original_id: null, ...sur });
/** Une correction : `genre` = correction | retour_lue | ajout_ligne ; `en_vigueur` est recalculé (la dernière du champ et de la ligne). */
export const correction = (sur = {}) => base('correction', { genre: 'correction', champ: 'montant_ttc', ligne_id: null, lot_id: null, valeur_lue: null, valeur: null, ligne_position: null, ...sur });
/** Une affectation. */
export const affectation = (sur = {}) => base('affectation', { question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ligne_position: null, reponse: 'chantier', chantier_id: null, categorie: null, parts: null, origine: 'personne', ...sur });

/** 143 : un changement d'agence d'une facture validée (journal général) : `valeur_lue` = l'ancienne agence, `valeur` = la nouvelle (libellés). */
export const changementAgence = (sur = {}) => base('agence', { champ: 'agence', valeur_lue: null, valeur: null, ...sur });

/** 142 (Acquitter 2) : un geste sur un point des contrôles : `geste` = acquitter | annuler. */
export const acquittement = (sur = {}) => base('acquittement', { geste: 'acquitter', controle: 'lignes', etat_constate: 'alerte', constat: 'Somme des lignes ≠ total HT (écart 2,00 €)', raison: null, ...sur });

/**
 * Le moteur : `traiter(nom, corps)` → { statut, corps }. `journal` : les lignes ci-dessus (n'importe quel ordre). Options : `factures`, `chantiers`, `refusDefaire` ({ statut, code, message }),
 * `agenceChoisie` (ids de factures dont l'annulation du rejet réécrit « Agence choisie »).
 */
export function moteurAchats(journalDepart, { factures = FACTURES(), chantiers = CHANTIERS(), refusDefaire = null, agenceChoisie = [] } = {}) {
  const journal = journalDepart.map((x) => ({ ...x }));
  const FR = (x) => FORMAT_PARIS.format(new Date(x.instant)).replace(',', '');
  const jourDe = (x) => FR(x).slice(0, 10);
  const us = (x) => String(x.instant * 1000);
  const cleDe = (x) => `${x.source}:${x.id}`;
  const enVigueur = () => {
    const dernier = new Map();
    for (const x of journal.filter((y) => y.source === 'correction' && y.genre !== 'ajout_ligne').sort((a, b) => Number(BigInt(a.rang) - BigInt(b.rang)))) dernier.set(`${x.facture_id}|${x.champ}|${x.ligne_id ?? ''}`, x.id);
    return (x) => x.genre !== 'ajout_ligne' && dernier.get(`${x.facture_id}|${x.champ}|${x.ligne_id ?? ''}`) === x.id;
  };
  const brute = (x) => {
    const f = factures[x.facture_id] ?? {};
    const orig = x.original_id ? factures[x.original_id] : null;
    return {
      cle: cleDe(x), source: x.source, quand: FR(x).slice(0, 16), quand_us: us(x), rang: x.rang, facture_id: x.facture_id, qui: x.qui, par_ou: x.par_ou,
      action: x.source === 'decision' ? x.decision : x.source === 'correction' ? x.genre : x.source === 'agence' ? 'changer_agence' : x.source === 'acquittement' ? (x.geste === 'annuler' ? 'annuler_acquittement' : 'acquitter_point') : 'affecter',
      controle: x.controle ?? null, etat_constate: x.etat_constate ?? null, constat: x.constat ?? null, raison_acquittement: x.raison ?? null, // Acquitter 2 (142)
      motif_type: x.motif_type ?? null, motif: x.motif ?? null, malgre_alerte: x.malgre_alerte ?? null, original_id: x.original_id ?? null, champ: x.champ ?? null, ligne_id: x.ligne_id ?? null, lot_id: x.lot_id ?? null,
      valeur_lue: x.valeur_lue ?? null, valeur: x.valeur ?? null, question: x.question ?? null, niveau: x.niveau ?? null, bon_numero: x.bon_numero ?? null, ligne_position: x.ligne_position ?? null, reponse: x.reponse ?? null,
      chantier_id: x.chantier_id ?? null, categorie: x.categorie ?? null, parts: x.parts ?? null, origine: x.origine ?? null,
      fournisseur: f.fournisseur ?? null, numero: f.numero ?? null, montant_ttc: f.montant_ttc ?? null, type_document: f.type_document ?? null, facture_trouvee: x.facture_id in factures,
      chantier: x.chantier_id ? chantiers[x.chantier_id] ?? null : null, original_numero: orig?.numero ?? null,
    };
  };
  const ordre = (a, b) => (b.instant - a.instant) || (b.source > a.source ? 1 : b.source < a.source ? -1 : 0) || Number(BigInt(b.rang) - BigInt(a.rang));
  const ajouter = (x) => { const r = Math.max(0, ...journal.map((y) => Number(y.rang))) + 1; const n = { ...x, rang: String(r), id: `${x.source[0]}n${r}`, instant: Date.now() }; journal.push(n); return n; };
  return {
    journal,
    traiter(nom, corps) {
      if (nom === 'historique_achats') {
        const limite = corps.limite ?? 100;
        let liste = journal.filter((x) => jourDe(x) >= corps.du && jourDe(x) <= corps.au).sort(ordre);
        if (corps.avant) { const [u, s, r] = corps.avant.split('|'); const i = liste.findIndex((x) => us(x) === u && x.source === s && x.rang === r); liste = liste.slice(i + 1); }
        const page = liste.slice(0, limite + 1);
        const ids = new Set(page.slice(0, limite).map((x) => x.facture_id));
        const vig = enVigueur();
        const decisions = journal.filter((x) => x.source === 'decision' && ids.has(x.facture_id)).map((x) => ({ id: x.id, facture_id: x.facture_id, decision: x.decision, rang: x.rang }));
        const corrections = journal.filter((x) => x.source === 'correction' && ids.has(x.facture_id)).map((x) => ({ correction_id: x.id, facture_id: x.facture_id, ligne_id: x.ligne_id, champ: x.champ, genre: x.genre, en_vigueur: vig(x), lot_id: x.lot_id, rang: x.rang }));
        return { statut: 200, corps: construireHistoriqueAchats({ aujourdhui: jourParis(0), rows: page.map(brute), decisions, corrections }, { limite }) };
      }
      if (nom === 'annuler_rejet_facture') {
        if (refusDefaire) return { statut: refusDefaire.statut, corps: { code: refusDefaire.code, message: refusDefaire.message } };
        const dernieres = journal.filter((x) => x.source === 'decision' && x.facture_id === corps.facture_id).sort((a, b) => Number(BigInt(b.rang) - BigInt(a.rang)));
        if (dernieres[0]?.decision !== 'refuser') return { statut: 409, corps: { code: 'facture_non_rejetee', message: 'La facture n’est plus rejetée.' } };
        ajouter({ source: 'decision', decision: 'rejet_annule', motif: corps.phrase, facture_id: corps.facture_id, qui: ADRESSE, par_ou: 'ecran' });
        if (agenceChoisie.includes(corps.facture_id)) ajouter({ source: 'decision', decision: 'accepter', facture_id: corps.facture_id, qui: ADRESSE, par_ou: 'ecran' });
        return { statut: 200, corps: { ok: true, retour: agenceChoisie.includes(corps.facture_id) ? 'acceptee' : 'a_traiter', raison: null } };
      }
      if (nom === 'revenir_valeur_lue') {
        if (refusDefaire) return { statut: refusDefaire.statut, corps: { code: refusDefaire.code, message: refusDefaire.message } };
        const vig = enVigueur();
        const cible = journal.find((x) => x.source === 'correction' && x.facture_id === corps.facture_id && x.champ === corps.champ && (x.ligne_id ?? null) === (corps.ligne_id ?? null) && vig(x) && x.genre === 'correction');
        if (!cible) return { statut: 409, corps: { code: 'defaire_impossible', message: 'Rien à remettre : aucune correction en vigueur sur ce champ.' } };
        ajouter({ source: 'correction', genre: 'retour_lue', facture_id: cible.facture_id, champ: cible.champ, ligne_id: cible.ligne_id, ligne_position: cible.ligne_position, lot_id: null, valeur_lue: cible.valeur_lue, valeur: cible.valeur_lue, qui: ADRESSE, par_ou: 'ecran' });
        return { statut: 200, corps: { ok: true } };
      }
      return { statut: 404, corps: { code: 'introuvable', message: 'Introuvable.' } };
    },
  };
}

/**
 * À poser AVANT `connecter`. `options` : { journal (les lignes), factures, chantiers, agenceChoisie, refusDefaire, refusHistorique: { statut, code, message } (la lecture est refusée),
 * porteAbsente (404 action_inconnue), sansConnexion, enAttente (la lecture attend `window.__liberer()`), jourServeur (le jour que le serveur dit : simule un poste en avance) }.
 * `window.__lecturesAchats` : les corps des lectures ; `window.__defairesAchats` : ceux des gestes ; `window.__appels` : tout.
 */
export async function poserFauxHistoriqueAchats(page, options = {}) {
  const moteur = moteurAchats(options.journal ?? [], { factures: options.factures, chantiers: options.chantiers, refusDefaire: options.refusDefaire ?? null, agenceChoisie: options.agenceChoisie ?? [] });
  await page.exposeFunction('__fauxHistoriqueAchats', (nom, corps) => moteur.traiter(nom, corps));
  if (!options.sansConnexion) await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((opts) => {
    window.__appels = [];
    window.__lecturesAchats = [];
    window.__defairesAchats = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const pref = window.__fauxPreferences?.traiter(u, init);
      if (pref) return pref;
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname, corps });
      if (init.method === 'POST' && ['/action/historique_achats', '/action/annuler_rejet_facture', '/action/revenir_valeur_lue'].includes(u.pathname)) {
        const nom = u.pathname.slice('/action/'.length);
        if (nom === 'historique_achats') {
          window.__lecturesAchats.push(corps);
          if (opts.porteAbsente) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
          if (opts.refusHistorique && !window.__historiqueRepare) return rep({ code: opts.refusHistorique.code, message: opts.refusHistorique.message }, opts.refusHistorique.statut);
          if (opts.enAttente && !window.__enAttenteLiberee) await new Promise((suite) => { window.__liberer = () => { window.__enAttenteLiberee = true; suite(); }; });
        } else window.__defairesAchats.push({ nom, corps });
        const r = await window.__fauxHistoriqueAchats(nom, corps);
        if (nom === 'historique_achats' && opts.jourServeur && r.statut === 200) r.corps.aujourdhui = opts.jourServeur;
        return rep(r.corps, r.statut);
      }
      return rep({ code: 'introuvable', message: 'Introuvable.' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { porteAbsente: options.porteAbsente === true, refusHistorique: options.refusHistorique ?? null, enAttente: options.enAttente === true, jourServeur: options.jourServeur ?? null });
  return moteur;
}
