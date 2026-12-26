// 157 (rapprochement des bons de livraison, 22/12/2026) : lier un BL scanné à un bon cité sur une facture, le refuser, reprendre, défaire, corriger son numéro : côté serveur.
// La base fait foi (outils/base/tests/157_bl_liens.sql) ; ici : LB5 à LB7 (arguments, réponse, phrases), LB13 (n8n, robots, sans personne : refusés AVANT la base), LB14 (par où et
// personne ; journal du serveur sans numéro ni nom), LB16 (base sans 157 : « pas encore installé »). Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_LIENS_BL, MESSAGE_LIENS_BL_PAS_INSTALLES, reponseLienBl, REFUS_CHOIX_BL, MESSAGE_CHOIX_BL_PAS_INSTALLE } from '../functions/src/base/achats-base.js';
import { pourcentDeSommes } from '../js/modules/achatsfactures/logique.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const M157 = lire('outils/base/migrations/157_bl_liens.sql');
const M139 = lire('outils/base/migrations/139_bl_lectures.sql');
const F = '00000000-0000-4000-8000-000000000001';
const BL = '00000000-0000-4000-8000-000000000002';
const AUTRE = '00000000-0000-4000-8000-0000000000aa';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const PAIRE = [['p_facture_id', 'uuid'], ['p_bon_numero', 'text'], ['p_bl_recu_id', 'uuid'], ['p_ordre_vu', 'int8']];
const ARGS = {
  valider_lien_bl: [...PAIRE, ['p_numero_bl_vu', 'text'], ['p_force', 'bool']],
  refuser_lien_bl: PAIRE, reprendre_lien_bl: PAIRE, defaire_lien_bl: PAIRE,
  corriger_numero_bl: [['p_bl_recu_id', 'uuid'], ['p_numero', 'text'], ['p_fournisseur', 'text'], ['p_ordre_vu', 'int8'], ['p_remettre', 'bool']],
};
const GESTES = Object.keys(ARGS);
const FONCTIONS = GESTES.map((nom) => ({ nom, ensemble: false, composite: false, vide: false, noms: ARGS[nom].map((a) => a[0]), modes: [], types: ARGS[nom].map((a) => a[1]) }));
const SQL_GESTE = new RegExp(`"(${GESTES.join('|')})"`);
const RENDU = { resultat: 'ecrit', ordre: 12, sens: 'lie', raison: null, raison_texte: null };

function base({ installe = true, refus = null, rendu = RENDU } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? FONCTIONS : [] };
        if (/to_regprocedure/.test(sql)) return { rows: [{ ok: installe }] };
        if (SQL_GESTE.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => SQL_GESTE.test(j.sql) && !/to_regprocedure/.test(j.sql)) };
}
const service = (b, notes = []) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, journal: (n) => notes.push(n) });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const paire = (action, plus = {}) => ({ action, facture_id: F, bon_numero: 'BL 101', bl_recu_id: BL, ordre_vu: 7, ...plus });
const DEMANDES = {
  valider_lien_bl: paire('valider_lien_bl', { numero_bl_vu: '000101' }),
  refuser_lien_bl: paire('refuser_lien_bl'), reprendre_lien_bl: paire('reprendre_lien_bl'), defaire_lien_bl: paire('defaire_lien_bl'),
  corriger_numero_bl: { action: 'corriger_numero_bl', bl_recu_id: BL, numero: 'BL 102', fournisseur: 'Fournisseur 1', ordre_vu: 3 },
};

describe('157 la porte : le rapprochement des BL', () => {
  test('LB13 les cinq actions : une personne, faisables à blanc, fermées à n8n ; porte seulement côté écran', () => {
    for (const a of GESTES) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
      assert.ok(ACTIONS_PAR_LA_PORTE[a] === a && ACTIONS_PORTE_SEULEMENT.includes(a), a);
    }
  });

  test('LB13 les quatre vues : lues par l\'écran, jamais par n8n ; l\'assistant n\'en lit que deux (rapprochement, BL reçus) ; les tables par personne', () => {
    for (const v of ['v_bl_recus', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v), v);
      assert.equal(LECTURES_ASSISTANT.includes(v), ['v_bl_rapprochement', 'v_bl_recus'].includes(v), v); // 222 : lire_bl_facture_achat
      assert.match(v === 'v_bl_recus' ? M139 : M157, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`), v);
    }
    for (const t of ['achats_bl_liens', 'achats_bl_lectures', 'achats_bl_recus']) assert.ok(!LECTURES_NAVIGATEUR.includes(t) && !LECTURES_ASSISTANT.includes(t), t);
    assert.doesNotMatch(M157.replace(/--[^\n]*/g, ''), /security definer/i);
  });

  test('LB13 n8n et un appel sans personne sont refusés AVANT d\'ouvrir la base', async () => {
    for (const d of Object.values(DEMANDES)) {
      const b = base();
      const e = await refus(service(b).executer({ voie: 'n8n' }, d));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [403, 'personne_obligatoire', 0], d.action);
      const e2 = await refus(service(b).executer({ voie: 'navigateur' }, d));
      assert.deepEqual([e2?.statut, e2?.code, b.ouvertures.n], [403, 'acces_refuse', 0], d.action);
      const e3 = await refus(service(b).executer({ voie: 'robot_lecture', email: 'robot@exemple.test' }, d));
      assert.ok(e3 && b.ouvertures.n === 0, `${d.action} : une voie de robot`);
    }
  });

  test('LB14 la personne vient du jeton, jamais de la demande ; « par où » est la voie (écran, Claude, ChatGPT)', async () => {
    for (const intrus of [{ p_qui: 'autre@exemple.test' }, { par_ou: 'ecran' }, { cree_par: 'autre@exemple.test' }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, { ...DEMANDES.valider_lien_bl, ...intrus }));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [400, 'demande_invalide', 0], JSON.stringify(intrus));
    }
    for (const [voie, parOu] of [['navigateur', 'ecran'], ['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt']]) {
      const b = base();
      await service(b).executer({ voie, email: 'Personne@Exemple.test' }, DEMANDES.valider_lien_bl);
      const poses = b.journal.find((j) => /set_config\('app\.utilisateur'/.test(j.sql))?.valeurs ?? [];
      assert.ok(poses.includes('personne@exemple.test') && poses.includes(parOu), voie);
    }
  });

  test('LB14 le journal du serveur : jamais un numéro, un nom ni un identifiant, réussite ou refus', async () => {
    const notes = [];
    for (const d of Object.values(DEMANDES)) {
      await service(base(), notes).executer(ECRAN, d);
      await refus(service(base({ refus: 'a_change' }), notes).executer(ECRAN, d));
    }
    assert.equal(notes.length, 10);
    assert.doesNotMatch(notes.map((n) => (typeof n === 'string' ? n : JSON.stringify(n))).join('\n'), /101|102|Fournisseur|exemple\.test|00000000-0000/i);
  });

  test('LB5 une demande mal formée : 400, base jamais ouverte', async () => {
    const v = DEMANDES.valider_lien_bl;
    const c = DEMANDES.corriger_numero_bl;
    for (const corps of [{ ...v, facture_id: 'x' }, { ...v, bl_recu_id: undefined }, { ...v, bon_numero: '' }, { ...v, bon_numero: 101 }, { ...v, ordre_vu: 0 }, { ...v, ordre_vu: '7' }, { ...v, force: 'oui' },
      { ...DEMANDES.refuser_lien_bl, force: true }, { ...c, numero: 'x'.repeat(201) }, { ...c, remettre: 1 }, { ...c, siren: '123456789' }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [400, 'demande_invalide', 0], JSON.stringify(corps).slice(0, 160));
    }
  });

  test('LB5 LB6 les arguments passés à la base : nommés, sans p_qui ; « force » et « remettre » seulement s\'ils sont vrais', async () => {
    for (const d of Object.values(DEMANDES)) {
      const b = base();
      await service(b).executer(ECRAN, d);
      const [appel] = b.appels();
      for (const [nom] of ARGS[d.action]) assert.match(appel.sql, new RegExp(`"${nom}" => `), `${d.action} ${nom}`);
      assert.doesNotMatch(appel.sql, /p_qui/);
      assert.ok(appel.valeurs.includes(BL), d.action);
    }
    const dernier = async (d) => { const b = base(); await service(b).executer(ECRAN, d); return b.appels()[0].valeurs; };
    assert.equal((await dernier(DEMANDES.valider_lien_bl)).at(-1), false);
    assert.equal((await dernier({ ...DEMANDES.valider_lien_bl, force: true })).at(-1), true);
    assert.deepEqual(await dernier({ action: 'corriger_numero_bl', bl_recu_id: BL, remettre: true }), [BL, null, null, null, true]);
  });

  test('LB7 la réponse en liste blanche : l\'état, et l\'alerte telle que la base la dit', async () => {
    const alerte = { avertissement: 'deja_lie', alerte_niveau: 'orange', alerte_texte: 'Ce bon de livraison est déjà sur la facture FA-1 : facturé deux fois ?', autre_facture_id: AUTRE.toUpperCase(), autre_facture_numero: 'FA-1' };
    const b = base({ rendu: { ...RENDU, ...alerte, cree_par: 'jamais', fournisseur: 'jamais' } });
    assert.deepEqual(await service(b).executer(ECRAN, DEMANDES.valider_lien_bl), { ok: true, resultat: 'ecrit', ordre: 12, sens: 'lie', ...alerte, autre_facture_id: AUTRE });
    assert.deepEqual(reponseLienBl(RENDU), { ok: true, resultat: 'ecrit', ordre: 12, sens: 'lie' });
    assert.deepEqual(reponseLienBl({ resultat: 'deja_fait', ordre: '13', sens: 'cite_sans_recu', raison: 'pas_encore_recu', raison_texte: 'Une phrase.' }),
      { ok: true, resultat: 'deja_fait', ordre: 13, sens: 'cite_sans_recu', raison: 'pas_encore_recu', raison_texte: 'Une phrase.' });
    // Une alerte incomplète ou d'un autre code n'est jamais rendue à moitié ; une réponse illisible non plus.
    for (const x of [{ avertissement: 'autre' }, { alerte_niveau: 'rouge' }, { alerte_texte: '' }]) assert.equal('alerte_texte' in reponseLienBl({ ...RENDU, ...alerte, ...x }), false);
    assert.deepEqual(reponseLienBl(null), { ok: true });
    assert.deepEqual(reponseLienBl({ resultat: 'x', ordre: 'x', sens: 'x', raison: 'X y' }), { ok: true, ordre: null });
    assert.doesNotMatch(lire('functions/src/base/achats-base.js'), /facturé deux fois/, 'la phrase de l\'alerte n\'est écrite que dans la base');
  });

  test('LB6 chaque refus de la base a sa phrase en français ; les mises en garde ont celle de bl_raison_texte (139)', async () => {
    const codes = [...M157.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]);
    assert.ok(codes.length > 15);
    for (const c of new Set([...codes, 'fournisseur_different', 'fournisseur_non_lu', 'bl_posterieur'])) assert.ok(Object.hasOwn(REFUS_LIENS_BL, c), c);
    for (const c of Object.keys(REFUS_LIENS_BL)) assert.ok(M157.includes(`'${c}'`), `${c} : un code que la base connaît`);
    for (const action of GESTES) for (const [code, [statut, message]] of Object.entries(REFUS_LIENS_BL)) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, DEMANDES[action]));
      assert.deepEqual([e?.statut, e?.code, e?.message], [statut, code, message], `${action} ${code}`);
    }
    for (const c of ['fournisseur_different', 'fournisseur_non_lu', 'bl_posterieur']) {
      const m = M139.match(new RegExp(`when '${c}' then '((?:[^']|'')*)'`));
      assert.equal(REFUS_LIENS_BL[c][1], m[1].replaceAll("''", "'"), c);
    }
  });

  test('LB16 base sans 157 : « pas encore installé » (503), aucun geste envoyé', async () => {
    for (const d of Object.values(DEMANDES)) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e?.statut, e?.code, e?.message], [503, 'pas_installe', MESSAGE_LIENS_BL_PAS_INSTALLES], d.action);
      assert.equal(b.appels().length, 0);
    }
  });
});

// 222 (PR 1a « BL par ligne ») : la porte. La base fait foi (outils/base/tests/222_bl_choix.sql).
const M222 = lire('outils/base/migrations/222_bl_choix_par_ligne.sql');
const LIGNE = '00000000-0000-4000-8000-000000000003';
const ARGS222 = {
  choisir_bl: [['p_facture_id', 'uuid'], ['p_endroit', 'text'], ['p_ligne_id', 'uuid'], ['p_choix', 'text'], ['p_bon_numero', 'text'], ['p_ordre_vu', 'int8']],
  choisir_bl_bon: [['p_facture_id', 'uuid'], ['p_bon_numero', 'text'], ['p_choix', 'text'], ['p_nouveau_numero', 'text'], ['p_ordre_vu', 'int8']],
};
const DEMANDES222 = {
  choisir_bl: { action: 'choisir_bl', facture_id: F, endroit: 'ligne', ligne_id: LIGNE, choix: 'pas_de_bl', ordre_vu: 4 },
  choisir_bl_bon: { action: 'choisir_bl_bon', facture_id: F, bon_numero: 'BL 101', choix: 'bl', nouveau_numero: '102' },
};
const SQL222 = /"(choisir_bl|choisir_bl_bon)"/;
function base222({ installe = true, refus = null } = {}) {
  const b = base({ installe });
  const ouvrir = async () => {
    const cx = await b.ouvrir();
    return {
      liberer() {},
      async interroger(sql, valeurs) {
        if (sql === SQL_CATALOGUE_FONCTIONS) {
          return { rows: installe ? Object.keys(ARGS222).map((nom) => ({ nom, ensemble: false, composite: false, vide: false, noms: ARGS222[nom].map((a) => a[0]), modes: [], types: ARGS222[nom].map((a) => a[1]) })) : [] };
        }
        if (SQL222.test(sql) && !/to_regprocedure/.test(sql)) {
          b.journal.push({ sql, valeurs });
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: { resultat: 'ecrit', ordre: 5, cree_par: 'jamais' } }] };
        }
        return cx.interroger(sql, valeurs);
      },
    };
  };
  return { ...b, ouvrir, appels: () => b.journal.filter((j) => SQL222.test(j.sql) && !/to_regprocedure/.test(j.sql)) };
}

describe('222 la porte : le choix « BL » d\'une ligne', () => {
  test('1.2 les deux gestes : arguments nommés, sans p_qui ; réponse en liste blanche (resultat, ordre)', async () => {
    for (const d of Object.values(DEMANDES222)) {
      const b = base222();
      assert.deepEqual(await service(b).executer(ECRAN, d), { ok: true, resultat: 'ecrit', ordre: 5 }, d.action);
      const [appel] = b.appels();
      for (const [nom] of ARGS222[d.action]) assert.match(appel.sql, new RegExp(`"${nom}" => `), `${d.action} ${nom}`);
      assert.doesNotMatch(appel.sql, /p_qui/);
    }
  });

  test('1.5 le pourcentage (calculé à l\'écran, jamais par la base) : en dessous, 99 au plus tant qu\'il reste', () => {
    const pct = (nombre, reste, total, fait) => pourcentDeSommes({ nombre, reste, montants: nombre, total, fait });
    assert.deepEqual(pct(3, 0, 10000, 10000), { pct: 100, complet: true });
    assert.deepEqual(pct(2, 1, 100000, 99999), { pct: 99, complet: false });
    assert.deepEqual(pct(3, 2, 30000, 10000), { pct: 33, complet: false });
  });

  test('1.7 n8n, robot et personne inconnue : refusés à la porte avant la base ; fermés à n8n, les vues et la table aussi', async () => {
    for (const d of Object.values(DEMANDES222)) {
      for (const contexte of [{ voie: 'n8n' }, { voie: 'navigateur' }, { voie: 'robot_lecture', email: 'robot@exemple.test' }]) {
        const b = base222();
        assert.ok(await refus(service(b).executer(contexte, d)), `${d.action} ${contexte.voie}`);
        assert.equal(b.ouvertures.n, 0, `${d.action} ${contexte.voie}`);
      }
      assert.ok(ACTIONS_ACHATSBASE.includes(d.action) && ACTIONS_ACHATSBASE_A_BLANC.includes(d.action), d.action);
      assert.ok(RPC_INTERDITES_N8N.includes(d.action) && !RPC_PERMISES_N8N.includes(d.action), d.action);
      assert.ok(ACTIONS_PAR_LA_PORTE[d.action] === d.action && ACTIONS_PORTE_SEULEMENT.includes(d.action), d.action);
    }
    for (const v of ['v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v), v);
      assert.match(M222, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`), v);
    }
    assert.ok(LECTURES_INTERDITES_N8N.includes('achats_bl_choix') && !LECTURES_NAVIGATEUR.includes('achats_bl_choix'));
  });

  test('1.4 1.6 chaque refus de la base a sa phrase (« Défais d\'abord le lien », « a changé »)', async () => {
    const codes = new Set([...M222.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]));
    // La garde de la relecture (222, choix sur le « reste » ou la facture entière) n'est pas un refus d'un choix : sa phrase est celle de la relecture (achats-correction.js, relecture-facture.js).
    assert.ok(codes.delete('lignes_affectees_a_la_main'));
    for (const c of codes) assert.ok(Object.hasOwn(REFUS_CHOIX_BL, c), c);
    for (const [action, d] of Object.entries(DEMANDES222)) for (const [code, [statut, message]] of Object.entries(REFUS_CHOIX_BL)) {
      const e = await refus(service(base222({ refus: code })).executer(ECRAN, d));
      assert.deepEqual([e?.statut, e?.message], [statut, message], `${action} ${code}`);
    }
    assert.equal(REFUS_CHOIX_BL.lien_a_defaire[1], 'Défais d’abord le lien.');
  });

  test('1.9 base sans 222 : « pas encore installé » (503), aucun geste envoyé', async () => {
    for (const d of Object.values(DEMANDES222)) {
      const b = base222({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e?.statut, e?.code, e?.message], [503, 'pas_installe', MESSAGE_CHOIX_BL_PAS_INSTALLE], d.action);
      assert.equal(b.appels().length, 0);
    }
  });
});
