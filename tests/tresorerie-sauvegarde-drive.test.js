// Module Trésorerie, T1b : la COPIE DE NUIT vers un dossier Google Drive (rotation, dépôt, fonction de nuit, e-mail du lundi et aperçu, logique de l'écran).
// Aucune base réelle, aucun réseau, aucun Drive : faux PostgreSQL, faux `fetch`, faux jeton. Identifiants Drive INVENTÉS (« dossier-essai-0001 », « fichier-essai-nuit_1 »), données inventées
// (« Société A », 100 / 1 000 €). Préfixes : T1.R (rotation), T1.S (serveur), T1.C (e-mail et aperçu), T1.E (logique de l'écran ; l'écran lui-même : tests/e2e/tresorerie-copie-drive.spec.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import {
  creerServiceTresorerie, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, SQL_ECHEANCES, SQL_COPIE, SQL_SAUVEGARDE_INSTALLEE, LECTURES_SAUVEGARDE, CODES_ECHEC_COPIE,
} from '../functions/src/base/tresorerie-base.js';
import { SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import { SQL_ENTRER_COPIE, SQL_NOTER_COPIE, SQL_REMISE, MESSAGE_ALERTE_COPIE_ECHEC, ligneDeJournalCopie } from '../functions/src/base/tresorerie-copie.js';
import { TYPE_XLSX } from '../functions/src/base/tresorerie-excel.js';
import {
  casesDuJour, casesAttendues, nomFichier, NUITS_GARDEES, LUNDIS_GARDES, MOIS_GARDES, PLANNING_SAUVEGARDE, HEURE_SAUVEGARDE, PHRASE_ROTATION,
} from '../functions/src/base/tresorerie-sauvegarde-rotation.js';
import { deposer, PORTEE_DRIVE, ESSAIS, DELAI_MS, RESTE_MIN_REESSAI_MS } from '../functions/src/base/tresorerie-sauvegarde-drive.js';
import { creerServiceSauvegardeDrive, lireReglageSauvegarde, nomSecretSauvegarde, etatSauvegarde, lienDossier, DELAI_FONCTION_SECONDES } from '../functions/src/base/tresorerie-sauvegarde-nuit.js';
import { construireCourriel, lignesSauvegarde, SAUVEGARDE_PAS_BRANCHEE } from '../functions/src/base/tresorerie-courriel-contenu.js';
import { creerServiceCourriel, nomSecretEnvoi } from '../functions/src/base/tresorerie-courriel.js';
import { construirePrevision } from '../functions/src/base/tresorerie-prevision.js';
import { enCentimes } from '../functions/src/base/tresorerie-base.js';
import { etatCopie, lienDossierValide, TEXTES_EXCEL } from '../js/modules/tresorerie/logique-excel.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const ESPACE = 'espace-essai';
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const DOSSIER = 'dossier-essai-0001';
const FICHIERS = Object.fromEntries(casesAttendues().map((c) => [c, `fichier-essai-${c}`]));
const REGLAGE = () => JSON.stringify({ dossier: DOSSIER, fichiers: { ...FICHIERS } });
const NOM_SECRET = 'ESPACEESSAI_TRESORERIE_SAUVEGARDE_DRIVE';

// ------------------------------------------------------------------ outils

const ajouterJours = (jour, n) => new Date(Date.UTC(...jour.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0))) + n * 86_400_000).toISOString().slice(0, 10);
const jourSemaine = (jour) => ((new Date(`${jour}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

const ligne = (n, sur = {}) => ({
  echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01', montant_signe: '-1000.00',
  avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
});
const RESUME = { solde_saisi: '100000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '0.00', recu_depuis: '0.00', solde_calcule: '100000.00', a_payer_fin_mois: '1000.00', nb_sans_date: 0, a_recevoir_fin_mois: '0.00', dont_en_retard: '0.00', va_rester: '99000.00' };
const SEMAINES = [{ rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '1000.00', a_recevoir: '0.00', solde_fin: '99000.00' }];
const SQL_LECTURES = new Set(LECTURES_SAUVEGARDE.map(([, sql]) => sql));

/** Faux `pg` : note chaque requête. `installees` : le compte des règles de 099 ; `erreurSur` : la requête qui échoue (avec `erreur`) ; `derniere` : la dernière copie réussie de la vue (085). */
function fausseBase({ aujourdhui = '2026-12-15', installees = 6, erreurSur = null, erreur = null, ouvrirErreur = null, sansPrevision = false, derniere = '2026-12-14', erreurNoter = null } = {}) {
  const journal = [];
  const ouvrir = async () => {
    if (ouvrirErreur) throw ouvrirErreur;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role|savepoint|release savepoint)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (erreurSur === sql) { if (erreur) throw erreur; const e = new Error('détail interne 100,00 € Société A'); e.code = '57P01'; throw e; }
        if (sql === SQL_ENTRER_COPIE || sql === SQL_ACCES) return { rows: [{ qui: 'x', ouvert: true }] };
        if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
        if (sql === SQL_SAUVEGARDE_INSTALLEE) return { rows: [{ n: installees }] };
        if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
        if (sql === SQL_ECHEANCES) return { rows: [ligne(1), ligne(2, { nom: 'Société B', montant_signe: '-100.00' })] };
        if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };   // 199 pas installée : aucune alerte
        if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };   // 200 pas installée : aucune alerte
        if (sql === SQL_PREVISION) return { rows: sansPrevision ? [] : [RESUME] };
        if (sql === SQL_PREVISION_SEMAINES) return { rows: SEMAINES };
        if (sql === SQL_PREVISION_LIGNES) return { rows: [] };
        if (SQL_LECTURES.has(sql)) return { rows: [] };
        if (sql === SQL_NOTER_COPIE) { if (erreurNoter) throw erreurNoter; return { rows: [{ resultat: { jour: aujourdhui, reussie: valeurs[0] } }] }; }
        if (sql === SQL_COPIE) return { rows: [{ derniere_jour: derniere, nb_copies: derniere ? 1 : 0 }] };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, sqls: () => journal.map((j) => j.sql), notes: () => journal.filter((j) => j.sql === SQL_NOTER_COPIE).map((j) => j.valeurs) };
}

/** Le contenu d'un corps multipart envoyé (2e partie) : ce que Drive recevrait. */
function contenuEnvoye(corps, type) {
  const frontiere = /boundary=([^;]+)/.exec(type)[1];
  const marque = Buffer.from(`--${frontiere}\r\nContent-Type: ${TYPE_XLSX}\r\n\r\n`);
  const debut = corps.indexOf(marque) + marque.length;
  const fin = corps.lastIndexOf(Buffer.from(`\r\n--${frontiere}--`));
  return corps.subarray(debut, fin);
}
const md5 = (b) => createHash('md5').update(b).digest('hex');
const reponse = (status, corps) => ({ status, text: async () => (typeof corps === 'string' ? corps : JSON.stringify(corps ?? {})) });
const erreurGoogle = (status, reason, texte = 'Le texte de Google cite « 2026-12-15 tresorerie (nuit).xlsx » et dossier-essai-0001') => reponse(status, { error: { code: status, message: texte, errors: [{ reason, message: texte }] } });

/** Faux `fetch` de Drive : `repondre(appel, n)` rend la réponse ; par défaut une réécriture réussie (bon id, bon dossier, bon type, bonne empreinte). Note chaque appel. */
function fauxFetch(repondre = null) {
  const appels = [];
  const f = async (adresse, init) => {
    const id = decodeURIComponent(/\/files\/([^?]+)\?/.exec(adresse)?.[1] ?? '');
    const appel = { adresse, methode: init.method, entetes: init.headers, id, contenu: contenuEnvoye(init.body, init.headers['Content-Type']), corps: init.body, signal: init.signal };
    appels.push(appel);
    const r = repondre ? await repondre(appel, appels.length) : null;
    if (r instanceof Error) throw r;
    return r ?? reponse(200, { id, trashed: false, parents: [DOSSIER], mimeType: TYPE_XLSX, md5Checksum: md5(appel.contenu) });
  };
  return { f, appels };
}

function service({ base = fausseBase(), secret = REGLAGE(), modules = ['tresorerie'], configuration = async () => CONFIG, fetch = fauxFetch(), jeton = async () => 'jeton-essai', deposerAvec = null } = {}) {
  const evenements = [];
  const secretsLus = [];
  const s = creerServiceSauvegardeDrive({
    lireConfiguration: configuration, ouvrirConnexion: base.ouvrir,
    lireSecret: async (nom) => { secretsLus.push(nom); if (secret instanceof Error) throw secret; return secret; },
    lireModulesActifs: async () => { if (modules instanceof Error) throw modules; return modules; },
    obtenirJeton: jeton, deposer: deposerAvec ?? ((args) => deposer({ ...args, dormir: async () => {} })), fetch: fetch.f, maintenant: () => 1_800_000_000_000, journal: (e) => evenements.push(e),
  });
  return { s, base, fetch, evenements, secretsLus, lignes: () => evenements.map((e) => ligneDeJournalCopie(e)) };
}
const alertes = (p) => p.evenements.filter((e) => e.severity === 'ERROR');
const absent = () => Object.assign(new Error('5 NOT_FOUND: Secret [projects/x/secrets/y] not found'), { code: 5 });

// ------------------------------------------------------------------ T1.R : la rotation

describe('T1.R la rotation (fonction pure)', () => {
  test('T1.R1 60 jours de suite : une case nuit_* par jour, réécrite 15 jours plus tard ; à tout jour, les 15 cases = les 15 dernières nuits', () => {
    const depart = '2026-11-02';
    const occupant = new Map();
    for (let i = 0; i < 60; i += 1) {
      const jour = ajouterJours(depart, i);
      const nuits = casesDuJour(jour).filter((c) => c.startsWith('nuit_'));
      assert.equal(nuits.length, 1, jour);
      const cas = nuits[0];
      if (i >= NUITS_GARDEES) assert.equal(occupant.get(cas), ajouterJours(jour, -NUITS_GARDEES), `${cas} réécrite 15 jours plus tard`);
      occupant.set(cas, jour);
      if (i >= NUITS_GARDEES - 1) {
        const attendus = Array.from({ length: NUITS_GARDEES }, (_, k) => ajouterJours(jour, -k)).sort();
        assert.deepEqual([...occupant.values()].sort(), attendus, `le ${jour}, les 15 cases = les 15 dernières nuits`);
        assert.equal(occupant.size, NUITS_GARDEES);
      }
    }
  });

  test('T1.R2 20 lundis : une case lundi_* en plus chaque lundi, réécrite 8 lundis plus tard ; un mardi n\'en écrit aucune', () => {
    const premierLundi = '2026-01-05';
    assert.equal(jourSemaine(premierLundi), 1);
    const occupant = new Map();
    for (let i = 0; i < 20; i += 1) {
      const lundi = ajouterJours(premierLundi, 7 * i);
      const l = casesDuJour(lundi).filter((c) => c.startsWith('lundi_'));
      assert.equal(l.length, 1, lundi);
      if (i >= LUNDIS_GARDES) assert.equal(occupant.get(l[0]), ajouterJours(lundi, -7 * LUNDIS_GARDES));
      occupant.set(l[0], lundi);
      assert.equal(casesDuJour(ajouterJours(lundi, 1)).filter((c) => c.startsWith('lundi_')).length, 0, 'le mardi : aucune case lundi');
      for (let j = 1; j < 7; j += 1) assert.ok(!casesDuJour(ajouterJours(lundi, j)).some((c) => c.startsWith('lundi_')));
    }
    assert.equal(occupant.size, LUNDIS_GARDES);
  });

  test('T1.R3 30 mois : mois_MM chaque 1er ; changement d\'année ; mois de 28, 29, 30, 31 jours ; un 1er qui est un lundi écrit 3 cases', () => {
    for (let i = 0; i < 30; i += 1) {
      const a = 2027 + Math.floor((10 + i) / 12) - 1;
      const m = ((10 + i) % 12) + 1;
      const premier = `${a}-${String(m).padStart(2, '0')}-01`;
      assert.ok(casesDuJour(premier).includes(`mois_${String(m).padStart(2, '0')}`), premier);
      const veille = ajouterJours(premier, -1);
      assert.ok(!casesDuJour(veille).some((c) => c.startsWith('mois_')), `la veille (${veille}) : aucune case mois`);
    }
    // Fins de mois de 28, 29, 30 et 31 jours : le lendemain est bien un 1er, et seul lui écrit la case du mois.
    for (const [fin, premier] of [['2027-02-28', '2027-03-01'], ['2028-02-29', '2028-03-01'], ['2027-04-30', '2027-05-01'], ['2027-12-31', '2028-01-01']]) {
      assert.equal(ajouterJours(fin, 1), premier);
      assert.ok(!casesDuJour(fin).some((c) => c.startsWith('mois_')));
      assert.ok(casesDuJour(premier).some((c) => c.startsWith('mois_')));
    }
    assert.ok(casesDuJour('2028-01-01').includes('mois_01'), 'changement d\'année');
    // Un 1er qui est un lundi : 3 cases.
    assert.equal(jourSemaine('2026-06-01'), 1);
    const trois = casesDuJour('2026-06-01');
    assert.equal(trois.length, 3);
    assert.deepEqual(trois.map((c) => c.split('_')[0]), ['nuit', 'lundi', 'mois']);
    assert.ok(trois.includes('mois_06'));
  });

  test('T1.R4 un calendrier qui traverse les deux changements d\'heure : aucune case sautée ni doublée ; date mal formée ou impossible → null', () => {
    for (const [debut, nb] of [['2026-03-20', 20], ['2026-10-18', 20]]) {   // changement d'heure le 29/03/2026 et le 25/10/2026
      let avant = null;
      for (let i = 0; i < nb; i += 1) {
        const jour = ajouterJours(debut, i);
        const k = Number(casesDuJour(jour)[0].split('_')[1]);
        if (avant !== null) assert.equal(k, (avant % NUITS_GARDEES) + 1, `${jour} : la case suit celle de la veille`);
        avant = k;
      }
    }
    // Indépendant du fuseau du serveur : la même date donne les mêmes cases quel que soit TZ (calcul en UTC sur les trois nombres).
    const avantTz = process.env.TZ;
    try {
      const reference = casesDuJour('2026-03-29');
      process.env.TZ = 'Pacific/Kiritimati';
      assert.deepEqual(casesDuJour('2026-03-29'), reference);
    } finally { if (avantTz === undefined) delete process.env.TZ; else process.env.TZ = avantTz; }
    for (const faux of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-2-03', '15/12/2026', '', null, undefined, 20261215, '2026-12-15T00:00:00Z', ' 2026-12-15']) assert.equal(casesDuJour(faux), null, String(faux));
  });

  test('T1.R5 jamais plus de 35 fichiers sur 3 ans simulés ; casesAttendues() = 35 ; les constantes 15, 8, 12 ne sont écrites qu\'à un seul endroit', () => {
    const touchees = new Set();
    for (let i = 0; i < 3 * 366; i += 1) for (const c of casesDuJour(ajouterJours('2027-01-01', i))) touchees.add(c);
    assert.equal(touchees.size, 35);
    assert.equal(casesAttendues().length, 35);
    assert.equal(new Set(casesAttendues()).size, 35);
    assert.deepEqual([...touchees].sort(), [...casesAttendues()].sort());
    assert.deepEqual([NUITS_GARDEES, LUNDIS_GARDES, MOIS_GARDES], [15, 8, 12]);
    // Grep : les trois constantes ne sont DÉFINIES que dans le fichier de rotation ; aucun autre fichier du serveur ne calcule une rotation (modulo 15 ou 8, « nuit_ » fabriqué).
    const fichiers = lister(join(RACINE, 'functions/src'));
    for (const f of fichiers) {
      const t = readFileSync(f, 'utf8');
      if (f.endsWith('tresorerie-sauvegarde-rotation.js')) continue;
      assert.doesNotMatch(t, /(NUITS_GARDEES|LUNDIS_GARDES|MOIS_GARDES)\s*=/, f);
      if (!/tresorerie|sauvegarde/.test(f)) continue;   // la rotation n'a de sens que dans la Trésorerie (ailleurs, un « % 8 » ne dit rien d'une copie)
      assert.doesNotMatch(t, /%\s*(15|8)\b/, f);   // « % 12 » sert aux mois du tableau (tresorerie-onglets.js)
      assert.doesNotMatch(t, /[`'"]nuit_|[`'"]lundi_|[`'"]mois_/, f);
    }
  });

  test('T1.R6 noms de fichier : la date de la base, le suffixe de la case', () => {
    assert.equal(nomFichier('2026-12-15', 'nuit_3'), '2026-12-15 tresorerie (nuit).xlsx');
    assert.equal(nomFichier('2026-06-01', 'lundi_8'), '2026-06-01 tresorerie (lundi).xlsx');
    assert.equal(nomFichier('2026-06-01', 'mois_06'), '2026-06-01 tresorerie (1er du mois).xlsx');
    assert.equal(nomFichier('2026-02-30', 'nuit_1'), null);
    assert.equal(nomFichier('2026-12-15', 'nuit_16'), null);
    assert.equal(nomFichier('2026-12-15', 'autre'), null);
  });
});

function lister(dossier) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) { if (nom !== 'node_modules') sortie.push(...lister(chemin)); } else if (nom.endsWith('.js')) sortie.push(chemin);
  }
  return sortie;
}

// ------------------------------------------------------------------ T1.S : le serveur

describe('T1.S la fonction de nuit et le dépôt dans Drive', () => {
  test('T1.S1 jour normal : lecture « repeatable read » par robot:copie, une fabrication, un dépôt, noter(true, « ok »)', async () => {
    const p = service();
    const r = await p.s.passage();
    assert.equal(r.motif, 'ok');
    const sqls = p.base.sqls();
    assert.ok(sqls.includes('begin isolation level repeatable read read only'), 'une lecture seule, un seul état');
    assert.ok(sqls.indexOf(SQL_ENTRER_COPIE) < sqls.indexOf(SQL_SAUVEGARDE_INSTALLEE), 'identité du robot de lecture avant de lire');
    assert.equal(sqls.filter((s) => s === SQL_ECHEANCES).length, 1, 'une seule lecture, une seule fabrication');
    assert.equal(p.fetch.appels.length, 1);
    assert.equal(p.fetch.appels[0].id, FICHIERS[casesDuJour('2026-12-15')[0]]);
    assert.deepEqual(p.base.notes(), [[true, 'ok']]);
    assert.deepEqual(alertes(p), []);
    assert.deepEqual(p.secretsLus, [NOM_SECRET]);
    // Le contenu déposé est un vrai classeur (zip), la sauvegarde COMPLÈTE.
    assert.equal(p.fetch.appels[0].contenu.subarray(0, 2).toString('latin1'), 'PK');
    const meta = p.fetch.appels[0].corps.toString('utf8').split('\r\n').find((l) => l.startsWith('{'));
    assert.deepEqual(JSON.parse(meta), { name: '2026-12-15 tresorerie (nuit).xlsx', mimeType: TYPE_XLSX });
  });

  test('T1.S2 lundi 1er : 3 dépôts du MÊME fichier, une seule ligne notée', async () => {
    const p = service({ base: fausseBase({ aujourdhui: '2026-06-01' }) });
    const r = await p.s.passage();
    assert.equal(r.motif, 'ok');
    assert.equal(p.fetch.appels.length, 3);
    assert.deepEqual(p.fetch.appels.map((a) => a.id), casesDuJour('2026-06-01').map((c) => FICHIERS[c]));
    assert.equal(new Set(p.fetch.appels.map((a) => md5(a.contenu))).size, 1, 'le même fichier, fabriqué une fois');
    assert.deepEqual(p.fetch.appels.map((a) => JSON.parse(a.corps.toString('utf8').split('\r\n').find((l) => l.startsWith('{'))).name),
      ['2026-06-01 tresorerie (nuit).xlsx', '2026-06-01 tresorerie (lundi).xlsx', '2026-06-01 tresorerie (1er du mois).xlsx']);
    assert.deepEqual(p.base.notes(), [[true, 'ok']]);
  });

  test('T1.S3 échec du 2e dépôt sur 3 : le 3e est quand même tenté ; noter(false, code) + alerte ; aucun appel de suppression', async () => {
    const fetch = fauxFetch((a, n) => (n === 2 ? reponse(404, { error: { code: 404 } }) : null));
    const p = service({ base: fausseBase({ aujourdhui: '2026-06-01' }), fetch });
    const r = await p.s.passage();
    assert.equal(r.code, 'dossier_introuvable');
    assert.equal(fetch.appels.length, 3, 'le 3e dépôt est tenté');
    assert.deepEqual(p.base.notes(), [[false, 'dossier_introuvable']]);
    assert.equal(alertes(p).length, 1);
    assert.equal(alertes(p)[0].message, MESSAGE_ALERTE_COPIE_ECHEC);
    assert.ok(fetch.appels.every((a) => a.methode === 'PATCH'));
  });

  test('T1.S4 chaque réponse de Google devient son code ; essais répétés seulement sur réseau, 5xx, 429 et rateLimit', async () => {
    const octets = Buffer.from('PK contenu essai');
    const cas = [
      ['403 quota', () => erreurGoogle(403, 'storageQuotaExceeded'), 'espace_plein', 1],
      ['403 quotaExceeded', () => erreurGoogle(403, 'quotaExceeded'), 'espace_plein', 1],
      ['403 rateLimit', () => erreurGoogle(403, 'rateLimitExceeded'), 'connexion', ESSAIS],
      ['403 userRateLimit', () => erreurGoogle(403, 'userRateLimitExceeded'), 'connexion', ESSAIS],
      ['429', () => reponse(429, {}), 'connexion', ESSAIS],
      ['403 autre', () => erreurGoogle(403, 'insufficientFilePermissions'), 'acces_refuse', 1],
      ['403 sans corps', () => reponse(403, 'pas du json'), 'acces_refuse', 1],
      ['401', () => reponse(401, {}), 'acces_refuse', 1],
      ['404', () => reponse(404, {}), 'dossier_introuvable', 1],
      ['400', () => reponse(400, {}), 'fichier_refuse', 1],
      ['413', () => reponse(413, {}), 'fichier_refuse', 1],
      ['500 ×3', () => reponse(500, {}), 'connexion', ESSAIS],
      ['503 ×3', () => reponse(503, {}), 'connexion', ESSAIS],
      ['délai', () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), 'connexion', ESSAIS],
      ['réseau', () => new TypeError('fetch failed'), 'connexion', ESSAIS],
      ['409', () => reponse(409, {}), 'autre', 1],
      ['302', () => reponse(302, {}), 'autre', 1],
    ];
    for (const [nom, rep, code, nb] of cas) {
      const fetch = fauxFetch(() => rep());
      const pauses = [];
      const r = await deposer({ jeton: 'jeton-essai', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: fetch.f, dormir: async (ms) => { pauses.push(ms); } });
      assert.deepEqual(r, { ok: false, code }, nom);
      assert.equal(fetch.appels.length, nb, `${nom} : ${nb} essai(s)`);
      assert.equal(pauses.length, nb - 1, `${nom} : pauses courtes entre les essais`);
      assert.ok(pauses.every((ms) => ms <= 5000));
    }
    // Un 500 puis une réussite : réussi au 2e essai.
    const fetch = fauxFetch((a, n) => (n === 1 ? reponse(500, {}) : null));
    assert.deepEqual(await deposer({ jeton: 'j', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: fetch.f, dormir: async () => {} }), { ok: true });
    // Jeton impossible à obtenir : « connexion », Drive jamais appelé.
    const sans = fauxFetch();
    assert.deepEqual(await deposer({ jeton: async () => { throw new Error('metadata server indisponible'); }, idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: sans.f }), { ok: false, code: 'connexion' });
    assert.deepEqual(await deposer({ jeton: async () => '', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: sans.f }), { ok: false, code: 'connexion' });
    assert.equal(sans.appels.length, 0);
    // Un délai de 60 s par appel.
    assert.equal(DELAI_MS, 60_000);
    const vu = fauxFetch();
    await deposer({ jeton: 'j', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: vu.f });
    assert.ok(vu.appels[0].signal instanceof AbortSignal);
  });

  test('T1.S5 contrôle de la réponse du PATCH : corbeille ou hors du dossier → dossier_introuvable ; type ou MD5 différents → fichier_refuse', async () => {
    const octets = Buffer.from('PK contenu essai');
    const bon = { id: FICHIERS.nuit_1, trashed: false, parents: [DOSSIER], mimeType: TYPE_XLSX, md5Checksum: md5(octets) };
    const essai = async (corps) => deposer({ jeton: 'j', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets, fetch: fauxFetch(() => reponse(200, corps)).f, dormir: async () => {} });
    assert.deepEqual(await essai(bon), { ok: true });
    assert.deepEqual(await essai({ ...bon, trashed: true }), { ok: false, code: 'dossier_introuvable' });
    assert.deepEqual(await essai({ ...bon, parents: ['autre-dossier-0002'] }), { ok: false, code: 'dossier_introuvable' });
    assert.deepEqual(await essai({ ...bon, parents: undefined }), { ok: false, code: 'dossier_introuvable' });
    assert.deepEqual(await essai({ ...bon, mimeType: 'application/vnd.google-apps.spreadsheet' }), { ok: false, code: 'fichier_refuse' });
    assert.deepEqual(await essai({ ...bon, md5Checksum: md5(Buffer.from('autre')) }), { ok: false, code: 'fichier_refuse' });
    assert.deepEqual(await essai({ ...bon, id: 'un-autre-fichier-0003' }), { ok: false, code: 'autre' });
    assert.deepEqual(await essai('pas du json'), { ok: false, code: 'autre' });
  });

  test('T1.S6 secret absent : rien noté, Drive jamais appelé ; secret mal formé (34, 36 cases, identifiant en double, caractère interdit…) : noter(false, « autre ») + alerte', async () => {
    const p = service({ secret: absent() });
    assert.equal((await p.s.passage()).motif, 'pas_branchee');
    assert.deepEqual(p.base.notes(), []);
    assert.equal(p.fetch.appels.length, 0);
    assert.deepEqual(alertes(p), []);
    assert.equal(p.evenements.length, 1);
    assert.equal(p.evenements[0].motif, 'pas_branchee');
    const sans = (c) => { const f = { ...FICHIERS }; delete f[c]; return f; };
    const mauvais = [
      ['34 cases', { dossier: DOSSIER, fichiers: sans('mois_12') }],
      ['36 cases', { dossier: DOSSIER, fichiers: { ...FICHIERS, nuit_16: 'fichier-essai-nuit_16' } }],
      ['identifiant en double', { dossier: DOSSIER, fichiers: { ...FICHIERS, nuit_2: FICHIERS.nuit_1 } }],
      ['caractère interdit', { dossier: DOSSIER, fichiers: { ...FICHIERS, nuit_3: 'fichier/../essai' } }],
      ['identifiant trop court', { dossier: DOSSIER, fichiers: { ...FICHIERS, nuit_3: 'court' } }],
      ['dossier = un fichier', { dossier: FICHIERS.nuit_1, fichiers: { ...FICHIERS } }],
      ['dossier absent', { fichiers: { ...FICHIERS } }],
      ['clé en trop', { dossier: DOSSIER, fichiers: { ...FICHIERS }, cle: 'x' }],
    ];
    for (const [nom, valeur] of mauvais) {
      assert.equal(lireReglageSauvegarde(JSON.stringify(valeur)), null, nom);
      const q = service({ secret: JSON.stringify(valeur) });
      const r = await q.s.passage();
      assert.deepEqual(r, { motif: 'echec', code: 'autre' }, nom);
      assert.deepEqual(q.base.notes(), [[false, 'autre']], nom);
      assert.equal(alertes(q).length, 1, nom);
      assert.equal(alertes(q)[0].motif, 'reglage');
      assert.equal(q.fetch.appels.length, 0, nom);
    }
    for (const texte of ['pas du json', '[]', 'null', '']) assert.equal(lireReglageSauvegarde(texte), null, texte);
    assert.ok(lireReglageSauvegarde(REGLAGE()));
    // Droit refusé (code 7) : Secret Manager répond ainsi aussi pour un secret pas encore créé (droit donné secret par secret) : « pas branchée », UNE ligne WARNING, rien noté, aucune alerte.
    const refus = service({ secret: Object.assign(new Error('7 PERMISSION_DENIED: Permission denied on resource'), { code: 7 }) });
    assert.equal((await refus.s.passage()).motif, 'reglage_illisible');
    assert.deepEqual(alertes(refus), []);
    assert.deepEqual(refus.base.notes(), []);
    assert.equal(refus.fetch.appels.length, 0);
    assert.deepEqual(refus.evenements.map((e) => [e.severity, e.motif]), [['WARNING', 'reglage_illisible']]);
    // Une autre panne de lecture du secret : une panne du réglage (notée, alerte).
    const panne = service({ secret: Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }) });
    assert.deepEqual(await panne.s.passage(), { motif: 'echec', code: 'autre' });
    assert.equal(alertes(panne)[0].motif, 'reglage_illisible');
    assert.equal(nomSecretSauvegarde('espace-essai'), NOM_SECRET);
  });

  test('T1.S7 seulement des PATCH vers upload/drive/v3/files/<id> avec fields ; le seul fichier qui parle à Drive ne crée, ne supprime, ne partage rien ; un seul endroit pour le jeton', async () => {
    const p = service({ base: fausseBase({ aujourdhui: '2026-06-01' }) });
    await p.s.passage();
    for (const a of p.fetch.appels) {
      assert.equal(a.methode, 'PATCH');
      assert.match(a.adresse, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\/fichier-essai-[a-z0-9_]+\?uploadType=multipart&supportsAllDrives=true&fields=id%2Ctrashed%2Cparents%2CmimeType%2Cmd5Checksum$/);
      assert.equal(a.entetes.Authorization, 'Bearer jeton-essai');
    }
    const drive = readFileSync(join(RACINE, 'functions/src/base/tresorerie-sauvegarde-drive.js'), 'utf8');
    const code = drive.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');   // le code, sans les commentaires
    assert.doesNotMatch(code, /delete/i);
    assert.doesNotMatch(code.replace(/trashed/g, ''), /trash/i, 'seul le champ « trashed » de la réponse est lu');
    assert.doesNotMatch(code, /permissions/i);
    assert.doesNotMatch(code, /\/copy|method:\s*'(POST|PUT|DELETE)'|uploadType=resumable/);
    assert.doesNotMatch(code, /drive\/v3\/files'?\s*[,)`]/, 'aucune création (POST sur la liste des fichiers)');
    assert.equal((code.match(/method:/g) ?? []).length, 1);
    assert.match(code, /method: 'PATCH'/);
    // Les deux seuls fichiers du serveur qui contiennent l'adresse de dépôt de Drive : la copie de la Trésorerie, et la sauvegarde du client (C2, droit drive.file, ses essais : C2-*).
    const fichiers = lister(join(RACINE, 'functions/src'));
    assert.deepEqual(fichiers.filter((f) => readFileSync(f, 'utf8').includes('googleapis.com/upload/drive')).map((f) => f.slice(RACINE.length)), ['functions/src/base/tresorerie-sauvegarde-drive.js', 'functions/src/sauvegarde-client/drive.js']);
    assert.deepEqual(fichiers.filter((f) => readFileSync(f, 'utf8').includes('auth/drive')).map((f) => f.slice(RACINE.length)), ['functions/src/base/tresorerie-sauvegarde-drive.js', 'functions/src/sauvegarde-client/drive.js']);
    assert.equal(PORTEE_DRIVE, 'https://www.googleapis.com/auth/drive');
    assert.equal((drive.match(/new GoogleAuth\(/g) ?? []).length, 1);
    assert.match(drive, /await import\('google-auth-library'\)/, 'chargée à l\'exécution');
    assert.doesNotMatch(drive, /keyFile|credentials\s*:|private_key/, 'aucune clé, aucun fichier de clé');
    // index.js branche le jeton et le dépôt de ce fichier, sans en fabriquer d'autre.
    const index = readFileSync(join(RACINE, 'functions/src/index.js'), 'utf8');
    assert.match(index, /obtenirJeton: obtenirJetonDrive/);
    assert.match(index, /deposer: deposerDrive/);
  });

  test('T1.S8 règles de 099 absentes (sauvegarde_pas_installee) : noter(false, « autre ») + alerte, Drive jamais appelé ; date mal formée : idem', async () => {
    for (const base of [fausseBase({ installees: 4 }), fausseBase({ aujourdhui: '2026-02-30' }), fausseBase({ aujourdhui: 'demain' }), fausseBase({ sansPrevision: true })]) {
      const p = service({ base });
      assert.deepEqual(await p.s.passage(), { motif: 'echec', code: 'autre' });
      assert.deepEqual(p.base.notes(), [[false, 'autre']]);
      assert.equal(alertes(p).length, 1);
      assert.equal(p.fetch.appels.length, 0);
    }
    const p = service({ base: fausseBase({ installees: 0 }) });
    await p.s.passage();
    assert.equal(alertes(p)[0].motif, 'pas_installee');
    assert.ok(!p.base.sqls().includes(SQL_ECHEANCES), 'rien d\'autre n\'est lu');
  });

  test('T1.S9 module éteint, pas de base, migration 085 absente : fin sans erreur, rien noté', async () => {
    const eteint = service({ modules: ['achats'] });
    assert.equal((await eteint.s.passage()).motif, 'module_eteint');
    assert.equal(eteint.base.journal.length, 0);
    assert.deepEqual(eteint.secretsLus, [], 'le réglage n\'est même pas lu');
    const sansBase = service({ configuration: async () => { throw new ConfigurationAbsente('pas de secret'); } });
    assert.equal((await sansBase.s.passage()).motif, 'pas_de_base');
    const err = Object.assign(new Error('function public.tresorerie_entrer_copie() does not exist'), { code: '42883' });
    const sans085 = service({ base: fausseBase({ erreurSur: SQL_ENTRER_COPIE, erreur: err }) });
    assert.equal((await sans085.s.passage()).motif, 'pas_installe');
    // Une AUTRE table ou fonction absente (après l'entrée du robot) n'est pas un silence : échec noté et alerte.
    const autreAbsente = service({ base: fausseBase({ erreurSur: SQL_ECHEANCES, erreur: Object.assign(new Error('relation absente'), { code: '42P01' }) }) });
    assert.deepEqual(await autreAbsente.s.passage(), { motif: 'echec', code: 'autre' });
    assert.equal(alertes(autreAbsente)[0].motif, 'lecture');
    assert.deepEqual(autreAbsente.base.notes(), [[false, 'autre']]);
    for (const p of [eteint, sansBase, sans085]) {
      assert.deepEqual(alertes(p), []);
      assert.deepEqual(p.base.notes(), []);
      assert.equal(p.fetch.appels.length, 0);
    }
    // Les modules illisibles : une alerte, rien d'écrit.
    const illisibles = service({ modules: new Error('modules_illisibles') });
    await illisibles.s.passage();
    assert.equal(alertes(illisibles).length, 1);
    assert.equal(illisibles.base.journal.length, 0);
    // La base injoignable à la lecture : une alerte (la ligne n'a pas pu être notée, l'alerte le dit).
    const injoignable = service({ base: fausseBase({ erreurSur: SQL_SAUVEGARDE_INSTALLEE, erreur: new ErreurConnexionBase('coupée'), erreurNoter: new ErreurConnexionBase('coupée') }) });
    assert.deepEqual(await injoignable.s.passage(), { motif: 'echec', code: 'autre' });
    assert.equal(alertes(injoignable).length, 1);
    assert.equal(alertes(injoignable)[0].statut, 'non_note');
  });

  test('T1.S10 le journal ne contient jamais un identifiant Drive, un nom de fichier, un montant, un nom de société ni un texte de Google', async () => {
    const scenarios = [
      service(),
      service({ base: fausseBase({ aujourdhui: '2026-06-01' }), fetch: fauxFetch((a, n) => (n === 2 ? erreurGoogle(403, 'insufficientFilePermissions') : null)) }),
      service({ fetch: fauxFetch(() => erreurGoogle(403, 'storageQuotaExceeded')) }),
      service({ fetch: fauxFetch(() => new Error('connexion refusée vers dossier-essai-0001')) }),
      service({ secret: JSON.stringify({ dossier: DOSSIER, fichiers: { nuit_1: 'fichier-essai-nuit_1' } }) }),
      service({ secret: absent() }),
      service({ base: fausseBase({ installees: 2 }) }),
      service({ deposerAvec: async () => { throw new Error('Société A 1 000,00 € fichier-essai-nuit_1'); } }),
    ];
    for (const p of scenarios) {
      await p.s.passage();
      assert.ok(p.evenements.length >= 1);
      for (const brut of p.lignes()) {
        assert.doesNotMatch(brut, /dossier-essai|fichier-essai|\.xlsx|tresorerie \(|Société|€|1 000|100,00|Google|googleapis|jeton|NOT_FOUND|PERMISSION/, brut);
        const l = JSON.parse(brut);
        if (l.code !== undefined) assert.ok([...CODES_ECHEC_COPIE, 'ok'].includes(l.code) || /^[A-Za-z]+$/.test(l.code), brut);
      }
    }
  });

  test('T1.S11 la fonction de nuit n\'appelle jamais tresorerie_prendre_remise ; la voie robot_copie (n8n, PR 8) reste branchée et éteinte sans BASE_PORTE_COPIE', async () => {
    const p = service({ base: fausseBase({ aujourdhui: '2026-06-01' }) });
    await p.s.passage();
    assert.ok(!p.base.sqls().includes(SQL_REMISE));
    assert.ok(!p.base.sqls().some((s) => s.includes('prendre_remise')));
    const nuit = readFileSync(join(RACINE, 'functions/src/base/tresorerie-sauvegarde-nuit.js'), 'utf8');
    assert.doesNotMatch(nuit.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'), /prendre_remise|SQL_REMISE/);
    const index = readFileSync(join(RACINE, 'functions/src/index.js'), 'utf8');
    assert.match(index, /servicesRobot: \[serviceCopieTresorerie\]/);
    assert.match(index, /lireCleCopie: creerLecteurCleCopie\(/);
    // Les tests de la PR 8 (401 sans BASE_PORTE_COPIE) restent dans tests/tresorerie-copie.test.js, inchangés.
    assert.match(readFileSync(join(RACINE, 'tests/tresorerie-copie.test.js'), 'utf8'), /401/);
  });

  test('T1.S12 tresorerieSauvegardeDrive : « 45 4 * * * » heure de Paris, compte porte-serveur, 1 GiB, une seule à la fois ; « ÉCART connu » (absente chez les clients)', () => {
    assert.equal(PLANNING_SAUVEGARDE, '45 4 * * *');
    const index = readFileSync(join(RACINE, 'functions/src/index.js'), 'utf8');
    const bloc = /export const tresorerieSauvegardeDrive = onSchedule\(\s*\{([^}]*)\}/.exec(index)?.[1] ?? '';
    assert.equal(DELAI_FONCTION_SECONDES, 600);
    // « 45 4 * * * » et « 4 h 45 » disent la même heure.
    const [minute, heure] = PLANNING_SAUVEGARDE.split(' ');
    assert.equal(HEURE_SAUVEGARDE, `${heure} h ${minute.padStart(2, '0')}`);
    for (const attendu of ["schedule: PLANNING_SAUVEGARDE", "timeZone: 'Europe/Paris'", 'timeoutSeconds: DELAI_FONCTION_SECONDES', "memory: '1GiB'", 'maxInstances: 1', 'concurrency: 1', "serviceAccount: compteDeService('porte-serveur')"]) assert.ok(bloc.includes(attendu), attendu);
    assert.doesNotMatch(index, /defineSecret\([^)]*SAUVEGARDE/);
    assert.doesNotMatch(readFileSync(join(RACINE, 'functions-plateforme/src/index.js'), 'utf8'), /tresorerieSauvegardeDrive/);
    assert.match(readFileSync(join(RACINE, 'tests/ecarts-fonctions.test.js'), 'utf8'), /tresorerieSauvegardeDrive: 'ÉCART connu/);
    assert.match(readFileSync(join(RACINE, 'tests/maison-comptes-de-service.test.js'), 'utf8'), /tresorerieSauvegardeDrive: "porte-serveur@/);
  });

  test('T1.S13 le délai : 3 cases × 3 essais × 60 s + pauses tiennent dans le délai de la fonction ; plus de nouvel essai s\'il reste moins de 70 s', async () => {
    const pauses = (ESSAIS * (ESSAIS - 1) / 2) * 1000;   // 1 s puis 2 s
    assert.ok(3 * ESSAIS * DELAI_MS + 3 * pauses < DELAI_FONCTION_SECONDES * 1000);
    assert.equal(RESTE_MIN_REESSAI_MS, 70_000);
    // Il reste 69 s : un seul essai, pas de nouvel essai.
    let t = 0;
    const lent = fauxFetch(() => reponse(503, {}));
    const r = await deposer({ jeton: 'j', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets: Buffer.from('PK'), fetch: lent.f, dormir: async () => {}, limite: 69_000, maintenant: () => t });
    assert.deepEqual(r, { ok: false, code: 'connexion' });
    assert.equal(lent.appels.length, 1);
    // Il reste assez : les 3 essais.
    const assez = fauxFetch(() => reponse(503, {}));
    t = 0;
    await deposer({ jeton: 'j', idFichier: FICHIERS.nuit_1, idDossier: DOSSIER, nom: 'x.xlsx', octets: Buffer.from('PK'), fetch: assez.f, dormir: async () => {}, limite: 600_000, maintenant: () => t });
    assert.equal(assez.appels.length, ESSAIS);
  });

  test('T1.S réglage : etatSauvegarde rend le lien du dossier (jamais un identifiant de fichier) ou null', async () => {
    assert.deepEqual(await etatSauvegarde({ lireSecret: async () => REGLAGE(), espace: ESPACE }), { lien: `https://drive.google.com/drive/folders/${DOSSIER}` });
    assert.deepEqual(await etatSauvegarde({ lireSecret: async () => { throw absent(); }, espace: ESPACE }), { lien: null });
    assert.deepEqual(await etatSauvegarde({ lireSecret: async () => '{"dossier":"x"}', espace: ESPACE }), { lien: null });
    assert.equal(lienDossier('a b'), null);
  });
});

// ------------------------------------------------------------------ T1.C : l'e-mail du lundi et l'aperçu

const LIEN = `https://drive.google.com/drive/folders/${DOSSIER}`;
const prevision = () => construirePrevision({ aujourdhui: '2026-12-15', resume: RESUME, semaines: SEMAINES, lignes: [] }, enCentimes);
const contenu = (sauvegarde) => construireCourriel({ lignes: [], prevision: prevision(), aujourdhui: '2026-12-15', lien: 'https://site-essai.web.app/#/tresorerie/tableau', sauvegarde });

describe('T1.C l\'e-mail du lundi garde le lien du dossier', () => {
  test('T1.C1 lien du dossier et date de la dernière copie ; les trois cas ; avant le bouton ; texte = HTML ; lien échappé', () => {
    const c = contenu({ lien: LIEN, derniere_jour: '2026-12-14', lue: true });
    const phrase = 'Copie de secours (un fichier Excel chaque nuit vers 4 h 45, gardé 15 nuits, 8 lundis et 12 mois) : ';
    assert.ok(c.html.includes(`${phrase}<a href="${LIEN}"`), 'le lien du dossier');
    assert.ok(c.html.includes('Dernière copie réussie : 14/12/2026'));
    assert.ok(c.texte.includes(`${phrase}ouvrir le dossier ${LIEN}`));
    assert.ok(c.texte.includes('Dernière copie réussie : 14/12/2026'));
    assert.ok(c.html.indexOf('Copie de secours') < c.html.indexOf('Ouvrir la trésorerie'), 'avant le bouton');
    assert.ok(c.texte.indexOf('Copie de secours') < c.texte.indexOf('Ouvrir la trésorerie'));
    // Les trois cas.
    assert.ok(contenu(null).html.includes(SAUVEGARDE_PAS_BRANCHEE));
    assert.ok(contenu(null).texte.includes('Copie de secours : pas encore branchée.'));
    assert.doesNotMatch(contenu(null).html, /Dernière copie réussie|drive\.google/);
    assert.ok(contenu({ lien: LIEN, derniere_jour: null, lue: true }).html.includes('Dernière copie réussie : jamais'));
    assert.ok(contenu({ lien: LIEN, derniere_jour: null, lue: false }).html.includes('Dernière copie réussie : – (pas pu être lue)'));
    assert.ok(contenu({ lien: LIEN, derniere_jour: null, lue: false }).texte.includes('Dernière copie réussie : – (pas pu être lue)'));
    // Sans `sauvegarde` (anciens appels) : rien n'est dit.
    assert.doesNotMatch(contenu(undefined).html, /Copie de secours/);
    // Lien échappé ; une adresse qui n'est pas celle d'un dossier Drive n'est jamais écrite.
    const piege = contenu({ lien: `${LIEN}"><script>x</script>`, derniere_jour: '2026-12-14', lue: true });
    assert.doesNotMatch(piege.html, /<script>|drive\.google/, 'un lien d\'une autre forme n\'est jamais écrit');
    assert.ok(piege.html.includes(SAUVEGARDE_PAS_BRANCHEE));
    assert.match(readFileSync(join(RACINE, 'functions/src/base/tresorerie-courriel-contenu.js'), 'utf8'), /href="\$\{echapper\(l\.lien\)\}"/, 'le lien est échappé dans le HTML');
    assert.ok(contenu({ lien: 'https://exemple.test/piege', derniere_jour: '2026-12-14' }).html.includes(SAUVEGARDE_PAS_BRANCHEE));
    assert.deepEqual(lignesSauvegarde({ lien: `${LIEN}/../autre`, derniere_jour: null }), [{ texte: SAUVEGARDE_PAS_BRANCHEE }], 'la forme stricte de l\'écran');
  });

  test('T1.C1 la routine du lundi : le lien vient du réglage (secret), la date de la vue des copies, dans la même lecture', async () => {
    const base = fausseBase({ derniere: '2026-12-14' });
    const envois = [];
    const s = creerServiceCourriel({
      lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, lireReglages: async () => ({ tresorerie_courriel_a: ['a@exemple.test'] }),
      comptesTresorerie: async () => ['a@exemple.test'], comptesTitulaires: async () => [], lireModulesActifs: async () => ['tresorerie'],
      lireSecret: async (nom) => (nom === NOM_SECRET ? REGLAGE() : (nom === nomSecretEnvoi(ESPACE) ? JSON.stringify({ hote: 'smtp.exemple.test', port: 587, utilisateur: 'assistant', mot_de_passe: 'mdp-essai', de: 'Assistant <assistant@exemple.test>' }) : '')),
      envoyer: async (args) => { envois.push(args); return { acceptes: 1, rejetes: 0 }; }, adresseApp: () => 'https://site-essai.web.app/#/tresorerie/tableau',
      maintenant: () => Date.UTC(2026, 11, 14, 6, 5), dormir: async () => {}, journal: () => {},
    });
    assert.equal((await s.passage()).motif, 'envoye');
    assert.ok(envois[0].html.includes(`<a href="${LIEN}"`));
    assert.ok(envois[0].html.includes('Dernière copie réussie : 14/12/2026'));
    assert.ok(base.sqls().includes(SQL_COPIE));
    assert.ok(!base.sqls().includes(SQL_SAUVEGARDE_INSTALLEE), 'l\'e-mail ne lit pas la sauvegarde complète');
    assert.doesNotMatch(envois[0].html, /fichier-essai/, 'jamais un identifiant de fichier');
  });

  test('T1.C2 l\'aperçu de l\'écran montre exactement le même bloc (même lireEtatSauvegarde, même vue des copies)', async () => {
    const lireSecret = async (nom) => (nom === NOM_SECRET ? REGLAGE() : '');
    const ecran = (base, avecReglage = true) => creerServiceTresorerie({
      lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesTresorerie: ['alice@exemple.test'], comptesTitulaires: [],
      lireEtatSauvegarde: avecReglage ? (config) => etatSauvegarde({ lireSecret, espace: config.espace }) : undefined, journal: () => {},
    });
    const NAV = { voie: 'navigateur', email: 'alice@exemple.test' };
    const r = await ecran(fausseBase({ derniere: '2026-12-14' })).executer(NAV, { action: 'tresorerie_apercu_courriel' });
    const attendu = lignesSauvegarde({ lien: LIEN, derniere_jour: '2026-12-14', lue: true });
    assert.deepEqual(r.sauvegarde, attendu);
    assert.deepEqual(r.sauvegarde, contenu({ lien: LIEN, derniere_jour: '2026-12-14', lue: true }).sauvegarde, 'le même bloc que l\'e-mail');
    // Jamais réussie, pas branchée, lecture impossible.
    assert.deepEqual((await ecran(fausseBase({ derniere: null })).executer(NAV, { action: 'tresorerie_apercu_courriel' })).sauvegarde[1], { texte: 'Dernière copie réussie : jamais' });
    assert.deepEqual((await ecran(fausseBase(), false).executer(NAV, { action: 'tresorerie_apercu_courriel' })).sauvegarde, [{ texte: SAUVEGARDE_PAS_BRANCHEE }]);
    const illisible = await ecran(fausseBase({ erreurSur: SQL_COPIE })).executer(NAV, { action: 'tresorerie_apercu_courriel' });
    assert.deepEqual(illisible.sauvegarde[1], { texte: 'Dernière copie réussie : – (pas pu être lue)' });
    // La section « Sauvegarde » lit le MÊME lien (tresorerie_lire_copie) et la phrase de rotation écrite par le serveur.
    const copie = await ecran(fausseBase()).executer(NAV, { action: 'tresorerie_lire_copie' });
    assert.equal(copie.dossier, LIEN);
    assert.equal(copie.rotation, PHRASE_ROTATION);
    assert.equal((await ecran(fausseBase(), false).executer(NAV, { action: 'tresorerie_lire_copie' })).dossier, null);
    // Un réglage illisible ne fait jamais échouer l'écran.
    const enPanne = creerServiceTresorerie({ lireConfiguration: async () => CONFIG, ouvrirConnexion: fausseBase().ouvrir, comptesTresorerie: ['alice@exemple.test'], comptesTitulaires: [], lireEtatSauvegarde: async () => { throw new Error('x'); } });
    assert.equal((await enPanne.executer(NAV, { action: 'tresorerie_lire_copie' })).dossier, null);
  });
});

// ------------------------------------------------------------------ T1.E : la logique de l'écran (sans navigateur)

describe('T1.E la section « Sauvegarde » (logique)', () => {
  test('T1.E1 le lien du dossier : seule la forme d\'un dossier Drive est rendue cliquable ; absent = « – ⓘ » avec sa bulle ; la phrase de rotation vient du serveur', () => {
    assert.equal(etatCopie({ ok: true, derniere: null, echec: null, nb_copies: 0, dossier: LIEN, rotation: PHRASE_ROTATION }).dossier, LIEN);
    assert.equal(etatCopie({ ok: true, derniere: null, echec: null, nb_copies: 0, dossier: 'javascript:alert(1)' }).dossier, null);
    assert.equal(lienDossierValide(`${LIEN}/../x`), null);
    assert.equal(etatCopie({ ok: true, nb_copies: 0, rotation: PHRASE_ROTATION }).rotation, PHRASE_ROTATION);
    assert.match(PHRASE_ROTATION, /^Une copie chaque nuit vers 4 h 45 ; on garde les 15 dernières nuits, les 8 derniers lundis et le 1er des 12 derniers mois\.$/);
    assert.equal(TEXTES_EXCEL.dossierAbsentInfo, 'Le dossier de copie n’est pas encore branché : la copie partira chaque nuit dès qu’il le sera. L’accès au dossier se donne à part, par le propriétaire du dossier.');
    assert.equal(TEXTES_EXCEL.dossierLien, 'Ouvrir le dossier des copies');
  });
});
