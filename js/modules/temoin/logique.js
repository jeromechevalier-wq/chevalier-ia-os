// Module témoin : logique pure des écrans (colonnes, filtres, tri, saisie). Aucun accès à la page ni au réseau : se teste seul (tests/temoin-logique.test.js).
import { correspondSaisie } from '../crm/recherche-texte.js';
import { centimesDeTexte } from '../../os/etat-adresse.js';

export const COLONNES = Object.freeze([{ id: 'nom', libelle: 'Nom' }, { id: 'jour', libelle: 'Date' }, { id: 'montant', libelle: 'Montant' }, { id: 'etat', libelle: 'État' }]);
export const TRI_DEPART = Object.freeze({ critere: 'jour', sens: 'desc' });
export const ETATS = Object.freeze({ a_faire: 'À faire', fait: 'Fait' });
export const FILTRES_VIDES = Object.freeze({ nom: '', du: '', au: '', etat: '' });

/** Les seules actions de la porte que l'écran appelle (préfixe `temoin_` ajouté par donnees.js). */
export const ACTIONS = Object.freeze(['lire_liste', 'lire_fiche', 'exporter', 'ajouter', 'retirer']);

export const NOM_MAX = 120;
export const MONTANT_MAX = 1_000_000; // euros

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
export const compteTexte = (n) => pluriel(n, 'fiche');
export const piedTexte = (n) => (n ? `1 à ${n} sur ${pluriel(n, 'élément')}` : '0 élément');

/** Les lignes gardées : la recherche (sur le nom), puis les filtres par colonne. Les dates sont des jours AAAA-MM-JJ, comparés comme des textes. */
export function filtrer(fiches, filtres = FILTRES_VIDES, recherche = '') {
  return fiches.filter((f) => correspondSaisie(recherche, [f.nom])
    && correspondSaisie(filtres.nom, [f.nom])
    && (!filtres.du || (f.jour ?? '') >= filtres.du)
    && (!filtres.au || (f.jour ?? '') <= filtres.au)
    && (!filtres.etat || f.etat === filtres.etat));
}

const VALEURS = { nom: (f) => f.nom ?? '', jour: (f) => f.jour ?? '', montant: (f) => f.montant ?? 0, etat: (f) => ETATS[f.etat] ?? '' };
/** Tri stable : à valeur égale, l'ordre reçu reste. Critère inconnu : la date. */
export function trier(fiches, { critere, sens } = TRI_DEPART) {
  const valeur = VALEURS[critere] ?? VALEURS.jour;
  const signe = sens === 'asc' ? 1 : -1;
  return [...fiches].sort((a, b) => {
    const x = valeur(a); const y = valeur(b);
    return signe * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'fr'));
  });
}
/** Le tri après un clic sur l'en-tête `critere` : la même colonne change de sens, une autre commence par « croissant ». */
export const triSuivant = (tri, critere) => ({ critere, sens: tri.critere === critere && tri.sens === 'asc' ? 'desc' : 'asc' });

/** Les colonnes qui portent un filtre (leur entonnoir est en couleur), dans l'ordre des colonnes. */
export function colonnesFiltrees(f) {
  return [['nom', f.nom.trim()], ['jour', f.du || f.au], ['etat', f.etat]].filter(([, pose]) => pose).map(([id]) => id);
}
export const nombreFiltres = (f) => colonnesFiltrees(f).length;

/** « 27/12/2026 » → « 2026-12-27 » ; '' si rien n'est écrit ; null si la date n'existe pas. */
export function lireJour(texte) {
  const t = String(texte ?? '').trim();
  if (!t) return '';
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

/** « 1 250,50 » → 1250.5 (euros) ; '' si rien n'est écrit ; null si ce n'est pas un montant. */
export function lireMontant(texte) {
  const t = String(texte ?? '').replace(/€/g, '').trim();
  if (!t) return '';
  const centimes = centimesDeTexte(t);
  return centimes === null ? null : centimes / 100;
}

/**
 * La saisie de la fenêtre « Ajouter » : { ok: true, champs } prêts pour la porte, ou { ok: false, champ, texte } (le premier champ refusé et sa phrase).
 * Le serveur recontrôle tout : ici, seulement de quoi répondre tout de suite.
 */
export function validerSaisie({ nom, jour, montant } = {}) {
  const n = String(nom ?? '').trim();
  if (!n) return { ok: false, champ: 'nom', texte: 'Donne un nom à la fiche.' };
  if (n.length > NOM_MAX) return { ok: false, champ: 'nom', texte: `Le nom est trop long (${NOM_MAX} caractères au plus).` };
  const j = lireJour(jour);
  if (j === null) return { ok: false, champ: 'jour', texte: 'Cette date n’est pas valide (jj/mm/aaaa).' };
  if (j === '') return { ok: false, champ: 'jour', texte: 'Donne une date (jj/mm/aaaa).' };
  const m = lireMontant(montant);
  if (m === null) return { ok: false, champ: 'montant', texte: 'Ce montant n’est pas valide (exemple : 150,50).' };
  if (m === '') return { ok: false, champ: 'montant', texte: 'Donne un montant en euros.' };
  if (m < 0 || m > MONTANT_MAX) return { ok: false, champ: 'montant', texte: 'Le montant doit être entre 0 et 1 000 000 €.' };
  return { ok: true, champs: { nom: n, jour: j, montant: m } };
}

/** La saisie est-elle assez remplie pour allumer le bouton « Enregistrer » ? (les trois champs ont quelque chose) */
export const saisieRemplie = ({ nom, jour, montant } = {}) => [nom, jour, montant].every((v) => String(v ?? '').trim() !== '');
