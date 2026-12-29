// « Cette facture compte, mais un contrôle est allumé » (29/12/2026) : la règle commune au bandeau de la fiche et au triangle de la liste (`alerteComptee`, pastilles.js).
// Les gestes à l'écran sont dans e2e/achatsfactures-controle-allume.spec.js. DÉPÔT PUBLIC : « Fournisseur A », factures de 100 €, numéros INVENTÉS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlerFacture, constatDe, indexerPointsAcquittes } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, alerteComptee, idsDesComptees } from '../js/modules/achatsfactures/pastilles.js';
import { titreBandeauControles } from '../js/modules/achatsfactures/bandeau-controles.js';
import { creerDonnees } from '../js/modules/achatsfactures/donnees.js';
import { IDENT } from './_donnees-achatsfactures.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SIRET_A = '73282932000074';
const SIREN_A = SIRET_A.slice(0, 9);
const DEST = { nom: IDENT.nom, siren: IDENT.siren, siret: IDENT.siret, adresse: null };
const IDC = id(900);
/** Une facture de 100 € lue sans rien à redire. */
const fac = (idf = IDC, { four = { siret: SIRET_A }, extr = {}, ...o } = {}) => {
  const siren = four?.siret ? four.siret.slice(0, 9) : null;
  const f = { id: idf, statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur A', fournisseur_siren: siren, numero: `FA-${String(idf).slice(-3)}`, numero_normalise: `FA-${String(idf).slice(-3)}`,
    date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null, extraction_erreur: null, created_at: '2026-11-20T08:00:00Z',
    chantier_id: null, etablissement_id: null, date_decision: null, ...o };
  f.extraction = o.extraction !== undefined ? o.extraction : { numero: f.numero, date_facture: f.date_facture, montant_ht: f.montant_ht, montant_tva: f.montant_tva, montant_ttc: f.montant_ttc,
    fournisseur: { nom: f.fournisseur, siret: null, siren: null, ...(four ?? {}) }, destinataire: DEST, ...extr };
  return f;
};
const UNE_LIGNE = [{ position: 1 }];
const LIGNE = [{ position: 1, montant_ht: 100 }];
const compte = (o = {}) => fac(IDC, { statut: 'acceptee', ...o });
const alerte = (f, lignes = LIGNE, options = {}) => alerteComptee(f, controlerFacture(f, [], lignes, IDENT, options));
const liste = (factures, lignes, points = null) => calculerPastilles(factures, null, true, true, IDENT, null, undefined, null, undefined, undefined, points, undefined, false, lignes);
const lignesDe = (l = LIGNE) => new Map([[IDC, l]]);
const ECART = { montant_ttc: 145 }; // 100 + 20 ≠ 145 : 25 € de différence

test('BC-1 qui compte avec un écart de 25 € : un point rouge, sa phrase', () => {
  const a = alerte(compte(ECART));
  assert.equal(a.rouge, true);
  assert.equal(a.points.length, 1);
  assert.match(a.points[0].message, /25,00/);
  assert.deepEqual(liste([compte(ECART)], lignesDe())[IDC], a, 'la liste dit exactement comme la fiche');
});

test('BC-2 point orange seul : orange ; deux points : une ligne par point, rouge dès qu’un l’est', () => {
  const sansDate = compte({ date_facture: null });
  assert.equal(alerte(sansDate).rouge, false);
  const deux = alerte(compte({ ...ECART, date_facture: null }));
  assert.equal(deux.points.length, 2);
  assert.equal(deux.rouge, true);
});

test('BC-3 cas vide : tout va bien, à traiter, rejetée : rien', () => {
  assert.equal(alerte(compte()), null);
  assert.equal(alerte(fac(IDC, ECART)), null);
  assert.equal(alerte(fac(IDC, { statut: 'refusee', ...ECART })), null);
  assert.deepEqual(liste([compte()], lignesDe()), {});
  assert.deepEqual(liste([fac(IDC, ECART)], lignesDe()), {});
  assert.deepEqual(liste([], new Map()), {});
});

test('BC-4 point acquitté : plus d’alerte, sur la fiche comme dans la liste', () => {
  const f = compte(ECART);
  const c = controlerFacture(f, [], LIGNE, IDENT).find((x) => x.id === 'totaux');
  const points = [{ facture_id: IDC, controle: 'totaux', ...constatDe(c) }];
  assert.equal(alerte(f, LIGNE, { pointsAcquittes: points }), null);
  assert.deepEqual(liste([f], lignesDe(), indexerPointsAcquittes(points)), {});
});

test('BC-5 débours hors total HT : les vraies lignes (avec le taux) ne donnent pas de faux rouge ; des lignes vides en donneraient un', () => {
  const f = compte({ montant_ttc: 130, lignes_etat: 'somme_ecart', lignes_somme_ht: 110 });
  const vraies = [{ position: 1, montant_ht: 100, taux_tva: 20, designation: 'Ciment' }, { position: 2, montant_ht: 10, taux_tva: 0, designation: 'Frais avancés' }];
  assert.equal(alerte(f, vraies), null);
  assert.deepEqual(liste([f], lignesDe(vraies)), {});
  assert.ok(alerte(f, [{ position: 1 }, { position: 2 }]), 'témoin : sans les montants des lignes, le faux rouge existe');
});

test('BC-6 pas lue, contrôles non faits, liste absente : rien', () => {
  assert.equal(alerte(compte({ ...ECART, extraction: null })), null);
  assert.equal(alerte(compte({ ...ECART, extraction_erreur: 'pdf_trop_gros' })), null);
  assert.equal(alerteComptee(compte(ECART), null), null);
  assert.equal(alerteComptee(compte(), [{ id: 'totaux', titre: 'Totaux', etat: 'indisponible', nonFait: 'panne', phrase: 'x' }]), null);
  assert.equal(alerteComptee(compte(), [null]), null, 'calcul impossible : jamais d’erreur levée');
  assert.deepEqual(calculerPastilles([compte(ECART)], null, true, false, IDENT, null, undefined, null, undefined, undefined, null, undefined, false, lignesDe()), {}, 'analyses illisibles');
});

test('BC-7 les lignes à lire : les factures qui comptent seulement (jamais les rejetées ni les « à traiter » sans voisine)', () => {
  const loin = { montant_ht: 500, montant_tva: 100, montant_ttc: 600 };
  assert.deepEqual([...idsDesComptees([compte(), fac(id(901), loin), fac(id(902), { statut: 'refusee', ...loin })])], [IDC]);
  assert.deepEqual([...idsDesComptees([compte(), fac(id(901))])], [IDC, id(901)], 'la voisine de même total se lit aussi (« même contenu »)');
});

test('BC-8 la lecture des lignes des factures qui comptent demande le taux de TVA ; en échec : null', async () => {
  const demandes = [];
  const d = creerDonnees({ client: () => ({ lire: async (table, o) => { demandes.push(o.colonnes); return { lignes: [{ facture_id: IDC, position: 1 }], tronque: false }; } }) });
  assert.equal((await d.chargerLignesComptees([IDC])).get(IDC).length, 1);
  assert.ok(demandes[0].includes('taux_tva') && demandes[0].includes('montant_ht'));
  const panne = creerDonnees({ client: () => ({ lire: async () => { throw new Error('panne'); } }) });
  assert.equal(await panne.chargerLignesComptees([IDC]), null);
});

test('BC-9 les mots du titre, au singulier et au pluriel', () => {
  assert.equal(titreBandeauControles(1), 'Cette facture compte, mais 1 contrôle est allumé.');
  assert.equal(titreBandeauControles(3), 'Cette facture compte, mais 3 contrôles sont allumés.');
});

test('BC-10 un balayage périmé ne lit pas le paquet de lignes suivant ; après les analyses, plus rien', async () => {
  let lectures = 0;
  const d = creerDonnees({ client: () => ({ lire: async () => { lectures += 1; return { lignes: [], tronque: false }; } }) });
  const ids = Array.from({ length: 200 }, (_, i) => id(i + 1)); // trois paquets
  assert.equal(await d.chargerLignesComptees(ids, () => lectures >= 1), null);
  assert.equal(lectures, 1);
  lectures = 0;
  assert.equal(await d.chargerAnalysesComptees([compte()], () => true), null);
  assert.equal(lectures, 1, 'les analyses parties seulement : ni SIREN corrigés ni le reste');
});
