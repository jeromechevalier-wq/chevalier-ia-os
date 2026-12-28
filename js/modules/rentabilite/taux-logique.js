// Réglages « Personnes et taux horaires » (L2-B) : LOGIQUE PURE, plus la liste fermée des actions envoyées aux fiches (le seul appel réseau est donné ou chargé à la demande).
import { appelerCrmsql } from '../../os/crmsql-appel.js';
import { dateFr } from '../achatscommun/dates.js';
import { euros, nombre } from './fiche-logique.js';

export const ID_TAUX = 'reglages-rentabilite-taux';
export const TEXTES_TAUX = Object.freeze({
  titre: 'Personnes et taux horaires',
  intro: 'Les personnes viennent des fiches (étiquette « salarié »). Le taux est rangé ici : il ne s\'affiche pas sur leur fiche.',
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
  ajouter: '+ Ajouter une personne déjà en fiche',
  ajouterTitre: 'Ajouter une personne déjà en fiche',
  creer: 'Ajouter',
  listeVide: 'Aucune personne en fiche pour l\'instant : tape un nom pour créer la sienne.',
  dejaSalarie: 'Cette personne est déjà salariée.',
  doublee: (type) => `Sa fiche « ${type} » reste telle quelle. Une deuxième fiche « Salarié » sera créée avec le même nom et les mêmes coordonnées.`,
  jumelle: 'Une fiche « Salarié » à ce nom existe déjà : rien à ajouter.',
  organisation: 'C\'est une organisation : elle ne peut pas être salariée.',
  ajoutee: 'Personne ajoutée',
  typeIntrouvable: 'Le type « salarié » n\'a pas été trouvé dans les fiches.',
  vide: 'Aucune personne avec l\'étiquette « salarié » pour l\'instant. Ajoute la première avec « + Ajouter une personne déjà en fiche ».',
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

/** Les seules actions que ce module envoie aux fiches. */
export const ACTIONS_REPERTOIRE = Object.freeze(['choix_avec_qui', 'creer_personne', 'lire_fiche', 'poser_etiquettes']);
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

/** Les lectures de la case « fiche » : les PERSONNES seulement (une organisation ne peut pas être salariée). `etiquetteSalarie()` : le type lu à la dernière réponse, ou ''. */
export function donneesSalaries(appeler) {
  let etiquette = '';
  return {
    async choisir(texte = '', type = null) {
      const t = String(texte ?? '').trim().slice(0, 100);
      const r = await appelerRepertoire({ action: 'choix_avec_qui', ...(t ? { texte: t } : {}), ...(type ? { etiquette_code: type } : {}) }, appeler);
      etiquette = (r?.etiquettes ?? []).find((e) => e?.code === 'salarie')?.id ?? etiquette;
      return { personnes: r?.personnes ?? [], etiquettes: r?.etiquettes ?? [], plus: { personnes: r?.plus?.personnes === true } };
    },
    async lireFiche(genre, id) {
      if (genre !== 'personne') throw Object.assign(new Error(TEXTES_TAUX.organisation), { messageCase: TEXTES_TAUX.organisation });
      return appelerRepertoire({ action: 'lire_fiche', genre, id }, appeler);
    },
    etiquetteSalarie: () => etiquette,
  };
}

/** Donne le type « salarié » à une fiche de personne qui n'a PAS de type (sinon il remplacerait le sien : voir `ajouterFicheChoisie`). */
export async function poserSalarie(id, etiquetteId, appeler) {
  if (!etiquetteId) throw new Error(TEXTES_TAUX.typeIntrouvable);
  return appelerRepertoire({ action: 'poser_etiquettes', genre: 'personne', id, etiquettes: [etiquetteId] }, appeler);
}

/** Le nom comme la base le compare : sans accents, majuscules, espaces ni ponctuation. */
const cleFiche = (nom) => String(nom ?? '').toLowerCase().replace(/œ/g, 'o').replace(/æ/g, 'a').normalize('NFD').replace(/[^a-z0-9]/g, '');

/** Existe-t-il déjà une fiche « salarié » (non archivée) de ce nom ? */
export async function salarieDeCeNom(nom, appeler) {
  const r = await appelerRepertoire({ action: 'choix_avec_qui', texte: String(nom).trim().slice(0, 100), etiquette_code: 'salarie', limite: 100 }, appeler);
  return (r?.personnes ?? []).some((p) => cleFiche(p?.nom) === cleFiche(nom));
}

const COORDONNEES = ['email', 'telephone', 'adresse', 'code_postal', 'ville'];

/**
 * La personne choisie devient un salarié. Une fiche d'un autre type n'est JAMAIS changée : on crée une deuxième fiche « salarié » avec son nom et ses coordonnées.
 * La fiche est relue au moment d'écrire. Rend 'deja' (rien à écrire), 'typee' (fiche sans type : elle reçoit « salarié ») ou 'doublee'.
 */
export async function ajouterFicheChoisie(id, etiquetteId, appeler) {
  if (!etiquetteId) throw new Error(TEXTES_TAUX.typeIntrouvable);
  const fiche = (await appelerRepertoire({ action: 'lire_fiche', genre: 'personne', id }, appeler))?.fiche;
  const type = fiche?.type?.code ?? null;
  if (type === 'salarie') return 'deja';
  if (type === null) {
    await poserSalarie(id, etiquetteId, appeler);
    return 'typee';
  }
  if (await salarieDeCeNom(fiche.nom, appeler)) return 'deja';
  const coordonnees = Object.fromEntries(COORDONNEES.filter((c) => fiche[c]).map((c) => [c, fiche[c]]));
  await appelerRepertoire({ action: 'creer_personne', nom: fiche.nom, ...coordonnees, etiquettes: [etiquetteId], confirmer_doublon: true }, appeler);
  return 'doublee';
}
