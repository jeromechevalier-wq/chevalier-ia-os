// Module Achats « Fournisseurs » : fabrication du fichier CSV (Excel français). LOGIQUE PURE (aucun réseau, aucun écran), testée par node.
// Séparateur « ; », UTF-8 avec BOM, dates JJ/MM/AAAA. Le fichier ne contient que ce que la personne voit déjà : volontairement SANS coordonnées bancaires (aucun IBAN).
// PR A15-2 : l'écran montre une ligne par fournisseur ; le fichier garde UNE LIGNE PAR IBAN (sans l'IBAN lui-même), avec son état en mots du lexique IBAN.
import { dateFr, LIBELLE_ETAT_FOURNISSEUR, TEXTE_12_MOIS, TEXTE_TOUTES_FACTURES } from './logique.js';
import { montantsFournisseur, raisonsFournisseur } from '../achatscommun/surcout-fournisseurs.js';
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
  return echapper(protegerFormule(c));
}

/** Fichier complet : BOM, en-têtes, puis une ligne par enregistrement. */
export function construireCsv(entetes, lignes) {
  return BOM + [entetes, ...lignes].map((l) => l.map(formaterCellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}

const date = (v) => (v ? dateFr(v) : '');

export const ENTETES_FOURNISSEURS = Object.freeze(['Fournisseur', 'SIREN', 'État', 'Nombre de factures', 'Dernière facture', 'Total dépensé HT (€)', 'Surcoût sur un an au dernier prix (€)', 'Surcoût sur un an au prix moyen (€)', 'Remarque', 'Nom court', 'Articles en négociation', 'Sans nouvelles depuis (jours)', 'Articles à décider', 'Articles terminés', 'Avoir envisageable (€)', 'Hausse sur un an (€)', 'À relancer (jours)']); // N4 (11/12/2026) : « À relancer (jours) » À LA FIN : le nombre de jours quand le fournisseur est à relancer (7 jours et plus), sinon vide. 062 : « Nom court » puis (06/12/2026) « Articles en négociation » À LA FIN (les colonnes déjà utilisées ne bougent pas) ; vide = pas de nom court ; aucun article en négociation, ou nombre non lu

/**
 * Idée 33 : les deux colonnes de surcoût d'un fournisseur : le montant EXACT (deux décimales, virgule). Règle du 02/12/2026 (cas 3 de docs/consignes-ui.md) : jamais de texte dans une colonne
 * de chiffres ; un montant absent laisse sa colonne VIDE et la dernière colonne, « Remarque », dit pourquoi en toutes lettres (F1 à F5, les mêmes mots que l'écran et l'assistant).
 * Rend [dernier, moyen, remarque]. `surcouts` : { lues, ligneDe(f), periodeMois } ; sans lecture (`lues` faux : vue absente, panne) : « pas disponible pour l'instant » (F4).
 */
export function cellulesSurcoutCsv(f, surcouts) {
  const lues = surcouts?.lues === true;
  const ligne = lues ? surcouts.ligneDe(f) : null;
  const m = lues ? montantsFournisseur(ligne) : null;
  const r = raisonsFournisseur(ligne, { vueLue: lues, periodeMois: surcouts?.periodeMois ?? null });
  // Un zéro CONNU (« 0 € (le moins cher) ») écrit 0 dans la colonne de chiffres (la remarque garde ses mots) ; la colonne ne reste vide que si la valeur manque.
  const zeroConnu = (raison) => /^0\s€/.test(String(raison?.texte ?? ''));
  const cellule = (montant, raison) => (montant ? montant.exact : zeroConnu(raison) ? 0 : '');
  const dernier = m?.dernier ?? null, moyen = m?.moyen ?? null;
  const pourquoi = (montant, raison, libelle) => (montant ? '' : `${libelle} : ${raison?.texte ?? 'pas disponible pour l’instant'}`);
  // Les deux montants manquent pour la même raison : elle n'est écrite qu'une fois.
  const remarque = !dernier && !moyen && r.dernier?.texte === r.moyen?.texte ? `Surcoût : ${r.dernier?.texte ?? 'pas disponible pour l’instant'}`
    : [pourquoi(dernier, r.dernier, 'Surcoût au dernier prix'), pourquoi(moyen, r.moyen, 'Surcoût au prix moyen')].filter(Boolean).join(' ; ');
  return [cellule(dernier, r.dernier), cellule(moyen, r.moyen), remarque];
}

/**
 * Une ligne par IBAN des fournisseurs donnés (lignes de `fournisseursDepuis`) ; volontairement SANS coordonnées bancaires (l'export n'en contient jamais).
 * A35 : un fournisseur qui n'a encore aucun IBAN a lui aussi sa ligne, avec l'état vide. Idée 33 : le surcoût du fournisseur est répété sur chacune de ses lignes.
 */
export function fournisseursCsv(fournisseurs, surcouts = null, totaux = null, negociations = null) {
  const lignes = fournisseurs.flatMap((f) => {
    const sur = cellulesSurcoutCsv(f, surcouts);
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
    const hausse = negociations?.lues === true ? negociations.hausseDe?.(f) ?? null : null;
    const montantHausse = hausse?.valeur ?? null;
    const aUneNegociation = nbNegociation > 0 || comptes?.aDecider > 0 || comptes?.termines > 0;
    const remarqueHausse = hausse && aUneNegociation && hausse.remarque ? `Hausse sur un an : ${hausse.remarque}` : '';
    // Total dépensé : le montant EXACT (deux décimales) ; non lu ou non calculable : colonne VIDE, et « Remarque » dit pourquoi (même règle que le surcoût).
    // Le total n'est écrit que sur la PREMIÈRE ligne d'IBAN du fournisseur (une somme de la colonne dans Excel ne compte pas deux fois) ; les autres lignes le disent dans « Remarque ».
    const tot = totaux?.lus === true ? totaux.valeurDe(f) : null;
    const [dernier, moyen, remarque] = sur;
    // La période comptée est toujours dite (12 derniers mois par défaut), sauf « toutes les factures » où il n'y a rien à préciser.
    const periode = totaux?.lus === true && totaux.periode && totaux.periode !== TEXTE_TOUTES_FACTURES ? `Total dépensé : factures ${totaux.periode === TEXTE_12_MOIS ? 'des 12 derniers mois' : totaux.periode}` : '';
    const nSansDate = totaux?.lus === true && typeof totaux.sansDateDe === 'function' ? totaux.sansDateDe(f) : 0;
    const nApres = totaux?.lus === true && typeof totaux.apresDe === 'function' ? totaux.apresDe(f) : 0;
    const sansDate = [nApres > 0 ? `${nApres} facture${nApres > 1 ? 's' : ''} datée${nApres > 1 ? 's' : ''} après aujourd’hui non comptée${nApres > 1 ? 's' : ''}` : '', nSansDate > 0 ? `${nSansDate} facture${nSansDate > 1 ? 's' : ''} sans date lisible non comptée${nSansDate > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ; ');
    const fin = (premiere) => [premiere ? tot : null, dernier, moyen,
      [premiere ? (tot === null ? 'Total dépensé : pas disponible pour l’instant' : [periode, sansDate].filter(Boolean).join(' ; ')) : 'Total dépensé : voir la première ligne de ce fournisseur', remarque, remarqueNegociation, remarqueNouvelles, premiere ? remarqueAvoir : '', premiere ? remarqueHausse : ''].filter(Boolean).join(' ; ')];
    return f.ibans.length
      ? f.ibans.map((l, i) => [f.nom, f.siren, LIBELLE_ETAT_FOURNISSEUR[l.etat], l.nbFactures === null ? null : String(l.nbFactures), date(l.derniere), ...fin(i === 0), f.nomCourt ?? '', i === 0 ? texteNegociation : '', i === 0 ? texteNouvelles : '', i === 0 ? texteADecider : '', i === 0 ? texteTermines : '', i === 0 ? montantAvoir : null, i === 0 ? montantHausse : null, i === 0 ? joursARelancer : ''])
      : [[f.nom, f.siren, null, null, '', ...fin(true), f.nomCourt ?? '', texteNegociation, texteNouvelles, texteADecider, texteTermines, montantAvoir, montantHausse, joursARelancer]];
  });
  return construireCsv(ENTETES_FOURNISSEURS, lignes);
}

/** Les deux colonnes de la fin : à décider et terminés (« Articles en négociation » compte à négocier + en négociation, à sa place d'avant). */
export const comptesCsv = (ligne) => ({ aDecider: ligne?.statuts?.a_decider?.length ?? 0, termines: ligne?.statuts?.termine?.length ?? 0 });

export const nomFichierFournisseurs = (jour) => `fournisseurs-${jour}.csv`;
