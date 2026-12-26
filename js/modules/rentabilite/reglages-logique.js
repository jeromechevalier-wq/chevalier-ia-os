// Réglages « Rentabilité chantier » : LOGIQUE PURE (aucun écran, aucun réseau). Les textes, ce que voit chaque compte et la phrase dite après un changement de mode.
import { dateFr } from '../achatscommun/dates.js';
import { NOM_MODE_TIERS } from './tiers-logique.js';

export const ID_SECTION = 'reglages-rentabilite-mode';

// Décision du propriétaire (26/12/2026) : le mode ne se change plus depuis l'appli (on le fait à part, avec vérification avant / après : docs/changer-mode-rentabilite.md).
// La fenêtre et le geste restent en place : mettre `true` suffit à les rallumer.
export const CHANGEMENT_DE_MODE_OUVERT = false;

export const TEXTES_MODE = Object.freeze({
  titre: 'D\'où viennent les chiffres',
  autonome: 'Autonome',
  autonomeDetail: 'Tout se saisit ici : les chantiers, le vendu, les heures de chaque personne.',
  relie: NOM_MODE_TIERS,
  relieDetail: 'Les chantiers, le vendu, les tâches et les heures arrivent du logiciel de chantier. Les achats partent d\'ici.',
  enService: 'En service',
  pasPossible: 'Pas encore possible',
  bullePasPossible: 'La connexion au logiciel de chantier n\'est pas encore faite.',
  // Mot pour mot la phrase du serveur (MESSAGE_MODE_RENTABILITE_RESERVE, functions/src/base/achats-base.js) : un test compare les deux.
  reserve: 'Seul l’administrateur de l’appli change le mode.',
  relieImpossible: `Le mode « ${NOM_MODE_TIERS} » n'est pas encore possible.`, // l'administrateur, en mode autonome : la phrase de réserve ne le concerne pas
  relieSansConnexion: `Le mode « ${NOM_MODE_TIERS} » est noté dans cet espace, mais la connexion au logiciel de chantier n'est pas encore faite : les chiffres ne peuvent pas arriver.`,
  changer: 'Changer de mode…',
  fenetreTitre: 'Revenir au mode autonome ?',
  champDate: 'À partir du',
  aideDate: 'Changer de mode n\'efface rien : on choisit une date, les chiffres d\'avant gardent leur origine.',
  confirmer: 'Oui, passer en autonome',
  annuler: 'Annuler',
  chargement: 'Chargement…',
  erreur: 'Le mode n\'a pas pu être lu.',
  pasInstalle: 'La rentabilité n\'est pas encore installée dans cet espace.',
  reessayer: 'Réessayer',
  enAutonome: 'Mode autonome en service.',
  enRelie: `Mode « ${NOM_MODE_TIERS} » en service.`,
  fenetreTitreRelie: `Passer en mode « ${NOM_MODE_TIERS} » ?`,
  aideRelie: 'Les heures reçues comptent à partir de cette date.',
  confirmerRelie: `Oui, passer en « ${NOM_MODE_TIERS} »`,
  avecNous: 'Le changement de mode se fait avec Chevalier IA, pour vérifier les chiffres avant et après.',
  inchange: 'Rien n\'a changé : c\'était déjà ce réglage.',
});

/** Les deux blocs, dans l'ordre des dessins. `grise` : le mode outil tiers (valeur `relie`) quand il n'est pas en service (on ne peut pas y passer). */
export function blocsMode(mode, { possible = false } = {}) {
  return [
    { id: 'autonome', titre: TEXTES_MODE.autonome, detail: TEXTES_MODE.autonomeDetail, actif: mode === 'autonome', grise: false },
    { id: 'relie', titre: TEXTES_MODE.relie, detail: TEXTES_MODE.relieDetail, actif: mode === 'relie', grise: mode !== 'relie' && !possible },
  ];
}

/** Le bouton « Changer de mode… » : l'administrateur seulement ; vers le mode relié seulement quand la connexion a déjà réussi (`possible`). Affichage seulement : le serveur contrôle la personne. */
export const peutChangerMode = ({ mode, administrateur, lecteur, possible = false }) => (mode === 'relie' || (mode === 'autonome' && possible)) && administrateur === true && lecteur !== true;

/** 223 : la date de départ du mode en service, en LECTURE SEULE ; '' quand elle n'est pas connue. */
export const phraseDepuisLe = (mode, depuisLe) => (depuisLe && (mode === 'relie' || mode === 'autonome') ? `Mode « ${mode === 'relie' ? NOM_MODE_TIERS : TEXTES_MODE.autonome} » en service depuis le ${dateFr(depuisLe)}.` : '');

/** La phrase sous les deux blocs. */
export const phraseSousLesBlocs = ({ mode, administrateur, possible = false }) => (mode === 'autonome' && administrateur === true ? (possible ? TEXTES_MODE.aideDate : TEXTES_MODE.relieImpossible) : TEXTES_MODE.reserve);

/** Le bouton et la phrase de la carte. Changement fermé : bouton grisé pour TOUT le monde, avec sa raison. Ouvert : les règles ci-dessus. */
export function boutonDuMode(compte, ouvert = CHANGEMENT_DE_MODE_OUVERT) {
  if (ouvert !== true) return { affiche: true, actif: false, phrase: TEXTES_MODE.avecNous };
  return { affiche: peutChangerMode(compte), actif: true, phrase: phraseSousLesBlocs(compte) };
}

/** La phrase après le geste : `mode` est celui RELU dans la base, jamais supposé. */
export function messageApresChangement({ reponse, mode, depuisLe, vers = 'autonome' }) {
  if (reponse?.inchange === true) return TEXTES_MODE.inchange;
  if (vers === 'relie') return mode === 'relie' ? TEXTES_MODE.enRelie : `Le mode « ${NOM_MODE_TIERS} » vaudra à partir du ${dateFr(depuisLe)}.`;
  if (mode === 'autonome') return TEXTES_MODE.enAutonome;
  return `Le mode autonome vaudra à partir du ${dateFr(depuisLe)}.`;
}
