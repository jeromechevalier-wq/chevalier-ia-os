// Robot « démo du devis vocal » (brief A4, corrections Fable C1 à C5 du 28/11/2026) : contrôle RÉDUIT, tout en fetch, AUCUN navigateur.
//
//   node scripts/robots/demo-vocal/robot.js            passage complet (2 messages à l'assistant, e-mail à Jérôme)
//   node scripts/robots/demo-vocal/robot.js --essai    page, serveur public et catalogue seulement : aucun appel n8n, aucun e-mail, aucun secret
//
// Lancé par .github/workflows/robot-demo-vocal.yml les 1er et 16 de chaque mois. Lit :
//   - OS_DEMO_VOCAL_PAGE (variable du dépôt) : adresse de base des pages de la démo sur le site public ;
//   - ROBOT_METIER (facultatif) : métier forcé ; ROBOT_ESSAI=true : essai ;
//   - $RUNNER_TEMP/robot-secrets.json (écrit par commun/secrets-tri.js) : SMTP_ROBOT, RECAP_DESTINATAIRE, OS_DEMO_VOCAL_PROJET, OS_DEMO_VOCAL_LIENS.
// Le journal (public) ne contient que des ✓/✗, des durées, des comptes et des codes. Code de sortie : 0 si OK et e-mail parti, sinon 1.
// Jamais : de POST au serveur public, de chargement de l'anti-robot, de 3e message, de capture.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErreurRobot, codeDe, creerJournal, installerFilet } from '../commun/journal.js';
import { FICHIER_SECRETS } from '../commun/secrets-tri.js';
import { envoyerCourriel } from '../commun/courriel.js';
import { accesDe, adressePage, causeN8n, exemplePour, metierDuPassage, piste, prochainMetier, verdict, verifierBrouillon, verifierReponse } from './regles.js';
import { construireAppelN8n, creerClientN8n } from './n8n.js';
import { lireSecretsDemo } from './secrets.js';
import { lireCatalogue, lirePage, lireSante } from './site.js';
import { construireCourriel, lireLiens } from './rapport.js';

export const LIBELLES = Object.freeze({
  page: 'Page publique de la démo lue',
  sante: 'Serveur public en ligne, assistant branché, anti-robot en place',
  catalogue: 'Catalogue du métier chargé',
  message1: 'Premier message → 1 ligne',
  message2: 'Deuxième message → 2 lignes',
  total: 'Total du devis = total dit par l\'assistant',
  brouillon: 'E-mail préparé présent dans la réponse',
});
const ETAPES_ESSAI = ['page', 'sante', 'catalogue'];
const ETAPES = [...ETAPES_ESSAI, 'message1', 'message2', 'total', 'brouillon'];

const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;

function causeDe(e) {
  if (!(e instanceof ErreurRobot)) return 'inattendu';
  if (e.code === 'E_SECRETS') return 'secrets';
  if (e.code === 'E_REGLAGE') return 'reglage';
  if (e.code === 'E_N8N') return causeN8n(e.details);
  if (e.code === 'E_PAGE') return 'page_changee';
  return 'inattendu';
}

/** Un passage. Toutes les entrées sont injectées (tests sans réseau). Rend { code, verdict, etapes, courriel, appels }. */
export async function executer({
  argv = [], env = {}, fetch, journal, secrets = {}, lireSecrets = lireSecretsDemo, chargerNodemailer,
  maintenant = () => new Date(), horloge = () => Date.now(), uuid = randomUUID,
}) {
  const essai = argv.includes('--essai') || env.ROBOT_ESSAI === 'true';
  const date = maintenant();
  let metier;
  try {
    metier = metierDuPassage(date, env.ROBOT_METIER);
    adressePage(env.OS_DEMO_VOCAL_PAGE, metier);
  } catch (e) {
    journal.erreur(e instanceof ErreurRobot ? e.code : 'E_REGLAGE');
    return { code: 1, verdict: 'PROBLÈME', etapes: [] };
  }
  if (!essai && !(secrets.SMTP_ROBOT && secrets.RECAP_DESTINATAIRE)) {
    journal.erreur('E_REGLAGE'); // sans boîte d'envoi ni destinataire, aucun e-mail possible : le job rouge est le seul filet
    return { code: 1, verdict: 'PROBLÈME', etapes: [] };
  }
  const base = env.OS_DEMO_VOCAL_PAGE;
  const etapes = (essai ? ETAPES_ESSAI : ETAPES).map((cle) => ({ cle, libelle: LIBELLES[cle], fait: false, ok: false, ms: 0, detail: '', cause: null }));
  const reponses = [];
  let client = null;

  async function faire(cle, fn) {
    const etape = etapes.find((x) => x.cle === cle);
    const t0 = horloge();
    let r;
    try { r = await fn(); } catch (panne) { r = { ok: false, cause: causeDe(panne) }; }
    etape.fait = true;
    etape.ok = Boolean(r?.ok);
    etape.cause = etape.ok ? null : (r?.cause || 'inattendu');
    etape.detail = r?.detail || '';
    etape.ms = horloge() - t0;
    journal.etape(etape.libelle, etape.ok, etape.ms);
    return etape.ok ? r : null;
  }

  // 1 à 3 : lectures publiques (GET seulement).
  const page = await faire('page', async () => ({ ...(await lirePage({ fetch, base, metier, journal })), detail: accesDe(metier) }));
  const sante = page && await faire('sante', () => lireSante({ fetch, api: page.api }));
  const cat = sante && await faire('catalogue', async () => {
    const r = await lireCatalogue({ fetch, base, metier });
    return r.ok ? { ...r, detail: `${r.nombre} articles composés` } : r;
  });

  // 4 à 7 : deux messages directs au webhook n8n (jamais en essai).
  if (cat && !essai) {
    const catalogue = cat.catalogue;
    const sessionId = uuid();
    let rep1, rep2, v2;
    const m1 = await faire('message1', async () => {
      if (!secrets.OS_DEMO_VOCAL_PROJET) return { ok: false, cause: 'reglage' };
      const s = await lireSecrets({ projet: secrets.OS_DEMO_VOCAL_PROJET, journal });
      client = creerClientN8n({ fetch, adresse: s.adresse, entete: s.entete, secret: s.secret });
      rep1 = await client.envoyer(construireAppelN8n({ premier: true, sessionId, metierId: metier, catalogue, message: exemplePour(catalogue.articles_composes[0]) }));
      reponses.push(rep1.reply);
      const v = verifierReponse(1, rep1);
      const lignesOk = v.lignes === 1; // le total est contrôlé à l'étape « total », après le 2e message
      return { ok: lignesOk, cause: lignesOk ? null : v.cause, detail: `${v.lignes} ligne(s)` };
    });
    const m2 = m1 && await faire('message2', async () => {
      rep2 = await client.envoyer(construireAppelN8n({ premier: false, sessionId, metierId: metier, catalogue, message: exemplePour(catalogue.articles_composes[1]) }));
      reponses.push(rep2.reply);
      v2 = verifierReponse(2, rep2);
      const lignesOk = v2.lignes === 2;
      return { ok: lignesOk, cause: lignesOk ? null : v2.cause, detail: `${v2.lignes} ligne(s)` };
    });
    const tot = m2 && await faire('total', async () => {
      let detail;
      if (v2.comparaison === 'aucune') detail = 'total non vérifiable : total absent du devis et aucun total dit par l\'assistant';
      else if (v2.comparaison === 'somme') detail = `pas de total dans la réponse : ${euros(v2.total)} comparé à la somme des lignes (${euros(v2.totalDit)})`;
      else detail = `${euros(v2.total)} ${v2.ok ? '=' : '≠'} ${euros(v2.totalDit)}`;
      if (v2.totalAbsentDuDevis && v2.comparaison !== 'aucune') detail = `total absent du devis : somme des lignes utilisée ; ${detail}`;
      return { ok: v2.ok, cause: v2.cause, detail };
    });
    if (tot) await faire('brouillon', async () => verifierBrouillon(rep2.draft));
    journal.compte('messages à l\'assistant', client ? client.messages : 0);
    journal.compte('appels n8n', client ? client.appels : 0);
    journal.compte('nouvelles tentatives', client ? client.nouvellesTentatives : 0);
  }

  const v = verdict(etapes);
  const p = piste(etapes);
  journal.resultat(v === 'OK');
  if (p) journal.erreur(`E_${String(p.cause).toUpperCase()}`);

  if (essai) {
    journal.compte('appels n8n', 0);
    journal.compte('e-mail envoyé', 0);
    return { code: v === 'OK' ? 0 : 1, verdict: v, etapes, appels: 0 };
  }

  const lienPassage = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  const courriel = construireCourriel({
    date, metier, libelleMetier: cat?.catalogue?.metier, acces: accesDe(metier), etapes, reponses,
    prochain: prochainMetier(date), verdict: v, piste: p, liens: lireLiens(secrets.OS_DEMO_VOCAL_LIENS), lienPassage,
    essai: false, nouvelleTentative: Boolean(client?.nouvellesTentatives),
  });
  let envoye = false;
  try {
    const nodemailer = await chargerNodemailer();
    await envoyerCourriel({ nodemailer, smtp: secrets.SMTP_ROBOT, a: secrets.RECAP_DESTINATAIRE, objet: courriel.objet, html: courriel.html, texte: courriel.texte });
    envoye = true;
  } catch (e) {
    journal.erreur(e instanceof ErreurRobot ? e.code : 'E_COURRIEL');
  }
  journal.compte('e-mail envoyé', envoye ? 1 : 0);
  return { code: v === 'OK' && envoye ? 0 : 1, verdict: v, etapes, courriel, appels: client ? client.appels : 0 };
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
      argv: process.argv.slice(2),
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
