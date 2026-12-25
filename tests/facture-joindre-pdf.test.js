// R13 (194, « Joindre le PDF ») : la porte et son service. Faux `pg`, faux stockage : la base est prouvée par outils/base/tests/194_joindre_pdf_facture_main.sql. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { creerServiceAjout, ACTION_JOINDRE_PDF, REFUS_JOINDRE, ORIGINE_AJOUT_DIRECT } from '../functions/src/base/ajout-facture.js';
import { compterDocumentsParCode } from '../functions/src/base/lecture-factures/moteur.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { pdf } from './_pdf-essai.js';
import { validerConfiguration, creerGestionnaireBasePorte, RPC_INTERDITES_N8N, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { construireCatalogue } from '../functions/src/base/porte-requetes.js';
import { essayerDeCompter, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES, SQL_MEME_A_TRANCHER, SQL_AGENCE_SAISIE } from '../functions/src/base/compter-facture.js';
import { MARQUE_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, RELATIONS, F1, AG_ACTIVE } from './_achats-essai.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 0x20), Buffer.from('\n%%EOF\n')]);
const H = createHash('sha256').update(PDF).digest('hex');
const UUID_H = `${H.slice(0, 8)}-${H.slice(8, 12)}-${H.slice(12, 16)}-${H.slice(16, 20)}-${H.slice(20, 32)}`;
const REF = `${F}/${UUID_H}`;
const APPELANT = { voie: 'navigateur', email: 'lea@exemple.test' };
const question = (plus = {}) => ({ action: ACTION_JOINDRE_PDF, facture_id: F, taille: PDF.length, empreinte: H, ...plus });
const envoi = (plus = {}) => ({ action: ACTION_JOINDRE_PDF, facture_id: F, nom: 'facture.pdf', contenu: PDF.toString('base64'), ...plus });
const refus = async (p) => { try { await p; } catch (e) { return e; } return assert.fail('un refus était attendu'); };

function monter({ moteur = 'notre_code', installe = true, code = null, scans = [], compte = { heure: 0, jour: 0 }, erreur = null, compteDeja = true, compterDocuments, journal } = {}) {
  const fichiers = new Map(); const joints = []; const sqls = [];
  const stockage = {
    async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
    async memeEmpreinte(b, prefixe, { taille, empreinte }) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.length === taille && createHash('sha256').update(c).digest('hex') === empreinte).map(([n]) => n); },
    async memeContenu(b, prefixe, contenu) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.equals(contenu)).map(([n]) => n); },
  };
  const cx = {
    async interroger(sql, v = []) {
      sqls.push(sql);
      if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur }] };
      if (sql.includes("to_regprocedure('public.factures_joindre_pdf")) return { rows: [{ installe }] };
      if (sql.includes("to_regclass('public.factures_pdf_joints')")) return { rows: [{ installe }] };
      if (sql.includes('factures_joindre_pdf_refus($1')) return { rows: [{ refus: code }] };
      if (sql.includes('factures_joindre_pdf($1')) { if (erreur) throw erreur; joints.push(v); return { rows: [{ r: { ok: true, facture_id: v[0], lecture: 'en_attente', compte: compteDeja } }] }; }
      if (sql.includes('statut_de_facture')) return { rows: [{ compte: compteDeja }] };
      if (sql.includes('count(*) filter')) return { rows: [compte] };
      if (sql.includes('s.source_ref = $2')) return { rows: scans.filter((s) => s.source_ref === v[1]) };
      if (sql.includes('s.fichier_path = any')) return { rows: scans.filter((s) => v[0].includes(s.fichier_path)) };
      return { rows: [] };
    },
    liberer() {},
  };
  const service = creerServiceAjout({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => cx, stockage, lireSecret: async () => 'cle-fausse', ...(compterDocuments ? { compterDocuments } : {}), ...(journal ? { journal } : {}) });
  return { service, cx, stockage, fichiers, joints, sqls };
}

describe('R13 joindre le PDF d\'une saisie à la main (porte)', () => {
  test('R13-1 la question ne range rien ; l\'envoi range le fichier sous la référence de la facture et appelle la base', async () => {
    const m = monter();
    assert.deepEqual(await m.service.executer(APPELANT, question()), { ok: true, moteur: 'notre_code' });
    assert.deepEqual([m.fichiers.size, m.joints.length], [0, 0]);
    assert.deepEqual(await m.service.executer(APPELANT, envoi()), { ok: true, facture_id: F, lecture: 'en_attente', compte: true });
    assert.deepEqual([...m.fichiers.keys()], [`factures/courrier/${REF}`]);
    assert.deepEqual(m.joints, [[F, REF, 'facture.pdf']]);
  });

  test('R13-2 même fichier sur une AUTRE facture : refusé avec son identifiant, rien de rangé ; déjà joint à celle-ci : réussite, rien en double', async () => {
    for (const source_ref of [`${ORIGINE_AJOUT_DIRECT}/${UUID_H}`]) {
      const m = monter({ scans: [{ facture_id: AUTRE, source_ref }] });
      for (const d of [question(), envoi()]) {
        const e = await refus(m.service.executer(APPELANT, d));
        assert.deepEqual([e.statut, e.code, e.message, e.details], [409, 'pdf_deja_connu', 'Ce PDF est déjà dans tes factures.', AUTRE]);
      }
      assert.deepEqual([m.fichiers.size, m.joints.length], [0, 0]);
    }
    const ici = monter({ scans: [{ facture_id: F, source_ref: REF }], code: 'deja_rattachee' });
    for (const d of [question(), envoi()]) assert.deepEqual(await ici.service.executer(APPELANT, d), { ok: true, facture_id: F, lecture: 'en_attente', compte: true });
    assert.deepEqual([ici.fichiers.size, ici.joints.length], [0, 0]);
  });

  test('R13-3 plafonds communs : refus « trop de factures », rien de créé ; un PDF joint est compté', async () => {
    for (const compte of [{ heure: 60, jour: 60 }, { heure: 0, jour: 100000 }]) {
      const m = monter({ compte });
      assert.equal((await refus(m.service.executer(APPELANT, envoi()))).code, 'trop_d_ajouts');
      assert.deepEqual([m.fichiers.size, m.joints.length], [0, 0]);
      assert.ok(m.sqls.some((s) => s.includes('count(*) filter') && s.includes('factures_pdf_joints')));
    }
  });

  test('R13-4 forme, voie, essai à blanc, fichier : refusés avant toute écriture', async () => {
    const m = monter();
    for (const d of [question({ facture_id: 'x' }), question({ extra: 1 }), envoi({ montant_ttc: 1 }), question({ empreinte: 'abc' }), question({ taille: 0 })]) {
      assert.deepEqual([(await refus(m.service.executer(APPELANT, d))).code], ['demande_invalide'], JSON.stringify(d).slice(0, 120));
    }
    for (const voie of ['n8n', 'assistant']) assert.equal((await refus(m.service.executer({ voie, email: APPELANT.email }, envoi()))).statut, 403);
    assert.equal((await refus(m.service.executer({ ...APPELANT, aBlanc: true }, envoi()))).code, 'essai_a_blanc_impossible');
    assert.equal((await refus(m.service.executer(APPELANT, envoi({ contenu: Buffer.alloc(500, 0x41).toString('base64') })))).code, 'pas_un_pdf');
    assert.deepEqual([m.fichiers.size, m.joints.length], [0, 0]);
  });

  test('R13-5 base sans 194, lecture extérieure, chaque refus de la base : une phrase, aucun code montré, rien de rangé', async () => {
    const cas = [[{ installe: false }, 'pdf_joint_pas_installe'], [{ moteur: 'n8n' }, 'lecture_n8n'],
      ...['voie_refusee', 'qui_obligatoire', 'lecture_n8n', 'facture_introuvable', 'saisie_decidee', 'facture_archivee', 'deja_rattachee', 'meme_facture_a_trancher'].map((code) => [{ code }, code])];
    for (const [options, code] of cas) {
      const m = monter(options);
      const e = await refus(m.service.executer(APPELANT, envoi()));
      assert.deepEqual([e.statut, e.code, e.message], [REFUS_JOINDRE[code][0], code, REFUS_JOINDRE[code][1]], code);
      assert.ok(e.message && !e.message.includes('_'), code);
      assert.equal(m.fichiers.size, 0, code);
    }
    const course = monter({ erreur: Object.assign(new Error('interne'), { code: 'P0001', detail: 'meme_facture_a_trancher' }) });
    assert.equal((await refus(course.service.executer(APPELANT, envoi()))).code, 'meme_facture_a_trancher');
    const panne = monter({ erreur: new Error('interne') });
    assert.equal((await refus(panne.service.executer(APPELANT, envoi()))).code, 'enregistrement_impossible');
  });

  test('R13-5 par le vrai gestionnaire de la porte : l\'action répond, n8n est refusé ; listes fermées à jour', async () => {
    const m = monter();
    const porte = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'k'.repeat(40), ouvrirConnexion: async () => m.cx, stockage: m.stockage, estCompteAutorise: async () => true,
      verifierJeton: async () => ({ email: 'lea@exemple.test', email_verified: true, role: 'authenticated', espace_base: 'esp-a' }), serviceAjout: m.service,
    });
    const appeler = async (headers) => {
      const rep = { code: 200, corps: null, set() { return this; }, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.corps = o; return this; }, send(o) { this.corps = typeof o === 'string' ? JSON.parse(o) : o; return this; }, end(o) { if (o) this.corps = JSON.parse(o); return this; } };
      await porte({ method: 'POST', url: `/action/${ACTION_JOINDRE_PDF}`, originalUrl: `/action/${ACTION_JOINDRE_PDF}`, headers, get: (n) => headers[n.toLowerCase()], body: question() }, rep);
      return rep;
    };
    const ecran = await appeler({ authorization: 'Bearer jeton' });
    assert.deepEqual([ecran.code, ecran.corps.moteur], [200, 'notre_code'], JSON.stringify(ecran.corps));
    assert.equal((await appeler({ 'x-porte-cle': 'k'.repeat(40) })).code, 403);
    for (const f of ['factures_joindre_pdf', 'factures_joindre_pdf_refus', 'scans_rattaches_aux_saisies']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
    assert.ok(LECTURES_INTERDITES_N8N.includes('factures_pdf_joints'));
  });
});

// Un PDF à la mise en page d'une règle qui sépare les documents (numéros, articles et noms inventés).
const SIREN = REGLES_FOURNISSEURS[0].sirens[0];
const page = (numero, { avoir = false } = {}) => {
  const s = avoir ? '-' : '';
  return ['SAS MATERIAUX | FOURNISSEUR INVENTE', `RCS VILLE | ${SIREN} 00011`, `11111 | ${numero} | 30 AVRIL | 2026${avoir ? ' AVOIR' : ''} | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
    `1001 SAC INVENTE | 1 U | 100,00 | ${s}100,00 | 1`, `TOTAL HT = ${s}100,00 TOTAL HT EC = 0,00`, `11111 | (1) TVA | 20.00%x | ${s}100,00= | ${s}20,00 TVA=${s}20,00`, `${numero} | ${s}120,00 EUR`];
};
const CONDITIONS = ['CONDITIONS GENERALES DE VENTE', 'Texte invente sans montant'];
const BON = ['BON DE LIVRAISON', 'Article invente | 12,00'];
const fichier = (...pages) => Buffer.from(pdf({ rangees: pages }));
const envoyer = (m, octets) => m.service.executer(APPELANT, envoi({ contenu: octets.toString('base64') }));

describe('R13 une seule facture par PDF joint', () => {
  test('R13-U1 deux numéros différents (deux factures, ou facture et avoir) : refusé avec la phrase ; rien de rangé, aucune écriture, aucun appel à l\'IA', async () => {
    for (const octets of [fichier(page('900000001'), page('900000002')), fichier(page('900000001'), page('900000002', { avoir: true }))]) {
      const m = monter();
      const e = await refus(envoyer(m, octets));
      assert.deepEqual([e.statut, e.code, e.message], [422, 'plusieurs_factures', 'Ce PDF contient plusieurs factures. Joins le PDF de cette facture seule.']);
      assert.deepEqual([m.fichiers.size, m.joints.length], [0, 0]);
      assert.equal(m.sqls.some((s) => /insert|update|delete|factures_joindre_pdf\(\$1/i.test(s)), false, m.sqls.join('\n'));
      // Aussitôt après, un autre PDF passe.
      assert.equal((await envoyer(m, fichier(page('900000001')))).ok, true);
      assert.equal(m.joints.length, 1);
    }
  });

  test('R13-U3 même numéro répété, pages non reconnues, une seule facture, PDF que le code ne sait pas lire : accepté', async () => {
    const cas = {
      repete: fichier(page('900000001'), page('900000001')), pages_en_plus: fichier(page('900000001'), BON, CONDITIONS), une: fichier(page('900000001')),
      autre_fournisseur: fichier(['Fournisseur Exemple', 'Facture A-1', 'Total 120,00'], ['Fournisseur Exemple', 'Facture A-2', 'Total 120,00']), scan: Buffer.from(pdf({})), abime: PDF,
    };
    for (const [nom, octets] of Object.entries(cas)) {
      const m = monter();
      assert.equal((await envoyer(m, octets)).ok, true, nom);
      assert.equal(m.joints.length, 1, nom);
    }
    // Le comptage voit bien les documents de ces PDF d'essai (sans quoi ces cas passeraient pour de mauvaises raisons).
    for (const [nom, n] of [['repete', 1], ['pages_en_plus', 1], ['une', 1], ['autre_fournisseur', 0], ['scan', 0]]) {
      assert.equal(await compterDocumentsParCode({ octets: new Uint8Array(cas[nom]) }), n, nom);
    }
    assert.equal(await compterDocumentsParCode({ octets: new Uint8Array(fichier(page('900000001'), BON, page('900000002'))) }), 2);
  });

  test('R13-U3 une erreur du comptage ne bloque jamais l\'envoi : elle est journalisée', async () => {
    const codes = [];
    const m = monter({ compterDocuments: async () => { throw new Error('panne'); }, journal: (x) => codes.push(x.code) });
    assert.equal((await envoyer(m, PDF)).ok, true);
    assert.equal(m.joints.length, 1);
    assert.ok(codes.includes('documents_non_comptes'), codes.join());
  });
});

// R13-E1 (relecture) : le PDF joint à une saisie « à traiter » est illisible. Sa lecture en échec ne bloque pas : la saisie se compte avec les valeurs saisies.
describe('R13-E1 lecture en échec d\'un PDF joint : la saisie « à traiter » se compte', () => {
  const COLONNES_SAISIE = { v_factures_a_reclamer: ['facture_id', 'a_reclamer'] };
  const lancer = async ({ erreur, saisie = true, agenceDuFournisseur = true }) => {
    const donnees = donneesDeBase();
    Object.assign(donnees.factures.find((f) => f.id === F1), { numero: null, numero_normalise: null, fournisseur_siren: null, iban_normalise: null, etablissement_id: null, extraction: null, extraction_erreur: erreur });
    donnees.v_factures_a_reclamer = saisie ? [{ facture_id: F1, a_reclamer: false }] : [];
    const base = fausseBase({ donnees, colonnesEnPlus: COLONNES_SAISIE });
    const lecteur = await base.ouvrir();
    const appels = [];
    const cx = { async interroger(sql, v) {
      if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
      if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
      if (sql === SQL_POINTS_ACQUITTES) return { rows: [] };
      if (sql === SQL_AGENCE_SAISIE) return { rows: [{ oui: agenceDuFournisseur }] };
      if (sql === SQL_MEME_A_TRANCHER) return { rows: [{ oui: false }] };
      if (/"factures_compter"/.test(sql)) { appels.push(sql); return { rows: [{ valeur: { comptee: true, deja: false, raison: null } }] }; }
      return lecteur.interroger(sql, v);
    } };
    const cat = construireCatalogue([...RELATIONS, ...COLONNES_SAISIE.v_factures_a_reclamer.map((colonne) => ({ relation: 'v_factures_a_reclamer', colonne, type: 'text' })), { relation: 'v_factures_points_acquittes', colonne: 'facture_id', type: 'uuid' }],
      [...['factures_compter', 'sans_validation_actif', 'facture_meme_a_trancher', 'agence_du_fournisseur_saisi'].map((nom) => ({ nom, ensemble: false, composite: false, vide: false, noms: nom === 'factures_compter' ? ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'] : [], modes: [], types: nom === 'factures_compter' ? ['uuid', 'uuid', 'text', 'uuid'] : [] }))]);
    const { s } = serviceAssistant({ base });
    const r = await essayerDeCompter(cx, cat, { factureId: F1, agenceId: AG_ACTIVE, qui: 'lea@exemple.test' }, { contexte: s.contexteComptage });
    return { r, appels: appels.length };
  };
  test('R13-E1 lecture en échec : elle compte, avec les valeurs saisies', async () => {
    const { r, appels } = await lancer({ erreur: 'Lecture automatique : réponse illisible' });
    assert.deepEqual([r.comptee, r.raison, appels], [true, null, 1]);
  });
  test('R13-E1 lecture pas finie, ou facture arrivée (pas une saisie) : toujours « pas encore lue »', async () => {
    for (const cas of [{ erreur: MARQUE_LECTURE_DIFFEREE }, { erreur: 'erreur de lecture', saisie: false }]) {
      const { r, appels } = await lancer(cas);
      assert.deepEqual([r.comptee, r.raison, appels], [false, 'pas_lue', 0]);
    }
  });
  test('R13-E1 lecture en échec : l\'agence reste celle du fournisseur saisi', async () => {
    const { r, appels } = await lancer({ erreur: 'erreur de lecture', agenceDuFournisseur: false });
    assert.deepEqual([r.comptee, r.raison, appels], [false, 'agence_autre_fournisseur', 0]);
  });
});
