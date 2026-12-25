// Les chantiers inventés de la liste « Rentabilité » (RC3), sans Playwright : partagés par le faux réseau (_faux-rentabilite.js) et les tests de logique.

/** Une rangée de la vue pour la liste : `n` sert d'identifiant ; vendu null = non renseigné ; les chiffres sont ceux « de la base », jamais recalculés par l'écran. */
export const idDe = (n) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;
export const ligne = (n, x = {}) => {
  const vendu = x.vendu_ht === undefined ? 1000 : x.vendu_ht;
  const achats = x.achats_ht === undefined ? 300 : x.achats_ht;
  const marge = vendu === null ? null : vendu - achats;
  return {
    chantier_id: idDe(n), code: `CH-00${String(n).padStart(2, '0')}`, chantier: `Chantier ${n}`, client: `Client ${n}`, statut: 'en_cours', statut_fr: 'En cours', archive: false, mode: 'autonome',
    nb_factures_comptees: 1, main_oeuvre_ht: 0, heures: 0, marge_ht: marge, marge_pct: vendu === null ? null : Math.round((marge / vendu) * 1000) / 10,
    marge_etat: vendu === null ? 'vendu_absent' : achats === 0 ? 'aucun_cout' : 'ok', ...x, vendu_ht: vendu, achats_ht: achats,
  };
};
/** Cinq chantiers « en cours » (dont un suspendu et un en préparation), un terminé, un archivé. */
export const CHANTIERS = () => [
  ligne(1, { chantier: 'Chantier A', client: 'Client 1', vendu_ht: 48000, achats_ht: 14250 }),
  ligne(2, { chantier: 'Chantier B', client: 'Société Élan', vendu_ht: 32000, achats_ht: 30000, statut: 'suspendu', statut_fr: 'Suspendu' }),
  ligne(3, { chantier: 'Chantier C', client: 'Client 3', vendu_ht: null, achats_ht: 2100 }),
  ligne(4, { chantier: 'Chantier D', client: 'Client 4', vendu_ht: 21000, achats_ht: 22750 }),
  ligne(5, { chantier: 'Chantier E', client: 'Client 5', vendu_ht: 9800, achats_ht: 0, statut: 'en_preparation', statut_fr: 'En préparation' }),
  ligne(6, { chantier: 'Chantier F', client: 'Client 6', vendu_ht: 15400, achats_ht: 6400, statut: 'termine', statut_fr: 'Terminé' }),
  ligne(7, { chantier: 'Chantier G', client: 'Client 7', archive: true }),
];
