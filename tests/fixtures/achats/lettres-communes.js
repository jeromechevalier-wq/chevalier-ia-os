// C12 (relecture Fable de la PR 892) : UN jeu de données lu par les DEUX écrans (Statistiques > Prix et hausses, et la fenêtre « Groupe » des Articles), pour
// vérifier que la lettre de chaque fournisseur est la même des deux côtés (règle commune des lettres : par poids, la dépense sur la période de l'espace).
// Données ENTIÈREMENT FICTIVES (dépôt public). `jour(n)` : le jour civil décalé de n jours (« AAAA-MM-JJ »), donné par le test.
// Groupe « Planche sapin 27 » (r1) : a1 et a8 chez Bois du Sud, a2 chez Fer et Fils.

const FOURNISSEURS = { a1: 'Bois du Sud', a2: 'Fer et Fils', a8: 'Bois du Sud' };

/** Une ligne d'achat, avec les colonnes des deux écrans (v_td_prix_lignes). */
const ligne = (jour, id, article, jours, quantite, montant) => ({
  ligne_id: `lc-${id}`, facture_id: `fa-lc-${id}`, numero: `F-LC-${id}`, date_prix: jour(-jours), fournisseur: FOURNISSEURS[article], etablissement_id: null, nom_agence: null, ville: null,
  chantier_id: null, chantier: null, article_fournisseur_id: article, reference_fournisseur: null, designation: `Planche (${FOURNISSEURS[article]})`, unite: 'u', unite_normalisee: 'u',
  quantite, montant_ht: montant, prix_net: montant / quantite, article_reference_id: 'r1', libelle_reference: 'Planche sapin 27', unite_reference: 'u', coefficient: 1,
  prix_unite_reference: montant / quantite, rapproche: true, origine_rapprochement: 'valide',
});

/**
 * Deux cas : `poids` (dépenses différentes : a1 300 €, a2 200 €, a8 100 € → A = a1, B = a2, C = a8) et `egalite` (trois dépenses de 100 € : à égalité, le nom du
 * fournisseur puis l'identifiant → A = a1, B = a8 (Bois du Sud), C = a2 (Fer et Fils)). `attendu` : « id:lettre » dans l'ordre des lettres.
 */
export function lettresCommunes(jour) {
  return {
    poids: {
      lignes: [ligne(jour, 'p1', 'a1', 40, 10, 300), ligne(jour, 'p2', 'a2', 50, 10, 200), ligne(jour, 'p3', 'a8', 60, 10, 100)],
      attendu: ['a1:A', 'a2:B', 'a8:C'],
    },
    egalite: {
      lignes: [ligne(jour, 'e1', 'a1', 40, 10, 100), ligne(jour, 'e2', 'a2', 50, 10, 100), ligne(jour, 'e3', 'a8', 60, 10, 100)],
      attendu: ['a1:A', 'a8:B', 'a2:C'],
    },
  };
}

/** Les fiches d'articles (v_td_prix_evolution) de Prix et hausses pour ce groupe. */
export const fichesLettresCommunes = () => ['a1', 'a2', 'a8'].map((id) => ({ article_fournisseur_id: id, fournisseur: FOURNISSEURS[id], reference_fournisseur: null,
  designation: `Planche (${FOURNISSEURS[id]})`, unite: 'u', article_reference_id: 'r1', libelle_reference: 'Planche sapin 27', unite_reference: 'u', coefficient: 1, rapproche: true,
  origine_rapprochement: 'valide' }));
