// Module Trésorerie (PR 5) : FORMATS et TEXTES de l'écran « Sociétés » et de l'écran « Dépenses qui reviennent ». AUCUNE règle métier : la fusion, le lien fournisseur, la date d'après d'une dépense
// qui revient et la création des lignes sont décidés par la base (migration 084), derrière les portes du serveur. Ici seulement : présenter, filtrer ce qui est déjà lu, dire à l'avance ce que
// la base avertira (affichage seulement : la base AVERTIT elle aussi, et jamais ne bloque). Logique pure : aucun import de réseau, aucune horloge.
import { correspondSaisie } from '../crm/recherche-texte.js';
import { cleNom, dateCourte } from './logique.js';
import { eurosTexte, libelleMoyen } from './logique-fenetres.js';

export const ROUTE_SOCIETES = 'tresorerie/societes';
export const ROUTE_REPETITIONS = 'tresorerie/repetitions';

export const ACTIONS_LECTURE_PR5 = Object.freeze({ societes: 'tresorerie_lire_societes', repetitions: 'tresorerie_lire_repetitions' });
export const ACTIONS_ECRITURE_PR5 = Object.freeze({
  creerSociete: 'tresorerie_creer_societe', modifierSociete: 'tresorerie_modifier_societe', fusionnerSocietes: 'tresorerie_fusionner_societes',
  creerRepetition: 'tresorerie_creer_repetition', modifierRepetition: 'tresorerie_modifier_repetition', arreterRepetition: 'tresorerie_arreter_repetition',
});

export const TEXTES_SOCIETES = Object.freeze({
  titre: 'Sociétés',
  retour: 'Trésorerie',
  ajouter: 'Société',
  rechercher: 'Rechercher une société',
  chargement: 'Chargement des sociétés…',
  reessayer: 'Réessayer',
  aucune: 'Aucune société pour l’instant. Elles se créent avec « + Société », ou avec « + Facture » dans la Trésorerie.',
  aucuneTrouvee: 'Aucune société ne correspond.',
  colonnes: { nom: 'SOCIÉTÉ', sens: 'C’EST UN…', famille: 'FAMILLE', salaires: 'SALAIRES', fournisseur: 'FOURNISSEUR', lignes: 'FACTURES', activite: 'DERNIÈRE ACTIVITÉ', actions: '' },
  tout: 'Tous',
  titreCreer: 'Nouvelle société',
  titreFiche: 'Fiche de la société',
  titreReunir: 'Réunir deux sociétés',
  nom: 'Nom de la société',
  sens: 'C’est un…',
  famille: 'Famille',
  salaires: 'Salaires (visibles seulement des personnes autorisées)',
  fournisseur: 'Fournisseur des Achats (facultatif)',
  aucunFournisseur: 'Aucun',
  enregistrer: 'Enregistrer',
  creer: 'Créer la société',
  fermer: 'Annuler',
  reunir: 'Réunir…',
  reunirAvec: 'Réunir avec…',
  reunirAction: 'Réunir les deux',
  choisirAutre: 'Choisis l’autre société',
  garderNom: 'Garder le nom',
  fournisseurAide: 'Le lien avec un fournisseur des Achats est un simple repère : il ne change rien au tableau aujourd’hui. Tu peux le laisser vide.',
  nomProche: 'Une société au nom très proche existe déjà : c’est peut-être la même (tu pourras les réunir).',
  pasEnregistre: 'Rien n’a été enregistré.',
});

export const BULLES_SOCIETES = Object.freeze({
  fournisseur: 'Pas reliée à un fournisseur des Achats. C’est facultatif : relie-la depuis la fiche de la société.',
  activite: 'Aucune facture pour cette société : la date apparaîtra avec la première.',
  famille: 'Famille normale : ni cotisations ni TVA.',
});

export const SENS_CHOIX = Object.freeze([{ valeur: 'fournisseur', libelle: 'Fournisseur (on le paie)' }, { valeur: 'client', libelle: 'Client (il nous paie)' }]);
export const MOT_SENS = Object.freeze({ fournisseur: 'Fournisseur', client: 'Client' });
export const MOT_FAMILLE = Object.freeze({ normal: 'Normale', cotisations: 'Cotisations', tva: 'TVA' });

/** Les pastilles de filtre de l'écran Sociétés : une seule ligne (sens), jamais une liste déroulante. */
export const FILTRES_SENS = Object.freeze([{ id: 'tous', libelle: 'Toutes' }, { id: 'fournisseur', libelle: 'Fournisseurs' }, { id: 'client', libelle: 'Clients' }]);

/** Nom comparé sans casse, accents, espaces ni ponctuation (pour la recherche et pour prévenir d'un nom proche ; la base fait le même contrôle et fait foi). */
export const nomSimple = (nom) => cleNom(nom).replace(/[^a-z0-9]/g, '');

/** Les sociétés à montrer : filtre par sens et recherche (nom ou fournisseur lié), déjà triées par nom par le serveur. */
export function filtrerSocietes(societes, { sens = 'tous', texte = '' } = {}) {
  return (societes ?? []).filter((s) => (sens === 'tous' || s.sens === sens) && correspondSaisie(texte, [s.nom, s.fournisseur_nom], { phrase: true, colle: 'tout' }));
}

/** Une société au nom très proche (même nom une fois les espaces, accents, majuscules et ponctuation retirés) : { nom } ou null. `ignorer` : l'identifiant de la société en cours de modification. */
export function societeProche(nom, societes, ignorer = null) {
  const cle = nomSimple(nom);
  if (!cle) return null;
  return (societes ?? []).find((s) => s.id !== ignorer && nomSimple(s.nom) === cle) ?? null;
}

/** Ce que la fusion changera, en phrases (affichage avant d'écrire ; la base avertit aussi et décide). */
export function phrasesFusion(garder, absorber) {
  if (!garder || !absorber) return [];
  const sortie = [];
  const factures = absorber.nb_lignes ?? 0;   // les lignes retirées passent aussi à la gardée : le compte ne les voit pas

  const reps = absorber.nb_repetitions ?? 0;
  sortie.push(`${factures} ${factures > 1 ? 'factures' : 'facture'} (plus les retirées) et ${reps} ${reps > 1 ? 'dépenses qui reviennent' : 'dépense qui revient'} de « ${absorber.nom} » passent à « ${garder.nom} ».`);
  sortie.push(`« ${absorber.nom} » quitte la liste. Elle reste dans l’historique de chaque ligne, mais la fusion ne se défait pas d’un clic.`);
  if (garder.sens !== absorber.sens) sortie.push('Attention : l’une est un client et l’autre un fournisseur. La société gardée garde son sens.');
  if (garder.famille !== absorber.famille) sortie.push('Attention : les deux familles sont différentes. La société gardée garde la sienne.');
  if (garder.fournisseur_nom && absorber.fournisseur_nom) sortie.push(`Le lien avec le fournisseur « ${absorber.fournisseur_nom} » est retiré : la société gardée garde le sien (« ${garder.fournisseur_nom} »).`);
  if (absorber.salaires && !garder.salaires) sortie.push('La marque Salaires de l’autre société est gardée.');
  return sortie;
}

// ————— Dépenses qui reviennent —————
export const PERIODICITES = Object.freeze([{ valeur: 'mois', libelle: 'Chaque mois' }, { valeur: 'trimestre', libelle: 'Chaque trimestre' }, { valeur: 'annee', libelle: 'Chaque année' }]);
const MOT_RYTHME = Object.freeze({ mois: 'chaque mois', trimestre: 'chaque trimestre', annee: 'chaque année' });

/** « le 15 de chaque mois », « le 31 (ou le dernier jour du mois) de chaque trimestre » (un jour 29 à 31 qui n'existe pas vaut le dernier jour du mois : on le dit). */
export function phraseRythme(periodicite, jour) {
  const mot = MOT_RYTHME[periodicite] ?? '';
  if (!mot || !Number.isInteger(jour)) return '';
  return `le ${jour}${jour >= 29 ? ' (ou le dernier jour du mois)' : ''} de ${mot}`;
}

export const FILTRES_ETAT = Object.freeze([{ id: 'en_cours', libelle: 'En cours' }, { id: 'arretees', libelle: 'Arrêtées' }, { id: 'toutes', libelle: 'Toutes' }]);
export const filtrerRepetitions = (liste, { etat = 'en_cours', texte = '' } = {}) => {
  return (liste ?? []).filter((r) => (etat === 'toutes' || (etat === 'arretees') === r.arretee) && correspondSaisie(texte, [r.societe_nom], { phrase: true, colle: 'tout' }));
};

export const TEXTES_REPETITIONS = Object.freeze({
  titre: 'Dépenses qui reviennent',
  retour: 'Trésorerie',
  ajouter: 'Dépense qui revient',
  rechercher: 'Rechercher une société',
  chargement: 'Chargement des dépenses qui reviennent…',
  aucune: 'Aucune dépense qui revient pour l’instant. Elles se créent avec « + Dépense qui revient », ou avec « Cette dépense revient ? » dans « + Facture ».',
  aucuneTrouvee: 'Aucune dépense ne correspond.',
  aucuneArretee: 'Aucune dépense arrêtée.',
  colonnes: { societe: 'SOCIÉTÉ', rythme: 'ELLE REVIENT', montant: 'MONTANT TTC', moyen: 'PAYÉE PAR', prochaine: 'PROCHAINE LIGNE', etat: 'ÉTAT' },
  titreCreer: 'Nouvelle dépense qui revient',
  titreFiche: 'Dépense qui revient',
  societe: 'Quelle société ?',
  choisirSociete: 'Choisis une société',
  rythme: 'Elle revient…',
  jour: 'Le jour du mois (1 à 31)',
  jourAide: 'Un 29, 30 ou 31 qui n’existe pas dans le mois vaut le dernier jour du mois.',
  montant: 'Montant TTC',
  moyen: 'Payée par',
  sansMoyen: 'Pas précisé',
  avoir: 'C’est un avoir (une somme qu’on nous rend)',
  creer: 'Créer',
  enregistrer: 'Enregistrer',
  arreter: 'Elle ne revient plus',
  fermer: 'Annuler',
  fermerSeul: 'Fermer',
  aideCreation: 'Les lignes du mois en cours et des deux mois suivants sont créées tout de suite, « montant à confirmer ». Les suivantes se créent chaque jour.',
  aideModif: 'Les lignes déjà créées ne changent pas : corrige-les une par une dans le tableau. Le nouveau montant servira à la prochaine ligne créée.',
  arretee: 'Cette dépense ne revient plus. Ses lignes déjà créées restent dans le tableau.',
  avantArret: '« Elle ne revient plus » arrête les prochaines créations. Les lignes déjà créées restent dans le tableau et dans le solde à venir tant que tu ne les retires pas, une par une.',
  etatEnCours: 'en cours',
  etatArretee: 'arrêtée',
  pasEnregistre: 'Rien n’a été enregistré.',
});

export const BULLES_REPETITIONS = Object.freeze({
  prochaine: 'Aucune ligne à venir pour cette dépense : les prochaines se créent chaque jour, ou tout de suite à l’enregistrement.',
  moyen: 'Moyen de paiement non précisé : il peut être renseigné dans la fiche.',
  arretee: 'Cette dépense ne revient plus : aucune ligne à venir.',
});

/** « 3 lignes créées » (retour d'une création ou d'une modification). */
export const phraseLignesCreees = (n) => (Number.isInteger(n) && n > 0 ? `${n} ${n > 1 ? 'lignes créées' : 'ligne créée'} dans le tableau.` : '');

export { dateCourte, eurosTexte, libelleMoyen };
