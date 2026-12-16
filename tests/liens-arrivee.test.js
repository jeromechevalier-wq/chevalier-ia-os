// Spec 10, PR 10b (partie E, migration 114) : la PASSE DES LIENS D'ARTICLES de la routine de lecture (functions/src/base/lecture-courrier.js) et l'ouverture des deux vues à l'écran.
// Les règles de la base (fournisseur par le SIREN lu, lignes sans désignation sautées, jamais une facture rejetée, rattrapage éteint, droits) sont vérifiées sur une vraie base :
// outils/base/tests/E_liens_arrivee.sql. Faux PostgreSQL en mémoire, aucun réseau. Données INVENTÉES (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceLecture, LIENS_ARTICLES_PAR_PASSAGE, SQL_LIENS_INSTALLES, SQL_RELIER_EN_ATTENTE } from '../functions/src/base/lecture-courrier.js';

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));

/** Faux `pg` : note tout ; `liens` = ce que rend la passe (nombre, ou une erreur) ; `installe` = la migration 114 est-elle là. */
function fausseBase({ installe = true, liens = 3 } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_LIENS_INSTALLES) return { rows: [{ installe }] };
      if (sql === SQL_RELIER_EN_ATTENTE) { if (liens instanceof Error) throw liens; return { rows: [{ n: liens }] }; }
      if (sql.includes('to_regprocedure')) return { rows: [{ installe: false }] };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, journal };
}
async function routine(base) {
  const journal = [];
  const s = creerServiceLecture({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage: { lire: async () => null }, lireSecret: async () => 'x',
    modele: '', journal: (e) => journal.push(e), maintenant: () => 1_800_000_000_000 });
  const bilan = await s.routine();
  return { bilan, journal };
}

describe('E1 / E9 : la passe des liens d’articles dans la routine de lecture', () => {
  test('E1 la routine appelle la passe de la base, par la voie « routine » (rôle porte, robot:routine), 50 factures au plus, et le dit au journal', async () => {
    const base = fausseBase({ liens: 3 });
    const { journal } = await routine(base);
    const appel = base.journal.find((j) => j.sql === SQL_RELIER_EN_ATTENTE);
    assert.ok(appel, 'la passe est appelée');
    assert.deepEqual(appel.valeurs, [50]);
    assert.equal(LIENS_ARTICLES_PAR_PASSAGE, 50);
    const i = base.journal.indexOf(appel);
    const qui = base.journal.slice(0, i).filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1).valeurs;
    assert.deepEqual([qui[0], qui[1], qui[4]], ['espace-essai', 'robot:routine', 'robot:routine'], 'espace, personne robot:routine, par où robot:routine');
    assert.ok(base.journal.slice(0, i).some((j) => j.sql === 'set local role porte'), 'rôle porte');
    assert.deepEqual(journal.filter((e) => e.action === 'liens_articles').map((e) => [e.statut, e.code, e.nombre]), [['ok', 'lignes_reliees', 3]]);
    assert.match(SQL_RELIER_EN_ATTENTE, /relier_lignes_en_attente\(\$1::integer\)/);
  });
  test('E8 la passe ne fait jamais échouer la routine : base sans 114 → aucun appel ; erreur de la base → rien, la routine continue ; rien relié → pas de ligne de journal', async () => {
    const sans = fausseBase({ installe: false });
    const a = await routine(sans);
    assert.ok(!sans.journal.some((j) => j.sql === SQL_RELIER_EN_ATTENTE), 'sans 114 : pas d’appel');
    assert.equal(a.bilan.motif, 'modele_non_choisi', 'la routine va jusqu’au bout');
    const panne = fausseBase({ liens: Object.assign(new Error('refus'), { code: '42501' }) });
    const b = await routine(panne);
    assert.equal(b.bilan.motif, 'modele_non_choisi', 'une erreur de la passe ne fait pas échouer la routine');
    assert.ok(!b.journal.some((e) => e.action === 'liens_articles'));
    const rien = await routine(fausseBase({ liens: 0 }));
    assert.ok(!rien.journal.some((e) => e.action === 'liens_articles'), 'rien relié : pas de ligne de journal');
  });
});

describe('E10 : ce que l’écran, l’assistant et n8n peuvent lire ou appeler', () => {
  test('E10 v_articles_rejetes_seulement est lisible par l’écran et par l’assistant (lister_articles la lit) ; v_factures_liens_articles est lue par l’écran seulement (PR LF-d) ; n8n ne peut appeler ni la passe ni le rattachement', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_articles_rejetes_seulement'));
    assert.ok(LECTURES_ASSISTANT.includes('v_articles_rejetes_seulement'), 'lister_articles cache ces articles comme l’écran');
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_liens_articles'), 'ouverte avec l’écran qui la lit (PR LF-d : bulle des lignes non reliées)');
    assert.ok(!LECTURES_ASSISTANT.includes('v_factures_liens_articles'));
    for (const f of ['relier_lignes_arrivee', 'relier_lignes_arrivee_si_permis', 'relier_lignes_en_attente', 'essayer_rattrapage_liens_arrivee']) {
      assert.ok(!RPC_PERMISES_N8N.includes(f), f);
    }
    assert.ok(RPC_PERMISES_N8N.includes('remplacer_lignes_facture'), 'n8n écrit encore des lignes (la routine les relie)');
  });
});
