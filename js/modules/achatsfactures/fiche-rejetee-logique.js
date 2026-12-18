// Spec 10, PR 10d (17/12/2026) : la logique pure de la fiche d'une facture REJETÉE (dessin 3 validé le 15/12/2026) et de l'étiquette d'état en tête de la fiche (C8 à C12).
// Aucune lecture ni écriture ici : les mots, le bandeau « Rejetée », les cases grisées, la fenêtre « Annuler le rejet » et son message de fin.
// Le mot d'état vient TOUJOURS de `etatAffiche` (etat-ia.js, moteur de règles R1) : une seule définition pour l'écran, l'assistant et les tests.
import { etatAffiche, expliquerEtat } from './etat-ia.js';
import { MOTIFS_REJET, PHRASE_MIN, PHRASE_MAX, TEXTES_REJET } from './rejet-logique.js';
import { prenomDe } from '../achatscommun/qui-quand.js';

// ------------------------------------------------------------------ C8 : l'étiquette d'état (À traiter · En cours · Traitée · Rejetée)
/** La couleur de chaque mot d'état (toujours écrite AVEC le mot, jamais seule) : classes communes des badges. */
export const CLASSE_ETAT = Object.freeze({ 'À traiter': 'badge-attention', 'En cours': 'badge-info', 'Traitée': 'badge-succes', 'Rejetée': 'badge-retard' });

/**
 * Le mot d'état de la facture ouverte. `f` : la facture lue (son statut fait foi : c'est lui que la page vient de lire ou que le serveur vient de confirmer) ;
 * `etatIa` : { installe, etat } lu dans `factures_etat_ia` (lireEtatIa) ; vue absente, lecture en panne ou ligne manquante : le REPLI de R1 (mot tiré du statut seul).
 * Rend { mot, classe, explication? } ; `explication` seulement quand le mot vaut « – » (statut inconnu : la bulle ⓘ dit pourquoi).
 */
export function etatDeFiche(f, etatIa = null) {
  const statut = f?.statut ?? null;
  const ligne = etatIa?.installe === true && etatIa.etat ? { ...etatIa.etat, statut } : null;
  const options = { installe: etatIa?.installe === true, statut };
  const { mot, explication } = expliquerEtat(ligne, options);
  return { mot, classe: CLASSE_ETAT[mot] ?? '', ...(explication ? { explication } : {}) };
}
/** Le mot seul (messages de fin). */
export const motEtatDeFiche = (f, etatIa = null) => etatAffiche(etatIa?.installe === true && etatIa.etat ? { ...etatIa.etat, statut: f?.statut ?? null } : null, { installe: etatIa?.installe === true, statut: f?.statut ?? null });

// ------------------------------------------------------------------ C9 : le bandeau rouge « Rejetée »
export const TEXTES_FICHE_REJETEE = Object.freeze({
  rejetee: 'Rejetée',
  original: 'Original gardé :',
  explication: 'Explication :',
  sansExplication: 'Aucune explication écrite au moment du rejet.',
  annuler: 'Annuler le rejet',
  nonModifiable: 'non modifiable',
  agence: 'Agence du fournisseur',
  chantier: 'Chantier',
  rienAAffecter: 'Facture rejetée : rien à affecter. « Annuler le rejet » la remet dans la liste.',
  agenceIllisible: 'L’agence gardée n’a pas pu être lue : recharge la page.',
  chantierIllisible: 'Le chantier gardé n’a pas pu être lu : recharge la page.',
  // C11 : la fenêtre « Annuler le rejet »
  titreAnnulation: 'Annuler le rejet',
  consigneAnnulation: 'La facture revient dans la liste : « À traiter », « En cours » ou « Traitée » selon ses cases (une facture dont l’agence était choisie peut revenir « Traitée »). Le rejet reste dans le journal.',
  pourquoi: 'Pourquoi ?',
  pourquoiAide: `(de ${PHRASE_MIN} à ${PHRASE_MAX} caractères)`,
  garder: 'Garder le rejet',
  erreurAnnulation: 'Le rejet n’a pas pu être annulé. Réessaie.',
});

const apostropheDroite = (t) => String(t ?? '').replace(/[’ʼ]/g, '\'').trim();

/**
 * Ce que dit le bandeau. `f` : la facture (statut `refusee`) ; `rejet` : sa ligne de `factures_rejets` (113), ou null (base sans 113, base d'avant, lecture en panne : on lit
 * alors la facture seule, comme un ancien refus). Un ANCIEN refus en texte libre (`motif_type` nul) n'a pas de motif : rien n'est deviné, son texte est l'explication.
 * Rend { motif: libellé | null, par, le, phrase: texte | null, original: { id, numero } | null }.
 * `par` est le NOM de la personne, jamais son adresse (18/12/2026, relecture Fable de la PR 1215) : `nomDe(adresse)` (le nom d'un membre de l'espace, s'il est connu), sinon le nom tiré de l'adresse (même outil que « validée par »).
 */
export function bandeauRejet(f, rejet = null, { nomDe = () => null } = {}) {
  const m = rejet?.motif_type ? MOTIFS_REJET.find((x) => x.code === rejet.motif_type) ?? null : null;
  const texte = String(rejet?.motif_refus ?? f?.motif_refus ?? '').trim();
  let phrase = texte || null;
  if (m) {
    // La base écrit « <Libellé> : <phrase> » ou le libellé seul (libelle_motif_rejet, migration 113 ; apostrophe droite ou courbe).
    const libelle = apostropheDroite(m.libelle);
    const t = apostropheDroite(texte);
    if (t === libelle || !t) phrase = null;
    else if (t.startsWith(`${libelle} : `)) phrase = texte.slice(libelle.length + 3).trim() || null; // même longueur : seule l'apostrophe a été comparée autrement
  }
  const original = m?.code === 'doublon' && rejet?.original_id ? { id: String(rejet.original_id), numero: String(rejet.original_numero ?? '').trim() || null } : null;
  const brut = String(rejet?.rejetee_par ?? f?.decide_par ?? '').trim();
  const par = !brut ? null : brut.includes('@') ? (String(nomDe(brut) ?? '').trim() || prenomDe(brut)) : brut;
  return { motif: m ? m.libelle : null, par, le: rejet?.rejetee_le ?? f?.date_decision ?? null, phrase, original };
}

/** La première ligne du bandeau, en morceaux : { fort: « Rejetée : Doublon » ou « Rejetée », suite: « , par <nom> le <date>. » } (`dateFr` : la mise en forme de l'écran). */
export function titreBandeauRejet(b, dateFr = (x) => String(x ?? '')) {
  const fort = b.motif ? `${TEXTES_FICHE_REJETEE.rejetee} : ${b.motif}` : TEXTES_FICHE_REJETEE.rejetee;
  const date = b.le ? dateFr(b.le) : '';
  const suite = `${b.par ? `, par ${b.par}` : ''}${date ? `${b.par ? '' : ','} le ${date}` : ''}.`;
  return { fort, suite };
}
export const texteOriginal = (original) => (original?.numero ? `facture ${original.numero}` : 'facture sans numéro');

// ------------------------------------------------------------------ C10 : les cases grisées « Agence du fournisseur » et « Chantier »
/**
 * La valeur gardée d'une case d'une facture rejetée. `id` : ce que l'identité garde (le rejet ne la touche pas) ; `nom` : son nom lu (null s'il n'a pas pu l'être).
 * Rend { texte } (valeur affichée grisée) ou { manque: raison } (« – ⓘ ») : rien de gardé → « rien à affecter » ; gardé mais illisible → on le dit (non lu n'est pas aucun).
 */
export function valeurCaseRejetee(id, nom, raisonIllisible) {
  if (id === null || id === undefined || id === '') return { manque: TEXTES_FICHE_REJETEE.rienAAffecter };
  const n = String(nom ?? '').trim();
  return n ? { texte: n } : { manque: raisonIllisible };
}

// ------------------------------------------------------------------ C11 : « Annuler le rejet »
export const phraseAnnulationValide = (p) => { const n = String(p ?? '').trim().length; return n >= PHRASE_MIN && n <= PHRASE_MAX; };

const CODES_A_RECHARGER_ANNULATION = new Set(['a_change', 'facture_non_rejetee', 'deja_traitee', 'facture_introuvable']);
/** Le message rouge de la fenêtre quand l'annulation échoue : « recharge la page » si la facture a bougé ; sinon la phrase générale, suivie de celle du serveur s'il en a une. */
export function messageErreurAnnulation(e, messageParDefaut = '') {
  if (CODES_A_RECHARGER_ANNULATION.has(e?.code) || CODES_A_RECHARGER_ANNULATION.has(e?.codeServeur)) return TEXTES_REJET.aChange;
  const serveur = e instanceof Error && typeof e.message === 'string' ? e.message.trim() : '';
  const general = TEXTES_FICHE_REJETEE.erreurAnnulation;
  return serveur && serveur !== messageParDefaut && serveur !== general ? `${general} ${serveur}` : general;
}

/** Relecture Opus du 17/12 (constat 3) : la phrase « l'agence ou le chantier d'avant n'est plus disponible » ne vaut que pour une raison d'agence ou de chantier (agence_*, chantier_*). */
export const TEXTE_ANNULATION_SANS_REPRISE = 'Rejet annulé : la facture est « À traiter » (elle n’a pas pu reprendre sa décision d’avant).';
const raisonAgenceOuChantier = (raison) => /^(agence|chantier)_/.test(String(raison));

/**
 * Le message de fin, d'après la réponse de la porte ({ retour, raison }) et le mot d'état relu : « Rejet annulé : la facture est « <état> » » ; `raison` d'agence ou de chantier
 * (agence_*, chantier_* : l'agence ou le chantier d'avant n'est plus disponible) : la phrase C11 ; `raison: 'reouverture'` (base sans la porte du rejet : ancienne réouverture) :
 * agence et chantier à choisir de nouveau ; toute autre raison (iban_faux_ailleurs_non_confirme, doublon_deja_acceptee, refus_base, remise_impossible…) : la facture est « À traiter »,
 * sans reprise de la décision d'avant.
 */
export function texteFinAnnulation(reponse, mot) {
  const raison = reponse && typeof reponse === 'object' ? reponse.raison ?? null : null;
  if (raison === 'reouverture') return TEXTES_REJET.annulationReouverture;
  if (raison) return raisonAgenceOuChantier(raison) ? TEXTES_REJET.annulationIndisponible : TEXTE_ANNULATION_SANS_REPRISE;
  return `Rejet annulé : la facture est « ${mot && mot !== '–' && mot !== 'Rejetée' ? mot : 'À traiter'} »`;
}

/** Ce que l'annulation réussie change dans la facture (A30 : la page le montre tout de suite, puis relit) : le statut d'avant le rejet, d'après `retour` de la porte. */
export function ecritRejetAnnule(reponse) {
  const acceptee = reponse?.retour === 'acceptee' && !reponse?.raison;
  if (reponse?.raison === 'reouverture') {
    return { attendu: (f) => f.statut === 'a_valider',
      corriger: (f) => ({ ...f, statut: 'a_valider', date_decision: null, decide_par: null, chantier_id: null, chantiers: null, etablissement_id: null, motif_refus: null, acceptee_malgre_alerte: false, motif_acceptation: null }) };
  }
  return { attendu: (f) => f.statut !== 'refusee',
    corriger: (f) => ({ ...f, statut: acceptee ? 'acceptee' : 'a_valider', motif_refus: null, ...(acceptee ? {} : { date_decision: null, decide_par: null }) }) };
}
