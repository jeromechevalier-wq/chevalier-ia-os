// Courrier, classement automatique (071) : le câblage et les textes de l'écran. Le parcours réel (porte, base, cadenas) est dans outils/base/tester-porte.mjs, section C8.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAFOND_AUTO_PAR_JOUR } from '../functions/src/base/courrier-regles.js';
import { monterService } from './faux-courrier.js';
import { pieceDeLigne, lignesDetail, texteCorrigerBloque, TEXTES } from '../js/modules/courrier/logique.js';

const etiquettes = [{ code: 'facture', libelle: 'Facture', module: 'achats', rang: 1 }];
const ligne = (autre) => ({ piece_id: 'p', proposition: 'facture', proposition_regle_numero: 3, tri_id: 't', tri_etiquette: 'facture', tri_juste: true, tri_le: '2026-12-08T09:00:00Z',
  rangement_cible_module: 'achats', rangement_texte_court: 'Rangé dans Factures', a_valider: false, ...autre });

describe('Courrier : classement automatique, écran et câblage', () => {
  test('le plafond par défaut est de 100 classements par jour', () => assert.equal(PLAFOND_AUTO_PAR_JOUR, 100));
  test('4 un tri de robot:courrier : « classé automatiquement », le détail dit la règle et qu\'il ne compte pas ; « Corriger » reste grisé avec sa mention', () => {
    const p = pieceDeLigne(ligne({ tri_par: 'robot:courrier' }), etiquettes);
    assert.equal(p.automatique, true);
    assert.equal(TEXTES.classeAuto, 'classé automatiquement');
    const detail = lignesDetail(p, etiquettes).filter((x) => typeof x === 'string').join(' | ');
    assert.match(detail, /automatiquement par la règle n° 3/);
    assert.match(detail, /ne compte pas dans le bilan/);
    assert.doesNotMatch(detail, /robot:courrier|Conforme/);
    assert.equal(texteCorrigerBloque(p), TEXTES.corrigerAchatsFacture);
  });
  test('A une pièce sans tri d\'un expéditeur pas encore autorisé : la raison est dite ; triée, elle ne l\'est plus', () => {
    const p = pieceDeLigne(ligne({ tri_id: null, tri_etiquette: null, a_valider: true, expediteur_inconnu: true }), etiquettes);
    assert.equal(p.expediteurInconnu, true);
    assert.match(lignesDetail(p, etiquettes).filter((x) => typeof x === 'string').join(' | '), /expéditeur pas encore autorisé/);
    assert.equal(pieceDeLigne(ligne({ expediteur_inconnu: true }), etiquettes).expediteurInconnu, false);
  });
  test('4 bis un tri d\'une personne, ou un rangement en échec, n\'est pas dit « classé automatiquement »', () => {
    assert.equal(pieceDeLigne(ligne({ tri_par: 'lea@exemple.test' }), etiquettes).automatique, false);
    assert.equal(pieceDeLigne(ligne({ tri_par: 'robot:courrier', rangement_erreur: 'x', a_valider: true }), etiquettes).automatique, false);
  });
  test('3 sans la migration 071, `trierSeul` ne classe rien ; la voie courrier_auto n\'ouvre pas les actions', async () => {
    const requetes = [];
    const m = monterService({ base: { ouvrir: async () => ({ async interroger(sql) { requetes.push(sql); return { rows: sql.includes('courrier_tri_automatique') ? [{ ok: false }] : [] }; }, liberer() {} }) } });
    assert.equal(await m.service.trierSeul({ espace: 'espace-a' }, { piece_id: 'p', etiquette: 'facture', regle_id: 'r' }, []), null);
    assert.ok(!requetes.some((s) => /insert/.test(s)));
    await assert.rejects(m.service.executer({ voie: 'courrier_auto', email: 'lea@exemple.test' }, { action: 'courrier_exporter' }), (e) => e.code === 'voie_refusee');
  });
});
