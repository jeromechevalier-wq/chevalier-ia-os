// 198 (R9d) : « Ce sont deux factures différentes », côté serveur (porte, assistant, listes) et mots de l'écran. La base fait foi (outils/base/tests/198_deux_factures_differentes.sql).
// Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_DEFAIRE_MEME, MESSAGE_DEFAIRE_MEME_PAS_INSTALLE, reponseDefaireMeme,
} from '../functions/src/base/achats-base.js';
import { MESSAGES_PAS_COMPTEE } from '../functions/src/base/compter-facture.js';
import { defaire_meme_facture_achat, confirmer_meme_facture_achat, OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1, F2 } from './_achats-essai.js';
import { phraseConfirmee, bilanDefaire, messageRefusDefaire } from '../js/modules/achatsfactures/meme-facture-logique.js';

const MIGRATION = readFileSync(new URL('../outils/base/migrations/198_deux_factures_differentes.sql', import.meta.url), 'utf8');
const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC = { nom: 'factures_defaire_meme', ensemble: false, composite: false, vide: false, noms: ['p_manuelle_id', 'p_autre_id'], modes: [], types: ['uuid', 'uuid'] };
const SQL_FONCTION = /"factures_defaire_meme"/;

function base({ installe = true, refus = null, rendu = { ok: true }, panne = null } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC] : [] };
        if (SQL_FONCTION.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          if (panne) throw panne;
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => SQL_FONCTION.test(j.sql)) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const GESTE = { action: 'defaire_meme_facture', manuelle_id: F, autre_id: AUTRE };

describe('198 la porte : « Ce sont deux factures différentes »', () => {
  test('R9d-3 : une action, faisable à blanc ; la base reçoit les deux identifiants, sans p_qui ; réponse en liste blanche', async () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('defaire_meme_facture') && ACTIONS_ACHATSBASE_A_BLANC.includes('defaire_meme_facture'));
    const b = base({ rendu: { ok: true, deja_fait: false, facture_id: F, recue_id: AUTRE, recue_retour: 'a_traiter', recue_raison: 'saisie_en_double', saisie_compte: false,
      saisie_raison: 'agence_a_choisir', lignes_archivees: 2, champs_remis: ['montant_ht', 'numero', 'montant_ht'], secret: 'jamais' } });
    const r = await service(b).executer(ECRAN, GESTE);
    assert.deepEqual(Object.keys(r).sort(), ['champs_remis', 'deja_fait', 'facture_id', 'lignes_archivees', 'ok', 'recue_id', 'recue_message', 'recue_raison', 'recue_retour', 'saisie_compte', 'saisie_message', 'saisie_raison']);
    assert.deepEqual(r.champs_remis, ['montant_ht']);
    assert.equal(r.saisie_message, MESSAGES_PAS_COMPTEE.agence_a_choisir);
    assert.match(r.recue_message, /revenue « à traiter »/);
    const [appel] = b.appels();
    assert.match(appel.sql, /"p_manuelle_id" => /);
    assert.doesNotMatch(appel.sql, /"p_qui"/);
    assert.ok(appel.valeurs.includes(F) && appel.valeurs.includes(AUTRE));
    assert.deepEqual(reponseDefaireMeme(null), { ok: true });
    assert.deepEqual(reponseDefaireMeme({ deja_fait: true, facture_id: F, recue_id: 'x' }), { ok: true, facture_id: F, deja_fait: true });
  });

  test('R9d-2 : chaque refus de la base a sa phrase en français ; chaque code propre existe dans la migration', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_DEFAIRE_MEME)) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, GESTE));
      assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], code);
    }
    for (const code of ['couple_inconnu', 'saisie_rejetee', 'recue_rejetee_autrement', 'travail_sur_les_lignes', 'facture_archivee', 'voie_refusee', 'qui_obligatoire']) {
      assert.ok(REFUS_DEFAIRE_MEME[code], code);
      assert.match(MIGRATION, new RegExp(`'${code}'`), code);
    }
  });

  test('R9d-2 : n8n et une demande mal formée sont refusés avant d\'ouvrir la base ; base en panne : une phrase, jamais le texte de pg', async () => {
    const b = base();
    assert.deepEqual([(await refus(service(b).executer({ voie: 'n8n' }, GESTE))).code, b.ouvertures.n], ['personne_obligatoire', 0]);
    for (const corps of [{ ...GESTE, manuelle_id: 'x' }, { ...GESTE, autre_id: undefined }, { ...GESTE, extra: 1 }]) {
      const b2 = base();
      assert.equal((await refus(service(b2).executer(ECRAN, corps))).code, 'demande_invalide');
      assert.equal(b2.ouvertures.n, 0);
    }
    const e = await refus(service(base({ panne: new Error('texte interne de pg') })).executer(ECRAN, GESTE));
    assert.ok(e && !e.message.includes('pg'));
  });

  test('R9d-3 : base sans 198 : « pas encore installé », sans appel', async () => {
    const b = base({ installe: false });
    const e = await refus(service(b).executer(ECRAN, GESTE));
    assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_DEFAIRE_MEME_PAS_INSTALLE]);
    assert.equal(b.appels().length, 0);
  });

  test('R9d-4 : la vue est lue par l\'écran et l\'assistant, jamais par n8n ; la fonction et l\'action fermées à n8n', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_meme_confirmees') && LECTURES_ASSISTANT.includes('v_factures_meme_confirmees'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('v_factures_meme_confirmees'));
    for (const n of ['factures_defaire_meme', 'defaire_meme_facture']) assert.ok(RPC_INTERDITES_N8N.includes(n) && !RPC_PERMISES_N8N.includes(n), n);
    assert.match(MIGRATION, /view public\.v_factures_meme_confirmees with \(security_invoker = true\)/);
  });
});

describe('198 l\'assistant', () => {
  const avec = (rendu, { donnees = donneesDeBase(), colonnesEnPlus = {} } = {}) => serviceAssistant({
    base: fausseBase({ donnees, colonnesEnPlus, fonctions: [...FONCTIONS, FONC], panne: (sql) => (SQL_FONCTION.test(sql) ? { rows: [{ valeur: rendu }] } : null) }),
  });
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });
  const VUE = { v_factures_meme_confirmees: ['manuelle_id', 'autre_id', 'confirme_le', 'a_defaire'] };
  const donneesAvecOui = () => ({ ...donneesDeBase(), v_factures_meme_confirmees: [{ manuelle_id: F2, autre_id: F1, confirme_le: '2026-12-24', a_defaire: true }] });

  test('R9d-3 : l\'outil est placé après « trancher », strict, et sa description dit ce qu\'il refuse', () => {
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    assert.equal(noms[noms.indexOf('trancher_ecart_saisie_facture_achat') + 1], 'defaire_meme_facture_achat');
    assert.equal(defaire_meme_facture_achat.stricte, true);
    assert.deepEqual(defaire_meme_facture_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.match(defaire_meme_facture_achat.description, /accord de la personne/);
    assert.match(defaire_meme_facture_achat.description, /Refusé quand/);
    assert.match(confirmer_meme_facture_achat.description, /defaire_meme_facture_achat/);
    assert.match(MESSAGES_PAS_COMPTEE.meme_facture_confirmee, /defaire_meme_facture_achat/);
  });

  test('R9d-3 : le geste dit ce qui s\'est passé, avec les mots de l\'écran', async () => {
    const e = avec({ ok: true, deja_fait: false, recue_retour: 'acceptee', saisie_compte: true, lignes_archivees: 1, champs_remis: ['montant_ttc'] });
    const r = await defaire_meme_facture_achat.executer(ctx(e.s, { factureSaisieId: F2, factureRecueId: F1 }));
    assert.equal(r.ok, true);
    assert.match(r.aDire, /les deux factures comptent\..*revenus à ce qui avait été tapé.*« sans PDF »/);
    const e2 = avec({ ok: true, deja_fait: false, recue_retour: 'a_traiter', saisie_compte: false, saisie_raison: 'agence_a_choisir' });
    const r2 = await defaire_meme_facture_achat.executer(ctx(e2.s, { factureSaisieId: F2, factureRecueId: F1 }));
    assert.match(r2.aDire, /ce sont deux factures\..*à traiter.*La saisie ne compte pas encore/);
    const r3 = await defaire_meme_facture_achat.executer(ctx(avec({ ok: true, deja_fait: true }).s, { factureSaisieId: F2, factureRecueId: F1 }));
    assert.equal(r3.dejaFait, true);
  });

  test('R9d-3 : lire_facture_achat rend memeFactureConfirmee pour les deux factures ; rien sans « Oui » ni sans 198', async () => {
    for (const [fid, autre] of [[F1, F2], [F2, F1]]) {
      const e = avec({}, { donnees: donneesAvecOui(), colonnesEnPlus: VUE });
      const r = await e.s.lireFacture({ email: EMAIL, factureId: fid });
      assert.deepEqual(r.facture.memeFactureConfirmee, { factureSaisieId: F2, factureRecueId: F1, autreFactureId: autre, ditLe: '2026-12-24', aDefaire: true });
    }
    const vide = avec({}, { colonnesEnPlus: VUE });
    assert.equal((await vide.s.lireFacture({ email: EMAIL, factureId: F1 })).facture.memeFactureConfirmee, undefined);
    const sans = avec({}, { donnees: donneesAvecOui() });
    assert.equal((await sans.s.lireFacture({ email: EMAIL, factureId: F1 })).facture.memeFactureConfirmee, undefined);
  });
});

// R9d-2 (écran) : les phrases viennent de la réponse de la porte, sans aucune règle dans le navigateur.
describe('R9d les phrases de l’écran', () => {
  const couple = { date_facture: '2026-11-12', montant_ht: 480, montant_ttc: 576, confirme_le: '2026-12-24' };
  test('R9d-2 la phrase du bandeau : total hors taxe, TTC si le HT manque', () => {
    assert.match(phraseConfirmee(couple), /480,00\s€ HT, datée du 12\/11/);
    assert.match(phraseConfirmee({ ...couple, montant_ht: null }), /576,00\s€ TTC/);
  });
  test('R9d-2 le bilan : les deux comptent, sinon la raison de chacune ; montants remis', () => {
    assert.equal(bilanDefaire({ saisie_compte: true }, { recueCompte: true }).titre, 'C’est fait : les deux factures comptent.');
    const b = bilanDefaire({ saisie_compte: false, saisie_message: 'Choisis l’agence.', champs_remis: ['montant_ttc'] }, { recueCompte: false });
    assert.equal(b.titre, 'C’est fait : ce sont deux factures.');
    assert.ok(b.lignes.some((l) => l.includes('Choisis l’agence.')));
    assert.ok(b.lignes.some((l) => l.includes('revenus à ce que tu avais tapé')));
  });
  test('R9d-2 un refus affiche la phrase de la porte ; sans phrase, le message par défaut', () => {
    assert.equal(messageRefusDefaire(Object.assign(new Error('Phrase de la porte.'), { code: 'travail_sur_les_lignes' }), 'Réessaie.'), 'Phrase de la porte.');
    assert.match(messageRefusDefaire({}, 'Réessaie.'), /Réessaie/);
  });
});
