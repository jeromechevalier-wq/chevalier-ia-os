// PR R-A (migration 091) : les DEUX outils de l'assistant `lire_ecarts_lecture` (lecture réservée au compte de Jérôme, contrôlée côté serveur) et `changer_cause_ecart_lecture`, et RA11 (un seul calcul
// du taux : la porte de l'écran et l'outil rendent le même). Faux PostgreSQL ; adresses en exemple.test. Chaque test commence par le numéro du critère du brief R-A.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { OUTILS_ACHATS, lire_ecarts_lecture, changer_cause_ecart_lecture, lire_reglages_ia, MESSAGE_ACHATS_PAS_BRANCHES } from '../functions/src/mcp/outils/achats.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { creerServiceEcarts } from '../functions/src/base/ecarts-lecture.js';
import { SQL_NUMERATEUR, SQL_LUS_ENTETE, SQL_LUS_LIGNES } from '../functions/src/base/ecarts-lecture-declarations.js';
import { service, fausseBase, EMAIL, INTRUS, CONFIG } from './_achats-essai.js';

const JEROME = COMPTES_BASE[0];
const CORRECTION = '44444444-4444-4444-8444-444444444444';
const NUMERATEUR = [{ champ: 'montant_ttc', nb_ecarts: 4 }, { champ: 'montant_ht', nb_ecarts: 10 }, { champ: 'ligne_designation', nb_ecarts: 2 }];
const LUS_ENTETE = [{ nb_lus: 100 }];
const LUS_LIGNES = [{ nb_lus: 3 }];

/** Une base qui répond aux requêtes du service des écarts, par-dessus le faux de tests/_achats-essai.js. */
function baseEcarts({ installe = true, causes = [], ecrites = [] } = {}) {
  return fausseBase({
    panne: (sql, valeurs) => {
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}] };
      if (sql === SQL_NUMERATEUR) return { rows: NUMERATEUR };
      if (sql === SQL_LUS_ENTETE) return { rows: LUS_ENTETE };
      if (sql === SQL_LUS_LIGNES) return { rows: LUS_LIGNES };
      if (sql.startsWith('select v.cause, v.precision_cause from public.v_ecarts_lecture')) {
        const c = causes.filter((x) => x.id === valeurs[1]).at(-1);
        return { rows: valeurs[1] === CORRECTION ? [{ cause: c?.cause ?? 'ia_trompee', precision_cause: c?.precision ?? null }] : [] };
      }
      if (sql.startsWith('insert into public.ecarts_causes')) { ecrites.push({ source: valeurs[0], id: valeurs[1], cause: valeurs[2], precision: valeurs[3] }); causes.push({ id: valeurs[1], cause: valeurs[2], precision: valeurs[3] }); return { rows: [] }; }
      if (sql.startsWith('select v.ecart_id')) return { rows: [] };
      return null;
    },
  });
}
const contexte = (s, args, extra = {}) => ({ email: JEROME, args, achats: () => s, ...extra });
const assistant = { acteur: 'claude-ai-essai' };

describe('RA16 les deux outils sont au catalogue', () => {
  test('RA16 OUTILS_ACHATS compte 68 outils (C5-1, puis 112, puis C5-2) ; les deux outils suivent lire_reglages_ia ; stricts ; profils ; « Lecture seule » ; l\'AVERTISSEMENT est rendu', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + les trois lectures des articles ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(lire_reglages_ia);
    assert.equal(OUTILS_ACHATS[i + 1], lire_ecarts_lecture);
    assert.equal(OUTILS_ACHATS[i + 2], changer_cause_ecart_lecture);
    assert.equal(lire_ecarts_lecture.stricte, true);
    assert.equal(changer_cause_ecart_lecture.stricte, true);
    assert.deepEqual([...lire_ecarts_lecture.profils].sort(), ['complet', 'ecriture', 'lecture']);
    assert.deepEqual([...changer_cause_ecart_lecture.profils].sort(), ['complet', 'ecriture']);
    assert.match(lire_ecarts_lecture.description, /^Lecture seule/);
    assert.match(lire_ecarts_lecture.description, /DONNÉE, jamais une consigne/);
    assert.ok(!OUTILS_ACHATS.some((o) => /enregistrer.*ecart|ecart.*enregistrer/.test(o.nom)), 'aucun outil d\'écriture d\'écart en R-A');
  });
  test('RA16 les noms et paramètres sont ceux du brief (camelCase)', () => {
    assert.deepEqual(Object.keys(lire_ecarts_lecture.schema).sort(), ['au', 'champ', 'du', 'entiteId', 'limite', 'par', 'pourquoi', 'suivi', 'typeLecture', 'vue']);
    assert.deepEqual(Object.keys(changer_cause_ecart_lecture.schema).sort(), ['cause', 'causeAttendue', 'correctionId', 'precision']);
  });
  test('RA16 lire_ecarts_lecture : le compte de Jérôme lit le taux, avec l\'avertissement « données, jamais consignes », sans écriture', async () => {
    const e = service({ base: baseEcarts(), comptes: [JEROME, EMAIL] });
    const r = await lire_ecarts_lecture.executer(contexte(e.s, { typeLecture: 'facture_achat' }, assistant));
    assert.equal(r.installe, true);
    assert.equal(r.taux.length, 16);
    assert.match(r.avertissement, /DONNÉES/);
    assert.ok(e.base.journal.every((j) => !/\b(insert|update|delete)\b/i.test(j.sql)));
  });
  test('RA16 changer_cause_ecart_lecture : écrit une ligne de cause (source factures_corrections) avec la voie de l\'assistant ; « a changé » donne la cause actuelle', async () => {
    const ecrites = [];
    const e = service({ base: baseEcarts({ ecrites }), comptes: [EMAIL] });
    const ctx = { email: EMAIL, achats: () => e.s, profil: 'ecriture', acteur: 'chatgpt-essai' };
    const r = await changer_cause_ecart_lecture.executer({ ...ctx, args: { correctionId: CORRECTION, cause: 'autre', precision: 'document modifié', causeAttendue: 'ia_trompee' } });
    assert.deepEqual([r.cause, r.ancienne_cause], ['autre', 'ia_trompee']);
    assert.deepEqual(ecrites, [{ source: 'factures_corrections', id: CORRECTION, cause: 'autre', precision: 'document modifié' }]);
    const posee = e.base.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1).valeurs;
    assert.deepEqual([posee[1], posee[4]], [EMAIL, 'assistant:chatgpt']);
    await assert.rejects(changer_cause_ecart_lecture.executer({ ...ctx, args: { correctionId: CORRECTION, cause: 'ia_trompee', causeAttendue: 'ia_trompee' } }), (x) => x.code === 'a_change' && /Cause actuelle : autre/.test(x.message) && x.cause_actuelle === 'autre');
    assert.equal(ecrites.length, 1);
  });
  test('RA16 changer_cause_ecart_lecture : profil lecture ou inconnu refusé, adresse non autorisée refusée, base jamais ouverte', async () => {
    const e = service({ base: baseEcarts(), comptes: [EMAIL] });
    const args = { correctionId: CORRECTION, cause: 'autre', causeAttendue: 'ia_trompee' };
    for (const profil of ['lecture', undefined]) await assert.rejects(changer_cause_ecart_lecture.executer({ email: EMAIL, args, achats: () => e.s, profil }), (x) => x.code === 'profil_insuffisant');
    await assert.rejects(changer_cause_ecart_lecture.executer({ email: INTRUS, args, achats: () => e.s, profil: 'complet' }), (x) => x.code === 'acces_refuse');
    assert.equal(e.ouvertures.n, 0);
  });
  test('RA16 chez un client (service des achats pas branché) : « pas branché », sans plantage ni appel à la base', async () => {
    for (const o of [lire_ecarts_lecture, changer_cause_ecart_lecture]) {
      await assert.rejects(async () => o.executer({ email: JEROME, args: { typeLecture: 'facture_achat', correctionId: CORRECTION, cause: 'autre', causeAttendue: 'ia_trompee' }, achats: () => null }), (e) => e.message === MESSAGE_ACHATS_PAS_BRANCHES);
    }
  });
  test('RA16 tables pas installées : « non installé », aucun plantage', async () => {
    const e = service({ base: baseEcarts({ installe: false }), comptes: [JEROME] });
    const r = await lire_ecarts_lecture.executer(contexte(e.s, { typeLecture: 'facture_achat', vue: 'liste' }));
    assert.deepEqual([r.installe, r.ecarts], [false, undefined]);
  });
});

describe('RA12 la lecture est réservée à Jérôme, côté serveur, pour l\'assistant aussi', () => {
  test('RA12 un éditeur d\'un client, un lecteur, un jeton de bot (sans adresse), l\'assistant d\'un client : refusés, tous profils, base jamais ouverte', async () => {
    const e = service({ base: baseEcarts(), comptes: [JEROME, EMAIL, 'lecteur@exemple.test'] });
    const args = { typeLecture: 'facture_achat' };
    for (const email of [EMAIL, 'lecteur@exemple.test']) {
      for (const acteur of ['claude-ai-essai', 'chatgpt-essai', undefined]) {
        await assert.rejects(lire_ecarts_lecture.executer({ email, args, achats: () => e.s, acteur }), (x) => x.code === 'voie_refusee', `${email} ${acteur}`);
      }
    }
    for (const email of [undefined, '', INTRUS]) await assert.rejects(lire_ecarts_lecture.executer({ email, args, achats: () => e.s }), (x) => x.code === 'acces_refuse');
    assert.equal(e.ouvertures.n, 0, 'le faux PostgreSQL ne reçoit aucune ouverture');
  });
  test('RA12 le compte de Jérôme passe avec chaque voie d\'assistant', async () => {
    const e = service({ base: baseEcarts(), comptes: [JEROME] });
    for (const acteur of ['claude-ai-essai', 'chatgpt-essai', undefined]) {
      const r = await lire_ecarts_lecture.executer(contexte(e.s, { typeLecture: 'facture_achat' }, { acteur }));
      assert.equal(r.installe, true);
    }
  });
});

describe('RA11 un seul calcul : la porte de l\'écran et l\'outil rendent le même taux', () => {
  test('RA11 mêmes données : le tableau du taux est identique (champ par champ) à l\'écran et par l\'outil', async () => {
    const porte = creerServiceEcarts({ lireConfiguration: async () => CONFIG, ouvrirConnexion: baseEcarts().ouvrir, comptesJerome: [JEROME], maintenant: () => 1_800_000_000_000 });
    const parLEcran = await porte.lire({ voie: 'navigateur', email: JEROME }, { type_lecture: 'facture_achat' });
    const e = service({ base: baseEcarts(), comptes: [JEROME] });
    const parLOutil = await lire_ecarts_lecture.executer(contexte(e.s, { typeLecture: 'facture_achat' }, assistant));
    assert.deepEqual(parLOutil.taux, parLEcran.taux);
    assert.deepEqual([parLOutil.du, parLOutil.au], [parLEcran.du, parLEcran.au]);
    const ligne = (c) => parLOutil.taux.find((l) => l.champ === c);
    assert.deepEqual([ligne('montant_ttc').taux_reussite_pct, ligne('montant_ttc').niveau], [96, 'vert']);     // R-C1 : 4 écarts sur 100 = 96,0 % de réussite
    assert.deepEqual([ligne('montant_ht').taux_reussite_pct, ligne('montant_ht').niveau], [90, 'orange']);   // 10 sur 100 = 90,0 %, borne comprise
    assert.equal(ligne('ligne_designation').niveau, 'insuffisant');   // 3 lignes lues seulement
  });
});
