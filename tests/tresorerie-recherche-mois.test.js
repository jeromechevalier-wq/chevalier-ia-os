// Trésorerie, « la recherche signale les autres mois » : la lecture de tous les mois (porte) et le comptage de l'écran (recherche-mois.js). Données inventées.
// La preuve centrale : pour chaque mois, chaque vue du mois, chaque mot et chaque filtre, le nombre annoncé est celui des lignes que le tableau montrera (construireTableau).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { construireRecherche, construireTableau } from '../functions/src/base/tresorerie-onglets.js';
import { rechercheAilleurs, phraseAilleurs } from '../js/modules/tresorerie/recherche-mois.js';
import { COLONNES_FILTRE, filtrerRecherche } from '../js/modules/tresorerie/logique.js';
import { filtrerEtTrier } from '../js/os/feuille-excel.js';
import { ACTIONS_ASSISTANT_TRESORERIE } from '../functions/src/base/tresorerie-assistant.js';

const AUJ = '2026-12-15';
let n = 0;
const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société Exemple', sens: 'fournisseur', famille: 'normal', numero: `FA-${n}`, date_piece: '2026-10-01',
    montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
const LIGNES = [
  ligne({ date_echeance: '2027-01-15', montant_signe: -120000 }),
  ligne({ date_echeance: '2027-01-30', montant_signe: -45000, note: 'Solde du chantier' }),
  ligne({ date_echeance: '2026-10-10', regle_le: '2026-10-11', moyen: 'cheque' }),
  ligne({ date_echeance: '2026-09-15', regle_le: '2026-12-05' }),
  ligne({ date_echeance: '2026-09-30' }),   // en retard : reportée jusqu'au mois courant
  ligne({ date_echeance: null, date_saisie: null }),
  ligne({ nom: 'Société B', sens: 'client', montant_signe: 30000, date_echeance: '2027-02-02' }),
  ligne({ nom: 'Société C', delegation: true, date_echeance: '2027-02-12' }),
  ligne({ nom: 'Société D', date_echeance: '2025-05-01', regle_le: '2025-05-02' }),   // avant le premier onglet : dans aucun mois
];
const lecture = construireRecherche(LIGNES, { aujourdhui: AUJ });

describe('1 à 4. Le comptage par mois est celui du tableau', () => {
  const MOTS = ['exemple', 'ÉXÊMPLE', 'société', 'FA-1', 'chantier', '1200', '450,00', '15/01', 'introuvable'];
  const VUES = [['tout', null], ['a_payer', 'a_payer'], ['a_recevoir', 'a_recevoir'], ['delegation', 'delegation']];
  const FILTRES = [{}, { par: { inclus: ['cheque'] } }, { montant: { exclus: [], de: -130000, a: -20000 } }, { nom: { inclus: ['societe b'] } }];
  const attendu = (mois, appartenance, mot, filtres) => {
    const t = construireTableau(LIGNES, { aujourdhui: AUJ, mois });
    const vue = appartenance ? t.lignes.filter((l) => l.boutons.includes(appartenance)) : t.lignes;
    return filtrerEtTrier(filtrerRecherche(vue, mot), COLONNES_FILTRE, { filtres }).length;
  };
  test('4 pour chaque vue du mois, chaque mot et chaque filtre : le nombre de chaque autre mois est celui de construireTableau', () => {
    const onglets = construireTableau(LIGNES, { aujourdhui: AUJ }).onglets.map((o) => o.mois);
    let compares = 0;
    for (const [vue, appartenance] of VUES) for (const mot of MOTS) for (const colonnes of FILTRES) {
      const trouve = new Map(rechercheAilleurs({ lecture, vue, recherche: mot, colonnes, moisOuvert: '2026-12' }).map((e) => [e.cle, e.nombre]));
      for (const mois of onglets.filter((m) => m !== '2026-12')) {
        assert.equal(trouve.get(mois) ?? 0, attendu(mois, appartenance, mot, colonnes), `${vue} ${mot} ${JSON.stringify(colonnes)} ${mois}`);
        compares += trouve.get(mois) ?? 0;
      }
    }
    assert.ok(compares > 40, 'la comparaison porte sur de vraies lignes');
  });
  test('1 les mois les plus proches du mois courant d\'abord, le mois à venir avant à égalité ; le mois ouvert n\'est pas dans la liste', () => {
    const r = rechercheAilleurs({ lecture, vue: 'a_payer', recherche: 'exemple', moisOuvert: '2026-12' });
    assert.deepEqual(r.map((e) => e.cle).slice(0, 3), ['2027-01', '2026-11', '2026-10']);
    assert.equal(r[0].nom, 'Janvier 27');
    assert.ok(!r.some((e) => e.cle === '2026-12' || e.cle === 'sans_date'));
  });
  test('1 « Sans date » : la vue du même nom, à la fin, seulement quand un autre mois que le courant est ouvert', () => {
    const r = rechercheAilleurs({ lecture, vue: 'tout', recherche: 'exemple', moisOuvert: '2027-01' });
    assert.deepEqual(r.at(-1), { cle: 'sans_date', nom: 'Sans date', nombre: construireTableau(LIGNES, { aujourdhui: AUJ, vue: 'sans_date' }).lignes.length });
  });
  test('5 rien sans mot, sans lecture, ou dans une vue « tous les mois »', () => {
    assert.equal(rechercheAilleurs({ lecture, vue: 'tout', recherche: '  ', moisOuvert: '2026-12' }), null);
    assert.equal(rechercheAilleurs({ lecture: null, vue: 'tout', recherche: 'x', moisOuvert: '2026-12' }), null);
    for (const vue of ['en_retard', 'sans_date', 'a_payer_7j', 'lettres_30j']) assert.equal(rechercheAilleurs({ lecture, vue, recherche: 'exemple', moisOuvert: '2026-12' }), null);
  });
  test('2 les phrases', () => {
    assert.equal(phraseAilleurs({ ici: 0, autres: 2, mois: '2026-12' }), 'Rien en décembre 26. Trouvé ailleurs :');
    assert.equal(phraseAilleurs({ ici: 0, autres: 0, mois: '2026-12' }), 'Aucune ligne, dans aucun mois.');
    assert.equal(phraseAilleurs({ ici: 2, autres: 1, mois: '2027-01' }), '2 lignes en janvier 27. Aussi dans :');
    assert.equal(phraseAilleurs({ ici: 1, autres: 0, mois: '2027-01' }), '1 ligne en janvier 27.');
  });
  test('la réponse est légère : chaque échéance une fois, les seuls champs utiles ; jamais pour l\'assistant', () => {
    assert.equal(lecture.lignes.length, LIGNES.length - 1);
    assert.equal(new Set(lecture.lignes.map((l) => l.echeance_id)).size, lecture.lignes.length);
    assert.deepEqual(Object.keys(lecture.lignes[0]).sort(), ['boutons', 'date_piece', 'echeance', 'echeance_id', 'etat', 'ligne_id', 'mois', 'montant', 'moyen', 'nom', 'note', 'numero', 'regle_le']);
    assert.ok(!ACTIONS_ASSISTANT_TRESORERIE.includes('tresorerie_lire_tous_les_mois'));
  });
});
