// « Plus de validation » (PR B2 et B3, 23/12/2026) : LES MOTS des écrans Achats quand l'interrupteur de l'espace est allumé (décision du 22/12, 8 h 16). Aucun import, aucune lecture :
// ce fichier est aussi copié côté serveur avec la liste des factures (scripts/preparer-fonctions.js). Qui l'emploie : seulement un écran qui a lu l'interrupteur (sans-validation.js).
export const ETATS_FACTURE = Object.freeze({ a_valider: 'Contrôles à passer', acceptee: 'Contrôles passés', refusee: 'Rejetée' });
export const TEXTES_SANS_VALIDATION = Object.freeze({
  etat: 'État',
  passesLe: 'Contrôles passés le',
  malgreAlerte: 'Passée malgré une alerte',
  sansMalgreAlerte: 'Pas passée malgré une alerte',
  controlesPasses: 'Contrôles passés : rien à vérifier',
  comptee: 'Contrôles passés : la facture compte',
  ajoutee: 'Facture ajoutée : elle est dans la liste des factures',
  ajouteeALire: 'Facture ajoutée : elle est dans la liste des factures, sa lecture arrive dans quelques minutes',
  ajouteeTest: 'Facture de test ajoutée : elle est dans la liste des factures',
  neComptePas: (n) => `Cette facture ne compte pas encore dans les prix ni dans les budgets : ${n} point${n > 1 ? 's' : ''} à vérifier.`,
  neComptePasSansNombre: 'Cette facture ne compte pas encore dans les prix ni dans les budgets.',
  // Facture dont tout est vert mais dont l'agence est seulement PROPOSÉE : elle compte quand une personne l'enregistre (la routine qui le fera seule n'est pas codée).
  agenceAEnregistrer: 'Les contrôles sont passés : valide l’agence dans « La facture » (la coche verte), et tu pourras ranger la facture.',
  // Liste des factures, colonne « Contrôles » (29/12/2026) : à la place de la coche verte quand tout est vert mais que l'agence reste à enregistrer.
  agenceAValider: 'Agence à valider',
  agenceAValiderBulle: 'Contrôles passés : valide l’agence sur la fiche pour que la facture compte',
  agenceEnregistree: 'Agence enregistrée : la facture comptera dès que le dernier point sera passé.',
  // Base qui ne sait pas encore enregistrer l'agence avant la fin des contrôles (migration 175 absente).
  agenceEnAttente: 'Agence choisie, pas encore enregistrée : elle le sera dès que le dernier point sera passé (garde cette page ouverte).',
  nomDifferent: 'Le nom lu sur la facture n’est pas celui du fournisseur de cette agence. Vérifie l’agence.',
  sansAgence: 'Aucune agence retenue : choisis-la dans la liste.',
  listesIllisibles: 'Les agences n’ont pas pu être lues : tu peux rejeter la facture, mais pas choisir son agence pour l’instant.',
  chantiersIllisibles: 'Les chantiers n’ont pas pu être lus.',
  pasDeCorrection: (libelle) => `${libelle} : pas encore modifiable sur une facture qui compte.`,
  ajoutLigne: 'Ajouter une ligne : pas encore possible sur une facture qui compte.',
  sansChantier: 'Pas encore de chantier : il se choisit à l’étape « Chantier », une fois les contrôles passés.',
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

/** Les mots que la liste des factures donne aux pastilles de ses filtres (logique.js, pastillesFiltres) : à la place de « Statut », « Décidée », « Acceptée malgré une alerte ». */
export const MOTS_FILTRES_SANS_VALIDATION = Object.freeze({ etat: TEXTES_SANS_VALIDATION.etat, motEtat: motEtatFacture, decidee: 'Contrôles passés', malgreAlerte: TEXTES_SANS_VALIDATION.malgreAlerte, sansMalgreAlerte: TEXTES_SANS_VALIDATION.sansMalgreAlerte });
/** Les mots donnés EN PARAMÈTRE à achatsfactures/vues.js : ce fichier-là est chargé dès le démarrage de l'appli (chiffre du menu), les mots seulement avec l'écran. */
export const MOTS_LISTE_SANS_VALIDATION = Object.freeze({ textes: TEXTES_SANS_VALIDATION, motEtat: motEtatFacture, filtres: MOTS_FILTRES_SANS_VALIDATION });
