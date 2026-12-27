// Montant de l'affaire (29/10/2026, règle D17, docs/montant-affaire.md) : le serveur écrit dans l'affaire le montant calculé d'après les devis (`montantDevisHt`, `montantDevisNature`, `montantDevisDetail`) :
// somme HT des devis acceptés, sinon HT du devis proposé le plus récent. Le montant saisi à la main (`montant`) n'est jamais touché. Tous les écrans lisent le résultat avec `montantAffaire` (js/modules/crm/logique.js).
// Accès aux données EN MÉMOIRE (comme devis-serveur.test.js). Les noms des tests commencent par le numéro du cas.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { creerAccesMemoire, COLLECTIONS as C } from '../functions/src/coeur/donnees.js';
import * as S from '../functions/src/coeur/devis.js';
import { nouveauDevis, montantAccepteHt, montantDesDevis } from '../functions/partage/devis.js';
import { EMETTEUR_ESSAI, completerPourFinaliser } from './jeu-finalisation.js';
import * as L from '../functions/partage/logique.js';
import * as LEcran from '../js/modules/crm/logique.js';

const ACTEUR = 'jerome.chevalier@gmail.com';
const MAINTENANT = new Date('2026-10-29T10:00:00Z');
const ctx = () => ({ acteur: ACTEUR, via: 'ecran', maintenant: MAINTENANT });

function monde({ affaire = { id: 'aff1', titre: 'Rénovation', montant: 1500 }, devis = [] } = {}) {
  const collections = { [C.devis]: devis, [C.affaires]: affaire ? [affaire] : [], [C.devisCompteurs]: [], [C.devisParametres]: [{ id: 'reglages', regimeTva: 'assujetti', entreprise: EMETTEUR_ESSAI }], [C.personnes]: [{ id: 'p1', nom: 'Client Essai' }], [C.audit]: [], [C.auditAvant]: [] };
  return { collections, donnees: creerAccesMemoire(collections) };
}
const leDevis = (m, id) => m.collections[C.devis].find((d) => d.id === id);
const affaireDe = (m, id = 'aff1') => m.collections[C.affaires].find((a) => a.id === id);
/** Brouillon dont le HT final est `quantite` x 12 € (prix d'achat 10 €, marge 20 %). */
function brouillon(id, quantite, extra = {}) {
  const d = nouveauDevis({ destinataires: [{ email: 'client@exemple.test' }], affaireId: 'aff1' }, { id, maintenant: MAINTENANT, auteur: ACTEUR }, { marge: 20, margeDevis: 20 });
  return completerPourFinaliser({ ...d, sections: [{ id: `s-${id}`, titre: 'Travaux', lignes: [{ id: `l-${id}`, libelle: 'Article', unite: 'u', quantite, prixAchat: 10 }] }], ...extra });
}
const statut = (m, devisId, action) => S.changerStatut({ donnees: m.donnees, ctx: ctx(), devisId, action });
/** Finalise puis marque envoyé : le devis est prêt à être accepté. */
async function envoye(m, id) {
  await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: id });
  await statut(m, id, 'marquer_envoye');
}

describe('N1 montantDesDevis : la règle pure', () => {
  const d = (id, statutDevis, ht, extra = {}) => ({ id, statut: statutDevis, numero: `DEV-${id}`, version: 1, finaliseLe: new Date('2026-10-20T10:00:00Z'), totaux: { ht }, ...extra });
  test('N1 aucun devis qui compte (rien, brouillons, refusés, remplacés, refusés archivés) : null, jamais 0', () => {
    assert.equal(montantDesDevis([]), null);
    assert.equal(montantDesDevis(undefined), null);
    assert.equal(montantDesDevis([d('a', 'brouillon', 400), d('b', 'refuse', 200), d('c', 'remplace', 300), d('e', 'refuse', 50, { archive: true }), d('n', 'envoye', -10)]), null); // un total négatif est ignoré
  });
  test('N1 devis acceptés : leur somme HT au centime (pas d’erreur de virgule), détail avec les numéros ; un archivé compte (archiver = ranger), les totaux illisibles sont écartés', () => {
    const r = montantDesDevis([d('a', 'accepte', 0.1), d('b', 'accepte', 0.2, { finaliseLe: new Date('2026-10-21T10:00:00Z') }), d('c', 'accepte', 100.05), d('x', 'accepte', 9, { archive: true, finaliseLe: new Date('2026-10-19T10:00:00Z') }), { id: 'y', statut: 'accepte', totaux: {} }, d('z', 'accepte', Number.NaN)]);
    assert.equal(r.montant, 109.35);
    assert.equal(r.nature, 'accepte');
    assert.deepEqual(r.detail.map((l) => [l.numero, l.ht, l.compte]), [['DEV-b', 0.2, true], ['DEV-c', 100.05, true], ['DEV-a', 0.1, true], ['DEV-x', 9, true]]);
    assert.equal(montantDesDevis([d('s', 'accepte', 50, { archive: true })]).montant, 50, 'N1 un signé archivé compte');
    assert.equal(montantDesDevis([d('p', 'envoye', 70, { archive: true })]).nature, 'propose', 'N1 un proposé archivé compte');
    assert.equal(montantDesDevis([d('b', 'brouillon', 70, { archive: true })]), null, 'N1 un brouillon ne compte jamais');
    assert.equal(montantDesDevis([d('a', 'accepte', 0)]).montant, 0); // un devis accepté à 0 € est une vraie valeur
  });
  test('N1 les devis acceptés passent avant les devis proposés', () => {
    const r = montantDesDevis([d('p', 'envoye', 9999, { finaliseLe: new Date('2026-10-25T10:00:00Z') }), d('a', 'accepte', 1200)]);
    assert.deepEqual([r.montant, r.nature, r.detail.length], [1200, 'accepte', 1]);
  });
  test('N1 sans devis accepté : le devis proposé le plus récent SEUL (deux offres ne s’additionnent jamais), les autres sont listés « non comptés »', () => {
    const r = montantDesDevis([
      d('v1', 'envoye', 900, { finaliseLe: new Date('2026-10-20T10:00:00Z') }),
      d('v2', 'en_attente_envoi', 1200, { finaliseLe: new Date('2026-10-22T10:00:00Z'), version: 2 }),
      d('refus', 'refuse', 5000, { finaliseLe: new Date('2026-10-23T10:00:00Z') }),
    ]);
    assert.deepEqual([r.montant, r.nature], [1200, 'propose']);
    assert.deepEqual(r.detail.map((l) => [l.numero, l.version, l.ht, l.compte]), [['DEV-v2', 2, 1200, true], ['DEV-v1', 1, 900, false]]);
  });
  test('N1 à date égale : la version la plus haute, puis l’identifiant ; dates Firestore (Timestamp) ou texte comprises', () => {
    const t = { toMillis: () => Date.parse('2026-10-22T10:00:00Z') };
    assert.equal(montantDesDevis([d('a', 'envoye', 1, { finaliseLe: t }), d('b', 'envoye', 2, { finaliseLe: '2026-10-22T10:00:00Z', version: 2 })]).montant, 2);
    assert.equal(montantDesDevis([d('a', 'envoye', 1), d('b', 'envoye', 2)]).montant, 2); // même date, même version : id le plus grand
  });
  test('N1 (24) un devis signé en plusieurs versions ne compte qu’une fois : la dernière version signée du même devis', () => {
    const v1 = d('v1', 'accepte', 1000, { numero: 'DEV-7', finaliseLe: new Date('2026-10-20T10:00:00Z') });
    const v2 = d('v2', 'accepte', 1300, { numero: 'DEV-7', racineId: 'v1', version: 2, finaliseLe: new Date('2026-10-22T10:00:00Z') });
    const r = montantDesDevis([v1, v2, d('autre', 'accepte', 50)]);
    assert.deepEqual([r.montant, r.nature], [1350, 'accepte']);
    assert.deepEqual(r.detail.map((l) => [l.numero, l.version, l.compte]), [['DEV-7', 2, true], ['DEV-autre', 1, true], ['DEV-7', 1, false]]);
    assert.equal(montantAccepteHt([v1, v2]), 1300);
    // « Dernière » = le numéro de version le plus haut, quel que soit l'ordre d'arrivée des devis.
    assert.equal(montantDesDevis([v2, { ...v1, finaliseLe: new Date('2026-10-25T10:00:00Z') }]).montant, 1300);
    // Une version plus récente mais pas signée ne change rien au signé.
    assert.equal(montantDesDevis([v1, { ...v2, statut: 'envoye' }]).montant, 1000);
  });
  test('N1 montantAccepteHt reste la somme HT des acceptés seulement', () => {
    assert.equal(montantAccepteHt([d('a', 'envoye', 100), d('b', 'accepte', 40)]), 40);
    assert.equal(montantAccepteHt([d('a', 'envoye', 100)]), null);
  });
});

describe('N2 chaque transition d’un devis met le montant de l’affaire à jour', () => {
  test('N2 finaliser : le devis devient « proposé » (HT, nature, détail) ; le montant saisi reste intact ; le journal garde la ligne de l’affaire', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] }); // 100 x 12 = 1 200 € HT
    assert.equal(affaireDe(m).montantDevisHt, undefined, 'un brouillon ne compte pas');
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    assert.equal(affaireDe(m).montantDevisHt, 1200);
    assert.equal(affaireDe(m).montantDevisNature, 'propose');
    assert.deepEqual(affaireDe(m).montantDevisDetail.map((l) => [l.numero, l.ht, l.compte]), [[leDevis(m, 'd1').numero, 1200, true]]);
    assert.equal(affaireDe(m).montant, 1500, 'le montant saisi n’est jamais écrasé');
    const ligne = m.collections[C.audit].find((l) => l.collection === C.affaires && l.outil === 'devisFinaliser');
    assert.ok(ligne, 'le journal a une ligne pour l’affaire');
    assert.deepEqual(ligne.champsModifies, ['montantDevisHt', 'montantDevisNature', 'montantDevisDetail']);
  });
  test('N2 marquer envoyé : le montant ne change pas, donc l’affaire n’est pas réécrite ; accepter : il passe à « accepte »', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    const nbAvant = m.collections[C.audit].filter((l) => l.collection === C.affaires).length;
    await statut(m, 'd1', 'marquer_envoye');
    assert.equal(m.collections[C.audit].filter((l) => l.collection === C.affaires).length, nbAvant);
    await statut(m, 'd1', 'accepter');
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'accepte']);
    assert.equal(affaireDe(m).montant, 1500);
  });
  test('N2 deux devis proposés : le plus récent seul ; accepter l’ancien : les devis acceptés prennent le dessus', async () => {
    const m = monde({ devis: [brouillon('d1', 100), brouillon('d2', 50)] });
    await S.finaliser({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date('2026-10-28T10:00:00Z') }, devisId: 'd1' });
    await S.finaliser({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date('2026-10-29T09:00:00Z') }, devisId: 'd2' });
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [600, 'propose']);
    assert.deepEqual(affaireDe(m).montantDevisDetail.map((l) => l.compte), [true, false]);
    await statut(m, 'd1', 'marquer_envoye');
    await statut(m, 'd1', 'accepter');
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'accepte']);
  });
  test('N2 (24) v1 signée alors que la v2 était en préparation, puis v2 signée : l’affaire ne compte que la v2', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    const v2 = (await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' })).devis.id;
    await statut(m, 'd1', 'accepter');
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: v2 });
    await statut(m, v2, 'accepter');
    assert.deepEqual([leDevis(m, 'd1').statut, leDevis(m, v2).statut], ['accepte', 'accepte']);
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'accepte']);
    assert.deepEqual(affaireDe(m).montantDevisDetail.map((l) => [l.version, l.compte]), [[2, true], [1, false]]);
  });
  test('N2 deux devis acceptés (deux racines) : la somme', async () => {
    const m = monde({ affaire: { id: 'aff1', titre: 'Rénovation' }, devis: [brouillon('d1', 100), brouillon('d2', 50)] });
    await envoye(m, 'd1'); await envoye(m, 'd2');
    await statut(m, 'd1', 'accepter');
    await statut(m, 'd2', 'accepter');
    assert.equal(affaireDe(m).montantDevisHt, 1800);
    assert.equal(affaireDe(m).montant, undefined);
  });
  test('N2 deux acceptations lancées ensemble (le vrai essai de concurrence est C8, sur l’émulateur) : le total final est la somme des deux', async () => {
    const m = monde({ devis: [brouillon('d1', 100), brouillon('d2', 50)] });
    await envoye(m, 'd1'); await envoye(m, 'd2');
    await Promise.all([statut(m, 'd1', 'accepter'), statut(m, 'd2', 'accepter')]);
    assert.equal(affaireDe(m).montantDevisHt, 1800);
  });
  test('N2 nouvelle version : v1 reste proposée (le brouillon v2 ne compte pas) ; finaliser v2 remplace v1 et c’est v2 qui compte', async () => {
    const m = monde({ devis: [brouillon('v1', 100)] });
    await envoye(m, 'v1');
    const v2 = await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'v1' });
    const id2 = v2.devis.id;
    assert.equal(affaireDe(m).montantDevisHt, 1200, 'le brouillon v2 ne change rien');
    m.collections[C.devis].find((d) => d.id === id2).sections[0].lignes[0].quantite = 50;
    await S.finaliser({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date('2026-10-30T10:00:00Z') }, devisId: id2 });
    assert.equal(leStatut(m, 'v1'), 'remplace');
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [600, 'propose']);
    assert.equal(affaireDe(m).montantDevisDetail.length, 1);
  });
  test('N2b un devis FINALISÉ jamais envoyé : le refuser fait disparaître le montant calculé (retour au montant saisi) ; l’archiver ne change rien', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'propose'], 'finalisé : compté comme proposé');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'propose'], 'archiver = ranger : le montant ne bouge pas');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: false });
    await statut(m, 'd1', 'refuser');
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature, affaireDe(m).montantDevisDetail], [null, null, null]);
    assert.equal(LEcran.montantAffaire(affaireDe(m)), 1500);
  });
  test('N2c un devis archivé ne change plus de statut tant qu’il est archivé (il est rangé)', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    await assert.rejects(() => S.changerStatut({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', action: 'marquer_envoye' }), (e) => e.code === 'transition_interdite' && /archivé/.test(e.message));
    assert.equal(leStatut(m, 'd1'), 'en_attente_envoi');
  });
  test('N2 refuser le seul devis proposé : le montant calculé disparaît (null) et l’écran retombe sur le montant saisi', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1');
    await statut(m, 'd1', 'refuser');
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature, affaireDe(m).montantDevisDetail], [null, null, null]);
    assert.equal(LEcran.montantAffaire(affaireDe(m)), 1500);
  });
});
const leStatut = (m, id) => m.collections[C.devis].find((d) => d.id === id).statut;

describe('N3 archiver un devis accepté', () => {
  test('N3 archivé ou désarchivé : le montant ne bouge pas et l’affaire n’est pas réécrite (archiver = ranger)', async () => {
    const m = monde({ devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1'); await statut(m, 'd1', 'accepter');
    assert.equal(affaireDe(m).montantDevisHt, 1200);
    const nb = () => m.collections[C.audit].filter((l) => l.collection === C.affaires).length;
    const avant = nb();
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'accepte']);
    assert.equal(LEcran.montantAffaire(affaireDe(m)), 1200, 'l’écran garde le montant accepté');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: false });
    assert.deepEqual([affaireDe(m).montantDevisHt, affaireDe(m).montantDevisNature], [1200, 'accepte']);
    assert.equal(affaireDe(m).montant, 1500);
    assert.equal(nb(), avant, 'aucune ligne de journal pour l’affaire');
  });
  test('N3 un devis accepté archivé parmi deux : les deux comptent encore', async () => {
    const m = monde({ devis: [brouillon('d1', 100), brouillon('d2', 50)] });
    await envoye(m, 'd1'); await envoye(m, 'd2');
    await statut(m, 'd1', 'accepter'); await statut(m, 'd2', 'accepter');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.equal(affaireDe(m).montantDevisHt, 1800);
  });
});

describe('N4 ce qui ne doit pas changer l’affaire', () => {
  test('N4 un brouillon créé, supprimé ou en nouvelle version, et l’archivage d’un devis refusé ou signé : l’affaire n’est pas réécrite', async () => {
    const m = monde({ devis: [brouillon('d1', 100), brouillon('d3', 10)] });
    await envoye(m, 'd1');
    const nb = () => m.collections[C.audit].filter((l) => l.collection === C.affaires).length;
    const avant = nb();
    await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    await S.supprimer({ donnees: m.donnees, ctx: ctx(), devisId: 'd3' });
    assert.equal(nb(), avant);
    await statut(m, 'd1', 'refuser');
    const avantArchive = nb();
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.equal(nb(), avantArchive, 'un devis refusé archivé ne change pas le montant (déjà null)');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: false });
    assert.equal(nb(), avantArchive);
  });
  test('N4 aucune migration : un devis accepté AVANT cette fonction ne change pas l’affaire tant qu’aucun de ses devis ne change', async () => {
    const ancien = { ...brouillon('vieux', 100), statut: 'accepte', accepteLe: new Date('2026-09-01T10:00:00Z'), finaliseLe: new Date('2026-08-30T10:00:00Z'), numero: 'DEV-2026-09-01-001', totaux: { ht: 1200, ttc: 1440 } };
    const m = monde({ devis: [ancien, brouillon('d2', 50)] });
    const avant = JSON.stringify(m.collections[C.affaires]);
    await S.supprimer({ donnees: m.donnees, ctx: ctx(), devisId: 'd2' }); // un brouillon supprimé : l'ancien devis accepté n'est PAS recalculé (rien ne change pour l'affaire)
    assert.equal(JSON.stringify(m.collections[C.affaires]), avant);
    m.collections[C.devis].push(brouillon('d2', 50));
    await envoye(m, 'd2');
    await statut(m, 'd2', 'accepter');
    assert.equal(affaireDe(m).montantDevisHt, 1800, 'à la première transition, l’ancien devis accepté compte aussi');
  });
  test('N4 une affaire introuvable (supprimée) : la transition réussit, rien n’est inventé ni recréé', async () => {
    const m = monde({ affaire: null, devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1');
    assert.equal((await statut(m, 'd1', 'accepter')).ok, true);
    assert.equal(m.collections[C.affaires].length, 0);
  });
  test('N4 un devis d’une autre affaire ne compte pas', async () => {
    const m = monde({ devis: [brouillon('d1', 100), { ...brouillon('d2', 50), affaireId: 'autre' }] });
    await envoye(m, 'd1'); await envoye(m, 'd2');
    await statut(m, 'd2', 'accepter');
    await statut(m, 'd1', 'accepter');
    assert.equal(affaireDe(m).montantDevisHt, 1200);
  });
});

describe('N7 recalcul général (outil recalculer_montants_affaires)', () => {
  const ancien = (id, affaireId, extra = {}) => ({ ...brouillon(id, 100, { affaireId }), statut: 'accepte', accepteLe: new Date('2026-09-01T10:00:00Z'), finaliseLe: new Date('2026-08-30T10:00:00Z'), numero: `DEV-2026-09-01-${id}`, totaux: { ht: 1200, ttc: 1440 }, ...extra });
  const monde3 = () => {
    const m = monde({ devis: [ancien('001', 'aff1'), ancien('002', 'aff2', { statut: 'envoye', accepteLe: undefined })] });
    m.collections[C.affaires].push({ id: 'aff2', titre: 'Deuxième', montant: 700 }); // devis proposé, jamais calculé
    m.collections[C.affaires].push({ id: 'aff3', titre: 'Périmée', montant: 300, montantDevisHt: 999, montantDevisNature: 'accepte', montantDevisDetail: [{ numero: 'DEV-X', version: 1, ht: 999, compte: true }] }); // plus aucun devis
    m.collections[C.affaires].push({ id: 'aff4', titre: 'Sans devis', montant: 50 });
    return m;
  };
  test('N7 l’aperçu liste les affaires à corriger (avant, après) et n’écrit RIEN', async () => {
    const m = monde3();
    const avant = JSON.stringify(m.collections);
    const r = await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: false });
    assert.equal(JSON.stringify(m.collections), avant);
    assert.equal(r.total, 3);
    assert.deepEqual(r.lignes.map((l) => [l.affaireId, l.avant.ht, l.apres.ht, l.apres.nature]), [['aff1', null, 1200, 'accepte'], ['aff2', null, 1200, 'propose'], ['aff3', 999, null, null]]);
  });
  test('N7 appliqué : seuls montantDevisHt, montantDevisNature et montantDevisDetail changent (le montant saisi jamais), une ligne de journal par affaire corrigée', async () => {
    const m = monde3();
    const r = await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    assert.equal(r.operations.length, 3);
    assert.deepEqual(['aff1', 'aff2', 'aff3', 'aff4'].map((id) => affaireDe(m, id).montant), [1500, 700, 300, 50], 'le montant saisi est intact');
    assert.deepEqual([affaireDe(m, 'aff1').montantDevisHt, affaireDe(m, 'aff1').montantDevisNature], [1200, 'accepte']);
    assert.deepEqual([affaireDe(m, 'aff2').montantDevisHt, affaireDe(m, 'aff2').montantDevisNature], [1200, 'propose']);
    assert.deepEqual([affaireDe(m, 'aff3').montantDevisHt, affaireDe(m, 'aff3').montantDevisNature, affaireDe(m, 'aff3').montantDevisDetail], [null, null, null], 'calcul périmé : remis à zéro');
    assert.equal(Object.keys(affaireDe(m, 'aff4')).sort().join(), 'id,montant,titre', 'une affaire sans devis n’est pas touchée');
    const lignes = m.collections[C.audit].filter((l) => l.outil === 'devisRecalculMontant');
    assert.deepEqual(lignes.map((l) => l.docId).sort(), ['aff1', 'aff2', 'aff3']);
    assert.ok(lignes.every((l) => l.collection === C.affaires && l.champsModifies.every((c) => c.startsWith('montantDevis'))));
  });
  test('N7 le journal du recalcul ne se restaure pas (restaurer_depuis_audit refuse, même avec forcer) et l’écriture d’après un aperçu ne reprend que les affaires données', async () => {
    const m = monde3();
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const r = await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true, affaireIds: ['aff2'] });
    assert.deepEqual([r.operations.length, affaireDe(m, 'aff1').montantDevisHt, affaireDe(m, 'aff2').montantDevisNature], [1, undefined, 'propose'], 'seule l’affaire donnée est écrite');
    for (const forcer of [false, true]) {
      await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operations[0], apercu: false, forcer }), (e) => e.code === 'restauration_refusee');
    }
  });
  test('N7 idempotent : relancé, il ne trouve plus rien et n’écrit ni affaire ni journal', async () => {
    const m = monde3();
    await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    const avant = JSON.stringify(m.collections);
    const r = await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    assert.deepEqual([r.total, r.operations.length], [0, 0]);
    assert.equal(JSON.stringify(m.collections), avant);
  });
  test('N7 un devis dont l’affaire n’existe plus est ignoré : rien n’est créé', async () => {
    const m = monde({ affaire: null, devis: [ancien('001', 'aff1')] });
    const r = await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    assert.equal(r.total, 0);
    assert.equal(m.collections[C.affaires].length, 0);
  });
});

describe('N5 la lecture commune à tous les écrans', () => {
  test('N5 montantAffaire : calculé d’abord, sinon saisi, sinon null ; une valeur négative ou illisible est ignorée', () => {
    assert.equal(LEcran.montantAffaire({ montant: 1500 }), 1500);
    assert.equal(LEcran.montantAffaire({ montant: 1500, montantDevisHt: null }), 1500);
    assert.equal(LEcran.montantAffaire({ montant: 1500, montantDevisHt: 1200 }), 1200);
    assert.equal(LEcran.montantAffaire({ montant: 1500, montantDevisHt: 0 }), 0);
    assert.equal(LEcran.montantAffaire({ montant: 1500, montantDevisHt: -5000 }), 1500);
    assert.equal(LEcran.montantAffaire({ montantDevisHt: 800 }), 800);
    assert.equal(LEcran.montantAffaire({}), null);
    assert.equal(LEcran.montantAffaire({ montant: '' }), null);
    assert.equal(LEcran.montantAffaire(undefined), null);
  });
  test('N5 natureMontant et libellés : accepté, proposé (sans nature écrite : accepté), ou estimé', () => {
    assert.equal(LEcran.natureMontant({ montant: 5 }), 'estime');
    assert.equal(LEcran.natureMontant({ montantDevisHt: 10, montantDevisNature: 'propose' }), 'propose');
    assert.equal(LEcran.natureMontant({ montantDevisHt: 10, montantDevisNature: 'accepte' }), 'accepte');
    assert.equal(LEcran.natureMontant({ montantDevisHt: 10 }), 'accepte');
    assert.deepEqual(LEcran.LIBELLES_MONTANT, { accepte: 'Montant accepté HT', propose: 'Montant proposé HT', estime: 'Montant estimé' });
  });
  test('N5 l’infobulle donne les vrais devis et les vraies additions', () => {
    const accepte = { montant: 1500, montantDevisHt: 2748.8, montantDevisNature: 'accepte', montantDevisDetail: [{ numero: 'DEV-2026-10-27-011', version: 1, ht: 2148.8, compte: true }, { numero: 'DEV-2026-10-28-012', version: 2, ht: 600, compte: true }] };
    assert.equal(LEcran.detailMontant(accepte), 'Devis acceptés : DEV-2026-10-27-011 : 2 148,80 € HT + DEV-2026-10-28-012 v2 : 600 € HT = 2 748,80 € HT.\nTon montant estimé (1 500 €) est gardé : il revient si plus aucun devis ne compte.');
    const propose = { montantDevisHt: 1200, montantDevisNature: 'propose', montantDevisDetail: [{ numero: 'DEV-B', version: 2, ht: 1200, compte: true }, { numero: 'DEV-A', version: 1, ht: 900, compte: false }] };
    assert.equal(LEcran.detailMontant(propose), 'Devis proposé le plus récent : DEV-B v2 : 1 200 € HT.\nNon compté (devis proposé plus ancien) : DEV-A : 900 € HT.\nAucun devis n’est encore accepté.');
    assert.equal(LEcran.detailMontant({ montant: 5 }), '');
    assert.equal(LEcran.detailMontant({ montantDevisHt: 10 }), 'Montant calculé d’après les devis : 10 € HT (le détail n’est pas disponible).'); // détail absent : on le dit, sans phrase vide
    assert.match(LEcran.detailMontant({ montantDevisHt: 99, montantDevisNature: 'accepte', montantDevisDetail: [{ numero: 'DEV-A', version: 1, ht: 10, compte: true }] }), /\(détail incomplet\) ; total : 99 € HT/); // jamais une addition fausse
  });
  test('N5 le total de colonne et le chiffre d’affaires signé du mois comptent le même montant que la fiche', () => {
    const gagnee = { etape: 'etape_5', statut: 'gagnee', datesEtapes: { etape_5: new Date('2026-10-10T10:00:00Z') } };
    const affaires = [{ id: 'a', montant: 1500, montantDevisHt: 1200, ...gagnee }, { id: 'b', montant: 300, ...gagnee }, { id: 'c', ...gagnee }];
    assert.deepEqual(LEcran.totauxColonne(affaires), { nombre: 3, montant: 1500, nombreTests: 0, montantTests: 0 });
    assert.equal(LEcran.CALCULS.ca_signe.calculer({ affaires, config: LEcran.CONFIG_NEUTRE }, '2026-10'), 1500);
  });
  test('N5 la copie du serveur (functions/partage) lit pareil que l’écran', () => {
    assert.equal(L.montantAffaire({ montant: 1500, montantDevisHt: 1200 }), 1200);
    assert.equal(L.natureMontant({ montantDevisHt: 1, montantDevisNature: 'propose' }), 'propose');
  });
});

describe('N6 restaurer_depuis_audit ne défait pas une transition de devis qui a recalculé l’affaire', () => {
  test('N6 l’opération (devis + affaire) est refusée, même avec forcer ; rien n’est écrit', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = monde({ devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1');
    const r = await S.changerStatut({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', action: 'refuser' });
    const avant = JSON.stringify(m.collections[C.affaires]);
    for (const forcer of [false, true]) {
      await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer }), (e) => e.code === 'restauration_refusee');
    }
    assert.equal(JSON.stringify(m.collections[C.affaires]), avant);
  });
});

describe('N9 archiver = ranger : l’opération ne touche pas l’affaire, sa restauration reste possible', () => {
  test('N9 la ligne de journal d’un archivage ne porte que le devis ; restaurer_depuis_audit la défait', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = monde({ devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1'); await statut(m, 'd1', 'accepter');
    const avant = JSON.stringify(m.collections[C.affaires]);
    const r = await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.equal(JSON.stringify(m.collections[C.affaires]), avant, 'affaire inchangée');
    await restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer: false });
    assert.notEqual(m.collections[C.devis].find((d) => d.id === 'd1').archive, true);
    assert.equal(JSON.stringify(m.collections[C.affaires]), avant);
  });
});

describe('N10 archiver ne rattrape pas une affaire périmée', () => {
  test('N10 affaire calculée avant (montant périmé) : archiver ne l’écrit pas, l’opération reste restaurable', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = monde({ devis: [brouillon('d1', 100)] });
    await envoye(m, 'd1'); await statut(m, 'd1', 'accepter');
    m.collections[C.affaires].forEach((a) => { a.montantDevisHt = 1; }); // montant périmé, comme avant cette règle
    const avant = JSON.stringify(m.collections[C.affaires]);
    const r = await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    assert.equal(JSON.stringify(m.collections[C.affaires]), avant);
    await restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer: false });
    assert.notEqual(m.collections[C.devis].find((d) => d.id === 'd1').archive, true);
  });
});

// Mode test (PR 1b, docs/cadrage-mode-test.md §7) : un devis compte seulement si son repère est le même que celui de l'affaire.
describe('N11 à N14 mode test : le repère de l’affaire et celui des devis', () => {
  const accepte = (id, extra = {}) => ({ id, statut: 'accepte', numero: `DEV-${id}`, version: 1, finaliseLe: new Date('2026-10-20T10:00:00Z'), totaux: { ht: 100 }, ...extra });
  test('N11 devis de test accepté à 100 € HT sur une affaire réelle : ignoré (le montant saisi est gardé)', () => {
    assert.equal(montantDesDevis([accepte('t', { test: true })], { id: 'aff1' }), null);
  });
  test('N12 devis de test accepté à 100 € HT sur une affaire de test : compté', () => {
    assert.equal(montantDesDevis([accepte('t', { test: true })], { id: 'aff1', test: true }).montant, 100);
  });
  test('N13 devis réel accepté sur une affaire de test : ignoré ; sans affaire : la règle d’avant (tout compte)', () => {
    assert.equal(montantDesDevis([accepte('r')], { id: 'aff1', test: true }), null);
    assert.equal(montantDesDevis([accepte('r'), accepte('t', { test: true })]).montant, 200);
    assert.equal(montantDesDevis([accepte('r'), accepte('t', { test: true })], { id: 'aff1' }).montant, 100);
  });
  test('N14 recalculer_montants_affaires applique la même règle (le serveur passe l’affaire)', async () => {
    const m = monde({ devis: [{ ...brouillon('dt', 100), statut: 'accepte', numero: 'DEV-T', totaux: { ht: 100, ttc: 120 }, test: true, finaliseLe: new Date('2026-10-20T10:00:00Z') }, { ...brouillon('dr', 100), statut: 'accepte', numero: 'DEV-R', totaux: { ht: 1200, ttc: 1440 }, finaliseLe: new Date('2026-10-20T10:00:00Z') }] });
    await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    assert.equal(affaireDe(m).montantDevisHt, 1200, 'affaire réelle : seul le devis réel compte');
    m.collections[C.affaires][0].test = true;
    await S.recalculerMontantsAffaires({ donnees: m.donnees, ctx: ctx(), appliquer: true });
    assert.equal(affaireDe(m).montantDevisHt, 100, 'affaire de test : seul le devis de test compte');
  });
});

describe('N15 choisir l’affaire d’un devis finalisé sans affaire (08/11/2026, PR 2)', () => {
  const choisir = (m, devisId, affaireId = 'aff1') => S.choisirAffaire({ donnees: m.donnees, ctx: ctx(), devisId, affaireId });
  const sansAffaire = async (id = 'd1') => { const m = monde({ devis: [brouillon(id, 100, { affaireId: null })] }); await envoye(m, id); return m; };
  test('N15-1 un devis SIGNÉ sans affaire rattaché à l’affaire : montant et nature écrits, le montant saisi à la main est intact', async () => {
    const m = await sansAffaire();
    await statut(m, 'd1', 'accepter');
    assert.equal(affaireDe(m).montantDevisHt, undefined);
    await choisir(m, 'd1');
    assert.equal(affaireDe(m).montantDevisHt, leDevis(m, 'd1').totaux.ht);
    assert.equal(affaireDe(m).montantDevisNature, 'accepte');
    assert.equal(affaireDe(m).montant, 1500);
  });
  test('N15-2 restaurer l’opération : le devis redevient sans affaire et le montant de l’affaire revient à l’état d’avant (recalculé après l’écriture)', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire();
    const r = await choisir(m, 'd1');
    assert.ok(affaireDe(m).montantDevisHt > 0);
    await restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer: false });
    assert.equal(leDevis(m, 'd1').affaireId ?? null, null);
    assert.equal(affaireDe(m).montantDevisHt ?? null, null);
    assert.equal(affaireDe(m).montant, 1500);
    // N6 reste vrai : un changement de statut ne se restaure toujours pas
    const r2 = await S.changerStatut({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', action: 'refuser' });
    await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r2.operationId, apercu: false, forcer: true }), (e) => e.code === 'restauration_refusee');
  });
  test('N15-3 le statut a changé depuis le rattachement : la restauration est refusée, même avec forcer', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire();
    const r = await choisir(m, 'd1');
    await statut(m, 'd1', 'accepter');
    for (const forcer of [false, true]) {
      await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer }), (e) => e.code === 'restauration_refusee');
    }
    assert.equal(leDevis(m, 'd1').affaireId, 'aff1');
  });
  test('N15-4 un devis archivé rattaché compte quand même dans le montant', async () => {
    const m = await sansAffaire();
    await statut(m, 'd1', 'accepter');
    await S.archiver({ donnees: m.donnees, ctx: ctx(), devisId: 'd1', archive: true });
    await choisir(m, 'd1');
    assert.equal(affaireDe(m).montantDevisHt, leDevis(m, 'd1').totaux.ht);
  });
  test('N15-5 une version a été créée depuis le choix de l’affaire : la restauration est refusée, même avec forcer (la racine resterait à moitié rattachée)', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire();
    const r = await choisir(m, 'd1');
    await S.nouvelleVersion({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date(MAINTENANT.getTime() + 3_600_000) }, devisId: 'd1' });
    for (const forcer of [false, true]) {
      await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer }), (e) => e.code === 'restauration_refusee' && /version de ce devis a été créée depuis/.test(e.message));
    }
    assert.equal(leDevis(m, 'd1').affaireId, 'aff1');
  });
  test('4d-2 la date de création d’une version absente de l’opération est illisible : refus, même avec forcer (dans le doute, on refuse)', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire();
    const r = await choisir(m, 'd1');
    const nv = await S.nouvelleVersion({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date(MAINTENANT.getTime() + 3_600_000) }, devisId: 'd1' });
    for (const illisible of [undefined, 'hier', null]) {
      leDevis(m, nv.devis.id).creeLe = illisible;
      for (const forcer of [false, true]) {
        await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer }), (e) => e.code === 'restauration_refusee' && /version de ce devis a été créée depuis/.test(e.message));
      }
    }
    assert.equal(leDevis(m, 'd1').affaireId, 'aff1');
  });
  test('4d-4 une version créée 30 secondes AVANT le choix : refus (marge de 2 minutes), même avec forcer', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire();
    const nv = await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'd1' });
    leDevis(m, nv.devis.id).affaireId = 'aff1';
    const r = await S.choisirAffaire({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date(MAINTENANT.getTime() + 30_000) }, devisId: 'd1', affaireId: 'aff1' });
    for (const forcer of [false, true]) {
      await assert.rejects(() => restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer }), (e) => e.code === 'restauration_refusee' && /version de ce devis a été créée depuis/.test(e.message));
    }
  });
  test('4d-1 cas miroir : v1 finalisée sans affaire, v2 brouillon déjà sur l’affaire, puis choisir l’affaire sur v1 : la restauration est ACCEPTÉE (v1 sans affaire, v2 reste sur l’affaire)', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire('v1');
    const nv = await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'v1' });
    leDevis(m, nv.devis.id).affaireId = 'aff1'; // la v2 (brouillon) est déjà posée sur l'affaire, avant le choix
    const r = await S.choisirAffaire({ donnees: m.donnees, ctx: { ...ctx(), maintenant: new Date(MAINTENANT.getTime() + 3_600_000) }, devisId: 'v1', affaireId: 'aff1' });
    assert.equal(r.versions, 1, 'seule v1 est écrite');
    assert.equal(leDevis(m, 'v1').affaireId, 'aff1');
    await restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer: false });
    assert.equal(leDevis(m, 'v1').affaireId ?? null, null);
    assert.equal(leDevis(m, nv.devis.id).affaireId, 'aff1');
  });
  test('N15-6 racine v1 déjà sur l’affaire + v2 sans affaire : choisir l’affaire sur v2 puis restaurer est ACCEPTÉ (v2 redevient sans affaire, v1 intacte, montant recalculé)', async () => {
    const { restaurerOperation } = await import('../functions/src/coeur/restaurer.js');
    const m = await sansAffaire('v1');
    await choisir(m, 'v1'); // v1 sur aff1
    leDevis(m, 'v1').creeLe = new Date(MAINTENANT.getTime() - 3_600_000); // v1 est plus ancienne d'une heure que le choix sur v2 (marge de 2 minutes)
    const nv = await S.nouvelleVersion({ donnees: m.donnees, ctx: ctx(), devisId: 'v1' });
    m.collections[C.devis].find((d) => d.id === nv.devis.id).affaireId = null; // la v2 n'a pas d'affaire
    await S.finaliser({ donnees: m.donnees, ctx: ctx(), devisId: nv.devis.id });
    const r = await choisir(m, nv.devis.id);
    assert.equal(r.versions, 1, 'une seule ligne de devis au journal');
    assert.equal(affaireDe(m).montantDevisHt, leDevis(m, nv.devis.id).totaux.ht, 'montant recalculé : la v2 proposée compte');
    assert.equal(affaireDe(m).montantDevisNature, 'propose');
    await restaurerOperation({ donnees: m.donnees, ctx: ctx(), operationId: r.operationId, apercu: false, forcer: false });
    assert.equal(affaireDe(m).montantDevisHt ?? null, null, 'après la restauration : la v1 « Remplacée » ne compte pas');
    assert.equal(leDevis(m, nv.devis.id).affaireId ?? null, null);
    assert.equal(leDevis(m, 'v1').affaireId, 'aff1');
  });
});

describe('N9 (24) l’infobulle d’un montant signé dit quelle ancienne version n’est pas comptée', () => {
  test('N9 (24) seule la version comptée est additionnée, l’autre est listée « non comptée »', async () => {
    const { detailMontant } = await import('../js/modules/crm/logique.js');
    const texte = detailMontant({ montantDevisHt: 1300, montantDevisNature: 'accepte', montantDevisDetail: [{ numero: 'DEV-7', version: 2, ht: 1300, compte: true }, { numero: 'DEV-7', version: 1, ht: 1000, compte: false }] });
    assert.match(texte, /^Devis acceptés : DEV-7 v2 : 1.300.€ HT\./);
    assert.match(texte, /Non compté \(ancienne version d’un devis signé\) : DEV-7 : 1.000.€ HT\./);
  });
});
