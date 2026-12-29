// 113 (spec 10, PR 10a, 16/12/2026) : rejeter une facture et annuler le rejet, côté serveur. La base fait foi (outils/base/tests/113_rejet_factures.sql) ; ici : la forme
// contrôlée AVANT la base, n8n refusé, les réponses en liste blanche, la base sans 113 (« pas encore installé »), la vue factures_rejets ouverte à l'écran et à l'assistant
// et fermée à n8n, les deux outils de l'assistant (descriptions sans les mots retirés), refuser_facture_achat inchangé sans motifType. Données inventées (exemple.fr).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, MOTIFS_REJET, REFUS_REJET, MESSAGE_REJET_PAS_INSTALLE,
  reponseRejet, reponseAnnulationRejet, MESSAGE_REMISE_IMPOSSIBLE,
} from '../functions/src/base/achats-base.js';
import { rejeter_facture_achat, annuler_rejet_facture_achat, refuser_facture_achat, OUTILS_ACHATS, MOTIFS_REJET_OUTIL, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1, F2 } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/113_rejet_factures.sql');
const MIGRATION_250 = lire('outils/base/migrations/250_rejetee_libere_numero.sql');   // 250 ajoute un refus : rejet_annule_doublon

const F = '00000000-0000-4000-8000-000000000001';
const O = '00000000-0000-4000-8000-000000000002';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_REJETER = { nom: 'rejeter_facture', ensemble: false, composite: false, vide: false,
  noms: ['p_facture_id', 'p_motif_type', 'p_phrase', 'p_original_id', 'p_ancien_statut_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid', 'text', 'text', 'uuid'] };
const FONC_ANNULER = { nom: 'annuler_rejet_facture', ensemble: false, composite: false, vide: false,
  noms: ['p_facture_id', 'p_phrase', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] };

/** Faux pg : `installe` = les deux fonctions sont dans le catalogue ; `refus` = un code P0001 ; `rendu` = ce que la base rend. */
function base({ installe = true, refus = null, rendu = { statut: 'refusee', ancien_statut: 'acceptee', suivis_en_cours: 1 } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_REJETER, FONC_ANNULER] : [] };
        if (/"(rejeter_facture|annuler_rejet_facture)"/.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => /"(rejeter_facture|annuler_rejet_facture)"/.test(j.sql)) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const REJET = { action: 'rejeter_facture', facture_id: F, motif_type: 'doublon', phrase: 'Reçue deux fois', original_id: O, ancien_statut_vu: 'acceptee' };
const ANNULER = { action: 'annuler_rejet_facture', facture_id: F, phrase: 'Ce n’était pas un doublon' };

describe('113 la porte : rejeter une facture, annuler le rejet', () => {
  test('A11 les deux actions : une personne seulement, faisables à blanc (une transaction), fermées à n8n par /rpc', () => {
    for (const a of ['rejeter_facture', 'annuler_rejet_facture']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a), a);
      assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a) && !ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    assert.ok(ACTIONS_ACHATSBASE.includes('refuser_facture'), 'le geste « refuser » d’hier reste');
  });

  test('A11 n8n est refusé avant d’ouvrir la base', async () => {
    for (const d of [REJET, ANNULER]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, d));
      assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('A2 une demande mal formée : 400 demande_invalide, base jamais ouverte', async () => {
    const mauvaises = [
      { ...REJET, motif_type: 'autre' }, { ...REJET, motif_type: undefined }, { ...REJET, ancien_statut_vu: 'archivee' }, { ...REJET, ancien_statut_vu: undefined },
      { ...REJET, original_id: 'pas-un-uuid' }, { ...REJET, facture_id: 'x' }, { ...REJET, phrase: 12 }, { ...REJET, phrase: 'x'.repeat(1001) }, { ...REJET, p_qui: 'x@exemple.fr' },
      { ...ANNULER, phrase: 'ab' }, { ...ANNULER, phrase: undefined }, { ...ANNULER, facture_id: 'x' }, { ...ANNULER, motif_type: 'fraude' },
    ];
    for (const corps of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('A1 un appel juste : les arguments nommés, la personne ajoutée par le serveur (en minuscules), la réponse en liste blanche', async () => {
    const b = base({ rendu: { statut: 'refusee', ancien_statut: 'acceptee', suivis_en_cours: 2, secret: 'jamais' } });
    const r = await service(b).executer(ECRAN, REJET);
    assert.deepEqual(r, { ok: true, statut: 'refusee', ancien_statut: 'acceptee', suivis_en_cours: 2 });
    const [appel] = b.appels();
    for (const nom of ['p_facture_id', 'p_motif_type', 'p_phrase', 'p_original_id', 'p_ancien_statut_vu', 'p_qui']) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.ok(appel.valeurs.includes('lea@exemple.fr'));
    assert.ok(appel.valeurs.includes('doublon') && appel.valeurs.includes(O) && appel.valeurs.includes('acceptee'));
  });

  test('A5 / A7 annuler : la réponse en liste blanche, la raison traduite en phrase (jamais le code seul)', async () => {
    const b = base({ rendu: { retour: 'acceptee', raison: null } });
    assert.deepEqual(await service(b).executer(ECRAN, ANNULER), { ok: true, retour: 'acceptee', raison: null });
    assert.deepEqual(reponseAnnulationRejet({ retour: 'a_traiter', raison: 'agence_inactive' }),
      { ok: true, retour: 'a_traiter', raison: 'agence_inactive', raison_message: 'Cette agence n’est plus active : choisis une autre agence.' });
    assert.equal(reponseAnnulationRejet({ retour: 'a_traiter', raison: 'doublon_deja_acceptee' }).raison_message, 'Une autre facture avec ce numéro a déjà son agence : celle-ci reste à traiter.');
    assert.equal(reponseAnnulationRejet({ retour: 'a_traiter', raison: 'code_jamais_vu' }).raison_message, MESSAGE_REMISE_IMPOSSIBLE);
    assert.deepEqual(reponseAnnulationRejet({ retour: 'autre', raison: 'Texte libre ; avec <b>' }), { ok: true, raison: null });
    assert.deepEqual(reponseRejet({ statut: 'x', ancien_statut: 'refusee', suivis_en_cours: -1 }), { ok: true, suivis_en_cours: 0 });
    assert.deepEqual(reponseRejet(null), { ok: true });
  });

  test('A10 les refus de la base : une phrase en français par code, jamais le texte interne', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_REJET)) {
      for (const d of [REJET, ANNULER]) {
        const e = await refus(service(base({ refus: code })).executer(ECRAN, d));
        assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], `${d.action} ${code}`);
        assert.ok(!e.message.includes('pg'), code);
      }
    }
    assert.equal(REFUS_REJET.a_change[1], 'Cette facture vient de changer : recharge la page.');
  });

  test('A15 base sans 113 : « pas encore installé », sans appel', async () => {
    for (const d of [REJET, ANNULER]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_REJET_PAS_INSTALLE]);
      assert.equal(b.appels().length, 0);
    }
  });

  test('A13 la vue factures_rejets : lue par l’écran et l’assistant, jamais par n8n ; listes égales à celles de la base', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('factures_rejets') && LECTURES_ASSISTANT.includes('factures_rejets'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('factures_rejets'));
    for (const m of MOTIFS_REJET) assert.match(MIGRATION, new RegExp(`'${m}'`), m);
    assert.deepEqual([...MOTIFS_REJET_OUTIL], [...MOTIFS_REJET], 'la copie des motifs du dossier MCP (copié chez les clients) est égale à celle de la porte');
    for (const code of Object.keys(REFUS_REJET)) assert.match(MIGRATION + MIGRATION_250, new RegExp(`'${code}'`), `le code ${code} existe dans la migration`);
  });
});

describe('113 l’assistant : rejeter_facture_achat, annuler_rejet_facture_achat', () => {
  const MOTS_RETIRES = /\b(Accepter|acceptée|Refuser|refusée|Archiver|archivée|Archives|Kanban)\b/;
  test('A12 deux outils neufs juste après refuser_facture_achat ; stricts ; profils d’écriture ; descriptions sans les mots retirés', () => {
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    const i = noms.indexOf('refuser_facture_achat');
    assert.deepEqual(noms.slice(i, i + 3), ['refuser_facture_achat', 'rejeter_facture_achat', 'annuler_rejet_facture_achat']);
    for (const o of [rejeter_facture_achat, annuler_rejet_facture_achat]) {
      assert.equal(o.stricte, true);
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS]);
      assert.doesNotMatch(o.description, MOTS_RETIRES, o.nom);
      for (const [cle, s] of Object.entries(o.schema)) assert.doesNotMatch(s.description ?? '', MOTS_RETIRES, `${o.nom}.${cle}`);
    }
    assert.deepEqual(Object.keys(rejeter_facture_achat.schema), ['factureId', 'motifType', 'phrase', 'originalId']);
    assert.deepEqual(Object.keys(annuler_rejet_facture_achat.schema), ['factureId', 'phrase']);
    assert.ok(refuser_facture_achat.schema.motifType.isOptional(), 'motifType facultatif sur refuser_facture_achat');
  });

  /** Faux pg de l'assistant : les fonctions de 113 en plus ; la base rend `rendu`. */
  const avecRejet = (rendu, d = donneesDeBase()) => {
    const b = fausseBase({
      donnees: d, fonctions: [...FONCTIONS, FONC_REJETER, FONC_ANNULER],
      panne: (sql) => (/"(rejeter_facture|annuler_rejet_facture)"/.test(sql) ? { rows: [{ valeur: rendu }] } : null),
    });
    return serviceAssistant({ base: b });
  };
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });

  test('A12 rejeter : le statut lu est envoyé à la base, la personne est celle de la connexion, les suivis en cours sont dits', async () => {
    const e = avecRejet({ statut: 'refusee', ancien_statut: 'a_valider', suivis_en_cours: 1 });
    const r = await rejeter_facture_achat.executer(ctx(e.s, { factureId: F1, motifType: 'fraude', phrase: 'IBAN changé par courriel' }));
    assert.equal(r.ok, true);
    assert.equal(r.suivisEnCours, 1);
    assert.match(r.aDire, /1 suivi de prix en cours/);
    const appel = e.base.journal.find((j) => j.sql.includes('"rejeter_facture"'));
    assert.ok(appel.valeurs.includes('a_valider') && appel.valeurs.includes('fraude') && appel.valeurs.includes(EMAIL));
  });

  test('A12 refuser_facture_achat avec motifType passe par le rejet ; sans lui, rien ne change (decider_facture)', async () => {
    const e = avecRejet({ statut: 'refusee', ancien_statut: 'a_valider', suivis_en_cours: 0 });
    await refuser_facture_achat.executer(ctx(e.s, { factureId: F1, motif: 'Facture d’un autre client', motifType: 'erreur' }));
    assert.ok(e.base.journal.some((j) => j.sql.includes('"rejeter_facture"')));
    assert.ok(!e.base.journal.some((j) => j.sql.includes('"decider_facture"')));
    const v = avecRejet({});
    await refuser_facture_achat.executer(ctx(v.s, { factureId: F1, motif: 'Facture d’un autre client' }));
    assert.ok(v.base.journal.some((j) => j.sql.includes('"decider_facture"')));
    assert.ok(!v.base.journal.some((j) => j.sql.includes('"rejeter_facture"')));
  });

  test('A12 annuler : retour et raison rendus en phrase', async () => {
    const e = avecRejet({ retour: 'a_traiter', raison: 'chantier_termine' });
    const r = await annuler_rejet_facture_achat.executer(ctx(e.s, { factureId: F2, phrase: 'Rejet fait par erreur' }));
    assert.equal(r.retour, 'a_traiter');
    assert.equal(r.raison, 'chantier_termine');
    assert.equal(typeof r.raisonMessage, 'string');
    assert.ok(r.raisonMessage.length > 5 && !r.raisonMessage.includes('_'));
  });

  test('A13 lister_factures_achat et lire_facture_achat rendent motifType, originalId et originalNumero (vue factures_rejets) ; rien sans la vue', async () => {
    const d = donneesDeBase();
    d.factures_rejets = [{ facture_id: F1, motif_type: 'doublon', original_id: F2, original_numero: 'FA-100' }, { facture_id: F2, motif_type: 'non_precise', original_id: null, original_numero: null }];
    const b = fausseBase({ donnees: d, colonnesEnPlus: { factures_rejets: ['facture_id', 'motif_type', 'original_id', 'original_numero'] } });
    const e = serviceAssistant({ base: b });
    const liste = await e.s.listerFactures({ email: EMAIL });
    const f1 = liste.factures.find((f) => f.id === F1);
    assert.deepEqual([f1.motifType, f1.originalId, f1.originalNumero], ['doublon', F2, 'FA-100']);
    assert.equal(liste.factures.find((f) => f.id === F2)?.motifType, undefined, 'un motif hors de la liste (non_precise, ancien refus) n’est jamais rendu');
    const lue = await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.deepEqual([lue.facture.motifType, lue.facture.originalNumero], ['doublon', 'FA-100']);
    const sans = serviceAssistant({ base: fausseBase({ donnees: donneesDeBase() }) });
    assert.equal((await sans.s.listerFactures({ email: EMAIL })).factures.find((f) => f.id === F1).motifType, undefined, 'base sans 113 : rien, sans erreur');
  });
});
