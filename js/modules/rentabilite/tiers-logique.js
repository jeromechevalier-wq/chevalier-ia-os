// Logiciel de chantier relié (L3-C) : LOGIQUE PURE (aucun écran, aucun réseau). Les textes du bandeau, des Réglages et de l'historique de connexion. Dans les phrases : « le logiciel de chantier » ;
// le nom de l'outil ne sert qu'à nommer le mode (R22, ajustée le 26/12/2026). Les raisons en français viennent du serveur (`phrase`) ; rien n'est deviné ici.
import { dateFr } from '../achatscommun/dates.js';

// 26/12/2026, propriétaire : les deux modes se nomment « Autonome » et « Outil tiers : Suivi Chantier ». Le nom de l'outil relié n'est écrit qu'ici (le seul connecteur codé).
export const NOM_OUTIL = 'Suivi Chantier';
export const NOM_MODE_TIERS = `Outil tiers : ${NOM_OUTIL}`;

export const TEXTES_TIERS = Object.freeze({
  relie: NOM_MODE_TIERS,
  derniere: 'Dernière copie : ',
  contenu: ' (vendu, heures, tâches)',
  contenuAchats: ' (vendu, heures, achats, tâches)',   // quand les achats d'au moins un chantier viennent du logiciel
  aucune: 'Aucune copie pour l\'instant.',
  retard: 'Les chiffres reçus peuvent être en retard.',
  majMaintenant: 'Mettre à jour maintenant',
  copieTerminee: 'Copie terminée.',
  illisible: 'Le réglage de la connexion est illisible.',
  cleRefusee: 'La clé n\'est plus acceptée par le logiciel de chantier. Seul l\'administrateur de l\'appli peut en poser une nouvelle.',
  echec: 'La dernière copie a échoué.',
  partiel: 'La dernière copie est incomplète.',
  testEchec: 'Le dernier test de connexion a échoué.',
  echangeEchec: 'Le dernier échange avec le logiciel de chantier a échoué.',
  voirHistorique: 'Voir dans l\'historique',
  etatIllisible: 'L\'état de la connexion n\'a pas pu être lu.',
  modeIllisible: 'Le mode de l\'espace n\'a pas pu être lu : la création d\'un chantier est cachée ici pour l\'instant.',
  pasInstalle: 'La connexion au logiciel de chantier n\'est pas encore installée dans cet espace.',
  reessayer: 'Réessayer',

  connexionTitre: 'Connexion au logiciel de chantier',
  etat: 'État',
  clePosee: 'Clé posée',
  aucuneCle: 'Aucune clé',
  aideCle: 'Seul l\'administrateur de l\'appli peut en poser une.',
  tester: 'Tester la connexion',
  testReussi: 'La connexion fonctionne.',
  derniereTitre: 'Dernière copie',
  auto: 'Copie automatique',
  chaqueNuit: 'chaque nuit',
  envoiTitre: 'Envoi des achats',
  envoiConnecte: 'connecté',
  envoiPasConnecte: 'pas connecté',
  envoiConnecter: 'Connecter',
  envoiReconnecter: 'Reconnecter',
  envoiOuvrir: 'Ouvrir la page de connexion du logiciel de chantier',
  envoiEchec: 'La connexion n’a pas pu être préparée. Réessaie.',
  seulesValidees: 'Seules les heures validées dans le logiciel de chantier arrivent ici.',

  relierTitre: 'Chantiers à relier',
  relierBouton: 'Relier les chantiers',
  tousRelies: 'Tous les chantiers sont reliés.',
  labas: 'Chantiers du logiciel de chantier sans lien',
  ici: 'Chantiers d\'ici sans équivalent',
  aucunLabas: 'Aucun chantier du logiciel de chantier à relier.',
  aucunIci: 'Tous les chantiers d\'ici ont un équivalent.',
  choisir: 'Choisir un chantier d\'ici',
  chercher: 'Rechercher un chantier, un client…',
  aucunTrouve: 'Aucun chantier ne correspond.',
  relier: 'Relier',
  creerIci: 'Créer ici',
  relies: 'Chantiers reliés',
  delier: 'Délier',
  relieFait: 'Chantier relié.',
  creeFait: 'Chantier créé et relié.',
  delieFait: 'Lien retiré.',
  lectureRelier: 'Les chantiers à relier n\'ont pas pu être lus.',

  histoTitre: 'Historique de connexion',
  problemes: 'Problèmes seulement',
  copier: 'Copier pour le dépannage',
  copie: 'Copié.',
  copieRatee: 'La copie dans le presse-papiers n\'a pas marché.',
  histoVide: 'Aucun échange pour l\'instant.',
  histoVideProblemes: 'Aucun problème.',
  histoErreur: 'L\'historique n\'a pas pu être lu.',
  plusAnciens: 'Charger les échanges plus anciens',
});

export const PAGE_HISTORIQUE_TIERS = 50;
export const GENRES = Object.freeze({ connexion: 'Test de connexion', reconnexion: 'Reconnexion', renouvellement: 'Renouvellement', copie_nuit: 'Copie de nuit', mise_a_jour: 'Mise à jour', envoi: 'Envoi', verification: 'Vérification' });
export const RESULTATS = Object.freeze({ en_cours: 'En cours', reussi: 'Réussi', partiel: 'Partiel', echec: 'Échec' });
export const COLONNES_HISTO = Object.freeze(['Date et heure', 'Ce qu\'on a essayé', 'Lancé par', 'Résultat', 'Durée', 'Lignes']);

export const enProbleme = (l) => l?.resultat === 'echec' || l?.resultat === 'partiel';

const jourParis = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const heureParis = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d);
const valide = (v) => { const d = new Date(v ?? ''); return Number.isNaN(d.getTime()) ? null : d; };

/** « 25/12/2026 à 01:23 » (heure de Paris) ; '' si illisible. */
export function quandFr(v) {
  const d = valide(v);
  return d ? `${dateFr(jourParis(d))} à ${heureParis(d)}` : '';
}

/** La dernière copie réussie : `{ texte, jours }` (« aujourd'hui à 02:10 », « hier à 02:10 », « il y a 3 jours ») ; null s'il n'y en a pas. */
export function ancienneteCopie(v, maintenant = new Date()) {
  const d = valide(v);
  if (!d) return null;
  const jours = Math.round((Date.parse(jourParis(maintenant)) - Date.parse(jourParis(d))) / 86_400_000);
  return { jours, texte: jours <= 0 ? `aujourd'hui à ${heureParis(d)}` : jours === 1 ? `hier à ${heureParis(d)}` : `il y a ${jours} jours` };
}

/** Plus d'un jour, ou la base dit « en retard » : les chiffres reçus peuvent être en retard. */
export const enRetard = (connexion, anciennete) => connexion?.etat === 'en_retard' || (anciennete?.jours ?? 0) > 1;

/** Le problème du dernier échange terminé, ou null. */
export const problemeDernier = (connexion) => (connexion?.dernier_echange_resultat === 'echec' || connexion?.dernier_echange_resultat === 'partiel' ? connexion.dernier_echange_resultat : null);

const GENRES_COPIE = Object.freeze(['copie_nuit', 'mise_a_jour']);

/** La phrase du bandeau jaune : `ligne` = la ligne d'historique du problème (ou null si elle n'a pas pu être lue) ; `genre` = `dernier_echange_genre` : un test raté n'est pas une copie ratée. */
export function phraseProbleme(resultat, ligne, genre = ligne?.genre) {
  if (ligne?.raison === 'cle_refusee_ou_introuvable') return TEXTES_TIERS.cleRefusee;
  const debut = genre && !GENRES_COPIE.includes(genre) ? (genre === 'connexion' ? TEXTES_TIERS.testEchec : TEXTES_TIERS.echangeEchec) : resultat === 'partiel' ? TEXTES_TIERS.partiel : TEXTES_TIERS.echec;
  return [debut, ligne?.phrase].filter(Boolean).join(' ');
}

export const nbLignes = (n) => `${Number(n).toLocaleString('fr-FR')} ligne${Number(n) > 1 ? 's' : ''} lue${Number(n) > 1 ? 's' : ''}`;
export function dureeFr(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '';
  const s = Math.round(Number(ms) / 1000);
  if (s < 1) return 'moins d\'1 s';
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
/** « La nuit » ou l'adresse de la personne. */
export const lanceParFr = (l) => (l.lance_par === 'nuit' ? 'La nuit' : l.qui || 'Une personne');

/** Le détail technique d'un échange, en lignes de texte (déjà nettoyé par le serveur : l'écran n'ajoute rien). */
export function lignesDetail(detail) {
  const appels = Array.isArray(detail?.appels) ? detail.appels : [];
  const notes = Array.isArray(detail?.notes) ? detail.notes : [];
  const texteDe = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  return [
    ...appels.map((a) => [
      `Appel « ${a.appel ?? '?'} »`,
      a.parametres && Object.keys(a.parametres).length ? `paramètres ${JSON.stringify(a.parametres)}` : '',
      a.code !== undefined && a.code !== null ? `code ${a.code}` : '',
      a.essais > 1 ? `${a.essais} essais` : '',
      a.message ? `message : ${a.message}` : '',
    ].filter(Boolean).join(' · ')),
    ...notes.map((n) => `Note : ${texteDe(n)}`),
  ];
}

/** Le texte du presse-papiers pour les échanges cochés. Sans adresse de personne : il est fait pour être envoyé à quelqu'un. */
export function texteDepannage(lignes) {
  return lignes.map((l) => [
    [quandFr(l.quand), GENRES[l.genre] ?? l.genre, l.lance_par === 'nuit' ? 'la nuit' : 'une personne', RESULTATS[l.resultat] ?? l.resultat, dureeFr(l.duree_ms), Number.isFinite(Number(l.nb_lus)) && l.nb_lus !== null ? nbLignes(l.nb_lus) : ''].filter(Boolean).join(' · '),
    l.raison ? `Raison : ${l.raison}${l.phrase ? ` (${l.phrase})` : ''}` : '',
    ...lignesDetail(l.detail),
  ].filter(Boolean).join('\n')).join('\n\n');
}

/** Combien de chantiers attendent, de chaque côté (lignes de `v_chantiers_a_relier`). */
export const compterARelier = (lignes) => ({ labas: lignes.filter((l) => l.cote === 'tiers').length, ici: lignes.filter((l) => l.cote === 'ici').length });
/** `copie` : une copie a déjà réussi. Sans elle, « rien à relier » ne veut rien dire : jamais « Tous les chantiers sont reliés. ». */
export function phraseARelier({ labas, ici }, copie) {
  if (!labas && !ici) return copie ? TEXTES_TIERS.tousRelies : TEXTES_TIERS.aucune;
  return [labas ? `${labas} du logiciel de chantier à relier` : '', ici ? `${ici} d'ici sans équivalent` : ''].filter(Boolean).join(' · ');
}
