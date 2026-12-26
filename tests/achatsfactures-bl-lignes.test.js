// Rapprochement des BL, PR 2 (26/12/2026) : la logique de la liste « BL » par ligne, et la colonne « BL » de la liste des factures. Données inventées, exemples à 100 €.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sommesBl, lignesBl, lignesDuBonEntier, bonsSansBl, choixDeBons, rangerBons, etatDuBouton, phraseResteBons } from '../js/modules/achatsfactures/bl-logique.js';
import { poserAvancement, nombreAvancement, estEnCours, ETATS_AVANCEMENT } from '../js/modules/achatsfactures/logique.js';

const E = (p, numero, plus = {}) => ({ facture_id: 'f', rangee: 'ligne', ligne_id: `l${p}`, position: p, montant_ht: 100, bon_lu: numero, numero, choix: null, ordre_vu: null, fait: false, ...plus });
const R = (numero, sens, plus = {}) => ({ facture_id: 'f', bon_numero: numero, bon_cite: true, sens, ...plus });

describe('BL par ligne', () => {
  test('2.3 le rond, la colonne, le filtre et l’export lisent le même pourcentage', () => {
    const endroits = [E(1, '1', { fait: true }), E(2, '1'), E(3, null, { fait: true }), E(4, '2'), E(5, '2'), E(6, '2')];
    const rond = etatDuBouton({ cites: 2, recus: 0 }, { regarder: [] }, endroits);
    assert.equal(rond.pct, 33);
    const [f] = poserAvancement([{ id: 'f' }], [{ facture_id: 'f' }], { bl: [{ facture_id: 'f', morceaux: 6, reste: 4, montants: 6, total_ht: '600.00', fait_ht: '200.00' }] });
    assert.equal(f.avancement.bl.pct, rond.pct);
    assert.equal(nombreAvancement(f, 'bl'), 33);
  });
  test('2.3 archivée ou de test : pas de nombre, comme le rond ; panne : « – » ; base sans 222 : comme avant ; « BL » ne change pas le chiffre « en cours »', () => {
    const bl = [{ facture_id: 'f', morceaux: 1, reste: 1, montants: 1, total_ht: 100, fait_ht: 0 }];
    const av = [{ facture_id: 'f', rangees: 1, chantiers_reste: 0, chantiers_montants: 1, chantiers_total_ht: 100, chantiers_fait_ht: 100, lignes: 1, categories_morceaux: 1, categories_reste: 0, categories_montants: 1, categories_total_ht: 100, categories_fait_ht: 100 }];
    const poser = (f, x) => poserAvancement([{ id: 'f', ...f }], av, { bl: x })[0];
    assert.equal(poser({ test: true }, bl).avancement.bl.raison, 'hors_bl');
    assert.equal(poser({ archivee_le: '2026-12-01' }, bl).avancement.bl.pct, null);
    assert.equal(poser({}, ETATS_AVANCEMENT.panne).avancement.bl.raison, 'panne');
    assert.equal(poser({}, null).avancement.bl.raison, 'bons');
    assert.equal(poser({}, bl).avancement.bl.pct, 0);
    assert.equal(estEnCours(poser({}, bl)), false);
  });
  test('rond : 99 au plus tant qu’il reste ; coche seulement à 100 % sans rien à regarder ; facture hors suivi : « – »', () => {
    const tout = [E(1, '1', { fait: true })];
    assert.deepEqual(etatDuBouton({}, { regarder: [] }, tout), { pct: 100, complet: true, raison: null });
    assert.equal(etatDuBouton({}, { regarder: [1] }, tout).complet, false);
    assert.equal(sommesBl([E(1, '1', { fait: true, montant_ht: 999 }), E(2, '1', { montant_ht: 1 })]).pct, 99);
    assert.equal(etatDuBouton(null, { regarder: [] }, tout).pct, null);
    assert.equal(etatDuBouton({}, { regarder: [] }, [E(1, null, { montant_ht: null })]).pct, null);
  });
  test('2.6 les lignes : ordre de la facture, désignation, état écrit sous le montant', () => {
    const l = lignesBl([E(3, '3'), E(1, '1'), E(2, '2'), E(4, '1', { fait: true }), { rangee: 'reste', ligne_id: null, position: null, montant_ht: 5, numero: null }],
      [R('1', 'propose'), R('2', 'cite_sans_recu', { raison: 'pas_encore_recu' }), R('3', 'cite_sans_recu', { raison: 'fournisseur_different', bl_recu_id: 'b' })], [{ id: 'l1', designation: 'Sac' }]);
    assert.deepEqual(l.map((x) => x.etat?.texte ?? null), ['à valider', 'pas reçu', 'à regarder', null, null]);
    assert.deepEqual([l[0].titre, l[4].titre], ['Sac', 'Écart avec le total HT']);
  });
  test('2.1 la liste : bons de la facture, puis reçus du même fournisseur, puis fournisseur non lu ; sans numéro ou autre fournisseur : absent', () => {
    const c = choixDeBons({ endroits: [E(1, '2'), E(2, '1')], rangees: [], recus: [
      { numero_bl: '10', fournisseur_bl: 'FOURNISSEUR  A' }, { numero_bl: '11', fournisseur_bl: 'Autre', siren: '100000009' }, { numero_bl: '12' }, { numero_bl: '13', fournisseur_bl: 'Autre' }, { numero_bl: null, fournisseur_bl: 'Fournisseur A' }] },
    { noms: ['Fournisseur A'], sirens: ['100000009'] });
    assert.deepEqual([c.facture, c.meme.map((x) => x.numero), c.nonLu.map((x) => x.numero)], [['1', '2'], ['10', '11'], ['12']]);
  });
  test('bon entier « Pas de BL » : ses lignes, l’ordre vu, et « Défaire » tant que le bon n’est plus dans les groupes', () => {
    const e = [E(1, null, { bon_lu: '7', choix: 'pas_de_bl', ordre_vu: 4 }), E(2, null, { bon_lu: '7', choix: 'pas_de_bl', ordre_vu: 9 }), E(3, '8')];
    assert.deepEqual(lignesDuBonEntier(e, '7'), { nb: 2, ordre: 9 });
    assert.deepEqual(bonsSansBl(e, [R('8', 'propose')]), ['7']);
    assert.deepEqual(bonsSansBl(e, [R('7', 'lie')]), []);
  });
  test('un bon choisi à la main, sans bloc lu : montant et lignes de la vue, « à valider » ; une ligne partie n’est plus comptée', () => {
    const g = rangerBons([R('9', 'propose')], [], [], { endroits: [E(1, '9', { origine: 'choisi' }), E(2, '9', { origine: 'choisi', montant_ht: 50 })] });
    assert.deepEqual(g.valider.map((x) => [x.montant, x.nbLignes]), [[150, 2]]);
    assert.equal(g.regarder.length, 0);
  });
  test('« Reste » ajoute les lignes à choisir', () => {
    const g = { regarder: [], valider: [1], attendus: [] };
    assert.equal(phraseResteBons(g, 2), 'Reste : 1 bon à valider ou à regarder · BL à choisir sur 2 lignes');
    assert.equal(phraseResteBons({ ...g, valider: [] }, 1), 'Reste : BL à choisir sur 1 ligne');
    assert.equal(phraseResteBons({ ...g, valider: [] }, 0), null);
  });
});
