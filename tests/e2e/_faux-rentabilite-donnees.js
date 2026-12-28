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

/** L2 : les salariés (vue `v_ouvriers`) et le jeu d'une semaine (98 h, 3 884,00 €). Tout est inventé. */
export const idPersonne = (n) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`;
export const ouvrier = (n, nom, taux_ht, x = {}) => ({ personne_id: idPersonne(n), nom, taux_ht, taux_depuis_le: taux_ht === null ? null : '2026-09-01', taux_avant_ht: null, taux_avant_jusqu_au: null, nb_taux: taux_ht === null ? 0 : 1, ...x });
export const OUVRIERS = () => [
  ouvrier(3, 'Chef d\'équipe C', 46),
  ouvrier(1, 'Ouvrier A', 38),
  ouvrier(2, 'Ouvrier B', 38, { taux_depuis_le: '2026-11-01', taux_avant_ht: 36, taux_avant_jusqu_au: '2026-10-31', nb_taux: 2 }),
  ouvrier(4, 'Ouvrier D', null),
];
const plusJours = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Une case saisie : personne (n), chantier (n), jour, heures, taux. */
export const saisie = (personne, chantier, jour, heures, taux, x = {}) => ({ jour, chantier_id: idDe(chantier), personne_id: idPersonne(personne), personne: { 1: 'Ouvrier A', 2: 'Ouvrier B', 3: 'Chef d\'équipe C', 4: 'Ouvrier D' }[personne], heures, taux_ht: taux, cout_ht: Math.round(heures * taux * 100) / 100, compte: true, ...x });
export function SEMAINE(lundi) {
  const lignes = [[1, 1, 38, [8, 8, 8, 4]], [1, 2, 38, [0, 0, 0, 4, 7]], [2, 1, 38, [8, 8]], [2, 3, 38, [0, 0, 8, 8, 7]], [3, 3, 46, [4, 4, 4, 4, 4]]];
  return lignes.flatMap(([p, c, t, h]) => h.map((v, i) => (v ? saisie(p, c, plusJours(lundi, i), v, t) : null)).filter(Boolean));
}
