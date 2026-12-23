// Le coût des hausses (carnets, migration 137) : les MOTS à dire à côté d'un chiffre, ou à la place d'un chiffre qui manque. UN seul fichier, lu par les écrans et par le serveur
// (copié par scripts/preparer-fonctions.js vers functions/partage/achats-cout-hausses-mots.js). Aucun import, aucun calcul : la base calcule (total_euros, pourcentage), ici on nomme.
// Exemple à 100 € : prix de référence 100 €, 10 unités achetées à 104 € : 40 €. Une valeur inconnue reste vide avec sa raison, jamais 0.

/** Les textes sans date ni nombre. */
export const MOTS_COUT_HAUSSES = Object.freeze({
  hors_unite: 'Achats facturés dans une autre unité : pas de comparaison possible.',
  sans_carnet: 'Négociation ouverte avant le nouveau calcul : pas de carnet.',
  sans_pourcentage: 'Pas d\'achat récent pour donner un pourcentage.',
  lecture_impossible: 'Le coût des hausses n\'a pas pu être lu. Réessaie.',
  article_sans_carnet: 'Le coût des hausses n\'est pas encore calculé pour cet article.',
  fournisseur_sans_carnet: 'Le coût des hausses n\'est pas encore calculé pour ce fournisseur.',
  pas_installe: 'Le coût des hausses n\'est pas encore installé dans la base de cette maison.',
  negociation_remplacee: 'Négociation remplacée : son carnet n\'est plus en vigueur.',
  aucune_hausse: 'Aucune hausse repérée sur cet article. Indique la date et le prix de référence.',
});

/** « AAAA-MM-JJ… » → « JJ/MM/AA » (le jour écrit, jamais décalé) ; illisible : « – ». */
export function dateCourte(jour) {
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(jour ?? ''));
  return x ? `${x[3]}/${x[2]}/${x[1].slice(2)}` : '–';
}

const vide = (v) => v === null || v === undefined || v === '';
/** Plusieurs raisons sur une ligne, chacune finie par un point. */
const reunir = (textes) => (textes.length < 2 ? textes[0] ?? null : textes.map((t) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' '));

/**
 * Les achats laissés de côté parce qu'ils sont facturés dans une autre unité ; null quand il n'y en a pas. Avec `ligne` (l'achat, tel que la base le range : unite_normalisee, date_achat)
 * et l'unité du carnet, un achat seul est nommé en entier ; sinon la phrase dit seulement combien.
 */
export function raisonNonComptes(nombre, { ligne = null, unite = null } = {}) {
  const n = Number(nombre);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (n > 1) return `${n} achats non comptés : facturés dans une autre unité.`;
  if (ligne && !vide(ligne.unite_normalisee) && !vide(unite) && dateCourte(ligne.date_achat) !== '–') {
    return `1 achat non compté : facturé en ${ligne.unite_normalisee} au lieu de ${unite} le ${dateCourte(ligne.date_achat)}.`;
  }
  return '1 achat non compté : facturé dans une autre unité.';
}

/**
 * La raison à dire pour UN carnet : une ligne de v_carnets_hausses ou de v_carnets_negociations (etat, date_depart ou date_reference, reference_date, total_euros, pourcentage,
 * nb_hors_unite, unite_normalisee). null quand il n'y a rien à expliquer. `ligneHorsUnite` : l'achat non compté, quand l'écran l'a lu. Un pourcentage ABSENT de la ligne (pas demandé) ne se dit pas ;
 * un pourcentage VIDE à côté d'un montant connu se dit.
 */
export function raisonCarnet(carnet, { ligneHorsUnite = null } = {}) {
  if (!carnet) return null;
  const depuis = dateCourte(carnet.date_depart ?? carnet.date_reference);
  switch (carnet.etat) {
    case 'aucun_achat': return `Aucun achat depuis le ${depuis} : rien à compter.`;
    case 'hors_unite': return MOTS_COUT_HAUSSES.hors_unite;
    case 'sans_prix': return `Aucun achat avant le ${depuis} : tape le prix de référence.`;
    case 'sans_carnet': return MOTS_COUT_HAUSSES.sans_carnet;
    default:
  }
  const textes = [];
  if (carnet.etat === 'premier_achat') textes.push(`Premier achat le ${dateCourte(carnet.reference_date)} : pas de prix avant cette date.`);
  if (carnet.etat === 'un_seul_achat') textes.push(`Un seul achat depuis le ${depuis} : pas de hausse à mesurer`);
  const nonComptes = raisonNonComptes(carnet.nb_hors_unite, { ligne: ligneHorsUnite, unite: carnet.unite_normalisee });
  if (nonComptes) textes.push(nonComptes);
  if (!vide(carnet.total_euros) && carnet.pourcentage === null) textes.push(MOTS_COUT_HAUSSES.sans_pourcentage);
  return reunir(textes);
}

/** La raison à dire pour le total d'UN fournisseur depuis une date (une ligne de v_carnets_hausses_fournisseurs) ; null quand le montant et le pourcentage sont là. Sans ligne : rien de rangé (pour `depuis`, si donnée). */
export function raisonFournisseur(ligne, depuis = null) {
  if (!ligne) return vide(depuis) ? MOTS_COUT_HAUSSES.fournisseur_sans_carnet : `Aucun coût calculé pour ce fournisseur depuis le ${dateCourte(depuis)}.`;
  if (vide(ligne.total_euros)) return `Aucun article avec un coût calculé depuis le ${dateCourte(ligne.date_depart)}.`;
  return vide(ligne.pourcentage) ? MOTS_COUT_HAUSSES.sans_pourcentage : null;
}
