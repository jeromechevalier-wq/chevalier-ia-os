// 206 (25/12/2026) : « Supprimer » avec une trace, côté serveur : la porte (écran / n8n), les trois outils de l'assistant, et les réponses quand la fiche est cachée.
// Faux `pg` en mémoire, adresses en exemple.test : aucune base réelle. La base fait foi : outils/base/tests/206_supprimer_avec_trace.sql.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE } from '../functions/src/base/achats-base.js';
import { validerConfiguration, RPC_INTERDITES_N8N, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { recevoirPieceCourrier, MESSAGES_ACHATS_COURRIER } from '../functions/src/base/achats-pont-courrier.js';
import { OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS, supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, EMAIL, F1 } from './_achats-essai.js';

const GESTES = ['supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl'];
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const fonction = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONCTIONS = [
  fonction('supprimer_facture', ['p_facture_id', 'p_raison', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'uuid']),
  fonction('remettre_facture', ['p_facture_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid']),
  fonction('supprimer_bl', ['p_bl_recu_id', 'p_raison', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'uuid']),
  fonction('remettre_bl', ['p_bl_recu_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid']),
];
const refusPg = (detail) => Object.assign(new Error('texte de la base'), { code: 'P0001', detail });
const corpsDe = (action) => ({ action, [action.endsWith('_bl') ? 'bl_recu_id' : 'facture_id']: F1 });

function porte({ fonctions = FONCTIONS, refus = null } = {}) {
  const appels = [];
  let ouvertures = 0;
  const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, estCompteAutorise: async () => true, journal: () => {}, ouvrirConnexion: async () => { ouvertures += 1; return {
    async interroger(sql, valeurs) {
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      if (/public\."(supprimer|remettre)_/.test(sql)) { appels.push({ sql, valeurs }); if (refus) throw refusPg(refus); return { rows: [{ r: { resultat: 'ok' } }] }; }
      return { rows: [] };
    },
    liberer() {},
  }; } });
  return { s, appels, ouvertures: () => ouvertures };
}
const ecran = { voie: 'navigateur', email: 'lea@exemple.test' };

describe('206 la porte : les quatre gestes', () => {
  test('SUP-S1 écran : la fonction de la base, avec la personne ; la raison vide par défaut', async () => {
    for (const action of GESTES) {
      const p = porte();
      await p.s.executer(ecran, corpsDe(action));
      assert.equal(p.appels.length, 1, action);
      assert.match(p.appels[0].sql, new RegExp(`public\\."${action}"`));
      assert.ok(p.appels[0].valeurs.includes('lea@exemple.test'), action);
      assert.ok(Object.hasOwn(ACTIONS_ACHATSBASE ?? {}, action) || ACTIONS_ACHATSBASE.includes?.(action), action);
    }
  });

  test('SUP-S2 n8n refusé avant la base ; n8n ne lit pas la trace', async () => {
    for (const action of GESTES) {
      const p = porte();
      await assert.rejects(p.s.executer({ voie: 'n8n', email: 'n8n' }, corpsDe(action)), (e) => e.statut === 403);
      assert.equal(p.ouvertures(), 0, action);
      assert.ok(RPC_INTERDITES_N8N.includes(action));
    }
    for (const t of ['v_achats_supprimes', 'achats_suppressions']) assert.ok(LECTURES_INTERDITES_N8N.includes(t), t);
  });

  test('SUP-S3 arguments : identifiant mal formé, clé en trop, raison de plus de 200 caractères', async () => {
    const cas = [{ action: 'supprimer_facture' }, { action: 'supprimer_facture', facture_id: 'x' }, { ...corpsDe('supprimer_facture'), p_qui: 'zoe@exemple.test' },
      { ...corpsDe('supprimer_facture'), raison: 'x'.repeat(201) }, { action: 'supprimer_bl', facture_id: F1 }, { ...corpsDe('remettre_facture'), raison: 'non' }];
    for (const c of cas) {
      const p = porte();
      await assert.rejects(p.s.executer(ecran, c), (e) => e.statut === 400, JSON.stringify(c).slice(0, 80));
      assert.equal(p.appels.length, 0);
    }
  });

  test('SUP-S4 base sans 206 : 503 « pas encore installé »', async () => {
    for (const action of GESTES) await assert.rejects(porte({ fonctions: [] }).s.executer(ecran, corpsDe(action)), (e) => e.statut === 503 && /pas encore installé/.test(e.message), action);
  });

  test('SUP-S5 refus de la base traduits, y compris ceux du rejet et de son annulation ; jamais le texte de pg', async () => {
    const cas = [['supprimer_facture', 'deja_supprimee', 409], ['remettre_facture', 'pas_supprimee', 409], ['supprimer_facture', 'voie_refusee', 403], ['supprimer_facture', 'personne_obligatoire', 403],
      ['supprimer_facture', 'rejeter_avant_supprimer', 409], ['remettre_facture', 'remise_doublon', 409], // 251
      ['supprimer_facture', 'a_change', 409], ['remettre_facture', 'facture_non_rejetee', 409], ['supprimer_bl', 'bl_inconnu', 404]];
    for (const [action, detail, statut] of cas) {
      await assert.rejects(porte({ refus: detail }).s.executer(ecran, corpsDe(action)), (e) => e.statut === statut && e.code === detail && !/texte de la base/.test(e.message), `${action} ${detail}`);
    }
  });
});

describe('251 on ne supprime qu’une facture rejetée', () => {
  test('SUP-R1 les deux refus de la base ont leur phrase simple, à l’écran comme par l’assistant', async () => {
    const sql = readFileSync(new URL('../outils/base/migrations/251_supprimer_seulement_rejetee.sql', import.meta.url), 'utf8');
    const cas = [['supprimer_facture', supprimer_piece_achat, 'rejeter_avant_supprimer', 'Rejette d’abord cette facture, puis supprime-la.'],
      ['remettre_facture', remettre_piece_achat, 'remise_doublon', 'Une autre facture de ce fournisseur, avec le même numéro, compte déjà : celle-ci reste supprimée.']];
    for (const [action, outil, detail, phrase] of cas) {
      assert.ok(sql.includes(`detail = '${detail}'`), detail);
      await assert.rejects(porte({ refus: detail }).s.executer(ecran, corpsDe(action)), (e) => e.code === detail && e.message === phrase, action);
      const base = fausseBase({ fonctions: FONCTIONS, panne: (q) => { if (/public\."(supprimer|remettre)_/.test(q)) throw refusPg(detail); return null; } });
      await assert.rejects(outil.executer({ email: EMAIL, args: { piece: 'facture', id: F1 }, achats: () => service({ base }).s, reserverEcriture: async () => {} }), (e) => e.message.includes(phrase), outil.nom);
    }
  });
});

describe('206 l’assistant : trois outils', () => {
  const contexte = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {} });
  const avecGestes = () => { const appels = []; const base = fausseBase({ fonctions: FONCTIONS, panne: (sql, valeurs) => { if (!/public\."(supprimer|remettre)_/.test(sql)) return null; appels.push({ sql, valeurs }); return { rows: [{ r: {} }] }; } }); return { base, appels }; };

  test('SUP-A1 écriture réservée aux profils d’écriture ; la liste se lit en lecture seule', () => {
    for (const o of [supprimer_piece_achat, remettre_piece_achat]) assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS], o.nom);
    assert.ok(!PROFILS_ECRITURE_ACHATS.includes('lecture'));
    assert.ok(lister_supprimes_achat.profils.includes('lecture'));
    for (const o of [supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat]) assert.ok(OUTILS_ACHATS.includes(o), o.nom);
  });

  test('SUP-A2 supprimer et remettre : la fonction de la base, par la porte ; identifiant mal formé et compte non autorisé refusés', async () => {
    const { base, appels } = avecGestes();
    const e = service({ base });
    assert.deepEqual(await supprimer_piece_achat.executer(contexte(e.s, { piece: 'facture', id: F1, raison: ' Essai ' })), { ok: true, piece: 'facture', id: F1, supprimee: true });
    assert.equal((await remettre_piece_achat.executer(contexte(e.s, { piece: 'bon_de_livraison', id: F1 }))).supprimee, false);
    assert.deepEqual(appels.map((a) => a.sql.match(/public\."(\w+)"/)[1]), ['supprimer_facture', 'remettre_bl']);
    assert.ok(appels[0].valeurs.includes('Essai') && appels[0].valeurs.includes(EMAIL));
    await assert.rejects(supprimer_piece_achat.executer(contexte(e.s, { piece: 'facture', id: 'x' })));
    const sans = avecGestes();
    await assert.rejects(supprimer_piece_achat.executer(contexte(service({ base: sans.base, comptes: [] }).s, { piece: 'facture', id: F1 })));
    assert.equal(sans.appels.length, 0);
  });

  test('SUP-A3 base sans 206 : « pas encore installé », pour le geste comme pour la liste', async () => {
    const e = service({ base: fausseBase() });
    await assert.rejects(supprimer_piece_achat.executer(contexte(e.s, { piece: 'facture', id: F1 })), /pas encore installé/);
    await assert.rejects(lister_supprimes_achat.executer(contexte(e.s, {})), /pas encore installé/);
  });
});

describe('206 Courrier : la pièce déjà rangée et supprimée', () => {
  const piece = { id: '11111111-1111-4111-8111-111111111111', courriel_id: '22222222-2222-4222-8222-222222222222', nom_fichier: 'x.pdf', type_mime: 'application/pdf', fichier_path: 'courrier/a/b', recu_le: '2026-12-25T08:00:00Z' };
  const stockage = { lire: async () => ({ contenu: Buffer.from('%PDF-1.7 essai') }), ecrire: async () => {} };
  const cxDe = (reponses) => ({ async interroger(sql) { for (const [motif, rows] of reponses) if (sql.includes(motif)) return { rows }; return { rows: [] }; } });

  test('SUP-C1 facture : « supprimée », sans lien ni lecture, jamais « Rangé »', async () => {
    const r = await recevoirPieceCourrier(cxDe([['from public.factures_scans s where s.source_nom', [{ id: 's1', facture_id: F1, supprimee: true }]]]), { stockage, bucket: 'b', piece, etiquette: 'facture' });
    assert.deepEqual([r.texte, r.lien_cible, r.action_suivante], [MESSAGES_ACHATS_COURRIER.facture_supprimee, null, null]);
  });

  test('SUP-C2 bon de livraison : « supprimé » ; base sans 206 : « Rangé », la vue n’est pas demandée', async () => {
    const deja = ['from public.achats_bl_recus b where', [{ id: 'b1' }]];
    const r = await recevoirPieceCourrier(cxDe([deja, ['to_regclass', [{ ok: true }]], ['as supprime', [{ supprime: true }]]]), { stockage, bucket: 'b', piece, etiquette: 'bl' });
    assert.equal(r.texte, MESSAGES_ACHATS_COURRIER.bl_supprime);
    const sans = await recevoirPieceCourrier(cxDe([deja, ['to_regclass', [{ ok: false }]], ['as supprime', [{ supprime: true }]]]), { stockage, bucket: 'b', piece, etiquette: 'bl' });
    assert.equal(sans.texte, MESSAGES_ACHATS_COURRIER.bl_range);
  });
});

describe('206 les contrôles le disent en clair', () => {
  test('SUP-C3 document d’un PDF dont la fiche est supprimée ; numéro porté par une supprimée', async () => {
    const { controleLignes } = await import('../js/modules/achatsfactures/controles.js');
    const f = (extraction) => controleLignes({ statut: 'a_valider', montant_ht: 100, extraction }, [{ montant_ht: 100 }]).phrase;
    assert.match(f({ avertissements: ['documents_non_saisis'], documents_non_saisis: [{ numero: '900000002', raison: 'supprimee' }] }), /900000002 \(facture supprimée/);
    assert.match(f({ avertissements: ['meme_numero_supprime'] }), /une facture supprimée porte ce numéro/);
  });
});
