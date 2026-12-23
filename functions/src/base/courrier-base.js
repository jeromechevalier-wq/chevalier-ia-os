// Service du Courrier d'une maison (module Courrier V1, PR 2, 03/12/2026) : la porte « déposer un e-mail » (`courrier_deposer`) et le service des étiquettes actives.
// Même transaction que la porte et le serveur MCP (creerAccesBase de porte-base.js) : begin → set local role robot_courrier → espace du SECRET, app.utilisateur = « robot:courrier »,
// app.par_ou = « robot:courrier » → travail → commit. L'espace ne vient JAMAIS de la demande. AUCUNE entrée HTTP : le robot de la PR 5 appelle ces fonctions DANS SON PROCESSUS
// (voie `robot_courrier`, jamais donnée par `identifier`), et range ses fichiers par `rangerFichierCourrier`, jamais par la route `deposer`.
// Règle de Jérôme (n8n = seulement le pont) : la règle métier du dépôt est ici et dans les contraintes de la base ; n8n n'y touche pas.
// Ce que fait le dépôt (spec §2.4, critères 2.1 à 2.4, 2.18 à 2.20) :
//  1. la clé d'unicité : SHA-256 du Message-ID PLUS le contenu (objet, From, date de l'en-tête, corps COMPLET, liste « nom + taille » des pièces), `cle_type = message_id` ;
//     sans Message-ID, l'empreinte du contenu seule, `cle_type = empreinte`. Deux e-mails différents de même Message-ID = deux clés ; un même e-mail rejoué = la même clé ;
//  2. l'e-mail brut (.eml) est rangé APRÈS la lecture « boîte connue ? déjà déposé ? » (jamais pour une boîte inconnue), à un chemin fixe tiré de la clé (`courrier/<boîte>/<empreinte de la clé>.eml`), sans jamais écraser ;
//  3. les pièces sont rangées à `courrier/<boîte>/<empreinte de la clé>/<rang>`, JAMAIS avec leur nom ; le type est contrôlé par `typeRangeable` (octet-stream gardé seulement
//     si les premiers octets sont « %PDF- », alors enregistré comme PDF ; SVG, HTML, archives : « Type de fichier non enregistré ») ; plus de 10 pièces ou plus de 10 Mo (taille du contenu reçu) : déposé quand même, raison écrite ; jamais plus de 500 lignes de pièces par e-mail (le reste est compté, pas écrit) ;
//  4. les textes venus de l'e-mail sont nettoyés (caractères de contrôle retirés) et COUPÉS aux bornes de la base (objet 500, adresses 320, nom d'affichage 200, nom de fichier 255,
//     destinataire 300 ; corps 2 000 avec `corps_coupe`) : un e-mail n'est jamais refusé pour sa longueur ;
//  5. l'écriture : un e-mail déjà déposé (même clé dans la même boîte) ne crée rien (`on conflict do nothing`) ; sinon l'e-mail et ses pièces s'écrivent dans UNE transaction.
//  6. (PR 3, critères 3.1 à 3.4, 3.11, 3.16) la PROPOSITION de chaque pièce déposée : une ligne dans `courrier_propositions` par pièce (étiquette de la règle gagnante, ou « pas de
//     proposition »), écrite sous le rôle du robot (qui lit les règles et les étiquettes, et n'écrit rien d'autre). La règle de comparaison est dans courrier-regles.js, écrite une seule
//     fois. Un e-mail sans pièce n'a ni pièce ni proposition. Aucun appel à une IA.
//  7. (migration 071) une pièce gardée qu'une règle active désigne peut être CLASSÉE SEULE, APRÈS le dépôt : `deposer` rend alors `classer()` (jamais d'erreur), que la relève lance hors du délai de l'e-mail ; il passe par `trierSeul` (courrier-actions.js : la porte de « Valider »). Jamais si l'authentification de l'e-mail a échoué.
// Absent chez les clients, comme la porte de la base : functions/src/base/ n'est pas copié dans functions-plateforme/ (pas de Cloud SQL sur la plateforme des clients).
import { createHash, randomUUID } from 'node:crypto';
import { creerAccesBase, rangerFichierCourrier, typeRangeable, UTILISATEUR_ROBOT_COURRIER, refusEssaiABlancImpossible } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { moduleDeclare } from '../../partage/registre.js';
import { choisirProposition, cleVerrouRegles } from './courrier-regles.js';
import { TAILLE_MAX_PDF, tropGros } from '../../partage/pieces-refusees.js';

/** Bornes des textes venus de l'e-mail (spec §2.4) : chacune est aussi un `check` de la table. */
export const BORNES = Object.freeze({ objet: 500, expediteur_brut: 320, adresse_reception: 320, expediteur_nom: 200, nom_fichier: 255, destinataire: 300, corps: 2000 });
export const PIECES_MAX = 10;
export const TAILLE_PIECE_MAX = TAILLE_MAX_PDF;   // la limite commune à toutes les portes (T58) ; la phrase montrée est au même endroit
export const TAILLE_EMAIL_MAX = 20 * 1024 * 1024;
export const LIGNES_PIECES_MAX = 500;   // jamais plus de 500 lignes de pièces pour un e-mail ; le reste est compté (`pieces_non_notees`), pas écrit
export const MESSAGE_BOITE_INCONNUE = 'Boîte inconnue.';

const sha256 = (texte) => createHash('sha256').update(texte).digest('hex');
const CODE_BOITE = /^[a-z0-9_]{1,20}$/;   // le même motif que la table courrier_boites (055)

/** Coupe à `max` CARACTÈRES (points de code, comme char_length de la base), jamais au milieu d'un caractère. */
export function couper(texte, max) {
  const t = Array.from(String(texte ?? ''));
  return t.length <= max ? t.join('') : t.slice(0, max).join('');
}

/** Texte d'une seule ligne : fins de ligne et tabulations deviennent des espaces, les autres caractères de contrôle sont retirés, puis coupé. Vide → null. */
export function texteSimple(texte, max) {
  const t = String(texte ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const c = couper(t, max);
  return c === '' ? null : c;
}

/** Corps : les fins de ligne et tabulations restent, les autres caractères de contrôle sont retirés ; coupé à 2 000 caractères. Rend { texte, coupe }. */
export function texteCorps(texte) {
  const t = String(texte ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const tout = Array.from(t);
  return { texte: tout.slice(0, BORNES.corps).join(''), coupe: tout.length > BORNES.corps };
}

/**
 * La clé de dédoublonnage (spec §2.4, F12) : { cle, type }. Calculée sur le corps COMPLET (avant la coupe), jamais sur les 2 000 caractères gardés.
 * `pieces` : liste de { nom, taille } (taille en octets). Rend toujours 64 caractères hexadécimaux minuscules (contrainte de la base).
 */
export function calculerCle({ messageId, objet, expediteurBrut, dateEntete, corps, pieces, brutIllisible = null }) {
  const contenu = sha256(JSON.stringify([String(objet ?? ''), String(expediteurBrut ?? ''), String(dateEntete ?? ''), String(corps ?? ''),
    (pieces ?? []).map((p) => [String(p?.nom ?? ''), Number(p?.taille ?? 0)]),
    // PR 5 : un e-mail illisible n'a ni objet ni corps : sans l'empreinte du fichier brut, deux e-mails illisibles auraient la même clé (le second serait perdu).
    ...(Buffer.isBuffer(brutIllisible) ? [sha256(brutIllisible)] : [])]));
  const mid = String(messageId ?? '').trim();
  if (!mid) return { cle: contenu, type: 'empreinte' };
  return { cle: sha256(`${mid}\n${contenu}`), type: 'message_id' };
}

/** Chemin (relatif au dossier `courrier`) de l'e-mail brut d'une boîte : tiré de la clé, jamais du Message-ID ni d'un nom reçu. */
export const cheminBrut = (codeBoite, cle) => `${codeBoite}/${sha256(cle)}.eml`;
/** Chemin (relatif au dossier `courrier`) d'une pièce : « <boîte>/<empreinte du courriel>/<rang> », JAMAIS le nom du fichier. */
export const cheminPiece = (codeBoite, cle, rang) => `${codeBoite}/${sha256(cle)}/${rang}`;

const date = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const entier = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** Taille RÉELLE d'une pièce : celle du contenu reçu quand on l'a (jamais la taille annoncée, qui peut mentir), sinon la taille annoncée. */
const tailleReelle = (p) => (Buffer.isBuffer(p?.contenu) ? p.contenu.length : entier(p?.taille));
/** Date de l'en-tête « Date » : ISO si elle est raisonnable (1990 jusqu'à demain), sinon null (une date folle ne remplit jamais la base ni la clé). */
function dateEntete(v, maintenant) {
  const iso = date(v);
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return t >= Date.UTC(1990, 0, 1) && t <= maintenant() + 24 * 3600 * 1000 ? iso : null;
}

/**
 * Prépare les lignes de pièces d'un e-mail et range leurs fichiers (avant l'écriture en base). `pieces` : [{ nom, type, contenu (Buffer), taille }] ; au plus 10 gardées,
 * 10 Mo chacune. Une pièce non gardée a sa raison (`trop_lourde`, `type_refuse`, `au_dela_de_10_pieces`) et aucun chemin. Rend la liste des lignes à écrire.
 */
export async function rangerPieces({ stockage, bucket }, codeBoite, cle, pieces) {
  const lignes = [];
  let rang = 0;
  for (const p of (pieces ?? []).slice(0, LIGNES_PIECES_MAX)) {
    rang += 1;
    const base = { rang, nom_fichier: texteSimple(p?.nom, BORNES.nom_fichier), taille_octets: tailleReelle(p) };
    if (rang > PIECES_MAX) { lignes.push({ ...base, type_mime: null, fichier_path: null, raison_non_gardee: 'au_dela_de_10_pieces' }); continue; }
    const taille = base.taille_octets ?? 0;
    if (tropGros(taille)) { lignes.push({ ...base, type_mime: texteSimple(p?.type, 127), fichier_path: null, raison_non_gardee: 'trop_lourde' }); continue; }
    const type = typeRangeable('courrier', p?.type, p?.contenu);
    if (!type || !Buffer.isBuffer(p?.contenu) || p.contenu.length === 0) {
      lignes.push({ ...base, type_mime: texteSimple(p?.type, 127), fichier_path: null, raison_non_gardee: 'type_refuse' });
      continue;
    }
    const rangee = await rangerFichierCourrier({ stockage, bucket }, cheminPiece(codeBoite, cle, rang), p.contenu, type);
    lignes.push({ ...base, type_mime: rangee.type, fichier_path: rangee.cle, raison_non_gardee: null });
  }
  return lignes;
}

const SQL_BOITE = 'select id from public.courrier_boites where code = $1 limit 1';
const SQL_DEJA = 'select 1 from public.courrier_courriels where boite_id = $1 and cle_unicite = $2 limit 1';
const SQL_COURRIEL = 'insert into public.courrier_courriels (boite_id, imap_uid, imap_uidvalidity, cle_unicite, cle_type, brut_path, adresse_reception, destinataire, recu_le, date_courriel, '
  + 'expediteur_brut, expediteur_nom, authentification, objet, corps_texte, corps_coupe, illisible, trop_lourd) '
  + 'values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) on conflict (espace_id, boite_id, cle_unicite) do nothing returning id';
// L'identifiant de la pièce est donné ICI (randomUUID) : le robot n'a aucun droit de lecture sur les pièces, donc pas de « returning id » ; la proposition s'écrit avec cet identifiant.
const SQL_PIECE = 'insert into public.courrier_pieces (id, courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path, raison_non_gardee) values ($1, $2, $3, $4, $5, $6, $7, $8)';
/** Les règles ACTIVES (aucun geste « retiree ») de l'espace de la requête et ses étiquettes : lues sous le rôle du robot, qui a ce droit de lecture (critère 3.15). */
export const SQL_REGLES_ACTIVES = 'select r.id as regle_id, r.numero, r.debut_objet_compare, r.etiquette from public.courrier_regles r '
  + 'where not exists (select 1 from public.courrier_regles_journal j where j.regle_id = r.id and j.geste = \'retiree\') order by r.numero';
export const SQL_ETIQUETTES = 'select code, nom_affiche, module_cible, rang from public.courrier_etiquettes order by rang';
const SQL_VERROU_PARTAGE = 'select pg_advisory_xact_lock_shared(hashtextextended($1, 0))';
const SQL_PROPOSITION = 'insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values ($1, $2, $3, $4)';

/**
 * Le classement d'un e-mail déposé, à lancer ensuite. Ne lève JAMAIS : un classement qui échoue laisse la pièce à valider, avec sa proposition ; rien n'est retenté plus tard.
 * Écrit hors de `deposer` pour ne pas garder en mémoire l'e-mail et ses fichiers. `continuer()` faux = le budget est épuisé, les pièces restantes restent à valider.
 */
function classementPlusTard({ trierSeul, journal, config, modulesActifs, aClasser }) {
  return async (continuer = () => true) => {
    for (const piece of aClasser) {
      if (!continuer()) return;
      try { await trierSeul(config, piece, modulesActifs); } catch (e) {
        journal({ action: 'courrier_tri_automatique', statut: 'erreur', code: String(e?.code ?? 'inconnu').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40) });
      }
    }
  };
}

/**
 * Le service Courrier. Tout est injecté : `ouvrirConnexion` (comme la porte), `lireConfiguration` (async → configuration validée de la maison, jamais lue dans la demande),
 * `stockage` ({ ecrire, lire }), `bucket`. Rend `{ deposer(codeBoite, courriel) }`.
 * `courriel` : { messageId, objet, expediteurBrut, expediteurNom, destinataire, adresseReception, dateCourriel, recuLe, corps (COMPLET), authentification, imapUid, imapUidvalidity,
 *   brut (Buffer ou null si plus de 20 Mo), tropLourd, illisible, pieces: [{ nom, type, contenu, taille }] }.
 * Rend { deja: true } si l'e-mail était déjà déposé dans cette boîte, sinon { deja: false, id, pieces: <nombre de lignes de pièces> }.
 */
export function creerServiceCourrier({ ouvrirConnexion, lireConfiguration, lireModulesActifs, stockage, bucket, trierSeul = null, journal = () => {}, maintenant = Date.now }) {
  if (typeof lireModulesActifs !== 'function') throw new TypeError('creerServiceCourrier : lireModulesActifs est obligatoire (les étiquettes actives en dépendent)');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const appelant = Object.freeze({ voie: 'robot_courrier', utilisateur: UTILISATEUR_ROBOT_COURRIER });

  async function deposer(codeBoite, courriel, { aBlanc = false } = {}) {
    // Essai à blanc (04/12/2026) : REFUSÉ. Le dépôt ouvre deux transactions et écrit des fichiers entre les deux : un rollback ne les annulerait pas. Toute valeur autre que
    // « pas demandé » refuse (jamais un dépôt réel à la place d'un essai). Refus avant la configuration, la base et les fichiers.
    if (aBlanc !== false && aBlanc !== undefined) throw refusEssaiABlancImpossible();
    if (!CODE_BOITE.test(String(codeBoite ?? ''))) throw new ErreurPorte(400, 'boite_invalide', MESSAGE_BOITE_INCONNUE);
    const c = courriel ?? {};
    const config = await lireConfiguration();
    const pieces = Array.isArray(c.pieces) ? c.pieces : [];
    const dateCourriel = dateEntete(c.dateCourriel, maintenant);
    const { cle, type } = calculerCle({
      messageId: c.messageId, objet: c.objet, expediteurBrut: c.expediteurBrut, dateEntete: dateCourriel ?? '',
      corps: c.corps, pieces: pieces.map((p) => ({ nom: p?.nom, taille: tailleReelle(p) ?? 0 })), brutIllisible: c.illisible === true ? c.brut : null,
    });
    // D'abord LIRE (aucun fichier écrit) : la boîte existe-t-elle ? l'e-mail est-il déjà déposé ? Une boîte inconnue ou un e-mail déjà là n'écrit rien nulle part.
    const { boiteId, deja } = await acces.dansTransaction(config, appelant, true, async (cx) => {
      const b = await cx.interroger(SQL_BOITE, [codeBoite]);
      if (!b.rows.length) throw new ErreurPorte(404, 'boite_inconnue', MESSAGE_BOITE_INCONNUE);
      const d = await cx.interroger(SQL_DEJA, [b.rows[0].id, cle]);
      return { boiteId: b.rows[0].id, deja: d.rows.length > 0 };
    });
    if (deja) return { deja: true };
    // L'e-mail brut (jamais écrasé), SEULEMENT maintenant que la boîte existe ; plus de 20 Mo : pas de brut, pas de pièces, UNE ligne `email_trop_lourd`.
    let brutPath = null;
    const trop = c.tropLourd === true;
    if (!trop && Buffer.isBuffer(c.brut) && c.brut.length > 0 && c.brut.length <= TAILLE_EMAIL_MAX) {
      brutPath = (await rangerFichierCourrier({ stockage, bucket }, cheminBrut(codeBoite, cle), c.brut, 'message/rfc822')).cle;
    }
    let lignes;
    if (trop) lignes = [{ rang: 1, nom_fichier: null, type_mime: null, taille_octets: null, fichier_path: null, raison_non_gardee: 'email_trop_lourd' }];
    else if (c.illisible === true && pieces.length === 0) lignes = [{ rang: 1, nom_fichier: null, type_mime: null, taille_octets: null, fichier_path: null, raison_non_gardee: 'email_illisible' }];
    else lignes = await rangerPieces({ stockage, bucket }, codeBoite, cle, pieces);
    const corps = texteCorps(c.corps);
    const modulesActifs = await lireModulesActifs();   // lu AVANT d'ouvrir la transaction (jamais de lecture lente transaction ouverte)
    const authentification = ['reussie', 'echouee', 'absente'].includes(c.authentification) ? c.authentification : 'absente';
    const aClasser = [];   // les pièces gardées qu'une règle active désigne : classées APRÈS le dépôt
    const depose = await acces.dansTransaction(config, appelant, false, async (cx) => {
      const r = await cx.interroger(SQL_COURRIEL, [
        boiteId, entier(c.imapUid), entier(c.imapUidvalidity), cle, type, brutPath,
        texteSimple(c.adresseReception, BORNES.adresse_reception), texteSimple(c.destinataire, BORNES.destinataire),
        date(c.recuLe) ?? new Date(maintenant()).toISOString(), dateCourriel,
        texteSimple(c.expediteurBrut, BORNES.expediteur_brut), texteSimple(c.expediteurNom, BORNES.expediteur_nom), authentification,
        texteSimple(c.objet, BORNES.objet) ?? '', corps.texte, corps.coupe, c.illisible === true, trop,
      ]);
      if (!r.rows.length) return { deja: true }; // un autre dépôt l'a écrit entre-temps : rien à faire
      // Verrou d'espace PARTAGÉ (même clé que ajouter/retirer une règle, qui le prennent en exclusif) : pris APRÈS l'insertion du courriel et AVANT la lecture des règles actives ;
      // un ajout de règle qui commit entre-temps recalcule alors cette pièce (elle existe), un ajout qui attend lit nos propositions. Plusieurs dépôts se partagent le verrou.
      await cx.interroger(SQL_VERROU_PARTAGE, [cleVerrouRegles(config.espace)]);
      // La proposition de chaque pièce (PR 3) : règles actives et étiquettes lues sous le rôle du robot, UNE ligne par pièce, dans la même transaction que le dépôt.
      const regles = (await cx.interroger(SQL_REGLES_ACTIVES, [])).rows;
      const etiquettes = etiquettesActives((await cx.interroger(SQL_ETIQUETTES, [])).rows, modulesActifs);
      for (const l of lignes) {
        const pieceId = randomUUID();
        await cx.interroger(SQL_PIECE, [pieceId, r.rows[0].id, l.rang, l.nom_fichier, l.type_mime, l.taille_octets, l.fichier_path, l.raison_non_gardee]);
        const p = choisirProposition({ regles, etiquettes, piece: { raison_non_gardee: l.raison_non_gardee }, objet: texteSimple(c.objet, BORNES.objet) ?? '' });
        await cx.interroger(SQL_PROPOSITION, [r.rows[0].id, pieceId, p.etiquette, p.regle_id]);
        if (p.etiquette && !l.raison_non_gardee && authentification !== 'echouee') aClasser.push({ piece_id: pieceId, etiquette: p.etiquette, regle_id: p.regle_id });
      }
      return { deja: false, id: r.rows[0].id, pieces: lignes.length, pieces_non_notees: Math.max(0, pieces.length - lignes.length) };
    });
    // Le dépôt est ÉCRIT : le classement vient après, à part (voir `classementPlusTard`).
    if (typeof trierSeul !== 'function' || depose.deja || !aClasser.length) return depose;
    return { ...depose, classer: classementPlusTard({ trierSeul, journal, config, modulesActifs, aClasser }) };
  }

  return { deposer };
}

/**
 * Le service des étiquettes actives (critère 2.5). `lignes` = les lignes de `v_courrier_etiquettes` (code, nom_affiche, module_cible, rang) ; `actifs` = les modules allumés dans l'espace.
 * Le lien étiquette → module est LU dans le registre (`etiquettes` du module `courrier`, js/os/registre.js), jamais écrit en dur ici : une étiquette est active si l'un des modules de
 * sa cible est allumé. Rend toutes les étiquettes, dans l'ordre de leur rang, chacune avec `active` (vrai/faux) : Courrier peut ainsi montrer une étiquette éteinte, jamais la masquer.
 * Un module cible inconnu du registre rend l'étiquette inactive (jamais une erreur).
 */
export function etiquettesActives(lignes, actifs, declaration = moduleDeclare('courrier')) {
  const liens = declaration?.etiquettes ?? {};
  const allumes = new Set(actifs ?? []);
  return [...(lignes ?? [])]
    .sort((a, b) => a.rang - b.rang)
    .map((e) => ({ code: e.code, nom_affiche: e.nom_affiche, module_cible: e.module_cible, rang: e.rang, active: (liens[e.module_cible] ?? []).some((m) => allumes.has(m)) }));
}
