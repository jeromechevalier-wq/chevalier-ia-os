// 143 (corriger sans rouvrir, PR 1, 22/12/2026) : changer l'agence d'une facture validée et corriger son en-tête, côté serveur. La base fait foi
// (outils/base/tests/143_corriger_sans_rouvrir.sql, critères S1 à S12) ; ici les critères S13 à S18 : la porte (forme contrôlée AVANT la base, n8n refusé, réponse en
// liste blanche, refus traduits), la base sans 143 (« pas encore installé »), la ligne « Agence changée » de l'Historique (porte et phrase), et l'assistant.
// Données inventées (exemple.fr, « Fournisseur Un »).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_CHANGER_AGENCE, MESSAGE_CHANGER_AGENCE_PAS_INSTALLE, reponseChangementAgence,
} from '../functions/src/base/achats-base.js';
import { SQL_HISTORIQUE_ACHATS, construireHistoriqueAchats, validerHistoriqueAchats } from '../functions/src/base/historique-achats.js';
import { FORME_CURSEUR_ACHATS } from '../functions/src/base/historique-commun.js';
import { motsHistorique, typesDe } from '../js/modules/achatsfactures/logique-historique.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';
import { outilsAutorises, OUTILS } from '../functions/src/mcp/outils/index.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { changer_agence_facture_achat, corriger_facture_achat, OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F2, AG_ACTIVE } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/143_corriger_sans_rouvrir.sql');

const F = '00000000-0000-4000-8000-000000000001';
const A1 = '00000000-0000-4000-8000-000000000011';
const A2 = '00000000-0000-4000-8000-000000000012';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_AGENCE = { nom: 'changer_agence_facture', ensemble: false, composite: false, vide: false,
  noms: ['p_facture_id', 'p_ancienne_agence_vue', 'p_agence_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'uuid', 'text', 'uuid'] };
const FONC_CORRIGER = { nom: 'corriger_champ', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_champ', 'p_valeur', 'p_motif_type', 'p_qui', 'p_qui_id'], modes: [],
  types: ['uuid', 'text', 'text', 'text', 'text', 'uuid'] };
const RENDU = { ok: true, ancienne_agence_id: A1, agence_id: A2, fournisseur_change: true, lignes_rattachees: 3, suivis_en_cours: 1, avertissements: [] };

/** Faux pg : `installe` = la fonction est dans le catalogue ; `refus` = un code P0001 (et son `hint`) ; `rendu` = ce que la base rend. */
function base({ installe = true, refus = null, hint = undefined, rendu = RENDU } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_AGENCE] : [] };
        if (sql.includes('"changer_agence_facture"')) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: refus === '23505' ? '23505' : 'P0001', detail: refus, hint });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => j.sql.includes('"changer_agence_facture"')) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const CHANGER = { action: 'changer_agence', facture_id: F, ancienne_agence_id: A1, agence_id: A2 };

describe('S13 la porte : action changer_agence', () => {
  test('S13 l’action existe, faisable à blanc, fermée à n8n par /rpc, écran : porte seulement', () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('changer_agence'));
    assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes('changer_agence'));
    for (const f of ['changer_agence_facture', 'changer_agence', 'recaler_numero_facture_validee']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    assert.equal(ACTIONS_PAR_LA_PORTE.changer_agence, 'changer_agence');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('changer_agence'));
  });

  test('S13 n8n est refusé avant d’ouvrir la base (une personne obligatoire)', async () => {
    const b = base();
    const e = await refus(service(b).executer(N8N, CHANGER));
    assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
    assert.equal(b.ouvertures.n, 0);
  });

  test('S13 une demande mal formée : 400 demande_invalide, base jamais ouverte ; agence lue absente : a_change, base jamais ouverte', async () => {
    for (const corps of [{ ...CHANGER, facture_id: 'x' }, { ...CHANGER, agence_id: undefined }, { ...CHANGER, agence_id: 'pas-un-uuid' }, { ...CHANGER, p_qui: 'x@exemple.fr' },
      { ...CHANGER, chantier_id: A1 }, { ...CHANGER, ancienne_agence_id: 'x' }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
    for (const corps of [{ ...CHANGER, ancienne_agence_id: null }, { ...CHANGER, ancienne_agence_id: undefined }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code, e?.message], [409, 'a_change', REFUS_CHANGER_AGENCE.a_change[1]]);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('S13 un appel juste : arguments nommés, personne ajoutée par le serveur (en minuscules), réponse en liste blanche', async () => {
    const b = base({ rendu: { ...RENDU, secret: 'jamais', avertissements: ['doublon_possible', 'Texte ; libre'] } });
    const r = await service(b).executer(ECRAN, CHANGER);
    assert.deepEqual(r, { ok: true, ancienne_agence_id: A1, agence_id: A2, fournisseur_change: true, lignes_rattachees: 3, suivis_en_cours: 1, avertissements: ['doublon_possible'] });
    const [appel] = b.appels();
    for (const nom of ['p_facture_id', 'p_ancienne_agence_vue', 'p_agence_id', 'p_qui']) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.ok(appel.valeurs.includes('lea@exemple.fr') && appel.valeurs.includes(A1) && appel.valeurs.includes(A2));
    assert.deepEqual(reponseChangementAgence({ agence_id: 'x', lignes_rattachees: -2, suivis_en_cours: 1.5, fournisseur_change: 'oui' }),
      { ok: true, fournisseur_change: false, lignes_rattachees: 0, suivis_en_cours: 0, avertissements: [] });
    assert.deepEqual(reponseChangementAgence(null), { ok: true });
  });

  test('S13 chaque refus de la base (S11) : une phrase en français, jamais le texte interne ni le code seul', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_CHANGER_AGENCE)) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, CHANGER));
      assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], code);
      assert.ok(!/pg|_/.test(e.message), code);
      assert.match(MIGRATION, new RegExp(`detail = '${code}'`), `le code ${code} existe dans la migration`);
    }
    // Les refus du rattachement (075) : leurs phrases communes.
    const sansNom = await refus(service(base({ refus: 'ligne_sans_designation', hint: '3' })).executer(ECRAN, CHANGER));
    assert.equal(sansNom.code, 'ligne_sans_designation');
    assert.match(sansNom.message, /3/);
    const rattache = await refus(service(base({ refus: 'rattachement_impossible' })).executer(ECRAN, CHANGER));
    assert.deepEqual([rattache.statut, rattache.code], [409, 'rattachement_impossible']);
    // Les phrases du brief, mot pour mot.
    assert.equal(REFUS_CHANGER_AGENCE.agence_pas_encore_validee[1], 'L’agence de cette facture n’est pas encore validée : choisis-la dans la fiche.');
    assert.equal(REFUS_CHANGER_AGENCE.doublon_meme_numero[1], 'Une autre facture de ce fournisseur porte déjà ce numéro : l’agence n’a pas été changée.');
    assert.equal(REFUS_CHANGER_AGENCE.meme_agence[1], 'C’est déjà l’agence de cette facture.');
  });
});

describe('S14 une base sans 143', () => {
  test('S14 « pas encore installé », sans appel, jamais une erreur 500', async () => {
    const b = base({ installe: false });
    const e = await refus(service(b).executer(ECRAN, CHANGER));
    assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_CHANGER_AGENCE_PAS_INSTALLE]);
    assert.equal(b.appels().length, 0);
  });
  test('S14 les gestes d’aujourd’hui restent, dont « Rouvrir » ; la migration ne réécrit aucune ligne et garde rouvrir_facture', () => {
    for (const a of ['rouvrir_facture', 'corriger_champ', 'revenir_valeur_lue', 'changer_chantier', 'rejeter_facture', 'annuler_rejet_facture']) assert.ok(ACTIONS_ACHATSBASE.includes(a), a);
    assert.equal(ACTIONS_PAR_LA_PORTE.rouvrir, 'rouvrir_facture');
    // Aucune écriture de données : pas d'update / insert / delete hors des fonctions (les seules écritures sont dans les corps $$ … $$).
    const horsCorps = MIGRATION.replace(/\$\$[\s\S]*?\$\$/g, '');
    assert.doesNotMatch(horsCorps, /\b(update|delete from|insert into|truncate)\b/i);
    assert.doesNotMatch(MIGRATION, /function public\.rouvrir_facture/);
  });
});

describe('S15 l’Historique : la porte historique_achats lit les changements d’agence', () => {
  test('S15 une quatrième source « agence » : journal général, table factures, action modification, « changement d’agence », triée avec les autres', () => {
    assert.match(SQL_HISTORIQUE_ACHATS, /from public\.journal_modifications x where/);
    assert.match(SQL_HISTORIQUE_ACHATS, /x\.table_nom = 'factures' and x\.action = 'modification' and x\.apres ->> 'quoi' = 'changement d''agence'/);
    assert.match(SQL_HISTORIQUE_ACHATS, /\('agence'\)::text as source/);
    assert.equal((SQL_HISTORIQUE_ACHATS.match(/union all/g) ?? []).length, 3);
    // Le curseur de page reste valable, avec la nouvelle source.
    assert.ok(FORME_CURSEUR_ACHATS.test('1734000000000000|agence|42'));
    assert.ok(!FORME_CURSEUR_ACHATS.test('1734000000000000|autre|42'));
    assert.deepEqual(validerHistoriqueAchats({ action: 'historique_achats', du: '2026-12-01', au: '2026-12-22', avant: '1734000000000000|agence|42', limite: 50 }).avant, '1734000000000000|agence|42');
  });
  test('S15 la réponse : ancienne et nouvelle agence, qui, quand ; jamais « défaisable » ; le curseur porte la source', () => {
    const ligne = { cle: 'agence:42', source: 'agence', quand: '2026-12-22 10:00', quand_us: '1734861600000000', rang: '42', facture_id: F, qui: 'lea@exemple.fr', par_ou: 'ecran',
      action: 'changer_agence', champ: 'agence', valeur_lue: 'Fournisseur Un · Agence Nord', valeur: 'Fournisseur Un · Agence Sud', fournisseur: 'Fournisseur Un', numero: 'F-100',
      montant_ttc: '100.00', type_document: 'facture', facture_trouvee: true };
    const r = construireHistoriqueAchats({ aujourdhui: '2026-12-22', rows: [ligne, { ...ligne, cle: 'agence:41', rang: '41' }], decisions: [], corrections: [] }, { limite: 1 });
    const [e] = r.entrees;
    assert.deepEqual([e.source, e.action, e.valeur_lue, e.valeur, e.qui, e.quand], ['agence', 'changer_agence', 'Fournisseur Un · Agence Nord', 'Fournisseur Un · Agence Sud', 'lea@exemple.fr', '2026-12-22 10:00']);
    assert.deepEqual([e.defaisable, e.defait, e.raison, e.geste], [false, false, 'pas_ici', null]);
    assert.equal(r.curseur, '1734861600000000|agence|42');
  });
});

describe('S16 la phrase de l’Historique', () => {
  test('S16 « Agence changée : A → B » ; un nom absent : « – » ; type « Corrections » (aucun « Défaire » dans l’historique depuis le 22/12)', () => {
    const e = { action: 'changer_agence', valeur_lue: 'Fournisseur Un · Agence Nord', valeur: 'Fournisseur Deux · Agence Est', par_ou: 'ecran', defaisable: false, raison: 'pas_ici' };
    assert.equal(motsHistorique(e).phrase, 'Agence changée : Fournisseur Un · Agence Nord → Fournisseur Deux · Agence Est');
    assert.equal(motsHistorique({ ...e, valeur_lue: null }).phrase, 'Agence changée : – → Fournisseur Deux · Agence Est');
    assert.equal(motsHistorique({ ...e, valeur: null }).phrase, 'Agence changée : Fournisseur Un · Agence Nord → –');
    assert.deepEqual(typesDe(e), ['corrections']);
  });
});

describe('S17 et S18 l’assistant', () => {
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });
  test('S17 corriger_facture_achat : la description ne dit plus « il faut la rouvrir » ; elle parle d’une facture validée et d’une facture rejetée', () => {
    assert.doesNotMatch(corriger_facture_achat.description, /rouvrir/);
    assert.match(corriger_facture_achat.description, /Une facture dont l'agence est validée se corrige aussi : les hausses et le suivi du chantier sont alors recalculés\. Une facture rejetée : annule d'abord le rejet \(annuler_rejet_facture_achat\)\./);
  });
  test('S17 corriger_facture_achat corrige le fournisseur et le type d’une facture validée : la demande va à la porte (la base décide)', async () => {
    for (const [champ, valeur] of [['fournisseur', 'Fournisseur Un SAS'], ['type_document', 'avoir']]) {
      const b = fausseBase({ donnees: donneesDeBase(), fonctions: [...FONCTIONS, FONC_CORRIGER], panne: (sql) => (sql.includes('"corriger_champ"') ? { rows: [{ valeur: { ok: true, valeur_lue: 'x', avertissements: ['facture_acceptee_hausses_recalculees'] } }] } : null) });
      const e = serviceAssistant({ base: b });
      const r = await corriger_facture_achat.executer(ctx(e.s, { factureId: F2, champ, valeur }));
      assert.equal(r.ok, true, champ);
      const appel = b.journal.find((j) => j.sql.includes('"corriger_champ"'));
      assert.ok(appel && appel.valeurs.includes(champ) && appel.valeurs.includes(valeur), champ);
    }
  });
  test('S18 changer_agence_facture_achat : strict, profils d’écriture (éditeur permis ; lecteur et jeton sans écriture refusés), description du brief', () => {
    assert.equal(changer_agence_facture_achat.stricte, true);
    assert.deepEqual(changer_agence_facture_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.ok(!changer_agence_facture_achat.profils.includes('lecture'));
    assert.deepEqual(Object.keys(changer_agence_facture_achat.schema), ['factureId', 'agenceId']);
    assert.match(changer_agence_facture_achat.description, /^Change l'agence d'une facture dont l'agence est déjà validée, sans la rouvrir : le chantier et les affectations ne bougent pas\./);
    assert.match(changer_agence_facture_achat.description, /AVANT d'appeler : lis la facture, montre à la personne l'agence actuelle et l'agence proposée \(lister_agences_achat\), et demande son accord\./);
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    assert.equal(noms.indexOf('changer_agence_facture_achat'), noms.indexOf('annuler_rejet_facture_achat') + 1);
  });
  test('S18 l’agence lue est envoyée à la base, la personne est celle de la connexion, aDire dit le rattachement et les suivis', async () => {
    const d = donneesDeBase();
    const f2 = d.factures.find((x) => x.id === F2);
    f2.etablissement_id = AG_ACTIVE;   // une facture dont l'agence est validée
    const b = fausseBase({ donnees: d, fonctions: [...FONCTIONS, FONC_AGENCE],
      panne: (sql) => (sql.includes('"changer_agence_facture"') ? { rows: [{ valeur: { ...RENDU, ancienne_agence_id: AG_ACTIVE } }] } : null) });
    const e = serviceAssistant({ base: b });
    const r = await changer_agence_facture_achat.executer(ctx(e.s, { factureId: F2, agenceId: A2 }));
    assert.equal(r.ok, true);
    assert.deepEqual([r.agenceId, r.fournisseurChange, r.lignesRattachees, r.suivisEnCours], [A2, true, 3, 1]);
    assert.match(r.aDire, /3 lignes sont maintenant rattachées aux articles du nouveau fournisseur/);
    assert.match(r.aDire, /1 contestation ou négociation en cours reste sur les articles de l'ancien fournisseur/);
    assert.doesNotMatch(r.aDire, /\(s\)/);
    const appel = b.journal.find((j) => j.sql.includes('"changer_agence_facture"'));
    assert.ok(appel.valeurs.includes(EMAIL) && appel.valeurs.includes(A2));
    assert.ok(appel.valeurs.includes(AG_ACTIVE), 'l’agence lue juste avant est envoyée (a_change si elle a bougé)');
  });
  test('S18 aDire : même fournisseur, aucune phrase des suivis ; deux suivis, au pluriel ; fournisseur sans SIREN connu, la phrase le dit', async () => {
    const lancer = async (rendu) => {
      const d = donneesDeBase();
      d.factures.find((x) => x.id === F2).etablissement_id = AG_ACTIVE;
      const b = fausseBase({ donnees: d, fonctions: [...FONCTIONS, FONC_AGENCE],
        panne: (sql) => (sql.includes('"changer_agence_facture"') ? { rows: [{ valeur: { ...RENDU, ancienne_agence_id: AG_ACTIVE, ...rendu } }] } : null) });
      return changer_agence_facture_achat.executer(ctx(serviceAssistant({ base: b }).s, { factureId: F2, agenceId: A2 }));
    };
    const meme = await lancer({ fournisseur_change: false, lignes_rattachees: 0, suivis_en_cours: 2 });
    assert.equal(meme.aDire, 'Agence changée.');
    const deux = await lancer({ suivis_en_cours: 2 });
    assert.match(deux.aDire, /2 contestations ou négociations en cours restent sur les articles de l'ancien fournisseur\./);
    const sansSiren = await lancer({ suivis_en_cours: 0, avertissements: ['siren_inconnu'] });
    assert.match(sansSiren.aDire, /Le SIREN de ce fournisseur n’est pas connu : la facture n’a plus de SIREN/);
    assert.deepEqual(sansSiren.avertissements, ['siren_inconnu']);
  });
  test('S18 droits : un jeton de profil lecture ne voit pas l’outil ; une maison sans les Achats non plus ; ecriture et complet (éditeur d’un client) le voient', () => {
    const noms = (brut, profil) => outilsAutorises(profil, outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'present', brut } })).map((o) => o.nom);
    assert.ok(!noms(['achatsfactures'], 'lecture').includes('changer_agence_facture_achat'));
    assert.ok(!noms(['devis'], 'complet').includes('changer_agence_facture_achat'));
    for (const p of ['ecriture', 'complet']) assert.ok(noms(['achatsfactures'], p).includes('changer_agence_facture_achat'), p);
  });
  test('S18 un compte non autorisé est refusé sans aucun appel à la base', async () => {
    const b = fausseBase({ donnees: donneesDeBase(), fonctions: [...FONCTIONS, FONC_AGENCE] });
    const e = serviceAssistant({ base: b, comptes: [] });
    const r = await refus(changer_agence_facture_achat.executer(ctx(e.s, { factureId: F2, agenceId: A2 })));
    assert.ok(r, 'refusé');
    assert.ok(!b.journal.some((j) => j.sql.includes('"changer_agence_facture"')));
  });
});
