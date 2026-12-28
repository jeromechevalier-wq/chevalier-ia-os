// PR R-C1 (migration 107) : le TAUX DE RÉUSSITE de la lecture IA côté serveur : la liste « À regarder / Traités », l'acquittement d'un écart (`ecarts_acquitter`), la prise en compte
// d'une erreur connue (`erreurs_prendre_en_compte`), l'alerte (vue `alerte`), les mots « Revenue » et « Ignorée », la vraie adresse « Voir », les deux outils de l'assistant (45 → 47).
// Faux PostgreSQL en mémoire (une requête inattendue LÈVE une erreur), aucun réseau. Données INVENTÉES (exemple.test). Le calcul pur (RC1-1) est dans ecarts-lecture-taux.test.js ;
// la base (RC1-9) dans outils/base/tests/107_lecture_ia_acquittements.sql. Chaque test commence par le numéro du critère du brief R-C1.
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceEcarts, ACTION_ACQUITTER, ACTION_LIRE as LIRE_ECARTS, MESSAGES as MESSAGES_ECARTS, SQL_INSTALLE as SQL_INSTALLE_ECARTS, SQL_LISTE_SUIVI, SQL_COMPTEURS, SQL_SUIVI_UN } from '../functions/src/base/ecarts-lecture.js';
import { creerServiceErreurs, ACTION_PRENDRE_EN_COMPTE, ACTION_LIRE as LIRE_ERREURS, ACTIONS_ERREURS } from '../functions/src/base/erreurs-connues.js';
import * as SQL from '../functions/src/base/erreurs-connues-sql.js';
import { DECLARATIONS, CHAMPS_FACTURE_LIGNE, SQL_NUMERATEUR, SQL_NUMERATEUR_PAR_ENTITE, SQL_LUS_ENTETE, SQL_LUS_LIGNES } from '../functions/src/base/ecarts-lecture-declarations.js';
import {
  OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS, rouvrir_erreur, acquitter_ecart_lecture, prendre_en_compte_erreur, lire_ecarts_lecture, lire_erreurs_connues, changer_cause_ecart_lecture,
} from '../functions/src/mcp/outils/achats.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { service as serviceAchats, fausseBase as fausseBaseAchats, EMAIL } from './_achats-essai.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const PROPRIETAIRE = 'proprietaire@exemple.test';
const EDITEUR = 'editeur@exemple.test';
const LECTEUR = 'lecteur@exemple.test';
const ECRAN = { voie: 'navigateur', email: PROPRIETAIRE };
const MAINTENANT = Date.UTC(2026, 11, 15, 11, 0, 0);
const E1 = '11111111-1111-4111-8111-111111111111';
const INCONNU = '99999999-9999-4999-8999-999999999999';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|\bpg\b|relation/i.test(String(e.message));
/** Les cinq appelants qui ne sont pas Jérôme (RC1-5, RC1-7, RC1-8, RC1-10). */
const CINQ_REFUSES = {
  'éditeur d\'un client': { voie: 'navigateur', email: EDITEUR }, 'lecteur': { voie: 'navigateur', email: LECTEUR }, 'jeton de bot sans adresse': { voie: 'assistant', profil: 'complet' },
  'assistant d\'un autre compte': { voie: 'assistant_claude', utilisateur: EDITEUR, profil: 'complet' }, 'n8n (même avec l\'adresse réservée)': { voie: 'n8n', email: PROPRIETAIRE },
};

// ------------------------------------------------------------------ faux PostgreSQL des écarts (avec ou sans 107)
const ligneVue = (n, traite, sur = {}) => ({
  ecart_id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`, source_ecart: 'factures_corrections', type_lecture: 'facture_achat', objet_type: 'facture', objet_id: `facture-${n}`, sous_objet_id: null,
  champ: 'montant_ttc', valeur_lue_brute: '100,00', valeur_lue_connue: true, valeur_humaine: '120,00', entite_id: null, entite_libelle: null, lu_le: new Date(Date.UTC(2026, 11, 1) + n * 60000).toISOString(),
  numero_lecture: 1, mode_lecture: 'ia', version_lecture: 'v', corrige_par: 'alice@exemple.test', corrige_le: '2026-12-02T09:00:00Z', par_ou: 'ecran', genre: 'correction', motif_type: 'non_precise',
  en_vigueur: true, cause: 'ia_trompee', precision_cause: null, cause_automatique: false, facture_de_test: false, compte_dans_taux: true, raison_non_comptee: null,
  _traite: traite, ...sur,
});
function baseEcarts({ suivi = true, installe = true, vue = [], gestes = new Map(), numerateur = [] } = {}) {
  const journal = [];
  const inserts = [];
  const suiviDe = (id) => {
    const l = vue.find((x) => x.ecart_id === id);
    const g = gestes.get(id) ?? [];
    const dernier = g.at(-1) ?? null;
    const traite = Boolean(l?._rattache) || ['resolu', 'ignore', 'pris_en_compte'].includes(dernier?.geste);
    if (!dernier && !l?._rattache) return null;
    return { suivi_geste: dernier?.geste ?? null, suivi_phrase: dernier?.phrase ?? null, suivi_par: dernier ? PROPRIETAIRE : null, suivi_le: dernier ? '2026-12-14T10:00:00Z' : null,
      suivi_erreur_numero: l?._rattache ?? null, suivi_traite: traite };
  };
  for (const l of vue) if (l._traite && !gestes.has(l.ecart_id)) gestes.set(l.ecart_id, [{ geste: 'resolu', phrase: null }]);
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.includes('to_regclass')) return { rows: [suivi ? { installe, suivi_installe: true } : { installe }] };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}] };
      if (sql === SQL_NUMERATEUR) return { rows: numerateur };
      if (sql === SQL_LUS_ENTETE || sql === SQL_LUS_LIGNES) return { rows: [{ nb_lus: 100 }] };
      const filtrees = () => vue.filter((l) => valeurs[3] === null || l.champ === valeurs[3]);
      if (sql.includes('left join public.v_ecarts_suivi') && sql.includes('limit $8')) {
        if (!suivi) throw new Error('requête de 107 jouée sans 107');
        const voulu = valeurs[6];
        const rows = filtrees().map((l) => ({ ...l, ...(suiviDe(l.ecart_id) ?? { suivi_traite: false }) }))
          .filter((l) => voulu === 'tous' || (voulu === 'traites' ? l.suivi_traite === true : l.suivi_traite !== true))
          .sort((a, b) => b.lu_le.localeCompare(a.lu_le)).slice(0, valeurs[7]);   // le filtre AVANT la limite, comme la requête
        return { rows };
      }
      if (sql.includes('count(*) filter')) {
        const t = filtrees().map((l) => suiviDe(l.ecart_id)?.suivi_traite === true);
        return { rows: [{ a_regarder: t.filter((x) => !x).length, traites: t.filter((x) => x).length }] };
      }
      if (sql.startsWith('select v.ecart_id, v.source_ecart')) return { rows: [...filtrees()].sort((a, b) => b.lu_le.localeCompare(a.lu_le)).slice(0, valeurs[6]) };
      if (sql.startsWith('select a.geste from public.ecarts_acquittements')) { const g = gestes.get(valeurs[1]) ?? []; return { rows: g.length ? [{ geste: g.at(-1).geste }] : [] }; }
      if (sql.startsWith('insert into public.ecarts_acquittements')) {
        const [source, id, geste, phrase] = valeurs;
        if (!vue.some((l) => l.ecart_id === id && l.source_ecart === source)) throw Object.assign(new Error('introuvable'), { code: 'P0001', detail: 'acquittement_ecart_introuvable' });
        const g = gestes.get(id) ?? [];
        if (geste === 'remis_a_regarder' && (!g.length || g.at(-1).geste === 'remis_a_regarder')) throw Object.assign(new Error('rien'), { code: 'P0001', detail: 'acquittement_rien_a_remettre' });
        g.push({ geste, phrase }); gestes.set(id, g); inserts.push(valeurs);
        return { rows: [] };
      }
      if (sql.startsWith('select s.dernier_geste')) { const r = suiviDe(valeurs[1]); return { rows: r ? [r] : [] }; }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, inserts, gestes, sqls: () => journal.map((j) => j.sql), ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length };
}
function svcEcarts(base = baseEcarts(), { declarations = DECLARATIONS } = {}) {
  const lectures = { n: 0 };
  const s = creerServiceEcarts({ lireConfiguration: async () => { lectures.n += 1; return CONFIG; }, ouvrirConnexion: base.ouvrir, comptesJerome: [PROPRIETAIRE], maintenant: () => MAINTENANT, declarations });
  return { s, base, lectures };
}

describe('RC1-2 le taux rendu par la porte : réussite, seuils, plus aucun taux d\'erreur', () => {
  test('RC1-2 chaque champ déclaré a sa ligne, même à 0 écart ; plus aucune clé taux_pct ; seuils { vert: 95, orange: 90, min_lectures: 5 } ; même calcul que l\'outil de l\'assistant', async () => {
    const base = baseEcarts({ numerateur: [{ champ: 'montant_ttc', nb_ecarts: 6 }] });
    const r = await svcEcarts(base).s.lire(ECRAN, { type_lecture: 'facture_achat' });
    assert.equal(r.taux.length, DECLARATIONS.facture_achat.champs.length);
    assert.deepEqual(r.seuils, { vert: 95, orange: 90, min_lectures: 5 });
    assert.ok(!('seuil_min_lectures' in r), 'remplacé par seuils.min_lectures');
    for (const l of r.taux) assert.ok(!('taux_pct' in l), l.champ);
    const ttc = r.taux.find((l) => l.champ === 'montant_ttc');
    assert.deepEqual([ttc.nb_ecarts, ttc.nb_lus, ttc.taux_reussite_pct, ttc.niveau], [6, 100, 94, 'orange']);
    assert.deepEqual([r.taux.find((l) => l.champ === 'numero').taux_reussite_pct, r.taux.find((l) => l.champ === 'numero').niveau], [100, 'vert']);
    // L'outil de l'assistant passe par le MÊME service (assistant-achats.js) : même entrée, même sortie.
    const src = readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8');
    assert.match(src, /ecarts\.lire\(/);
    assert.doesNotMatch(src, /calculerTaux/);
  });
  test('RC1-2 un filtre « suivi » sur la vue taux est refusé (jamais ignoré en silence)', async () => {
    await assert.rejects(svcEcarts().s.lire(ECRAN, { type_lecture: 'facture_achat', suivi: 'tous' }), refuse(400, 'demande_invalide'));
    await assert.rejects(svcEcarts().s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', suivi: 'inconnu' }), refuse(400, 'demande_invalide'));
  });
});

describe('RC1-3 les libellés « Article : … » et la vraie adresse « Voir »', () => {
  test('RC1-3 les 8 champs de ligne commencent par « Article : » ; l\'en-tête est inchangé', () => {
    const l = DECLARATIONS.facture_achat.libelles_champs;
    assert.deepEqual(CHAMPS_FACTURE_LIGNE.map((c) => l[c]), ['Article : référence', 'Article : désignation', 'Article : quantité', 'Article : unité', 'Article : prix unitaire HT', 'Article : remise',
      'Article : montant HT', 'Article : taux de TVA']);
    assert.deepEqual([l.fournisseur, l.numero, l.date_facture, l.montant_ht, l.montant_tva, l.montant_ttc, l.type_document, l.siren],
      ['Fournisseur', 'Numéro', 'Date', 'Montant HT', 'TVA', 'Montant TTC', 'Type de document', 'SIREN']);
  });
  test('RC1-3 la route rendue par « ouvrir » existe dans js/modules/achatsfactures/ecrans.js ; chaque écart rend « <route>/<facture> », le champ et la ligne', async () => {
    assert.equal(DECLARATIONS.facture_achat.ouvrir.route, 'achatsfactures/examiner');
    const ecrans = readFileSync(new URL('../js/modules/achatsfactures/ecrans.js', import.meta.url), 'utf8');
    assert.match(ecrans, /achatsfactures\/examiner\/<id>/);
    assert.match(ecrans, /segs\[0\] === 'examiner' && !!segs\[1\]/);
    const base = baseEcarts({ suivi: false, vue: [ligneVue(1, false, { sous_objet_id: 'ligne-3', champ: 'ligne_quantite' })] });
    const r = await svcEcarts(base).s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste' });
    assert.deepEqual(r.ecarts[0].ouvrir, { route: 'achatsfactures/examiner/facture-1', champ: 'ligne_quantite', sous_objet_id: 'ligne-3' });
    assert.equal(r.ecarts[0].libelle_champ, 'Article : quantité');
  });
  test('RC1-3 un type FICTIF déclare sa propre route et l\'écart la rend (le socle ne connaît aucun écran)', async () => {
    const decl = { ...DECLARATIONS, doc_essai: { historique: 'propre', objet_type: 'document', champs: ['titre'], libelles_champs: { titre: 'Titre' }, ouvrir: { route: 'essai/document', parametre: 'document', mise_en_evidence: 'champ' } } };
    const base = baseEcarts({ suivi: false, vue: [ligneVue(1, false, { type_lecture: 'doc_essai', objet_id: 'doc 7', champ: 'titre' })] });
    const r = await svcEcarts(base, { declarations: decl }).s.lire(ECRAN, { type_lecture: 'doc_essai', vue: 'liste' });
    assert.equal(r.ecarts[0].ouvrir.route, 'essai/document/doc%207');
  });
});

describe('RC1-4 la liste « À regarder / Traités »', () => {
  test('RC1-4 un écart sans rien est « à regarder » ; « Ignoré » le rend « traité » avec sa phrase ; rattaché à E1 : traité avec erreur_numero 1 ; « Remettre à regarder » : de nouveau à regarder', async () => {
    const vue = [ligneVue(1, false), ligneVue(2, false, { _rattache: 1 })];
    const base = baseEcarts({ vue });
    const p = svcEcarts(base);
    let r = await p.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', pourquoi: 'toutes', suivi: 'tous' });
    const de = (id) => r.ecarts.find((e) => e.ecart_id === id).suivi;
    assert.deepEqual(de(vue[0].ecart_id), { etat: 'a_regarder', geste: null, phrase: null, par: null, le: null, erreur_numero: null });
    assert.deepEqual([de(vue[1].ecart_id).etat, de(vue[1].ecart_id).erreur_numero], ['traite', 1]);
    const a = await p.s.executer(ECRAN, { action: ACTION_ACQUITTER, source_ecart: 'factures_corrections', ecart_id: vue[0].ecart_id, geste: 'ignore', phrase: 'Facture de test' });
    assert.deepEqual([a.ok, a.suivi.etat, a.suivi.geste, a.suivi.phrase], [true, 'traite', 'ignore', 'Facture de test']);
    r = await p.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', pourquoi: 'toutes', suivi: 'tous' });
    assert.equal(de(vue[0].ecart_id).etat, 'traite');
    const b = await p.s.executer(ECRAN, { action: ACTION_ACQUITTER, source_ecart: 'factures_corrections', ecart_id: vue[0].ecart_id, geste: 'remis_a_regarder' });
    assert.equal(b.suivi.etat, 'a_regarder');
  });
  test('RC1-4 « traites » et « tous » filtrent juste ; défaut « à regarder » ; compteurs justes et indépendants de la limite', async () => {
    const vue = [ligneVue(1, false), ligneVue(2, true), ligneVue(3, true), ligneVue(4, false)];
    const p = svcEcarts(baseEcarts({ vue }));
    const lire = (sur) => p.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', ...sur });
    const parDefaut = await lire({});
    assert.deepEqual([parDefaut.suivi, parDefaut.suivi_installe], ['a_regarder', true]);
    assert.deepEqual(parDefaut.ecarts.map((e) => e.objet_id), ['facture-4', 'facture-1']);
    assert.deepEqual((await lire({ suivi: 'traites' })).ecarts.map((e) => e.objet_id), ['facture-3', 'facture-2']);
    assert.equal((await lire({ suivi: 'tous' })).ecarts.length, 4);
    assert.deepEqual((await lire({ limite: 1 })).compteurs, { a_regarder: 2, traites: 2 });
  });
  test('RC1-4 201 écarts dont les 200 plus récents sont traités : « à regarder » rend bien le 201e (filtre AVANT la limite, dans la requête)', async () => {
    const vue = [ligneVue(0, false), ...Array.from({ length: 200 }, (_, i) => ligneVue(i + 1, true))];
    const p = svcEcarts(baseEcarts({ vue }));
    const r = await p.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste' });
    assert.deepEqual(r.ecarts.map((e) => e.objet_id), ['facture-0']);
    assert.deepEqual(r.compteurs, { a_regarder: 1, traites: 200 });
    const q = p.base.journal.find((j) => j.sql.includes('limit $8'));
    assert.ok(q.sql.indexOf("$7::text = 'a_regarder'") < q.sql.indexOf('limit $8'), 'le filtre « suivi » est dans la requête, avant la limite');
    assert.deepEqual(q.valeurs.slice(6), ['a_regarder', 200]);
    const c = p.base.journal.find((j) => j.sql.includes('count(*) filter'));
    assert.doesNotMatch(c.sql, /limit/);
    assert.deepEqual(c.valeurs, q.valeurs.slice(0, 6), 'les compteurs ont les MÊMES filtres');
  });
  test('RC1-4 base sans 107 : suivi_installe faux, la liste entière, le suivi et les compteurs « pas encore installé », aucune requête de 107, aucune erreur', async () => {
    const vue = [ligneVue(1, true), ligneVue(2, false)];
    const p = svcEcarts(baseEcarts({ suivi: false, vue }));
    const r = await p.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', suivi: 'traites' });
    assert.equal(r.suivi_installe, false);
    assert.equal(r.ecarts.length, 2, 'le filtre est ignoré seulement dans ce cas');
    const manque = { valeur: null, raison: 'suivi_non_installe', message: 'Suivi des écarts pas encore installé : tous sont montrés.' };
    assert.deepEqual(r.compteurs, manque);
    for (const e of r.ecarts) assert.deepEqual(e.suivi, manque);
    assert.equal(MESSAGES_ECARTS.suivi_non_installe, manque.message);
    assert.ok(!p.base.sqls().some((q) => /v_ecarts_suivi|ecarts_acquittements/.test(q) && !q.includes('to_regclass')));
  });
  test('RC1-4 le taux ne change pas après un acquittement : aucune requête du taux ne lit le suivi ni les acquittements', () => {
    for (const q of [SQL_NUMERATEUR, SQL_NUMERATEUR_PAR_ENTITE, SQL_LUS_ENTETE, SQL_LUS_LIGNES]) assert.doesNotMatch(q, /suivi|acquittement/);
  });
});

describe('RC1-5 ecarts_acquitter : Jérôme seul, contrôlé avant tout', () => {
  const DEMANDE = { action: ACTION_ACQUITTER, source_ecart: 'factures_corrections', ecart_id: E1, geste: 'resolu' };
  test('RC1-5 403 voie_refusee pour l\'éditeur d\'un client, un lecteur, un jeton de bot, un assistant d\'un autre compte, n8n ; même avec une clé inconnue ; ni configuration ni base', async () => {
    for (const [nom, appelant] of Object.entries(CINQ_REFUSES)) {
      for (const demande of [DEMANDE, { ...DEMANDE, intrus: 1 }, { action: ACTION_ACQUITTER }]) {
        const p = svcEcarts();
        await assert.rejects(p.s.executer(appelant, demande), refuse(403, 'voie_refusee'), nom);
        assert.equal(p.lectures.n, 0, `${nom} : la configuration n'est pas lue`);
        assert.equal(p.base.journal.length, 0, `${nom} : la base n'est pas ouverte`);
      }
      const q = svcEcarts();
      await assert.rejects(q.s.acquitter(appelant, DEMANDE), refuse(403, 'voie_refusee'), `${nom} (méthode)`);
    }
  });
  test('RC1-5 un assistant de Jérôme avec le profil lecture (ou sans profil) : refusé ; ecriture et complet : permis', async () => {
    for (const profil of ['lecture', undefined]) {
      const p = svcEcarts();
      await assert.rejects(p.s.executer({ voie: 'assistant_claude', utilisateur: PROPRIETAIRE, profil }, DEMANDE), refuse(403, 'profil_insuffisant'));
      assert.equal(p.base.journal.length, 0);
    }
    for (const profil of ['ecriture', 'complet']) {
      const p = svcEcarts(baseEcarts({ vue: [ligneVue(1, false, { ecart_id: E1 })] }));
      assert.equal((await p.s.executer({ voie: 'assistant_chatgpt', utilisateur: PROPRIETAIRE, profil }, DEMANDE)).ok, true, profil);
    }
  });
  test('RC1-5 par la route /action, la liste réservée n\'est lue qu\'UNE fois (un seul contrôle d\'identité)', async () => {
    let lus = 0;
    const base = baseEcarts({ vue: [ligneVue(1, false, { ecart_id: E1 })] });
    const s = creerServiceEcarts({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesJerome: async () => { lus += 1; return [PROPRIETAIRE]; }, maintenant: () => MAINTENANT });
    assert.equal((await s.executer(ECRAN, DEMANDE)).ok, true);
    assert.equal(lus, 1);
  });
  test('RC1-5 essai à blanc refusé ; les trois autres actions gardent leur ordre (clé inconnue : 400 avant l\'identité)', async () => {
    await assert.rejects(svcEcarts().s.executer({ ...ECRAN, aBlanc: true }, DEMANDE), refuse(400, 'demande_invalide'));
    await assert.rejects(svcEcarts().s.executer({ voie: 'navigateur', email: EDITEUR }, { action: LIRE_ECARTS, intrus: 1 }), refuse(400, 'demande_invalide'));
  });
});

describe('RC1-6 ecarts_acquitter : les refus et l\'inchangé', () => {
  const demande = (sur = {}) => ({ action: ACTION_ACQUITTER, source_ecart: 'factures_corrections', ecart_id: E1, geste: 'resolu', ...sur });
  const avecEcart = () => svcEcarts(baseEcarts({ vue: [ligneVue(1, false, { ecart_id: E1 })] }));
  test('RC1-6 écart inconnu : 404 ; même geste deux fois : inchange, rien d\'écrit ; « Remettre à regarder » sans acquittement : 409', async () => {
    await assert.rejects(avecEcart().s.executer(ECRAN, demande({ ecart_id: INCONNU })), refuse(404, 'ecart_introuvable'));
    const p = avecEcart();
    assert.equal((await p.s.executer(ECRAN, demande())).inchange, undefined);
    const deux = await p.s.executer(ECRAN, demande());
    assert.deepEqual([deux.ok, deux.inchange, deux.suivi.geste], [true, true, 'resolu']);
    assert.equal(p.base.inserts.length, 1);
    await assert.rejects(avecEcart().s.executer(ECRAN, demande({ geste: 'remis_a_regarder' })), refuse(409, 'rien_a_remettre'));
    // Le verrou de l'écart est pris AVANT de lire le dernier geste (même clé que la base).
    const v = p.base.journal.findIndex((j) => j.sql.includes('pg_advisory_xact_lock'));
    assert.ok(v >= 0 && v < p.base.journal.findIndex((j) => j.sql.startsWith('select a.geste')));
    assert.equal(p.base.journal[v].valeurs[0], `ecarts_acquittements|${ESPACE}|factures_corrections|${E1}`);
    // Un identifiant écrit en MAJUSCULES : la clé est en minuscules, comme `ecart_id::text` dans la base (même verrou).
    const m = avecEcart();
    await m.s.executer(ECRAN, demande({ ecart_id: INCONNU.toUpperCase() })).catch(() => {});
    assert.equal(m.base.journal.find((j) => j.sql.includes('pg_advisory_xact_lock')).valeurs[0], `ecarts_acquittements|${ESPACE}|factures_corrections|${INCONNU}`);
  });
  test('RC1-6 base sans 107 : 503 non_installe AVANT toute écriture, avec le texte du brief', async () => {
    const p = svcEcarts(baseEcarts({ suivi: false, vue: [ligneVue(1, false, { ecart_id: E1 })] }));
    await assert.rejects(p.s.executer(ECRAN, demande()), (e) => refuse(503, 'non_installe')(e) && e.message === 'L\'acquittement des écarts n\'est pas encore installé dans cette base.');
    assert.ok(!p.base.sqls().some((q) => /^insert/.test(q)));
  });
  test('RC1-6 phrase de 301 caractères, à espace de bord, avec un caractère de contrôle ; geste ou source hors liste ; identifiant pas un uuid : 400, base jamais ouverte ; 300 caractères acceptés', async () => {
    for (const sur of [{ phrase: 'x'.repeat(301) }, { phrase: ' x' }, { phrase: 'a\nb' }, { phrase: '' }, { geste: 'efface' }, { source_ecart: 'courrier' }, { ecart_id: 'pas-un-uuid' }]) {
      const p = avecEcart();
      await assert.rejects(p.s.executer(ECRAN, demande(sur)), refuse(400, 'demande_invalide'), JSON.stringify(sur).slice(0, 40));
      assert.equal(p.base.ouvertures(), 0);
    }
    const p = avecEcart();
    assert.equal((await p.s.executer(ECRAN, demande({ phrase: 'x'.repeat(300) }))).ok, true);
    assert.equal(p.base.inserts[0][3], 'x'.repeat(300));
  });
});

// ------------------------------------------------------------------ faux PostgreSQL du registre (avec ou sans 107)
const etat = (sur = {}) => ({
  erreur_id: ID1, numero: 1, libelle: 'Montant TTC lu de travers', type_lecture: 'facture_achat', champ: 'montant_ttc', entite_id: null, detectee_le: '2026-12-02', statut: 'ouverte', cycle_courant: 1,
  nb_cas: 0, nb_cas_apres_correctif: 0, nb_recidives: 0, derniere_reapparition_le: null, premiere_lecture_apres_correctif: null, correctif_ordre: null, correctif_type: null, correctif_ref: null,
  correctif_description: null, mis_en_ligne_le: null, correctif_note_par: null, correctif_note_le: null, classee_le: null, prise_en_compte_le: null, ...sur,
});
const revenue = (sur = {}) => etat({ statut: 'reapparue', cycle_courant: 2, nb_cas: 2, nb_cas_apres_correctif: 1, nb_recidives: 1, derniere_reapparition_le: '2026-12-12T10:00:00Z', correctif_ordre: '3',
  correctif_type: 'code', correctif_description: 'x', mis_en_ligne_le: '2026-12-05', ...sur });
function baseErreurs({ suivi = true, etats = [etat()], gestes = [] } = {}) {
  const journal = [];
  const ecrits = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL.SQL_INSTALLE) return { rows: [{ installe: true, suivi_installe: suivi }] };
      if (sql === SQL.SQL_VERROU) return { rows: [{}] };
      if (sql === SQL.SQL_ID_PAR_NUMERO) { const e = etats.find((x) => x.numero === valeurs[0]); return { rows: e ? [{ erreur_id: e.erreur_id }] : [] }; }
      const sansPrise = (x) => !suivi || !x.prise_en_compte_le;
      const brut = (x) => (suivi ? x : Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith('prise_en_compte'))));
      if (sql === (suivi ? SQL.SQL_ETAT_TOUS_SUIVI : SQL.SQL_ETAT_TOUS)) return { rows: etats.map(brut) };
      if (sql === (suivi ? SQL.SQL_ETAT_PAR_NUMERO_SUIVI : SQL.SQL_ETAT_PAR_NUMERO)) return { rows: etats.filter((x) => x.numero === valeurs[0]).map(brut) };
      if (sql === (suivi ? SQL.SQL_ETAT_PAR_ID_SUIVI : SQL.SQL_ETAT_PAR_ID)) return { rows: etats.filter((x) => x.erreur_id === valeurs[0]).map(brut) };
      if (sql === (suivi ? SQL.SQL_ALERTE_SUIVI : SQL.SQL_ALERTE)) return { rows: etats.filter((x) => x.statut === 'reapparue' && sansPrise(x)).map((x) => ({ numero: x.numero })) };
      if (sql === (suivi ? SQL.SQL_ALERTE_DETAIL_SUIVI : SQL.SQL_ALERTE_DETAIL)) {
        return { rows: etats.filter((x) => x.statut === 'reapparue' && sansPrise(x)).map((x) => ({ numero: x.numero, libelle: x.libelle, mis_en_ligne_le: x.mis_en_ligne_le, nb_cas_apres_correctif: x.nb_cas_apres_correctif })) };
      }
      if (sql === SQL.SQL_GESTES) return { rows: gestes };
      if (sql === SQL.SQL_CAS) return { rows: [] };
      if (sql === SQL.SQL_CONSTATER) { ecrits.push(['constat', valeurs[0]]); return { rows: [{ ecrit: false }] }; }
      if (sql === SQL.SQL_DATE_PRECEDENTE) return { rows: [{ precedente: null }] };
      if (sql === SQL.SQL_CAS_APRES) return { rows: [] };
      if (sql === SQL.SQL_AJOUT_GESTE) {
        ecrits.push(['geste', valeurs]);
        const e = etats.find((x) => x.erreur_id === valeurs[0]);
        if (valeurs[1] === 'pris_en_compte') { e.prise_en_compte_le = '2026-12-15T10:00:00Z'; e.prise_en_compte_par = PROPRIETAIRE; e.prise_en_compte_phrase = valeurs[4]; }
        if (valeurs[1] === 'correctif_note') Object.assign(e, { statut: 'corrigee', prise_en_compte_le: null });
        if (valeurs[1] === 'classee_sans_suite') Object.assign(e, { statut: 'classee_sans_suite', prise_en_compte_le: null });
        gestes.push({ geste: valeurs[1], cycle: e.cycle_courant, par: PROPRIETAIRE, quand: '2026-12-15T10:00:00Z', jour: '2026-12-15', voie: 'ecran', description: valeurs[4] });
        return { rows: [] };
      }
      if (sql.includes('public.fournisseurs')) return { rows: [] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, ecrits, sqls: () => journal.map((j) => j.sql) };
}
function svcErreurs(base = baseErreurs()) {
  const lectures = { n: 0 };
  const s = creerServiceErreurs({ lireConfiguration: async () => { lectures.n += 1; return CONFIG; }, ouvrirConnexion: base.ouvrir, comptesJerome: [PROPRIETAIRE], maintenant: () => MAINTENANT });
  return { s, base, lectures };
}

describe('RC1-7 erreurs_prendre_en_compte', () => {
  test('RC1-7 sur une erreur revenue : l\'alerte passe de 1 à 0, le statut reste « Revenue », la fiche (gestes et frise) montre le geste ; la trace d\'un retour en retard est rattrapée AVANT le geste', async () => {
    const histoire = [
      { geste: 'correctif_note', cycle: 1, par: PROPRIETAIRE, quand: '2026-12-05T10:00:00Z', jour: '2026-12-05', voie: 'ecran', correctif_type: 'code', mis_en_ligne_le: '2026-12-05', description: 'x' },
      { geste: 'reapparue', cycle: 2, par: null, quand: '2026-12-12T10:00:00Z', jour: '2026-12-12', voie: null, description: null },
    ];
    const p = svcErreurs(baseErreurs({ etats: [revenue()], gestes: histoire }));
    assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 1);
    const r = await p.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1, description: 'On le sait' });
    assert.deepEqual([r.ok, r.statut.mot, r.statut.code, r.alerte.nombre], [true, 'Revenue', 'reapparue', 0]);
    assert.match(r.erreur.prise_en_compte.texte, /^Prise en compte le 15\/12 : pas de correctif pour l'instant\.$/);
    assert.equal(r.erreur.prise_en_compte_le, '2026-12-15T10:00:00.000Z');
    const ordre = p.base.ecrits.map(([k, v]) => (k === 'geste' ? v[1] : k));
    assert.deepEqual(ordre.slice(0, 2), ['constat', 'pris_en_compte'], 'le constat AVANT le geste');
    assert.equal(ordre.filter((k) => k === 'pris_en_compte').length, 1);
    assert.deepEqual(p.base.ecrits[1][1], [ID1, 'pris_en_compte', null, null, 'On le sait', null]);
    const fiche = await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 });
    assert.ok(fiche.gestes.some((g) => g.geste === 'pris_en_compte'));
    assert.equal(fiche.cycles.at(-1).pris_en_compte_le, '2026-12-15');
    assert.equal(fiche.alerte.nombre, 0);
  });
  test('RC1-7 erreur ignorée (classée) ou corrigée : refus lisible (409) ; deux fois : inchange, rien d\'écrit', async () => {
    await assert.rejects(svcErreurs(baseErreurs({ etats: [etat({ statut: 'classee_sans_suite' })] })).s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }),
      (e) => refuse(409, 'erreur_classee')(e) && e.message === 'Cette erreur est ignorée : rouvre-la d\'abord.');
    await assert.rejects(svcErreurs(baseErreurs({ etats: [etat({ statut: 'corrigee', correctif_ordre: '3' })] })).s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }),
      (e) => refuse(409, 'erreur_rien_a_prendre_en_compte')(e) && e.message === 'Cette erreur est corrigée : rien à prendre en compte.');
    const p = svcErreurs(baseErreurs({ etats: [revenue()] }));
    await p.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 });
    const deux = await p.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 });
    assert.equal(deux.inchange, true);
    assert.equal(p.base.ecrits.filter(([k]) => k === 'geste').length, 1);
    // Une prise en compte faite quand l'erreur était « ouverte » : acceptée (la base la périme au prochain correctif : test SQL 107).
    assert.equal((await svcErreurs(baseErreurs({ etats: [etat()] })).s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 })).statut.mot, 'Ouverte');
  });
  test('RC1-7 après un nouveau correctif daté, l\'alerte peut se rallumer : la prise en compte n\'est plus en vigueur (définition de la base, vue v_erreurs_connues_suivi)', async () => {
    const p = svcErreurs(baseErreurs({ etats: [revenue({ prise_en_compte_le: '2026-12-14T10:00:00Z' })] }));
    assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 0);
    await p.s.executer(ECRAN, { action: 'erreurs_noter_correctif', numero: 1, correctif_type: 'code', description: 'Nouveau', mis_en_ligne_le: '2026-12-15' });
    assert.equal((await p.s.lire(ECRAN, {})).erreurs[0].prise_en_compte_le, null);
    assert.match(SQL.SQL_ALERTE_SUIVI, /not exists \(select 1 from public\.v_erreurs_connues_suivi/);
  });
  test('RC1-7 refusé (403 voie_refusee, avant les clés, ni configuration ni base) pour les cinq appelants ; profil lecture refusé', async () => {
    for (const [nom, appelant] of Object.entries(CINQ_REFUSES)) {
      for (const demande of [{ action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }, { action: ACTION_PRENDRE_EN_COMPTE, intrus: 1 }]) {
        const p = svcErreurs();
        await assert.rejects(p.s.executer(appelant, demande), refuse(403, 'voie_refusee'), nom);
        assert.equal(p.lectures.n + p.base.journal.length, 0, nom);
      }
    }
    const p = svcErreurs();
    await assert.rejects(p.s.executer({ voie: 'assistant_claude', utilisateur: PROPRIETAIRE, profil: 'lecture' }, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }), refuse(403, 'profil_insuffisant'));
    assert.equal(p.base.journal.length, 0);
  });
  test('RC1-7 base sans 107 : 503 non_installe sans rien écrire ; le reste du registre (liste, fiche, correctif) marche comme avant, avec les requêtes d\'avant', async () => {
    const base = baseErreurs({ suivi: false, etats: [revenue()] });
    const p = svcErreurs(base);
    await assert.rejects(p.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }), refuse(503, 'non_installe'));
    assert.equal(base.ecrits.length, 0);
    const liste = await p.s.lire(ECRAN, {});
    assert.deepEqual([liste.alerte.nombre, liste.erreurs[0].prise_en_compte_le, liste.erreurs[0].statut.mot], [1, null, 'Revenue']);
    assert.equal((await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).alerte.nombre, 1);
    assert.equal((await p.s.executer(ECRAN, { action: 'erreurs_noter_correctif', numero: 1, correctif_type: 'code', description: 'x' })).ok, true);
    assert.ok(!base.sqls().some((q) => /v_erreurs_connues_suivi/.test(q) && q !== SQL.SQL_INSTALLE), 'aucune requête de 107');
  });
});

describe('RC1-8 l\'alerte : même nombre partout, éteinte par Résolu, Ignoré, Pris en compte', () => {
  test('RC1-8 même nombre d\'alertes par la vue liste, la vue fiche et la vue alerte (une revenue prise en compte, une revenue pas encore, une ouverte)', async () => {
    const etats = [revenue({ erreur_id: ID1, numero: 1 }), revenue({ erreur_id: ID2, numero: 2, libelle: 'Montant HT', prise_en_compte_le: '2026-12-14T10:00:00Z' }), etat({ erreur_id: ID3, numero: 3 })];
    const p = svcErreurs(baseErreurs({ etats }));
    const liste = await p.s.lire(ECRAN, {});
    const fiche = await p.s.lire(ECRAN, { vue: 'fiche', numero: 3 });
    const alerte = await p.s.lire(ECRAN, { vue: 'alerte' });
    for (const r of [liste, fiche, alerte]) assert.deepEqual([r.alerte.nombre, r.alerte.numeros, r.alerte.message], [1, [1], '1 erreur corrigée est revenue : E1.']);
    assert.deepEqual(alerte.alerte.erreurs, [{ numero: 1, libelle: 'Montant TTC lu de travers', mis_en_ligne_le: '2026-12-05', nb_cas_apres_correctif: 1 }]);
    assert.deepEqual(Object.keys(alerte).sort(), ['alerte', 'installe', 'vue']);
  });
  test('RC1-8 « Résolu » (correctif daté) et « Ignoré » (classée) éteignent l\'alerte', async () => {
    const p = svcErreurs(baseErreurs({ etats: [revenue()] }));
    const r = await p.s.executer(ECRAN, { action: 'erreurs_noter_correctif', numero: 1, correctif_type: 'code', description: 'Résolu', mis_en_ligne_le: '2026-12-15' });
    assert.equal(r.alerte.nombre, 0);
    const q = svcErreurs(baseErreurs({ etats: [revenue()] }));
    await q.s.executer(ECRAN, { action: 'erreurs_classer_sans_suite', numero: 1 });
    assert.equal((await q.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 0);
  });
  test('RC1-8 la vue alerte refuse toute autre clé et les cinq appelants ; aucun e-mail : aucun appel de messagerie dans le code touché', async () => {
    for (const sur of [{ numero: 1 }, { statut: 'toutes' }, { limite: 5 }, { type_lecture: 'facture_achat' }]) {
      const p = svcErreurs();
      await assert.rejects(p.s.lire(ECRAN, { vue: 'alerte', ...sur }), refuse(400, 'demande_invalide'), JSON.stringify(sur));
      assert.equal(p.base.journal.length, 0);
    }
    for (const [nom, appelant] of Object.entries(CINQ_REFUSES)) {
      const p = svcErreurs();
      await assert.rejects(p.s.executer(appelant, { action: LIRE_ERREURS, vue: 'alerte' }), refuse(403, 'voie_refusee'), nom);
      assert.equal(p.base.journal.length, 0);
    }
    for (const f of ['base/erreurs-connues.js', 'base/erreurs-connues-sql.js', 'base/ecarts-lecture.js']) {
      assert.doesNotMatch(readFileSync(new URL(`../functions/src/${f}`, import.meta.url), 'utf8'), /sendMail|nodemailer|gmail|smtp|envoyerEmail|envoyerMail/i, f);
    }
  });
});

describe('RC1-9 bis les mots « Revenue » et « Ignorée » (les codes restent)', () => {
  test('RC1-9 bis STATUTS : « Revenue » ▲ et « Ignorée » – ; aucun texte du registre ne dit « réapparu » ni « classée sans suite »', () => {
    assert.deepEqual([SQL.STATUTS.reapparue.code, SQL.STATUTS.reapparue.mot, SQL.STATUTS.reapparue.symbole], ['reapparue', 'Revenue', '▲']);
    assert.equal(SQL.STATUTS.reapparue.phrase, 'Revenue : au moins un écart rattaché a été lu depuis la mise en ligne du correctif.');
    assert.deepEqual([SQL.STATUTS.classee_sans_suite.code, SQL.STATUTS.classee_sans_suite.mot, SQL.STATUTS.classee_sans_suite.phrase], ['classee_sans_suite', 'Ignorée', 'Ignorée : on ne la suit plus.']);
    for (const m of [...Object.values(SQL.MESSAGES), ...Object.values(SQL.STATUTS).flatMap((s) => [s.mot, s.phrase])]) assert.doesNotMatch(m, /apparu|classée sans suite/i, m);
    assert.equal(ACTIONS_ERREURS.length, 7);
  });
});

describe('RC1-10 les deux outils de l\'assistant (45 → 47)', () => {
  const JEROME = COMPTES_BASE[0];
  test('RC1-10 68 outils (C5-2 : + 9 écritures des articles ; 47 avec R-C1, + 3 lectures des articles de C5-1, + 3 outils de l\'ordre en bloc de 112) ; les deux nouveaux suivent rouvrir_erreur ; stricts ; profils écriture ; schémas ; descriptions sans « taux d\'erreur », sans prénom, « réservé », NON_ANNULABLE', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(rouvrir_erreur);
    assert.deepEqual([OUTILS_ACHATS[i + 1], OUTILS_ACHATS[i + 2]], [acquitter_ecart_lecture, prendre_en_compte_erreur]);
    for (const o of [acquitter_ecart_lecture, prendre_en_compte_erreur]) {
      assert.equal(o.stricte, true, o.nom);
      assert.deepEqual([...o.profils], [...PROFILS_ECRITURE_ACHATS], o.nom);
      assert.match(o.description, /réservé/i, o.nom);
      assert.match(o.description, /propriétaire de la maison/, o.nom);
      assert.match(o.description, /restaurer_depuis_audit ne l'annule pas\.$/, o.nom);
    }
    assert.deepEqual(Object.keys(acquitter_ecart_lecture.schema).sort(), ['ecartId', 'geste', 'phrase', 'sourceEcart']);
    assert.deepEqual(Object.keys(prendre_en_compte_erreur.schema).sort(), ['description', 'numero']);
    for (const o of [acquitter_ecart_lecture, prendre_en_compte_erreur, lire_ecarts_lecture, lire_erreurs_connues, changer_cause_ecart_lecture]) {
      for (const m of [o.description, ...Object.values(o.schema).map((z) => z.description ?? '')]) {
        assert.doesNotMatch(m, /taux d'erreur/i, o.nom);
        assert.doesNotMatch(m, /J[ée]r[ôo]me|@|réapparu/i, o.nom);   // le CODE `reapparue` reste ; le mot montré est « Revenue »
      }
    }
    assert.match(lire_ecarts_lecture.description, /TAUX DE RÉUSSITE/);
    assert.match(lire_ecarts_lecture.description, /vert à partir de 95 %, orange de 90 à 95 %, rouge sous 90 %/);
    assert.match(lire_ecarts_lecture.description, /Réglages › Lecture IA/);
    assert.match(rouvrir_erreur.description, /ignorée \(classée sans suite\)/);   // le mot montré « Ignorée » ET le code d'avant
  });
  test('RC1-10 réservés à Jérôme côté serveur : un autre compte autorisé reçoit un refus, la base n\'écrit rien ; le compte de Jérôme passe jusqu\'au service', async () => {
    const ecrites = [];
    const base = fausseBaseAchats({
      panne: (sql) => {
        if (sql.includes('to_regclass')) return { rows: [{ installe: true, suivi_installe: false }] };
        if (/^insert/.test(sql)) { ecrites.push(sql); return { rows: [] }; }
        return null;
      },
    });
    const autre = serviceAchats({ base, comptes: [EMAIL] });
    for (const [o, args] of [[acquitter_ecart_lecture, { sourceEcart: 'factures_corrections', ecartId: E1, geste: 'resolu' }], [prendre_en_compte_erreur, { numero: 1 }]]) {
      await assert.rejects(o.executer({ email: EMAIL, args, achats: () => autre.s, profil: 'complet', acteur: 'claude-ai-essai' }), (x) => x.code === 'voie_refusee', o.nom);
      await assert.rejects(o.executer({ email: JEROME, args, achats: () => serviceAchats({ base, comptes: [JEROME] }).s, profil: 'lecture', acteur: 'claude-ai-essai' }), (x) => x.code === 'profil_insuffisant', `${o.nom} lecture`);
      // Jérôme, profil écriture : le service est atteint (ici la base de l'essai n'a pas 107 : « pas encore installé »), jamais un refus d'accès.
      await assert.rejects(o.executer({ email: JEROME, args, achats: () => serviceAchats({ base, comptes: [JEROME] }).s, profil: 'ecriture', acteur: 'claude-ai-essai' }), (x) => x.code === 'non_installe', `${o.nom} Jérôme`);
    }
    assert.equal(ecrites.length, 0);
  });
});

describe('RC1-11 la porte HTTP : les deux actions passent par /action ; la table et les deux vues de 107 sont illisibles en direct', () => {
  const reponse = () => ({
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
  });
  async function appelerHttp(g, methode, url, { entetes = {}, corps } = {}) {
    const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
    const res = reponse();
    await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
    return res;
  }
  test('RC1-11 ecarts_acquitter et erreurs_prendre_en_compte servis à Jérôme à l\'écran ; un autre compte : 403 ; ecarts_acquittements, v_ecarts_suivi, v_erreurs_connues_suivi : 403 en direct, base jamais ouverte', async () => {
    const bE = baseEcarts({ vue: [ligneVue(1, false, { ecart_id: E1 })] });
    const bR = baseErreurs({ etats: [revenue()] });
    const porte = (email) => creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), ouvrirConnexion: async (c) => ((await bE.ouvrir(c))), originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async () => true,
      servicesEcran: [creerServiceEcarts({ lireConfiguration: async () => CONFIG, ouvrirConnexion: bE.ouvrir, comptesJerome: [PROPRIETAIRE], maintenant: () => MAINTENANT }),
        creerServiceErreurs({ lireConfiguration: async () => CONFIG, ouvrirConnexion: bR.ouvrir, comptesJerome: [PROPRIETAIRE], maintenant: () => MAINTENANT })],
    });
    const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
    const g = porte(PROPRIETAIRE);
    const a = await appelerHttp(g, 'POST', `/action/${ACTION_ACQUITTER}`, { entetes: NAV, corps: { source_ecart: 'factures_corrections', ecart_id: E1, geste: 'resolu' } });
    assert.deepEqual([a.statut, a.json().ok], [200, true]);
    const b = await appelerHttp(g, 'POST', `/action/${ACTION_PRENDRE_EN_COMPTE}`, { entetes: NAV, corps: { numero: 1 } });
    assert.deepEqual([b.statut, b.json().ok], [200, true]);
    const autre = porte(EDITEUR);
    assert.equal((await appelerHttp(autre, 'POST', `/action/${ACTION_ACQUITTER}`, { entetes: NAV, corps: { source_ecart: 'factures_corrections', ecart_id: E1, geste: 'resolu' } })).statut, 403);
    assert.equal((await appelerHttp(autre, 'POST', `/action/${ACTION_PRENDRE_EN_COMPTE}`, { entetes: NAV, corps: { numero: 1 } })).statut, 403);
    const avant = bE.journal.length + bR.journal.length;
    for (const nom of ['ecarts_acquittements', 'v_ecarts_suivi', 'v_erreurs_connues_suivi', 'v_erreurs_connues_rallumage']) {   // RC1B-20 : la vue neuve de 116 aussi
      for (const methode of ['GET', 'POST', 'PATCH', 'DELETE']) assert.equal((await appelerHttp(g, methode, `/rest/v1/${nom}?select=id`, { entetes: NAV, corps: {} })).statut, 403, `${methode} ${nom}`);
      assert.equal((await appelerHttp(g, 'POST', `/rest/v1/rpc/${nom}`, { entetes: NAV, corps: {} })).statut, 403, `rpc ${nom}`);
    }
    assert.equal(bE.journal.length + bR.journal.length, avant);
  });
});

describe('RC1-9 ter les requêtes du serveur sont celles que rejoue le test SQL 107 (section j)', () => {
  const sqlDuTest = readFileSync(new URL('../outils/base/tests/107_lecture_ia_acquittements.sql', import.meta.url), 'utf8');
  const bloc = (nom) => {
    const m = sqlDuTest.match(new RegExp(`-- DECL-SQL-DEBUT ${nom}\\nprepare [a-z_]+(?: \\([^)]*\\))? as\\n([\\s\\S]*?);\\n-- DECL-SQL-FIN ${nom}`));
    assert.ok(m, `bloc ${nom} introuvable dans le test SQL`);
    return m[1];
  };
  const net = (x) => x.replace(/\s+/g, ' ').trim();
  test('RC1-9 ter SQL_INSTALLE (écarts et registre), liste suivie, compteurs, suivi d\'un écart, états suivis, alertes : même texte (aux blancs près) que le test SQL', () => {
    const paires = {
      ecarts_installe: SQL_INSTALLE_ECARTS, erreurs_installe: SQL.SQL_INSTALLE, liste_suivi: SQL_LISTE_SUIVI, compteurs: SQL_COMPTEURS, suivi_un: SQL_SUIVI_UN,
      etat_tous_suivi: SQL.SQL_ETAT_TOUS_SUIVI, etat_par_numero_suivi: SQL.SQL_ETAT_PAR_NUMERO_SUIVI, etat_par_id_suivi: SQL.SQL_ETAT_PAR_ID_SUIVI,
      alerte: SQL.SQL_ALERTE, alerte_suivi: SQL.SQL_ALERTE_SUIVI, alerte_detail: SQL.SQL_ALERTE_DETAIL, alerte_detail_suivi: SQL.SQL_ALERTE_DETAIL_SUIVI,
    };
    for (const [nom, texte] of Object.entries(paires)) assert.equal(net(texte), net(bloc(nom)), nom);
  });
  test('RC1-9 ter le suivi n\'est « installé » que si porte lit aussi ce que lisent les vues de 107 (092-revenir joué seul : « pas encore installé »)', () => {
    for (const t of ['v_ecarts_suivi', 'ecarts_acquittements', 'erreurs_connues_ecarts', 'erreurs_connues']) assert.match(SQL_INSTALLE_ECARTS, new RegExp(`has_table_privilege\\(to_regclass\\('public\\.${t}'\\)`), t);
    for (const t of ['v_erreurs_connues_suivi', 'erreurs_connues_journal', 'erreurs_connues']) assert.match(SQL.SQL_INSTALLE, new RegExp(`has_table_privilege\\(to_regclass\\('public\\.${t}'\\)`), t);
  });
});

describe('RC1B-21 les requêtes de 116 sont celles que rejoue le test SQL 116 ; celles d\'avant ne bougent pas', () => {
  const sqlDuTest = readFileSync(new URL('../outils/base/tests/116_erreurs_rallumage.sql', import.meta.url), 'utf8');
  const bloc = (nom) => {
    const m = sqlDuTest.match(new RegExp(`-- DECL-SQL-DEBUT ${nom}\\nprepare [a-z_]+(?: \\([^)]*\\))? as\\n([\\s\\S]*?);\\n-- DECL-SQL-FIN ${nom}`));
    assert.ok(m, `bloc ${nom} introuvable dans le test SQL 116`);
    return m[1];
  };
  const net = (x) => x.replace(/\s+/g, ' ').trim();
  test('RC1B-21 les trois *_RALLUMAGE, SQL_INSTALLE et SQL_ALERTE_SUIVI : même texte (aux blancs près) que le test SQL 116', () => {
    const paires = { etat_tous_rallumage: SQL.SQL_ETAT_TOUS_RALLUMAGE, etat_par_numero_rallumage: SQL.SQL_ETAT_PAR_NUMERO_RALLUMAGE, etat_par_id_rallumage: SQL.SQL_ETAT_PAR_ID_RALLUMAGE,
      erreurs_installe: SQL.SQL_INSTALLE, alerte_suivi: SQL.SQL_ALERTE_SUIVI };
    for (const [nom, texte] of Object.entries(paires)) assert.equal(net(texte), net(bloc(nom)), nom);
  });
  test('RC1B-21 SQL_INSTALLE lit le droit sur la vue neuve ET sur la vue des cas ; les alertes et les *_SUIVI ne lisent pas la vue neuve (c\'est la base qui change)', () => {
    assert.match(SQL.SQL_INSTALLE, /has_table_privilege\(to_regclass\('public\.v_erreurs_connues_rallumage'\)/);
    assert.match(SQL.SQL_INSTALLE, /has_table_privilege\(to_regclass\('public\.v_erreurs_connues_cas'\), 'select'\), false\) as rallumage_installe$/);
    for (const q of [SQL.SQL_ALERTE, SQL.SQL_ALERTE_SUIVI, SQL.SQL_ALERTE_DETAIL, SQL.SQL_ALERTE_DETAIL_SUIVI, SQL.SQL_ETAT_TOUS_SUIVI, SQL.SQL_ETAT_PAR_NUMERO_SUIVI, SQL.SQL_ETAT_PAR_ID_SUIVI]) {
      assert.doesNotMatch(q, /rallumage/);
    }
    for (const q of [SQL.SQL_ETAT_TOUS_RALLUMAGE, SQL.SQL_ETAT_PAR_NUMERO_RALLUMAGE, SQL.SQL_ETAT_PAR_ID_RALLUMAGE]) assert.doesNotMatch(q, /\b5\b/, 'le seuil n\'est jamais écrit côté serveur');
  });
});
