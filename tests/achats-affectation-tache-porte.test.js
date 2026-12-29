// La porte « affecter_tache » (migration 245). La base fait foi (outils/base/tests/245_tache_facture.sql) ; ici : la forme contrôlée AVANT la base, l'écran seulement,
// la réponse en liste blanche, la base sans 245, la vue ouverte à l'écran seulement et les phrases des refus.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, REFUS_TACHE } from '../functions/src/base/achats-base.js';

const F = '00000000-0000-4000-8000-000000000001';
const L1 = '00000000-0000-4000-8000-0000000000b1';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const ARGS = ['p_facture_id', 'p_niveau', 'p_bon_numero', 'p_ligne_id', 'p_ligne_position', 'p_reponse', 'p_tache_ref', 'p_ordre_vu', 'p_qui', 'p_qui_id'];
const TYPES = ['uuid', 'text', 'text', 'uuid', 'integer', 'text', 'text', 'bigint', 'text', 'uuid'];
const FONC = [{ nom: 'affecter_tache', ensemble: false, composite: false, vide: false, noms: ARGS, modes: [], types: TYPES }];

function base({ installe = true, refus = null, rendu = { resultat: 'ecrit', ordre: '7', reponse: 'tache', secret: 'x' } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONC };
        if (sql.includes('to_regprocedure')) return { rows: [{ ok: installe }] };
        if (sql.includes('"affecter_tache"')) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => j.sql.includes('"affecter_tache"')) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const DEMANDE = { action: 'affecter_tache', facture_id: F, niveau: 'ligne', ligne_id: L1, ligne_position: 2, reponse: 'tache', tache_ref: 't-100', ordre_vu: 4 };

describe('245 la porte affecter_tache', () => {
  test('245.N1 action déclarée, fermée à n8n ; la vue est ouverte à l’écran et à l’assistant (L5-B), jamais à n8n', () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('affecter_tache'));
    assert.ok(RPC_INTERDITES_N8N.includes('affecter_tache'));
    assert.ok(LECTURES_NAVIGATEUR.includes('v_affectation_taches'));
    assert.ok(LECTURES_ASSISTANT.includes('v_affectation_taches'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('v_affectation_taches'));
  });

  test('245.N2 une personne : n8n est refusé avant d’ouvrir la base ; l’assistant d’une personne passe (L5-B)', async () => {
    const b = base();
    const e = await refus(service(b).executer({ voie: 'n8n' }, DEMANDE));
    assert.equal(e?.statut, 403);
    assert.equal(b.ouvertures.n, 0);
    const b2 = base();
    assert.equal((await service(b2).executer({ voie: 'assistant', email: 'lea@exemple.fr' }, DEMANDE)).resultat, 'ecrit');
    assert.equal(b2.appels().length, 1);
  });

  test('245.N3 une demande mal formée : 400, base jamais ouverte', async () => {
    const mauvaises = [{ ...DEMANDE, niveau: 'page' }, { ...DEMANDE, reponse: 'chantier' }, { ...DEMANDE, facture_id: 'x' }, { ...DEMANDE, ordre_vu: 0 }, { ...DEMANDE, question: 'tache' }, { ...DEMANDE, p_qui: 'x@exemple.fr' }];
    for (const corps of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('245.N4 un appel juste : arguments nommés, personne ajoutée par le serveur, réponse en liste blanche', async () => {
    const b = base();
    const r = await service(b).executer(ECRAN, DEMANDE);
    assert.deepEqual(r, { ok: true, resultat: 'ecrit', ordre: 7, reponse: 'tache' });
    assert.equal(b.appels().length, 1);
    assert.deepEqual(b.appels()[0].valeurs, [F, 'ligne', null, L1, 2, 'tache', 't-100', 4, 'lea@exemple.fr']);
  });

  test('245.N5 base sans la migration 245 : « pas encore installée » (503), la fonction n’est pas appelée', async () => {
    const b = base({ installe: false });
    const e = await refus(service(b).executer(ECRAN, DEMANDE));
    assert.equal(e?.statut, 503);
    assert.equal(b.appels().length, 0);
  });

  test('245.N6 chaque refus de la base a sa phrase en français ; le texte interne de pg ne sort jamais', async () => {
    for (const code of ['tache_autre_chantier', 'tache_sans_chantier', 'tache_hors_mode_relie', 'a_change', 'bon_inconnu', 'ligne_inconnue', 'facture_refusee', 'facture_archivee', 'reponse_interdite', 'voie_refusee', 'personne_obligatoire']) {
      const [statut, phrase] = REFUS_TACHE[code];
      const e = await refus(service(base({ refus: code })).executer(ECRAN, DEMANDE));
      assert.deepEqual([e?.statut, e?.message], [statut, phrase], code);
      assert.ok(!/texte interne/.test(e.message));
    }
  });
});
