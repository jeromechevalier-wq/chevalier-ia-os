// Les mots des onglets « Dirigeant », « Pilotage » et « Liste des factures » du tableau de bord des Achats : ceux d'avant (interrupteur « plus de validation » ÉTEINT, mot pour mot)
// et ceux du dessin validé le 23/12/2026 (ALLUMÉ). Un seul endroit : les onglets n'écrivent plus ces mots eux-mêmes. Aucun import de réseau, aucune lecture.
import { ETATS_FACTURE } from '../achatscommun/mots-sans-validation.js';

const s = (n, un, plusieurs) => (n === 1 ? un : plusieurs);

export const MOTS_AVANT = Object.freeze({
  statuts: Object.freeze({ a_valider: 'À valider', acceptee: 'Comptée', refusee: 'Refusée' }),
  filtreStatut: 'Statut',
  aDecider: 'À décider', aideADecider: 'Factures en attente de décision (hors taxes).',
  voirADecider: (n) => `Voir les ${n} ${s(n, 'facture', 'factures')} à décider`,
  resumeAucune: 'Aucune facture à décider.', resumeADecider: (n) => s(n, 'facture à décider', 'factures à décider'),
  aideAchatsDuMois: 'Factures qui comptent du mois en cours, hors taxes, comparées au mois précédent.',
  aideTop3: 'Part des achats comptés qui revient aux trois premiers fournisseurs.',
  achatsParMois: 'Achats comptés par mois', aideAchatsParMois: 'Douze mois glissants, factures qui comptent, hors taxes (les avoirs comptent en négatif).',
  colonneAccepte: 'Compté',
  delai: 'Délai de décision', aideDelai: 'Délai médian entre l’arrivée d’une facture et la décision, sur les 90 derniers jours.',
  sousDelai: (n) => `${n} décisions`, aucunDelai: 'Aucune décision sur les 90 derniers jours.',
  aideSansChantier: 'Montant des factures non refusées qui n’ont aucun chantier : elles ne comptent dans aucun budget. Toutes les périodes : la Période ne s’applique pas ici (le filtre Chantier, lui, oui).',
  alerte: 'Comptées malgré alerte', aideAlerte: 'Factures comptées ce mois-ci alors qu’un contrôle avait donné une alerte.', sousAlerte: () => undefined,
  aideBudget: 'Part du budget déjà comptée, sur toute la vie du chantier (le filtre Chantier s’applique ; la Période ne les concerne pas).',
  aideDepenses: 'Factures qui comptent, hors taxes. Les chantiers les plus petits sont regroupés dans « Autres ».',
  parStatut: 'Factures par mois et par statut',
  refus: 'Taux de refus par mois', aideRefus: 'Refusées sur décidées. Un mois sans décision n’a pas de point.', serieRefus: 'Taux de refus',
  aideAttente: 'Factures à valider, par durée d’attente. Toutes les périodes : la Période ne s’applique pas ici, pour qu’aucune facture à valider ne soit cachée (le filtre Chantier, lui, oui).',
  rappel: (n) => `${n} à valider`,
  horsPeriode: (n) => `${n} ${s(n, 'facture à valider', 'factures à valider')} hors de la période.`,
});

export const MOTS_SANS_VALIDATION = Object.freeze({
  statuts: ETATS_FACTURE,
  filtreStatut: 'État',
  aDecider: 'Contrôles à passer', aideADecider: 'Factures dont les contrôles ne sont pas encore passés (hors taxes).',
  voirADecider: (n) => `Voir les ${n} ${s(n, 'facture', 'factures')} à contrôler`,
  resumeAucune: 'Aucune facture à contrôler.', resumeADecider: (n) => s(n, 'facture à contrôler', 'factures à contrôler'),
  aideAchatsDuMois: 'Factures du mois en cours dont les contrôles sont passés, hors taxes, comparées au mois précédent.',
  aideTop3: 'Part des achats (contrôles passés) qui revient aux trois premiers fournisseurs.',
  achatsParMois: 'Achats par mois', aideAchatsParMois: 'Douze mois glissants, factures dont les contrôles sont passés, hors taxes (les avoirs comptent en négatif).',
  colonneAccepte: 'Contrôles passés',
  delai: 'Délai avant contrôles passés', aideDelai: 'Délai médian entre l’arrivée d’une facture et « Contrôles passés », sur les 90 derniers jours. Seulement les factures où une personne est intervenue.',
  sousDelai: (n) => `${n} ${s(n, 'facture', 'factures')}, sur les 90 derniers jours`, aucunDelai: 'Aucune facture passée par une personne sur les 90 derniers jours.',
  aideSansChantier: 'Montant des factures non rejetées qui n’ont aucun chantier : elles ne comptent dans aucun budget. Toutes les périodes : la Période ne s’applique pas ici (le filtre Chantier, lui, oui).',
  alerte: 'Passées avec un point acquitté', aideAlerte: 'Factures dont les contrôles sont passés ce mois-ci avec au moins un point acquitté (« j’ai vu, c’est bon »). On compte les factures, pas les points.',
  sousAlerte: (n) => s(n, 'facture de ce mois', 'factures de ce mois'),
  aideBudget: 'Part du budget déjà dépensée (contrôles passés), sur toute la vie du chantier (le filtre Chantier s’applique ; la Période ne les concerne pas).',
  aideDepenses: 'Factures dont les contrôles sont passés, hors taxes. Les chantiers les plus petits sont regroupés dans « Autres ».',
  parStatut: 'Factures par mois et par état',
  refus: 'Factures rejetées par mois', aideRefus: 'Rejetées sur (contrôles passés + rejetées). Un mois sans aucune des deux n’a pas de point.', serieRefus: 'Factures rejetées',
  aideAttente: 'Factures dont les contrôles sont à passer, par durée d’attente. Toutes les périodes : la Période ne s’applique pas ici, pour qu’aucune de ces factures ne soit cachée (le filtre Chantier, lui, oui).',
  rappel: (n) => `${n} à contrôler`,
  horsPeriode: (n) => `${n} ${s(n, 'facture à contrôler', 'factures à contrôler')} hors de la période.`,
});
export const motsFactures = (allume) => (allume === true ? MOTS_SANS_VALIDATION : MOTS_AVANT);
