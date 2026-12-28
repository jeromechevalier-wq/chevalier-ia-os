// La case « Tâche » de la fiche d'une facture : la logique pure (ce que la case montre, quand elle est grisée, ce qui est « terminé »). Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { etatTache, griseTache, tacheFinie, rangerTaches, clesDesTaches, tachesCherchees } from '../js/modules/achatsfactures/taches-logique.js';

const POSE = { reponse: 'tache', tache_ref: 't1', tache_nom: 'Pose', tache_chantier_id: 'A', ordre: 3, cree_par: 'lea@exemple.test' };

describe('245 la case Tâche, logique', () => {
  test('245.L1 ce que la case montre : son choix, sinon celui du dessus, seulement sur le même chantier', () => {
    const facture = etatTache(POSE, null, 'A');
    assert.deepEqual([facture.style, facture.ref, facture.nom], ['ici', 't1', 'Pose']);
    assert.deepEqual([etatTache(undefined, facture, 'A').style, etatTache(undefined, facture, 'A').ref], ['dessus', 't1']);
    assert.equal(etatTache({ reponse: 'comme_au_dessus' }, facture, 'A').ref, 't1');
    assert.equal(etatTache(undefined, facture, 'B').ref, null, 'un autre chantier ne reprend pas la tâche');
    assert.equal(etatTache(POSE, null, 'B').ref, null, 'une tâche d’un ancien chantier ne se montre pas');
    assert.deepEqual([etatTache({ reponse: 'sans_tache' }, facture, 'A').style, etatTache({ reponse: 'sans_tache' }, facture, 'A').ref], ['ici', null]);
    assert.equal(etatTache({ reponse: 'a_choisir' }, null, 'A').style, 'libre');
    assert.equal(etatTache(undefined, null, 'A').style, 'libre');
  });

  test('245.L2 pas de case (« Aucun chantier », ligne partagée) ; grisée avec sa raison sinon', () => {
    const t = rangerTaches({ taches: [{ chantier_id: 'A', tache_ref: 't1', nom: 'Pose', statut_origine: 'En cours' }], sansLien: [{ cote: 'ici', chantier_id: 'S' }] });
    const g = (reponse, chantier_id, plus) => griseTache({ reponse, chantier_id }, t, plus);
    assert.equal(g('aucun'), 'sans_case');
    assert.equal(g('partage'), 'sans_case');
    assert.equal(g('stock'), 'stock');
    assert.equal(g('a_choisir'), 'choisir');
    assert.equal(g('chantier', 'A', { aValider: true }), 'choisir');
    assert.equal(g('chantier', 'S'), 'pas_relie');
    assert.equal(g('chantier', 'B'), 'aucune');
    assert.equal(g('chantier', 'B', { retiree: true }), null, 'une tâche retirée reste affichée');
    assert.equal(g('chantier', 'A'), null);
  });

  test('245.L3 « terminée » selon le statut reçu, jamais sur une négation', () => {
    for (const s of ['Terminé', 'terminée', 'Finie', 'Done', 'Clôturée', 'Achevé']) assert.equal(tacheFinie(s), true, s);
    for (const s of ['En cours', 'À faire', 'Non terminée', 'Pas fini', 'Incomplet', 'Définir', '', null]) assert.equal(tacheFinie(s), false, String(s));
  });

  test('245.L4 la recherche ignore accents et majuscules ; les tâches sont rangées par nom', () => {
    const t = rangerTaches({ taches: [{ chantier_id: 'A', tache_ref: 'b', nom: 'Électricité' }, { chantier_id: 'A', tache_ref: 'a', nom: 'Cloisons' }, { chantier_id: 'A', tache_ref: 'c', nom: '' }] });
    assert.deepEqual(t.parChantier.get('A').map((x) => x.nom), ['c', 'Cloisons', 'Électricité']);
    assert.deepEqual(tachesCherchees(t.parChantier.get('A'), 'elec').map((x) => x.ref), ['b']);
    assert.deepEqual(clesDesTaches([{ chantier_id: 'B' }, { chantier_id: null }, { chantier_id: 'A' }, { chantier_id: 'B' }]), ['A', 'B']);
  });
});
