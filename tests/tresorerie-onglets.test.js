// Module Trésorerie, PR 3 : LES RÈGLES du tableau (fonctions pures de functions/src/base/tresorerie-onglets.js). Aucune base, aucun réseau, aucune horloge : « aujourd'hui » est un
// paramètre ; les dates sont fixes (dont le dernier jour du mois, le 31 décembre et le 1er janvier). Données inventées : « Société A », montants 100 / 1 000 € (en centimes).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { construireTableau, MoisHorsPlage, PREMIER_MOIS, MOIS_A_VENIR_MAX, MOIS_DATE_INVRAISEMBLABLE, ajouterMois, JOURS_PROCHE, VUES, nbFactures } from '../functions/src/base/tresorerie-onglets.js';

const AUJ = '2026-12-15';
let n = 0;
/** Une ligne brute de la vue (montants en centimes, dates en texte). Par défaut : une facture fournisseur de 100 €, à payer le 20/12/2026. */
function ligne(sur = {}) {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`,
    date_piece: '2026-12-01', montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement',
    delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
}
const tableau = (lignes, ou = {}) => construireTableau(lignes, { aujourdhui: AUJ, ...ou });
const dans = (lignes, mois) => tableau(lignes, { mois }).lignes;
const ids = (lignes) => lignes.map((x) => x.echeance_id);
/** La première ligne d'une échéance, lue dans SON mois (sans échéance : le mois courant). */
const sonMois = (lignes, ajd = AUJ) => (lignes[0].date_echeance ? lignes[0].date_echeance.slice(0, 7) : ajd.slice(0, 7));
const premiere = (lignes, ajd = AUJ) => construireTableau(lignes, { aujourdhui: ajd, mois: sonMois(lignes, ajd) }).lignes[0];
const moisAvecLigne = (lignes, id) => tableau(lignes).onglets.filter((o) => dans(lignes, o.mois).some((x) => x.echeance_id === id)).map((o) => o.mois);

describe('T-PR3.1 onglets', () => {
  test('T-PR3.1 onglets : de 2026-01 au mois courant, jamais moins que le mois courant', () => {
    const t = tableau([]);
    assert.equal(t.onglets[0].mois, PREMIER_MOIS);
    assert.equal(t.onglets.at(-1).mois, '2026-12');
    assert.equal(t.onglets.length, 12);
    assert.equal(t.mois_courant, '2026-12');
    assert.equal(t.mois, '2026-12');
  });
  test('T-PR3.1 onglets : jusqu\'à la dernière échéance connue (payée ou non)', () => {
    const t = tableau([ligne({ date_echeance: '2027-03-10', date_saisie: '2027-03-10' }), ligne({ date_echeance: '2027-05-02', date_saisie: '2027-05-02', regle_le: '2027-05-02' })]);
    assert.equal(t.onglets.at(-1).mois, '2027-05');
  });
  test('T-PR3.1 onglets : une échéance non payée d\'avant 2026 apparaît dès janvier 2026', () => {
    const l = ligne({ date_echeance: '2025-11-30', date_saisie: '2025-11-30' });
    assert.deepEqual(moisAvecLigne([l], l.echeance_id).slice(0, 2), ['2026-01', '2026-02']);
    assert.equal(tableau([l]).onglets.some((o) => o.mois < PREMIER_MOIS), false);
  });
  test('T-PR3.1 onglets : plus de 24 mois après, plafonné ; la ligne est dans le dernier onglet, avec « date à vérifier »', () => {
    const l = ligne({ date_echeance: '2206-04-10', date_saisie: null, date_lue: '2206-04-10' });
    const t = tableau([l]);
    assert.equal(t.onglets.at(-1).mois, ajouterMois('2026-12', MOIS_A_VENIR_MAX));
    assert.equal(t.onglets.length, 12 + MOIS_A_VENIR_MAX);
    const derniere = dans([l], t.onglets.at(-1).mois);
    assert.equal(derniere.length, 1);
    assert.equal(derniere[0].echeance, '2206-04-10');
    assert.equal(derniere[0].date_a_verifier, true);
  });
  test('T-PR3.1 onglets : un mois hors des onglets est refusé', () => {
    assert.throws(() => tableau([], { mois: '2025-12' }), MoisHorsPlage);
    assert.throws(() => tableau([], { mois: '2031-01' }), MoisHorsPlage);
  });
  test('T-PR3.1 onglets : si « aujourd\'hui » est avant le premier onglet (cas d\'essai), le mois courant est ramené dans la plage', () => {
    const t = construireTableau([], { aujourdhui: '2025-06-10' });
    assert.equal(t.mois_courant, PREMIER_MOIS);
    assert.equal(t.onglets[0].mois, PREMIER_MOIS);
  });
});

describe('T-PR3.2 à T-PR3.6 : où une ligne est montrée', () => {
  test('T-PR3.2 impayée reportée : 100 € échue le 30/09, on est en décembre : septembre à décembre, pas janvier ; IMPAYÉ ; comptée UNE fois', () => {
    const l = ligne({ date_echeance: '2026-09-30', date_saisie: '2026-09-30' });
    assert.deepEqual(moisAvecLigne([l], l.echeance_id), ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.equal(dans([l], '2026-09')[0].report, false);
    for (const m of ['2026-10', '2026-11', '2026-12']) assert.equal(dans([l], m)[0].report, true, m);
    assert.equal(dans([l], '2026-12')[0].etat, 'impaye');
    const t = tableau([l]);
    assert.deepEqual(t.boutons.en_retard, { nb: 1, total: 10000 });
    assert.deepEqual(t.bandeau, { nb: 1, total: 10000 });
    assert.deepEqual(t.etiquette, undefined);
    assert.equal(t.lignes[0].etiquette.type, 'retard');
    assert.equal(t.lignes[0].etiquette.jours, 76);
  });
  test('T-PR3.3 à venir : son mois seulement ; plus tard dans le mois courant : « à payer » (pas IMPAYÉ), pas de report', () => {
    const futur = ligne({ date_echeance: '2027-02-10', date_saisie: '2027-02-10' });
    assert.deepEqual(moisAvecLigne([futur], futur.echeance_id), ['2027-02']);
    const tard = ligne({ date_echeance: '2026-12-31', date_saisie: '2026-12-31' });
    assert.deepEqual(moisAvecLigne([tard], tard.echeance_id), ['2026-12']);
    const x = dans([tard], '2026-12')[0];
    assert.equal(x.etat, 'a_payer');
    assert.equal(x.report, false);
  });
  test('T-PR3.3 à venir : le jour même n\'est pas en retard', () => {
    const l = ligne({ date_echeance: AUJ, date_saisie: AUJ });
    assert.equal(tableau([l]).lignes[0].etat, 'a_payer');
    assert.deepEqual(tableau([l]).lignes[0].etiquette, { type: 'a_venir', jours: 0 });
  });
  test('T-PR3.4 sans date : onglet du mois courant seulement, à sa place dans l\'ordre, jamais en retard, comptée dans « Sans date »', () => {
    const sans = ligne({ nom: 'Société A', date_echeance: null, date_saisie: null, date_lue: null });
    const avant = ligne({ nom: 'Société A', date_echeance: '2026-12-20', date_saisie: '2026-12-20' });
    const apres = ligne({ nom: 'Société B', date_echeance: '2026-12-18', date_saisie: '2026-12-18' });
    assert.deepEqual(moisAvecLigne([sans], sans.echeance_id), ['2026-12']);
    const t = tableau([sans, apres, avant]);
    assert.deepEqual(ids(t.lignes), [avant.echeance_id, sans.echeance_id, apres.echeance_id]);   // pas remontée en haut : elle suit les autres lignes de sa société
    assert.equal(t.lignes[1].etat, 'a_payer');
    assert.equal(t.lignes[1].etiquette, null);
    assert.deepEqual(t.boutons.sans_date, { nb: 1, total: 10000 });
    assert.equal(t.boutons.en_retard.nb, 0);
  });
  test('T-PR3.5 payée en retard : échéance en septembre, payée en décembre : septembre (PAYÉ, « payée en déc. ») et décembre, pas octobre ni novembre', () => {
    const l = ligne({ date_echeance: '2026-09-30', date_saisie: '2026-09-30', regle_le: '2026-12-05' });
    assert.deepEqual(moisAvecLigne([l], l.echeance_id), ['2026-09', '2026-12']);
    const sept = dans([l], '2026-09')[0];
    assert.equal(sept.etat, 'paye');
    assert.equal(sept.paye_en, '2026-12');
    assert.equal(dans([l], '2026-12')[0].paye_en, null);
    assert.equal(dans([l], '2026-12')[0].etat, 'paye');
    assert.equal(sept.etiquette, null);
  });
  test('T-PR3.5 payée : même mois = une seule fois ; payée avant son mois = les deux mois ; payée sans échéance = le mois du paiement ; avant le premier onglet = rien', () => {
    const memeMois = ligne({ date_echeance: '2026-12-10', date_saisie: '2026-12-10', regle_le: '2026-12-12' });
    assert.deepEqual(moisAvecLigne([memeMois], memeMois.echeance_id), ['2026-12']);
    const avance = ligne({ date_echeance: '2027-01-20', date_saisie: '2027-01-20', regle_le: '2026-12-02' });
    assert.deepEqual(moisAvecLigne([avance], avance.echeance_id), ['2026-12', '2027-01']);
    assert.equal(dans([avance], '2027-01')[0].paye_en, '2026-12');
    const sansEcheance = ligne({ date_echeance: null, date_saisie: null, regle_le: '2026-11-04' });
    assert.deepEqual(moisAvecLigne([sansEcheance], sansEcheance.echeance_id), ['2026-11']);
    const ancienne = ligne({ date_echeance: '2025-10-10', date_saisie: '2025-10-10', regle_le: '2025-11-05' });
    assert.deepEqual(moisAvecLigne([ancienne], ancienne.echeance_id), []);
    const ancienneReglee2026 = ligne({ date_echeance: '2025-10-10', date_saisie: '2025-10-10', regle_le: '2026-02-05' });
    assert.deepEqual(moisAvecLigne([ancienneReglee2026], ancienneReglee2026.echeance_id), ['2026-02']);
  });
  test('T-PR3.5 payée : « REÇU » pour une ligne en +, avec sa mention', () => {
    const l = ligne({ sens: 'client', montant_signe: 10000, date_echeance: '2026-09-30', date_saisie: '2026-09-30', regle_le: '2026-12-05' });
    assert.equal(dans([l], '2026-09')[0].etat, 'recu');
    assert.equal(dans([l], '2026-09')[0].paye_en, '2026-12');
  });
  test('T-PR3.6 délégation en cours : reportée, jamais en retard ni IMPAYÉ, hors du total à payer, comptée dans le total Délégation', () => {
    const d = ligne({ delegation: true, date_echeance: '2026-10-10', date_saisie: '2026-10-10' });
    assert.deepEqual(moisAvecLigne([d], d.echeance_id), ['2026-10', '2026-11', '2026-12']);
    const t = tableau([d]);
    assert.equal(t.lignes[0].etat, 'delegation');
    assert.equal(t.lignes[0].etiquette, null);
    assert.equal(t.boutons.en_retard.nb, 0);
    assert.equal(t.boutons.a_payer.nb, 0);
    assert.deepEqual(t.totaux, { a_payer: 0, a_recevoir: 0, delegation: 10000 });
    assert.ok(t.lignes[0].boutons.includes('delegation'));
  });
  test('T-PR3.6 délégation avec un avoir : le total Délégation est NET (l\'avoir se retire au lieu de s\'ajouter)', () => {
    // Données inventées : 6 factures (montants négatifs, 7 000 € en tout) + 1 avoir de 300 € (montant positif), toutes en délégation dans le même mois.
    // Somme brute des valeurs absolues (le bug) : 7 300 € ; total net attendu : 6 700 €.
    const factures = [100000, 200000, 150000, 50000, 120000, 80000].map((c) => ligne({ nom: 'Fournisseur L', delegation: true, montant_signe: -c }));
    const avoir = ligne({ nom: 'Fournisseur L', delegation: true, avoir: true, montant_signe: 30000 });
    const t = tableau([...factures, avoir]);
    assert.equal(t.lignes.filter((x) => x.etat === 'delegation').length, 7, 'l\'avoir est bien une ligne de délégation');
    assert.equal(factures.reduce((s, x) => s - x.montant_signe, 0), 700000, 'jeu : 7 000 € de factures');
    assert.equal(t.totaux.delegation, 670000, 'total net : 7 000 € − 300 € = 6 700 €');
    assert.equal(t.totaux.a_payer, 0);
    assert.equal(t.totaux.a_recevoir, 0, 'un avoir en délégation n\'est pas « à recevoir »');
  });
  test('T-PR3.6 délégation : une ligne CLIENT marquée délégation n\'entre pas dans le total (seules les lignes fournisseur comptent)', () => {
    // Données inventées : une facture fournisseur de 1 000 € en délégation + une facture client de 500 € marquée délégation par erreur.
    const f = ligne({ delegation: true, montant_signe: -100000 });
    const c = ligne({ nom: 'Client B', sens: 'client', delegation: true, montant_signe: 50000 });
    const t = tableau([f, c]);
    assert.equal(t.totaux.delegation, 100000, 'la ligne client est exclue : 1 000 €');
    assert.deepEqual(t.lignes.map((x) => x.sens).sort(), ['client', 'fournisseur'], 'le sens est donné avec la ligne (pas affiché)');
  });
  test('T-PR3.6 délégation : un mois avec seulement un avoir donne un total NÉGATIF, montré tel quel', () => {
    const a = ligne({ delegation: true, avoir: true, montant_signe: 30000 });
    assert.equal(tableau([a]).totaux.delegation, -30000, 'un avoir seul : − 300 €');
  });
  test('T-PR3.6 délégation réglée par le client : visible dans son mois et celui du règlement, ne se reporte plus', () => {
    const d = ligne({ delegation: true, date_echeance: '2026-09-30', date_saisie: '2026-09-30', delegation_payee_le: '2026-11-12' });
    assert.deepEqual(moisAvecLigne([d], d.echeance_id), ['2026-09', '2026-11']);
    assert.equal(dans([d], '2026-09')[0].etat, 'delegation_reglee');
    assert.equal(dans([d], '2026-09')[0].regle_le, '2026-11-12');
    assert.deepEqual(tableau([d]).totaux, { a_payer: 0, a_recevoir: 0, delegation: 0 });
  });
});

describe('T-PR3.7 signes et états', () => {
  test('T-PR3.7 les quatre signes : facture fournisseur −100 « à payer » ; avoir fournisseur +100 « à recevoir » ; facture client +100 « à recevoir » ; avoir client −100 « à payer »', () => {
    const f = ligne({ montant_signe: -10000 });
    const avoirF = ligne({ montant_signe: 10000, avoir: true });
    const c = ligne({ sens: 'client', montant_signe: 10000 });
    const avoirC = ligne({ sens: 'client', montant_signe: -10000, avoir: true });
    const t = tableau([f, avoirF, c, avoirC]);
    const etat = (x) => t.lignes.find((y) => y.echeance_id === x.echeance_id).etat;
    assert.equal(etat(f), 'a_payer');
    assert.equal(etat(avoirF), 'a_recevoir');
    assert.equal(etat(c), 'a_recevoir');
    assert.equal(etat(avoirC), 'a_payer');
    assert.equal(t.lignes.find((y) => y.echeance_id === avoirF.echeance_id).montant, 10000);   // le signe vient de la base, jamais recalculé
    assert.equal(t.lignes.find((y) => y.echeance_id === f.echeance_id).montant, -10000);
  });
  test('T-PR3.7 une facture client +100 dont l\'échéance est passée reste « à recevoir » avec « N j » rouge, jamais IMPAYÉ, et se reporte', () => {
    const c = ligne({ sens: 'client', montant_signe: 10000, date_echeance: '2026-10-05', date_saisie: '2026-10-05' });
    assert.deepEqual(moisAvecLigne([c], c.echeance_id), ['2026-10', '2026-11', '2026-12']);
    const x = dans([c], '2026-12')[0];
    assert.equal(x.etat, 'a_recevoir');
    assert.equal(x.report, true);
    assert.equal(x.etiquette.type, 'retard');
    const t = tableau([c]);
    assert.equal(t.boutons.en_retard.nb, 0);   // « En retard » = ce qu'on doit payer
    assert.equal(t.boutons.a_recevoir.nb, 1);
  });
  test('T-PR3.7 un mois passé montre IMPAYÉ avec ses jours de retard', () => {
    const l = ligne({ date_echeance: '2026-09-30', date_saisie: '2026-09-30' });
    const x = dans([l], '2026-09')[0];
    assert.equal(x.etat, 'impaye');
    assert.equal(x.etiquette.jours, 76);
  });
});

describe('T-PR3.8 étiquettes', () => {
  const etiq = (sur) => premiere([ligne(sur)]).etiquette;
  test('T-PR3.8 retard « N j », y compris un client en retard', () => {
    assert.deepEqual(etiq({ date_echeance: '2026-12-10', date_saisie: '2026-12-10' }), { type: 'retard', jours: 5 });
    assert.deepEqual(etiq({ sens: 'client', montant_signe: 10000, date_echeance: '2026-12-10', date_saisie: '2026-12-10' }), { type: 'retard', jours: 5 });
  });
  test('T-PR3.8 à venir : « dans 4 j », « dans 30 j », « aujourd\'hui »', () => {
    assert.deepEqual(etiq({ date_echeance: '2026-12-19', date_saisie: '2026-12-19' }), { type: 'a_venir', jours: 4 });
    assert.deepEqual(etiq({ date_echeance: '2027-01-14', date_saisie: '2027-01-14' }), { type: 'a_venir', jours: 30 });
    assert.deepEqual(etiq({ date_echeance: AUJ, date_saisie: AUJ }), { type: 'a_venir', jours: 0 });
  });
  test('T-PR3.8 payée, délégation, sans date : aucune étiquette', () => {
    assert.equal(etiq({ regle_le: '2026-12-01' }), null);
    assert.equal(etiq({ delegation: true }), null);
    assert.equal(etiq({ date_echeance: null, date_saisie: null }), null);
  });
  test('T-PR3.8 lettre de change à 30 jours ou moins : « traite » ; au-delà : étiquette normale ; échue : retard', () => {
    assert.deepEqual(etiq({ moyen: 'traite', date_echeance: '2027-01-14', date_saisie: '2027-01-14' }), { type: 'traite', jours: 30 });
    assert.deepEqual(etiq({ moyen: 'traite', date_echeance: '2027-01-15', date_saisie: '2027-01-15' }), { type: 'a_venir', jours: 31 });
    assert.deepEqual(etiq({ moyen: 'traite', date_echeance: AUJ, date_saisie: AUJ }), { type: 'traite', jours: 0 });
    assert.deepEqual(etiq({ moyen: 'traite', date_echeance: '2026-12-10', date_saisie: '2026-12-10' }), { type: 'retard', jours: 5 });
    assert.equal(etiq({ moyen: 'traite', regle_le: '2026-12-01' }), null);
    assert.deepEqual(etiq({ moyen: 'traite', sens: 'client', montant_signe: 10000, date_echeance: '2026-12-27', date_saisie: '2026-12-27' }), { type: 'traite', jours: 12, recevoir: true }, 'une lettre de change à encaisser le dit');
  });
  test('T-PR3.8 les jours se comptent sur les dates de Paris données (31 décembre, 1er janvier, fin de mois)', () => {
    assert.deepEqual(premiere([ligne({ date_echeance: '2027-01-01', date_saisie: '2027-01-01' })], '2026-12-31').etiquette, { type: 'a_venir', jours: 1 });
    assert.deepEqual(premiere([ligne({ date_echeance: '2026-12-31', date_saisie: '2026-12-31' })], '2027-01-01').etiquette, { type: 'retard', jours: 1 });
    assert.deepEqual(premiere([ligne({ date_echeance: '2026-03-01', date_saisie: '2026-03-01' })], '2026-02-28').etiquette, { type: 'a_venir', jours: 1 });
  });
});

describe('T-PR3.9 et T-PR3.10 boutons et totaux (jeu chiffré, 100 €)', () => {
  // Décembre 2026 : une impayée de 100 (septembre), une à payer de 100 (dans 5 jours, urgente), une cotisation de 100, une TVA de 100, une à recevoir de 100,
  // une délégation de 100, une payée de 100, une sans date de 100 ; plus une ligne d'octobre prochain (autre mois) pour prouver que le mois seul compte.
  const jeu = () => [
    ligne({ nom: 'Société A', date_echeance: '2026-09-30', date_saisie: '2026-09-30' }),
    ligne({ nom: 'Société B', date_echeance: '2026-12-20', date_saisie: '2026-12-20', urgent: true }),
    ligne({ nom: 'Société C', famille: 'cotisations', date_echeance: '2026-12-25', date_saisie: '2026-12-25' }),
    ligne({ nom: 'Société D', famille: 'tva', date_echeance: '2026-12-26', date_saisie: '2026-12-26' }),
    ligne({ nom: 'Société E', sens: 'client', montant_signe: 10000, date_echeance: '2026-12-27', date_saisie: '2026-12-27' }),
    ligne({ nom: 'Société F', delegation: true, date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
    ligne({ nom: 'Société G', date_echeance: '2026-12-02', date_saisie: '2026-12-02', regle_le: '2026-12-03' }),
    ligne({ nom: 'Société H', date_echeance: null, date_saisie: null, urgent: true }),
    ligne({ nom: 'Société I', date_echeance: '2027-02-10', date_saisie: '2027-02-10', urgent: true }),
  ];
  test('T-PR3.9 boutons : En retard, Sans date, Tout « complet », Urgent, À payer, À recevoir, Cotisations, TVA ⊂ À payer', () => {
    const b = tableau(jeu()).boutons;
    assert.deepEqual(b.en_retard, { nb: 1, total: 10000 });                  // tous les mois, à payer seulement, hors délégation
    assert.deepEqual(b.sans_date, { nb: 1, total: 10000 });                  // tous les mois : la part à payer seulement
    assert.deepEqual(b.tout, { nb: 8 });                                     // décembre : 8 lignes (la 9e est en février 2027)
    assert.deepEqual(b.urgent, { nb: 2, total: 20000 });                     // le mois affiché : B et H (I est en février)
    assert.deepEqual(b.a_payer, { nb: 5, total: 50000 });                    // A (reportée), B, C, D, H
    assert.deepEqual(b.a_recevoir, { nb: 1, total: 10000 });
    assert.deepEqual(b.cotisations, { nb: 1, total: 10000 });
    assert.deepEqual(b.tva, { nb: 1, total: 10000 });
    assert.ok(b.cotisations.nb + b.tva.nb <= b.a_payer.nb);
  });
  test('T-PR3.9 boutons : ceux du mois affiché ne comptent pas les autres onglets ; « En retard » les compte tous', () => {
    const t = tableau(jeu(), { mois: '2027-02' });
    assert.deepEqual(t.boutons.tout, { nb: 1 });
    assert.deepEqual(t.boutons.urgent, { nb: 1, total: 10000 });
    assert.deepEqual(t.boutons.en_retard, { nb: 1, total: 10000 });
    assert.equal(t.boutons.a_payer.nb, 1);
  });
  test('T-PR3.9 les vues « En retard » et « Sans date » listent tous les mois, une ligne chacune', () => {
    const retard = tableau(jeu(), { vue: 'en_retard' });
    assert.equal(retard.lignes.length, 1);
    assert.equal(retard.lignes[0].echeance, '2026-09-30');
    const sans = tableau(jeu(), { vue: 'sans_date' });
    assert.equal(sans.lignes.length, 1);
    assert.equal(sans.lignes[0].sans_date, true);
  });
  test('T-PR3.9 chaque ligne dit à quels boutons elle appartient (l\'écran filtre par appartenance)', () => {
    const t = tableau(jeu());
    const parNom = (nom) => t.lignes.find((x) => x.nom === nom).boutons;
    assert.deepEqual(parNom('Société B'), ['tout', 'urgent', 'a_payer', 'a_payer_7j']);   // B (16/12) : à payer dans 5 jours, donc aussi « À payer sous 7 jours »
    assert.deepEqual(parNom('Société C'), ['tout', 'a_payer', 'cotisations']);
    assert.deepEqual(parNom('Société D'), ['tout', 'a_payer', 'tva']);
    assert.deepEqual(parNom('Société E'), ['tout', 'a_recevoir']);
    assert.deepEqual(parNom('Société F'), ['tout', 'delegation']);
    assert.deepEqual(parNom('Société G'), ['tout']);
    assert.ok(parNom('Société A').includes('en_retard'));
    assert.ok(parNom('Société H').includes('sans_date'));
  });
  test('T-PR3.10 trois totaux : à payer, à recevoir, délégation (hors du total à payer) ; une payée dans aucun', () => {
    assert.deepEqual(tableau(jeu()).totaux, { a_payer: 50000, a_recevoir: 10000, delegation: 10000 });
  });
  test('T-PR3.10 une ligne reportée est comptée dans l\'onglet qui la montre, jamais deux fois dans un total d\'ensemble', () => {
    const l = ligne({ date_echeance: '2026-09-30', date_saisie: '2026-09-30' });
    for (const m of ['2026-09', '2026-10', '2026-11', '2026-12']) assert.equal(tableau([l], { mois: m }).totaux.a_payer, 10000, m);
    assert.equal(tableau([l]).boutons.en_retard.total, 10000);
    assert.equal(tableau([l], { vue: 'en_retard' }).totaux.a_payer, 10000);
  });
  test('T-PR3.10 une ligne sans montant : dans les nombres (« En retard (N) » la compte), dans aucun total en euros', () => {
    const sans = ligne({ montant_signe: null, date_echeance: '2026-10-01', date_saisie: '2026-10-01' });
    const normal = ligne({ date_echeance: '2026-10-01', date_saisie: '2026-10-01' });
    const t = tableau([sans, normal]);
    assert.deepEqual(t.boutons.en_retard, { nb: 2, total: 10000 });
    assert.deepEqual(t.boutons.a_payer, { nb: 2, total: 10000 });
    assert.equal(t.totaux.a_payer, 10000);
    const ligneSans = t.lignes.find((x) => x.echeance_id === sans.echeance_id);
    assert.equal(ligneSans.sans_montant, true);
    assert.equal(ligneSans.montant, null);
    assert.equal(ligneSans.etat, 'impaye');   // le signe se déduit de `sens` et `avoir` pour choisir le mot
  });
});

describe('T-PR3.11 ordre', () => {
  test('T-PR3.11 ordre : alphabétique français (accents et casse ignorés), puis échéance ; le nom seulement sur la première ligne d\'une société', () => {
    const lignes = [
      ligne({ nom: 'zèbre', date_echeance: '2026-12-20', date_saisie: '2026-12-20' }),
      ligne({ nom: 'Étoile', date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
      ligne({ nom: 'Etoile', date_echeance: '2026-12-18', date_saisie: '2026-12-18' }),
      ligne({ nom: 'abri', date_echeance: '2026-12-19', date_saisie: '2026-12-19' }),
    ];
    const t = tableau(lignes);
    assert.deepEqual(t.lignes.map((x) => x.nom), ['abri', 'Etoile', 'Étoile', 'zèbre']);
    assert.deepEqual(t.lignes.map((x) => x.premiere_de_societe), [true, true, false, true]);   // « Etoile » et « Étoile » sont la même société
    assert.deepEqual(t.lignes.map((x) => x.echeance), ['2026-12-19', '2026-12-18', '2026-12-22', '2026-12-20']);
  });
  test('T-PR3.11 ordre : les lignes sans nom vont à la fin', () => {
    const t = tableau([ligne({ nom: null }), ligne({ nom: 'Société A' }), ligne({ nom: null })]);
    assert.deepEqual(t.lignes.map((x) => x.nom), ['Société A', null, null]);
    assert.deepEqual(t.lignes.map((x) => x.premiere_de_societe), [true, false, false]);
  });
  test('T-PR3.11 ordre : l\'ordre est celui du serveur, le même d\'un appel à l\'autre', () => {
    const lignes = [ligne({ nom: 'B' }), ligne({ nom: 'A' }), ligne({ nom: 'B' })];
    assert.deepEqual(ids(tableau(lignes).lignes), ids(tableau([...lignes].reverse()).lignes));
  });
});

describe('T-PR3.12 données manquantes', () => {
  test('T-PR3.12 aucune ligne ne disparaît : échéance, numéro, date de facture, montant, société, moyen, montant à confirmer', () => {
    const lignes = [
      ligne({ date_echeance: null, date_saisie: null }),
      ligne({ numero: null }),
      ligne({ date_piece: null }),
      ligne({ montant_signe: null }),
      ligne({ nom: null, societe_id: null, origine: 'achats' }),
      ligne({ moyen: null }),
      ligne({ a_confirmer: true }),
    ];
    const t = tableau(lignes);
    assert.equal(t.lignes.length, lignes.length);
    assert.equal(t.boutons.tout.nb, lignes.length);
    const par = (id) => t.lignes.find((x) => x.echeance_id === id);
    assert.equal(par(lignes[0].echeance_id).echeance, null);
    assert.equal(par(lignes[0].echeance_id).sans_date, true);
    assert.equal(par(lignes[1].echeance_id).numero, null);
    assert.equal(par(lignes[2].echeance_id).date_piece, null);
    assert.equal(par(lignes[3].echeance_id).sans_montant, true);
    assert.equal(par(lignes[4].echeance_id).nom, null);
    assert.equal(par(lignes[4].echeance_id).origine, 'achats');
    assert.equal(par(lignes[5].echeance_id).moyen, null);
    assert.equal(par(lignes[6].echeance_id).a_confirmer, true);
  });
});

describe('T-PR3.13 parts', () => {
  test('T-PR3.13 parts : 3 lignes « 1 sur 3 », les totaux comptent les parts', () => {
    const ligne_id = 'facture-en-trois';
    const parts = [1, 2, 3].map((rang) => ligne({ ligne_id, rang, nb_parts: 3, montant_signe: -10000, date_echeance: `2026-12-${20 + rang}`, date_saisie: `2026-12-${20 + rang}` }));
    const t = tableau(parts);
    assert.equal(t.lignes.length, 3);
    assert.deepEqual(t.lignes.map((x) => `${x.rang} sur ${x.nb_parts}`), ['1 sur 3', '2 sur 3', '3 sur 3']);
    assert.equal(t.totaux.a_payer, 30000);
    assert.equal(t.boutons.tout.nb, 3);
  });
  test('T-PR3.13 parts : deux parts en retard = « 1 facture en retard », total = somme des parts', () => {
    const ligne_id = 'facture-en-deux';
    const t = tableau([
      ligne({ ligne_id, rang: 1, nb_parts: 2, date_echeance: '2026-10-10', date_saisie: '2026-10-10' }),
      ligne({ ligne_id, rang: 2, nb_parts: 2, date_echeance: '2026-11-10', date_saisie: '2026-11-10' }),
    ]);
    assert.deepEqual(t.bandeau, { nb: 1, total: 20000 });
    assert.deepEqual(t.boutons.en_retard, { nb: 1, total: 20000 });
  });
});

describe('T-PR3.14 date à vérifier', () => {
  const verif = (sur) => premiere([ligne({ date_saisie: null, ...sur })]).date_a_verifier;
  test('T-PR3.14 date lue avant la date de la facture, ou plus de 18 mois après : à vérifier', () => {
    assert.equal(verif({ date_piece: '2026-12-01', date_lue: '2026-11-30', date_echeance: '2026-11-30' }), true);
    assert.equal(verif({ date_piece: '2026-12-01', date_lue: '2028-06-01', date_echeance: '2028-06-01' }), false);   // exactement 18 mois : pas encore
    assert.equal(verif({ date_piece: '2026-12-01', date_lue: '2028-06-02', date_echeance: '2028-06-02' }), true);
    assert.equal(verif({ date_piece: '2026-12-01', date_lue: '2027-01-15', date_echeance: '2027-01-15' }), false);
  });
  test('T-PR3.14 sans date de facture : plus de 18 mois après aujourd\'hui', () => {
    assert.equal(verif({ date_piece: null, date_lue: '2028-06-15', date_echeance: '2028-06-15' }), false);
    assert.equal(verif({ date_piece: null, date_lue: '2028-06-16', date_echeance: '2028-06-16' }), true);
  });
  test('T-PR3.14 une date saisie par une personne n\'est jamais signalée ; une ligne soldée non plus', () => {
    assert.equal(premiere([ligne({ date_piece: '2026-12-01', date_lue: '2020-01-01', date_saisie: '2027-01-15', date_echeance: '2027-01-15' })]).date_a_verifier, false);
    assert.equal(verif({ date_piece: '2026-12-01', date_lue: '2026-11-30', date_echeance: '2026-11-30', regle_le: '2026-12-02' }), false);
  });
  test('T-PR3.14 la constante est exportée (18 mois)', () => assert.equal(MOIS_DATE_INVRAISEMBLABLE, 18));
});

describe('T-PR3.1 la sortie ne contient rien de plus que ce que le brief annonce', () => {
  test('T-PR3.1 clés de la réponse et d\'une ligne (aucun champ interne ne fuit)', () => {
    const t = tableau([ligne()]);
    assert.deepEqual(Object.keys(t).sort(), ['aujourdhui', 'bandeau', 'boutons', 'lignes', 'mois', 'mois_courant', 'onglets', 'totaux', 'vue', 'vues']);   // `vues` : PR B (16/12)
    assert.ok(!Object.keys(t.lignes[0]).some((k) => k.startsWith('_')));
    assert.deepEqual(Object.keys(t.boutons).sort(), ['a_payer', 'a_recevoir', 'cotisations', 'en_retard', 'sans_date', 'tout', 'tva', 'urgent']);
  });
  test('T-PR3.1 le fichier n\'utilise jamais l\'horloge', async () => {
    const { readFileSync } = await import('node:fs');
    const texte = readFileSync(new URL('../functions/src/base/tresorerie-onglets.js', import.meta.url), 'utf8');
    assert.ok(!/new Date\(\)|Date\.now\(|current_date/.test(texte));
    assert.ok(!/^import /m.test(texte), 'le fichier n\'importe rien (ni base ni réseau)');
  });
});

// ————— PR « Trésorerie B » (16/12/2026) : les 9 vues de la barre, leurs nombres, montants et ronds (règles pures). —————
describe('B les 9 vues de la barre (nb, nb_lignes, total, rond)', () => {
  const CLES_VUES = ['tout', 'a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j', 'a_payer', 'a_recevoir', 'sans_date'];
  const client = (sur = {}) => ligne({ sens: 'client', montant_signe: 10000, ...sur });
  const date = (d) => ({ date_echeance: d, date_saisie: d });
  const numeros = (t) => t.lignes.map((x) => x.numero).sort();

  test('B1 « À encaisser en retard » : clients non soldés à échéance passée, tous les mois, une fois chacun ; c\'est le signe qui décide (avoirs)', () => {
    const lignes = [
      client({ numero: 'CLI-3MOIS', ...date('2026-09-15') }),                                         // en retard de 3 mois : dedans
      client({ numero: 'CLI-PAYE', ...date('2026-11-01'), regle_le: '2026-12-01' }),                 // payé en retard : dehors
      client({ numero: 'CLI-SANS', ...date(null) }),                                                  // sans date : dehors
      client({ numero: 'CLI-DELEG', ...date('2026-11-05'), delegation: true }),                       // délégation en cours : dehors
      ligne({ numero: 'AVOIR-FOUR', avoir: true, montant_signe: 10000, ...date('2026-10-05') }),       // avoir de fournisseur en retard (on nous doit) : dedans
      client({ numero: 'AVOIR-CLI', avoir: true, montant_signe: -10000, ...date('2026-10-06') }),     // avoir de client en retard (on doit) : dans « À payer en retard »
      ligne({ numero: 'FOUR-RETARD', ...date('2026-11-20') }),                                        // fournisseur en retard : dans « À payer en retard »
      client({ numero: 'CLI-AVENIR', ...date('2026-12-20') }),                                        // pas encore échu : dehors
    ];
    const t = tableau(lignes, { vue: 'a_encaisser_en_retard' });
    assert.equal(t.vue, 'a_encaisser_en_retard');
    assert.deepEqual(numeros(t), ['AVOIR-FOUR', 'CLI-3MOIS']);
    assert.equal(new Set(t.lignes.map((x) => x.echeance_id)).size, t.lignes.length, 'chaque échéance une fois');
    assert.deepEqual(numeros(tableau(lignes, { vue: 'en_retard' })), ['AVOIR-CLI', 'FOUR-RETARD']);
    assert.deepEqual(t.vues.a_encaisser_en_retard, { nb: 2, nb_lignes: 2, total: 20000, rond: 'rouge' });
  });

  test('B2 « À payer en retard » (id en_retard) : même réponse qu\'avant (lignes, totaux, bandeau) sur le jeu chiffré', () => {
    const lignes = [
      ligne({ nom: 'Société A', numero: 'R1', ...date('2026-09-30') }),
      ligne({ nom: 'Société B', numero: 'R2', ...date('2026-11-30'), montant_signe: -20000 }),
      ligne({ nom: 'Société B', numero: 'R3', ...date('2026-12-14'), montant_signe: null }),
      ligne({ nom: 'Société C', numero: 'OK', ...date('2026-12-20') }),
      client({ nom: 'Société D', numero: 'C1', ...date('2026-10-01') }),
    ];
    const t = tableau(lignes, { vue: 'en_retard' });
    assert.deepEqual(t.lignes.map((x) => x.numero), ['R1', 'R2', 'R3']);
    assert.deepEqual(t.totaux, { a_payer: 30000, a_recevoir: 0, delegation: 0 });
    assert.deepEqual(t.bandeau, { nb: 3, total: 30000 });
    assert.deepEqual(t.boutons.en_retard, t.bandeau);
    assert.deepEqual(t.onglets, tableau(lignes).onglets);
  });

  test('B3 « À payer sous 7 jours » : de aujourd\'hui (0 j) à J+7 ; ni J+8, ni hier, ni payée, ni sans date, ni délégation ; lettre de change à J+5 dedans', () => {
    const lignes = [
      ligne({ numero: 'J0', ...date('2026-12-15') }),
      ligne({ numero: 'J7', ...date('2026-12-22') }),
      ligne({ numero: 'J8', ...date('2026-12-23') }),
      ligne({ numero: 'HIER', ...date('2026-12-14') }),
      ligne({ numero: 'PAYEE', ...date('2026-12-18'), regle_le: '2026-12-10' }),
      ligne({ numero: 'SANS', ...date(null) }),
      ligne({ numero: 'DELEG', ...date('2026-12-18'), delegation: true }),
      ligne({ numero: 'LCR', ...date('2026-12-20'), moyen: 'traite' }),
      client({ numero: 'CLIENT', ...date('2026-12-18') }),
    ];
    const t = tableau(lignes, { vue: 'a_payer_7j' });
    assert.deepEqual(numeros(t), ['J0', 'J7', 'LCR']);
    assert.ok(!numeros(t).includes('HIER'), 'les retards ont leur vue à eux');
    assert.deepEqual(t.vues.a_payer_7j, { nb: 3, nb_lignes: 3, total: 30000, rond: 'orange' });
    assert.equal(JOURS_PROCHE, 7);
  });

  test('B4 « À encaisser sous 7 jours » : même grille côté client', () => {
    const lignes = [
      client({ numero: 'J0', ...date('2026-12-15') }),
      client({ numero: 'J7', ...date('2026-12-22') }),
      client({ numero: 'J8', ...date('2026-12-23') }),
      client({ numero: 'HIER', ...date('2026-12-14') }),
      client({ numero: 'RECU', ...date('2026-12-18'), regle_le: '2026-12-10' }),
      client({ numero: 'SANS', ...date(null) }),
      client({ numero: 'DELEG', ...date('2026-12-18'), delegation: true }),
      ligne({ numero: 'FOUR', ...date('2026-12-18') }),
    ];
    const t = tableau(lignes, { vue: 'a_encaisser_7j' });
    assert.deepEqual(numeros(t), ['J0', 'J7']);
    assert.deepEqual(t.vues.a_encaisser_7j, { nb: 2, nb_lignes: 2, total: 20000, rond: null });
  });

  test('B5 fin de mois : le 28/12/2026, une facture au 03/01/2027 est dans « À payer sous 7 jours » (la vue déborde sur le mois suivant)', () => {
    const l = ligne({ numero: 'JANV', ...date('2027-01-03') });
    const t = construireTableau([l], { aujourdhui: '2026-12-28', vue: 'a_payer_7j' });
    assert.deepEqual(numeros(t), ['JANV']);
    assert.equal(t.vues.a_payer_7j.nb, 1);
    assert.equal(construireTableau([l], { aujourdhui: '2026-12-28' }).vues.a_payer.nb, 0, 'décembre (mois affiché) n\'a rien à payer : la facture est en janvier');
  });

  test('B6 les 9 clés sont toujours là ; nb = factures (une facture en 3 parts = 1), nb_lignes = échéances, total en centimes sans signe', () => {
    const parts = [1, 2, 3].map((rang) => ligne({ ligne_id: 'FACT3', numero: 'F3', rang, nb_parts: 3, montant_signe: -10000, ...date(`2026-12-1${5 + rang}`) }));
    const t = tableau([...parts, client({ numero: 'C', ...date('2026-12-16') })]);
    assert.deepEqual(Object.keys(t.vues), CLES_VUES);
    for (const k of CLES_VUES) assert.deepEqual(Object.keys(t.vues[k]), ['nb', 'nb_lignes', 'total', 'rond'], k);
    assert.deepEqual(t.vues.a_payer_7j, { nb: 1, nb_lignes: 3, total: 30000, rond: 'orange' });
    assert.deepEqual(t.vues.a_encaisser_7j, { nb: 1, nb_lignes: 1, total: 10000, rond: null });
    assert.deepEqual(t.vues.tout, { nb: 2, nb_lignes: 4, total: null, rond: null });
    for (const k of CLES_VUES.filter((x) => x !== 'tout')) assert.ok(Number.isInteger(t.vues[k].total) && t.vues[k].total >= 0, k);
  });

  test('B6 cas vide : aucune ligne, les 9 vues à 0 (Tout sans montant), aucun rond', () => {
    const v = tableau([]).vues;
    assert.deepEqual(Object.keys(v), CLES_VUES);
    assert.deepEqual(v.tout, { nb: 0, nb_lignes: 0, total: null, rond: null });
    for (const k of CLES_VUES.filter((x) => x !== 'tout')) assert.deepEqual(v[k], { nb: 0, nb_lignes: 0, total: 0, rond: null }, k);
  });

  test('B7 ronds : rouge (à encaisser en retard, à payer en retard), orange (à payer sous 7 jours), gris (sans date), aucun pour les 4 autres', () => {
    const lignes = [
      client({ ...date('2026-10-01') }), ligne({ ...date('2026-10-02') }), ligne({ ...date('2026-12-16') }), client({ ...date('2026-12-16') }),
      ligne({ ...date('2026-12-30') }), client({ ...date('2026-12-30') }), ligne({ ...date(null) }), ligne({ moyen: 'traite', ...date('2027-01-05') }),
    ];
    const v = tableau(lignes).vues;
    assert.deepEqual(Object.fromEntries(CLES_VUES.map((k) => [k, v[k].rond])), {
      tout: null, a_encaisser_en_retard: 'rouge', en_retard: 'rouge', a_payer_7j: 'orange', a_encaisser_7j: null, lettres_30j: null, a_payer: null, a_recevoir: null, sans_date: 'gris',
    });
    for (const k of CLES_VUES) assert.ok(v[k].nb > 0, `${k} a au moins une facture dans ce jeu`);
  });
  for (const [id, seule] of [['a_encaisser_en_retard', ligne({ ...date('2026-10-02') })], ['en_retard', client({ ...date('2026-10-01') })], ['a_payer_7j', client({ ...date('2026-12-16') })], ['sans_date', ligne({ ...date('2026-12-30') })]]) {
    test(`B7 jamais de rond à 0 : « ${id} » sans facture n'a pas de rond`, () => {
      const v = tableau([seule]).vues;
      assert.equal(v[id].nb, 0);
      assert.equal(v[id].rond, null);
    });
  }

  test('B8 cohérence avec l\'ancienne réponse : en_retard = bandeau ; à payer, à encaisser, sans date : total et nb_lignes = ceux des boutons (facture en 2 parts dans le mois)', () => {
    const lignes = [
      ligne({ ligne_id: 'P2', numero: 'P2', rang: 1, nb_parts: 2, ...date('2026-12-05') }),
      ligne({ ligne_id: 'P2', numero: 'P2', rang: 2, nb_parts: 2, ...date('2026-12-25') }),
      ligne({ ligne_id: 'R2', numero: 'R2', rang: 1, nb_parts: 2, ...date('2026-10-05') }),
      ligne({ ligne_id: 'R2', numero: 'R2', rang: 2, nb_parts: 2, ...date('2026-11-05') }),
      client({ ligne_id: 'C2', numero: 'C2', rang: 1, nb_parts: 2, ...date('2026-12-20') }),
      client({ ligne_id: 'C2', numero: 'C2', rang: 2, nb_parts: 2, ...date('2026-12-28') }),
      ligne({ numero: 'S1', ...date(null) }), client({ numero: 'S2', ...date(null) }),
    ];
    const t = tableau(lignes);
    assert.equal(t.vues.en_retard.nb, t.bandeau.nb);
    assert.equal(t.vues.en_retard.total, t.bandeau.total);
    for (const k of ['a_payer', 'a_recevoir', 'sans_date']) {
      assert.equal(t.vues[k].total, t.boutons[k].total, k);
      assert.equal(t.vues[k].nb_lignes, t.boutons[k].nb, k);
    }
    assert.deepEqual(t.vues.a_payer, { nb: 3, nb_lignes: 5, total: 50000, rond: null });   // 3 factures : P2 (2 parts) + R2 reportée (2 parts) + S1 sans date (mois courant)
    assert.deepEqual(t.vues.a_recevoir, { nb: 2, nb_lignes: 3, total: 30000, rond: null }); // C2 (2 parts) + S2
    assert.deepEqual(t.vues.sans_date, { nb: 2, nb_lignes: 2, total: 10000, rond: 'gris' }); // total = la part à payer, comme le bouton
  });

  test('B9 les 5 vues « tous les mois » ne dépendent pas du mois demandé ; À payer et À encaisser (mois) en dépendent', () => {
    const lignes = [
      client({ ...date('2026-10-01') }), ligne({ ...date('2026-10-02') }), ligne({ ...date('2026-12-16') }), client({ ...date('2026-12-17') }),
      ligne({ ...date('2027-02-10') }), client({ ...date('2027-02-11'), montant_signe: 30000 }), ligne({ ...date(null) }),
    ];
    const dec = tableau(lignes);
    const fev = tableau(lignes, { mois: '2027-02' });
    for (const k of ['a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'sans_date']) {
      assert.deepEqual(fev.vues[k], dec.vues[k], k);
      const a = tableau(lignes, { vue: k });
      const b = tableau(lignes, { vue: k, mois: '2027-02' });
      assert.deepEqual(b.lignes, a.lignes, k);
      assert.deepEqual(b.totaux, a.totaux, k);
    }
    assert.notDeepEqual(fev.vues.a_payer, dec.vues.a_payer);
    assert.notDeepEqual(fev.vues.a_recevoir, dec.vues.a_recevoir);
  });

  test('B11 le classeur ne lit pas les nouvelles vues ; l\'e-mail les lit par les appartenances (construireProchaines), jamais par un calcul à lui ; « En retard » de l\'e-mail = vues.en_retard', async () => {
    const { readFileSync } = await import('node:fs');
    const lire = (f) => readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
    assert.ok(!/a_encaisser_en_retard|a_payer_7j|a_encaisser_7j|\.vues\b/.test(lire('tresorerie-excel.js')), 'excel');
    assert.ok(!/joursEntre|JOURS_LETTRE_A_VENIR\s*[-+<>*\/]|\bJOURS_TRAITE\b/.test(lire('tresorerie-courriel-contenu.js')) && /JOURS_LETTRE_A_VENIR/.test(lire('tresorerie-onglets.js')), 'l\'e-mail n\'a ni seuil ni calcul de jours à lui : il lit la constante unique'); 
    const { construireCourriel } = await import('../functions/src/base/tresorerie-courriel-contenu.js');
    const lignes = [ligne({ ligne_id: 'R', ...date('2026-10-02') }), ligne({ ligne_id: 'R', rang: 2, nb_parts: 2, ...date('2026-11-02') }), client({ numero: 'CRET', ...date('2026-12-10') })];
    const c = construireCourriel({ lignes, prevision: { saisie: null, fin_mois: null }, aujourdhui: AUJ, lien: '' });
    const r = c.rubriques.find((x) => x.id === 'en_retard');
    const v = tableau(lignes).vues.en_retard;
    assert.deepEqual({ nb: r.nb, total: r.total }, { nb: v.nb, total: v.total });
    assert.equal(c.rubriques.find((x) => x.id === 'a_recevoir').lignes.length, 0, 'l\'e-mail s\'aligne sur la barre : ce retard n\'est pas dans « à encaisser d\'ici 7 jours »');
    assert.equal(c.rubriques.find((x) => x.id === 'a_encaisser_en_retard').lignes.length, 1, 'il est dans « À encaisser en retard », comme dans la barre');
    assert.equal(tableau(lignes).vues.a_encaisser_7j.nb, 0, 'la barre range ce retard dans « À encaisser en retard »');
  });

  test('B12 une ligne sans montant compte dans nb, jamais dans total', () => {
    const t = tableau([ligne({ ...date('2026-12-16'), montant_signe: null }), ligne({ ...date('2026-12-17') }), client({ ...date('2026-10-01'), montant_signe: null })]);
    assert.deepEqual(t.vues.a_payer_7j, { nb: 2, nb_lignes: 2, total: 10000, rond: 'orange' });
    assert.deepEqual(t.vues.a_encaisser_en_retard, { nb: 1, nb_lignes: 1, total: 0, rond: 'rouge' });
  });

  test('B chaque ligne dit à quelles nouvelles vues elle appartient (l\'écran ne refait jamais la règle)', () => {
    const t = tableau([client({ numero: 'CR', ...date('2026-10-01') }), ligne({ numero: 'P7', ...date('2026-12-16') }), client({ numero: 'E7', ...date('2026-12-16') })]);
    const de = (num) => t.lignes.find((x) => x.numero === num).boutons;
    assert.ok(de('CR').includes('a_encaisser_en_retard') && de('CR').includes('a_recevoir') && !de('CR').includes('a_encaisser_7j'));
    assert.ok(de('P7').includes('a_payer_7j') && de('P7').includes('a_payer'));
    assert.ok(de('E7').includes('a_encaisser_7j') && de('E7').includes('a_recevoir'));
    assert.deepEqual(VUES, ['mois', 'en_retard', 'sans_date', 'a_encaisser_en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j']);
  });

  test('B le comptage des factures est celui de l\'e-mail (nbFactures, ligne_id sinon echeance_id)', () => {
    assert.equal(nbFactures([{ ligne_id: 'a' }, { ligne_id: 'a' }, { ligne_id: null, echeance_id: 'x' }, { echeance_id: 'y' }]), 3);
  });
});

describe('T60 (199) `ecart_paye` sur les lignes du tableau', () => {
  const E = { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false };
  test('C3 une ligne payée en écart garde l\'objet ; le montant affiché reste le montant payé', () => {
    const l = premiere([ligne({ regle_le: '2026-12-10', montant_signe: -120000, ecart_paye: E })]);
    assert.deepEqual(l.ecart_paye, E);
    assert.equal(l.montant, -120000);
  });
  test('C8 la part NON payée d\'une ligne en écart n\'a pas d\'alerte ; C19 sans écart : nul', () => {
    const [payee, aPayer] = dans([ligne({ ligne_id: 'l-199', regle_le: '2026-12-10', ecart_paye: E, rang: 1, nb_parts: 2 }), ligne({ ligne_id: 'l-199', ecart_paye: E, rang: 2, nb_parts: 2 })], '2026-12')
      .sort((a, b) => a.rang - b.rang);
    assert.deepEqual([payee.ecart_paye, aPayer.ecart_paye], [E, null]);
    assert.equal(premiere([ligne({ regle_le: '2026-12-10' })]).ecart_paye, null);
  });
});

describe('T60 lot B : le couple « même facture » suit la ligne', () => {
  test('B1 `meme_payee` est rendu des deux côtés, nul ailleurs', () => {
    const base = { societe_id: null, origine: 'achats', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: null, date_piece: null, montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: null, delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1 };
    const meme = { role: 'gardee', autre_ligne_id: 'l2', payee_le: '2026-12-10', deux_payees: false, report_possible: true, echeance_gardee: '2026-12-20', montant: 10000, moyen: 'cheque' };
    const lignes = [{ ...base, echeance_id: 'e1', ligne_id: 'l1', meme_payee: meme }, { ...base, echeance_id: 'e2', ligne_id: 'l2' }];
    const r = construireTableau(lignes, { aujourdhui: '2026-12-15', mois: '2026-12' });
    assert.deepEqual(Object.fromEntries(r.lignes.map((l) => [l.ligne_id, l.meme_payee])), { l1: meme, l2: null });
  });
});
