// Module Achats « Fournisseurs » : fabrication du fichier CSV (Excel français). LOGIQUE PURE (aucun réseau, aucun écran), testée par node.
// Séparateur « ; », UTF-8 avec BOM, dates JJ/MM/AAAA. Le fichier ne contient que ce que la personne voit déjà : volontairement SANS coordonnées bancaires (aucun IBAN).
// PR A15-2 : l'écran montre une ligne par fournisseur ; le fichier a désormais aussi UNE LIGNE PAR FOURNISSEUR (12/12/2026) ; la colonne « État » (IBAN) est gardée mais vide.
import { dateFr, TEXTE_12_MOIS, TEXTE_TOUTES_FACTURES } from './logique.js';
import { anneesDesCouts, coutFournisseur, entetesCout, exportCout } from '../achatscommun/cout-hausses-liste.js';
import { TEXTES_COUT_RECENT, exportCoutRecent } from '../achatscommun/negociation-cout-recent.js';
import { texteSansCalcul } from '../achatscommun/negociation-fournisseur-avoir.js';

export const BOM = '\uFEFF';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';
export const TEXTE_RIEN_A_EXPORTER = 'Rien à exporter';

/** Montant ou nombre : deux décimales, virgule décimale, pas d'espace de milliers (« -100,00 »). */
export const nombreCsv = (n) => n.toFixed(2).replace('.', ',');
/** Un texte qui commence par =, +, - ou @ (ou une tabulation, un retour chariot) est lu comme une formule par Excel : on le fait précéder d'une apostrophe. */
export const protegerFormule = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
/** Met entre guillemets (et double les guillemets) si la valeur contient « ; », un guillemet ou un saut de ligne. */
export const echapper = (t) => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);

/** Une cellule : du texte (protégé contre les formules Excel), un nombre (écrit tel quel, avec virgule) ou rien. */
export function formaterCellule(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? nombreCsv(c) : '';
  if (typeof c === 'object' && typeof c.nombre === 'number') return c.nombre.toFixed(c.decimales ?? 2).replace('.', ',');
  return echapper(protegerFormule(c));
}

/** Fichier complet : BOM, en-têtes, puis une ligne par enregistrement. */
export function construireCsv(entetes, lignes) {
  return BOM + [entetes, ...lignes].map((l) => l.map(formaterCellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}

const date = (v) => (v ? dateFr(v) : '');

/**
 * Les en-têtes. À la place des colonnes de surcoût d'avant : « Coût de la hausse depuis le 01/01/.. (€) » et « (%) » pour chaque date de départ (`annees`). Les colonnes ajoutées depuis restent À LA FIN :
 * 062 « Nom court » ; 06/12/2026 « Articles en négociation » ; N4 (11/12/2026) « À relancer (jours) » : le nombre de jours quand le fournisseur est à relancer (7 jours et plus), sinon vide.
 */
export const entetesFournisseurs = (annees = anneesDesCouts()) => ['Fournisseur', 'SIREN', 'État', 'Nombre de factures', 'Dernière facture', 'Total dépensé HT (€)', ...entetesCout(annees), 'Remarque', 'Nom court', 'Articles en négociation', 'Sans nouvelles depuis (jours)', 'Articles à décider', 'Articles terminés', 'Avoir envisageable (€)', 'À relancer (jours)', `${TEXTES_COUT_RECENT.libelle} (€)`];

/** Le coût des hausses à écrire dans le fichier : { annees, coutDe(f, annee) }. `lus` : le résultat de lireCoutsFournisseurs. */
export const coutsPourCsv = (lus) => ({ annees: anneesDesCouts(lus), coutDe: (f, annee) => coutFournisseur(lus, f.fournisseurId, annee) });

/**
 * Une ligne par fournisseur donné (lignes de `fournisseursDepuis`) ; volontairement SANS coordonnées bancaires (l'export n'en contient jamais).
 * A35 : un fournisseur qui n'a encore aucun IBAN a lui aussi sa ligne, avec l'état vide. `couts` : { annees, coutDe } (coutsPourCsv) ; sans lui : colonnes vides, et « Remarque » le dit (règle du 02/12/2026 : jamais de texte dans une colonne de chiffres).
 */
export function fournisseursCsv(fournisseurs, couts = null, totaux = null, negociations = null) {
  const { annees, coutDe } = couts ?? coutsPourCsv({ lecture: 'panne' });
  const lignes = fournisseurs.flatMap((f) => {
    const cout = exportCout((annee) => coutDe(f, annee), annees);
    // « Articles en négociation » : le même nombre que la colonne de l'écran ; aucun (« – ») : case vide ; non lu : case vide et « Remarque » le dit. Écrit sur la première ligne du fournisseur seulement.
    const nbNegociation = negociations?.lues === true ? negociations.valeurDe(f) : null;
    const texteNegociation = nbNegociation > 0 ? String(nbNegociation) : '';
    const remarqueNegociation = negociations && negociations.lues !== true ? 'Articles en négociation, à décider et terminés : pas disponible pour l’instant' : '';
    // « Sans nouvelles depuis » : le nombre de jours de l'écran ; aucune négociation (ou nombre non lu, déjà dit) : case vide ; dates illisibles : case vide et « Remarque » le dit. Première ligne du fournisseur seulement.
    const inactivite = nbNegociation > 0 ? negociations.inactiviteDe?.(f) ?? null : null;
    const texteNouvelles = inactivite ? String(inactivite.jours) : '';
    const joursARelancer = inactivite?.aRelancer ? String(inactivite.jours) : ''; // N4 : seulement à partir de 7 jours
    const remarqueNouvelles = nbNegociation > 0 && !inactivite ? 'Sans nouvelles depuis : pas disponible pour l’instant' : '';
    const comptes = negociations?.lues === true ? negociations.comptesDe?.(f) : null;
    const [texteADecider, texteTermines] = [comptes?.aDecider, comptes?.termines].map((n) => (n > 0 ? String(n) : ''));
    // « Avoir envisageable » : le montant de l'écran (première ligne seulement) ; avec une négociation ouverte et sans montant complet, « Remarque » dit pourquoi.
    const avoir = nbNegociation > 0 ? negociations.avoirDe?.(f) ?? null : null;
    const montantAvoir = avoir?.total ?? null;
    const remarqueAvoir = !avoir ? '' : avoir.total === null ? `Avoir envisageable : ${avoir.pourquoi}` : avoir.nbSans ? `Avoir envisageable : ${texteSansCalcul(avoir.nbSans)}` : '';
    // « Coût de la hausse récente » : le montant de la vue « Négociations » (hausses à décider et en négociation).
    const recent = exportCoutRecent(negociations?.lues === true ? negociations.recentDe?.(f) : null);
    // Total dépensé : le montant EXACT (deux décimales) ; non lu ou non calculable : colonne VIDE, et « Remarque » dit pourquoi (même règle que le coût des hausses).
    // Le total n'est écrit que sur la PREMIÈRE ligne d'IBAN du fournisseur (une somme de la colonne dans Excel ne compte pas deux fois) ; les autres lignes le disent dans « Remarque ».
    const tot = totaux?.lus === true ? totaux.valeurDe(f) : null;
    // La période comptée est toujours dite (12 derniers mois par défaut), sauf « toutes les factures » où il n'y a rien à préciser.
    const periode = totaux?.lus === true && totaux.periode && totaux.periode !== TEXTE_TOUTES_FACTURES ? `Total dépensé : factures ${totaux.periode === TEXTE_12_MOIS ? 'des 12 derniers mois' : totaux.periode}` : '';
    const nSansDate = totaux?.lus === true && typeof totaux.sansDateDe === 'function' ? totaux.sansDateDe(f) : 0;
    const nApres = totaux?.lus === true && typeof totaux.apresDe === 'function' ? totaux.apresDe(f) : 0;
    const sansDate = [nApres > 0 ? `${nApres} facture${nApres > 1 ? 's' : ''} datée${nApres > 1 ? 's' : ''} après aujourd’hui non comptée${nApres > 1 ? 's' : ''}` : '', nSansDate > 0 ? `${nSansDate} facture${nSansDate > 1 ? 's' : ''} sans date lisible non comptée${nSansDate > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ; ');
    const fin = (premiere) => [premiere ? tot : null, ...cout.valeurs,
      [premiere ? (tot === null ? 'Total dépensé : pas disponible pour l’instant' : [periode, sansDate].filter(Boolean).join(' ; ')) : 'Total dépensé : voir la première ligne de ce fournisseur', cout.remarque, remarqueNegociation, remarqueNouvelles, premiere ? remarqueAvoir : '', premiere ? recent.remarque : ''].filter(Boolean).join(' ; ')];
    // 12/12/2026 : UNE ligne par fournisseur (le fichier n'a pas l'IBAN : une ligne par IBAN ne se distinguait pas) ; la colonne « État » est gardée, vide, pour ne pas décaler les suivantes.
    return [[f.nom, f.siren, '', f.nbFactures === null || f.nbFactures === undefined ? null : String(f.nbFactures), date(f.derniere), ...fin(true), f.nomCourt ?? '', texteNegociation, texteNouvelles, texteADecider, texteTermines, montantAvoir, joursARelancer, recent.valeur]];
  });
  return construireCsv(entetesFournisseurs(annees), lignes);
}

/** Les deux colonnes de la fin : à décider et terminés (« Articles en négociation » compte à négocier + en négociation, à sa place d'avant). */
export const comptesCsv = (ligne) => ({ aDecider: ligne?.statuts?.a_decider?.length ?? 0, termines: ligne?.statuts?.termine?.length ?? 0 });

export const nomFichierFournisseurs = (jour) => `fournisseurs-${jour}.csv`;
