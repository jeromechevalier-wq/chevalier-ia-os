// Moteur de règles « étoile IA », PR R0 : le RÉGLAGE DE L'IA (functions/src/base/regles-ia.js, la voie `robot_regles` de porte-base.js, la migration 088).
// Faux PostgreSQL en mémoire, aucun réseau. Données INVENTÉES (exemple.test, « fournisseur-1 »). Ce fichier couvre : le service (critères 2 à 9, 11 côté service, 13, 15), les droits par voie,
// la déclaration des modules, l'acteur robot:regles (aucune entrée HTTP) ; les critères de la base (1, 3, 10, 11 côté base, 12) sont dans outils/base/tests/88_reglages_ia.sql.
// Chaque test commence par le numéro du critère du brief R0.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente, ROLES, PAR_OU, UTILISATEUR_ROBOT_REGLES, UTILISATEUR_ROUTINE,
} from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { creerServiceRegles, DECLARATIONS, MODES, ACTION_LIRE, ACTION_REGLER, ACTION_EXPORTER, SQL_EXPORT, PLAFOND_EXPORT, MESSAGES } from '../functions/src/base/regles-ia.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const ALICE = 'alice@exemple.test';
const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';
const INCONNU = '99999999-9999-4999-8999-999999999999';
const ECRAN = { voie: 'navigateur', email: ALICE };
const N8N = { voie: 'n8n', email: 'n8n' };
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|alice/i.test(String(e.message));

/** Faux `pg` : les réglages en mémoire (ajout seul), les fournisseurs connus, la table installée ou non. `erreurSur` : un morceau de SQL dont la requête échoue avec `erreur`. */
function fausseBase({ installe = true, fournisseurs = [F1, F2], reglages = [], erreurSur = null, erreur = null } = {}) {
  const journal = [];
  const lignes = [...reglages];
  let ordre = lignes.length;
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (erreurSur && sql.includes(erreurSur)) throw erreur ?? Object.assign(new Error('détail interne alice@exemple.test mdp-essai'), { code: '57P01' });
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}] };
      if (sql.includes('from public.fournisseurs')) return { rows: fournisseurs.includes(valeurs[0]) ? [{ existe: 1 }] : [] };
      if (sql.startsWith('select r.mode from public.reglages_ia')) {
        const [module, caseCode, type, cle] = valeurs;
        const l = lignes.filter((x) => x.module === module && x.case_code === caseCode && x.cible_type === type && x.cible_cle === cle).sort((a, b) => b.ordre - a.ordre)[0];
        return { rows: l ? [{ mode: l.mode }] : [] };
      }
      if (sql.startsWith('select distinct on (r.case_code, r.cible_cle)')) {
        const [module, type] = valeurs;
        const garde = lignes.filter((x) => x.module === module && x.cible_type === type);
        const parClef = new Map();
        for (const l of garde.sort((a, b) => a.ordre - b.ordre)) parClef.set(`${l.case_code}|${l.cible_cle}`, l);
        return { rows: [...parClef.values()].map((l) => ({ ...l })) };
      }
      if (sql.startsWith('select distinct on (r.case_code) r.case_code')) {
        const [module, type, cle] = valeurs;
        const parCase = new Map();
        for (const l of lignes.filter((x) => x.module === module && x.cible_type === type && x.cible_cle === cle).sort((a, b) => a.ordre - b.ordre)) parCase.set(l.case_code, l);
        return { rows: [...parCase.values()].map((l) => ({ ...l })) };
      }
      if (sql.startsWith('insert into public.reglages_ia')) {
        ordre += 1;
        const [module, case_code, cible_type, cible_cle, mode] = valeurs;
        const qui = journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1)?.valeurs ?? [];
        lignes.push({ ordre, module, case_code, cible_type, cible_cle, mode, cree_par: qui[1], par_ou: qui[4], cree_le: '2026-12-13T10:00:00Z' });
        return { rows: [] };
      }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const ouvertures = () => journal.filter((j) => /^begin/.test(j.sql)).length;
  return { ouvrir, journal, lignes, sqls: () => journal.map((j) => j.sql), ouvertures };
}
function service({ base = fausseBase(), configuration = async () => CONFIG } = {}) {
  const evenements = [];
  const s = creerServiceRegles({ lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e), maintenant: () => 1_800_000_000_000 });
  return { s, base, evenements };
}
const demande = (sur = {}) => ({ module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1, case_code: 'agence', mode: 'auto', mode_attendu: 'manuel', ...sur });
const posee = (base) => base.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1).valeurs;

describe('R0.2 sans ligne, le réglage est « manuel »', () => {
  test('R0.2 regles_lire rend manuel pour chaque case (agence, chantier, bl), « par défaut » vrai, sans rien écrire', async () => {
    const p = service();
    const r = await p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 });
    assert.equal(r.installe, true);
    assert.deepEqual(r.reglages.map((l) => [l.case_code, l.mode, l.par_defaut, l.cible_cle]), [['agence', 'manuel', true, F1], ['chantier', 'manuel', true, F1], ['bl', 'manuel', true, F1]]);
    assert.equal(r.defaut, 'manuel');
    assert.ok(p.base.sqls().every((q) => q === 'begin read only' || !/\b(insert|update|delete)\b/i.test(q)), 'aucune écriture');
    assert.equal(p.base.sqls().includes('begin'), false, 'transaction en lecture seule');
  });
  test('R0.2 sans clé : la liste des réglages écrits, vide au départ avec un message', async () => {
    const r = await service().s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur' });
    assert.deepEqual(r.reglages, []);
    assert.match(r.message, /Aucun réglage écrit/);
  });
});

describe('R0.2 bis lecture d\'une cible inconnue, auteur caché à n8n', () => {
  test('R0.2 une clé qui n\'est pas un fournisseur : 404 « cible inconnue », jamais « manuel par défaut »', async () => {
    const p = service();
    await assert.rejects(p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: INCONNU }), refuse(404, 'cible_inconnue'));
  });
  test('R0.7 n8n ne reçoit pas l\'adresse de la personne qui a réglé ; l\'écran la reçoit', async () => {
    const base = fausseBase({ reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'agence', cible_type: 'fournisseur', cible_cle: F1, mode: 'auto', cree_par: ALICE, par_ou: 'ecran', cree_le: '2026-12-13T10:00:00Z' }] });
    const p = service({ base });
    const args = { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 };
    assert.equal('cree_par' in (await p.s.lire(N8N, args)).reglages.find((l) => l.case_code === 'agence'), false);
    assert.equal((await p.s.lire(ECRAN, args)).reglages.find((l) => l.case_code === 'agence').cree_par, ALICE);
    assert.equal('cree_par' in (await p.s.lire(N8N, { module: 'achatsfactures', cible_type: 'fournisseur' })).reglages[0], false);
  });
});

describe('R0.3 et R0.4 deux écritures = deux lignes ; « a changé »', () => {
  test('R0.3 deux écritures successives : deux lignes, la dernière (ordre) fait foi, la première reste', async () => {
    const p = service();
    const a = await p.s.regler(ECRAN, demande({ mode: 'auto', mode_attendu: 'manuel' }));
    assert.equal(a.ancien_mode, 'manuel');
    const b = await p.s.regler(ECRAN, demande({ mode: 'manuel', mode_attendu: 'auto' }));
    assert.equal(b.ancien_mode, 'auto');
    assert.deepEqual(p.base.lignes.map((l) => l.mode), ['auto', 'manuel']);
    const r = await p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 });
    assert.equal(r.reglages.find((l) => l.case_code === 'agence').mode, 'manuel');
    assert.equal(r.reglages.find((l) => l.case_code === 'agence').par_defaut, false);
  });
  test('R0.3 le verrou de la clé est pris AVANT de lire le réglage courant (deux personnes au même instant : la seconde voit « a changé »)', async () => {
    const p = service();
    await p.s.regler(ECRAN, demande());
    const sqls = p.base.sqls();
    const verrou = sqls.findIndex((q) => q.includes('pg_advisory_xact_lock'));
    const courant = sqls.findIndex((q) => q.startsWith('select r.mode from public.reglages_ia'));
    const ajout = sqls.findIndex((q) => q.startsWith('insert into public.reglages_ia'));
    assert.ok(verrou > 0 && verrou < courant && courant < ajout);
  });
  test('R0.4 mode_attendu périmé : refus « a changé » (409), rien n\'est écrit', async () => {
    const p = service({ base: fausseBase({ reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'agence', cible_type: 'fournisseur', cible_cle: F1, mode: 'sans_ia' }] }) });
    await assert.rejects(p.s.regler(ECRAN, demande({ mode: 'auto', mode_attendu: 'manuel' })), refuse(409, 'a_change'));
    assert.equal(p.base.lignes.length, 1);
    assert.ok(!p.base.sqls().some((q) => q.startsWith('insert')));
    assert.ok(p.base.sqls().includes('rollback'));
  });
  test('R0.4 même mode que le réglage courant : rien à changer, aucune ligne de plus', async () => {
    const p = service();
    const r = await p.s.regler(ECRAN, demande({ mode: 'manuel', mode_attendu: 'manuel' }));
    assert.equal(r.inchange, true);
    assert.equal(p.base.lignes.length, 0);
  });
  test('R0.4 une cible qui n\'existe pas : 404, rien n\'est écrit', async () => {
    const p = service();
    await assert.rejects(p.s.regler(ECRAN, demande({ cible_cle: INCONNU })), refuse(404, 'cible_inconnue'));
    assert.equal(p.base.lignes.length, 0);
  });
});

describe('R0.5 une personne à l\'écran', () => {
  test('R0.5 manuel → auto à l\'écran : sous le rôle porte, la ligne porte son nom et par_ou = ecran', async () => {
    const p = service();
    const r = await p.s.regler(ECRAN, demande());
    assert.equal(r.mode, 'auto');
    assert.ok(p.base.sqls().includes('set local role porte'));
    const v = posee(p.base);
    assert.equal(v[1], ALICE);
    assert.equal(v[4], 'ecran');
    assert.equal(p.base.lignes[0].cree_par, ALICE);
    assert.equal(p.base.lignes[0].par_ou, 'ecran');
    assert.equal(p.base.sqls().at(-1), 'commit');
  });
  test('R0.5 l\'e-mail est mis en minuscules ; une voie écran sans adresse est refusée avant la base', async () => {
    const p = service();
    await p.s.regler({ voie: 'navigateur', email: ' Alice@Exemple.test ' }, demande());
    assert.equal(posee(p.base)[1], ALICE);
    const q = service();
    await assert.rejects(q.s.regler({ voie: 'navigateur', email: 'robot:regles' }, demande()), refuse(403, 'voie_refusee'));
    await assert.rejects(q.s.regler({ voie: 'navigateur', email: '' }, demande()), refuse(403, 'voie_refusee'));
    assert.equal(q.base.ouvertures(), 0);
  });
});

describe('R0.6 un assistant ne monte JAMAIS vers « auto »', () => {
  for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
    for (const profil of ['lecture', 'ecriture', 'complet']) {
      test(`R0.6 ${voie}, profil ${profil} : manuel → auto refusé AVANT la base`, async () => {
        const p = service();
        await assert.rejects(p.s.regler({ voie, email: ALICE, profil }, demande({ mode: 'auto', mode_attendu: 'manuel' })), (e) => e.statut === 403 && ['auto_ecran_seulement', 'profil_insuffisant'].includes(e.code));
        await assert.rejects(p.s.regler({ voie, email: ALICE, profil }, demande({ mode: 'auto', mode_attendu: 'sans_ia' })), (e) => e.statut === 403);
        assert.equal(p.base.ouvertures(), 0);
        assert.equal(p.base.lignes.length, 0);
      });
    }
    test(`R0.6 ${voie}, profil complet (celui d'un client aussi) : auto → manuel et manuel → sans_ia passent, par_ou = la voie de l'assistant`, async () => {
      const base = fausseBase({ reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'agence', cible_type: 'fournisseur', cible_cle: F1, mode: 'auto' }] });
      const p = service({ base });
      const r = await p.s.regler({ voie, email: ALICE, profil: 'complet' }, demande({ mode: 'manuel', mode_attendu: 'auto' }));
      assert.equal(r.mode, 'manuel');
      await p.s.regler({ voie, email: ALICE, profil: 'ecriture' }, demande({ mode: 'sans_ia', mode_attendu: 'manuel' }));
      assert.deepEqual(base.lignes.map((l) => l.mode), ['auto', 'manuel', 'sans_ia']);
      assert.equal(base.lignes[1].par_ou, { assistant: 'assistant', assistant_claude: 'assistant:claude', assistant_chatgpt: 'assistant:chatgpt' }[voie]);
    });
  }
  test('R0.6 un assistant ne peut pas « monter » d\'un rang non plus (sans_ia → manuel) ni répéter le même, et sans profil connu il n\'écrit rien', async () => {
    const p = service();
    await assert.rejects(p.s.regler({ voie: 'assistant', email: ALICE, profil: 'complet' }, demande({ mode: 'manuel', mode_attendu: 'sans_ia' })), refuse(403, 'assistant_baisse_seulement'));
    await assert.rejects(p.s.regler({ voie: 'assistant', email: ALICE, profil: 'complet' }, demande({ mode: 'manuel', mode_attendu: 'manuel' })), refuse(403, 'assistant_baisse_seulement'));
    await assert.rejects(p.s.regler({ voie: 'assistant', email: ALICE }, demande({ mode: 'sans_ia', mode_attendu: 'manuel' })), refuse(403, 'profil_insuffisant'));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('R0.6 « baisser » se juge aussi sur le réglage RÉEL : mode_attendu faux (l\'assistant croyait voir auto) → « a changé », rien d\'écrit', async () => {
    const p = service();   // le réglage réel est manuel (aucune ligne)
    await assert.rejects(p.s.regler({ voie: 'assistant', email: ALICE, profil: 'complet' }, demande({ mode: 'manuel', mode_attendu: 'auto' })), refuse(409, 'a_change'));
    assert.equal(p.base.lignes.length, 0);
  });
  test('R0.6 si le module ne déclare pas la voie de l\'assistant, même « baisser » est refusé (le moteur ne contourne jamais un refus du module)', async () => {
    const declarations = { achatsfactures: { ...DECLARATIONS.achatsfactures, voies: { ecran: 'tout', assistant: 'jamais', n8n: 'jamais' } } };
    const base = fausseBase({ reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'agence', cible_type: 'fournisseur', cible_cle: F1, mode: 'auto' }] });
    const s = creerServiceRegles({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, declarations });
    await assert.rejects(s.regler({ voie: 'assistant', email: ALICE, profil: 'complet' }, demande({ mode: 'manuel', mode_attendu: 'auto' })), refuse(403, 'assistant_baisse_seulement'));
    assert.equal(base.ouvertures(), 0);
    assert.equal(DECLARATIONS.achatsfactures.voies.assistant, 'baisser');
    assert.equal(DECLARATIONS.achatsfactures.voies.n8n, 'jamais');
    assert.ok(Object.isFrozen(DECLARATIONS) && Object.isFrozen(DECLARATIONS.achatsfactures) && Object.isFrozen(DECLARATIONS.achatsfactures.voies));
  });
});

describe('R0.7 n8n ne peut rien écrire, il peut lire', () => {
  test('R0.7 regles_regler par n8n : refus dans le service, AVANT d\'ouvrir la base, pour chaque mode', async () => {
    const p = service();
    for (const mode of MODES) for (const mode_attendu of MODES) {
      await assert.rejects(p.s.regler(N8N, demande({ mode, mode_attendu })), refuse(403, 'voie_refusee'));
    }
    assert.equal(p.base.journal.length, 0);
  });
  test('R0.7 regles_lire par n8n répond : la lecture passe par la voie du serveur robot_regles (rôle porte, lecture seule, par où robot:regles)', async () => {
    const p = service({ base: fausseBase({ reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'chantier', cible_type: 'fournisseur', cible_cle: F1, mode: 'auto', cree_par: ALICE, par_ou: 'ecran', cree_le: '2026-12-13T10:00:00Z' }] }) });
    const r = await p.s.lire(N8N, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 });
    assert.equal(r.reglages.find((l) => l.case_code === 'chantier').mode, 'auto');
    assert.ok(p.base.sqls().includes('begin read only'));
    assert.ok(p.base.sqls().includes('set local role porte'));
    const v = posee(p.base);
    assert.equal(v[1], 'robot:regles');
    assert.equal(v[4], 'robot:regles');
  });
});

describe('R0.8 profil lecture et lecture seule d\'une personne', () => {
  test('R0.8 un assistant de profil lecture LIT mais n\'écrit pas', async () => {
    const p = service();
    const r = await p.s.lire({ voie: 'assistant_claude', email: ALICE, profil: 'lecture' }, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 });
    assert.equal(r.reglages.length, 3);
    await assert.rejects(p.s.regler({ voie: 'assistant_claude', email: ALICE, profil: 'lecture' }, demande({ mode: 'sans_ia', mode_attendu: 'manuel' })), refuse(403, 'profil_insuffisant'));
    assert.equal(p.base.lignes.length, 0);
  });
  test('R0.8 ÉTAT RÉEL en V1 : le serveur ne connaît pas le rôle d\'une PERSONNE (la liste des comptes de la maison est une liste d\'adresses sans rôle) ; l\'écran grise l\'étoile en R2. Une personne reconnue par la porte peut donc régler', async () => {
    const p = service();
    const r = await p.s.regler({ voie: 'navigateur', email: 'lecteur-supposé@exemple.test' }, demande());
    assert.equal(r.mode, 'auto');
    const source = readFileSync(new URL('../functions/src/base/regles-ia.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\blecteur\b.*\bediteur\b|estCompteAutorise|comptes_autorises\s*\(/, 'aucune lecture d\'un rôle de personne côté serveur');
  });
});

describe('R0.9 un module non déclaré est refusé', () => {
  for (const module of ['courrier', 'devis', '', undefined, 'constructor', '__proto__']) {
    test(`R0.9 module « ${String(module)} » : refus en lecture et en écriture, base jamais ouverte`, async () => {
      const p = service();
      await assert.rejects(p.s.lire(ECRAN, { module, cible_type: 'fournisseur' }), refuse(403, 'module_non_declare'));
      await assert.rejects(p.s.regler(ECRAN, demande({ module })), refuse(403, 'module_non_declare'));
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('R0.9 seul achatsfactures est déclaré ; le Courrier (écran seulement, non branché) ne l\'est pas', () => {
    assert.deepEqual(Object.keys(DECLARATIONS), ['achatsfactures']);
    assert.deepEqual([...DECLARATIONS.achatsfactures.cases], ['agence', 'chantier', 'bl']);
  });
});

describe('R0.11 valeurs hors liste ou trop longues (côté service)', () => {
  const mauvaises = {
    'cible_type hors liste': { cible_type: 'chantier' }, 'case hors liste': { case_code: 'tri' }, 'mode hors liste': { mode: 'propose' }, 'mode_attendu hors liste': { mode_attendu: 'x' },
    'clé vide': { cible_cle: '' }, 'clé de 81 caractères': { cible_cle: 'x'.repeat(81) }, 'clé avec retour à la ligne': { cible_cle: 'a\nb' }, 'clé avec espace au début': { cible_cle: ' a' },
    'clé non texte': { cible_cle: 12 }, 'clé absente': { cible_cle: undefined },
  };
  for (const [nom, sur] of Object.entries(mauvaises)) {
    test(`R0.11 ${nom} : 400, base jamais ouverte`, async () => {
      const p = service();
      await assert.rejects(p.s.regler(ECRAN, demande(sur)), refuse(400, 'demande_invalide'));
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('R0.11 lecture : cible_type hors liste ou clé trop longue : 400 ; 80 caractères passent', async () => {
    const p = service();
    await assert.rejects(p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'chantier' }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: 'x'.repeat(81) }), refuse(400, 'demande_invalide'));
    const longue = 'x'.repeat(80);
    const q = service({ base: fausseBase({ fournisseurs: [longue] }) });
    assert.equal((await q.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: longue })).reglages.length, 3);
  });
  test('R0.11 la migration ne pose aucune clé étrangère et borne la clé (texte de 1 à 80 caractères)', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/088_reglages_ia.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    assert.doesNotMatch(sql, /\breferences\b|foreign key/i);
    assert.match(sql, /char_length\(cible_cle\) >= 1 and char_length\(cible_cle\) <= 80/);
  });
});

describe('R0.13 sans la table installée, rien ne plante', () => {
  test('R0.13 regles_lire : « non installé » proprement ; regles_regler : refus 503 lisible, rien d\'écrit', async () => {
    const p = service({ base: fausseBase({ installe: false }) });
    const r = await p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 });
    assert.equal(r.installe, false);
    assert.deepEqual(r.reglages, []);
    assert.equal(r.message, MESSAGES.non_installe);
    await assert.rejects(p.s.regler(ECRAN, demande()), refuse(503, 'non_installe'));
    assert.equal(p.base.lignes.length, 0);
  });
  test('R0.13 une table absente signalée par la base (42P01) : même réponse, jamais le texte de pg', async () => {
    const e = Object.assign(new Error('relation "reglages_ia" n\'existe pas alice@exemple.test'), { code: '42P01' });
    const p = service({ base: fausseBase({ erreurSur: 'to_regclass', erreur: e }) });
    await assert.rejects(p.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur' }), refuse(503, 'non_installe'));
    await assert.rejects(p.s.regler(ECRAN, demande()), refuse(503, 'non_installe'));
  });
  test('R0.13 base absente, base injoignable, panne imprévue : erreurs claires sans détail', async () => {
    const absent = service({ configuration: async () => { throw new ConfigurationAbsente('x'); } });
    await assert.rejects(absent.s.lire(ECRAN, { module: 'achatsfactures', cible_type: 'fournisseur' }), refuse(503, 'porte_non_branchee'));
    assert.equal(absent.base.journal.length, 0);
    const coupee = service({ base: { ...fausseBase(), ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
    await assert.rejects(coupee.s.regler(ECRAN, demande()), refuse(503, 'base_injoignable'));
    const casse = service({ base: fausseBase({ erreurSur: 'pg_advisory_xact_lock' }) });
    await assert.rejects(casse.s.regler(ECRAN, demande()), refuse(500, 'echec'));
    assert.ok(casse.base.sqls().includes('rollback'));
  });
  test('R0.13 les refus de la base (cadenas) deviennent des phrases lisibles', async () => {
    for (const [detail, code] of [['reglage_auto_ecran_seulement', 'auto_ecran_seulement'], ['reglage_voie_refusee', 'voie_refusee'], ['reglage_personne_obligatoire', 'voie_refusee']]) {
      const e = Object.assign(new Error('texte de la base alice@exemple.test'), { code: 'P0001', detail });
      const p = service({ base: fausseBase({ erreurSur: 'insert into public.reglages_ia', erreur: e }) });
      await assert.rejects(p.s.regler(ECRAN, demande()), refuse(403, code));
    }
  });
});

describe('R0.G le journal du service ne dit rien de personnel', () => {
  test('R0.G une ligne par appel : action, statut, code, durée ; ni e-mail, ni clé de fournisseur', async () => {
    const p = service();
    await p.s.executer(ECRAN, { action: ACTION_REGLER, ...demande() });
    await assert.rejects(p.s.executer(N8N, { action: ACTION_REGLER, ...demande() }), refuse(403, 'voie_refusee'));
    assert.deepEqual(p.evenements.map((e) => [e.action, e.statut, e.code ?? null]), [[ACTION_REGLER, 'ok', null], [ACTION_REGLER, 'refus', 'voie_refusee']]);
    assert.doesNotMatch(JSON.stringify(p.evenements), /alice|exemple|1111/);
  });
  test('R0.G une demande avec une clé inconnue, ou une action inconnue, ou un essai à blanc : 400, base jamais ouverte', async () => {
    const p = service();
    await assert.rejects(p.s.executer(ECRAN, { action: ACTION_REGLER, ...demande(), espace_id: 'autre' }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(ECRAN, { action: 'regles_autre' }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_LIRE, module: 'achatsfactures', cible_type: 'fournisseur' }), refuse(400, 'demande_invalide'));
    assert.equal(p.base.ouvertures(), 0);
  });
});

describe('R0.12 l\'acteur robot:regles : une voie du serveur, jamais une entrée HTTP, aucune écriture', () => {
  test('R0.12 la voie robot_regles : rôle porte, personne et « par où » robot:regles ; les voies d\'avant ne changent pas', () => {
    assert.equal(ROLES.robot_regles, 'porte');
    assert.equal(PAR_OU.robot_regles, 'robot:regles');
    assert.equal(UTILISATEUR_ROBOT_REGLES, 'robot:regles');
    assert.equal(UTILISATEUR_ROUTINE, 'robot:routine');
    assert.equal(PAR_OU.robot_copie, 'robot:copie');
    assert.equal(PAR_OU.routine, 'robot:routine');
    assert.ok(Object.isFrozen(ROLES) && Object.isFrozen(PAR_OU));
  });
  test('R0.12 AUCUNE entrée HTTP : la fonction qui reconnaît l\'appelant ne rend jamais cette voie, et aucun en-tête ne la nomme', () => {
    const src = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');
    const identifier = src.slice(src.indexOf('async function identifier('), src.indexOf('/** Ce que chaque voie a le droit de faire'));
    assert.ok(identifier.length > 100);
    assert.doesNotMatch(identifier, /robot_regles|robot:regles|UTILISATEUR_ROBOT_REGLES/);
    assert.deepEqual([...identifier.matchAll(/voie: '([a-z0-9_]+)'/g)].map((m) => m[1]).sort(), ['n8n', 'navigateur', 'robot_copie']);
    // La voie, le rôle et « par où » viennent des constantes du serveur (ROLES, PAR_OU), jamais d'un en-tête ni du corps.
    assert.doesNotMatch(src, /entete\(req, 'x-par-ou'\)|req\.body\.voie|corps\.voie/);
  });
  test('R0.12 une voie ÉCRAN ne peut pas se faire passer pour robot:regles : un jeton dont l\'adresse est « robot:regles » n\'est pas une adresse de la maison (403), et le service refuse une voie écran sans adresse', async () => {
    const base = fausseBase();
    const evenements = [];
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, journal: (e) => evenements.push(e),
      verifierJeton: async () => ({ email: 'robot:regles', email_verified: true, role: 'authenticated', espace_base: ESPACE }),
      estCompteAutorise: async (e) => e === ALICE,
      serviceRegles: creerServiceRegles({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir }),
    });
    const res = await appelerHttp(g, 'POST', `/action/${ACTION_REGLER}`, { entetes: { Authorization: 'Bearer x', Origin: ORIGINE }, corps: { action: ACTION_REGLER, ...demande() } });
    assert.equal(res.statut, 403);
    assert.equal(base.journal.length, 0);
  });
  test('R0.12 en R0 l\'acteur n\'écrit rien : la voie robot_regles n\'est servie par aucune écriture du service (seule la lecture de n8n l\'emprunte), et la migration lui refuse l\'écriture', () => {
    const src = readFileSync(new URL('../functions/src/base/regles-ia.js', import.meta.url), 'utf8');
    const emprunts = [...src.matchAll(/voie: 'robot_regles'/g)];
    assert.equal(emprunts.length, 1, 'un seul emprunt : la lecture pour n8n');
    const ecriture = src.slice(src.indexOf('async function regler('), src.indexOf('const CLES'));
    assert.doesNotMatch(ecriture, /robot_regles/);
    const sql = readFileSync(new URL('../outils/base/migrations/088_reglages_ia.sql', import.meta.url), 'utf8');
    assert.match(sql, /reglage_voie_refusee/);
    assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /create role|grant .* to robot_regles/i, 'aucun rôle Postgres propre');
  });
});

// ———————————————— la porte HTTP : branchement et non-régression des services à préfixe (R0.15) ; n8n lit mais n'écrit pas par la porte
const reponse = () => ({
  statut: null, entetes: {}, corps: undefined,
  status(s) { this.statut = s; return this; },
  set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
  send(b) { this.corps = b; return this; }, end() { return this; },
  json() { return JSON.parse(this.corps); },
});
async function appelerHttp(g, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = reponse();
  await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
function porte({ base = fausseBase(), serviceRegles, serviceAchats = null, serviceCourrier = null } = {}) {
  return creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
    verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: ESPACE }),
    estCompteAutorise: async (e) => e === ALICE,
    serviceRegles: serviceRegles ?? creerServiceRegles({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir }),
    serviceAchats, serviceCourrier,
  });
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const ENTETE_N8N = { 'X-Porte-Cle': CLE_N8N };

describe('R0.15 le branchement des deux actions', () => {
  test('R0.15 regles_lire et regles_regler sont servies à l\'écran (préfixe « regles_ » dans la liste de la porte) ; une action du même préfixe hors liste répond « Action inconnue » (404)', async () => {
    const base = fausseBase();
    const g = porte({ base });
    const lu = await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: NAV, corps: { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 } });
    assert.equal(lu.statut, 200);
    assert.equal(lu.json().ok, true);
    assert.equal(lu.json().reglages.length, 3);
    const regle = await appelerHttp(g, 'POST', `/action/${ACTION_REGLER}`, { entetes: NAV, corps: demande() });
    assert.equal(regle.statut, 200);
    assert.equal(regle.json().mode, 'auto');
    assert.equal(base.lignes.length, 1);
    for (const nom of ['regles_autre', 'regles_', 'regles_lire_tout', 'reglages_ia', 'regle_lire']) {
      const r = await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} });
      assert.equal(r.statut, 404, nom);
      assert.equal(r.json().message ?? r.json().erreur ?? r.json().error ?? 'Action inconnue.', 'Action inconnue.');
    }
  });
  test('R0.15 n8n par la porte HTTP : regles_lire répond (200) ; regles_regler est refusé (403) sans ouvrir la base', async () => {
    const base = fausseBase();
    const g = porte({ base });
    const lu = await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: ENTETE_N8N, corps: { module: 'achatsfactures', cible_type: 'fournisseur' } });
    assert.equal(lu.statut, 200);
    const ouvertesAvant = base.ouvertures();
    const ecr = await appelerHttp(g, 'POST', `/action/${ACTION_REGLER}`, { entetes: ENTETE_N8N, corps: demande() });
    assert.equal(ecr.statut, 403);
    assert.equal(base.ouvertures(), ouvertesAvant, 'aucune base ouverte pour le refus');
    assert.equal(base.lignes.length, 0);
  });
  test('R0.15 non-régression : un service des Achats (sans préfixe) et le Courrier gardent leurs actions ; le service des règles ne sert JAMAIS une action qui ne commence pas par « regles_ »', async () => {
    const base = fausseBase();
    const achats = { actions: ['achats_demo', 'regles_intrus'], executer: async () => ({ vu: 'achats' }) };
    const courrier = { actions: ['courrier_demo'], executer: async () => ({ vu: 'courrier' }) };
    const intrus = { actions: ['regles_lire', 'achats_intrus', 'courrier_intrus'], executer: async () => ({ vu: 'intrus' }) };
    const g = porte({ base, serviceAchats: achats, serviceCourrier: courrier, serviceRegles: intrus });
    assert.equal((await appelerHttp(g, 'POST', '/action/achats_demo', { entetes: NAV, corps: {} })).json().vu, 'achats');
    assert.equal((await appelerHttp(g, 'POST', '/action/courrier_demo', { entetes: NAV, corps: {} })).json().vu, 'courrier');
    assert.equal((await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: NAV, corps: {} })).json().vu, 'intrus', 'regles_lire reste servi par le service des règles');
    assert.equal((await appelerHttp(g, 'POST', '/action/achats_intrus', { entetes: NAV, corps: {} })).statut, 404);
    assert.equal((await appelerHttp(g, 'POST', '/action/courrier_intrus', { entetes: NAV, corps: {} })).statut, 404);
    assert.equal((await appelerHttp(g, 'POST', '/action/regles_intrus', { entetes: NAV, corps: {} })).statut, 404, 'le service des Achats ne sert pas « regles_* »');
    assert.equal((await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: NAV, corps: {} })).statut, 200);
  });
  test('R0.15 sans service des règles branché, les deux actions répondent « Action inconnue » (404) : rien ne plante', async () => {
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: fausseBase().ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async () => true,
    });
    for (const nom of [ACTION_LIRE, ACTION_REGLER]) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404);
  });
  test('R0.15 l\'ensemble du service : trois actions (A10 : + regles_exporter), dans l\'ordre, gelées', () => {
    const s = service().s;
    assert.deepEqual([...s.actions], [ACTION_LIRE, ACTION_REGLER, ACTION_EXPORTER]);
    assert.ok(Object.isFrozen(s.actions));
  });
});

describe('R0.G chez les clients et le branchement du serveur', () => {
  test('R0.G le service est branché dans functions/src/index.js (porte de la maison) ; il n\'existe pas dans functions-plateforme (aucun dossier base/ : « absent chez les clients »)', async () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /serviceRegles: creerServiceRegles\(/);
    assert.match(index, /import \{ creerServiceRegles \} from '\.\/base\/regles-ia\.js'/);
    const { existsSync } = await import('node:fs');
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
  });
});

// A10 (22/12/2026) : l'export des trois tables du moteur pour la Sauvegarde des achats (critère S14 du brief « étoile IA à l'écran »). Écran seulement, lecture seule.
describe('S14 export des réglages (regles_exporter)', () => {
  /** Faux `pg` de l'export : les trois tables présentes ou non, quelques lignes inventées. */
  function baseExport({ presentes = { reglages: true, propositions: true, validations: true }, lignes = {} } = {}) {
    const journal = [];
    const ouvrir = async () => ({
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role|set transaction)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql.includes('to_regclass')) return { rows: [presentes] };
        for (const t of ['reglages', 'propositions', 'validations']) if (sql === SQL_EXPORT[t]) return { rows: lignes[t] ?? [] };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() {},
    });
    return { ouvrir, journal, sqls: () => journal.map((j) => j.sql), ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length };
  }
  const R1 = { ordre: 1, module: 'achatsfactures', case_code: 'chantier', cible_type: 'fournisseur', cible_cle: F1, mode: 'sans_ia', cree_par: ALICE, par_ou: 'ecran', cree_le: new Date('2026-12-22T10:00:00Z') };
  const P1 = { id: 'p1', ordre: 1, module: 'achatsfactures', case_code: 'chantier', objet_type: 'facture', objet_cle: 'f1', valeur_proposee: 'c1', mode_lu: 'manuel', declencheur: 'arrivee', pause_raison: null };
  const V1 = { ordre: 1, proposition_id: 'p1', valeur_retenue: 'c1', origine: 'ia_validee', juste: true, valide_par: ALICE, valide_le: '2026-12-22T10:05:00Z', par_ou: 'ecran' };

  test('S14 l\'écran reçoit les trois tables, dates en texte ISO, dans une transaction en lecture seule', async () => {
    const base = baseExport({ lignes: { reglages: [R1], propositions: [P1], validations: [V1] } });
    const { s } = service({ base });
    const r = await s.executer(ECRAN, { action: ACTION_EXPORTER });
    assert.equal(r.ok, true);
    assert.equal(r.installe, true);
    assert.equal(r.tronque, false);
    assert.deepEqual(r.reglages, [{ ...R1, cree_le: '2026-12-22T10:00:00.000Z' }]);
    assert.deepEqual(r.propositions, [P1]);
    assert.deepEqual(r.validations, [V1]);
    // Jamais « select * » ; aucune écriture.
    for (const sql of Object.values(SQL_EXPORT)) { assert.ok(!/select \*/.test(sql)); assert.match(sql, /order by .*limit/); }
    assert.ok(!base.sqls().some((q) => /^(insert|update|delete)/i.test(q)));
    assert.ok(base.sqls().includes('begin read only'));
  });
  test('S14 un assistant, n8n et une demande avec un champ de trop sont refusés AVANT la base', async () => {
    const base = baseExport();
    const { s } = service({ base });
    await assert.rejects(s.executer({ voie: 'assistant_claude', email: ALICE, profil: 'complet' }, { action: ACTION_EXPORTER }), refuse(403, 'voie_refusee'));
    await assert.rejects(s.executer(N8N, { action: ACTION_EXPORTER }), refuse(403, 'voie_refusee'));
    await assert.rejects(s.executer(ECRAN, { action: ACTION_EXPORTER, module: 'achatsfactures' }), refuse(400, 'demande_invalide'));
    assert.equal(base.ouvertures(), 0);
  });
  test('S14 tables absentes : rien ne plante, listes vides, « installe » faux ; une seule table présente : installe vrai', async () => {
    const vide = await service({ base: baseExport({ presentes: { reglages: false, propositions: false, validations: false } }) }).s.executer(ECRAN, { action: ACTION_EXPORTER });
    assert.deepEqual([vide.installe, vide.reglages, vide.propositions, vide.validations], [false, [], [], []]);
    const une = await service({ base: baseExport({ presentes: { reglages: true, propositions: false, validations: false }, lignes: { reglages: [R1] } }) }).s.executer(ECRAN, { action: ACTION_EXPORTER });
    assert.equal(une.installe, true);
    assert.equal(une.reglages.length, 1);
  });
  test('S14 au-delà du plafond : la liste est coupée au plafond et « tronque » le dit', async () => {
    const trop = Array.from({ length: PLAFOND_EXPORT + 1 }, (_, i) => ({ ...R1, ordre: i + 1 }));
    const r = await service({ base: baseExport({ lignes: { reglages: trop } }) }).s.executer(ECRAN, { action: ACTION_EXPORTER });
    assert.equal(r.tronque, true);
    assert.equal(r.reglages.length, PLAFOND_EXPORT);
  });
});
