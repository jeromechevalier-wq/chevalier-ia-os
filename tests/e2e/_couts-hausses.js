// Machine à calculer les hausses (étapes 5 et 6) : lignes d'essai de v_carnets_hausses et v_carnets_hausses_fournisseurs, et la case « Coût de la hausse » dans une page. Années RELATIVES à l'année en cours : jamais écrites en dur.
export const AN = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date()));
export const AVANT = AN - 1;
export const depart = (annee) => `${annee}-01-01`;
export const jourCourt = (annee) => `01/01/${String(annee).slice(2)}`;
export const colonneCout = (annee) => `cout${annee}`;
export const libelleCout = (annee) => `Coût de la hausse depuis le ${jourCourt(annee)}`;
/** Une ligne de v_carnets_hausses. `total` null : article sans calcul (`etat` dit pourquoi). */
export const coutArticle = (id, annee, total, pourcentage, x = {}) => ({ article_fournisseur_id: id, fournisseur_id: null, sorte: 'annuel', date_depart: depart(annee), etat: total === null ? 'aucun_achat' : 'calcule', unite_normalisee: 'u', prix_reference: 100, reference_date: null,
  origine_reference: 'dernier_prix', total_euros: total, depense_ht: total === null ? null : 1000, pourcentage, nb_achats: total === null ? 0 : 3, nb_hors_unite: 0, ...x });
/** Une ligne de v_carnets_hausses_fournisseurs. */
export const coutFournisseur = (id, annee, total, pourcentage, x = {}) => ({ fournisseur_id: id, date_depart: depart(annee), total_euros: total, depense_ht: total === null ? null : 1000, pourcentage, nb_articles_calcules: total === null ? 0 : 2, nb_articles_sans_calcul: total === null ? 1 : 0, ...x });
/** Le texte d'une case sans les espaces spéciaux ni la bulle. */
export const texteCase = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
/** Une ligne de v_carnets_negociations (« Coût de la hausse récente »). `total` null : négociation sans carnet. */
export const avoirNegociation = (decision, article, fournisseur, total) => ({ decision_id: decision, article_fournisseur_id: article, fournisseur_id: fournisseur, carnet_id: total === null ? null : `k-${decision}`, etat: total === null ? 'sans_carnet' : 'calcule',
  date_reference: total === null ? null : depart(AN), date_arret: null, unite_normalisee: 'u', prix_reference: total === null ? null : 100, reference_date: null, total_euros: total, nb_hors_unite: 0 });
/**
 * Le bloc « Coût de la hausse » de la fiche d'un fournisseur (données inventées, exemple à 100 €) : { fournisseurs, mois, carnets, lignes }. Un sac à 100 € au 1er janvier de l'an dernier, 10 sacs à 106 €
 * en septembre (60 €), 10 à 110 € en octobre (100 €), 10 à 108 € en janvier de cette année (80 €) = 240 € ; depuis le 1er janvier de cette année (110 €) : −20 €.
 */
export function coutsFiche(id = 'fo1') {
  const achats = [[`${AVANT}-09-10`, 106, 60], [`${AVANT}-10-10`, 110, 100], [`${AN}-01-01`, 108, 80]];
  const carnet = (annee, prix, total) => ({ ...coutArticle('ar1', annee, total, 8, { fournisseur_id: id, unite_normalisee: 'sac', prix_reference: prix, reference_date: `${annee - 1}-11-10`, origine_reference: 'achat' }), carnet_id: `k-${id}-${annee}`, designation: 'Sac de mortier', reference: 'MO-25' });
  const ligne = (annee, i, montant) => ({ ligne_id: `l-${i}`, carnet_id: `k-${id}-${annee}`, facture_id: `fc-${i}`, date_achat: achats[i][0], quantite: 10, unite_normalisee: 'sac', prix_paye: achats[i][1], compte: true, raison: null, montant, archive_le: null });
  const mois = (annee, i, total) => ({ fournisseur_id: id, date_depart: depart(annee), mois: `${achats[i][0].slice(0, 7)}-01`, total_euros: total, total_quantite: 10, nb_achats: 1 });
  return {
    fournisseurs: [coutFournisseur(id, AVANT, 240, 8, { nb_articles_sans_calcul: 1 }), coutFournisseur(id, AN, -20, -1.8)],
    mois: [mois(AVANT, 0, 60), mois(AVANT, 1, 100), mois(AVANT, 2, 80), mois(AN, 2, -20)],
    carnets: [carnet(AVANT, 100, 240), carnet(AN, 110, -20)],
    lignes: [ligne(AVANT, 0, 60), ligne(AVANT, 1, 100), ligne(AVANT, 2, 80), ligne(AN, 2, -20)],
  };
}
