// AF1 (15/12/2026) : la porte « affecter_facture » (migration 100). La base fait foi (outils/base/tests/AF1_affectations_achats.sql) ; ici : la forme contrôlée AVANT
// la base, n8n refusé, la réponse en liste blanche, la base sans 100 (« pas encore installée »), les deux vues ouvertes à la lecture et jamais la table, la parité
// JavaScript des bons de livraison (mêmes cas que le test SQL), et les listes fermées identiques dans la base et dans affectation-mots.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_INTERDITES_N8N, LECTURES_INTERDITES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, reponseAffectation, REFUS_AFFECTATION,
  REFUS_NOM_CHANTIER_LU, MESSAGE_NOMS_CHANTIERS_PAS_INSTALLES,
} from '../functions/src/base/achats-base.js';
import { REFUS_RELECTURE, relireFacture } from '../functions/src/base/relecture-facture.js';
import { REFUS_FOND } from '../functions/src/base/relecture-fond.js';
import { MESSAGES_CORRECTION } from '../functions/src/base/achats-correction.js';
import {
  CODES_CATEGORIES, CATEGORIES_AFFECTATION, QUESTIONS_AFFECTATION, NIVEAUX_AFFECTATION, REPONSES_AFFECTATION, MESSAGES_AFFECTATION, MESSAGE_AFFECTATION_PAS_INSTALLEE, MOTS_OU, ORDRE_MENU_OU,
} from '../js/modules/achatsfactures/affectation-mots.js';
import { lectureQuiColle, bonsDe } from '../js/modules/achatsfactures/lignes-facture.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/100_affectations_achats.sql');
const TEST_SQL = lire('outils/base/tests/AF1_affectations_achats.sql');
const CAS = JSON.parse(lire('tests/fixtures/achats/bons-de-livraison-cas.json'));

const F = '00000000-0000-4000-8000-000000000001';
const L1 = '00000000-0000-4000-8000-0000000000b1';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const ARGS = ['p_facture_id', 'p_question', 'p_niveau', 'p_bon_numero', 'p_ligne_id', 'p_ligne_position', 'p_reponse', 'p_chantier_id', 'p_categorie', 'p_parts', 'p_ordre_vu',
  'p_chantier_id_vu', 'p_qui', 'p_qui_id'];
const TYPES = ['uuid', 'text', 'text', 'text', 'uuid', 'integer', 'text', 'uuid', 'text', 'jsonb', 'bigint', 'uuid', 'text', 'uuid'];
const FONC = [
  { nom: 'affecter_facture', ensemble: false, composite: false, vide: false, noms: ARGS, modes: [], types: TYPES },
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
];

/** Faux pg : `installe` = la fonction repère existe ; `refus` = un code P0001 levé par affecter_facture ; `rendu` = ce que la base rend. */
function base({ installe = true, refus = null, rendu = { resultat: 'ecrit', ordre: '7', reponse: 'chantier' } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONC };
        if (sql.includes('affectation_achats()')) return { rows: [{ ok: installe }] };
        if (sql.includes('"affecter_facture"')) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => j.sql.includes('"affecter_facture"')), reperes: () => journal.filter((j) => j.sql.includes('affectation_achats()')) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const DEMANDE = { action: 'affecter_facture', facture_id: F, question: 'ou', niveau: 'facture', reponse: 'chantier', chantier_id: C1, ordre_vu: null, chantier_id_vu: null };
const PARTAGE = { action: 'affecter_facture', facture_id: F, question: 'ou', niveau: 'ligne', ligne_id: L1, ligne_position: 2, reponse: 'partage',
  parts: [{ ou: 'chantier', chantier_id: C1, quantite: 6 }, { ou: 'stock', quantite: 4 }] };

describe('AF1 la porte affecter_facture', () => {
  test('AF1.N1 action déclarée : une personne seulement, dans la liste « à blanc » et une seule, fermée à n8n par /rpc', () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('affecter_facture'));
    assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes('affecter_facture'));
    assert.ok(!ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes('affecter_facture'));
    assert.ok(RPC_INTERDITES_N8N.includes('affecter_facture'));
    assert.match(lire('functions/src/base/achats-base.js'), /affecter_facture: Object\.freeze\(\{\s*fonction: 'affecter_facture', personne: true/);
  });

  test('AF1.N2 n8n est refusé avant d’ouvrir la base', async () => {
    const b = base();
    const e = await refus(service(b).executer(N8N, DEMANDE));
    assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
    assert.equal(b.ouvertures.n, 0);
  });

  test('AF1.N3 une demande mal formée : 400 demande_invalide, base jamais ouverte', async () => {
    const mauvaises = [
      { ...DEMANDE, question: 'combien' }, { ...DEMANDE, niveau: 'page' }, { ...DEMANDE, reponse: 'frais_generaux' }, { ...DEMANDE, facture_id: 'pas-un-uuid' },
      { ...DEMANDE, ordre_vu: 0 }, { ...DEMANDE, ordre_vu: 1.5 }, { ...DEMANDE, ordre_vu: '7' }, { ...DEMANDE, p_qui: 'x@exemple.fr' }, { ...DEMANDE, espace_id: 'autre' },
      { ...PARTAGE, parts: [{ ou: 'chantier', chantier_id: C1, quantite: 6 }] },                                  // une seule part
      { ...PARTAGE, parts: Array.from({ length: 21 }, () => ({ ou: 'stock', quantite: 1 })) },                     // plus de 20 parts
      { ...PARTAGE, parts: [{ ou: 'chantier', chantier_id: C1, quantite: '6' }, { ou: 'stock', quantite: 4 }] },  // quantité en texte
      { ...PARTAGE, parts: [{ ou: 'frais', quantite: 6 }, { ou: 'stock', quantite: 4 }] },                         // destination inconnue
      { ...PARTAGE, parts: [{ ou: 'stock', quantite: 6, pourcentage: 60 }, { ou: 'aucun', quantite: 4 }] },        // clé inconnue
      { ...PARTAGE, parts: [{ ou: 'stock', quantite: Number.POSITIVE_INFINITY }, { ou: 'aucun', quantite: 4 }] },
      { ...PARTAGE, parts: [{ ou: 'chantier', chantier_id: 'x', quantite: 6 }, { ou: 'aucun', quantite: 4 }] },
      { ...PARTAGE, parts: 'stock' },
    ];
    for (const corps of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('AF1.N4 un appel juste : les arguments nommés, la personne ajoutée par le serveur, la réponse en liste blanche', async () => {
    const b = base({ rendu: { resultat: 'ecrit', ordre: '12', reponse: 'partage', secret: 'jamais', chantier_id: C2 } });
    const r = await service(b).executer(ECRAN, PARTAGE);
    assert.deepEqual(r, { ok: true, resultat: 'ecrit', ordre: 12, reponse: 'partage' });
    const [appel] = b.appels();
    assert.match(appel.sql, /"p_parts" => \$\d+::jsonb/);
    assert.match(appel.sql, /"p_qui" => /);
    assert.ok(appel.valeurs.some((v) => typeof v === 'string' && v.includes('"quantite":6')), 'les parts partent en JSON');
    assert.ok(appel.valeurs.includes('lea@exemple.fr'), 'la personne vient du serveur, en minuscules');
  });

  test('AF1.N5 la réponse : liste blanche (resultat, ordre, reponse), toute autre valeur tombe', () => {
    assert.deepEqual(reponseAffectation({ resultat: 'deja_pose', ordre: 3, reponse: 'stock' }), { ok: true, resultat: 'deja_pose', ordre: 3, reponse: 'stock' });
    assert.deepEqual(reponseAffectation({ resultat: 'comme_au_dessus', ordre: null }), { ok: true, resultat: 'comme_au_dessus', ordre: null });
    assert.deepEqual(reponseAffectation({ resultat: 'boum', ordre: -1, reponse: 'frais' }), { ok: true, ordre: null });
    assert.deepEqual(reponseAffectation(null), { ok: true });
  });

  test('AF1.N6 base sans la migration 100 : « pas encore installée » (503), sans appeler la fonction ; le « oui » seul est gardé en mémoire', async () => {
    const sans = base({ installe: false });
    const s = service(sans);
    for (let i = 0; i < 2; i += 1) {
      const e = await refus(s.executer(ECRAN, DEMANDE));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_AFFECTATION_PAS_INSTALLEE]);
    }
    assert.equal(sans.appels().length, 0);
    assert.equal(sans.reperes().length, 2, 'le « non » n’est jamais gardé : la base est relue à chaque appel');
    const avec = base();
    const s2 = service(avec);
    await s2.executer(ECRAN, DEMANDE);
    await s2.executer(ECRAN, DEMANDE);
    assert.equal(avec.reperes().length, 1, 'le « oui » est gardé');
    assert.equal(avec.appels().length, 2);
  });

  test('AF3b.25 la répartition en panne (108, repartition_non_rangee) : 409 et sa phrase, jamais la phrase générale', async () => {
    const e = await refus(service(base({ refus: 'repartition_non_rangee' })).executer(ECRAN, DEMANDE));
    assert.deepEqual([e.statut, e.code, e.message], [409, 'repartition_non_rangee', MESSAGES_AFFECTATION.repartition_non_rangee]);
    assert.equal(MESSAGES_AFFECTATION.repartition_non_rangee, 'L\'affectation n\'a pas pu être enregistrée : la répartition de cette facture est en panne. Réessaie plus tard.');
    assert.ok(!/refusée/.test(MESSAGES_AFFECTATION.facture_refusee), 'le mot permis est « rejetée »');
  });

  test('AF1.N7 chaque refus de la base a sa phrase en français ; le texte interne de pg ne sort jamais', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_AFFECTATION)) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, DEMANDE));
      assert.deepEqual([e.statut, e.message], [statut, message], code);
      assert.ok(!String(e.message).includes('pg'), code);
    }
    for (const code of ['chantier_termine', 'chantier_suspendu', 'chantier_archive', 'chantier_introuvable']) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, DEMANDE));
      assert.ok(e.message.length > 10 && !e.message.includes('texte interne'), code);
    }
  });
});

describe('AF1 lectures et refus de relecture', () => {
  // Décision prise seul : les deux vues s'ouvrent avec l'écran qui les lit (AF3), puis l'assistant (AF6) ; deux règles de base-porte.test.js l'exigent (3.1c : chaque vue
  // de l'écran est lue par un écran ; l'assistant lit un sous-ensemble de l'écran). Ce test sera retourné par AF3.
  // AF3b (16/12/2026) : attente retournée (l'écran de l'étape « Chantiers » est livré) : les deux vues sont ouvertes au navigateur, à l'assistant depuis AF6 (18/12/2026).
  test('AF1.N8 les deux vues sont ouvertes à l’écran (AF3b) ET à l’assistant (AF6) ; jamais la table affectations_achats', () => {
    for (const v of ['v_affectation_lignes', 'v_affectation_endroits']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v), `${v} : ouverte avec l’écran qui la lit (AF3b)`);
      assert.ok(LECTURES_ASSISTANT.includes(v), `${v} : ouverte à l’assistant après l’écran (AF6)`); // retourné par AF6 (18/12/2026)
    }
    assert.ok(!LECTURES_NAVIGATEUR.includes('affectations_achats'));
    assert.ok(!LECTURES_ASSISTANT.includes('affectations_achats'));
  });

  test('AF1.N9 « lignes affectées une par une » : un refus nommé pour chaque voie qui remplace des lignes', () => {
    assert.equal(REFUS_RELECTURE.affectee[1], 'lignes_affectees_a_la_main');
    assert.equal(REFUS_RELECTURE.affectee[2], MESSAGES_AFFECTATION.lignes_affectees_a_la_main);
    assert.ok(REFUS_FOND.affectee_a_la_main);
    assert.equal(MESSAGES_CORRECTION.lignes_affectees_a_la_main[1], MESSAGES_AFFECTATION.lignes_affectees_a_la_main);
    assert.match(lire('functions/src/base/relecture-fond.js'), /lignes_affectees_a_la_main: 'affectee_a_la_main'/);
    assert.match(lire('functions/src/base/relecture-facture.js'), /lignes_affectees_a_la_main: 'affectee'/);
    assert.match(lire('functions/src/base/lecture-courrier.js'), /lignes_affectees_a_la_main/);
  });
});

describe('AF1 relire une facture dont des lignes sont affectées une par une', () => {
  // Une vraie relecture (relireFacture) qui REMPLACE les lignes : les lignes enregistrées (50 €) ne font pas le HT (100 €), la nouvelle lecture par code (100 €) le fait.
  // La base refuse le remplacement (lignes_affectees_a_la_main) : refus 409 nommé, la transaction entière est annulée (aucun journal écrit).
  const SCAN = { id: '00000000-0000-4000-8000-0000000000d1', fichier_path: 'f.pdf', numero: 'F-1', date_facture: '2026-12-01', fournisseur: 'Fournisseur A', montant_ht: 100,
    montant_tva: 20, montant_ttc: 120, type_document: 'facture', extraction: { fournisseur: { siren: '830825741' }, lignes_lues: [50] } };
  const LU = { ok: true, scan: { numero: 'F-1', date_facture: '2026-12-01', fournisseur: 'Fournisseur A', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture',
    extraction: { lecture: 'code', fournisseur: { siren: '830825741' }, lignes_lues: [100] } }, lignes: [{ montant_ht: 100 }] };
  const relire = (detail) => {
    const sqls = [];
    const cx = {
      async interroger(sql) {
        sqls.push(sql);
        if (sql.includes('to_regprocedure')) return { rows: [{ ok: true }] };
        if (sql.includes('from public.factures_identite i cross join')) return { rows: [{ archivee: false, statut: 'a_valider', corrigee: false, ligne_ajoutee: false, cles_a_jour: true }] };
        if (sql.includes('from public.factures_scans s where s.facture_id')) return { rows: [SCAN] };
        if (sql.includes('from public.lignes_facture l')) return { rows: [{ position: 1, montant_ht: 50 }] };
        if (sql.startsWith('insert into public.factures_scans')) return { rows: [{ id: '00000000-0000-4000-8000-0000000000d2', bons: 0 }] };
        if (sql.includes('relecture_remplacer_lignes')) throw Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail });
        return { rows: [] };
      },
    };
    const p = relireFacture({ lireFacture: async () => LU, acces: { dansTransaction: async (_c, _r, _l, f) => f(cx) }, robot: {}, config: CONFIG, factureId: F, qui: 'lea@exemple.fr',
      stockage: { lire: async () => ({ contenu: [1] }) }, espace: null });
    return { p, sqls };
  };
  test('AF1.N15 relireFacture : le remplacement refusé par la base (lignes_affectees_a_la_main) devient un refus 409 nommé, sans journal', async () => {
    const { p, sqls } = relire('lignes_affectees_a_la_main');
    await assert.rejects(p, (e) => e.statut === 409 && e.code === 'lignes_affectees_a_la_main' && e.message === MESSAGES_AFFECTATION.lignes_affectees_a_la_main);
    assert.ok(sqls.some((q) => q.includes('relecture_remplacer_lignes')), 'le remplacement a bien été tenté');
    assert.ok(!sqls.some((q) => q.includes('journaliser_modification')), 'aucun journal');
  });
  test('AF1.N15 relireFacture : « corrigées à la main » garde son propre refus (rien de changé)', async () => {
    await assert.rejects(relire('lignes_corrigees_a_la_main').p, (e) => e.statut === 409 && e.code === 'facture_corrigee');
  });
});

describe('AF1 D-AF-10 (décision de Jérôme du 15/12/2026) : un bon qui a son propre chantier bloque la relecture comme une ligne', () => {
  test('AF1.N16 une seule fonction compte les réponses de LIGNE et de BON en vigueur ; toutes les voies la lisent ; le refus le dit en clair', () => {
    const corps = MIGRATION.match(/function public\.facture_a_lignes_affectees\(p_facture_id uuid\)[\s\S]*?\$\$([\s\S]*?)\$\$/)[1];
    assert.match(corps, /a\.niveau in \('ligne', 'bon'\)/, 'les réponses de bon comptent');
    assert.match(corps, /reponse <> 'comme_au_dessus'/, 'un bon remis sur « Comme au-dessus » ne bloque plus');
    assert.match(corps, /l\.id = any \(x\.lignes_du_bon\)/, 'le bon bloque tant qu\'une de ses lignes figées est en cours');
    // Les voies qui recréent des lignes passent toutes par cette fonction (base) ou par son refus nommé (serveur).
    assert.match(MIGRATION, /remplacer_lignes_facture[\s\S]*public\.facture_a_lignes_affectees\(p_facture_id\)/);
    assert.match(MIGRATION, /archive_le is null and public\.facture_a_lignes_affectees\(old\.facture_id\)/);
    assert.match(lire('functions/src/base/relecture-fond.js'), /public\.facture_a_lignes_affectees\(i\.id\)/);
    assert.match(lire('outils/base/scripts/089-revenir-facture.sql'), /public\.facture_a_lignes_affectees\(/);
    assert.match(MESSAGES_AFFECTATION.lignes_affectees_a_la_main, /^Une ligne ou un bon de cette facture a son propre chantier/);
    assert.match(REFUS_FOND.affectee_a_la_main[1], /Une ligne ou un bon/);
    for (const phrase of [MESSAGES_AFFECTATION.lignes_affectees_a_la_main, REFUS_FOND.affectee_a_la_main[1]]) assert.match(phrase, /tâche/, '245 : une tâche posée sur un bon ou une ligne bloque aussi');
  });
});

describe('AF1 mêmes mots dans la base et dans le JavaScript', () => {
  const listeSql = (nom) => {
    const m = MIGRATION.match(new RegExp(`function public\\.${nom}\\(\\)[\\s\\S]*?array\\[([^\\]]+)\\]`));
    assert.ok(m, nom);
    return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
  };
  test('AF1.N10 les huit catégories : même liste, même ordre, mots de la spec', () => {
    assert.deepEqual(listeSql('liste_categories_affectation'), [...CODES_CATEGORIES]);
    assert.deepEqual(CATEGORIES_AFFECTATION.map((c) => c.mot), ['Matériaux', 'Fournitures', 'Outils', 'Équipements', 'Engins', 'Locations', 'Sous-traitants', 'Autres']);
  });
  test('AF1.N11 « Aucun chantier » en premier, jamais « Pas de chantier » ni « Frais généraux »', () => {
    assert.equal(MOTS_OU[ORDRE_MENU_OU[0]], 'Aucun chantier');
    const tout = lire('js/modules/achatsfactures/affectation-mots.js') + MIGRATION;
    assert.ok(!/Pas de chantier|Frais généraux/i.test(tout));
  });
  test('AF1.N12 questions, niveaux et réponses : les listes fermées de la base', () => {
    const contrainte = (nom) => {
      const m = MIGRATION.match(new RegExp(`'${nom}',\\s*'[^']*?array\\[([^\\]]*)\\]`));
      assert.ok(m, nom);
      return [...m[1].matchAll(/''([a-z_]+)''/g)].map((x) => x[1]);
    };
    assert.deepEqual(contrainte('affectations_achats_question_liste'), [...QUESTIONS_AFFECTATION]);
    assert.deepEqual(contrainte('affectations_achats_niveau_liste'), [...NIVEAUX_AFFECTATION]);
    assert.deepEqual(contrainte('affectations_achats_reponse_liste'), [...REPONSES_AFFECTATION]);
  });
});

describe('AF1 bons de livraison : la base et l’écran disent la même chose', () => {
  test('AF1.N13 la copie des cas dans le test SQL est le fichier de cas', () => {
    const m = TEST_SQL.match(/\$cas\$([\s\S]*?)\$cas\$/);
    assert.ok(m);
    assert.deepEqual(JSON.parse(m[1]), CAS);
  });
  test('AF1.N14 chaque cas : bonsDe(lectureQuiColle(…)) rend l’attendu (le test SQL vérifie bons_de_extraction sur les mêmes cas)', () => {
    assert.ok(CAS.length >= 20);
    for (const c of CAS) {
      const nb = c.lignes.filter((l) => !l.ajoutee_a_la_main).length;
      const obtenu = bonsDe(lectureQuiColle(c.extraction, c.lignes), nb).map((b) => ({ numero: b.numero, premiere_ligne: b.premiere_ligne, derniere_ligne: b.derniere_ligne }));
      assert.deepEqual(obtenu, c.attendu, c.nom);
    }
  });
});

// AF5a (20/12/2026, migration 136) : le chantier lu sur le bon est proposé ; les écritures retenues. La base fait foi (outils/base/tests/AF5a_noms_chantiers_lus.sql : C1 à C10).
describe('AF5a la porte : propositions lues, « Supprimer » une écriture retenue', () => {
  const NOM = '00000000-0000-4000-8000-0000000000d1';
  const M136 = lire('outils/base/migrations/136_noms_chantiers_lus.sql');
  /** Faux pg : `installee` = la fonction existe dans le catalogue du rôle ; `refus` = un code P0001 levé par la base. */
  function base136({ installee = true, refus = null } = {}) {
    const journal = [];
    const ouvrir = async () => ({
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installee ? [{ nom: 'retirer_nom_chantier_lu', ensemble: false, composite: false, vide: false, noms: ['p_id'], modes: [], types: ['uuid'] }] : [] };
        if (sql.includes('"retirer_nom_chantier_lu"')) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: NOM }] };
        }
        return { rows: [] };
      },
      liberer() {},
    });
    return { ouvrir, journal, appels: () => journal.filter((j) => j.sql.includes('"retirer_nom_chantier_lu"')) };
  }

  test('C11 lectures : les deux vues sont ouvertes à l’écran, les propositions aussi à l’assistant, jamais à n8n ; la table n’est jamais ouverte', () => {
    for (const v of ['v_chantiers_lus_bons', 'v_noms_chantiers_lus']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(LECTURES_ASSISTANT.includes('v_chantiers_lus_bons'));
    assert.ok(!LECTURES_ASSISTANT.includes('v_noms_chantiers_lus'));
    for (const v of ['v_chantiers_lus_bons', 'v_noms_chantiers_lus', 'noms_chantiers_lus']) assert.ok(LECTURES_INTERDITES_N8N.includes(v), v);
    assert.ok(!LECTURES_NAVIGATEUR.includes('noms_chantiers_lus') && !LECTURES_ASSISTANT.includes('noms_chantiers_lus'));
    for (const v of ['v_chantiers_lus_bons', 'v_noms_chantiers_lus']) assert.match(M136, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`));
  });

  test('NF-11 la table par fournisseur (158) : ouverte à l’écran, fermée à l’assistant et à n8n ; la migration demande 136 et 104, sans « security definer » ni droit de modifier le fournisseur', () => {
    const v = 'v_noms_chantiers_lus_fournisseurs';
    assert.ok(LECTURES_NAVIGATEUR.includes(v) && !LECTURES_ASSISTANT.includes(v) && LECTURES_INTERDITES_N8N.includes(v));
    const M158 = lire('outils/base/migrations/158_noms_chantiers_par_fournisseur.sql');
    const code = M158.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    assert.match(code, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`));
    assert.match(code, /raise exception '158 demande les migrations 136 et 104'/);
    assert.ok(!/security definer/i.test(code) && !/grant update/i.test(code) && !/affecter_facture/.test(code));
    // La table elle-même n'est toujours ouverte à personne ; le retour arrière ferme la nouvelle vue (l'écran se replie seul).
    assert.ok(!LECTURES_NAVIGATEUR.includes('noms_chantiers_lus'));
    assert.match(lire('outils/base/scripts/158-revenir.sql'), new RegExp(`revoke all on public\\.${v} from public, porte`));
  });

  test('TF-11 (166) la vue de « Toute la facture » : ouverte à l’écran et à l’assistant, jamais à n8n ; la migration ne touche ni affecter_facture ni la mémoire des bons, sans « security definer »', () => {
    const v = 'v_chantiers_lus_factures';
    assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_ASSISTANT.includes(v) && LECTURES_INTERDITES_N8N.includes(v));
    const code = lire('outils/base/migrations/166_nom_chantier_toute_la_facture.sql').split('\n').filter((l) => !l.startsWith('--')).join('\n');
    assert.deepEqual([...code.matchAll(/create or replace (?:function|view) public\.([a-z_0-9]+)/g)].map((m) => m[1]).sort(),
      ['nom_chantier_lu_facture', 'noms_chantiers_lus_retenir_facture', 'v_chantiers_lus_factures', 'v_noms_chantiers_lus_fournisseurs']);
    assert.match(code, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`));
    assert.ok(!/security definer/i.test(code) && !/grant (update|insert)/i.test(code));
    // Retour arrière : la vue des Réglages redevient celle de 158, mot pour mot ; 136-revenir débranche aussi 166 (un choix de chantier n'est jamais refusé).
    const vue = (t) => /create or replace view public\.v_noms_chantiers_lus_fournisseurs[\s\S]*?;\n/.exec(t)[0];
    const revenir = lire('outils/base/scripts/166-revenir.sql');
    assert.equal(vue(revenir), vue(lire('outils/base/migrations/158_noms_chantiers_par_fournisseur.sql')));
    for (const t of [revenir, lire('outils/base/scripts/136-revenir.sql')]) for (const table of ['affectations_achats', 'factures_identite']) assert.ok(t.includes(`drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.${table}`));
  });

  test('C11 « Supprimer » : une action d’une personne, à blanc, fermée à n8n ; la base reçoit le seul identifiant ; la réponse est en liste blanche', async () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('retirer_nom_chantier_lu'));
    assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes('retirer_nom_chantier_lu') && !ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes('retirer_nom_chantier_lu'));
    assert.ok(RPC_INTERDITES_N8N.includes('retirer_nom_chantier_lu'));
    const b = base136();
    assert.deepEqual(await service(b).executer(ECRAN, { action: 'retirer_nom_chantier_lu', id: NOM }), { ok: true, nom_chantier_lu_id: NOM });
    assert.equal(b.appels().length, 1);
    assert.deepEqual(b.appels()[0].valeurs, [NOM]);
    const n = base136();
    const e = await refus(service(n).executer(N8N, { action: 'retirer_nom_chantier_lu', id: NOM }));
    assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
    assert.equal(n.journal.length, 0, 'n8n est refusé avant d’ouvrir la base');
    for (const corps of [{ action: 'retirer_nom_chantier_lu' }, { action: 'retirer_nom_chantier_lu', id: 'pas-un-uuid' }, { action: 'retirer_nom_chantier_lu', id: NOM, chantier_id: C1 }]) {
      const x = await refus(service(base136()).executer(ECRAN, corps));
      assert.deepEqual([x.statut, x.code], [400, 'demande_invalide'], JSON.stringify(corps));
    }
  });

  test('C11 base sans 136 : « pas encore installés » ; un refus de la base sort avec sa phrase, jamais le texte de pg', async () => {
    const e = await refus(service(base136({ installee: false })).executer(ECRAN, { action: 'retirer_nom_chantier_lu', id: NOM }));
    assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_NOMS_CHANTIERS_PAS_INSTALLES]);
    for (const [code, [statut, phrase]] of Object.entries(REFUS_NOM_CHANTIER_LU)) {
      const x = await refus(service(base136({ refus: code })).executer(ECRAN, { action: 'retirer_nom_chantier_lu', id: NOM }));
      assert.deepEqual([x.statut, x.code, x.message], [statut, code, phrase], code);
      assert.match(M136, new RegExp(`detail = '${code}'`), code);
    }
  });

  test('C11 la migration 136 est additive : elle ne redéfinit ni affecter_facture ni les vues de 100, et ne dépend ni de 088 ni de 104', () => {
    const definies = [...M136.matchAll(/create or replace (?:function|view) public\.([a-z_0-9]+)/g)].map((m) => m[1]).sort();
    assert.deepEqual(definies, ['bons_chantiers_lus', 'nom_chantier_est_depot', 'noms_chantiers_lus_garde', 'noms_chantiers_lus_retenir', 'norme_nom_chantier', 'proposition_chantier_lu',
      'retirer_nom_chantier_lu', 'v_chantiers_lus_bons', 'v_noms_chantiers_lus']);
    assert.ok(!/security definer/i.test(M136.split('\n').filter((l) => !l.startsWith('--')).join('\n')));
    assert.ok(!/propositions_ia|validations_ia|factures_etat_ia|regles_ia/.test(M136), 'aucun objet de 088 ni de 104');
    assert.match(M136, /raise exception '136 demande les migrations 001, 002, 004, 050 et 100'/);
    assert.ok(lire('outils/base/scripts/136-revenir.sql').includes('drop trigger if exists zz_noms_chantiers_lus_retenir'));
  });
});
