// Le dépôt des comptes par l'assistant (spec du 28/12/2026) : les refus AVANT la base et le catalogue des deux outils. Les règles jouées sur une vraie base (essai, coût 0, mise en
// service, retrait, limites) : outils/base/tester-depot-comptes.mjs.
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { creerServiceDepotComptes, ACTION_DEPOT_COMPTES, LOT_MAX, identifiantDesignation } from '../functions/src/base/suggestions-comptes-depot.js';
import { service as serviceAchats, fausseBase as fausseBaseAchats } from './_achats-essai.js';
import { OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat } from '../functions/src/mcp/outils/achats.js';

const QUI = { voie: 'assistant_claude', email: 'employe@exemple.test', profil: 'complet' };
const REPONSE = { id: 'abcdefabcdef', numero: '900100', surete: 0.9 };
function essai() {
  let ouvertures = 0;
  const s = creerServiceDepotComptes({ lireConfiguration: async () => ({ espace: 'espace-essai' }), ouvrirConnexion: async () => { ouvertures += 1; throw new Error('aucune base attendue'); } });
  return { s, ouvertures: () => ouvertures };
}
const depot = (extra) => ({ action: ACTION_DEPOT_COMPTES, etape: 'deposer', confirmation: 'OUI', reponses: [REPONSE], ...extra });
const code = (c) => (e) => e.code === c;

describe('Dépôt des comptes par l’assistant : ce qui est refusé avant la base', () => {
  test('navigateur, n8n, robots, routine, assistant sans nom, sans e-mail : refusés, lecture comprise', async () => {
    const e = essai();
    for (const voie of ['navigateur', 'n8n', 'robot_lecture', 'routine', 'assistant', undefined]) {
      await assert.rejects(e.s.executer({ ...QUI, voie }, depot()), code('voie_refusee'));
      await assert.rejects(e.s.executer({ ...QUI, voie }, { action: ACTION_DEPOT_COMPTES, etape: 'lire' }), code('voie_refusee'));
    }
    await assert.rejects(e.s.executer({ ...QUI, email: '' }, depot()), code('voie_refusee'));
    assert.equal(e.ouvertures(), 0);
  });
  test('un profil de lecture ne dépose pas ; sans OUI, pas de nouveau dépôt', async () => {
    const e = essai();
    await assert.rejects(e.s.executer({ ...QUI, profil: 'lecture' }, depot()), code('profil_insuffisant'));
    await assert.rejects(e.s.executer(QUI, depot({ confirmation: undefined })), code('confirmation_obligatoire'));
    assert.equal(e.ouvertures(), 0);
  });
  test('demandes mal formées : liste vide ou trop longue, sûreté hors bornes, identifiant ou clé inconnus', async () => {
    const e = essai();
    for (const extra of [{ reponses: [] }, { reponses: undefined }, { reponses: Array(LOT_MAX + 1).fill(REPONSE) }, { reponses: [{ ...REPONSE, surete: 1.1 }] }, { reponses: [{ ...REPONSE, surete: '0.9' }] },
      { reponses: [{ ...REPONSE, id: 'd:sac un' }] }, { reponses: [{ ...REPONSE, designation: 'Sac' }] }, { passe_id: 'x' }, { page: 2 }, { inconnue: 1 }]) {
      await assert.rejects(e.s.executer(QUI, depot(extra)), code('demande_invalide'), JSON.stringify(extra).slice(0, 80));
    }
    await assert.rejects(e.s.executer(QUI, { action: ACTION_DEPOT_COMPTES, etape: 'lire', page: 0 }), code('demande_invalide'));
    assert.equal(e.ouvertures(), 0);
  });
  test('les deux outils : au catalogue, stricts, profils ; l’identifiant est court et stable', () => {
    assert.ok(OUTILS_ACHATS.includes(lire_comptes_a_proposer_achat) && OUTILS_ACHATS.includes(deposer_comptes_proposes_achat));
    assert.deepEqual(lire_comptes_a_proposer_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(deposer_comptes_proposes_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.ok(lire_comptes_a_proposer_achat.stricte && deposer_comptes_proposes_achat.stricte);
    assert.match(identifiantDesignation('d:sac un'), /^[0-9a-f]{12}$/);
    assert.equal(identifiantDesignation('d:sac un'), identifiantDesignation('d:sac un'));
  });
  test('un compte non autorisé dans l’espace ne lit rien et ne dépose rien', async () => {
    const s = serviceAchats(fausseBaseAchats()).s;
    await assert.rejects(s.depotComptes({ email: 'inconnu@exemple.test', voie: 'assistant_claude', profil: 'complet', etape: 'lire' }), code('acces_refuse'));
    await assert.rejects(s.depotComptes({ email: 'inconnu@exemple.test', voie: 'assistant_claude', profil: 'complet', etape: 'deposer', reponses: [REPONSE], confirmation: 'OUI' }), code('acces_refuse'));
  });
});
