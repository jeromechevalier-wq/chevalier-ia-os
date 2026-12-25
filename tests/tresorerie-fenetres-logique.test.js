// Module Trésorerie, PR 4 : la logique PURE des fenêtres (js/modules/tresorerie/logique-fenetres.js). Données inventées (« Société A », 100 / 1 000 €). Aucun réseau, aucune horloge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseEuros, eurosChamp, eurosTexte, plusMois, partsEgales, datesDesParts, comparerParts, societesDuChoix, facturesDeSociete, libelleFacture, actionsPossibles, phraseConfirmation,
  resumeHistorique, libellePar, dateHeure, montantRetiree, messageEcriture, phrasesAvertissements, TEXTES_FENETRES, ACTIONS_ECRITURE, ACTIONS_LECTURE,
} from '../js/modules/tresorerie/logique-fenetres.js';

describe('T-PR4.20 euros tapés et centimes', () => {
  test('T-PR4.20 « 1 234,56 », « 100 », « 100,5 », « 100.50 » → centimes ; le reste est refusé', () => {
    assert.equal(parseEuros('1 234,56'), 123456);
    assert.equal(parseEuros('100'), 10000);
    assert.equal(parseEuros('100,5'), 10050);
    assert.equal(parseEuros('100.50 €'), 10050);
    for (const mauvais of ['', 'abc', '-5', '1,234', '1e3', null, undefined]) assert.equal(parseEuros(mauvais), null, String(mauvais));
  });
  test('T-PR4.20 affichage : toujours deux décimales, « – » si inconnu', () => {
    assert.equal(eurosTexte(10000).replace(/\s/g, ' '), '100,00 €');
    assert.equal(eurosTexte(null), '–');
    assert.equal(eurosChamp(-10050).replace(/\s/g, ' '), '100,50');
  });
});

describe('T-PR4.21 payer en plusieurs fois', () => {
  test('T-PR4.21 100,00 € en 3 : 33,33 / 33,33 / 33,34 (le reste à la dernière), jamais de centime perdu', () => {
    assert.deepEqual(partsEgales(10000, 3), [3333, 3333, 3334]);
    assert.deepEqual(partsEgales(10000, 4), [2500, 2500, 2500, 2500]);
    for (let n = 2; n <= 12; n++) assert.equal(partsEgales(99999, n).reduce((a, b) => a + b, 0), 99999);
  });
  test('T-PR4.21 total inconnu : des parts vides ; nombre invalide : aucune part', () => {
    assert.deepEqual(partsEgales(null, 2), [null, null]);
    assert.deepEqual(partsEgales(10000, 0), []);
  });
  test('T-PR4.21 les dates : une par mois, fin de mois respectée', () => {
    assert.deepEqual(datesDesParts('2027-01-31', 3), ['2027-01-31', '2027-02-28', '2027-03-31']);
    assert.equal(plusMois('2028-01-31', 1), '2028-02-29');
    assert.equal(plusMois('2026-12-15', 1), '2027-01-15');
    assert.equal(plusMois('pas une date', 1), null);
    assert.deepEqual(datesDesParts(null, 2), [null, null]);
  });
  test('T-PR4.21 comparer le total : juste, écart, ou « on ne sait pas » (jamais un blocage)', () => {
    assert.deepEqual(comparerParts([3333, 3333, 3334], 10000), { total: 10000, ecart: 0, juste: true });
    assert.deepEqual(comparerParts([5000, 4000], 10000), { total: 9000, ecart: -1000, juste: false });
    assert.deepEqual(comparerParts([5000, null], 10000), { total: null, ecart: null, juste: null });
    assert.deepEqual(comparerParts([5000, 5000], null), { total: 10000, ecart: null, juste: null });
  });
});

describe('T-PR4.22 le choix de la société et de la facture', () => {
  const societes = [{ id: 's1', nom: 'Société B', sens: 'fournisseur', famille: 'normal', salaires: false }, { id: 's2', nom: 'société a', sens: 'client', famille: 'tva', salaires: true }];
  const echeances = [
    { echeance_id: 'e1', nom: 'Société A', societe_id: 's2', solde: false, numero: 'F-1', date_piece: '2026-12-01', date_echeance: '2026-12-31', nb_parts: 1, rang: 1 },
    { echeance_id: 'e2', nom: 'Société A', societe_id: 's2', solde: true, numero: 'F-2', regle_le: '2026-12-02', nb_parts: 1, rang: 1 },
    { echeance_id: 'e3', nom: 'Société Z', societe_id: null, origine: 'achats', solde: false, numero: null, nb_parts: 1, rang: 1 },
  ];
  test('T-PR4.22 les sociétés : celles des fiches + celles des factures des Achats, sans doublon (casse et accents ignorés), triées', () => {
    const r = societesDuChoix(societes, echeances);
    assert.deepEqual(r.map((s) => s.nom), ['société a', 'Société B', 'Société Z']);
    assert.equal(r[0].societe_id, 's2');
    assert.equal(r[2].societe_id, null);
  });
  test('T-PR4.22 les factures : seulement celles pas payées, plus celle qu\'on a cliquée même payée', () => {
    assert.deepEqual(facturesDeSociete(echeances, 'societe a').map((e) => e.echeance_id), ['e1']);
    assert.deepEqual(facturesDeSociete(echeances, 'societe a', 'e2').map((e) => e.echeance_id), ['e1', 'e2']);
    assert.deepEqual(facturesDeSociete(echeances, 'inconnue'), []);
  });
  test('T-PR4.22 un avoir se dit « avoir »', () => {
    assert.match(libelleFacture({ ...echeances[0], avoir: true }), /^avoir F-1/);
  });
  test('T-PR4.22 une ligne se décrit en mots, même sans numéro ni date', () => {
    assert.equal(libelleFacture(echeances[0]), 'F-1, du 01/12/26, à payer le 31/12/26');
    assert.match(libelleFacture(echeances[2]), /^sans numéro, sans date de paiement$/);
    assert.match(libelleFacture(echeances[1]), /payée le 02\/12\/26/);
  });
});

describe('T-PR4.23 les gestes proposés', () => {
  const aPayer = { solde: false, delegation: false, urgent: false, nb_parts: 1, sens: 'fournisseur', montant_signe: -10000 };
  test('T-PR4.23 à payer : payer, date, plusieurs fois, urgent, corriger, délégation, retirer', () => {
    assert.deepEqual(actionsPossibles(aPayer).map((a) => a.id), ['payer', 'date', 'plusieurs', 'urgent', 'corriger', 'delegation', 'retirer']);
  });
  test('T-PR4.23 le mot suit le sens : « reçue » pour un client', () => {
    assert.equal(actionsPossibles(aPayer)[0].libelle, 'Elle est payée');
    assert.equal(actionsPossibles({ ...aPayer, sens: 'client', montant_signe: 10000 })[0].libelle, 'Elle est encaissée');
  });
  test('T-PR4.23 déjà payée : « Remettre à payer » est proposé, pas « payer » ; en délégation : la clôturer ou la retirer', () => {
    const ids = (e) => actionsPossibles(e).map((a) => a.id);
    assert.deepEqual(ids({ ...aPayer, solde: true }), ['remettre_a_payer', 'payer', 'corriger', 'retirer']);   // « payer » = corriger la date ou le moyen du paiement
    assert.deepEqual(ids({ ...aPayer, solde: true, delegation: true }), ['delegation_fin', 'corriger', 'retirer']);
    assert.ok(ids({ ...aPayer, delegation: true }).includes('delegation_payee') && ids({ ...aPayer, delegation: true }).includes('delegation_fin'));
    assert.equal(actionsPossibles({ ...aPayer, nb_parts: 3 })[2].libelle, 'Redécouper le reste');
    assert.equal(actionsPossibles({ ...aPayer, urgent: true })[3].libelle, 'Enlever « urgent »');
  });
});

describe('T-PR4.24 la phrase avant d\'enregistrer', () => {
  const e = { nom: 'Société A', numero: 'F-1', montant: 10000, montant_signe: -10000, date_echeance: '2026-12-31', urgent: false };
  const texte = (l) => l.map((m) => (typeof m === 'string' ? m : m.barre ?? m.fort)).join('');
  test('T-PR4.24 changer la date : l\'ancienne est barrée', () => {
    const [l1, l2] = phraseConfirmation(e, 'date', { date: '2027-01-15' });
    assert.match(texte(l1).replace(/\s/g, ' '), /Société A, facture F-1, 100,00 €/);
    assert.ok(l2.some((m) => m.barre === '31/12/26'));
    assert.match(texte(l2), /15\/01\/27/);
  });
  test('T-PR4.24 payer : « payée le … (moyen) » ; client : « reçue »', () => {
    assert.match(texte(phraseConfirmation(e, 'payer', { date: '2026-12-15', moyen: 'virement' })[1]), /payée le 15\/12\/26 \(Virement\)/);
    assert.match(texte(phraseConfirmation({ ...e, montant_signe: 10000 }, 'payer', { date: '2026-12-15' })[1]), /encaissée le/);
  });
  test('T-PR4.24 avoir, reste à payer, paiement corrigé', () => {
    assert.match(texte(phraseConfirmation({ ...e, avoir: true }, 'urgent')[0]), /avoir F-1/);
    assert.match(texte(phraseConfirmation(e, 'plusieurs', { nombre: 2, reste: 6000, parts: [{ date: '2026-12-15', montant: 3000 }] })[1]), /reste à payer : 60,00/);
    assert.match(texte(phraseConfirmation({ ...e, solde: true, regle_le: '2026-12-01' }, 'payer', { date: '2026-12-02' })[1]), /payée le 01\/12\/26 → payée le 02\/12\/26/);
  });
  test('T-PR4.24 montant ou numéro inconnu : le dit en mots, sans planter', () => {
    const [l1] = phraseConfirmation({ nom: null, numero: null, montant: null, date_echeance: null }, 'retirer', { raison: 'Doublon' });
    assert.match(texte(l1), /Société inconnue, facture sans numéro, montant inconnu/);
  });
  test('T-PR4.24 chaque geste a sa phrase', () => {
    for (const a of ['payer', 'date', 'plusieurs', 'urgent', 'corriger', 'delegation', 'delegation_payee', 'delegation_fin', 'remettre_a_payer', 'retirer']) assert.ok(texte(phraseConfirmation(e, a, { parts: [{ date: '2026-12-15', montant: 5000 }] })[1]).length > 3, a);
  });
});

describe('T-PR4.25 historique, retirées, messages', () => {
  test('T-PR4.25 une entrée de l\'historique se lit en mots', () => {
    assert.equal(resumeHistorique({ action: 'creer_ligne' }), 'Ligne créée');
    assert.match(resumeHistorique({ action: 'regler', apres: { regle_le: '2026-12-15', moyen: 'cheque' } }), /payée le 15\/12\/26 \(Chèque\)/);
    assert.match(resumeHistorique({ action: 'changer_date', avant: { date_saisie: '2026-12-31' }, apres: { date_saisie: '2027-01-15' } }), /31\/12\/26 → 15\/01\/27/);
    assert.equal(resumeHistorique({ action: 'retirer', apres: { commentaire_retrait: 'Doublon' } }), 'Retirée : Doublon');
    assert.match(resumeHistorique({ action: 'corriger', apres: { montant_ttc: 1, numero: 'x' } }), /^Corrigée : montant – → 1,00\s€, numéro – → x$/);   // 22/12/2026 : l'avant et l'après (sans avant : « – »)
    assert.equal(resumeHistorique({ action: 'inconnue' }), 'Modifiée');
    assert.match(resumeHistorique({ action: 'retrait_auto' }), /Retirée automatiquement/);
    assert.equal(resumeHistorique({ action: 'remise_auto' }), 'Remise automatiquement');
    assert.equal(resumeHistorique({ action: 'date_lue' }), 'Échéance lue sur la facture');
    assert.equal(resumeHistorique({ action: 'regler', apres: null }), 'Marquée payée le sans date');
  });
  test('T-PR4.25 par où / quand', () => {
    assert.equal(libellePar('ecran'), 'à l’écran');
    assert.equal(libellePar('robot:routine'), 'automatique');
    assert.equal(libellePar(null), '');
    assert.equal(dateHeure('2026-12-15 10:30:00+00'), '15/12/26 10:30');
    assert.equal(dateHeure(null), '');
  });
  test('T-PR4.25 montant d\'une retirée : signé, ou null (« – » à l\'écran)', () => {
    assert.equal(montantRetiree({ montant: 10000, signe: -1 }).replace(/\s/g, ' '), '-100,00');
    assert.equal(montantRetiree({ montant: 10000, signe: 1 }).replace(/\s/g, ' '), '+100,00');
    assert.equal(montantRetiree({ montant: null, signe: 1 }), null);
  });
  test('T-PR4.25 messages d\'une écriture refusée : la phrase de la porte, « rien n\'a été enregistré » ; jamais de texte technique', () => {
    assert.equal(messageEcriture({ code: 'refus', message: 'Cette ligne est retirée : remets-la d\'abord.' }), 'Rien n’a été enregistré. Cette ligne est retirée : remets-la d\'abord.');
    assert.match(messageEcriture(new Error('boom')), /Réessaie dans un instant/);
    assert.equal(messageEcriture({ codeServeur: 'tresorerie_droit_refuse' }), 'Cet écran est réservé aux personnes autorisées.');
  });
  test('T-PR4.25 les avertissements de la base : leurs phrases, sans doublon', () => {
    assert.deepEqual(phrasesAvertissements({ avertissements: [{ message: 'a' }, { message: 'a' }, { message: 'b' }] }), ['a', 'b']);
    assert.deepEqual(phrasesAvertissements(null), []);
  });
});

describe('T-PR4.26 règles de code des fichiers de l\'écran', () => {
  // PR C (16/12/2026) : les chemins d'import sont retirés avant le contrôle (« ../crm/barre-liste.js », la barre commune des listes, n'est pas le mot « CRM » écrit à l'écran).
  const lire = (f) => readFileSync(new URL(`../js/modules/tresorerie/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/from '[^']+'/g, "from ''");
  test('T-PR4.26 ni horloge, ni fetch, ni lecture directe d\'une table, ni nom propre', () => {
    for (const f of ['logique-fenetres.js', 'fenetres.js', 'donnees.js', 'ecran-tableau.js']) {
      const t = lire(f);
      assert.doesNotMatch(t, /new Date\(|Date\.now\(|\bfetch\(|(?<!Array)\.from\(|tresorerie_v_|tresorerie_lignes/, f);
      assert.doesNotMatch(t, /Chevalier|Jérôme|Jerome|Charles|Hermes|\bCRM\b/i, f);
    }
  });
  test('H4 / point 1 (22/12/2026) une correction dit l\'avant et l\'après de chaque champ : « Corrigée : montant 100,00 € → 120,00 € » ; « – » si une valeur manque', () => {
    const n = (t) => t.replace(/[\u202f\u00a0]/g, ' ');
    const avant = { ligne: { montant_ttc: 100, numero: 'F-1', date_piece: '2026-12-01', avoir: false, urgent: false, a_confirmer: false, societe_id: 's1' }, echeances: [{ id: 'e1', date_saisie: '2026-12-20', moyen: 'virement' }] };
    assert.equal(n(resumeHistorique({ action: 'corriger', avant, apres: { montant_ttc: 120 } })), 'Corrigée : montant 100,00 € → 120,00 €');
    assert.equal(n(resumeHistorique({ action: 'corriger', avant, apres: { numero: 'F-2', date_echeance: '2026-12-30', avoir: true } })), 'Corrigée : numéro F-1 → F-2, échéance 20/12/26 → 30/12/26, avoir non → oui');
    assert.equal(n(resumeHistorique({ action: 'corriger', avant: null, apres: { montant_ttc: 120 } })), 'Corrigée : montant – → 120,00 €');
    assert.equal(n(resumeHistorique({ action: 'corriger', avant: { ligne: { numero: null } }, apres: { numero: 'F-3' } })), 'Corrigée : numéro – → F-3');
    assert.equal(resumeHistorique({ action: 'corriger', avant, apres: { societe_id: 's2' } }), 'Corrigée : société', 'la société est un identifiant : son nom seul');
    assert.equal(resumeHistorique({ action: 'corriger', avant, apres: {} }), 'Corrigée');
  });
  test('T-PR4.26 les noms d\'actions de l\'écran sont ceux de la porte (liste fermée de 13 écritures et 4 lectures)', () => {
    assert.equal(Object.keys(ACTIONS_ECRITURE).length, 13);   // 200 : + reporter ; 22/12/2026 : − defaire (plus de bouton « Défaire » dans un historique ; la porte tresorerie_defaire reste au serveur)
    assert.equal(Object.keys(ACTIONS_LECTURE).length, 4);   // H1 (17/12/2026) : + historiqueGlobal (écran « Historique ») ; D2b (19/12/2026) : − doublon (la fenêtre d'ajout ne cherche plus de doublon de facture)
    for (const nom of [...Object.values(ACTIONS_ECRITURE), ...Object.values(ACTIONS_LECTURE)]) assert.match(nom, /^tresorerie_[a-z_]+$/);
  });
  test('T-PR4.26 aucune phrase de l\'écran ne cite un prénom, un client ou « CRM »', () => {
    for (const phrase of Object.values(TEXTES_FENETRES)) assert.doesNotMatch(phrase, /Chevalier|Jérôme|Charles|\bCRM\b/i);
  });
});

describe('200 : l’historique dit les mots du dessin validé', () => {
  test('200 ligne gardée et ligne retirée', () => {
    assert.equal(resumeHistorique({ action: 'reporter', apres: { ligne_source_id: 'x' } }), 'Paiement reporté depuis la facture reçue en double');
    assert.equal(resumeHistorique({ action: 'reporter', apres: { reportee_sur_id: 'x' } }), 'Retirée : paiement reporté sur la facture gardée');
  });
});
