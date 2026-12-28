// Module Échéances : TOUT passe par les actions `echeances_*` de la porte (jamais une table ni une vue en direct ; seule exception : la case « Sous-traitant » d'un fournisseur). Aucun appel réseau écrit ici.
import { clientBase } from '../../os/acces-base.js';

const action = (nom, corps = {}) => clientBase().action(`echeances_${nom}`, corps);
const ecrire = (nom, corps) => action(nom, { ...corps, confirme: true });

export const donnees = Object.freeze({
  liste: () => action('lire_liste', { retirees: true }),
  fiche: (id) => action('lire_fiche', { fiche_id: id }),
  catalogue: () => action('lire_catalogue'),
  cibles: (sorte, texte = '') => action('chercher_cible', { sorte, texte }),
  objets: () => action('lire_objets'),
  compteur: () => action('compteur'),
  alerteFournisseur: (fournisseur_id, { avecFiches = false } = {}) => action('alerte_fournisseur', { fournisseur_id, ...(avecFiches ? { avec_fiches: true } : {}) }),
  // La case « Sous-traitant » est une colonne du fournisseur : elle passe par la porte des fiches fournisseur, la seule exception au préfixe.
  cocherSousTraitant: (id, oui) => clientBase().action('modifier_fournisseur', { id, champs: { sous_traitant: oui === true } }),
  ajouter: (c) => ecrire('ajouter', c),
  modifier: (fiche_id, champs) => ecrire('modifier', { fiche_id, champs }),
  renouveler: (c) => ecrire('renouveler', c),
  retirer: (fiche_id) => ecrire('retirer', { fiche_id }),
  remettre: (fiche_id) => ecrire('remettre', { fiche_id }),
  joindre: (fiche_id, nom, contenu) => ecrire('joindre_fichier', { fiche_id, nom, contenu }),
  lireFichier: (fichier_id) => action('lire_fichier', { fichier_id }),
  retirerFichier: (fichier_id) => ecrire('retirer_fichier', { fichier_id }),
  remettreFichier: (fichier_id) => ecrire('remettre_fichier', { fichier_id }),
  creerFamille: (nom) => ecrire('creer_famille', { nom }),
  creerDocument: (c) => ecrire('creer_document', c),
  activer: (genre, id, actif) => ecrire('activer', { genre, id, actif }),
  creerObjet: (c) => ecrire('creer_objet', c),
  reglerObjet: (objet_id, champs) => ecrire('regler_objet', { objet_id, champs }),
  exporter: () => action('exporter'),
  lireReglagesCourriel: () => action('lire_reglages'),
  reglerCourriel: (actif, adresses) => ecrire('regler_courriel', { actif, adresses }),
  salaries: () => action('lire_salaries'),
  dossierSalarie: (personne_id) => action('lire_dossier_salarie', { personne_id }),
  reglerDossier: (personne_id, champs) => ecrire('regler_dossier', { personne_id, ...champs }),
  nonConcerne: (document_id, cible_id) => ecrire('poser_non_concerne', { document_id, cible_id }),
  remettreConcerne: (document_id, cible_id) => ecrire('remettre_concerne', { document_id, cible_id }),
});

export const TEXTE_PAS_INSTALLE = 'Les échéances ne sont pas encore installées dans cet espace.';
export const estPasInstalle = (e) => e?.codeServeur === 'non_installe' || e?.codeServeur === 'action_inconnue';
/** La phrase d'un refus (la porte écrit ses messages elle-même). */
export const messageRefus = (e) => (estPasInstalle(e) ? TEXTE_PAS_INSTALLE : e?.message || 'La demande n’a pas abouti. Réessaie.');
