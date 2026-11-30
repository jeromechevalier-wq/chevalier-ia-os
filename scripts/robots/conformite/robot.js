// Robot mensuel de contrôle des espaces (A63, 30/11/2026) : LECTURE SEULE chez Google, tout en fetch, aucune dépendance Google.
//
//   node scripts/robots/conformite/robot.js
//
// Lancé par .github/workflows/interne-controle-espaces.yml (le 2 de chaque mois, et à la main). Lit :
//   - INTERNE_CONTROLE_ESPACES_PORTE (variable du dépôt) : adresse de la porte `consoleConformiteRobot` du CRM ;
//   - ROBOT_JETON_ID : jeton d'identité Google du compte `interne-controle-espaces` (audience = la porte), fait par l'étape d'identité (fédération) ;
//   - ROBOT_JETON_ACCES : jeton d'accès du même compte (lecture Cloud SQL et Cloud Monitoring des maisons) ;
//   - ROBOT_DECLENCHEUR : « mensuel » (cron) ou « manuel » ;
//   - $RUNNER_TEMP/robot-secrets.json (écrit par commun/secrets-tri.js) : SMTP_ROBOT, RECAP_DESTINATAIRE.
// Étapes : (1) plan des espaces par la porte ; (2) pour chaque maison : Cloud SQL (instance, bases, sauvegardes) et Cloud Monitoring (alerte des refus) ;
// (3) dépôt du résultat par la porte (Console > Conformité) ; (4) e-mail à Jérôme. Rien n'est jamais écrit chez Google hors du dépôt par la porte.
// Le journal (PUBLIC) ne contient que des ✓/✗, des comptes et des codes ; chaque valeur du plan est masquée dès sa lecture.
// Code de sortie : 0 si OK et e-mail parti, sinon 1 (GitHub prévient alors : second filet).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErreurRobot, codeDe, creerJournal, installerFilet } from '../commun/journal.js';
import { FICHIER_SECRETS } from '../commun/secrets-tri.js';
import { envoyerCourriel } from '../commun/courriel.js';
import { lirePlan, problemesDuPlan, valeursAMasquer, elementN8n, elementBase, elementAlerte, jugerSauvegardes, construireDepot, verdict } from './regles.js';
import { construireCourriel } from './rapport.js';

export const SQLADMIN = 'https://sqladmin.googleapis.com/v1';
export const MONITORING = 'https://monitoring.googleapis.com/v3';
export const DELAI_MS = 30_000;
const PORTE = /^https:\/\/[a-z0-9-]+\.cloudfunctions\.net\/consoleConformiteRobot$/;

/** Un appel HTTP borné dans le temps. Rend { ok, statut, corps } ; ne lève jamais (panne réseau : statut 0). */
export async function appeler(fetch, adresse, { methode = 'GET', entetes = {}, corps } = {}) {
  try {
    const r = await fetch(adresse, {
      method: methode,
      headers: { ...entetes, ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    let json = null;
    try { json = await r.json(); } catch { json = null; }
    return { ok: r.ok, statut: r.status, corps: json };
  } catch {
    return { ok: false, statut: 0, corps: null };
  }
}

/** Lit tout ce qu'il faut d'une maison (lecture seule). Rend { instance, bases, sauvegardes, instanceLue, politiques, politiquesLues }. */
export async function lireMaison({ fetch, espace, jetonAcces }) {
  const r = { instance: null, bases: null, sauvegardes: null, instanceLue: false, politiques: null, politiquesLues: false };
  if (!espace.lecture_projet) return r;
  // x-goog-user-project : le quota est compté sur le projet de la maison (le compte a « Consommateur de services » là, et rien d'autre de plus).
  const entetes = { Authorization: `Bearer ${jetonAcces}`, 'x-goog-user-project': espace.lecture_projet };
  if (espace.base) {
    const racine = `${SQLADMIN}/projects/${encodeURIComponent(espace.base.projet)}/instances/${encodeURIComponent(espace.base.instance)}`;
    const [inst, bases, runs] = await Promise.all([
      appeler(fetch, `${racine}?fields=state,settings.backupConfiguration`, { entetes }),
      appeler(fetch, `${racine}/databases?fields=items.name`, { entetes }),
      appeler(fetch, `${racine}/backupRuns?maxResults=10&fields=items(status,endTime)`, { entetes }),
    ]);
    if (inst.ok && inst.corps) { r.instance = inst.corps; r.instanceLue = true; }
    if (bases.ok) r.bases = Array.isArray(bases.corps?.items) ? bases.corps.items : [];
    if (runs.ok) r.sauvegardes = Array.isArray(runs.corps?.items) ? runs.corps.items : [];
  }
  const pol = await appeler(fetch, `${MONITORING}/projects/${encodeURIComponent(espace.lecture_projet)}/alertPolicies?pageSize=200`, { entetes });
  if (pol.ok) { r.politiques = Array.isArray(pol.corps?.alertPolicies) ? pol.corps.alertPolicies : []; r.politiquesLues = true; }
  return r;
}

/** Un passage. Toutes les entrées sont injectées (tests sans réseau). Rend { code, verdict, resultats, depot, courriel }. */
export async function executer({ env = {}, fetch, journal, secrets = {}, chargerNodemailer, maintenant = () => new Date() }) {
  const date = maintenant();
  if (!(secrets.SMTP_ROBOT && secrets.RECAP_DESTINATAIRE)) {
    journal.erreur('E_REGLAGE'); // sans boîte d'envoi ni destinataire, aucun e-mail possible : le job rouge est le seul filet
    return { code: 1, verdict: 'PROBLÈME', resultats: [] };
  }
  const porte = typeof env.INTERNE_CONTROLE_ESPACES_PORTE === 'string' ? env.INTERNE_CONTROLE_ESPACES_PORTE.trim() : '';
  const jetonId = typeof env.ROBOT_JETON_ID === 'string' ? env.ROBOT_JETON_ID.trim() : '';
  const jetonAcces = typeof env.ROBOT_JETON_ACCES === 'string' ? env.ROBOT_JETON_ACCES.trim() : '';
  const declencheur = env.ROBOT_DECLENCHEUR === 'mensuel' ? 'mensuel' : 'manuel';
  for (const v of [jetonId, jetonAcces]) if (v) journal.masquer(v);
  let planOk = false;
  let codePlan = null;
  let plan = { espaces: [], motifs: [], ignores: 0 };
  if (!PORTE.test(porte) || !jetonId || !jetonAcces) {
    codePlan = 'E_REGLAGE';
    journal.erreur(codePlan);
  } else {
    const r = await appeler(fetch, porte, { methode: 'POST', entetes: { 'X-Robot-Jeton': jetonId }, corps: { action: 'plan' } });
    if (r.ok && r.corps) {
      plan = lirePlan(r.corps);
      for (const v of valeursAMasquer(plan.espaces)) journal.masquer(v);
      planOk = true;
    } else {
      codePlan = `E_PLAN_${r.statut || 'RESEAU'}`;
      journal.erreur(codePlan);
    }
  }
  journal.etape('Liste des espaces reçue de la Console', planOk, 0);
  journal.compte('espaces', plan.espaces.length);
  journal.compte('espaces ignorés (forme)', plan.ignores);
  const problemesPlan = planOk ? problemesDuPlan(plan) : [];
  journal.compte('problèmes de la liste des espaces', problemesPlan.length);

  const resultats = [];
  for (const espace of plan.espaces) {
    let lu = { instance: null, bases: null, sauvegardes: null, instanceLue: false, politiques: null, politiquesLues: false };
    if (espace.genre === 'maison' && !espace.base_invalide) lu = await lireMaison({ fetch, espace, jetonAcces });
    resultats.push({
      espace,
      n8n: elementN8n(espace),
      base: elementBase(espace, { instanceLue: lu.instanceLue }),
      alerte: elementAlerte(espace, { politiques: lu.politiques, lue: lu.politiquesLues }),
      sauvegardes: jugerSauvegardes({ espace, instance: lu.instance, sauvegardes: lu.sauvegardes, bases: lu.bases, lue: lu.instanceLue, maintenant: date }),
    });
  }
  const maisons = resultats.filter((r) => r.espace.genre === 'maison');
  journal.compte('maisons', maisons.length);
  journal.compte('sauvegardes en défaut ou illisibles', maisons.filter((r) => r.sauvegardes.etat === 'defaut' || r.sauvegardes.etat === 'injoignable').length);
  journal.compte('alertes des refus en défaut ou illisibles', maisons.filter((r) => r.alerte?.statut === 'defaut' || r.alerte?.statut === 'injoignable').length);

  let depotOk = false;
  let codeDepot = null;
  let depot = null;
  if (planOk) {
    depot = construireDepot({ resultats, le: date.toISOString(), declencheur });
    const r = await appeler(fetch, porte, { methode: 'POST', entetes: { 'X-Robot-Jeton': jetonId }, corps: { action: 'deposer', depot } });
    depotOk = Boolean(r.ok && r.corps?.ok === true);
    if (!depotOk) { codeDepot = `E_DEPOT_${r.statut || 'RESEAU'}`; journal.erreur(codeDepot); }
    journal.etape('Résultat rangé dans la Console', depotOk, 0);
  }

  const v = verdict({ planOk, depotOk, resultats, problemesPlan });
  journal.resultat(v === 'OK');
  const lienPassage = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  const courriel = construireCourriel({ date, verdict: v, planOk, depotOk, codePlan, codeDepot, motifsPlan: plan.motifs, problemesPlan, resultats, lienPassage, declencheur });
  let envoye = false;
  try {
    const nodemailer = await chargerNodemailer();
    await envoyerCourriel({ nodemailer, smtp: secrets.SMTP_ROBOT, a: secrets.RECAP_DESTINATAIRE, objet: courriel.objet, html: courriel.html, texte: courriel.texte });
    envoye = true;
  } catch (e) {
    journal.erreur(e instanceof ErreurRobot ? e.code : 'E_COURRIEL');
  }
  journal.compte('e-mail envoyé', envoye ? 1 : 0);
  return { code: v === 'OK' && envoye ? 0 : 1, verdict: v, resultats, depot, courriel };
}

/** Secrets triés par l'étape précédente du workflow (absent → aucun). */
export function lireFichierSecrets(dossier) {
  if (!dossier) return {};
  try { return JSON.parse(readFileSync(join(dossier, FICHIER_SECRETS), 'utf8')) || {}; } catch { return {}; }
}

async function principal() {
  const journal = creerJournal();
  installerFilet({ journal });
  try {
    const r = await executer({
      env: process.env,
      fetch: globalThis.fetch,
      journal,
      secrets: lireFichierSecrets(process.env.RUNNER_TEMP),
      chargerNodemailer: async () => { const m = await import('nodemailer'); return m.default ?? m; },
    });
    process.exitCode = r.code;
  } catch (e) {
    journal.erreur(codeDe(e));
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await principal();
