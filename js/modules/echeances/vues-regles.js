// Module Échéances : les vues de la liste et ce que chacune retient. Fichier SANS AUCUN IMPORT (il sera aussi recopié côté serveur) : logique pure.
export const VUE_DEPART = 'a-traiter';
export const VUES = Object.freeze([
  { id: 'toutes', nom: 'Toutes les échéances', phrase: 'toutes les échéances en cours' },
  { id: 'a-traiter', nom: 'À traiter', phrase: 'le rappel a commencé ou la date est passée' },
  { id: 'expirees', nom: 'Expirées', phrase: 'la date de fin est passée' },
  { id: 'ce-mois-ci', nom: 'Ce mois-ci', phrase: 'la date de fin tombe ce mois-ci' },
  { id: 'manquantes', nom: 'Manquantes', phrase: 'demandées mais pas encore enregistrées' },
  { id: 'sous-traitants', nom: 'Sous-traitants', phrase: 'ce qui concerne les sous-traitants' },
  { id: 'entreprise', nom: 'Entreprise', phrase: 'ce qui concerne l’entreprise' },
  { id: 'retirees', nom: 'Retirées', phrase: 'sorties des listes, rien n’est supprimé' },
].map((v) => Object.freeze(v)));

export const vueParId = (id) => VUES.find((v) => v.id === id) ?? null;

/** Une ligne « il manque » (aucune échéance enregistrée) au même format qu'une échéance. */
export function ligneManquante(m) {
  return {
    manquant: true, id: `manque:${m.document.id}:${m.concerne.id ?? ''}`, document: { ...m.document, duree_mois: null }, famille: m.famille, concerne: m.concerne,
    date_fin: null, sans_fin: false, rappel_jours: null, etat: 'manquant', jours: null, a_traiter: false, nb_fichiers: 0, test: false,
  };
}

/** Les lignes d'une vue. `donnees` = réponse de `echeances_lire_liste` ; `mois` = « AAAA-MM » du mois civil en cours. L'état et « à traiter » viennent du serveur, jamais recalculés. */
export function lignesDeVue(id, donnees, mois) {
  const fiches = donnees?.fiches ?? [];
  if (id === 'manquantes') return (donnees?.manquants ?? []).map(ligneManquante);
  if (id === 'retirees') return fiches.filter((f) => f.etat === 'retiree');
  const enCours = fiches.filter((f) => f.etat !== 'retiree' && f.etat !== 'remplacee');
  if (id === 'a-traiter') return enCours.filter((f) => f.a_traiter === true);
  if (id === 'expirees') return enCours.filter((f) => f.etat === 'expire');
  if (id === 'ce-mois-ci') return enCours.filter((f) => typeof f.date_fin === 'string' && f.date_fin.startsWith(mois));
  if (id === 'sous-traitants') return enCours.filter((f) => f.concerne.sorte === 'sous_traitant');
  if (id === 'entreprise') return enCours.filter((f) => f.concerne.sorte === 'entreprise');
  return enCours;
}

export const nomConcerne = (c) => (c?.sorte === 'entreprise' ? 'Entreprise' : c?.nom ?? '');

/** La date `iso` plus `mois` mois (le 31 devient le dernier jour du mois). */
export function ajouterMois(iso, mois) {
  if (!iso || !mois) return '';
  const [a, m, j] = iso.split('-').map(Number);
  const total = (m - 1) + mois;
  const annee = a + Math.floor(total / 12);
  const mm = (total % 12) + 1;
  const dernier = new Date(Date.UTC(annee, mm, 0)).getUTCDate();
  return `${annee}-${String(mm).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
}

/**
 * Les filtres communs à l'écran et à l'assistant : recherche, période de la date de fin, familles, ce que ça concerne, tests (tous cumulés).
 * `correspond` = la comparaison commune des recherches, passée en paramètre (ce fichier n'importe rien).
 */
export function filtrerCommun(lignes, { famille = [], concerne = '', dateDe = '', dateA = '', tests = '' }, recherche, correspond) {
  return lignes.filter((l) => correspond(recherche, [l.document.nom, l.famille.nom, nomConcerne(l.concerne)])
    && correspond(concerne, [nomConcerne(l.concerne)])
    && (!famille.length || famille.includes(l.famille.nom))
    && (!dateDe || (l.date_fin !== null && l.date_fin >= dateDe))
    && (!dateA || (l.date_fin !== null && l.date_fin <= dateA))
    && (!tests || (tests === 'seulement') === (l.test === true)));
}
