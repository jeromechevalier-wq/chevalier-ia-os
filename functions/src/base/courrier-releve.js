// La RELÈVE des boîtes du Courrier (PR 5, 07/12/2026) : lit les boîtes de l'assistant (courrier-imap.js, lecture seule), traduit chaque e-mail et le confie à la porte
// « déposer un e-mail » (courrier-base.js), qui porte les règles métier (anti-doublon, pièces, tailles, propositions). Aucune règle de dépôt ici.
// Ce que ce fichier décide : quels e-mails (reçus après la création de la boîte, pas encore vus, 3 essais au plus), la trace (courrier_uids, 067) et les tournées.
// JOURNAUX : des codes et des nombres seulement. Jamais un mot de passe, un hôte, un utilisateur, une adresse, un objet, ni le texte d'une erreur.
import { simpleParser } from 'mailparser';
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_COURRIER } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { TAILLE_EMAIL_MAX } from './courrier-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';

export const ESSAIS_MAX = 3;
export const EMAILS_PAR_TOURNEE = 50;
export const BUDGET_MS = 240_000;
export const DELAI_PAR_EMAIL_MS = 60_000;
const ECHECS_DE_SUITE_MAX = 3;
export const RAISONS = Object.freeze({
  reglage: 'Réglage de la boîte incomplet', motDePasse: 'Mot de passe refusé', injoignable: 'Serveur injoignable', interrompue: 'Lecture interrompue',
});
const CODES_PAS_INSTALLE = new Set(['42P01', '42704', '42501', '3F000']);
const ROBOT = Object.freeze({ voie: 'robot_courrier', utilisateur: UTILISATEUR_ROBOT_COURRIER });

export const SQL_INSTALLE = "select to_regclass('public.courrier_uids') is not null as installe";
export const SQL_BOITES = 'select v.boite_id, v.code, v.adresse, v.nom_secret, b.cree_le from public.v_courrier_boites v join public.courrier_boites b on b.id = v.boite_id where v.active order by v.code';
export const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
export const SQL_EN_COURS = 'select exists (select 1 from public.courrier_tournees d where d.boite_id = $1 and d.etat = \'en_cours\' and d.cree_le > now() - interval \'6 minutes\' '
  + 'and not exists (select 1 from public.courrier_tournees f where f.debut_id = d.id)) as en_cours';
export const SQL_TOURNEE = 'insert into public.courrier_tournees (boite_id, etat, nb_courriels, raison, debut_id) values ($1, $2, $3, $4, $5) returning id';
export const SQL_FINIS = 'select uid from public.courrier_uids where boite_id = $1 and uidvalidity = $2 group by uid having bool_or(etat = \'vu\') or count(*) filter (where etat = \'essai\') >= $3';
export const SQL_TRACE = 'insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values ($1, $2, $3, $4)';

/** Le nom que DOIT porter le secret d'une boîte : une ligne de la base ne peut pas désigner un autre secret. */
export const nomSecretBoite = (espace, code) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_COURRIER_IMAP_${String(code).toUpperCase()}`;

/** Le réglage lu dans le secret, ou null. L'erreur de JSON.parse cite le texte lu (donc le mot de passe) : elle est avalée ici, jamais propagée. */
export function lireReglage(texte) {
  let r;
  try { r = JSON.parse(String(texte)); } catch { return null; }
  const plein = (v) => typeof v === 'string' && v.trim() !== '';
  if (!r || !plein(r.hote) || !plein(r.utilisateur) || !plein(r.mot_de_passe) || !Number.isInteger(r.port)) return null;
  return { hote: r.hote.trim(), port: r.port, utilisateur: r.utilisateur.trim(), mot_de_passe: r.mot_de_passe, serveur_auth: plein(r.serveur_auth) ? r.serveur_auth.trim().toLowerCase() : null };
}

const EN_TETES_UNIQUES = new Set(['from', 'to', 'subject', 'date', 'message-id', 'delivered-to', 'x-original-to', 'authentication-results', 'content-type', 'content-transfer-encoding']);

/** Les en-têtes en double : seul le PREMIER (le plus haut) compte ; les suivants sont retirés avant l'analyse (le fichier brut gardé n'est pas touché). */
export function garderPremiersEntetes(brut) {
  const t = brut.toString('latin1');
  const m = /\r?\n\r?\n/.exec(t);
  const fin = m ? m.index : t.length;
  const vus = new Set();
  let garde = true;
  const lignes = t.slice(0, fin).split(/\r?\n/).filter((ligne) => {
    if (/^[ \t]/.test(ligne)) return garde;   // suite de l'en-tête précédent
    const nom = ligne.slice(0, Math.max(0, ligne.indexOf(':'))).trim().toLowerCase();
    garde = !(EN_TETES_UNIQUES.has(nom) && vus.has(nom));
    vus.add(nom);
    return garde;
  });
  return Buffer.from(lignes.join('\r\n') + t.slice(fin), 'latin1');
}

/**
 * « reussie » / « echouee » / « absente », d'après le premier Authentication-Results seulement, et seulement s'il est signé du serveur de NOTRE boîte (`serveurAuth`).
 * Sans `serveurAuth` réglé : toujours « absente » (n'importe qui peut écrire cet en-tête).
 */
export function lireAuthentification(ligne, serveurAuth) {
  if (!serveurAuth || !ligne) return 'absente';
  const valeur = String(ligne).replace(/^[^:]*:/, '').replace(/\r?\n/g, ' ').replace(/\([^()]*\)/g, ' ');
  const [serveur, ...resultats] = valeur.split(';');
  if (serveur.trim().split(/\s+/)[0].toLowerCase() !== serveurAuth) return 'absente';
  const de = (methode) => resultats.map((r) => new RegExp(`^\\s*${methode}\\s*=\\s*([a-z]+)`, 'i').exec(r)?.[1]?.toLowerCase()).filter(Boolean);
  const spf = de('spf');
  const dkim = de('dkim');
  if (spf.includes('pass') || dkim.includes('pass')) return 'reussie';
  const rate = (liste) => liste.some((x) => x === 'fail' || x === 'softfail' || x === 'permerror');
  return rate(spf) && rate(dkim) ? 'echouee' : 'absente';
}

/** Une image placée DANS le corps (logo de signature) n'est pas une pièce jointe. */
const imageDuCorps = (a) => String(a.contentType ?? '').startsWith('image/') && (a.related === true || (Boolean(a.cid) && a.contentDisposition !== 'attachment'));

/** Le texte d'un corps écrit seulement en HTML (la bibliothèque ne le convertit pas toujours) : balises et styles retirés, rien d'autre. */
const sansBalises = (html) => String(html).replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/div|\/tr)[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

/** Traduit un e-mail vers ce qu'attend la porte de dépôt. `source` : l'e-mail entier, ou les en-têtes seuls si `tropLourd`. Ne lève jamais : illisible sinon. */
export async function traduire(source, { tropLourd = false, uid, uidvalidity, recuLe, adresseBoite, serveurAuth }) {
  const base = {
    recuLe, imapUid: uid, imapUidvalidity: uidvalidity, adresseReception: adresseBoite,
    brut: tropLourd ? null : source, tropLourd, pieces: [], corps: '', objet: '', authentification: 'absente',
  };
  let m;
  try {
    m = await simpleParser(garderPremiersEntetes(source), { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
  } catch {
    return { ...base, illisible: true };
  }
  const entete = (nom) => (m.headerLines ?? []).find((l) => l.key === nom)?.line ?? null;
  const valeur = (nom) => entete(nom)?.replace(/^[^:]*:/, '').replace(/\r?\n/g, ' ').trim() || null;
  return {
    ...base,
    messageId: m.messageId,
    objet: m.subject ?? '',
    expediteurBrut: m.from?.text,
    expediteurNom: m.from?.value?.[0]?.name,
    destinataire: Array.isArray(m.to) ? m.to[0]?.text : m.to?.text,
    adresseReception: valeur('delivered-to') ?? valeur('x-original-to') ?? adresseBoite,
    dateCourriel: m.date,
    authentification: lireAuthentification(entete('authentication-results'), serveurAuth),
    corps: tropLourd ? '' : (m.text || (m.html ? sansBalises(m.html) : '')),   // le TEXTE seulement
    illisible: !m.headerLines?.some((l) => ['from', 'subject', 'date', 'message-id'].includes(l.key)),
    pieces: tropLourd ? [] : (m.attachments ?? []).filter((a) => !imageDuCorps(a))
      .map((a) => ({ nom: a.filename, type: a.contentType, contenu: a.content, taille: a.size })),
  };
}

const avecDelai = (promesse, ms) => {
  let minuteur;
  return Promise.race([promesse, new Promise((_, rejeter) => { minuteur = setTimeout(() => rejeter(new Error('delai_depasse')), ms); })]).finally(() => clearTimeout(minuteur));
};

/**
 * Tout est injecté : `lireConfiguration`, `ouvrirConnexion` (comme la porte), `lireSecret(nom)`, `ouvrirBoite(reglage)` (courrier-imap.js ; les tests donnent une fausse),
 * `creerDepot(config)` → { deposer } (créé APRÈS la configuration : elle porte la réserve de fichiers), `journal(evenement)`, `maintenant`.
 */
export function creerServiceReleve({ lireConfiguration, ouvrirConnexion, lireSecret, ouvrirBoite, creerDepot, journal = () => {}, maintenant = Date.now, delaiParEmailMs = DELAI_PAR_EMAIL_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const lire = (config, sql, valeurs) => acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(sql, valeurs)).rows);
  const ecrire = (config, sql, valeurs) => acces.dansTransaction(config, ROBOT, false, async (cx) => (await cx.interroger(sql, valeurs)).rows);

  /** Réserve la tournée (verrou court) : l'identifiant de la ligne « en_cours », ou null si une autre tourne (« sautee_verrou »). */
  async function commencer(config, boite) {
    return acces.dansTransaction(config, ROBOT, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`courrier_releve:${config.espace}:${boite.boite_id}`]);
      if ((await cx.interroger(SQL_EN_COURS, [boite.boite_id])).rows[0]?.en_cours) {
        await cx.interroger(SQL_TOURNEE, [boite.boite_id, 'sautee_verrou', null, null, null]);
        return null;
      }
      return (await cx.interroger(SQL_TOURNEE, [boite.boite_id, 'en_cours', null, null, null])).rows[0].id;
    });
  }

  /** Lit UNE boîte. Rend { raison (null = la boîte a été lue), deposes, echecs }. */
  async function lireBoite(config, boite, depot, fin) {
    const bilan = { raison: null, deposes: 0, echecs: 0 };
    let reglage = null;
    if (boite.nom_secret === nomSecretBoite(config.espace, boite.code)) {
      try { reglage = lireReglage(await lireSecret(boite.nom_secret)); } catch { reglage = null; }
    }
    if (!reglage) return { ...bilan, raison: RAISONS.reglage };
    let messagerie;
    try { messagerie = await ouvrirBoite(reglage); } catch (e) { return { ...bilan, raison: e?.authenticationFailed ? RAISONS.motDePasse : RAISONS.injoignable }; }
    try {
      const uidvalidity = messagerie.uidvalidity;
      let liste;
      try { liste = await messagerie.lister(new Date(boite.cree_le)); } catch { return { ...bilan, raison: RAISONS.interrompue }; }
      const finis = new Set((await lire(config, SQL_FINIS, [boite.boite_id, uidvalidity, ESSAIS_MAX])).map((l) => Number(l.uid)));
      let deSuite = 0;
      for (const m of liste.filter((x) => !finis.has(x.uid)).slice(0, EMAILS_PAR_TOURNEE)) {
        if (maintenant() > fin || deSuite >= ECHECS_DE_SUITE_MAX) break;
        // La trace AVANT le téléchargement : un e-mail qui fait tomber la lecture est abandonné au bout de 3 essais.
        await ecrire(config, SQL_TRACE, [boite.boite_id, uidvalidity, m.uid, 'essai']);
        const tropLourd = m.taille > TAILLE_EMAIL_MAX;
        let source;
        try { source = await avecDelai(tropLourd ? messagerie.entetes(m.uid) : messagerie.source(m.uid), delaiParEmailMs); } catch {
          bilan.echecs += 1;
          return { ...bilan, raison: RAISONS.interrompue };
        }
        try {
          const courriel = await traduire(source, {
            tropLourd, uid: m.uid, uidvalidity, recuLe: m.date, adresseBoite: boite.adresse, serveurAuth: reglage.serveur_auth,
          });
          await avecDelai(depot.deposer(boite.code, courriel).then(async (r) => {
            await ecrire(config, SQL_TRACE, [boite.boite_id, uidvalidity, m.uid, 'vu']);
            if (!r.deja) bilan.deposes += 1;
          }), delaiParEmailMs);
          deSuite = 0;
        } catch {
          bilan.echecs += 1;
          deSuite += 1;
        }
      }
      return bilan;
    } finally {
      await messagerie.fermer().catch(() => {});
    }
  }

  /** LA ROUTINE (toutes les 5 minutes). Ne lève jamais : une panne est journalisée par un code. */
  async function routine({ budgetMs = BUDGET_MS } = {}) {
    const debut = maintenant();
    const dire = (code, plus = {}, statut = 'ok') => journal({ action: 'courrier_releve', statut, code, dureeMs: maintenant() - debut, ...plus });
    const rien = (motif) => { dire('rien_a_lire', { message: 'courrier : rien à lire', motif }); return { rien: true, motif }; };
    try {
      let config;
      try { config = await lireConfiguration(); } catch (e) { return rien(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible'); }
      let boites;
      try {
        if (!(await lire(config, SQL_INSTALLE, []))[0]?.installe) return rien('pas_installe');
        boites = await lire(config, SQL_BOITES, []);
      } catch (e) {
        if (e instanceof ErreurConnexionBase) return rien('base_injoignable');
        if (CODES_PAS_INSTALLE.has(e?.code)) return rien('pas_installe');
        throw e;
      }
      if (!boites.length) return rien('aucune_boite');
      const depot = creerDepot(config);
      const total = { boites: 0, deposes: 0, echecs: 0, ratees: 0 };
      for (const boite of boites) {
        if (maintenant() - debut > budgetMs) break;
        try {
          const id = await commencer(config, boite);
          if (!id) continue;
          let b;
          try { b = await lireBoite(config, boite, depot, debut + budgetMs); } catch { b = { raison: RAISONS.interrompue, deposes: 0, echecs: 0 }; }
          // « ratee » seulement si la boîte n'a pas pu être lue ; des e-mails en échec dans une boîte lue = « reussie », avec leur nombre.
          const note = b.raison ?? (b.echecs ? `E-mails en échec : ${b.echecs}` : null);
          await ecrire(config, SQL_TOURNEE, [boite.boite_id, b.raison ? 'ratee' : 'reussie', b.deposes, note, id]);
          total.boites += 1; total.deposes += b.deposes; total.echecs += b.echecs; total.ratees += b.raison ? 1 : 0;
        } catch {
          dire('boite_en_erreur', {}, 'erreur');
        }
      }
      dire('releve', total, total.ratees || total.echecs ? 'erreur' : 'ok');
      return total;
    } catch {
      dire('releve_en_panne', {}, 'erreur');
      return { erreur: true };
    }
  }

  return { routine };
}
