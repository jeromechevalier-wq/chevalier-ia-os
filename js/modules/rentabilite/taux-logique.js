// Réglages « Personnes et taux horaires » (L2-B) : LOGIQUE PURE, plus la liste fermée des actions envoyées au répertoire (le seul appel réseau est donné ou chargé à la demande).
import { appelerCrmsql } from '../../os/crmsql-appel.js';
import { dateFr } from '../achatscommun/dates.js';
import { euros, nombre } from './fiche-logique.js';

export const ID_TAUX = 'reglages-rentabilite-taux';
export const TEXTES_TAUX = Object.freeze({
  titre: 'Personnes et taux horaires',
  intro: 'Les personnes viennent du répertoire (étiquette « salarié »). Le taux est rangé ici : il ne s\'affiche pas sur la fiche du répertoire.',
  personne: 'Personne',
  taux: 'Taux horaire',
  depuis: 'Depuis le',
  avant: 'Avant',
  changer: 'Changer le taux',
  donner: 'Donner un taux',
  sansTaux: 'Pas de taux : les heures de cette personne ne peuvent pas être saisies. Donne-lui un taux.',
  champ: 'Taux horaire (en euros de l\'heure)',
  aide: 'Un nouveau taux vaut pour les heures saisies ensuite : les heures déjà saisies gardent leur coût.',
  enregistrer: 'Enregistrer',
  enregistre: 'Taux enregistré',
  inchange: 'Rien n\'a changé.',
  ajouter: '+ Ajouter une personne du répertoire',
  ajouterTitre: 'Ajouter une personne du répertoire',
  nom: 'Nom',
  creer: 'Ajouter',
  creerQuandMeme: 'Créer quand même',
  ajoutee: 'Personne ajoutée',
  typeIntrouvable: 'Le type « salarié » n\'a pas été trouvé dans le répertoire.',
  vide: 'Aucune personne avec l\'étiquette « salarié » pour l\'instant. Ajoute la première avec « + Ajouter une personne du répertoire ».',
  videLecteur: 'Aucune personne avec l\'étiquette « salarié » pour l\'instant.',
  erreur: 'Les personnes n\'ont pas pu être lues.',
});

/** Le taux tapé : virgule ou point, plus grand que 0, plus petit que 1 000, au centime ; sinon null. */
export function lireTaux(saisie) {
  const t = String(saisie ?? '').replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null; // « 38, » et « 38. » comme dans la grille
  const n = Number(t);
  return n > 0 && n < 1000 ? n : null;
}

/** Une ligne du tableau (vue `v_ouvriers`) : rien n'est calculé ici. */
export function rangeeTaux(o) {
  const taux = nombre(o.taux_ht);
  const avant = nombre(o.taux_avant_ht);
  return {
    id: String(o.personne_id),
    nom: String(o.nom ?? ''),
    taux,
    tauxFr: taux === null ? '' : `${euros(taux)} de l'heure`,
    depuis: taux === null || !o.taux_depuis_le ? '' : dateFr(o.taux_depuis_le),
    avant: avant === null ? '' : `${euros(avant)}${o.taux_avant_jusqu_au ? ` jusqu'au ${dateFr(o.taux_avant_jusqu_au)}` : ''}`,
  };
}

/** Les seules actions que ce module envoie au répertoire. */
export const ACTIONS_REPERTOIRE = Object.freeze(['choix_avec_qui', 'creer_personne']);
export async function appelerRepertoire(demande, appeler = appelerCrmsql) {
  if (!ACTIONS_REPERTOIRE.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  return appeler(demande);
}

/** Crée une fiche « Salarié » par son nom. L'identifiant du type se lit dans la réponse de `choix_avec_qui` ; introuvable : rien n'est créé. */
export async function creerSalarie(nom, { confirmer = false, appeler } = {}) {
  const choix = await appelerRepertoire({ action: 'choix_avec_qui', limite: 1 }, appeler);
  const type = (choix?.etiquettes ?? []).find((e) => e?.code === 'salarie')?.id;
  if (!type) throw new Error(TEXTES_TAUX.typeIntrouvable);
  return appelerRepertoire({ action: 'creer_personne', nom: String(nom).trim(), etiquettes: [type], ...(confirmer ? { confirmer_doublon: true } : {}) }, appeler);
}
/** Le refus « une fiche porte déjà ce nom ». */
export const estDoublon = (e) => String(e?.code ?? '').endsWith('already-exists');
