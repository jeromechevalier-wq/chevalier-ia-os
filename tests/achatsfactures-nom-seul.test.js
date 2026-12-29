// Fournisseur reconnu au seul nom, ni SIREN ni RIB lu (décision du 28/12/2026) : « SIRET du fournisseur » orange « vérifie le RIB » au lieu de rouge. Un test par critère.
// Noms, numéros et IBAN INVENTÉS (SIREN à clé de Luhn juste).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { controlerFacture, controleSiret, constatDe, PHRASE_NOM_SEUL } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, passeLesControles } from '../js/modules/achatsfactures/pastilles.js';
import { lireContenuFiche, creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { etapeSuivante, lectureNomPreuves, lectureNomAutres, optionsDe } from '../js/modules/achatsfactures/lectures-page.js';
import { LIMITE_HISTORIQUE } from '../js/modules/achatsfactures/pastilles.js';
import { cleDeLecture } from '../js/os/supabase.js';
import { ciblesDesDemandes } from '../functions/src/base/controles-recalcul.js';
import { fausseBase, donneesDeBase, service, EMAIL, id, COLONNES_VUE_TEST } from './_achats-essai.js';

const SIREN = '900000001';
const AUTRE_SIREN = '900000027';
const NOM = 'Matériaux Essai';
const IBAN = 'FR7630006000011234567890189';
const IDENT = { nom: 'Exemple', noms: ['Exemple'], alias: [], siren: '900000019', siret: null, adresseMots: [], adresses: [] };
const ROUGE = 'Ni SIREN ni SIRET sur la facture';
const ORANGE = `${ROUGE} ; ${PHRASE_NOM_SEUL}`;

const facture = ({ fournisseur = {}, x = {}, ...o } = {}) => ({
  id: 'f1', statut: 'a_valider', numero: 'N-2', numero_normalise: 'N-2', date_facture: '2026-12-02', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: NOM, fournisseur_siren: null, type_document: 'facture', iban_normalise: null, lignes_etat: 'lues', lignes_somme_ht: 100,
  extraction: { numero: 'N-2', montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban: null, fournisseur: { nom: NOM, siret: null, siren: null, ...fournisseur }, destinataire: { nom: 'Exemple' }, ...x }, ...o,
});
const preuve = (o = {}) => ({ id: 'p1', statut: 'acceptee', numero: 'N-1', numero_normalise: 'N-1', date_facture: '2026-11-01', montant_ht: 50, montant_ttc: 60, type_document: 'facture', fournisseur: 'MATÉRIAUX ESSAI', fournisseur_siren: SIREN, iban_normalise: IBAN, ...o });
const controles = (f, memesNom = [preuve()], options = {}) => controlerFacture(f, [], [{ position: 1, montant_ht: 100 }], IDENT, { memesNom, ...options });
const siret = (...a) => controles(...a).find((c) => c.id === 'siret');
const vue = (c) => [c.etat, c.phrase];

describe('SIRET : fournisseur reconnu au seul nom', () => {
  test('NS1 nom connu, ni SIREN ni RIB lu : orange « vérifie le RIB », jamais vert, rien n’est repris', () => {
    const f = facture();
    const tous = controles(f);
    assert.deepEqual(vue(tous.find((c) => c.id === 'siret')), ['alerte', ORANGE]);
    assert.match(PHRASE_NOM_SEUL, /vérifie le RIB$/);
    assert.equal(passeLesControles(tous, f), false);
    assert.deepEqual([f.fournisseur_siren, f.extraction.fournisseur.siren], [null, null]);
  });
  test('NS2 nom pas reconnu : rouge comme avant', () => {
    const cas = { aucune: [], autre_nom: [preuve({ fournisseur: 'Matériaux Essai Sud' })], a_valider: [preuve({ statut: 'a_valider' })], rejetee: [preuve({ statut: 'refusee' })], test: [preuve({ test: true })],
      avoir: [preuve({ type_document: 'avoir' })], deux_siren: [preuve(), preuve({ id: 'p2', fournisseur_siren: AUTRE_SIREN, statut: 'a_valider' })], panne: null };
    for (const [nom, memes] of Object.entries(cas)) assert.deepEqual(vue(siret(facture(), memes)), ['anomalie', ROUGE], nom);
    assert.deepEqual(vue(siret(facture(), [preuve()], { testsIllisibles: true })), ['anomalie', ROUGE]);
    assert.deepEqual(vue(siret(facture(), [preuve()], { fournisseurEssai: true })), ['anomalie', ROUGE]);
    assert.deepEqual(vue(controleSiret(facture().extraction)), ['anomalie', ROUGE], 'sans les factures de même nom (relecture)');
  });
  test('NS3 un RIB est lu (juste, masqué ou illisible) : rouge comme avant', () => {
    for (const iban of [IBAN, 'FR76 XXXX XXXX XXXX XXXX X189', 'FR76300060000112']) assert.equal(siret(facture({ x: { iban } })).etat, 'anomalie', iban);
    assert.equal(siret(facture({ iban_normalise: IBAN })).etat, 'anomalie', 'RIB corrigé à la main');
  });
  test('NS4 SIRET faux ou différent, SIREN faux : rouge ; doute de lecture ou n° de TVA de l’UE : inchangé', () => {
    assert.deepEqual(vue(siret(facture({ fournisseur: { siret: `${SIREN}00011` } }))), ['anomalie', `SIRET ${SIREN}00011 invalide`]);
    assert.deepEqual(vue(siret(facture({ fournisseur: { siren: '900000002' } }))), ['anomalie', 'SIREN 900000002 invalide']);
    for (const a of ['identifiant_ambigu', 'fournisseur_destinataire_inverses', 'tva_cle_incorrecte']) assert.equal(siret(facture({ x: { avertissements: [a] } })).etat, 'anomalie', a);
    assert.equal(siret(facture({ fournisseur: { tva_ue: 'BE0123456789' } })).etat, 'indisponible');
  });
  test('NS5 un point acquitté quand il était rouge le reste ; l’orange s’acquitte aussi', () => {
    const acquis = (c) => [{ controle: 'siret', id: 'a1', ...constatDe(c), raison: 'autre' }];
    const rouge = siret(facture(), []);
    assert.equal(siret(facture(), [preuve()], { pointsAcquittes: acquis(rouge) }).etat, 'ok');
    const orange = siret(facture());
    assert.equal(constatDe(orange).etat_constate, 'alerte');
    assert.equal(siret(facture(), [preuve()], { pointsAcquittes: acquis(orange) }).etat, 'ok');
  });
  test('NS6 la liste dit comme la fiche (orange, pas rouge) ; liste incomplète : rouge', () => {
    const lignes = (o) => [facture(), { ...preuve(o), extraction: null }];
    const pastille = (o, complete = true) => calculerPastilles(lignes(o), { f1: 1 }, complete, true, IDENT).f1;
    const rougeSiret = (p) => p.points.find((x) => x.message.includes('SIREN'))?.rouge;
    assert.equal(rougeSiret(pastille()), false, JSON.stringify(pastille()));
    for (const o of [{ test: true }, { statut: 'a_valider' }, { fournisseur: 'Transports Inventés' }]) assert.equal(rougeSiret(pastille(o)), true, JSON.stringify(o));
    assert.equal(rougeSiret(pastille({}, false)), true);
  });
  test('NS7 la fiche : les factures de même nom qui ont un SIREN viennent de la lecture déjà faite, tests marqués ; tests illisibles : null', async () => {
    const dn = (tests) => ({ lireLignesContenu: async () => new Map(), listerMemeNom: async (_n, _s, voir) => { voir([preuve(), preuve({ id: 'p2', fournisseur_siren: null })]); return []; }, lireTestFacture: tests });
    const lue = async (tests) => (await lireContenuFiche(dn(tests), facture(), [], false)).memesNom;
    assert.deepEqual((await lue(async () => new Set())).map((a) => [a.id, !!a.test]), [['p1', false]]);
    assert.deepEqual((await lue(async () => new Set(['p1']))).map((a) => [a.id, a.test]), [['p1', true]]);
    assert.equal(await lue(async () => { throw new Error('panne'); }), null);
  });
  test('NS8 l’assistant (lire_facture_achat) : orange aussi ; preuve de test : rouge', async () => {
    const fac = (n, o) => ({ id: id(n), fournisseur: 'Quincaillerie Exemple', fournisseur_siren: null, numero: `FX-${n}`, numero_normalise: `FX-${n}`, date_facture: '2026-03-30', montant_ht: 100, montant_tva: 20, montant_ttc: 120 + n,
      statut: 'a_valider', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, iban_normalise: null, created_at: '2026-03-30T10:00:00Z', extraction: { fournisseur: { nom: 'Quincaillerie Exemple' } }, ...o });
    const lire = async (marquee) => {
      const b = fausseBase({ donnees: { ...donneesDeBase(), factures: [fac(1, {}), fac(2, { statut: 'acceptee', fournisseur_siren: SIREN })], lignes_facture: [] }, colonnesEnPlus: COLONNES_VUE_TEST });
      if (marquee) b.donnees.v_factures_test = [{ facture_id: id(2), marquee: true, par_fournisseur: false }];
      return (await service({ base: b }).s.lireFacture({ email: EMAIL, factureId: id(1) })).controles.find((c) => c.id === 'siret');
    };
    assert.deepEqual(vue(await lire(false)), ['alerte', ORANGE]);
    assert.deepEqual(vue(await lire(true)), ['anomalie', ROUGE]);
  });
  test('NS9 recalcul des pastilles : quand la facture qui sert de preuve change, celle sans SIREN de même nom est refaite', () => {
    const cibles = ciblesDesDemandes({ liste: [facture(), preuve()], lignes: [], rangees: [] });
    assert.ok(cibles({ portee: 'facture', facture_id: 'p1' }).has('f1'));
    assert.ok(cibles({ portee: 'fournisseur', cle: `s:${SIREN}` }).has('f1'));
  });
  // 500 factures ou plus au même nom : la lecture « même nom » est coupée ; la fiche et l'assistant font deux lectures bornées, la liste lit tout. Orange partout.
  const gros = (o = {}) => Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => preuve({ id: `g${i}`, numero: `G-${i}`, numero_normalise: `G-${i}`, fournisseur: NOM, montant_ht: 500, montant_ttc: 600, ...o }));
  /* Faux client : filtres appliqués comme la base (`neq` écarte les vides), coupé à 500. */
  const client = (factures, lues = []) => ({ lire: async (table, { filtres = [] }) => {
    lues.push(filtres.map((x) => x.slice(0, 2).join(' ')).join(' | '));
    const garde = factures.filter((a) => table === 'factures' && filtres.every(([col, op, v]) => (op === 'ilike' ? String(a[col]).toLowerCase() === String(v).toLowerCase() : op === 'eq' ? a[col] === v : a[col] !== null && a[col] !== v)));
    return { lignes: garde.slice(0, LIMITE_HISTORIQUE), tronque: garde.length >= LIMITE_HISTORIQUE };
  } });
  const fiche = async (factures, tests = new Set(), lues = []) => {
    const dn = { ...creerDonneesExaminer({ client: client(factures, lues), actions: {} }), lireTestFacture: async () => tests };
    const f = facture();
    return siret(f, undefined, { memesNom: undefined, contenu: await lireContenuFiche(dn, f, [], false) });
  };
  test('NS10 500 factures ou plus au même nom : la fiche reste orange, comme la liste', async () => {
    const factures = gros();
    assert.deepEqual(vue(await fiche(factures)), ['alerte', ORANGE]);
    const liste = calculerPastilles([facture(), ...factures.map((a) => ({ ...a, extraction: null }))], { f1: 1 }, true, true, IDENT).f1;
    assert.equal(liste.points.find((x) => x.message.includes('SIREN')).rouge, false, JSON.stringify(liste));
  });
  test('NS11 gros fournisseur : un autre SIREN, ou seulement des tests ou des avoirs : rouge ; un test d’un autre SIREN ne compte pas', async () => {
    const autre = preuve({ id: 'z', fournisseur: NOM, fournisseur_siren: AUTRE_SIREN, statut: 'a_valider' });
    assert.deepEqual(vue(await fiche([...gros(), autre])), ['anomalie', ROUGE], 'deux SIREN');
    assert.deepEqual(vue(await fiche([...gros(), autre], new Set(['z']))), ['alerte', ORANGE], 'l’autre SIREN est un test');
    assert.deepEqual(vue(await fiche(gros({ type_document: 'avoir' }))), ['anomalie', ROUGE], 'avoirs');
    assert.deepEqual(vue(await fiche(gros(), new Set(gros().map((a) => a.id)))), ['anomalie', ROUGE], 'tests');
    assert.deepEqual(vue(await fiche([...gros(), ...gros({ fournisseur_siren: AUTRE_SIREN }).map((a) => ({ ...a, id: `y${a.id}` }))])), ['anomalie', ROUGE], '500 d’un autre SIREN');
  });
  test('NS12 gros fournisseur : le plan de la page d’une facture annonce les deux mêmes lectures', async () => {
    const f = facture();
    const R = new Map([['facture', { lignes: [f] }], ['etat', { lignes: [] }], ['voisines_nom', { echec: true }], ['nom_preuves', { lignes: gros() }], ['tests_contenu', { lignes: [] }]]);
    const plan = etapeSuivante('f1', R);
    for (const [nom, l] of [['nom_preuves', lectureNomPreuves(f, 'f1')], ['nom_autres', lectureNomAutres(f, SIREN, 'f1')]]) {
      const d = nom === 'nom_autres' ? plan.find((x) => x.nom === nom) : { table: l.table, ...l };
      assert.ok(d, `${nom} absent du plan`);
      assert.equal(cleDeLecture(d.table, optionsDe(d)), cleDeLecture(l.table, optionsDe(l)));
    }
  });
  test('NS13 gros fournisseur : l’assistant (lire_facture_achat) reste orange ; un autre SIREN : rouge', async () => {
    const fac = (n, o) => ({ id: id(n), fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN, numero: `FX-${n}`, numero_normalise: `FX-${n}`, date_facture: '2026-03-30', montant_ht: 500, montant_tva: 100, montant_ttc: 600,
      statut: 'acceptee', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, iban_normalise: null, created_at: '2026-03-30T10:00:00Z', extraction: { fournisseur: { nom: 'Quincaillerie Exemple' } }, ...o });
    const factures = [fac(1, { fournisseur_siren: null, statut: 'a_valider', montant_ht: 100, montant_ttc: 120 }), ...Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => fac(2000 + i))];
    const lire = async (liste) => {
      const b = fausseBase({ donnees: { ...donneesDeBase(), factures: liste, lignes_facture: [] }, colonnesEnPlus: COLONNES_VUE_TEST });
      return (await service({ base: b }).s.lireFacture({ email: EMAIL, factureId: id(1) })).controles.find((c) => c.id === 'siret');
    };
    assert.deepEqual(vue(await lire(factures)), ['alerte', ORANGE]);
    assert.deepEqual(vue(await lire([...factures, fac(3, { fournisseur_siren: AUTRE_SIREN })])), ['anomalie', ROUGE]);
  });
});
