// IBAN connu par l'historique et IBAN masqué (décision de Jérôme du 11/12/2026 : « un IBAN lu sur une ancienne facture importée est considéré comme connu »).
// H1 la règle de l'historique (arrivée chez nous ET date de facture avant la mise en service, par des vues seulement) ; H2 sans date réglée rien ne change ; H3 IBAN masqué sans alerte ;
// H4 ce qui garde l'alerte (décisions humaines d'abord, deux SIREN, clé fausse, nouvel IBAN) ; H5 liste et fiche des fournisseurs ; H6 contrôles de la facture ;
// H7 le jour et l'instant de mise en service ; H8 le lecteur (filtres, replis) ; H9 le réglage de la maison ; H10 serveur (porte, assistant, réglage).
// Tout est inventé : aucun vrai fournisseur, aucun vrai IBAN.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  etatIban, historiqueDepuisFactures, jourMiseEnService, instantMiseEnService, ibanMasque, cleHistorique, controleIban, controleIbanHistorique, controleIbanPartage,
  controlerFacture, alertesAffichees, ETATS_IBAN, PHRASE_IBAN_MASQUE,
} from '../js/modules/achatsfactures/controles.js';
import { fournisseursDepuis, lignesIban, LIBELLE_ETAT_FOURNISSEUR } from '../js/modules/achatsfournisseurs/logique.js';
import { ibansDuFournisseur, ibanDuBouton } from '../js/modules/achatscommun/fiche-fournisseur-logique.js';
import { lireHistoriqueIban, VUE_FACTURES_HISTORIQUE, VUE_DESACCORDS_HISTORIQUE } from '../js/modules/achatscommun/ibans-faux.js';
import { remplirComptesMaison, viderComptesMaison, miseEnServiceEcranBrut } from '../js/os/comptes-maison.js';
import { avecBouton } from '../js/modules/achatscommun/gestes-iban.js';

const S = '830825741';
const AUTRE = '552100554';
const IBAN = 'FR7630006000011234567890189';
const IBAN2 = 'FR1420041010050500013M02606';
const IBAN_CLE_FAUSSE = 'FR7630006000011234567890188';
const MASQUE = 'FR76 XXXX XXXX XXXX XXXX XXXX 189';
const JOUR = '2026-12-01';
const scan = (o = {}) => ({ id: 'f1', statut: 'a_valider', fournisseur_siren: S, iban_normalise: IBAN, date_facture: '2026-10-15', created_at: '2026-11-20T08:00:00Z', ...o }); // une ligne de la vue factures
const hist = (factures, changees = new Set()) => historiqueDepuisFactures(factures, changees, JOUR);
const ligne = (o = {}) => ({ fournisseur_id: 'fo', siren: S, nom: 'Fournisseur Exemple', iban: IBAN, nb_factures: 3, derniere_facture_le: '2026-11-18T09:00:00Z', facture_a_confirmer: 'f1', vu_chez_autre_siren: false, ...o });
const conf = (o = {}) => ({ id: 'c1', fournisseur_id: 'fo', siren: S, iban: IBAN, facture_id: 'f1', confirme_le: '2026-12-05T10:00:00Z', revoque_le: null, motif_revocation: null, ...o });
const facture = (o = {}) => ({ id: 'fx', fournisseur_siren: S, iban_normalise: IBAN, extraction: { fournisseur: { siren: S } }, ...o });

describe('H1 la règle de l’historique', () => {
  test('H1a arrivée chez nous ET date de facture avant la mise en service : IBAN connu par l’historique (vert, sa raison écrite)', () => {
    const h = hist([scan()]);
    assert.equal(h.jour, JOUR);
    assert.ok(h.cles.has(cleHistorique(S, IBAN)));
    const e = etatIban({ iban: IBAN, siren: S, verifications: [], faux: [], historique: h });
    assert.deepEqual([e.etat, e.code, e.raison], ['connu', 'connu_historique', 'Lu sur une facture reçue avant la mise en service du 01/12/2026']);
    assert.equal(ETATS_IBAN.connu.couleur, 'ok');
  });
  test('H1b FRAUDE : facture antidatée (date d’avant) mais ARRIVÉE après la mise en service : jamais connue', () => {
    assert.equal(hist([scan({ date_facture: '2026-06-01', created_at: '2026-12-03T09:00:00Z' })]).cles.size, 0);
    // arrivée à 00 h 30 heure de Paris le jour même : déjà après
    assert.equal(hist([scan({ created_at: '2026-11-30T23:30:00Z' })]).cles.size, 0);
    assert.equal(hist([scan({ created_at: '2026-11-30T22:59:59Z' })]).cles.size, 1);
    // FRAUDE : un ancien numéro de facture renvoyé après la mise en service avec un autre IBAN (v_factures_desaccords) : ne compte plus
    assert.equal(hist([scan()], new Set(['f1'])).cles.size, 0);
  });
  test('H1c arrivée avant mais datée du jour de mise en service ou après, ou sans date lue : pas connue', () => {
    assert.equal(hist([scan({ date_facture: '2026-12-01' })]).cles.size, 0);
    assert.equal(hist([scan({ date_facture: '2026-12-09' })]).cles.size, 0);
    assert.equal(hist([scan({ date_facture: null })]).cles.size, 0);
  });
  test('H1d facture refusée, clé de contrôle fausse, IBAN masqué, SIREN absent : pas connue', () => {
    assert.equal(hist([scan({ statut: 'refusee' })]).cles.size, 0);
    assert.equal(hist([scan({ iban_normalise: IBAN_CLE_FAUSSE })]).cles.size, 0);
    assert.equal(hist([scan({ iban_normalise: 'FR76XXXXXXXXXXXXXXXXXXXX189' })]).cles.size, 0);
    assert.equal(hist([scan({ fournisseur_siren: null })]).cles.size, 0);
  });
  test('H1e connu pour CE fournisseur seulement (le même IBAN chez un autre SIREN n’en profite pas)', () => {
    const h = hist([scan()]);
    assert.equal(etatIban({ iban: IBAN, siren: AUTRE, verifications: [], faux: [], historique: h }).etat, 'a_verifier');
  });
});

describe('H2 sans date de mise en service, rien ne change', () => {
  test('H2a jour absent ou mal écrit : pas d’historique (null), l’IBAN reste « à vérifier »', () => {
    assert.equal(historiqueDepuisFactures([scan()], new Set(), undefined), null);
    assert.equal(historiqueDepuisFactures([scan()], new Set(), '01/12/2026'), null);
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [], faux: [], historique: null }).etat, 'a_verifier');
  });
});

describe('H3 IBAN masqué (prélèvement)', () => {
  test('H3a des X d’affilée : « IBAN masqué (prélèvement) », gris, sans alerte nulle part', () => {
    assert.equal(ibanMasque(MASQUE), true);
    assert.equal(ibanMasque(IBAN), false);
    assert.equal(ibanMasque(IBAN_CLE_FAUSSE), false);
    assert.equal(ibanMasque('FR76 3000 6000 0112 3456 7890 1XX'), false); // deux X : pas un masque, une mauvaise lecture
    const e = etatIban({ iban: MASQUE, siren: S, verifications: [], faux: [] });
    assert.equal(e.etat, 'masque');
    assert.equal(ETATS_IBAN.masque.mot, PHRASE_IBAN_MASQUE);
    assert.equal(ETATS_IBAN.masque.couleur, 'neutre');
    const f = facture({ iban_normalise: null, extraction: { iban: MASQUE, fournisseur: { siren: S } } });
    for (const c of [controleIban(f), controleIbanHistorique(f, [], []), controleIbanPartage(f, [], [], [])]) {
      assert.equal(c.etat, 'indisponible'); assert.equal(c.phrase, PHRASE_IBAN_MASQUE); assert.ok(!c.aConfirmer);
    }
  });
});

describe('H4 les alertes qui restent', () => {
  const h = hist([scan()]);
  test('H4a une décision humaine l’emporte : IBAN vérifié reste vérifié, IBAN déclaré faux reste faux', () => {
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [conf()], faux: [], historique: h }).etat, 'verifie');
    const declare = { id: 'd1', fournisseur_id: 'fo', siren: S, iban: IBAN, declare_le: '2026-12-06T10:00:00Z', reponse: 'Compte fermé' };
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [], faux: [declare], historique: h }).etat, 'faux');
    const change = conf({ revoque_le: '2026-12-07T10:00:00Z', motif_revocation: 'Le fournisseur a changé d’IBAN : nouvelle banque' });
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [change], faux: [], historique: h }).etat, 'ancien');
  });
  test('H4b même IBAN chez deux SIREN différents : rouge (suspect), même connu par l’historique', () => {
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [], faux: [], vuAilleurs: true, historique: h }).code, 'vu_ailleurs');
    assert.equal(etatIban({ iban: IBAN, siren: S, verifications: [conf({ siren: AUTRE, fournisseur_id: 'autre' })], faux: [], historique: h }).code, 'verifie_ailleurs');
  });
  test('H4c nouvel IBAN apparu après la mise en service : « à vérifier » (orange) ; autre IBAN alors qu’un IBAN est vérifié : suspect', () => {
    assert.equal(etatIban({ iban: IBAN2, siren: S, verifications: [], faux: [], historique: h }).etat, 'a_verifier');
    assert.equal(etatIban({ iban: IBAN2, siren: S, verifications: [conf()], faux: [], historique: hist([scan({ iban_normalise: IBAN2 })]) }).code, 'autre_iban_verifie');
  });
  test('H4d clé de contrôle fausse non masquée : suspect', () => {
    assert.equal(etatIban({ iban: IBAN_CLE_FAUSSE, siren: S, verifications: [], faux: [], historique: h }).code, 'invalide');
  });
});

describe('H5 liste et fiche des fournisseurs', () => {
  const h = hist([scan()]);
  test('H5a liste : l’état et sa raison (jamais la couleur seule), bouton gardé pour qu’une personne puisse vérifier ou déclarer faux', () => {
    const [f] = fournisseursDepuis(lignesIban([ligne()], [], [], [], h));
    assert.equal(f.etat, 'connu'); assert.equal(LIBELLE_ETAT_FOURNISSEUR[f.etat], 'IBAN connu par l’historique');
    assert.equal(f.raison, 'Lu sur une facture reçue avant la mise en service du 01/12/2026');
    assert.equal(f.aVerifier.length, 0);
    assert.ok(avecBouton('connu'));
    assert.equal(fournisseursDepuis(lignesIban([ligne()], [], []))[0].etat, 'a_verifier'); // sans historique : comme avant
  });
  test('H5b fiche : même état, même raison ; le bouton vise l’IBAN connu s’il n’y a rien de plus risqué', () => {
    const liste = ibansDuFournisseur({ siren: S }, { mesVerifs: [], mesFaux: [], mesFactures: [{ id: 'f1', iban_normalise: IBAN, statut: 'a_valider', date_facture: '2026-10-15' }], toutesVerifs: [], tousFaux: [], toutesFactures: [], historique: h });
    assert.deepEqual([liste[0].etat, liste[0].raison], ['connu', 'Lu sur une facture reçue avant la mise en service du 01/12/2026']);
    assert.equal(ibanDuBouton({ siren: S, ibansLus: true, ibans: liste }, () => ({ exact: { ok: true }, faux: { ok: true } }))?.iban, IBAN);
  });
});

describe('H6 contrôle « IBAN et historique » de la facture', () => {
  test('H6a connu : vert, la phrase dit pourquoi ; aucune alerte affichée pour ce contrôle', () => {
    const c = controleIbanHistorique(facture(), [], [], [], hist([scan()]));
    assert.equal(c.etat, 'ok');
    assert.equal(c.phrase, 'IBAN connu par l’historique : lu sur une facture reçue avant la mise en service du 01/12/2026');
    const tous = controlerFacture({ ...facture(), statut: 'a_valider', extraction: { fournisseur: { siren: S }, iban: IBAN } }, [], [], [], [], null, [], { historique: hist([scan()]) });
    assert.ok(!alertesAffichees(tous).some((a) => a.code === 'iban-historique'));
  });
  test('H6b sans historique : « Premier IBAN de ce fournisseur » (orange) comme avant', () => {
    assert.equal(controleIbanHistorique(facture(), [], []).etat, 'alerte');
  });
});

describe('H7 jour et instant de mise en service', () => {
  test('H7a minuit heure de Paris (hiver et été) ; date impossible refusée', () => {
    assert.equal(instantMiseEnService('2026-12-01'), '2026-11-30T23:00:00.000Z');
    assert.equal(instantMiseEnService('2026-07-01'), '2026-06-30T22:00:00.000Z');
    assert.equal(jourMiseEnService('2026-02-30'), null);
    assert.equal(jourMiseEnService(' 2026-12-01 '), '2026-12-01');
    assert.equal(jourMiseEnService(20261201), null);
  });
});

describe('H8 le lecteur (des vues seulement, jamais la table des scans)', () => {
  const client = (reponses, appels = []) => ({
    cleBase: () => 'cloudsql', estSupabase: () => false,
    lire: async (table, o) => { appels.push({ table, ...o }); const r = reponses[table]; if (r instanceof Error) throw r; return r ?? { lignes: [], tronque: false }; },
  });
  test('H8a lit les factures arrivées avant minuit (Paris) du jour réglé, puis celles qui ont changé d’IBAN après', async () => {
    const appels = [];
    const h = await lireHistoriqueIban(client({ [VUE_FACTURES_HISTORIQUE]: { lignes: [scan(), scan({ id: 'f2', iban_normalise: IBAN2 })], tronque: false }, [VUE_DESACCORDS_HISTORIQUE]: { lignes: [{ facture_id: 'f2' }], tronque: false } }, appels), JOUR);
    assert.deepEqual([...h.cles], [cleHistorique(S, IBAN)]);
    assert.deepEqual(appels.map((a) => a.table), ['factures', 'v_factures_desaccords']);
    assert.deepEqual(appels[0].filtres, [['created_at', 'lt', '2026-11-30T23:00:00.000Z']]);
    assert.deepEqual(appels[1].filtres, [['nb_ibans', 'gt', '1'], ['dernier_scan_le', 'gte', '2026-11-30T23:00:00.000Z']]);
  });
  test('H8b écran d’une facture : seulement le couple (SIREN, IBAN), désaccords parmi ses factures', async () => {
    const appels = [];
    await lireHistoriqueIban(client({ [VUE_FACTURES_HISTORIQUE]: { lignes: [scan()], tronque: false } }, appels), JOUR, { siren: S, iban: 'fr76 3000 6000 0112 3456 7890 189' });
    assert.deepEqual(appels[0].filtres.slice(1), [['fournisseur_siren', 'eq', S], ['iban_normalise', 'eq', IBAN]]);
    assert.deepEqual(appels[1].filtres.at(-1), ['facture_id', 'in', ['f1']]);
  });
  test('H8c replis : pas de date, Supabase, lecture coupée, panne : null (comportement d’avant), sans aucune lecture quand rien n’est réglé', async () => {
    const appels = [];
    assert.equal(await lireHistoriqueIban(client({}, appels), undefined), null);
    assert.equal(appels.length, 0);
    assert.equal(await lireHistoriqueIban({ ...client({}), cleBase: () => 'supabase', estSupabase: () => true }, JOUR), null);
    assert.equal(await lireHistoriqueIban(client({ [VUE_FACTURES_HISTORIQUE]: { lignes: [], tronque: true } }), JOUR), null);
    assert.equal(await lireHistoriqueIban(client({ [VUE_FACTURES_HISTORIQUE]: new Error('panne') }), JOUR), null);
    assert.equal(await lireHistoriqueIban(client({ [VUE_FACTURES_HISTORIQUE]: { lignes: [scan()], tronque: false }, [VUE_DESACCORDS_HISTORIQUE]: new Error('panne') }), JOUR), null);
  });
});

describe('H9 le réglage de la maison', () => {
  test('H9a lu dans reglages_maison/ecran (champ achats_mise_en_service), oublié à la déconnexion', () => {
    remplirComptesMaison({ personnes: [], achats_mise_en_service: JOUR });
    assert.equal(miseEnServiceEcranBrut(), JOUR);
    viderComptesMaison();
    assert.equal(miseEnServiceEcranBrut(), undefined);
    remplirComptesMaison({ personnes: [], achats_mise_en_service: 20261201 });
    assert.equal(miseEnServiceEcranBrut(), undefined);
    viderComptesMaison();
  });
  test('H9b jamais écrit par le navigateur : les règles Firestore n’ouvrent aucune écriture de reglages_maison/ecran', () => {
    const regles = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
    const bloc = regles.slice(regles.indexOf('match /reglages_maison/{id}'), regles.indexOf('}', regles.indexOf('match /reglages_maison/{id}')));
    for (const l of bloc.split('\n').filter((x) => /allow (create|update|write)/.test(x))) assert.doesNotMatch(l, /'ecran'/);
  });
});

describe('H10 serveur : porte, assistant, réglage', () => {
  test('H10a la porte laisse lire la vue des désaccords (jamais la table des scans) au navigateur et à l’assistant', async () => {
    const { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } = await import('../functions/src/base/porte-base.js');
    for (const l of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) { assert.ok(l.includes('v_factures_desaccords')); assert.ok(!l.includes('factures_scans')); }
  });
  test('H10b le réglage côté serveur : la valeur de la fiche d’écran, rien sans base Firestore', async () => {
    const { lireMiseEnServiceAchats } = await import('../functions/src/coeur/config.js');
    assert.equal(await lireMiseEnServiceAchats({ base: {} }), undefined);
    assert.equal(await lireMiseEnServiceAchats({ document: async () => ({ achats_mise_en_service: JOUR }) }, { maintenant: () => 1e15 }), JOUR);
  });
  test('H10c l’assistant passe l’historique aux contrôles de la facture (même règle que l’écran)', () => {
    const code = readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8');
    assert.equal((code.match(/ctx\.faux, \{ historique: ctx\.historique \?\? null \}\)/g) ?? []).length, 2);
    assert.match(code, /historiqueDepuisFactures\(factures, new Set\(changees\.map/);
  });
});
