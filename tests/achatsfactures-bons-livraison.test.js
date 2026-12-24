// Étape « Bons de livraison » de la fiche facture, lot 1 (23/12/2026) : logique pure et lectures. Données inventées (dépôt public).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { groupeDuBon, rangerBons, etatDuBouton, phraseResteBons, phraseValiderTous, detailDuBon, corpsValider, corpsPaire, corpsCorriger, trierSansFacture, blAffichable, MOTS_BL } from '../js/modules/achatsfactures/bl-logique.js';
import { creerDonneesBl } from '../js/modules/achatsfactures/bl-donnees.js';
import { controlerFacture, constatDe, acquittable, EXPLICATION_OBLIGATOIRE, CONTROLES_ACQUITTABLES } from '../js/modules/achatsfactures/controles.js';
import { lireBonsAilleurs } from '../js/modules/achatsfactures/donnees.js';
import { IDENT } from './_donnees-achatsfactures.js';
import { ETAPES_FACTURE } from '../js/modules/achatsfactures/memoire-pdf-onglet.js';

const R = (bon_numero, sens, o = {}) => ({ bon_numero, sens, bon_cite: true, bl_recu_id: sens === 'cite_sans_recu' ? null : `bl-${bon_numero}`, numero_bl: bon_numero, ordre_vu: null, raison: sens === 'cite_sans_recu' ? 'pas_encore_recu' : null, alerte: null, ...o });

describe('Bons de livraison : logique', () => {
  test('BL-L1 quatre groupes ; un doute ou une alerte va dans « À regarder », jamais dans « Retrouvés, à valider »', () => {
    assert.equal(groupeDuBon(R('1', 'propose')), 'valider');
    assert.equal(groupeDuBon(R('1', 'propose', { alerte: 'deja_lie' })), 'regarder');
    assert.equal(groupeDuBon(R('1', 'lie')), 'valides');
    assert.equal(groupeDuBon(R('1', 'lie', { alerte: 'deja_lie' })), 'regarder');
    assert.equal(groupeDuBon(R('1', 'lie', { raison: 'numero_change' })), 'regarder');
    for (const raison of ['fournisseur_different', 'fournisseur_non_lu', 'bl_posterieur']) assert.equal(groupeDuBon(R('1', 'cite_sans_recu', { raison, bl_recu_id: 'x' })), 'regarder');
    assert.equal(groupeDuBon(R('1', 'cite_sans_recu')), 'attendus');
    assert.equal(groupeDuBon(R('1', 'cite_sans_recu', { bl_recu_id: 'x', geste_vu: 'refuse' })), 'attendus');
  });
  test('BL-L2 ordre de la facture, montant du bon ; un montant non lu n’est jamais compté 0 ; un numéro présent deux fois = la somme des deux blocs', () => {
    const bons = [{ numero: 'B', type: 'BL', premiere_ligne: 1, derniere_ligne: 2 }, { numero: 'A', type: 'BL', premiere_ligne: 3, derniere_ligne: 3 }, { numero: 'B', type: 'BL', premiere_ligne: 4, derniere_ligne: 4 }];
    const lignes = [{ montant_ht: 100.1 }, { montant_ht: 100.2 }, { montant_ht: null }, { montant_ht: '100' }];
    const g = rangerBons([R('A', 'propose'), R('B', 'propose')], bons, lignes);
    assert.deepEqual(g.valider.map((x) => [x.numero, x.montant, x.nbLignes]), [['B', 300.3, 3], ['A', null, 1]]);
  });
  test('BL-L2b un retour (bon « AV », ou facture d’avoir) proposé est à regarder, jamais dans la validation de groupe ; validé, il se range avec les validés', () => {
    const bons = [{ numero: 'A', type: 'AV', premiere_ligne: 1, derniere_ligne: 1 }];
    assert.deepEqual(rangerBons([R('A', 'propose')], bons, [{ montant_ht: -100 }]).regarder.map((x) => [x.titre, x.montant, x.retour]), [['Retour n° A', -100, true]]);
    assert.equal(rangerBons([R('A', 'propose')], [], [], { avoir: true }).regarder[0].titre, 'Retour A');
    assert.equal(rangerBons([R('A', 'lie')], bons, []).valides.length, 1);
  });
  test('BL-L2c le même numéro en livraison puis en retour : un seul bloc « AV » suffit, quel que soit l’ordre des blocs', () => {
    const BL = { numero: 'A', type: 'BL', premiere_ligne: 1, derniere_ligne: 1 };
    const AV = { numero: 'A', type: 'AV', premiere_ligne: 2, derniere_ligne: 2 };
    for (const bons of [[BL, AV], [AV, BL]]) {
      const g = rangerBons([R('A', 'propose')], bons, [{ montant_ht: 300 }, { montant_ht: -100 }]);
      assert.equal(g.valider.length, 0);
      assert.deepEqual(g.regarder.map((x) => [x.titre, x.montant, x.retour]), [['Retour n° A', 200, true]]);
    }
  });
  test('BL-L2d type inconnu (bon non retrouvé dans la lecture, ou bloc sans type) : à regarder, jamais dans la validation de groupe', () => {
    for (const bons of [[], [{ numero: 'A', premiere_ligne: 1, derniere_ligne: 1 }]]) {
      const g = rangerBons([R('A', 'propose')], bons, [{ montant_ht: 100 }]);
      assert.equal(g.valider.length, 0);
      assert.deepEqual(g.regarder.map((x) => [x.titre, x.retour, x.inconnu]), [['BL A', false, true]]);
    }
  });
  test('BL-L3 le bouton : arrondi en dessous, 100 seulement si tout est reçu, pas de coche s’il reste un bon à regarder, et la raison de la base sans bon', () => {
    const vide = { regarder: [], valider: [], attendus: [], valides: [] };
    assert.equal(etatDuBouton({ cites: 36, recus: '20' }, vide).pct, 55);
    assert.deepEqual(etatDuBouton({ cites: 300, recus: 299 }, vide), { pct: 99, complet: false, raison: null });
    assert.equal(etatDuBouton({ cites: 3, recus: 3 }, vide).complet, true);
    assert.equal(etatDuBouton({ cites: 3, recus: 3 }, { ...vide, regarder: [1] }).complet, false);
    assert.equal(etatDuBouton({ cites: 0, recus: 0, raison_texte: 'Raison de la base.' }, vide).raison, 'Raison de la base.');
    assert.equal(etatDuBouton(null, vide).raison, MOTS_BL.hors);
  });
  test('BL-L4 les phrases : « Reste », le bouton de groupe, le détail', () => {
    const g = (regarder, valider, attendus) => ({ regarder: Array(regarder), valider: Array(valider), attendus: Array(attendus), valides: [] });
    assert.equal(phraseResteBons(g(2, 9, 5)), 'Reste : 11 bons à valider ou à regarder · 5 pas reçus');
    assert.equal(phraseResteBons(g(0, 1, 1)), 'Reste : 1 bon à valider ou à regarder · 1 pas reçu');
    assert.equal(phraseResteBons(g(0, 0, 5)), 'Reste : 5 bons pas reçus');
    assert.equal(phraseResteBons(g(0, 0, 0)), null);
    assert.equal(phraseValiderTous(9), 'Valider les 9 retrouvés');
    assert.equal(detailDuBon({ rangee: R('1', 'cite_sans_recu', { geste_vu: 'refuse', numero_bl: '77' }), nbLignes: 3 }), '3 lignes de la facture · Refusé : BL 77');
    assert.equal(detailDuBon({ rangee: R('1', 'propose', { date_bon: '2026-11-12' }), nbLignes: 2 }), '2 lignes · BL reçu, daté du 12/11/2026 · même numéro, même fournisseur');
  });
  test('BL-L5 les corps des gestes : l’ordre vu (même rendu en texte), le numéro affiché, « force » seulement sur demande', () => {
    assert.deepEqual(corpsValider('f1', R('1', 'propose')), { facture_id: 'f1', bon_numero: '1', bl_recu_id: 'bl-1', numero_bl_vu: '1' });
    assert.deepEqual(corpsValider('f1', R('1', 'propose', { ordre_vu: '12' }), true), { facture_id: 'f1', bon_numero: '1', bl_recu_id: 'bl-1', ordre_vu: 12, numero_bl_vu: '1', force: true });
    assert.deepEqual(corpsPaire('f1', R('1', 'lie', { ordre_vu: 5 })), { facture_id: 'f1', bon_numero: '1', bl_recu_id: 'bl-1', ordre_vu: 5 });
    assert.deepEqual(corpsCorriger({ bl_recu_id: 'z', ordre_vu: 3 }, '99'), { bl_recu_id: 'z', numero: '99', ordre_vu: 3 });
  });
  test('BL-L6 BL sans facture : même fournisseur d’abord, puis le plus récent ; un PDF s’affiche, une photo se télécharge ; l’étape est retenue dans l’onglet', () => {
    const l = [{ bl_recu_id: 'a', fournisseur_bl: 'Autre', recu_le: '2026-12-09' }, { bl_recu_id: 'b', fournisseur_bl: 'FOURNISSEUR  A', recu_le: '2026-12-01' }, { bl_recu_id: 'c', fournisseur_bl: 'Fournisseur A', recu_le: '2026-12-02' }];
    assert.deepEqual(trierSansFacture(l, ['Fournisseur A', null]).map((x) => x.bl_recu_id), ['c', 'b', 'a']);
    assert.equal(blAffichable({ type_mime: 'application/pdf' }), true);
    assert.equal(blAffichable({ type_mime: 'image/jpeg', nom_fichier: 'x.pdf' }), false);
    assert.equal(blAffichable({ nom_fichier: 'x.PDF' }), true);
    assert.ok(ETAPES_FACTURE.includes('bons'));
  });
  test('BL-L7 lectures : base sans les vues = absente, sans erreur ; une panne reste une erreur ; les gestes passent par les portes existantes', async () => {
    const donnees = (lire) => creerDonneesBl({ client: { lire }, actions: { appelerActionMetier: async (nom, corps) => [nom, corps] } });
    assert.equal((await donnees(async () => { throw Object.assign(new Error('x'), { code: 'relation_inconnue', statut: 404 }); }).lireBons('f1')).absente, true);
    await assert.rejects(donnees(async () => { throw new Error('panne'); }).lireBons('f1'), /panne/);
    await assert.rejects(donnees(async () => ({ tronque: true, lignes: [] })).lireBons('f1'), /coupée/);
    const d = donnees(async () => ({ lignes: [] }));
    assert.deepEqual(await d.lireBons('f1'), { absente: false, compte: null, rangees: [] });
    assert.deepEqual([(await d.valider(1))[0], (await d.refuser(1))[0], (await d.reprendre(1))[0], (await d.defaire(1))[0], (await d.corrigerNumero(1))[0]], ['valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl']);
  });
});

describe('Bons de livraison, lot 2 : « facturé deux fois ? » dans les Contrôles', () => {
  const F = { id: 'f1', statut: 'a_valider', numero: 'F-1', numero_normalise: 'F-1', montant_ttc: 120, date_facture: '2026-12-01', extraction: { numero: 'F-1' }, extraction_erreur: null };
  const bon = (n, autre = 'f2', numero = 'F-2') => ({ facture_id: 'f1', bon_numero: n, bl_recu_id: `bl-${n}`, autre_facture_id: autre, autre_facture_numero: numero });
  const points = (bonsAilleurs, plus = {}) => controlerFacture(F, [], [], IDENT, { bonsAilleurs, ...plus });
  const point = (...a) => points(...a).find((c) => c.id === 'bons_deja_factures');
  test('BL2-C1 un bon aussi sur une autre facture : orange, la phrase le dit ; aucun bon, ou base sans 179 : pas de ligne ; lecture en panne : contrôle non fait', () => {
    const c = point([bon('1001')]);
    assert.deepEqual([c.etat, c.titre, c.phrase, c.autreFactureId], ['alerte', 'Bons de livraison', '1 bon déjà sur une autre facture, facturé deux fois ? BL 1001, aussi sur la facture F-2', 'f2']);
    assert.equal(point([]), undefined);
    assert.equal(point(undefined), undefined);
    assert.deepEqual([point(null).etat, point(null).nonFait], ['indisponible', 'panne']);
    assert.match(point([bon('1002', 'f3', null), bon('1001')]).phrase, /^2 bons déjà sur une autre facture, facturés deux fois \? BL 1001, .* ; BL 1002, aussi sur une autre facture$/);
  });
  test('BL2-C2 acquitté avec l’explication : vert ; un bon de plus rallume le point, même au-delà des 5 affichés ; l’ordre de lecture ne change rien', () => {
    const acquit = (c) => ({ facture_id: 'f1', controle: c.id, ...constatDe(c), autre_facture_id: constatDe(c).autre_facture_id, raison: 'Avoir reçu', cree_le: '2026-12-23T09:00:00Z', cree_par: 'a@exemple.test', par_ou: 'ecran' });
    assert.ok(CONTROLES_ACQUITTABLES.includes('bons_deja_factures') && EXPLICATION_OBLIGATOIRE.includes('bons_deja_factures'));
    const six = ['1', '2', '3', '4', '5', '6'].map((n) => bon(`100${n}`));
    for (const l of [[bon('1001')], six]) {
      const c = point(l);
      assert.ok(acquittable(c));
      const vert = point([...l].reverse(), { pointsAcquittes: [acquit(c)] });
      assert.deepEqual([vert.etat, vert.acquitte?.raison], ['ok', 'Avoir reçu']);
      assert.equal(point([...l, bon('1009')], { pointsAcquittes: [acquit(c)] }).etat, 'alerte');
    }
    assert.match(point(six).phrase, / ; et 1 autre$/);
    assert.equal(point([...six.slice(0, 5), bon('1007')], { pointsAcquittes: [acquit(point(six))] }).etat, 'alerte', 'le 6e bon a changé : même phrase, autre constat');
  });
  test('BL2-C4 la lecture : absente = undefined, panne ou coupée = null, Supabase = aucune requête', async () => {
    const lire = (f) => lireBonsAilleurs({ lire: f }, 'f1');
    assert.equal(await lire(async () => { throw Object.assign(new Error('x'), { statut: 404, codeServeur: 'relation_inconnue' }); }), undefined);
    assert.equal(await lire(async () => { throw new Error('panne'); }), null);
    assert.equal(await lire(async () => ({ lignes: [], tronque: true })), null);
    assert.deepEqual(await lire(async (t, o) => { assert.deepEqual([t, o.filtres], ['v_bons_deja_factures', [['facture_id', 'eq', 'f1']]]); return { lignes: [bon('1')], tronque: false }; }), [bon('1')]);
    assert.equal(await lireBonsAilleurs({ estSupabase: () => true, lire: () => assert.fail('aucune requête') }), undefined);
  });
});

describe('Bons de livraison, lot 2 : le type du scan', () => {
  const BONS = (type) => [{ numero: 'A', type, premiere_ligne: 1, derniere_ligne: 1 }];
  const ranger = (cite, scan) => rangerBons([R('A', 'propose', { type_bl: scan })], BONS(cite), [{ montant_ht: 100 }]);
  test('BL2-T1 seule une livraison citée, avec un scan qui n’est pas un retour, se valide en groupe ; sinon « à regarder », avec la phrase', () => {
    for (const scan of ['livraison', null, undefined]) assert.equal(ranger('BL', scan).valider.length, 1, String(scan));
    for (const [cite, scan, phrase] of [['BL', 'retour', MOTS_BL.livraisonScanRetour], ['AV', 'livraison', MOTS_BL.retourScanLivraison], ['AV', 'retour', MOTS_BL.retourOk], ['AV', null, MOTS_BL.retour], [undefined, 'livraison', MOTS_BL.typeInconnu]]) {
      const g = ranger(cite, scan);
      assert.equal(g.valider.length, 0, `${cite}/${scan}`);
      assert.equal(g.regarder[0].avis, phrase, `${cite}/${scan}`);
    }
    assert.match(detailDuBon(ranger('AV', 'retour').regarder[0]), /bon de retour reçu/);
  });
  test('BL2-T2 un bon validé « déjà facturé » revient avec les validés une fois expliqué ; un autre doute le garde à regarder', () => {
    const r = R('A', 'lie', { alerte: 'deja_lie' });
    assert.equal(rangerBons([r], BONS('BL'), []).regarder.length, 1);
    assert.equal(rangerBons([r], BONS('BL'), [], { explique: true }).valides.length, 1);
    assert.equal(rangerBons([{ ...r, raison: 'numero_change' }], BONS('BL'), [], { explique: true }).regarder.length, 1);
    assert.equal(rangerBons([{ ...r, sens: 'propose' }], BONS('BL'), [], { explique: true }).regarder.length, 1);
  });
  test('BL2-T3 le type est lu à part, par paquets de 80 ; base sans 179 ou en panne : les bons s’affichent, type inconnu', async () => {
    const rangees = Array.from({ length: 81 }, (_, i) => R(String(i), 'propose'));
    const lots = [];
    const donnees = (types) => creerDonneesBl({ client: { lire: async (t, o) => (t === 'v_bl_types' ? types(o) : { lignes: t === 'v_bl_rapprochement' ? rangees : [] }) }, actions: null });
    const lu = await donnees((o) => { const ids = o.filtres[0][2]; lots.push(ids.length); return { lignes: ids.map((id) => ({ bl_recu_id: id, type_bon: 'retour' })) }; }).lireBons('f1');
    assert.deepEqual([lots, lu.rangees.length, new Set(lu.rangees.map((r) => r.type_bl)).size, lu.rangees[80].type_bl], [[80, 1], 81, 1, 'retour']);
    for (const e of [{ code: 'relation_inconnue', statut: 404 }, { code: 'panne' }]) assert.equal((await donnees(() => { throw Object.assign(new Error('x'), e); }).lireBons('f1')).rangees[0].type_bl, null);
  });
});
