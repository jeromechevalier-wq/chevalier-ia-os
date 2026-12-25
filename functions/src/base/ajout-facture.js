// L'ajout DIRECT d'une facture d'achat (« + Facture » et l'outil ajouter_facture_achat) par NOTRE code (07/12/2026, accord de Jérôme ; avant : un workflow n8n qui lisait et rangeait).
// Le fichier est rangé et la fiche « À valider » créée tout de suite, SANS IA : la lecture se fait en arrière-plan par la routine de base/lecture-courrier.js (essais bornés, coûts notés).
// Notre code ne sert que si DEUX conditions sont réunies : l'interrupteur de l'espace `lecture_factures_moteur` vaut « notre_code » (058) ET la clé OpenRouter de l'espace est lisible.
// Sinon la réponse est « n8n » : l'appelant garde l'ancien chemin. Dans les deux cas, un fichier déjà présent ne crée pas de seconde fiche (base/facture-meme-fichier.js).
// SANS MIGRATION : la base n'admet, pour le rôle `porte`, qu'un scan de la forme de Courrier (057). Un ajout direct a donc la même forme, avec un premier identifiant RÉSERVÉ (que des zéros)
// et un second tiré du CONTENU du fichier : source_ref « 00000000-…/<empreinte> ». La routine le lit comme les autres, et l'unicité de la base refuse deux fois le même fichier.
import { createHash } from 'node:crypto';
import { creerAccesBase, ConfigurationAbsente, ROLES } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { SOURCE_NOM_COURRIER } from './achats-pont-courrier.js';
import { factureDuMemeFichier } from './facture-meme-fichier.js';
import { nomSecretLecture } from './lecture-courrier.js';
import { limiteValide } from './lecture-limite.js';
import { assurerCasesFacture } from './cases-arrivee.js';
import { REFUS_SAISIE_MAIN, dateExiste } from './achats-base.js';
import { TAILLE_MAX_PDF, tropGros, messagePdfTropGros } from '../../partage/pieces-refusees.js';

export const ACTION_AJOUTER_FACTURE = 'achats_ajouter_facture';
/** 121 (A1a) : « + Facture » avec les valeurs saisies À LA MAIN et le PDF joint : le fichier est rangé comme un ajout, puis la saisie s'enregistre dans la MÊME transaction. */
export const ACTION_AJOUTER_FACTURE_MAIN = 'achats_ajouter_facture_main';
export const ORIGINE_AJOUT_DIRECT = '00000000-0000-0000-0000-000000000000';
/** Les mêmes bornes que « + Facture » à l'écran (la limite, le filtre et la phrase : partage/pieces-refusees.js, T58). */
export { TAILLE_MAX_PDF };
export const TAILLE_MIN_PDF = 100;
export const MESSAGES_AJOUT = Object.freeze({
  trop_gros: messagePdfTropGros(),
  pas_un_pdf: 'Ce fichier n’est pas un vrai PDF. Choisis un autre fichier.',
  pdf_vide: 'Ce PDF est vide ou abîmé. Choisis un autre fichier.',
  trop_d_ajouts: 'Trop de factures ajoutées d’un coup (au plus 60 par heure par personne et 200 par jour pour l’entreprise). Rien n’a été créé : réessaie plus tard.',
  stockage_impossible: 'Le fichier n’a pas pu être rangé. Rien n’a été créé : réessaie dans un instant.',
  main_lecture_n8n: 'Cette maison ne lit pas encore ses factures elle-même : enregistre la facture sans PDF, ou ajoute le PDF seul.',
  saisie_main_pas_installee: 'La saisie d’une facture à la main n’est pas encore installée dans la base de cette maison.',
  enregistrement_impossible: 'Le fichier est rangé mais la fiche n’a pas pu être créée. Réessaie : il ne sera pas dupliqué.',
});

const SQL_MOTEUR = 'select public.moteur_lecture_factures() as moteur';
const SQL_EXISTANT = 'select s.id, s.facture_id, s.cree_le, s.facture_id is not null and not exists (select 1 from public.factures f where f.id = s.facture_id) as supprimee from public.factures_scans s where s.source_nom = $1 and s.source_ref = $2 limit 1';
const SQL_SAISIE_MAIN = 'select public.factures_saisir_main($1::uuid, $2::numeric, $3::date, $4::uuid, $5::numeric) as r';
const SQL_AJOUT = 'insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ($1, $2, $3, $4, $5) returning id, facture_id';

/** Plafonds des ajouts directs lus par notre IA (chaque lecture est payante). */
export const AJOUTS_PAR_COMPTE_ET_PAR_HEURE = 60;
export const AJOUTS_PAR_ESPACE_ET_PAR_JOUR = 200;
const SQL_COMPTE = 'select count(*) filter (where s.cree_par = $2 and s.cree_le > now() - interval \'1 hour\') as heure, count(*) as jour from public.factures_scans s '
  + 'where s.source_nom = \'courriel:courrier\' and left(s.source_ref, 36) = $1 and s.cree_le > now() - interval \'24 hours\'';

const refus = (statut, code, message = MESSAGES_AJOUT[code]) => new ErreurPorte(statut, code, message);
const dateIso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

/** La référence d'un ajout direct : elle ne dépend que du contenu du fichier. */
export function referenceAjout(octets) {
  return referenceDEmpreinte(createHash('sha256').update(octets).digest('hex'));
}
function referenceDEmpreinte(h) {
  return `${ORIGINE_AJOUT_DIRECT}/${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Les contrôles du fichier (les mêmes qu'à l'écran), refaits par le serveur. */
export function verifierPdf(octets) {
  if (!Buffer.isBuffer(octets) || octets.length === 0) throw refus(400, 'pdf_vide');
  if (tropGros(octets.length)) throw refus(413, 'trop_gros', messagePdfTropGros(octets.length));
  if (octets.length < TAILLE_MIN_PDF) throw refus(422, 'pdf_vide');
  if (octets.subarray(0, 5).toString('latin1') !== '%PDF-') throw refus(422, 'pas_un_pdf');
  if (!octets.subarray(Math.max(0, octets.length - 2048)).toString('latin1').includes('%%EOF')) throw refus(422, 'pdf_vide');
}

const nomPropre = (nom) => (String(nom ?? '').replace(/[^\p{L}\p{N}._ -]/gu, '').trim().slice(0, 120) || 'facture').replace(/(\.pdf)?$/i, '.pdf');

/**
 * Fabrique le service. `lireConfiguration`, `ouvrirConnexion` : comme la porte ; `stockage` : { ecrire, memeContenu } ; `lireSecret(nom)` : la clé OpenRouter (seule sa présence est regardée).
 * La route /action accepte la question { action, taille, empreinte } puis l'envoi { action, nom, contenu }.
 * Rend `{ actions, executer(appelant, demande) (route /action, écran seulement), moteur(appelant), ajouter({ appelant, octets, nom }) }`. `appelant` = { voie, utilisateur }.
 * `ajouter` rend { etat: 'n8n' } | { etat: 'doublon', factureId, creeLe } | { etat: 'ajoutee', factureId }.
 */
export function creerServiceAjout({ lireConfiguration, ouvrirConnexion, stockage, lireSecret, maintenant = Date.now, journal = () => {}, lireLimiteJour = null }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  /**
   * « notre_code » ou « n8n ». Toute impossibilité de le savoir vaut « n8n » (l'ancien chemin), et chaque repli anormal est journalisé.
   * `droitInconnu` : pour un compte qui n'a pas le droit de lire la clé (le serveur de l'assistant) : seul un refus de droit laisse l'interrupteur décider ; une clé absente vaut « n8n » comme au dépôt.
   */
  async function moteur(config, appelant, { droitInconnu = false } = {}) {
    if (typeof stockage?.ecrire !== 'function' || typeof lireSecret !== 'function' || !Object.hasOwn(ROLES, appelant.voie)) return 'n8n';
    const repli = (code) => { journal({ action: 'ajout_direct', statut: 'erreur', code }); return 'n8n'; };
    let regle;
    try {
      regle = await acces.dansTransaction(config, appelant, true, async (cx) => (await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur);
    } catch (e) {
      if (e instanceof ErreurConnexionBase) throw e;
      return repli('regle_illisible');
    }
    if (regle !== 'notre_code') return 'n8n';
    try {
      return String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim() ? 'notre_code' : repli('cle_absente');
    } catch (e) {
      if (droitInconnu && (e?.code === 7 || e?.code === 403 || /PERMISSION_DENIED/.test(String(e?.message)))) return 'notre_code';
      return repli('cle_illisible');
    }
  }

  /** Le plafond des dépôts par jour suit la limite de lecture quand la maison l'a RELEVÉE (gros import) ; il ne descend jamais sous 200 : au-delà de la limite de lecture, les fiches attendent. */
  async function plafondDuJour() {
    let v = null;
    try { v = typeof lireLimiteJour === 'function' ? await lireLimiteJour() : null; } catch { /* plafond normal */ }
    return limiteValide(v) ? Math.max(v, AJOUTS_PAR_ESPACE_ET_PAR_JOUR) : AJOUTS_PAR_ESPACE_ET_PAR_JOUR;
  }

  // 206 : une facture supprimée n'est plus dans la vue factures : on le dit, pour proposer de la remettre.
  const doublonDe = (s) => ({ etat: 'doublon', factureId: s.facture_id, creeLe: dateIso(s.cree_le), ...(s.supprimee === true ? { supprimee: true } : {}) });
  const chercheur = (config, ref, fichier) => async (cx) => (await cx.interroger(SQL_EXISTANT, [SOURCE_NOM_COURRIER, ref])).rows[0]
    ?? await factureDuMemeFichier(cx, { stockage, bucket: config.bucket, ...fichier });

  /** La QUESTION posée avant d'envoyer le fichier (sans son contenu) : { etat: 'doublon' … } ou { etat: 'n8n' | 'notre_code' }. Rien n'est écrit. */
  async function interroger({ appelant, taille, empreinte }) {
    const config = await lireConfiguration();
    const choix = await moteur(config, appelant);
    let deja = null;
    try { deja = await acces.dansTransaction(config, appelant, true, chercheur(config, referenceDEmpreinte(empreinte), { taille, empreinte })); } catch { journal({ action: 'ajout_direct', statut: 'erreur', code: 'doublon_non_verifie' }); }
    return deja ? doublonDe(deja) : { etat: choix };
  }

  async function ajouter({ appelant, octets, nom, saisie = null }) {
    verifierPdf(octets);
    const config = await lireConfiguration();
    const ref = referenceAjout(octets);
    const relatif = `courrier/${ref}`;
    const doublon = doublonDe;
    const chercher = chercheur(config, ref, { contenu: octets });

    // 121 : avec une saisie à la main, le fichier n'est rangé que par notre code (la fiche et la saisie se font dans la même transaction) ; sinon refus clair AVANT toute écriture.
    const moteurLecture = await moteur(config, appelant);
    if (saisie && moteurLecture !== 'notre_code') throw refus(409, 'main_lecture_n8n');
    if (moteurLecture !== 'notre_code') {
      // Ancien chemin : seul le contrôle « même fichier » est fait ici ; s'il ne peut pas l'être, l'envoi continue comme avant.
      let deja = null;
      try { deja = await acces.dansTransaction(config, appelant, true, chercher); } catch { journal({ action: 'ajout_direct', statut: 'erreur', code: 'doublon_non_verifie' }); }
      return deja ? doublon(deja) : { etat: 'n8n' };
    }
    // Le plafond AVANT de ranger quoi que ce soit ; un fichier déjà présent reste annoncé comme tel.
    const plafond = await plafondDuJour();
    const bloque = await acces.dansTransaction(config, appelant, true, async (cx) => {
      const deja = await chercher(cx);
      if (deja) return doublon(deja);
      const c = (await cx.interroger(SQL_COMPTE, [ORIGINE_AJOUT_DIRECT, appelant.utilisateur])).rows[0] ?? {};
      if (Number(c.heure ?? 0) >= AJOUTS_PAR_COMPTE_ET_PAR_HEURE || Number(c.jour ?? 0) >= plafond) throw refus(429, 'trop_d_ajouts', MESSAGES_AJOUT.trop_d_ajouts.replace(`${AJOUTS_PAR_ESPACE_ET_PAR_JOUR} par jour`, `${plafond} par jour`));
      return null;
    });
    if (bloque) return bloque;
    // Le fichier d'abord (jamais de fiche sans fichier), sans remplacer : « existe déjà » = un essai précédent l'avait rangé.
    try {
      await stockage.ecrire(config.bucket, `factures/${relatif}`, octets, { contentType: 'application/pdf', remplacer: false });
    } catch (e) {
      if (!(e instanceof ErreurPorte && e.statut === 409)) throw refus(503, 'stockage_impossible');
    }
    try {
      return await acces.dansTransaction(config, appelant, false, async (cx) => {
        const deja = await chercher(cx);
        if (deja) return doublon(deja);
        // « lecture non branchée » : le même repère que Courrier ; la routine ajoute ensuite le scan lu.
        const s = (await cx.interroger(SQL_AJOUT, [SOURCE_NOM_COURRIER, ref, relatif, nomPropre(nom), 'lecture non branchée'])).rows[0];
        // R1 (migration 104) : les cases attendues de la facture, dans la même transaction ; l'ajout n'échoue jamais pour cela (rattrapage par la routine de lecture).
        await assurerCasesFacture(cx, s.facture_id, 'arrivee');
        // 121 : la saisie à la main, sur la fiche qui vient d'être créée (la base refuse toute autre : « facture_introuvable »). Un refus annule TOUT (le fichier rangé reste, sans fiche).
        if (saisie) {
          let r;
          try {
            r = (await cx.interroger(SQL_SAISIE_MAIN, [saisie.fournisseurId, saisie.montantTtc, saisie.dateFacture, s.facture_id, saisie.montantHt ?? null])).rows[0]?.r;
          } catch (e) {
            if (e?.code === '42883') throw refus(503, 'saisie_main_pas_installee');   // fonction absente : base sans 121
            throw e;
          }
          return { etat: 'ajoutee', factureId: s.facture_id, avertissements: Array.isArray(r?.avertissements) ? r.avertissements.filter((x) => x === 'doublon_probable') : [] };
        }
        return { etat: 'ajoutee', factureId: s.facture_id };
      });
    } catch (e) {
      if (e?.code === '23505') {   // le même fichier au même instant : la fiche de l'autre envoi
        const s = await acces.dansTransaction(config, appelant, true, async (cx) => (await cx.interroger(SQL_EXISTANT, [SOURCE_NOM_COURRIER, ref])).rows[0]);
        if (s) return doublon(s);
      }
      if (e instanceof ErreurPorte || e instanceof ErreurConnexionBase) throw e;
      if (saisie && e?.code === 'P0001' && Object.hasOwn(REFUS_SAISIE_MAIN, e.detail ?? '')) { const [statut, message] = REFUS_SAISIE_MAIN[e.detail]; throw refus(statut, e.detail, message); }
      throw refus(500, 'enregistrement_impossible');
    }
  }

  /** Route /action de la porte : { action, nom, contenu (le PDF en base64) }. La porte a déjà reconnu la personne (jeton vérifié, compte autorisé). */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d0 = demande && typeof demande === 'object' ? demande : {};
    const noter = (statut, code) => journal({ action: d0?.action === ACTION_AJOUTER_FACTURE_MAIN ? ACTION_AJOUTER_FACTURE_MAIN : ACTION_AJOUTER_FACTURE, statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee', 'Accès à la base refusé.');
      if (appelant.aBlanc === true) throw refus(400, 'essai_a_blanc_impossible', 'Cette action ne se fait pas à blanc : elle écrit un fichier. Rien n’a été fait.');
      const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
      if (!qui.includes('@')) throw refus(403, 'acces_refuse', 'Accès à la base refusé.');
      const d = demande && typeof demande === 'object' ? demande : {};
      const cles = Object.keys(d);
      const invalide = () => refus(400, 'demande_invalide', 'Demande invalide.');
      const qui2 = { voie: appelant.voie, utilisateur: qui };
      if (d.action !== ACTION_AJOUTER_FACTURE && d.action !== ACTION_AJOUTER_FACTURE_MAIN) throw invalide();
      let r; let saisie = null;
      if (d.action === ACTION_AJOUTER_FACTURE_MAIN) {   // 121 : toujours avec le contenu ; les valeurs saisies sont contrôlées ICI (forme) et par la base (règles)
        const cm = ['action', 'nom', 'contenu', 'fournisseur_id', 'montant_ttc', 'date_facture', 'montant_ht'];
        const centimes = (v) => typeof v === 'number' && Number.isFinite(v) && v < 10_000_000_000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
        if (typeof d.contenu !== 'string' || cles.some((k) => !cm.includes(k)) || typeof d.fournisseur_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.fournisseur_id)
          || !centimes(d.montant_ttc) || d.montant_ttc <= 0 || typeof d.date_facture !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date_facture)
          || (d.montant_ht !== undefined && d.montant_ht !== null && (!centimes(d.montant_ht) || d.montant_ht < 0))) throw invalide();
        if (!dateExiste(d.date_facture)) throw refus(400, 'date_invalide', REFUS_SAISIE_MAIN.date_invalide[1]);   // le 31 février : refus clair, jamais une erreur de la base
        saisie = { fournisseurId: d.fournisseur_id.toLowerCase(), montantTtc: d.montant_ttc, dateFacture: d.date_facture, montantHt: d.montant_ht ?? null };
      }
      if (d.contenu === undefined) {   // la question, sans le contenu : { action, taille, empreinte }
        if (cles.some((k) => !['action', 'taille', 'empreinte'].includes(k)) || !Number.isInteger(d.taille) || d.taille < 1 || !/^[0-9a-f]{64}$/.test(d.empreinte ?? '')) throw invalide();
        if (tropGros(d.taille)) throw refus(413, 'trop_gros', messagePdfTropGros(d.taille));   // T58 : la vraie raison, pas « Demande invalide »
        r = await interroger({ appelant: qui2, taille: d.taille, empreinte: d.empreinte });
        if (r.etat === 'notre_code') { noter('ok', 'question'); return { ok: true, moteur: 'notre_code' }; }
      } else {
        if (typeof d.contenu !== 'string' || (!saisie && cles.some((k) => !['action', 'nom', 'contenu'].includes(k)))) throw invalide();
        if (d.contenu.length > Math.ceil(TAILLE_MAX_PDF / 3) * 4) throw refus(413, 'trop_gros');
        r = await ajouter({ appelant: qui2, octets: Buffer.from(d.contenu, 'base64'), nom: d.nom, ...(saisie ? { saisie } : {}) });
      }
      noter('ok', r.etat);
      if (r.etat === 'n8n') return { ok: true, moteur: 'n8n' };
      if (r.etat === 'doublon') return { ok: true, doublon: true, facture_id: r.factureId, cree_le: r.creeLe, ...(r.supprimee ? { supprimee: true } : {}) };
      return { ok: true, moteur: 'notre_code', facture_id: r.factureId, lecture: 'en_attente', ...(saisie ? { a_la_main: true, avertissements: r.avertissements ?? [] } : {}) };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e
        : e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee', 'La base n’est pas encore branchée.')
          : refus(503, 'base_injoignable', 'La base a un souci, réessaie dans un instant.');
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: Object.freeze([ACTION_AJOUTER_FACTURE, ACTION_AJOUTER_FACTURE_MAIN]), executer, ajouter, moteur };
}
