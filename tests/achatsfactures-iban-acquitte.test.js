// Un IBAN acquitté n'est pas appris (29/12/2026) : une facture dont le point « IBAN » est acquitté ne sert jamais de preuve pour son IBAN, même quand elle compte ; seul
// « Je reconnais ce nouvel IBAN » le déclare bon. Un test par point de la spec (IA-…), à la fiche, dans la liste, dans le statut du serveur, à l'assistant et au comptage.
// DÉPÔT PUBLIC : « Fournisseur A », factures de 100 €, numéros INVENTÉS (clé de Luhn juste), adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { controlerFacture, constatDe, indexerPointsAcquittes, marquerIbanAcquittes, PHRASE_IBAN_DIFFERENT, PHRASE_PANNE, PHRASE_SIREN_NON_REPRIS_IBAN } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { calculerPastillesListe } from '../js/modules/achatsfactures/statut-controles.js';
import { creerDonnees } from '../js/modules/achatsfactures/donnees.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES, SQL_IBANS_ACQUITTES } from '../functions/src/base/compter-facture.js';
import { construireCatalogue, SQL_CATALOGUE_RELATIONS } from '../functions/src/base/porte-requetes.js';
import { IDENT, IBAN_D, IBAN_E } from './_donnees-achatsfactures.js';
import { fausseBase, service, donneesDeBase, FONCTIONS, EMAIL, id } from './_achats-essai.js';

const SIRET_A = '73282932000074';
const SIREN_A = SIRET_A.slice(0, 9);
const DEST = { nom: IDENT.nom, siren: IDENT.siren, siret: IDENT.siret, adresse: null };
const IDC = id(900);
/** Une facture de 100 € lue sans rien à redire, avec son IBAN ; `n` change le numéro et la date (documents distincts). */
const fac = (n, { iban = IBAN_E, ...o } = {}) => {
  const f = { id: id(n), statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur A', fournisseur_siren: SIREN_A, numero: `FA-${n}`, numero_normalise: `FA-${n}`,
    date_facture: `2026-11-${String(1 + (n % 28)).padStart(2, '0')}`, montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: iban,
    extraction_erreur: null, created_at: '2026-11-20T08:00:00Z', chantier_id: null, etablissement_id: null, date_decision: null, ...o };
  f.extraction = { numero: f.numero, date_facture: f.date_facture, montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban, fournisseur: { nom: f.fournisseur, siret: SIRET_A, siren: null }, destinataire: DEST };
  return f;
};
const compte = (n, o) => fac(n, { statut: 'acceptee', ...o });
const habituelles = () => [compte(1, { iban: IBAN_D }), compte(2, { iban: IBAN_D })];
const acquittee = () => compte(3); // acquittée sur son IBAN, puis comptée
const suivante = () => fac(900);
/** La ligne de la vue des acquittements en vigueur ; `constat` volontairement ancien : l'exclusion ne dépend jamais du constat. */
const ACQUIT = { id: 'pa-3', facture_id: id(3), controle: 'iban', etat_constate: 'alerte', constat: 'ancien constat', autre_facture_id: null, raison: null, cree_le: '2026-12-22T09:00:00Z', cree_par: 'gestion@exemple.test', par_ou: 'ecran' };
const RECONNU = { id: 'ir1', iban: IBAN_E, reconnu_le: '2026-12-20T09:00:00Z', reconnu_par: 'gestion@exemple.test', par_ou: 'ecran' };
const UNE_LIGNE = [{ position: 1 }];
const iban = (f, memes, lignes = [ACQUIT], o = {}) => controlerFacture(f, marquerIbanAcquittes(memes, lignes), UNE_LIGNE, IDENT, o).find((c) => c.id === 'iban');
const pastille = (liste, lignes, idf = IDC) => calculerPastilles(liste, Object.fromEntries(liste.map((f) => [f.id, 1])), true, true, IDENT, null, undefined, null, undefined, undefined,
  lignes === undefined || lignes === null ? lignes : indexerPointsAcquittes(lignes))[idf];
const ibanDeLaPastille = (p) => JSON.stringify(p.points ?? []).includes('IBAN');

describe('IA-1 acquitter puis compter : la suivante au même IBAN reste signalée', () => {
  test('IA-1a fiche : « IBAN différent », même quand le constat de la facture acquittée a changé ; sans la règle elle était « vu une fois »', () => {
    const memes = [...habituelles(), acquittee()];
    const c = iban(suivante(), memes);
    assert.deepEqual([c.etat, c.phrase, c.reconnaissable, c.nbFacturesMemeIban, c.nbFacturesIbanHabituel], ['alerte', PHRASE_IBAN_DIFFERENT, true, 0, 2]);
  });
  test('IA-1b deux factures acquittées puis comptées (déjà comptées) : jamais « IBAN déjà utilisé »', () => {
    const memes = [...habituelles(), acquittee(), compte(4)];
    const c = iban(suivante(), memes, [ACQUIT, { ...ACQUIT, facture_id: id(4) }]);
    assert.deepEqual([c.etat, c.phrase], ['alerte', PHRASE_IBAN_DIFFERENT]);
  });
  test('IA-1c l’acquittement d’un AUTRE point n’exclut rien', () => {
    assert.equal(iban(suivante(), [...habituelles(), acquittee(), compte(4)], [{ ...ACQUIT, controle: 'totaux' }]).etat, 'ok');
  });
  test('IA-1d le SIREN déjà connu : la facture acquittée ne porte pas son IBAN', () => {
    const f = fac(900);
    f.extraction.fournisseur.siret = `${SIREN_A}00075`; // SIRET faux à la fin : reprise du SIREN seulement si l'IBAN est connu
    const siret = (lignes) => controlerFacture(f, marquerIbanAcquittes([compte(1, { iban: IBAN_D }), acquittee()], lignes), UNE_LIGNE, IDENT).find((c) => c.id === 'siret');
    assert.equal(siret([]).etat, 'ok');
    assert.equal(siret([ACQUIT]).etat, 'anomalie');
    assert.ok(siret([ACQUIT]).phrase.endsWith(PHRASE_SIREN_NON_REPRIS_IBAN));
  });
  test('IA-1e liste : la même alerte ; le point acquitté de la facture elle-même reste vert', () => {
    const f = fac(900);
    const sien = { ...ACQUIT, facture_id: IDC, ...constatDe(iban(f, habituelles(), [])) };
    const liste = [f, ...habituelles(), acquittee(), compte(4)];
    const deux = [ACQUIT, { ...ACQUIT, id: 'pa-4', facture_id: id(4) }];
    assert.equal(ibanDeLaPastille(pastille(liste, deux)), true);
    assert.equal(ibanDeLaPastille(pastille(liste, [])), false, 'sans acquittement : connu');
    assert.equal(ibanDeLaPastille(pastille(liste, [...deux, sien])), false);
  });
  test('IA-1f statut du serveur et lecture de la fiche : la même lecture des acquittements ; vue absente : comme avant', async () => {
    const tables = { factures: [suivante(), ...habituelles(), acquittee(), compte(4)], lignes_facture: [{ facture_id: IDC, position: 1 }], v_factures_points_acquittes: [ACQUIT, { ...ACQUIT, id: 'pa-4', facture_id: id(4) }] };
    const client = (sans142 = false) => ({ cleBase: () => 'base-essai', appeler: async () => [], async lire(t, o = {}) {
      if (t === 'v_factures_points_acquittes' && sans142) throw Object.assign(new Error('absente'), { statut: 404, codeServeur: 'relation_inconnue' });
      let l = tables[t] ?? [];
      for (const [c, op, v] of o.filtres ?? []) if (op === 'eq') l = l.filter((x) => x[c] === v);
      return { lignes: l, tronque: false };
    } });
    const statut = async (sans) => (await calculerPastillesListe(creerDonnees({ client: client(sans), actions: null }), IDENT)).pastilles[IDC];
    assert.equal(ibanDeLaPastille(await statut(false)), true);
    assert.equal(ibanDeLaPastille(await statut(true)), false);
    const dn = (sans) => creerDonneesExaminer({ client: client(sans), actions: {} });
    assert.deepEqual((await dn(false).lireIbansAcquittes()).map((l) => l.facture_id), [id(3), id(4)]);
    assert.equal(await dn(true).lireIbansAcquittes(), undefined);
  });

  const LIGNE = { id: id(990), facture_id: IDC, position: 1, designation: 'Ciment', quantite: 1, montant_ht: 100 };
  const essai = ({ acquittes, panne = false, plus = [] }) => {
    const b = fausseBase({ donnees: { ...donneesDeBase(), factures: [suivante(), ...habituelles(), acquittee(), ...plus], lignes_facture: [LIGNE] },
      colonnesEnPlus: { v_factures_points_acquittes: ['id', 'facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'cree_le', 'cree_par', 'par_ou'] },
      panne: (sql) => (sql === SQL_INTERRUPTEUR ? { rows: [{ actif: true }] } : sql === SQL_VERROU_FICHE ? { rows: [{ la: 1 }] } : /^(release |rollback to )?savepoint (points|ibans)_acquittes$/.test(sql) ? { rows: [] }
        : sql === SQL_IBANS_ACQUITTES ? (panne ? Object.assign(new Error('panne'), { code: '42501' }) : { rows: acquittes }) : sql === SQL_POINTS_ACQUITTES ? { rows: [] } : null) });
    return { b, ...service({ base: b, identite: async () => ({ fiche: { raison_sociale: IDENT.nom, siren: IDENT.siren }, ancien: null }) }) };
  };
  const lu = async (o) => (await essai(o).s.lireFacture({ email: EMAIL, factureId: IDC })).controles.find((c) => c.id === 'iban');
  test('IA-1g assistant : la même réponse que l’écran', async () => {
    assert.deepEqual([(await lu({ acquittes: [ACQUIT] })).etat, (await lu({ acquittes: [ACQUIT] })).phrase], ['alerte', PHRASE_IBAN_DIFFERENT]);
    assert.notEqual((await lu({ acquittes: [] })).phrase, PHRASE_IBAN_DIFFERENT);
  });
  test('IA-4c assistant : acquittements illisibles, jamais un vert', async () => {
    const c = await lu({ panne: true, plus: [compte(4)] });
    assert.notEqual(c.etat, 'ok');
    assert.equal(c.phrase, PHRASE_PANNE);
  });
  test('IA-1h comptage : le recalcul lit les mêmes voisines marquées', async () => {
    const { b, s } = essai({ acquittes: [ACQUIT] });
    const cx = await b.ouvrir();
    const cat = construireCatalogue((await cx.interroger(SQL_CATALOGUE_RELATIONS)).rows, FONCTIONS);
    const { ctx } = await s.contexteComptage(cx, cat, IDC, null);
    assert.deepEqual(ctx.meme.filter((a) => a.iban_acquitte === true).map((a) => a.id), [id(3)]);
  });
});

describe('IA-2 « Je reconnais ce nouvel IBAN » reste le seul geste qui le déclare bon', () => {
  test('IA-2 reconnu : la suivante est verte, même si la facture d’origine est acquittée', () => {
    const c = iban(suivante(), [...habituelles(), acquittee()], [ACQUIT], { ibansReconnus: [RECONNU] });
    assert.equal(c.etat, 'ok');
    assert.match(c.phrase, /^IBAN reconnu le 20\/12\/2026$/);
  });
});

describe('IA-3 deux factures comptées sans acquittement : verte, comme avant', () => {
  test('IA-3 fiche et liste', () => {
    const memes = [...habituelles(), compte(3), compte(4)];
    assert.equal(iban(suivante(), memes, []).etat, 'ok');
    assert.equal(controlerFacture(suivante(), marquerIbanAcquittes(memes, undefined), UNE_LIGNE, IDENT).find((c) => c.id === 'iban').etat, 'ok'); // base sans la vue
    assert.equal(ibanDeLaPastille(pastille([suivante(), ...memes], [])), false);
  });
});

describe('IA-4 acquittements illisibles : jamais un faux vert', () => {
  test('IA-4a fiche : « contrôle non fait » à la place du vert ; une alerte reste ; un IBAN reconnu reste vert', () => {
    const memes = [...habituelles(), compte(3), compte(4)];
    const c = iban(suivante(), memes, null);
    assert.deepEqual([c.etat, c.nonFait, c.phrase], ['indisponible', 'panne', PHRASE_PANNE]);
    assert.equal(iban(suivante(), habituelles(), null).etat, 'alerte');
    assert.equal(iban(suivante(), memes, null, { ibansReconnus: [RECONNU] }).etat, 'ok');
  });
  test('IA-4b liste : la facture n’est pas verte', () => {
    const liste = [suivante(), ...habituelles(), compte(3), compte(4)];
    assert.equal(pastille(liste, []).niveau, 'ok');
    assert.notEqual(pastille(liste, null).niveau, 'ok');
  });
});
