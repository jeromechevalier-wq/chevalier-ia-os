// Module Trésorerie, PR 3 : la logique de l'ÉCRAN (js/modules/tresorerie/logique.js) : formats et textes seulement, aucune règle métier. Aucun réseau, aucune horloge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  libelleOnglet, moisAbrege, dateCourte, jourMois, montantCase, eurosTotal, nombreMilliers, cleNom, etiquetteEcheance, mentionEtat, messageErreur, texteVide, texteBandeau, MESSAGES_ERREUR, BULLES,
  VUES_TABLEAU, TEXTES, MESSAGE_ERREUR_DEFAUT, bulleManquante, LEGENDE, etatEtReglement, texteNbLignes, texteRetardImpression,
} from '../js/modules/tresorerie/logique.js';
import { numerosDeLignes, largeurMinimale, LARGEUR_NUMEROS } from '../js/os/feuille-excel.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';
import { phraseEcartPaye, bulleEcartPaye, bandeauEcartPaye, phraseMemePayee, bulleMemePayee, bandeauMemePayee, phraseReportRefuse } from '../js/modules/tresorerie/logique.js';
import { phraseEcartPaye as phraseEcartExcel, phraseMemePayee as phraseMemeExcel } from '../functions/src/base/tresorerie-excel.js';

const DOSSIER = new URL('../js/modules/tresorerie/', import.meta.url);
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('T-PR3.37 formats', () => {
  test('T-PR3.37 onglets, dates, montants', () => {
    assert.equal(libelleOnglet('2026-09'), 'SEPTEMBRE 26');
    assert.equal(libelleOnglet('2027-01'), 'JANVIER 27');
    assert.equal(libelleOnglet('x'), '');
    assert.equal(moisAbrege('2026-12'), 'déc.');
    assert.equal(dateCourte('2026-09-30'), '30/09/26');
    assert.equal(dateCourte(null), '');
    assert.equal(jourMois('2026-09-30'), '30/09');
    assert.equal(montantCase(-10000), '-100,00');
    assert.equal(montantCase(100000), '+1\u00a0000,00');
    assert.equal(montantCase(null), '');
    assert.equal(montantCase(1.5), '');
    assert.match(eurosTotal(10000), /^100,00\s€$/);
    assert.match(eurosTotal(0), /^0,00\s€$/);
    // PR « milliers » : la liste des vues et la phrase sous le titre écrivent comme le tableau (espace insécable U+00A0, jamais l'espace fine U+202F, virgule, « € »).
    assert.equal(eurosTotal(100000), '1\u00a0000,00\u00a0€');
    assert.equal(eurosTotal(280000), '2\u00a0800,00\u00a0€');
    assert.equal(eurosTotal(1320651), '13\u00a0206,51\u00a0€');
    assert.equal(nombreMilliers(150000), '1\u00a0500,00');
    assert.equal(montantCase(150000), `+${nombreMilliers(150000)}`);
    assert.ok(!/\u202f/.test(eurosTotal(123456789) + montantCase(-123456789)));
    assert.equal(cleNom(' Étoile  Sud '), 'etoile sud');
  });
  test('T-PR3.37 étiquettes d\'échéance : texte lu et genre', () => {
    assert.deepEqual(etiquetteEcheance({ type: 'retard', jours: 5 }), { texte: '5 j', lu: '5 jours de retard', genre: 'retard' });
    assert.equal(etiquetteEcheance({ type: 'retard', jours: 1 }).lu, '1 jour de retard');
    assert.deepEqual(etiquetteEcheance({ type: 'a_venir', jours: 4 }).genre, 'proche');
    assert.deepEqual(etiquetteEcheance({ type: 'a_venir', jours: 30 }).genre, 'loin');
    assert.equal(etiquetteEcheance({ type: 'a_venir', jours: 0 }).texte, 'aujourd’hui');
    assert.equal(etiquetteEcheance({ type: 'traite', jours: 12 }).texte, 'traite dans 12 j');
    assert.equal(etiquetteEcheance({ type: 'traite', jours: 12 }).lu, 'lettre de change à payer dans 12 jours');
    assert.equal(etiquetteEcheance({ type: 'traite', jours: 12, recevoir: true }).lu, 'lettre de change à encaisser dans 12 jours');
    assert.equal(etiquetteEcheance(null), null);
  });
  test('T-PR3.37 mentions d\'état', () => {
    assert.equal(mentionEtat({ etat: 'paye', paye_en: '2026-12' }), 'payée en déc.');
    assert.equal(mentionEtat({ etat: 'recu', paye_en: '2026-11' }), 'encaissée en nov.');
    assert.equal(mentionEtat({ etat: 'delegation_reglee', regle_le: '2026-09-30' }), 'réglée par le client le 30/09');
    assert.equal(mentionEtat({ etat: 'a_payer', paye_en: null }), '');
  });
  test('T-PR3.37 bandeau : singulier et pluriel', () => {
    assert.match(texteBandeau(1, 10000), /^1 facture en retard, 100,00\s€\. Clique sur « En retard » pour la voir\.$/);
    assert.match(texteBandeau(3, 30000), /^3 factures en retard.*pour les voir\.$/);
  });
});

describe('T-PR3.34 messages d\'erreur par code', () => {
  test('T-PR3.34 chaque code a son texte ; un code inconnu ou absent a le texte par défaut ; « Réessayer » seulement quand il sert', () => {
    assert.equal(messageErreur({ codeServeur: 'tresorerie_droit_refuse' }).texte, MESSAGES_ERREUR.tresorerie_droit_refuse);
    assert.equal(messageErreur({ codeServeur: 'tresorerie_droit_refuse' }).reessayer, false);
    assert.equal(messageErreur({ codeServeur: 'non_installe' }).reessayer, false);
    // T-PR3.34 : un 401/403 sans code à nous (jeton périmé, acces_refuse) mène à l'écran d'accès ; un code connu ou une panne ordinaire, jamais.
    assert.equal(messageErreur({ code: 'reconnexion', codeServeur: 'acces_refuse' }).acces, true);
    assert.equal(messageErreur({ code: 'reconnexion' }).acces, true);
    assert.equal(messageErreur({ code: 'reconnexion', codeServeur: 'tresorerie_droit_refuse' }).acces, false);
    assert.equal(messageErreur({ code: 'reponse', codeServeur: 'base_injoignable' }).acces, false);
    assert.equal(messageErreur(new Error('panne')).acces, false);
    assert.equal(messageErreur({ codeServeur: 'erreur_base' }).reessayer, true);
    assert.equal(messageErreur({ codeServeur: 'inconnu' }).texte, MESSAGE_ERREUR_DEFAUT);
    assert.equal(messageErreur(new Error('Reconnecte-toi')).texte, MESSAGE_ERREUR_DEFAUT);
    assert.equal(messageErreur(null).texte, MESSAGE_ERREUR_DEFAUT);
    assert.equal(messageErreur({ codeServeur: '__proto__' }).texte, MESSAGE_ERREUR_DEFAUT);
    for (const t of Object.values(MESSAGES_ERREUR)) assert.ok(!/reconnecte/i.test(t));
  });
  test('T-PR3.35 cas vides', () => {
    assert.equal(texteVide(false), 'Aucune facture ce mois-ci.');
    assert.equal(texteVide(true), 'Rien ici.');
  });
});

describe('T-PR3.36 données manquantes', () => {
  test('T-PR3.36 chaque case manquante a sa bulle ; une ligne des Achats non lue a celle de la lecture ratée', () => {
    for (const cas of ['echeance', 'numero', 'date', 'nonLue', 'montantAConfirmer', 'moyen', 'dateAVerifier', 'nom', 'montant']) assert.ok(BULLES[cas] && BULLES[cas].length > 10, cas);
    assert.equal(bulleManquante({ origine: 'achats' }, 'numero'), BULLES.nonLue);
    assert.equal(bulleManquante({ origine: 'saisie' }, 'numero'), BULLES.numero);
    assert.equal(bulleManquante({ origine: 'achats' }, 'moyen'), BULLES.moyen);
  });
});

describe('T-PR3.37 aucune règle métier, aucun prénom, aucun réseau direct dans le module', () => {
  const fichiers = readdirSync(DOSSIER).filter((f) => f.endsWith('.js'));
  test('T-PR3.37 aucun prénom, nom de client ni « CRM » dans le code ou les textes', () => {
    assert.ok(fichiers.length >= 7);
    for (const f of fichiers) {
      const code = sansComm(readFileSync(new URL(f, DOSSIER), 'utf8'));
      assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes/i, f);
      assert.doesNotMatch(code, /\bCRM\b/, f);
    }
  });
  test('T-PR3.37 aucun réseau direct, aucune horloge, aucune lecture de table ou de vue : tout passe par l\'action de la porte', () => {
    for (const f of fichiers) {
      const code = sansComm(readFileSync(new URL(f, DOSSIER), 'utf8'));
      assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|https?:\/\//, f);
      assert.doesNotMatch(code, /new Date\(|Date\.now\(/, f);
      assert.doesNotMatch(code, /\/rest\/v1|v_tresorerie|tresorerie_echeances|\.rpc\(|\.from\(/, f);
    }
  });
  test('T-PR3.37 aucune somme ni report calculés par l\'écran : pas de reduce sur les montants', () => {
    const code = sansComm(readFileSync(new URL('ecran-tableau.js', DOSSIER), 'utf8'));
    assert.doesNotMatch(code, /\.reduce\(|montant\s*\+|\+=\s*l\.montant/);
  });
  // PR C (16/12/2026, dessin validé « écran complet ») : les 8 boutons de filtre sont remplacés par les 8 vues de la liste « <vue> ▾ » (Urgent, Cotisations et TVA retirés, décision de Jérôme).
  test('T-PR3.37 les vues de la liste sont celles du dessin, dans l\'ordre', () => {
    assert.deepEqual(VUES_TABLEAU.map((v) => v.id), ['tout', 'a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j', 'a_payer', 'a_recevoir', 'sans_date']);
  });
});

describe('T-PR3.38 données : une seule lecture, par l\'action de la porte', () => {
  test('T-PR3.38 lireTableau appelle l\'action avec la vue, et le mois seulement s\'il est donné', async () => {
    const appels = [];
    const donnees = creerDonnees({ client: { action: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } } });
    await donnees.lireTableau();
    await donnees.lireTableau({ mois: '2026-11', vue: 'en_retard' });
    assert.deepEqual(appels, [['tresorerie_lire_tableau', { vue: 'mois' }], ['tresorerie_lire_tableau', { mois: '2026-11', vue: 'en_retard' }]]);
  });
});

// ————— Look « façon Excel » (16/12/2026, dessins validés par Jérôme) —————
describe('L look façon Excel : logique pure', () => {
  test('L2 numéros comme Excel : filtre = numéros d\'origine (ils sautent) ; tri = 1 à N ; sans filtre, rien en bleu', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => ({ x }));
    assert.deepEqual(numerosDeLignes([a, b, c, d], [a, b, c, d]), { numeros: [1, 2, 3, 4], filtre: false });
    assert.deepEqual(numerosDeLignes([a, b, c, d], [a, d]), { numeros: [1, 4], filtre: true });
    assert.deepEqual(numerosDeLignes([a, b, c, d], [d, a, c, b], { trie: true }), { numeros: [1, 2, 3, 4], filtre: false });
    assert.deepEqual(numerosDeLignes([a, b, c, d], [c, a], { trie: true }), { numeros: [1, 2], filtre: true });
    assert.deepEqual(numerosDeLignes([], []), { numeros: [], filtre: false });
  });
  test('L3 largeur minimale : les colonnes « impression seulement » ne comptent pas ; la colonne des numéros compte', () => {
    const cols = [{ min: 100 }, { min: 50, impression: 'seulement' }, { min: 40, impression: 'jamais' }];
    assert.equal(largeurMinimale(cols), 140);
    assert.equal(largeurMinimale(cols, { numeros: true }), 140 + LARGEUR_NUMEROS);
  });
  test('L4 ÉTAT et RÉGLÉ LE réunis : « PAYÉ » + « le 12/11/26 » ; IMPAYÉ sans date ; délégation réglée : la date est déjà dans sa mention', () => {
    assert.deepEqual(etatEtReglement({ etat: 'paye', regle_le: '2026-11-12' }), { mot: 'PAYÉ', date: 'le 12/11/26' });
    assert.deepEqual(etatEtReglement({ etat: 'recu', regle_le: '2026-12-03' }), { mot: 'ENCAISSÉ', date: 'le 03/12/26' });
    assert.deepEqual(etatEtReglement({ etat: 'impaye', regle_le: null }), { mot: 'IMPAYÉ', date: '' });
    assert.deepEqual(etatEtReglement({ etat: 'delegation_reglee', regle_le: '2026-09-30' }), { mot: 'DÉLÉGATION', date: '' });
  });
  test('L5 la colonne s\'appelle « RÉGLÉ PAR » ; l\'étiquette du filtre « Réglé par »', () => {
    assert.equal(TEXTES.colonnes.par, 'RÉGLÉ PAR');
    assert.equal(TEXTES.filtreMoyen, 'Réglé par');
  });
  test('L6 légende : cinq couleurs, chacune avec son mot', () => {
    assert.deepEqual(LEGENDE.map((l) => l.texte), ['IMPAYÉ (date passée)', 'à payer', 'PAYÉ / ENCAISSÉ', 'à encaisser', 'DÉLÉGATION']);
  });
  // PR C : la barre « Filtrer » est remplacée par la liste des vues (tests/tresorerie-vues-ecran.test.js) ; le compte de la barre d'état reste.
  test('L8 barre d\'état : nombre de lignes ; texte du retard à l\'impression', () => {
    assert.equal(texteNbLignes(8, 8), '8 factures');
    assert.equal(texteNbLignes(1, 1), '1 facture');
    assert.equal(texteNbLignes(3, 8), '3 sur 8 factures');
    assert.equal(texteRetardImpression(0, 0), '');
    assert.match(texteRetardImpression(2, 20000), /^2 factures en retard, 200,00\s€\.$/);
  });
});

describe('T60 (199) les phrases de l\'écart', () => {
  const E = { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false };
  const plat = (s) => s.replace(/[\u202f\u00a0]/g, ' ');
  const CAS = [
    ['C3 une part', E, -120000, '⚠ facture à 1 100,00 € : écart de 100,00 €'],
    ['C3 écart négatif : toujours écrit sans signe', { ...E, facture: 130000, ecart: -10000 }, -120000, '⚠ facture à 1 300,00 € : écart de 100,00 €'],
    ['C8 plusieurs parts', { ...E, parts: 2, total: 100000, facture: 115000, ecart: 15000 }, -50000, '⚠ parts : 1 000,00 € · facture à 1 150,00 € : écart de 150,00 €'],
    ['C9 devenue un avoir', { ...E, sens_change: true }, -120000, '⚠ la facture est devenue un avoir dans les Achats'],
    ['C9 devenue une facture', { ...E, sens_change: true }, 120000, '⚠ la facture est devenue une facture dans les Achats'],
    ['C10 plus de montant', { ...E, facture: null, ecart: null }, -120000, '⚠ la facture n’a plus de montant dans les Achats'],
  ];
  for (const [nom, e, signe, attendu] of CAS) {
    test(`${nom} : la phrase de l'écran, et la même dans le fichier Excel`, () => {
      assert.equal(plat(phraseEcartPaye(e, signe)), attendu);
      assert.equal(plat(phraseEcartExcel(e, signe)), plat(phraseEcartPaye(e, signe)));
    });
  }
  test('C3 la bulle et le bandeau disent le montant payé, la date, la facture d\'aujourd\'hui, et que le montant payé ne change pas', () => {
    assert.equal(plat(bulleEcartPaye(E, -120000, '2026-11-12')), 'Tu as payé 1 200,00 € le 12/11/2026. Depuis, la facture a été corrigée dans les Achats : elle est à 1 100,00 €. Le montant payé ne change pas.');
    assert.ok(!/ le /.test(bulleEcartPaye({ ...E, parts: 2 }, -120000, '2026-11-12').split('.')[0]), 'plusieurs parts : pas de date unique');
    const b = bandeauEcartPaye(E, -120000);
    assert.equal(plat(b.titre), '⚠ Payé 1 200,00 €, facture à 1 100,00 € : écart de 100,00 €.');
    assert.match(b.suite, /Le montant payé ne change pas\.$/);
    assert.match(bandeauEcartPaye({ ...E, facture: null, ecart: null }, -120000).titre, /n’a plus de montant/);
  });
});

describe('T60 lot B : la même facture sur deux lignes (textes)', () => {
  const plat2 = (t) => t.replace(/[\u00a0\u202f]/g, ' ');
  const M = { role: 'gardee', payee_le: '2026-11-12', echeance_gardee: '2026-11-30', deux_payees: false, report_possible: true, montant: 120000, moyen: 'cheque' };
  const A = { ...M, role: 'payee' };
  test('B17 les phrases du tableau sont celles du dessin, et les mêmes dans le fichier Excel', () => {
    assert.equal(phraseMemePayee(M), '⚠ même facture que la ligne payée le 12/11/2026 : ne pas payer deux fois');
    assert.equal(phraseMemePayee(A), '⚠ même facture que la ligne à payer le 30/11/2026 : ne pas payer deux fois');
    assert.equal(phraseMemePayee({ ...A, echeance_gardee: null }), '⚠ même facture que la ligne à payer : ne pas payer deux fois');
    for (const m of [M, A, { ...M, deux_payees: true }, { ...A, echeance_gardee: null }]) assert.equal(phraseMemeExcel(m), phraseMemePayee(m));
  });
  test('B8 les deux payées : « payée deux fois ? » et la bulle qui renvoie au relevé', () => {
    const d = { ...M, deux_payees: true, report_possible: false };
    assert.equal(phraseMemePayee(d), '⚠ payée deux fois ?');
    assert.match(bulleMemePayee(d), /relevé de banque/);
    assert.match(bandeauMemePayee(d).titre, /Payée deux fois/);
  });
  test('B17 le bandeau dit le montant et le moyen ; sans report possible, aucune invitation au bouton', () => {
    assert.equal(plat2(bandeauMemePayee(M).suite), 'Cette facture est déjà payée sur l’autre ligne (1 200,00 €, chèque). Reporte le paiement ici : l’autre ligne sera retirée, jamais supprimée.');
    assert.doesNotMatch(bulleMemePayee({ ...M, report_possible: false }), /Clique sur/);
    assert.doesNotMatch(bandeauMemePayee({ ...M, report_possible: false }).suite, /Reporte le paiement ici/);
  });
  test('B17 refus : la phrase du serveur telle quelle ; autre panne : la phrase habituelle', () => {
    assert.equal(phraseReportRefuse({ codeServeur: 'reporter_deja_engagee', message: 'Report impossible.' }, 'autre'), 'Report impossible.');
    assert.equal(phraseReportRefuse({ codeServeur: 'erreur_base', message: 'x' }, 'autre'), 'autre');
  });
});
