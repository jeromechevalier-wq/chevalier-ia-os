// « Plus de validation » (PR B2 et B3, 23/12/2026 ; décisions du 22/12) : ce que les écrans Achats disent et font quand l'interrupteur `sans_validation_actif()` de l'espace (145) est
// ALLUMÉ. Interrupteur éteint, base sans 145, base Supabase ou porte plus ancienne : `allume` faux, et les écrans restent EXACTEMENT ceux d'avant (aucun mot d'ici ne s'affiche).
// Ce fichier ne sait qu'une chose : LIRE l'interrupteur ; rien, à l'écran, ne l'allume.
import { estBaseSupabase } from './base-supabase.js';
import { cleInstantane } from './instantanes.js';

const ACTION = 'comptage_interrupteur';
/** Le « oui » ou le « non » est gardé cinq minutes : une seule lecture pour toutes les fiches et les listes ouvertes à la suite. Une panne n'est jamais gardée. */
export const DUREE_MEMOIRE_MS = 5 * 60 * 1000;
let memoire = null; // { cle, quand, promesse }
/** Le serveur vient de dire autre chose (`pas_allume`) : la prochaine page relit l'interrupteur. */
export const oublierInterrupteur = () => { memoire = null; };

const absente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || ['action_inconnue', 'relation_inconnue', 'fonction_inconnue', 'action_refusee'].includes(e.codeServeur ?? e.code)));

/** { allume: bool, panne: bool }. Action absente : éteint. Lecture en échec : éteint ET `panne` (la fiche dit « – ⓘ » à la place de la phrase du comptage). Ne lève jamais. */
export async function lireInterrupteur(client, maintenant = Date.now) {
  if (!client || typeof client.action !== 'function' || client.interrupteurComptage === false || estBaseSupabase(client)) return { allume: false, panne: false };
  const cle = cleInstantane(client, 'interrupteur-comptage');
  if (memoire && cle && memoire.cle === cle && maintenant() - memoire.quand < DUREE_MEMOIRE_MS) return memoire.promesse;
  const ici = { cle, quand: maintenant(), promesse: null };
  ici.promesse = client.action(ACTION, {}).then((r) => ({ allume: r?.allume === true, panne: false }), (e) => {
    if (absente(e)) return { allume: false, panne: false };
    if (memoire === ici) memoire = null;
    console.warn('Achats : interrupteur des contrôles illisible', e?.codeServeur ?? e?.code ?? e?.message);
    return { allume: false, panne: true };
  });
  memoire = ici;
  return ici.promesse;
}

// ------------------------------------------------------------------ les mots (décision du 22/12, 8 h 16)
export const ETATS_FACTURE = Object.freeze({ a_valider: 'Contrôles à passer', acceptee: 'Contrôles passés', refusee: 'Rejetée' });
export const TEXTES_SANS_VALIDATION = Object.freeze({
  etat: 'État',
  passesLe: 'Contrôles passés le',
  comptee: 'Contrôles passés : la facture compte',
  ajoutee: 'Facture ajoutée : elle est dans la liste des factures',
  ajouteeALire: 'Facture ajoutée : elle est dans la liste des factures, sa lecture arrive dans quelques minutes',
  ajouteeTest: 'Facture de test ajoutée : elle est dans la liste des factures',
  neComptePas: (n) => `Cette facture ne compte pas encore dans les prix ni dans les budgets : ${n} point${n > 1 ? 's' : ''} à vérifier.`,
  neComptePasSansNombre: 'Cette facture ne compte pas encore dans les prix ni dans les budgets.',
  // Facture dont tout est vert mais dont l'agence est seulement PROPOSÉE : elle compte quand une personne l'enregistre (la routine qui le fera seule n'est pas codée).
  agenceAEnregistrer: 'Les contrôles sont passés : vérifie l’agence dans « La facture » et enregistre-la, et tu pourras ranger la facture.',
  agenceProposee: 'Agence proposée d’après la facture : vérifie-la, puis enregistre-la avec le crayon.',
  agenceEnAttente: 'Agence choisie, pas encore enregistrée : elle le sera dès que le dernier point sera passé (garde cette page ouverte).',
  nomDifferent: 'Le nom lu sur la facture n’est pas celui du fournisseur de cette agence. Vérifie l’agence.',
  sansAgence: 'Aucune agence retenue : choisis-la avec le crayon.',
  listesIllisibles: 'Les agences n’ont pas pu être lues : tu peux rejeter la facture, mais pas choisir son agence pour l’instant.',
  pasDeCorrection: (libelle) => `${libelle} : pas encore modifiable sur une facture qui compte.`,
  ajoutLigne: 'Ajouter une ligne : pas encore possible sur une facture qui compte.',
  sansChantier: 'Pas encore de chantier : il se choisit à l’étape « Chantiers », une fois les contrôles passés.',
  pasPasses: 'Les contrôles de cette facture ne sont pas encore passés.',
  dateInconnue: 'Impossible de savoir depuis quand cette facture compte : recharge la page.',
});

/** Le mot d'état d'une facture. */
export const motEtatFacture = (statut) => ETATS_FACTURE[statut] ?? String(statut ?? '');
/** La bulle de l'étiquette « Rejetée » : « Rejetée le 10/12/2026 par … ». Sans date connue : null (pas de bulle). */
export function bulleRejetee(f, dateFr) {
  if (f?.statut !== 'refusee' || !f.date_decision) return null;
  return `Rejetée le ${dateFr(f.date_decision)}${f.decide_par ? ` par ${f.decide_par}` : ''}`;
}
