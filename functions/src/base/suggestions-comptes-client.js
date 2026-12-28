// Le client de la passe qui propose les COMPTES (migration 232) : UN appel = UNE désignation, et la liste des comptes proposables (numéro + phrase d'aide).
// FORMAT VÉRIFIÉ PAR L'ESSAI DU 23/12/2026, PAS PAR CE CODE : ce fichier n'a jamais parlé au vrai service. `fetch` est injecté : les tests n'appellent jamais le vrai service.
// Fichier à part : le client des lectures (lecture-factures/client-ia.js) n'est pas modifié ; seule sa liste des refus de configuration (STATUTS_REFUS) est reprise.
// CE QUI PART, et rien d'autre : la désignation de la ligne (coupée à 300 caractères), le numéro et la phrase d'aide de chaque compte proposable, la consigne, et le choix « aucun compte sûr ».
// Jamais le libellé d'un compte, le fournisseur, un montant, un code, un chantier ni un numéro de facture. La clé n'est jamais gardée ni citée dans une erreur.
import { STATUTS_REFUS } from './lecture-factures/client-ia.js';

export const URL_DECISIONS = 'https://openrouter.ai/api/v1/decisions';
/** Le modèle, à cet endroit seulement. */
export const MODELE_COMPTES = 'typesafe/jev-1.14';
/** UNE désignation par requête (essai du 23/12/2026 : les lignes voisines changent les réponses). Ne pas changer sans un nouvel essai mesuré. */
export const DESIGNATIONS_PAR_REQUETE = 1;
export const DESIGNATION_MAX = 300;
/** La consigne, neutre : aucun métier en dur. */
export const CONSIGNE_COMPTE = 'Dans quel compte comptable ranger cette ligne de facture d\'achat ?';
/** Le choix « aucun compte sûr » : sa clé, et sa phrase. */
export const CHOIX_RIEN = 'a_choisir';
export const PHRASE_RIEN = 'Aucun de ces comptes ne convient avec certitude, ou la ligne ne permet pas de le dire.';
export const DELAI_APPEL_MS = 12_000;

/**
 * Le corps d'une demande. `comptes` : [{ numero, aide_ia }] (les comptes proposables : en service ET phrase d'aide remplie ; un compte sans phrase est écarté ici aussi).
 * Rend null s'il n'y a rien à demander (désignation vide, aucun compte).
 */
export function construireDemande({ designation, comptes, modele = MODELE_COMPTES }) {
  const texte = String(designation ?? '').trim().slice(0, DESIGNATION_MAX);
  const criteres = {};
  for (const c of Array.isArray(comptes) ? comptes : []) {
    const numero = String(c?.numero ?? '').trim();
    const aide = String(c?.aide_ia ?? '').trim();
    if (numero && aide && numero !== CHOIX_RIEN) criteres[numero] = aide.slice(0, DESIGNATION_MAX);
  }
  if (!texte || Object.keys(criteres).length === 0) return null;
  criteres[CHOIX_RIEN] = PHRASE_RIEN;
  return {
    model: modele,
    provider: { zdr: true },
    state: { designation: texte },
    questions: { compte: { type: 'choice', instructions: CONSIGNE_COMPTE, criteria: criteres } },
  };
}

/**
 * Lit une réponse. Rend { issue: 'compte' | 'rien' | 'inattendue', numero, surete, cout_dollars, jetons_entree }.
 * Choix hors de la liste, sûreté absente ou hors de 0 à 1 : « inattendue » (rangée comme « rien », sûreté 0, comptée à part). Choix « a_choisir » : « rien ».
 */
export function lireReponse(json, numeros) {
  const r = json?.answers?.compte;
  const u = json?.usage ?? {};
  const cout = { cout_dollars: typeof u.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null, jetons_entree: Number.isInteger(u.input_tokens) ? u.input_tokens : null };
  const choix = typeof r?.choice === 'string' ? r.choice : null;
  const surete = typeof r?.confidence === 'number' && Number.isFinite(r.confidence) && r.confidence >= 0 && r.confidence <= 1 ? r.confidence : null;
  if (choix === null || surete === null || !(choix === CHOIX_RIEN || numeros.includes(choix))) return { issue: 'inattendue', numero: null, surete: 0, ...cout };
  if (choix === CHOIX_RIEN) return { issue: 'rien', numero: null, surete, ...cout };
  return { issue: 'compte', numero: choix, surete, ...cout };
}

/**
 * Fabrique le client. `demander({ designation, comptes, modele, delaiMs })` rend ce que rend lireReponse.
 * Lève une Error qui porte `statut` (le statut HTTP, s'il y en a un) et jamais la clé ni la désignation.
 */
export function creerClientComptes({ cle, fetchImpl = globalThis.fetch, url = URL_DECISIONS, delaiMs = DELAI_APPEL_MS }) {
  if (!cle) throw new Error('Clé du service d\'IA absente.');
  return {
    async demander({ designation, comptes, modele = MODELE_COMPTES, delaiMs: delaiAppel = delaiMs }) {
      const corps = construireDemande({ designation, comptes, modele });
      if (!corps) { const e = new Error('Demande vide.'); e.statut = 400; e.locale = true; throw e; }
      const rep = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(delaiAppel),
      });
      if (!rep.ok) { const e = new Error(`Le service d'IA a répondu ${rep.status}.`); e.statut = rep.status; throw e; }
      const j = await rep.json();
      if (j?.error) {   // un refus peut arriver dans une réponse HTTP 200 : l'erreur porte alors son statut
        const e = new Error('Le service d\'IA a rendu une erreur.');
        if (Number.isInteger(Number(j.error.code))) e.statut = Number(j.error.code);
        throw e;
      }
      return lireReponse(j, Object.keys(corps.questions.compte.criteria).filter((k) => k !== CHOIX_RIEN));
    },
  };
}

/** Un refus de configuration (clé, crédit, droit, modèle) : la passe s'arrête. Tout le reste (délai, 429, 5xx, réseau) est un échec passager : redemandé. */
export const estRefusDeConfiguration = (e) => STATUTS_REFUS.includes(e?.statut) && e?.locale !== true;
