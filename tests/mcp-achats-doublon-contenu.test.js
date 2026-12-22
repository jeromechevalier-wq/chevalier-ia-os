// Achats par l'assistant (13/12/2026) : le contrôle « Doublon probable (même contenu) » côté serveur (assistant-achats.js, copie de controles.js générée).
// Faux `pg` en mémoire (tests/_achats-essai.js) ; fournisseurs, numéros, références et montants INVENTÉS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fausseBase, donneesDeBase, service, EMAIL, id, AG_ACTIVE, COLONNES_VUE_TEST } from './_achats-essai.js';
import { PAGES_LIGNES_CONTENU } from '../functions/src/base/assistant-achats.js';
import { LIMITE_MAX } from '../functions/src/base/porte-requetes.js';

const SIREN = '552100554';
const ligne = (fid, pos, ref, qte, ht, designation = 'Article de quincaillerie') => ({ id: id(9000 + Number(String(fid).slice(-3)) * 100 + pos), facture_id: fid, position: pos, reference_fournisseur: ref, designation, quantite: qte, unite: 'u', prix_unitaire_ht: ht / qte, montant_ht: ht, taux_tva: 20 });
const fac = (n, o = {}) => ({ id: id(n), fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN, numero: `FX-${n}`, numero_normalise: `FX-${n}`, date_facture: '2026-03-30', montant_ht: 2150, montant_ttc: 2580,
  statut: 'a_valider', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, created_at: '2026-03-30T10:00:00Z', extraction: {}, ...o }); // analyse vide (Contrôles 1 : « extraction: null » = facture pas lue, tous les contrôles gris)
const FA = id(501); const FB = id(502);
const LIGNES = (fid, prefixe = '') => [ligne(fid, 1, `${prefixe}7188200455`, 4, 400), ligne(fid, 2, `${prefixe}7188200462`, 2, 300), ligne(fid, 3, `${prefixe}50310071`, 10, 500), ligne(fid, 4, `${prefixe}50310088`, 1, 199)];
const base = (factures, lignes, opts = {}) => {
  const donnees = { ...donneesDeBase(), factures, lignes_facture: lignes };
  const b = fausseBase({ donnees, colonnesEnPlus: COLONNES_VUE_TEST, ...opts });
  return { b, ...service({ base: b }) };
};
const lire = async (e, factureId) => e.s.lireFacture({ email: EMAIL, factureId });
const doublon = (r) => r.controles.find((c) => c.id === 'doublon_contenu');
const A = () => fac(501, { id: FA, statut: 'acceptee', date_facture: '2026-02-11' });
const B = () => fac(502, { id: FB });

describe('assistant : le 7e contrôle « même contenu »', () => {
  test('M1 lire_facture_achat rend le contrôle rouge avec le lien (autreFactureId) vers l’autre facture, des deux côtés', async () => {
    const e = base([A(), B()], [...LIGNES(FA), ...LIGNES(FB, 'K417 ')]);
    const r = await lire(e, FB);
    assert.equal(doublon(r).etat, 'anomalie'); assert.equal(doublon(r).autreFactureId, FA);
    assert.match(doublon(r).phrase, /FX-501 du 11\/02\/2026 : 4 lignes sur 4 identiques, même total, qui compte déjà/);
    const retour = await lire(e, FA);
    assert.equal(doublon(retour).etat, 'anomalie'); assert.equal(doublon(retour).autreFactureId, FB);
  });
  test('M2 sans voisine de même total : vert, et aucune ligne de voisine n’est lue', async () => {
    const autre = fac(503, { montant_ht: 10, montant_ttc: 12 });
    const e = base([autre, B()], [...LIGNES(FB)]);
    const r = await lire(e, FB);
    assert.equal(doublon(r).etat, 'ok');
    const lectures = e.b.journal.filter((j) => /from public\."lignes_facture"/.test(j.sql));
    assert.equal(lectures.length, 1, 'seulement les lignes de la facture lue');
  });
  test('M3 sans SIREN : même nom, voisines sans SIREN seulement (recherche exacte, jokers non interprétés)', async () => {
    const a = { ...A(), fournisseur_siren: null, fournisseur: 'QUINCAILLERIE EXEMPLE' };
    const b = { ...B(), fournisseur_siren: null };
    const avecSiren = fac(504, { id: id(504), numero: 'FX-504' });
    const e = base([a, b, avecSiren], [...LIGNES(FA), ...LIGNES(FB, 'K417 '), ...LIGNES(id(504))]);
    const r = await lire(e, FB);
    assert.equal(doublon(r).etat, 'anomalie'); assert.equal(doublon(r).autreFactureId, FA);
    // un nom qui ressemble à un joker ne ramène personne
    const joker = { ...b, fournisseur: 'Quincaillerie %' };
    const e2 = base([a, joker], [...LIGNES(FA), ...LIGNES(FB, 'K417 ')]);
    assert.equal(doublon(await lire(e2, FB)).etat, 'ok');
  });
  test('M4 une facture de test voisine est ignorée', async () => {
    const e = base([A(), B()], [...LIGNES(FA), ...LIGNES(FB, 'K417 ')]);
    e.b.donnees.v_factures_test = [{ facture_id: FA, marquee: true, par_fournisseur: false }];
    const r = await lire(e, FB);
    assert.notEqual(doublon(r)?.etat, 'anomalie');
  });
  test('M5 les lignes d’une voisine ne tiennent pas dans les pages permises : gris « lignes non lues », jamais une comparaison sur des lignes coupées', async () => {
    const enormes = Array.from({ length: LIMITE_MAX * PAGES_LIGNES_CONTENU + 5 }, (_, i) => ligne(FA, 1 + i, `R${i}`, 1, 1));
    // la fausse base rend ce qu'on lui donne ; la lecture par pages s'arrête au plafond de pages
    const e = base([A(), B()], [...enormes.map((l, i) => ({ ...l, id: id(20000 + i) })), ...LIGNES(FB, 'K417 ')]);
    const r = await lire(e, FB);
    assert.equal(doublon(r).etat, 'indisponible'); assert.match(doublon(r).phrase, /lignes non lues/);
  });
  test('M6 lecture des lignes des voisines en panne : gris, la lecture de la facture réussit quand même', async () => {
    let n = 0;
    const e = base([A(), B()], [...LIGNES(FA), ...LIGNES(FB, 'K417 ')], { panne: (sql) => { if (/from public\."lignes_facture"/.test(sql)) { n += 1; if (n > 1) throw new Error('panne'); } return null; } });
    const r = await lire(e, FB);
    assert.equal(doublon(r).etat, 'indisponible'); assert.match(doublon(r).phrase, /lignes non lues/);
  });
  test('M7 refuser ou accepter ne lit pas les lignes des voisines (le signe n’a pas de motif à exiger)', async () => {
    const e = base([A(), B()], [...LIGNES(FA), ...LIGNES(FB, 'K417 ')]);
    e.b.journal.length = 0;
    const retour = await e.s.validerFacture({ email: EMAIL, factureId: FB, agenceId: AG_ACTIVE, motif: 'Essai' }).catch((x) => x);
    assert.ok(retour, 'la décision a été essayée');
    assert.ok(e.b.journal.some((j) => /from public\."lignes_facture"/.test(j.sql)), 'les lignes de la facture elle-même sont lues');
    const lecturesVoisines = e.b.journal.filter((j) => /from public\."lignes_facture"/.test(j.sql) && /= any/.test(j.sql));
    assert.equal(lecturesVoisines.length, 0);
  });
});
