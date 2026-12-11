// Module Achats « Fournisseurs » (refonte PR A15-2) : règles pures. Une ligne par fournisseur, ses IBAN avec leur état (LA fonction commune `etatIban`, mots du lexique IBAN).
// I10 une ligne par fournisseur (IBAN montré, « + N autres », état du plus à risque) ; I11 cadre des IBAN suspects ; I12 cible des gestes ; B2 compteur, B3 tri, B4 recherche,
// B5 filtre par état ; I18 export (une ligne par IBAN, sans l'IBAN) ; D format de l'IBAN ; E dates ; A34 ligne de résumé du cadre replié ; A35 fournisseurs sans IBAN.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  cibleDe, CRITERES_FOURNISSEURS_VIDES, dateFr, dateJourFichier, filtrerFournisseurs, fournisseursDepuis, ibanLisible, ibansSuspects, ibanValide, lignesIban,
  lireTriFournisseurs, normaliserIban, pastillesFournisseurs, retirerCritereFournisseur, texteAutres, texteCompteur, trierFournisseurs, TRI_FOURNISSEURS_DEFAUT, ETATS_FOURNISSEUR, LIBELLE_ETAT_FOURNISSEUR,
  texteResumeSuspects, valeursFournisseurs, TEXTE_SANS_NOM, nombreFiltresFournisseurs, colonneFiltreeFournisseur, triApresClicColonneFournisseur, CRITERES_TRI_FOURNISSEURS,
} from '../js/modules/achatsfournisseurs/logique.js';
import { valeurSurcout } from '../js/modules/achatscommun/surcout-fournisseurs-detail.js';
import { cellulesSurcoutCsv, BOM, construireCsv, ENTETES_FOURNISSEURS, formaterCellule, fournisseursCsv, nomFichierFournisseurs, nombreCsv, protegerFormule, TEXTE_RIEN_A_EXPORTER } from '../js/modules/achatsfournisseurs/csv.js';
import { IBAN, IBAN2, IBAN3, IBAN_NL, IBAN_BE, ligne, conf } from './fixtures/achats/fournisseurs.js';
import { possibilites, corpsExact, corpsSaisie, creerGestesIban, messageSaisie, MESSAGE_IBAN_SAISI_INVALIDE, RAISON_SUPABASE, nombreNouveauxSuspects, phraseNouveauxSuspects,
  AVERTISSEMENT_FAUX_AILLEURS, RAISON_AILLEURS_SANS_FACTURE, AVERTISSEMENT_FACTURE_REFUSEE, confirmationAilleurs } from '../js/modules/achatscommun/gestes-iban.js';
import { verifierNouveauFournisseur, corpsNouveauFournisseur, messageCree, texteAnnuaire, creerGestesFournisseur, numeroValide, MESSAGES_NOUVEAU } from '../js/modules/achatscommun/nouveau-fournisseur.js';
import { lireIbansSaisis, TABLE_IBANS_SAISIS, VUE_ETAT_IBANS_SAISIS, etatAvecBase } from '../js/modules/achatscommun/ibans-saisis.js';

const IBAN_FAUX_CLE = 'FR7630006000011234567890188'; // clé de contrôle fausse : « IBAN suspect (mal lu) »
const depuis = (file, verifs = [], faux = []) => fournisseursDepuis(lignesIban(file, verifs, faux));

describe('I10. une ligne par fournisseur', () => {
  test('I10a. un IBAN vu sur des factures, jamais vérifié : « IBAN à vérifier », un seul IBAN, pas de « + N autres »', () => {
    const [f] = depuis([ligne()]);
    assert.equal(f.etat, 'a_verifier'); assert.equal(f.ibans.length, 1); assert.equal(f.autres, 0); assert.equal(texteAutres(f.autres), '');
    assert.equal(f.montre.iban, IBAN); assert.equal(f.nbFactures, 2); assert.equal(f.aVerifier.length, 1); assert.equal(f.montre.factureId, 'f1');
  });
  test('I10b. vérifié : « IBAN vérifié », rien à vérifier ; l’IBAN montré est le dernier vérifié', () => {
    const [f] = depuis([ligne()], [conf()]);
    assert.equal(f.etat, 'verifie'); assert.equal(f.aVerifier.length, 0); assert.equal(f.montre.iban, IBAN); assert.equal(f.montre.verificationId, 'c1');
    assert.equal(LIBELLE_ETAT_FOURNISSEUR[f.etat], 'IBAN vérifié');
  });
  test('I10c. deux IBAN pour un fournisseur : UNE ligne, « + 1 autre », l’état est celui du plus à risque, l’IBAN montré reste le vérifié', () => {
    const r = depuis([ligne(), ligne({ iban: IBAN2, derniere_facture_le: '2026-11-25T09:00:00Z', facture_a_confirmer: 'f2' })], [conf()]);
    assert.equal(r.length, 1);
    const [f] = r;
    assert.equal(f.autres, 1); assert.equal(texteAutres(f.autres), '+ 1 autre'); assert.equal(texteAutres(3), '+ 3 autres');
    assert.equal(f.montre.iban, IBAN);
    assert.equal(f.etat, 'suspect'); // un autre IBAN alors qu'un IBAN est vérifié
    assert.equal(f.raison, 'Ce n’est pas l’IBAN vérifié de ce fournisseur');
    assert.deepEqual(f.ibans.map((x) => x.etat), ['suspect', 'verifie']);
    assert.deepEqual(f.aVerifier.map((x) => x.iban), [IBAN2]);
    assert.equal(f.nbFactures, 4); assert.equal(f.derniere, '2026-11-25T09:00:00Z');
  });
  test('I10d. sans IBAN vérifié, l’IBAN montré est le plus récent vu', () => {
    const [f] = depuis([ligne(), ligne({ iban: IBAN2, derniere_facture_le: '2026-11-25T09:00:00Z' })]);
    assert.equal(f.montre.iban, IBAN2);
  });
  test('I10e. les états du lexique : faux (déclaré), ancien (le fournisseur a changé d’IBAN), suspect (mal lu, vu ailleurs, vérifié pour un autre)', () => {
    const declare = { id: 'd1', fournisseur_id: 'fo', siren: '830825741', iban: IBAN, declare_le: '2026-11-20T10:00:00Z', reponse: 'Compte fermé' };
    assert.equal(depuis([ligne()], [], [declare])[0].etat, 'faux');
    const change = conf({ revoque_le: '2026-11-21T10:00:00Z', motif_revocation: 'Le fournisseur a changé d’IBAN : nouvelle banque' });
    const [a] = depuis([ligne()], [change]);
    assert.equal(a.etat, 'ancien'); assert.match(a.raison, /Le fournisseur a changé d’IBAN le 21\/11\/2026/);
    assert.equal(depuis([ligne({ iban: IBAN_FAUX_CLE })])[0].etat, 'suspect');
    assert.equal(depuis([ligne({ vu_chez_autre_siren: true })])[0].raison, 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
    assert.equal(depuis([ligne()], [conf({ id: 'c9', fournisseur_id: 'autre', siren: '552100554' })]).find((f) => f.fournisseurId === 'fo').raison, 'Cet IBAN est vérifié pour un autre fournisseur');
  });
  test('I10f. ordre par défaut : le plus à risque d’abord, puis la dernière facture la plus récente', () => {
    const r = depuis([
      ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'A' }),
      ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'B', iban: IBAN2, vu_chez_autre_siren: true }),
      ligne({ fournisseur_id: 'c', siren: '100000003', nom: 'C', iban: IBAN3, derniere_facture_le: '2026-11-25T09:00:00Z' }),
    ]);
    assert.deepEqual(r.map((f) => f.nom), ['B', 'C', 'A']);
  });
  test('I10g. aucune donnée : liste vide', () => { assert.deepEqual(depuis([]), []); });
});

describe('I11. cadre des IBAN suspects', () => {
  test('I11a. un élément par IBAN suspect, avec sa raison ; rien quand il n’y en a pas', () => {
    const r = depuis([ligne({ vu_chez_autre_siren: true }), ligne({ fournisseur_id: 'z', siren: '100000009', nom: 'Z', iban: IBAN_FAUX_CLE }), ligne({ fournisseur_id: 'y', siren: '100000008', nom: 'Y', iban: IBAN3 })]);
    const s = ibansSuspects(r);
    assert.equal(s.length, 2);
    assert.ok(s.every((x) => x.ligne.etat === 'suspect' && x.ligne.raison));
    assert.deepEqual(ibansSuspects(depuis([ligne()])), []);
  });
});

describe('I12. cible des gestes', () => {
  test('I12a. la cible porte le fournisseur, l’IBAN, son état, la facture qui sert à le vérifier et la vérification active', () => {
    const [f] = depuis([ligne(), ligne({ iban: IBAN2 })], [conf()]);
    const suspect = f.ibans.find((x) => x.iban === IBAN2);
    assert.deepEqual(cibleDe(f, suspect), { fournisseurId: 'fo', nom: 'Point P', siren: '830825741', iban: IBAN2, etat: { etat: 'suspect', code: 'autre_iban_verifie', raison: 'Ce n’est pas l’IBAN vérifié de ce fournisseur' }, factureId: 'f1', verificationId: null, facturesLues: true, saisi: false, surRefusee: false, fauxAilleurs: false, nomAilleurs: null, nouveauxSuspects: 0 });
    assert.equal(cibleDe(f, f.ibans.find((x) => x.iban === IBAN)).verificationId, 'c1');
  });
});

// A78 (037) : le tableau pose `surRefusee` d'après la vue (vu_seulement_sur_refusee, aucune facture à vérifier), `fauxAilleurs` et `nomAilleurs`.
describe('A78-6. tableau : IBAN vu seulement sur une facture refusée', () => {
  const refusee = (o = {}) => ligne({ vu_seulement_sur_refusee: true, facture_a_confirmer: null, ...o });
  test('A78-6 la ligne de la vue « seulement sur refusée » sans facture à vérifier : surRefusee vrai, « L’IBAN est exact » cliquable avec l’avertissement de Jérôme', () => {
    const [f] = depuis([refusee()]);
    const l = f.ibans[0];
    assert.deepEqual([l.surRefusee, l.fauxAilleurs, l.nomAilleurs, l.factureId], [true, false, null, null]);
    const cible = cibleDe(f, l);
    assert.deepEqual(possibilites(cible).exact, { ok: true, raison: null, avertissements: [AVERTISSEMENT_FACTURE_REFUSEE], alertes: ['facture_refusee'] });
    const corps = corpsExact(cible, 'M. Martin au 04 00 00 00 00', { malgreAlerte: true });
    assert.equal('facture_id' in corps, false);
    assert.deepEqual([corps.malgre_alerte, corps.raisons_alerte], [true, ['facture_refusee']]);
  });
  test('A78-6 pas « seulement sur refusée » (une facture non refusée existe) ou facture à vérifier présente : surRefusee faux', () => {
    assert.equal(depuis([ligne()])[0].ibans[0].surRefusee, false);
    assert.equal(depuis([ligne({ vu_seulement_sur_refusee: true, facture_a_confirmer: 'f9' })])[0].ibans[0].surRefusee, false);
  });
  test('A78-6 déclaré faux pour un AUTRE SIREN : fauxAilleurs vrai (avertissement « faux_ailleurs » en plus) ; déclaré faux pour CE SIREN : IBAN faux, rien de plus', () => {
    const f = depuis([refusee()], [], [{ iban: IBAN, siren: '111111118', fournisseur_id: 'autre', declare_le: '2026-11-01T10:00:00Z', reponse: 'Pas son compte' }]).find((x) => x.fournisseurId === 'fo');
    assert.equal(f.ibans[0].fauxAilleurs, true);
    assert.deepEqual(possibilites(cibleDe(f, f.ibans[0])).exact.alertes, ['faux_ailleurs', 'facture_refusee']);
    const [g] = depuis([refusee()], [], [{ iban: IBAN, siren: '830825741', fournisseur_id: 'fo', declare_le: '2026-11-01T10:00:00Z', reponse: 'Faux' }]);
    assert.deepEqual([g.ibans[0].etat, g.ibans[0].fauxAilleurs], ['faux', false]);
  });
  test('A78-6 déjà vérifié pour un autre fournisseur (décision de Jérôme du 30/11) : nomAilleurs = son nom, seconde confirmation avec les deux noms', () => {
    const f = depuis([refusee()], [conf({ id: 'c9', fournisseur_id: 'autre', nom: 'Négoce Témoin', siren: '111111118' })]).find((x) => x.fournisseurId === 'fo');
    const l = f.ibans[0];
    assert.equal(l.nomAilleurs, 'Négoce Témoin');
    const p = possibilites(cibleDe(f, l)).exact;
    assert.deepEqual(p, { ok: true, raison: null, avertissements: [AVERTISSEMENT_FACTURE_REFUSEE], alertes: ['verifie_ailleurs', 'facture_refusee'],
      confirmationForte: confirmationAilleurs('Négoce Témoin', 'Point P') });
    assert.equal(p.confirmationForte, 'Cet IBAN est déjà vérifié pour Négoce Témoin. Tu as vérifié par téléphone que Point P utilise bien ce compte ?');
  });
});

// A52 : la fenêtre prévient avant « L'IBAN est exact » que les autres IBAN du fournisseur encore « à vérifier » deviendront suspects (règle autre_iban_verifie).
describe('A52. autres IBAN qui deviendront suspects', () => {
  // Ce que la règle fait vraiment : les IBAN « à vérifier » qui passent « suspect » une fois `iban` vérifié.
  const vraimentDevenus = (file, iban) => {
    const [avant] = depuis(file); const [apres] = depuis(file, [conf({ iban })]);
    return apres.ibans.filter((x) => x.iban !== iban && x.etat === 'suspect' && avant.ibans.find((y) => y.iban === x.iban).etat === 'a_verifier').length;
  };
  test('A52-1 deux autres IBAN à vérifier : « Ses 2 autres IBAN deviendront suspects » (un IBAN déjà suspect ne compte pas)', () => {
    const file = [ligne(), ligne({ iban: IBAN2, facture_a_confirmer: 'f2' }), ligne({ iban: IBAN3, facture_a_confirmer: 'f3' }), ligne({ iban: IBAN_NL, facture_a_confirmer: 'f4', vu_chez_autre_siren: true })];
    const [f] = depuis(file);
    const cible = cibleDe(f, f.ibans.find((x) => x.iban === IBAN));
    assert.equal(cible.nouveauxSuspects, 2);
    assert.equal(cible.nouveauxSuspects, vraimentDevenus(file, IBAN));
    assert.equal(phraseNouveauxSuspects(cible.nouveauxSuspects), 'Ses 2 autres IBAN deviendront suspects');
  });
  test('A52-2 un seul autre IBAN à vérifier : « Son autre IBAN deviendra suspect »', () => {
    const file = [ligne(), ligne({ iban: IBAN_BE, facture_a_confirmer: 'f2' })];
    const [f] = depuis(file);
    const cible = cibleDe(f, f.ibans.find((x) => x.iban === IBAN));
    assert.equal(cible.nouveauxSuspects, 1);
    assert.equal(cible.nouveauxSuspects, vraimentDevenus(file, IBAN));
    assert.equal(phraseNouveauxSuspects(1), 'Son autre IBAN deviendra suspect');
  });
  test('A52-3 aucun autre IBAN à vérifier : aucune phrase (un seul IBAN, l’autre déjà vérifié, ou fournisseur sans SIREN)', () => {
    const [seul] = depuis([ligne()]);
    assert.equal(cibleDe(seul, seul.ibans[0]).nouveauxSuspects, 0);
    const [f] = depuis([ligne(), ligne({ iban: IBAN2 })], [conf()]);
    assert.equal(cibleDe(f, f.ibans.find((x) => x.iban === IBAN2)).nouveauxSuspects, 0);
    assert.equal(nombreNouveauxSuspects(null, IBAN, [{ iban: IBAN2, etat: 'a_verifier' }]), 0);
    assert.equal(phraseNouveauxSuspects(0), null);
  });
  test('A52-4 fiche du volet (lignes sans SIREN, celles du fournisseur) : même compte, un IBAN compté une seule fois', () => {
    const lignes = [{ iban: IBAN, etat: 'a_verifier' }, { iban: IBAN2, etat: 'a_verifier' }, { iban: IBAN2, etat: 'a_verifier' }, { iban: IBAN3, etat: 'faux' }, { iban: IBAN_NL, etat: 'ancien' }];
    assert.equal(nombreNouveauxSuspects('830825741', IBAN, lignes), 1);
    assert.equal(nombreNouveauxSuspects('830825741', IBAN, [{ iban: IBAN2, etat: 'a_verifier', siren: '999999999' }]), 0);
  });
});

describe('B2. compteur et pluriels', () => {
  test('B2a. 0', () => { assert.equal(texteCompteur([]), '0 fournisseur · 0 IBAN suspect · 0 IBAN à vérifier'); });
  test('B2b. 1 et 2', () => {
    const r = depuis([ligne({ fournisseur_id: 'a', siren: '100000001' }), ligne({ fournisseur_id: 'b', siren: '100000002', iban: IBAN2, vu_chez_autre_siren: true }), ligne({ fournisseur_id: 'c', siren: '100000003', iban: IBAN3 })]);
    assert.equal(texteCompteur(r), '3 fournisseurs · 1 IBAN suspect · 2 IBAN à vérifier');
  });
  test('B2c. avec un filtre : « k sur N »', () => {
    const r = depuis([ligne({ fournisseur_id: 'a', siren: '100000001' }), ligne({ fournisseur_id: 'b', siren: '100000002', iban: IBAN2 })]);
    assert.equal(texteCompteur(r, 1), '1 sur 2 fournisseurs · 0 IBAN suspect · 2 IBAN à vérifier');
  });
  test('B2d. le compteur compte des IBAN, pas des fournisseurs (relecture Fable PR 808) : un fournisseur à deux IBAN suspects compte pour 2', () => {
    const f = { ibans: [{ etat: 'suspect' }, { etat: 'suspect' }, { etat: 'faux' }], etat: 'faux' };
    const g = { ibans: [{ etat: 'a_verifier' }, { etat: 'verifie' }], etat: 'a_verifier' };
    assert.equal(texteCompteur([f, g]), '2 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier');
  });
});

describe('B3. tri', () => {
  const lignes = depuis([
    ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Électro', nb_factures: 5, derniere_facture_le: '2026-10-01T09:00:00Z' }),
    ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'béton', iban: IBAN2, nb_factures: 1, derniere_facture_le: '2026-11-20T09:00:00Z' }),
  ], [conf({ id: 'c3', fournisseur_id: 'c', siren: '100000003', nom: 'Chaux', iban: IBAN3 })]);
  const noms = (l) => l.map((x) => x.nom);
  test('B3a. défaut : l’ordre de la liste (le plus à risque d’abord), inversable', () => {
    assert.deepEqual(noms(trierFournisseurs(lignes, TRI_FOURNISSEURS_DEFAUT)), ['béton', 'Électro', 'Chaux']);
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'defaut', sens: 'desc' })), ['Chaux', 'Électro', 'béton']);
  });
  test('B3b. nom sans accents', () => { assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'nom', sens: 'asc' })), ['béton', 'Chaux', 'Électro']); });
  test('B3c. nombre de factures : le fournisseur sans donnée reste en dernier dans les deux sens', () => {
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'factures', sens: 'desc' })), ['Électro', 'béton', 'Chaux']);
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'factures', sens: 'asc' })), ['béton', 'Électro', 'Chaux']);
  });
  test('B3d. ne modifie pas la liste reçue ; tri mémorisé relu, inconnu = défaut', () => {
    const avant = [...lignes]; trierFournisseurs(lignes, { critere: 'nom', sens: 'desc' }); assert.deepEqual(lignes, avant);
    assert.deepEqual(lireTriFournisseurs('nom:desc'), { critere: 'nom', sens: 'desc' });
    assert.deepEqual(lireTriFournisseurs('pirate:asc'), TRI_FOURNISSEURS_DEFAUT); assert.deepEqual(lireTriFournisseurs(null), TRI_FOURNISSEURS_DEFAUT);
  });
});

describe('B4. recherche', () => {
  const lignes = depuis([ligne({ nom: 'Électro Sud' })], [conf({ fournisseur_id: 'k', nom: 'Chaux & Fils', siren: '552100554', iban: IBAN2 })]);
  const trouve = (q) => filtrerFournisseurs(lignes, { ...CRITERES_FOURNISSEURS_VIDES, recherche: q }).map((l) => l.nom);
  test('B4a. nom sans casse ni accents', () => { assert.deepEqual(trouve('electro'), ['Électro Sud']); assert.deepEqual(trouve('SUD élec'), ['Électro Sud']); });
  test('B4b. SIREN', () => { assert.deepEqual(trouve('552100'), ['Chaux & Fils']); });
  test('B4c. un de ses IBAN, avec ou sans espaces', () => { assert.deepEqual(trouve(IBAN), ['Électro Sud']); assert.deepEqual(trouve('FR14 2004 1010'), ['Chaux & Fils']); });
  test('B4d. rien de trouvé, et recherche vide = tout', () => { assert.deepEqual(trouve('zzzz'), []); assert.equal(trouve('  ').length, 2); });
});

describe('B5. filtre par état (celui de la pastille du fournisseur)', () => {
  const lignes = depuis([
    ligne({ fournisseur_id: 'a', siren: '100000001' }), ligne({ fournisseur_id: 'b', siren: '100000002', iban: IBAN2, vu_chez_autre_siren: true }),
  ], [conf({ id: 'c4', fournisseur_id: 'd', siren: '100000004', iban: IBAN3 })]);
  const etats = (e) => filtrerFournisseurs(lignes, { recherche: '', etats: e }).map((l) => l.etat).sort();
  test('B5a. chaque état seul, cumul, aucun = tout', () => {
    assert.deepEqual(etats(['a_verifier']), ['a_verifier']); assert.deepEqual(etats(['suspect']), ['suspect']); assert.deepEqual(etats(['verifie']), ['verifie']);
    assert.deepEqual(etats(['suspect', 'verifie']), ['suspect', 'verifie']); assert.equal(etats([]).length, 3);
  });
  test('B5b. pastilles et retrait d’un état (mots du lexique)', () => {
    const c = { recherche: 'x', etats: ['suspect', 'faux'] };
    assert.deepEqual(pastillesFournisseurs(c).map((p) => p.libelle), ['État : IBAN suspect', 'État : IBAN faux']);
    assert.deepEqual(retirerCritereFournisseur(c, { cle: 'etat', valeur: 'suspect', libelle: '' }), { recherche: 'x', etats: ['faux'] });
  });
  test('B5c. les états ont le mot du lexique (11/12/2026 : + masqué, + connu par l’historique)', () => {
    assert.deepEqual([...ETATS_FOURNISSEUR], ['faux', 'suspect', 'a_verifier', 'ancien', 'masque', 'connu', 'verifie']);
    assert.deepEqual(ETATS_FOURNISSEUR.map((e) => LIBELLE_ETAT_FOURNISSEUR[e]), ['IBAN faux', 'IBAN suspect', 'IBAN à vérifier', 'Ancien IBAN', 'IBAN masqué (prélèvement)', 'IBAN connu par l’historique', 'IBAN vérifié']);
  });
});

describe('A39-2 vue table (29/11/2026) : un filtre par colonne, tri par l’en-tête', () => {
  const lignes = fournisseursDepuis(lignesIban([
    ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Électro Sud', nb_factures: 5 }),
    ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'Chaux', iban: IBAN2, nb_factures: 1, vu_chez_autre_siren: true }),
  ], []), [{ id: 'z', siren: '100000009', nom: null }]);
  const noms = (c) => filtrerFournisseurs(lignes, { ...CRITERES_FOURNISSEURS_VIDES, ...c }).map((l) => l.nom ?? '(sans nom)');
  test('A39-2-2a Fournisseur (valeurs) : un fournisseur sans nom a un libellé ; IBAN (contient, avec ou sans espaces) ; Factures (de … à …, bornes comprises)', () => {
    assert.deepEqual(valeursFournisseurs(lignes), ['Chaux', 'Électro Sud', TEXTE_SANS_NOM]);
    assert.deepEqual(noms({ fournisseurs: ['Chaux'] }), ['Chaux']);
    assert.deepEqual(noms({ fournisseurs: [TEXTE_SANS_NOM] }), ['(sans nom)']);
    assert.deepEqual(noms({ iban: IBAN2.slice(0, 4) + ' ' + IBAN2.slice(4, 8).toLowerCase() }), ['Chaux']);
    assert.deepEqual(noms({ facturesDe: '1', facturesA: '1' }), ['Chaux']); // sans IBAN ni facture : ne passe pas
    assert.deepEqual(noms({ facturesDe: '2' }), ['Électro Sud']);
    assert.deepEqual(noms({ etats: ['suspect'] }), ['Chaux']); // le filtre d'avant, inchangé
  });
  test('A39-2-2b compte, pastilles (ordre des colonnes), retrait, entonnoir en couleur', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, fournisseurs: ['Chaux'], iban: 'FR14', etats: ['suspect'], facturesDe: '2', facturesA: '' };
    assert.equal(nombreFiltresFournisseurs(c), 4);
    assert.deepEqual(pastillesFournisseurs(c).map((p) => p.libelle), ['Fournisseur : Chaux', 'IBAN contient « FR14 »', 'État : IBAN suspect', 'Au moins 2 factures']);
    assert.deepEqual(pastillesFournisseurs(c).reduce((x, p) => retirerCritereFournisseur(x, p), c), { ...CRITERES_FOURNISSEURS_VIDES });
    for (const col of ['fournisseur', 'iban', 'etat', 'factures']) assert.equal(colonneFiltreeFournisseur(c, col), true);
    for (const col of ['fournisseur', 'iban', 'etat', 'factures']) assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, col), false);
    assert.equal(nombreFiltresFournisseurs({ recherche: '', etats: [] }), 0); // ancienne forme des critères : rien ne casse
  });
  test('A39-2-3 chaque colonne se trie (IBAN, État : hors du menu) ; un second clic inverse le sens', () => {
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'defaut', sens: 'asc' }, 'nom'), { critere: 'nom', sens: 'asc' });
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'nom', sens: 'asc' }, 'nom'), { critere: 'nom', sens: 'desc' });
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'nom', sens: 'asc' }, 'factures'), { critere: 'factures', sens: 'desc' });
    for (const id of ['iban', 'etat']) assert.equal(CRITERES_TRI_FOURNISSEURS.find((c) => c.id === id).menu, false);
    const n = (t) => trierFournisseurs(lignes, t).map((l) => l.nom ?? '(sans nom)');
    assert.deepEqual(n({ critere: 'etat', sens: 'asc' }), ['Chaux', 'Électro Sud', '(sans nom)']); // le plus à risque d'abord ; sans IBAN en dernier
    assert.deepEqual(n({ critere: 'etat', sens: 'desc' }), ['Électro Sud', 'Chaux', '(sans nom)']);
    assert.equal(n({ critere: 'iban', sens: 'asc' }).at(-1), '(sans nom)');
    assert.deepEqual(lireTriFournisseurs('etat:desc'), { critere: 'etat', sens: 'desc' });
  });
});

describe('I18. export des fournisseurs : une ligne par IBAN, sans l’IBAN', () => {
  const lignes = depuis([
    ligne({ nom: 'A;B "chez" lui\nligne', nb_factures: 3 }), ligne({ iban: IBAN2, nb_factures: 1, derniere_facture_le: '2026-11-19T09:00:00Z' }),
    ligne({ fournisseur_id: 'q', siren: '100000002', nom: '=CMD()', iban: IBAN3 }),
  ], [conf({ id: 'c5', fournisseur_id: 'k', nom: 'Chaux', siren: '552100554', iban: 'FR7611111222223333344444555' }), conf()]);
  const csv = fournisseursCsv(lignes);
  const rangs = csv.replace(BOM, '').split('\r\n').filter(Boolean);
  test('I18a. en-têtes (N3-B : « Remarque » en dernière colonne) ; une ligne par IBAN (le fournisseur à deux IBAN a deux lignes)', () => {
    assert.equal(rangs[0], ENTETES_FOURNISSEURS.join(';'));
    assert.deepEqual([...ENTETES_FOURNISSEURS], ['Fournisseur', 'SIREN', 'État', 'Nombre de factures', 'Dernière facture', 'Total dépensé HT (€)', 'Surcoût sur un an au dernier prix (€)', 'Surcoût sur un an au prix moyen (€)', 'Remarque', 'Nom court', 'Articles en négociation', 'Sans nouvelles depuis (jours)', 'Articles à décider', 'Articles terminés', 'Avoir envisageable (€)', 'Hausse sur un an (€)', 'À relancer (jours)']); // 062 : « Nom court », puis les négociations, ajoutés À LA FIN
    assert.equal(rangs.length, 1 + 4);
  });
  test('I18b. l’état en mots du lexique ; nombre de factures vide pour un IBAN connu seulement par sa vérification', () => {
    assert.ok(csv.includes(';IBAN vérifié;3;18/11/2026')); assert.ok(csv.includes(';IBAN suspect;1;19/11/2026'));
    // N3-B (cas 3 du 02/12/2026) : sans lecture du surcoût (F4), les deux colonnes de chiffres restent vides et « Remarque » dit pourquoi, une seule fois.
    assert.match(csv, /Chaux;552100554;IBAN vérifié;;;;;;"Total dépensé : pas disponible pour l’instant ; Surcoût : pas disponible pour l’instant";;;;;;;;\r\n/);
  });
  test('I18c. échappement des « ; », guillemets, retours à la ligne et formules ; aucun IBAN dans le fichier', () => {
    assert.ok(csv.includes('"A;B ""chez"" lui\nligne"')); assert.ok(csv.includes("'=CMD()"));
    for (const i of [IBAN, IBAN2, IBAN3]) assert.ok(!csv.includes(i));
    assert.doesNotMatch(csv, /FR\d\d|DE\d\d/);
  });
  test('I18d. nom du fichier, et date du jour à Paris', () => {
    assert.equal(nomFichierFournisseurs('2026-11-23'), 'fournisseurs-2026-11-23.csv');
    assert.equal(dateJourFichier(new Date('2026-11-22T23:30:00Z')), '2026-11-23'); // minuit passé à Paris
    assert.equal(dateJourFichier(new Date('2026-07-01T12:00:00Z')), '2026-07-01');
    assert.equal(TEXTE_RIEN_A_EXPORTER, 'Rien à exporter');
  });
  test('B6f. cellules : accents tels quels, guillemets doublés, tout début de formule protégé, nombre négatif sans apostrophe, vide pour null et nombre invalide', () => {
    assert.equal(formaterCellule('Électricité é à ç'), 'Électricité é à ç');
    assert.equal(formaterCellule('dit "ok"'), '"dit ""ok"""');
    assert.equal(formaterCellule('a;b'), '"a;b"');
    for (const t of ['=1+1', '+33', '-5', '@SOMME(A1)', '\tx', '\rx']) assert.equal(protegerFormule(t), `'${t}`);
    assert.equal(formaterCellule('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
    assert.equal(protegerFormule('Normal -tiret'), 'Normal -tiret');
    assert.equal(formaterCellule(-100), '-100,00'); assert.equal(formaterCellule(1234.5), '1234,50'); assert.equal(nombreCsv(0), '0,00');
    for (const v of [null, undefined, NaN, '']) assert.equal(formaterCellule(v), '');
  });
  test('B6g. fichier : BOM, séparateur « ; », fin de ligne Windows ; liste vide = seulement les en-têtes', () => {
    assert.equal(construireCsv(['A', 'B'], [['x', 1.5]]), `${BOM}A;B\r\nx;1,50\r\n`);
    assert.equal(fournisseursCsv([]), `${BOM}${ENTETES_FOURNISSEURS.join(';')}\r\n`);
  });
});

describe('D. format de l\'IBAN', () => {
  test('D1. des IBAN valides de plusieurs pays, avec ou sans espaces et casse', () => {
    for (const i of [IBAN, IBAN2, 'DE89370400440532013000', 'GB82WEST12345698765432', 'ES9121000418450200051332', 'IT60X0542811101000000123456', 'NL91ABNA0417164300', 'BE68539007547034', 'CH9300762011623852957', 'LU280019400644750000']) assert.equal(ibanValide(i), true, i);
    assert.equal(ibanValide('fr76 3000 6000 0112 3456 7890 189'), true);
    assert.equal(normaliserIban('fr76 3000-6000'), 'FR7630006000');
  });
  test('D2. clé fausse, longueur fausse, pays inconnu, vide, trop court : invalide', () => {
    for (const i of ['FR7630006000011234567890188', 'FR76300060000112345678901', 'ZZ7630006000011234567890189', '', '1234']) assert.equal(ibanValide(i), false, i);
    assert.equal(normaliserIban(''), null); assert.equal(normaliserIban(null), null);
  });
  test('D3. affichage par groupes de 4', () => { assert.equal(ibanLisible('FR7630006000011234567890189'), 'FR76 3000 6000 0112 3456 7890 189'); });
});

describe('E. dates', () => {
  test('E1. une date sans heure est écrite telle quelle (jamais décalée) ; un horodatage est converti en date de Paris ; vide = tiret', () => {
    assert.equal(dateFr('2026-11-05'), '05/11/2026');
    assert.equal(dateFr('2026-11-22T23:30:00Z'), '23/11/2026');
    assert.equal(dateFr(null), '—');
  });
});

describe('A34. cadre « IBAN suspects » replié : la ligne de résumé', () => {
  test('A34-1. « N IBAN suspects : voir » replié, « : masquer » déplié, avec le bon pluriel', () => {
    assert.equal(texteResumeSuspects(5, false), '5 IBAN suspects : voir');
    assert.equal(texteResumeSuspects(1, false), '1 IBAN suspect : voir');
    assert.equal(texteResumeSuspects(2, true), '2 IBAN suspects : masquer');
  });
});

describe('A35. les fournisseurs sans IBAN sont aussi dans la liste', () => {
  const fiches = [{ id: 'fo', siren: '830825741', nom: 'Point P' }, { id: 'fo-sans', siren: '900000009', nom: 'Bois Sans Iban' }];
  test('A35-3a. une fiche sans aucun IBAN donne une ligne : état vide, aucun IBAN, rangée après les autres', () => {
    const r = fournisseursDepuis(lignesIban([ligne()], []), fiches);
    assert.deepEqual(r.map((f) => f.cle), ['fo', 'fo-sans']);
    const sans = r[1];
    assert.equal(sans.etat, null); assert.deepEqual(sans.ibans, []); assert.equal(sans.montre, null); assert.equal(sans.autres, 0);
    assert.deepEqual(sans.aVerifier, []); assert.equal(sans.nbFactures, null); assert.equal(sans.nom, 'Bois Sans Iban'); assert.equal(sans.siren, '900000009');
    assert.equal(ibansSuspects(r).length, 0);
  });
  test('A35-3b. un fournisseur qui a des IBAN n’est jamais en double ; sans fiches, rien ne change', () => {
    assert.equal(fournisseursDepuis(lignesIban([ligne()], []), [fiches[0]]).length, 1);
    assert.equal(fournisseursDepuis(lignesIban([ligne()], [])).length, 1);
    assert.equal(fournisseursDepuis([], fiches).length, 2);
  });
  test('A35-3c. compteur, recherche, filtre, tri et export comptent le fournisseur sans IBAN', () => {
    const r = fournisseursDepuis(lignesIban([ligne()], []), fiches);
    assert.equal(texteCompteur(r), '2 fournisseurs · 0 IBAN suspect · 1 IBAN à vérifier');
    assert.deepEqual(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, recherche: 'bois' }).map((f) => f.cle), ['fo-sans']);
    assert.deepEqual(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, recherche: '900000009' }).map((f) => f.cle), ['fo-sans']);
    assert.deepEqual(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, etats: ['a_verifier'] }).map((f) => f.cle), ['fo']); // pas d'état : hors d'un filtre par état
    assert.deepEqual(trierFournisseurs(r, { critere: 'nom', sens: 'asc' }).map((f) => f.cle), ['fo-sans', 'fo']);
    assert.deepEqual(trierFournisseurs(r, { critere: 'factures', sens: 'desc' }).map((f) => f.cle), ['fo', 'fo-sans']); // nombre inconnu : en dernier
    const lignesCsv = fournisseursCsv(r).split('\r\n').filter(Boolean);
    assert.equal(lignesCsv.length, 3);
    assert.equal(lignesCsv[2], 'Bois Sans Iban;900000009;;;;;;;"Total dépensé : pas disponible pour l’instant ; Surcoût : pas disponible pour l’instant";;;;;;;;'); // trois dernières colonnes vides : nom court, négociations
  });
});

// A48 et A49 (29/11/2026, migration 028) : IBAN saisi à la main (RIB reçu à part) et « + Fournisseur » avant toute facture. IBAN et SIREN d'essai inventés (banque 199xx).
describe('A48 A49 IBAN saisi à la main, nouveau fournisseur', () => {
  const SAISI = 'FR7619901000010000000000113';
  const SAISI2 = 'FR7619902000020000000000203';
  const fiche = { id: 'fo9', siren: '123456782', nom: 'Matériaux Essai' };
  const saisie = (o = {}) => ({ id: 's1', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z', ...o });

  test('A48-1 un IBAN saisi sans facture : sa ligne « IBAN à vérifier », marquée saisie à la main, sur la fiche sans IBAN', () => {
    const [f] = fournisseursDepuis(lignesIban([], [], [], [saisie()]), [fiche]);
    assert.equal(f.fournisseurId, 'fo9');
    assert.equal(f.etat, 'a_verifier');
    assert.equal(f.montre.iban, SAISI);
    assert.equal(f.montre.saisi, true);
    assert.equal(f.montre.factureId, null);
    assert.equal(f.aVerifier.length, 1);
  });
  test('A48-3 déjà vérifié pour un autre fournisseur : « IBAN suspect » ; vérifié pour lui : « IBAN vérifié »', () => {
    const ailleurs = conf({ id: 'c9', fournisseur_id: 'autre', siren: '999999999', iban: SAISI });
    const [f] = fournisseursDepuis(lignesIban([], [ailleurs], [], [saisie()]), [fiche]).filter((x) => x.fournisseurId === 'fo9');
    assert.equal(f.etat, 'suspect');
    assert.equal(f.ibans.find((x) => x.iban === SAISI).code, 'verifie_ailleurs');
    const lui = conf({ id: 'c8', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, facture_id: null });
    const [g] = fournisseursDepuis(lignesIban([], [lui], [], [saisie()]), [fiche]);
    assert.equal(g.etat, 'verifie');
  });
  test('A48-5 un IBAN seulement saisi, lu sur la facture d’un AUTRE fournisseur (autre SIREN) : « IBAN suspect » (vu ailleurs) ; lu chez lui seulement : rien ne change', () => {
    const chezAutre = ligne({ fournisseur_id: 'autre', siren: '999999999', nom: 'Autre Essai', iban: SAISI });
    const [f] = fournisseursDepuis(lignesIban([chezAutre], [], [], [saisie()]), [fiche]).filter((x) => x.fournisseurId === 'fo9');
    assert.equal(f.etat, 'suspect');
    const [g] = fournisseursDepuis(lignesIban([], [], [], [saisie()]), [fiche]);
    assert.equal(g.etat, 'a_verifier');
    const autreIban = ligne({ fournisseur_id: 'autre', siren: '999999999', nom: 'Autre Essai', iban: SAISI2 });
    const [h] = fournisseursDepuis(lignesIban([autreIban], [], [], [saisie()]), [fiche]).filter((x) => x.fournisseurId === 'fo9');
    assert.equal(h.etat, 'a_verifier');
  });
  test('A48-3 « L’IBAN est exact » permis sans facture pour un IBAN saisi (corps sans facture_id) ; toujours refusé pour un IBAN lu sans facture', () => {
    const [f] = fournisseursDepuis(lignesIban([], [], [], [saisie()]), [fiche]);
    const cible = cibleDe(f, f.montre);
    assert.equal(cible.saisi, true);
    assert.equal(possibilites(cible).exact.ok, true);
    assert.deepEqual(corpsExact(cible, 'Appel au numéro de son site'), { fournisseur_id: 'fo9', iban: SAISI, moyen_verification: 'Appel au numéro de son site' });
    assert.equal(possibilites({ ...cible, saisi: false }).exact.ok, false);
  });
  test('A48-2 saisie : IBAN vide ou clé fausse refusés avant tout envoi ; espaces et minuscules nettoyés ; chez Supabase, refusé sans rien envoyer', async () => {
    assert.throws(() => corpsSaisie('fo9', ''), /Indique l’IBAN/);
    assert.throws(() => corpsSaisie('fo9', 'FR7619901000010000000000114'), { message: MESSAGE_IBAN_SAISI_INVALIDE });
    assert.deepEqual(corpsSaisie('fo9', 'fr76 1990 1000 0100 0000 0000 113'), { fournisseur_id: 'fo9', iban: SAISI });
    const envois = [];
    const actions = { appelerActionMetier: async (nom, corps) => { envois.push([nom, corps]); return { ok: true, etat: 'a_verifier' }; } };
    assert.equal((await creerGestesIban({ actions }).saisir('fo9', SAISI)).etat, 'a_verifier');
    assert.deepEqual(envois, [['saisir_iban', { fournisseur_id: 'fo9', iban: SAISI }]]);
    await assert.rejects(creerGestesIban({ actions, supabase: true }).saisir('fo9', SAISI), { message: RAISON_SUPABASE });
    assert.equal(envois.length, 1);
    assert.equal(messageSaisie('a_verifier'), 'IBAN saisi : IBAN à vérifier');
    assert.match(messageSaisie('suspect'), /IBAN suspect/);
  });
  test('A48-1 lecteur des IBAN saisis : Supabase et table absente → [] ; panne → null ; lecture coupée → null', async () => {
    assert.equal(TABLE_IBANS_SAISIS, 'ibans_saisis');
    assert.deepEqual(await lireIbansSaisis({ estSupabase: () => true, lire: () => { throw new Error('jamais'); } }), []);
    assert.deepEqual(await lireIbansSaisis({ lire: async () => { throw Object.assign(new Error('x'), { statut: 404, codeServeur: 'relation_inconnue' }); } }), []);
    assert.equal(await lireIbansSaisis({ lire: async () => { throw Object.assign(new Error('x'), { statut: 500 }); } }), null);
    assert.equal(await lireIbansSaisis({ lire: async () => ({ lignes: [saisie()], tronque: true }) }), null);
    assert.deepEqual(await lireIbansSaisis({ lire: async () => ({ lignes: [saisie()], tronque: false }) }), [saisie()]);
  });
  test('A49-2 saisie de « + Fournisseur » : SIREN ou SIRET obligatoire et clé contrôlée, nom obligatoire, e-mail et IBAN contrôlés, case sans IBAN refusée', () => {
    const bon = { numero: '123 456 782', nom: ' Matériaux Essai ', ville: 'Valmoran', email: '', iban: '', verifie: false };
    assert.equal(verifierNouveauFournisseur(bon), null);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '' }), MESSAGES_NOUVEAU.numero);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '12345' }), MESSAGES_NOUVEAU.longueur);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '123456789' }), MESSAGES_NOUVEAU.siren);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '12345678200011' }), MESSAGES_NOUVEAU.siret);
    assert.equal(verifierNouveauFournisseur({ ...bon, nom: '  ' }), MESSAGES_NOUVEAU.nom);
    assert.equal(verifierNouveauFournisseur({ ...bon, email: 'pas-un-email' }), MESSAGES_NOUVEAU.email);
    assert.equal(verifierNouveauFournisseur({ ...bon, iban: 'FR7619901000010000000000114' }), MESSAGES_NOUVEAU.iban);
    assert.equal(verifierNouveauFournisseur({ ...bon, verifie: true }), MESSAGES_NOUVEAU.case);
    assert.ok(numeroValide('356000000') && numeroValide('35600000000048'), 'La Poste');
  });
  test('A49-3 corps de creer_fournisseur : chiffres seuls, facultatifs vides absents, case vraie ou fausse ; message avec l’état de l’IBAN', () => {
    assert.deepEqual(corpsNouveauFournisseur({ numero: '123 456 782', nom: ' Matériaux Essai ', ville: '', email: '', iban: '', verifie: false }),
      { siren: '123456782', nom: 'Matériaux Essai', verifie_au_telephone: false });
    assert.deepEqual(corpsNouveauFournisseur({ numero: '123456782', nom: 'X', ville: ' Valmoran ', email: 'compta@exemple.test', iban: 'fr76 1990 2000 0200 0000 0000 203', verifie: true }),
      { siren: '123456782', nom: 'X', verifie_au_telephone: true, ville: 'Valmoran', email: 'compta@exemple.test', iban: SAISI2 });
    assert.throws(() => corpsNouveauFournisseur({ numero: '', nom: 'X' }), { message: MESSAGES_NOUVEAU.numero });
    assert.equal(messageCree('X', 'verifie'), 'Fournisseur ajouté : X · IBAN vérifié');
    assert.equal(messageCree('X', 'a_verifier'), 'Fournisseur ajouté : X · IBAN à vérifier');
    assert.equal(messageCree('X', null), 'Fournisseur ajouté : X');
  });
  test('A49-2 annuaire : jamais bloquant (panne, numéro invalide, Supabase → « ne répond pas ») ; trouvé : pré-remplissage ; établissement fermé signalé', async () => {
    const appels = [];
    const g = creerGestesFournisseur({ actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); if (corps.numero === '123456782') return { ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', actif: false }; throw new Error('panne'); } } });
    const r = await g.chercher('123 456 782');
    assert.equal(r.nom, 'MATERIAUX ESSAI');
    assert.match(texteAnnuaire(r), /pré-remplis/);
    assert.match(texteAnnuaire(r), /fermé/);
    assert.deepEqual(await g.chercher('12345678200029'), { disponible: false }); // SIRET de clé fausse : aucun appel
    assert.deepEqual(appels, [['chercher_entreprise', { numero: '123456782' }]]);
    assert.deepEqual(await creerGestesFournisseur({ actions: { appelerActionMetier: async () => { throw new Error('panne'); } } }).chercher('123456782'), { disponible: false });
    assert.match(texteAnnuaire({ disponible: false }), /ne répond pas/);
    assert.match(texteAnnuaire({ disponible: true, trouve: false }), /pas dans l’annuaire/);
    const supa = creerGestesFournisseur({ supabase: true, actions: { appelerActionMetier: async () => { throw new Error('jamais'); } } });
    assert.deepEqual(await supa.chercher('123456782'), { disponible: false });
    await assert.rejects(supa.creer({ numero: '123456782', nom: 'X' }), /Pas encore possible/);
  });
});

// A71 (29/11/2026, migration 033) : IBAN saisi à la main, trois durcissements anti-fraude. IBAN et SIREN d'essai inventés (banque 199xx).
describe('A71 IBAN saisi : l’état écrit par la base, « déclaré faux ailleurs », « vérifié ailleurs » sans facture', () => {
  const SAISI = 'FR7619901000010000000000113';
  const fiche = { id: 'fo9', siren: '123456782', nom: 'Matériaux Essai' };
  const saisie = (o = {}) => ({ id: 's1', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z', ...o });
  const ligneDe = (lignes) => fournisseursDepuis(lignes, [fiche]).find((x) => x.fournisseurId === 'fo9').ibans.find((x) => x.iban === SAISI);

  test('A71-2 l’état de la base est lu : « suspect » (vu ailleurs) sans qu’aucune facture d’un autre fournisseur ne soit lue par l’écran', () => {
    const l = ligneDe(lignesIban([], [], [], [saisie({ etat_base: 'suspect', code_base: 'vu_ailleurs' })]));
    assert.deepEqual([l.etat, l.code, l.raison], ['suspect', 'vu_ailleurs', 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur']);
  });
  test('A71-2 la base dit « à vérifier » : l’écran ne recalcule plus « vu ailleurs » ; sans état de la base (033 absente), le calcul d’avant reste', () => {
    const chezAutre = ligne({ fournisseur_id: 'autre', siren: '999999999', nom: 'Autre Essai', iban: SAISI });
    assert.equal(ligneDe(lignesIban([chezAutre], [], [], [saisie({ etat_base: 'a_verifier', code_base: 'a_verifier' })])).etat, 'a_verifier');
    assert.equal(ligneDe(lignesIban([chezAutre], [], [], [saisie()])).etat, 'suspect');
  });
  test('A71-2 la base ne rend jamais un IBAN moins prudent : faux et vérifié gardent l’état de l’écran ; un suspect de l’écran garde sa phrase', () => {
    const lui = conf({ id: 'c8', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, facture_id: null });
    assert.equal(ligneDe(lignesIban([], [lui], [], [saisie({ etat_base: 'a_verifier', code_base: 'a_verifier' })])).etat, 'verifie');
    const faux = [{ id: 'x1', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, reponse: 'Pas son compte', declare_le: '2026-11-29T09:00:00Z' }];
    assert.equal(ligneDe(lignesIban([], [], faux, [saisie({ etat_base: 'suspect', code_base: 'vu_ailleurs' })])).etat, 'faux');
    const ailleurs = conf({ id: 'c9', fournisseur_id: 'autre', siren: '999999999', iban: SAISI });
    const l = ligneDe(lignesIban([], [ailleurs], [], [saisie({ etat_base: 'suspect', code_base: 'verifie_ailleurs' })]));
    assert.deepEqual([l.etat, l.code, l.raison], ['suspect', 'verifie_ailleurs', 'Cet IBAN est vérifié pour un autre fournisseur']);
  });
  test('A71-1 déclaré faux pour un autre fournisseur : avertissement avant « L’IBAN est exact », puis la porte avec malgre_alerte et raisons_alerte ["faux_ailleurs"], sans facture', () => {
    const [f] = fournisseursDepuis(lignesIban([], [], [], [saisie({ etat_base: 'suspect', code_base: 'faux_ailleurs' })]), [fiche]);
    const cible = cibleDe(f, f.montre);
    const p = possibilites(cible).exact;
    assert.equal(p.ok, true);
    assert.deepEqual(p.alertes, ['faux_ailleurs']);
    assert.deepEqual(p.avertissements, [AVERTISSEMENT_FAUX_AILLEURS]);
    assert.throws(() => corpsExact(cible, 'M. Martin au 04 00 00 00 01'), /Confirmer/);
    const corps = corpsExact(cible, 'M. Martin au 04 00 00 00 01', { malgreAlerte: true });
    assert.equal(corps.facture_id, undefined);
    assert.deepEqual([corps.malgre_alerte, corps.raisons_alerte], [true, ['faux_ailleurs']]);
    assert.match(corps.moyen_verification, /^IBAN suspect \(Cet IBAN a été déclaré faux pour un autre fournisseur\) : M\. Martin/);
    // Un IBAN LU (non saisi), sans facture : toujours grisé.
    assert.equal(possibilites({ ...cible, saisi: false }).exact.ok, false);
  });
  test('A71-3 déjà vérifié pour un autre fournisseur ET sans facture : bouton grisé, la phrase dit pourquoi en français (aucun code brut, aucun « Annuler »)', () => {
    const ailleurs = conf({ id: 'c9', fournisseur_id: 'autre', siren: '999999999', iban: SAISI });
    const [f] = fournisseursDepuis(lignesIban([], [ailleurs], [], [saisie()]), [fiche]).filter((x) => x.fournisseurId === 'fo9');
    const cible = cibleDe(f, f.ibans.find((x) => x.iban === SAISI));
    const p = possibilites(cible).exact;
    assert.deepEqual([p.ok, p.raison], [false, RAISON_AILLEURS_SANS_FACTURE]);
    assert.match(p.raison, /aucune facture de ce fournisseur ne le porte/);
    assert.doesNotMatch(p.raison, /Annuler|_/);
    assert.equal(possibilites(cible).faux.ok, true, '« L’IBAN est faux » reste possible');
    // Avec une facture de ce fournisseur qui le porte : l'avertissement A31, comme avant.
    assert.deepEqual(possibilites({ ...cible, factureId: 'f1' }).exact.alertes, ['verifie_ailleurs']);
  });
  test('A71-2 lecteur : l’état de la base (vue v_ibans_saisis_etat) est ajouté à chaque IBAN saisi ; vue absente ou en panne → les lignes sans état', async () => {
    const lire = (vue) => async (table) => (table === TABLE_IBANS_SAISIS ? { lignes: [saisie()], tronque: false } : vue());
    assert.equal(VUE_ETAT_IBANS_SAISIS, 'v_ibans_saisis_etat');
    assert.deepEqual(await lireIbansSaisis({ lire: lire(async () => ({ lignes: [{ id: 's1', etat: 'suspect', code: 'vu_ailleurs' }], tronque: false })) }),
      [saisie({ etat_base: 'suspect', code_base: 'vu_ailleurs' })]);
    assert.deepEqual(await lireIbansSaisis({ lire: lire(async () => { throw Object.assign(new Error('x'), { statut: 403, codeServeur: 'lecture_refusee' }); }) }), [saisie()]);
    assert.deepEqual(await lireIbansSaisis({ lire: lire(async () => ({ lignes: [{ id: 's1', etat: 'suspect', code: 'vu_ailleurs' }], tronque: true })) }), [saisie()]);
    assert.equal(etatAvecBase({ etat: 'a_verifier', code: 'a_verifier', raison: null }, [saisie({ etat_base: 'suspect', code_base: 'faux_ailleurs' })]).code, 'faux_ailleurs');
  });
});

// Idée 33 (PR B, 01/12/2026) : la colonne « Surcoût sur un an » de la liste : tri, filtre, pastilles, export. Le montant vient d'une fonction injectée (les fonctions restent pures).
describe('S33. colonne « Surcoût sur un an » : tri, filtre, pastilles, export', () => {
  const r = fournisseursDepuis(lignesIban([ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Aciers' }), ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'Béton' }),
    ligne({ fournisseur_id: 'c', siren: '100000003', nom: 'Chaux' }), ligne({ fournisseur_id: 'd', siren: '100000004', nom: 'Dalles' })], []));
  const montants = { a: 1234.5, b: 120, c: 0, d: null };
  const valeur = (f) => montants[f.cle] ?? null;
  const cles = (l) => l.map((f) => f.cle);

  test('S33-1 le tri « surcoût » va du plus gros au plus petit, un fournisseur sans montant toujours en dernier (dans les deux sens)', () => {
    assert.ok(CRITERES_TRI_FOURNISSEURS.some((c) => c.id === 'surcout'));
    assert.deepEqual(cles(trierFournisseurs(r, { critere: 'surcout', sens: 'desc' }, valeur)), ['a', 'b', 'c', 'd']);
    assert.deepEqual(cles(trierFournisseurs(r, { critere: 'surcout', sens: 'asc' }, valeur)), ['c', 'b', 'a', 'd']);
  });
  test('S33-2 le filtre « de … à … € » ne garde jamais un fournisseur sans montant ; un montant de 0 € (donné par la fonction) est gardé par « de 0 »', () => {
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '100' }, valeur)), ['a', 'b']);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutA: '200' }, valeur)), ['b', 'c']);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '0' }, valeur)), ['a', 'b', 'c']);
    assert.equal(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '5000' }, valeur).length, 0);
  });
  test('S33-2b avec le vrai montant de la vue : « 0 € (le moins cher) » n’a pas de montant, « de 0 » ne le garde pas ; un vrai surcoût est gardé', () => {
    const vue = (x) => ({ fournisseur_id: 'x', nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 2, nb_plus_chers_moyen: 2, surcout_periode: 300, surcout_an: 300, surcout_periode_moyen: 100, surcout_an_moyen: 100, periode_mois: 12, mois_couverts: 12, ...x });
    const lignesReelles = { a: vue({}), b: vue({ nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }) };
    assert.equal(valeurSurcout(lignesReelles.b), null);
    assert.ok(valeurSurcout(lignesReelles.a) > 0);
    const reel = (f) => (lignesReelles[f.cle] ? valeurSurcout(lignesReelles[f.cle]) : null);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '0' }, reel)), ['a']);
  });
  test('S33-3 l’entonnoir de la colonne, le nombre de filtres, les pastilles et leur retrait suivent le filtre', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '100', surcoutA: '500' };
    assert.equal(colonneFiltreeFournisseur(c, 'surcout'), true);
    assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, 'surcout'), false);
    assert.equal(nombreFiltresFournisseurs(c), 2);
    const libelles = pastillesFournisseurs(c).map((p) => p.libelle);
    assert.equal(libelles.length, 2); assert.ok(libelles[0].startsWith('Surcoût d’au moins') && libelles[1].startsWith('Surcoût d’au plus'));
    assert.deepEqual(retirerCritereFournisseur(c, { cle: 'surcoutDe' }), { ...c, surcoutDe: '' });
  });
  test('S33-4 B7-export le fichier CSV : deux colonnes de chiffres (montant exact, virgule), VIDES quand le montant manque ; la raison en toutes lettres dans « Remarque », la dernière colonne', () => {
    const lignesVue = { a: { fournisseur_id: 'a', nb_articles: 3, nb_articles_groupe: 3, nb_articles_compares: 3, nb_plus_chers: 2, nb_plus_chers_moyen: 2, surcout_periode: 1200, surcout_an: 1234.5, surcout_periode_moyen: 600, surcout_an_moyen: 640, periode_mois: 12, mois_couverts: 12 } };
    const surcouts = { lues: true, ligneDe: (f) => lignesVue[f.cle] ?? null, periodeMois: 12 };
    const [a, , , d] = r;
    assert.deepEqual(cellulesSurcoutCsv(a, surcouts), [1234.5, 640, '']); // des nombres : le fichier les écrit avec deux décimales et la virgule ; rien à remarquer
    assert.deepEqual(cellulesSurcoutCsv(d, surcouts), ['', '', 'Surcoût : aucun achat sur 12 mois']); // F3 : colonnes vides, la raison (une seule fois) dans « Remarque »
    assert.deepEqual(cellulesSurcoutCsv(a, null), ['', '', 'Surcoût : pas disponible pour l’instant']); // F4 : lecture impossible
    // Relecture de la PR 911 : un zéro CONNU (« 0 € (le moins cher) », F1) écrit 0 dans la colonne (la remarque garde ses mots) ; vide seulement si la valeur manque.
    const moinsCher = { lues: true, ligneDe: () => ({ ...lignesVue.a, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }), periodeMois: 12 };
    assert.deepEqual(cellulesSurcoutCsv(a, moinsCher), [0, 0, 'Surcoût : 0 € (le moins cher)']);
    assert.match(fournisseursCsv([a], moinsCher), /;0,00;0,00;"Total dépensé : pas disponible pour l’instant ; Surcoût : 0 € \(le moins cher\)";;;;;;;;\r\n/);
    // Un seul des deux montants n'a pas de surcoût : la remarque dit lequel.
    const unSeul = { lues: true, ligneDe: () => ({ ...lignesVue.a, nb_plus_chers_moyen: 0, surcout_periode_moyen: null, surcout_an_moyen: null }), periodeMois: 12 };
    const [dernierU, moyenU, remarqueU] = cellulesSurcoutCsv(a, unSeul);
    assert.equal(dernierU, 1234.5); assert.equal(moyenU, 0); assert.equal(remarqueU, 'Surcoût au prix moyen : 0 € (le moins cher)'); assert.doesNotMatch(remarqueU, /dernier prix/); // un zéro connu : 0 dans la colonne
    for (const c of [cellulesSurcoutCsv(d, surcouts), cellulesSurcoutCsv(a, null), cellulesSurcoutCsv(a, unSeul)]) for (const v of c.slice(0, 2)) assert.ok(v === '' || typeof v === 'number', 'jamais de texte dans une colonne de chiffres');
    const csvComplet = fournisseursCsv([a], surcouts);
    assert.match(csvComplet, /;1234,50;640,00;Total dépensé : pas disponible pour l’instant;;;;;;;;\r\n/);
  });
});
