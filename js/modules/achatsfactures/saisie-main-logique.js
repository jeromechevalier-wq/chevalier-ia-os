// Facture saisie à la main, sans PDF (spec facture-sans-pdf, brief A3) : la logique pure de la fenêtre (montants, ce qui manque, corps de l'appel, message de fin). Aucun réseau.
// Les règles sont celles du serveur (functions/src/base/achats-base.js, `saisir_facture_main`) : la base revérifie tout, ici on évite seulement un appel perdu d'avance.
import { lireSaisie } from '../achatscommun/a-negocier.js';
import { euros } from './logique.js';

/** Phrases recopiées de REFUS_SAISIE_MAIN (serveur) ; verrou : tests/achatsfactures-saisie-main.test.js les compare au fichier du serveur. */
export const PHRASES_SERVEUR = Object.freeze({
  montant_invalide: 'Le montant doit être supérieur à zéro, avec au plus deux décimales.',
  montant_ht_invalide: 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales.',
  montant_ht_superieur_ttc: 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises.',
  date_obligatoire: 'La date de la facture est obligatoire.',
});
export const PHRASE_HT_CHANTIER = 'Donne le montant HT pour que la facture compte dans le chantier.';

/** Un montant tapé : { vide } | { nombre } (2 décimales au plus, sous 10 milliards) | { illisible: true }. */
export function lireMontant(texte) {
  const n = lireSaisie(texte);
  if (n === null) return { vide: true };
  // « 1.500 » tapé pour mille cinq cents se lirait 1,50 € : trois chiffres ou plus après la virgule sont refusés, même s'ils finissent par des zéros.
  if (/[.,](?:\s*\d){3}/.test(String(texte)) || !Number.isFinite(n) || Math.abs(n) >= 1e10 || Math.abs(Math.round(n * 100) - n * 100) > 1e-4) return { illisible: true };
  return { nombre: Math.round(n * 100) / 100 };
}

/** Le montant tel qu'affiché en quittant la case (« 12 000,00 € ») ; un texte illisible reste tel quel. */
export function montantAffiche(texte) {
  const m = lireMontant(texte);
  return m.nombre === undefined ? texte : euros(m.nombre);
}

export const PHRASE_CALCULE = 'calculé avec une TVA à 20 %';

/** L'autre montant, à 20 % de TVA, arrondi au centime : `source` 'ttc' rend le HT, 'ht' rend le TTC. Source vide, illisible ou pas supérieure à zéro : ''. */
export function montantCalcule(source, texte) {
  const n = lireMontant(texte).nombre;
  if (!(n > 0)) return '';
  const centimes = Math.round(n * 100);
  return euros(Math.round(source === 'ttc' ? (centimes * 5) / 6 : (centimes * 6) / 5) / 100);
}

/**
 * Après une frappe dans la case `cle` ('ttc' | 'ht') : remplit ou vide l'autre. `v` porte les textes des cases ; `etat` : { calculee: null|'ttc'|'ht', corrigees: Set }, gardé par l'appelant.
 * Une case corrigée à la main n'est plus écrasée, même vidée ; les deux cases vides, on repart de zéro. Rend la clé de la case à réafficher, ou null.
 */
export function suivreMontant(v, etat, cle) {
  const autre = cle === 'ttc' ? 'ht' : 'ttc';
  if (etat.calculee === cle) { etat.calculee = null; etat.corrigees.add(cle); }
  let change = null;
  if (etat.calculee === autre || (!v[autre].trim() && !etat.corrigees.has(autre))) {
    v[autre] = montantCalcule(cle, v[cle]);
    etat.calculee = v[autre] ? autre : null;
    change = autre;
  }
  if (!v.ttc.trim() && !v.ht.trim()) etat.corrigees.clear();
  return change;
}

/**
 * Ce que dit la saisie. `v` : { fournisseurId, date, ttc, ht, chantierId, agenceId, agenceObligatoire }.
 * Rend { erreurs: { ttc, ht }, htManquant, complet } : `erreurs` = les phrases sous les cases (null = rien à dire), `htManquant` = chantier choisi et HT vide.
 */
export function examinerSaisie(v) {
  const ttc = lireMontant(v.ttc);
  const ht = lireMontant(v.ht);
  const ttcBon = ttc.nombre > 0;
  const erreurTtc = !ttc.vide && !ttcBon ? PHRASES_SERVEUR.montant_invalide : null;
  let erreurHt = null;
  if (!ht.vide && !(ht.nombre >= 0)) erreurHt = PHRASES_SERVEUR.montant_ht_invalide;
  else if (ttcBon && ht.nombre > ttc.nombre) erreurHt = PHRASES_SERVEUR.montant_ht_superieur_ttc;
  const htManquant = !!v.chantierId && ht.vide === true;
  const complet = !!v.fournisseurId && !!v.date && ttcBon && !erreurHt && !htManquant && !(v.agenceObligatoire && !v.agenceId);
  return { erreurs: { ttc: erreurTtc, ht: erreurHt }, htManquant, complet };
}

/** Le corps de `saisir_facture_main` : les montants en nombres, les facultatives ABSENTES quand elles sont vides (le serveur refuse toute clé en plus). */
export function corpsSaisie(v) {
  const ht = lireMontant(v.ht);
  return {
    fournisseur_id: v.fournisseurId,
    date_facture: v.date,
    montant_ttc: lireMontant(v.ttc).nombre,
    ...(ht.nombre === undefined ? {} : { montant_ht: ht.nombre }),
    ...(v.chantierId ? { chantier_id: v.chantierId } : {}),
    ...(v.agenceId ? { agence_id: v.agenceId } : {}),
  };
}

/**
 * Ce qui fait de la fenêtre de saisie à la main (saisie-main.js) celle d'UNE FACTURE. Le bon de livraison a le sien (saisie-bon-logique.js) : même fenêtre, mêmes cases, rien de recopié.
 * `ordre` : les cases, dans l'ordre de la grille ; `numero` : la case « numéro » existe ; `ttcObligatoire` ; `htAvecChantier` : un chantier rend le HT obligatoire ;
 * `examiner(v)` rend { erreurs, htManquant, complet } ; `corps(v)` : le corps de l'appel ; `enregistrer(donnees, corps)` : l'écriture.
 */
export const GABARIT_FACTURE = Object.freeze({
  piece: 'facture', titre: 'Ajouter une facture fournisseur', libelleDate: 'Date de la facture', phraseDate: PHRASES_SERVEUR.date_obligatoire,
  numero: false, libelleNumero: null, ttcObligatoire: true, htAvecChantier: true,
  ordre: Object.freeze(['fournisseur', 'date', 'agence', 'ttc', 'ht', 'chantier']),
  examiner: examinerSaisie, corps: corpsSaisie, enregistrer: (donnees, corps) => donnees.saisirFactureMain(corps),
});

export const MESSAGE_ENREGISTREE = 'Facture enregistrée.';
export const MESSAGE_COMPTE = 'Facture enregistrée : elle compte dès maintenant.';
export const MESSAGE_COMPTE_CHANTIER = 'Facture enregistrée : elle compte dès maintenant dans son chantier.';
export const MESSAGE_PAS_ENCORE = 'Facture enregistrée, mais elle ne compte pas encore.';
export const MESSAGE_TEST = 'Facture de test enregistrée : elle ne compte dans aucun chiffre.';
export const MESSAGE_TEST_IMPOSSIBLE = 'Pas marquée test : cette base ne sait pas le faire.';
export const MESSAGE_DOUBLON = 'Une facture du même fournisseur, du même montant et de la même date existe déjà : vérifie que ce n’est pas un doublon.';
export const MESSAGE_MEME_POSSIBLE = 'Une facture reçue lui ressemble : ouvre-la pour dire si c’est la même.';

/** Le message de fin. `test` : null = pas en mode test ; true = marquée « test » (les chiffres l'excluent) ; false = le marquage a échoué. */
export function messageSaisie(reponse, { chantier = false, test = null } = {}) {
  const r = reponse ?? {};
  let base;
  if (test === true) base = MESSAGE_TEST;
  else if (r.compte === true) base = chantier ? MESSAGE_COMPTE_CHANTIER : MESSAGE_COMPTE;
  else if (r.compte === false) base = [MESSAGE_PAS_ENCORE, r.message].filter(Boolean).join(' ');
  else base = MESSAGE_ENREGISTREE;
  return [base,
    test === false ? MESSAGE_TEST_IMPOSSIBLE : null,
    r.avertissements?.includes('doublon_probable') ? MESSAGE_DOUBLON : null,
    r.meme_possible?.length ? MESSAGE_MEME_POSSIBLE : null,
  ].filter(Boolean).join(' ');
}

/** Les agences qu'on peut choisir pour ce fournisseur (la règle de la base, 189 : actives et non fusionnées). */
export const agencesDuFournisseur = (agences, fournisseurId) => agences.filter((a) => a.fournisseur_id === fournisseurId && a.actif && !a.fusionne_dans);

/** « Nom de l'agence · Ville » (la ville écrite une seule fois quand elle sert de nom). */
export const nomAgence = (a) => [a.nom_agence, a.ville].filter((x, i, t) => x && (i === 0 || String(x).toLowerCase() !== String(t[0] ?? '').toLowerCase())).join(' · ') || (a.siret ? `SIRET ${a.siret}` : 'Agence sans nom');
