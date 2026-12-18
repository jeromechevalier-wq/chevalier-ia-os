// PR C3-1 (15/12/2026) : les notes d'un article interne et le changement de son unité de référence, SERVEUR seulement (la base est la migration 097, pas encore installée).
// Deux actions de la porte des Achats (ajouter_note_article_reference, changer_unite_reference), une lecture par /rpc du navigateur (unite_reference_impact), la table des notes
// lisible par l'écran. Faux `pg` en mémoire : aucune base réelle, aucun réseau. Tout est inventé (adresses en exemple.fr). Chaque nom de test commence par le numéro du critère du brief.
// Le vrai PostgreSQL : outils/base/tests/97_notes_unite_reference.sql et outils/base/tester-porte.mjs (C3-1.9).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS, MESSAGE_UNITE_INCONNUE } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, MESSAGES_NOTES_UNITE, MESSAGES_FICHES,
  MESSAGE_NOTES_PAS_INSTALLE, MESSAGE_UNITE_PAS_INSTALLE, MESSAGE_UNITE_LIEE_VENTE, MESSAGE_PERSONNE, NOTE_ARTICLE_MAX, traduireErreurAchats, BLANCS_BORD_NOTE, rognerNoteArticle,
} from '../functions/src/base/achats-base.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48),
  origines: ['https://site-essai.web.app'],
}));
const REF = '00000000-0000-4000-8000-0000000000a1';
const NOTE = '00000000-0000-4000-8000-0000000000b1';
const FONC = (installe) => [
  ...(installe ? [
    { nom: 'ajouter_note_article_reference', ensemble: false, composite: false, vide: false, noms: ['p_article_reference_id', 'p_texte', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
    { nom: 'changer_unite_reference', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_unite', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  ] : []),
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
];
/** Faux pg : `installe` = la base a 097 ; `refus` = un code P0001 levé par la fonction. */
function base({ installe = true, refus = null } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONC(installe) };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (/"(ajouter_note_article_reference|changer_unite_reference)"/.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: sql.includes('ajouter_note') ? NOTE : null }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => /"(ajouter_note_article_reference|changer_unite_reference)"/.test(j.sql)) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const note = (texte) => ({ action: 'ajouter_note_article_reference', article_reference_id: REF, texte });
const unite = (u) => ({ action: 'changer_unite_reference', id: REF, unite_reference: u });

describe('C3-1.7 la sorte « note_article » et les arguments', () => {
  test('C3-1.7 1, 2 000 et un retour à la ligne passent ; 0, 2 001, un caractère de contrôle (\\u0007, \\u0000) et un non-texte sont refusés AVANT la base', async () => {
    for (const texte of ['x', 'x'.repeat(NOTE_ARTICLE_MAX), 'Ligne 1\nLigne 2', 'Ligne 1\r\nLigne 2\tsuite', `  ${'x'.repeat(NOTE_ARTICLE_MAX)}  `]) {
      const b = base();
      const r = await service(b).executer(ECRAN, note(texte));
      assert.deepEqual(r, { ok: true, note_id: NOTE }, JSON.stringify(texte).slice(0, 40));
      assert.equal(b.appels()[0].valeurs[1], texte, 'le texte part tel quel : la base retire les blancs du bord et garde les retours à la ligne');
    }
    for (const texte of ['', '   \n ', 'x'.repeat(NOTE_ARTICLE_MAX + 1), 'a\u0007b', 'a\u0000b', 'a\u001bb', 42, null, undefined, ['x']]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, note(texte)));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(texte));
      assert.equal(b.ouvertures.n, 0, 'base jamais ouverte');
    }
    assert.equal(NOTE_ARTICLE_MAX, 2000);
  });
  test('C3-1.7 bords d’une note : la MÊME liste que la base (espaces insécables compris) ; seuls des blancs du bord → refus ; le milieu gardé', async () => {
    assert.equal(BLANCS_BORD_NOTE, ' \t\r\n\u00a0\u202f');
    const sql = lire('outils/base/migrations/097_notes_unite_reference.sql');
    assert.equal((sql.match(/btrim\([^;]*?, E' \\t\\r\\n\\u00a0\\u202f'\)/g) || []).length, 2, 'la base rogne avec la même liste (contrainte et fonction)');
    assert.equal(rognerNoteArticle('\u00a0 \u202fNote\u00a0insécable\u202f\n\u00a0'), 'Note\u00a0insécable');
    for (const texte of ['\u00a0', '\u202f \n\u00a0']) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, note(texte)));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(texte));
    }
    const b = base();
    assert.equal((await service(b).executer(ECRAN, note(`\u00a0${'x'.repeat(NOTE_ARTICLE_MAX)}\u202f`))).ok, true, '2 000 caractères + insécables au bord : accepté (comme la base)');
  });
  test('C3-1.7 arguments : uuid exigés, unité texte de 1 à 200 caractères, aucune clé de plus (ni p_qui) ; 400 avant la base', async () => {
    for (const corps of [{ ...note('Note'), article_reference_id: 'pas-un-uuid' }, { action: 'ajouter_note_article_reference', texte: 'Note' }, { ...note('Note'), p_qui: 'x@exemple.fr' },
      { ...unite('m2'), id: 'x' }, unite(''), unite('x'.repeat(201)), unite(3), { ...unite('m2'), coefficient: 1 }, { action: 'changer_unite_reference', id: REF }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });
  test('C3-1.7 l’appel à la base : arguments nommés, la personne est l’adresse VÉRIFIÉE (minuscules), jamais celle de la demande', async () => {
    const b = base();
    await service(b).executer(ECRAN, note('Note'));
    const [a] = b.appels();
    assert.match(a.sql, /^select public\."ajouter_note_article_reference"\("p_article_reference_id" => \$1::uuid, "p_texte" => \$2::text, "p_qui" => \$3::text\) as valeur$/);
    assert.deepEqual(a.valeurs, [REF, 'Note', 'lea@exemple.fr']);
    const b2 = base();
    assert.deepEqual(await service(b2).executer(ECRAN, unite(' M2 ')), { ok: true });
    assert.match(b2.appels()[0].sql, /"changer_unite_reference"\("p_id" => \$1::uuid, "p_unite" => \$2::text, "p_qui" => \$3::text\)/);
    assert.deepEqual(b2.appels()[0].valeurs, [REF, ' M2 ', 'lea@exemple.fr']);
  });
  test('C3-1.7 une personne seulement : n8n refusé avant la base ; un assistant (compte autorisé) passe', async () => {
    for (const corps of [note('Note'), unite('m2')]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, corps));
      assert.deepEqual([e.statut, e.code, e.message], [403, 'personne_obligatoire', MESSAGE_PERSONNE]);
      assert.equal(b.ouvertures.n, 0);
      const b2 = base();
      assert.equal((await service(b2).executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, corps)).ok, true);
    }
  });
});

describe('C3-1.7 les refus de la base, traduits (textes exacts)', () => {
  const cas = [
    ['ajouter_note_article_reference', 'note_vide', 400, 'La note est vide.'],
    ['ajouter_note_article_reference', 'note_trop_longue', 400, 'La note est trop longue (2 000 caractères au plus).'],
    ['ajouter_note_article_reference', 'note_invalide', 400, 'La note contient un caractère non permis.'],
    ['ajouter_note_article_reference', 'reference_introuvable', 404, 'Article de référence introuvable.'],
    ['ajouter_note_article_reference', 'qui_obligatoire', 403, MESSAGE_PERSONNE],
    ['changer_unite_reference', 'unite_inconnue', 400, 'Unité inconnue : choisis-la dans la liste.'],
    ['changer_unite_reference', 'unite_liee_vente', 409, 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.'],
    ['changer_unite_reference', 'reference_introuvable', 404, 'Article de référence introuvable.'],
    ['changer_unite_reference', 'qui_obligatoire', 403, MESSAGE_PERSONNE],
  ];
  for (const [action, detail, statut, message] of cas) {
    test(`C3-1.7 ${action} : ${detail} → ${statut} « ${message} »`, async () => {
      const b = base({ refus: detail });
      const corps = action === 'ajouter_note_article_reference' ? note('Note') : unite('m2');
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e.statut, e.code, e.message], [statut, detail, message]);
    });
  }
  test('C3-1.7 « Unité inconnue » : la même phrase que C2 (constante importée) ; reference_introuvable : le message existant des fiches', () => {
    assert.equal(MESSAGES_NOTES_UNITE.unite_inconnue[1], MESSAGE_UNITE_INCONNUE);
    assert.equal(MESSAGES_NOTES_UNITE.reference_introuvable, MESSAGES_FICHES.reference_introuvable);
    assert.equal(MESSAGE_UNITE_LIEE_VENTE, MESSAGES_NOTES_UNITE.unite_liee_vente[1]);
    // Le texte de pg ne sort jamais.
    const e = traduireErreurAchats(Object.assign(new Error('texte interne'), { code: 'P0001', detail: 'note_vide' }), 'ajouter_note_article_reference');
    assert.ok(!e.message.includes('texte interne'));
  });
  test('C3-1.7 base sans 097 (fonction absente du catalogue) : 503 pas_installe, « Pas disponible sur cette base pour l’instant (mise à jour à installer). »', async () => {
    assert.equal(MESSAGE_NOTES_PAS_INSTALLE, 'Pas disponible sur cette base pour l’instant (mise à jour à installer).');
    assert.equal(MESSAGE_UNITE_PAS_INSTALLE, MESSAGE_NOTES_PAS_INSTALLE);
    for (const corps of [note('Note'), unite('m2')]) {
      const e = await refus(service(base({ installe: false })).executer(ECRAN, corps));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_NOTES_PAS_INSTALLE], corps.action);
    }
  });
});

describe('C3-1.8 les listes de la porte', () => {
  test('C3-1.8 les deux écritures : dans la liste « à blanc » (et une seule des deux listes) ; fermées à n8n ; aucune dans les fonctions permises à n8n', () => {
    for (const a of ['ajouter_note_article_reference', 'changer_unite_reference']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a), a);
      assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(!ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a), a);
      assert.ok(!RPC_PERMISES_N8N.includes(a), a);
    }
    for (const a of ACTIONS_ACHATSBASE) assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a) !== ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), `${a} : dans une seule des deux listes`);
    const src = lire('functions/src/base/achats-base.js');
    for (const a of ['ajouter_note_article_reference', 'changer_unite_reference']) assert.match(src, new RegExp(`${a}: Object\\.freeze\\(\\{\\n\\s+fonction: '${a}', personne: true`), a);
  });
  test('C3-1.8 une seule table ajoutée aux lectures de l’écran (les notes), ouverte à l’assistant par C5-3 ; une seule fonction ajoutée au /rpc du navigateur (unite_reference_impact) ; aucune pour n8n', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('notes_articles_reference'));
    assert.ok(LECTURES_ASSISTANT.includes('notes_articles_reference'), 'l’assistant : ouverte en lecture seule par C5-3 (les 5 dernières notes)');
    assert.ok(RPC_NAVIGATEUR.includes('unite_reference_impact'));
    for (const f of ['ajouter_note_article_reference', 'changer_unite_reference']) assert.ok(!RPC_NAVIGATEUR.includes(f), `${f} : par l’action, jamais par /rpc`);
    assert.ok(RPC_INTERDITES_N8N.includes('unite_reference_impact'));
    assert.ok(!RPC_PERMISES_N8N.includes('unite_reference_impact'));
  });
  test('C3-1.8 functions-plateforme/ n’a pas de dossier base/ (la porte n’existe que dans functions/)', () => {
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
  });
});
