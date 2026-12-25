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
