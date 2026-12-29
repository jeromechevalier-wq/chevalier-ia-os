// La porte d'ACHATS « recevoir une pièce de Courrier » (module Courrier V1, PR 4, 03/12/2026 ; spec §5, critères 4.1 à 4.4, 4.10, 4.11, 4.14, 4.16, 4.17).
// Règle de Jérôme (une porte par action) : c'est ACHATS qui range une pièce triée Facture ou BL ; Courrier n'écrit jamais dans les tables d'Achats lui-même. Courrier appelle UNE seule
// chose d'Achats, `recevoirPieceCourrier` (liste fermée APPELS_COURRIER_VERS_ACHATS, verrouillée par un test, critère 4.10). Appel de bibliothèque, DANS LE MÊME PROCESSUS, dans la
// transaction de Courrier (même connexion, même rôle `porte`) : jamais une route HTTP. Rien ici ne lit une IA et rien ne lit la facture (lecture non branchée).
// Ce que fait la porte :
//  1. la pièce est RECOPIÉE de son chemin dans `courrier/` vers `factures/courrier/<e-mail>/<pièce>` (stockage.lire puis stockage.ecrire sans remplacer ; « existe déjà » = déjà fait) :
//     l'écran des Factures sert le fichier par SON dossier, sans rien changer à ses règles ;
//  2. FACTURE : un scan est inséré dans factures_scans (source_nom `courriel:courrier` posé ICI, jamais reçu ; source_ref `<e-mail>/<pièce>` ; facture_id vide : le déclencheur de la base
//     crée la fiche « À valider » ; extraction_erreur `lecture non branchée` : le scan est inséré AVEC elle, la lecture par le code se fait après (lecture-courrier.js) ; aucune adresse d'expéditeur,
//     D37). Seul le PDF est lu par Achats : tout autre type est refusé avec le texte de §9 ;
//  3. BL : une ligne dans achats_bl_recus (tous les types gardés), sans lien. Le même FICHIER déjà rangé comme bon (par une autre pièce) : rien n'est créé, « Déjà dans les bons »
//     (bon supprimé : le message « supprimé »). Un fichier déjà rangé comme facture n'est pas concerné.
// Idempotence (critère 4.3) : on cherche d'abord (source_nom, source_ref) ; sinon on insère ; si deux appels se croisent, l'index unique refuse le second (23505), rattrapé sous un POINT DE
// SAUVEGARDE (la transaction reste vivante), puis on cherche de nouveau. Jamais `on conflict do nothing` (il masquerait un vrai doublon et ne rendrait pas la ligne existante).
import { ErreurPorte } from './porte-requetes.js';
import { factureDuMemeFichier, bonDuMemeFichier } from './facture-meme-fichier.js';
import { assurerCasesFacture } from './cases-arrivee.js';

/** La liste FERMÉE de ce que Courrier appelle chez Achats (critère 4.10). */
export const APPELS_COURRIER_VERS_ACHATS = Object.freeze(['recevoir']);
export const SOURCE_NOM_COURRIER = 'courriel:courrier';
/** PR 7b : le nom de l'action de l'écran qui lance la lecture d'une fiche venue de Courrier (service base/lecture-courrier.js). */
export const ACTION_LANCER_LECTURE = 'achats_lancer_lecture_courrier';
export const ETIQUETTE_BL = 'bl';

export const MESSAGES_ACHATS_COURRIER = Object.freeze({
  pdf_seulement: 'Achats ne lit pour l\'instant que les PDF : choisis une autre étiquette.',
  fichier_introuvable: 'Le fichier de cette pièce est introuvable : réessaie dans un instant.',
  piece_refusee: 'Cette pièce ne peut pas être rangée dans Achats.',
  facture_rangee: 'Rangé dans Factures › À valider',
  facture_rangee_court: 'Rangé dans Factures',
  facture_lien: 'Voir la facture →',
  facture_deja_la: 'Déjà dans Factures : rien n\'a été créé en double',
  facture_supprimee: 'Cette facture a été supprimée des Factures : remets-la depuis « Historique » des factures (bouton « Remettre »)',
  bl_range: 'Rangé comme BL',
  bl_deja_la: 'Déjà dans les bons : rien n’a été créé en double',
  bl_deja_la_court: 'Déjà dans les bons',
  bl_supprime: 'Ce bon de livraison a été supprimé : remets-le depuis « Historique » des factures (bouton « Remettre »)',
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHEMIN_COURRIER = /^courrier\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}(\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}){0,4}$/;
/** Une route INTERNE de l'application : « module/écran/identifiant », jamais une adresse web ni un « javascript: » (même règle que la contrainte de la table des rangements). */
const ROUTE_INTERNE = /^[a-z][a-z0-9]*(\/[A-Za-z0-9_-]+)+$/;
export const lienInterneValide = (v) => typeof v === 'string' && v.length <= 200 && ROUTE_INTERNE.test(v);

const commencePdf = (contenu) => Buffer.isBuffer(contenu) && contenu.length >= 5 && contenu.subarray(0, 5).toString('latin1') === '%PDF-';
const typeSimple = (t) => String(t ?? '').split(';')[0].trim().toLowerCase();
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_ACHATS_COURRIER[code]);

const SQL_SCAN_EXISTANT = 'select s.id, s.facture_id, s.facture_id is not null and not exists (select 1 from public.factures f where f.id = s.facture_id) as supprimee from public.factures_scans s where s.source_nom = $1 and s.source_ref = $2 limit 1';
const SQL_SCAN_AJOUT = 'insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ($1, $2, $3, $4, $5) returning id, facture_id';
const SQL_BL_EXISTANT = 'select b.id from public.achats_bl_recus b where b.source_nom = $1 and b.source_ref = $2 limit 1';
// 206 : demandé seulement pour un BL DÉJÀ rangé ; une base sans 206 n'a pas la vue (aucun BL n'y est supprimé).
const SQL_BL_SUPPRIME_INSTALLE = 'select to_regclass(\'public.v_achats_supprimes\') is not null as ok';
const SQL_BL_SUPPRIME = 'select exists (select 1 from public.v_achats_supprimes z where z.bl_recu_id = $1) as supprime';
const SQL_BL_AJOUT = 'insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le) '
  + 'values ($1, $2, \'courrier\', $3, $4, $5, $6, $7, $8) returning id';

/** Insère, ou rend la ligne déjà là : cherche, insère sous point de sauvegarde, rattrape le doublon d'un appel simultané (23505) et cherche de nouveau. */
async function trouverOuInserer(cx, sqlChercher, sqlInserer, valeursChercher, valeursInserer) {
  const deja = (await cx.interroger(sqlChercher, valeursChercher)).rows[0];
  if (deja) return { ...deja, deja: true };
  await cx.interroger('savepoint achats_pont');
  try {
    const r = (await cx.interroger(sqlInserer, valeursInserer)).rows[0];
    await cx.interroger('release savepoint achats_pont');
    return r;
  } catch (e) {
    if (e?.code !== '23505') throw e;
    await cx.interroger('rollback to savepoint achats_pont');
    await cx.interroger('release savepoint achats_pont');
    const apres = (await cx.interroger(sqlChercher, valeursChercher)).rows[0];
    if (!apres) throw e;
    return { ...apres, deja: true };
  }
}

/**
 * LA porte d'Achats. `cx` : la connexion de la transaction de Courrier (rôle `porte`). `stockage` + `bucket` : le même stockage que la porte. `piece` : { id, courriel_id, nom_fichier,
 * type_mime, fichier_path (« courrier/<e-mail>/<pièce> »), recu_le }, lue par Courrier dans SA base. `etiquette` : le code de l'étiquette choisie (« bl » = bordereau, tout autre code d'Achats
 * = facture). Rend la réponse d'Achats, dite à l'écran telle quelle :
 *   { id, fiche_id, texte, texte_court, lien_libelle, lien_cible, action_suivante }
 * `action_suivante` (PR 7b, complément M-4) : pour une FACTURE rangée, `{ nom: 'achats_lancer_lecture_courrier', fiche_id }` (l'écran lance la lecture juste après « Valider », sans l'attendre) ;
 * pour un BL, null. La porte n'appelle JAMAIS la lecture elle-même (7b.13) : la réponse de « Valider » ne dépend pas d'elle. Lève ErreurPorte (texte simple) si la pièce ne peut pas être rangée.
 * `aBlanc: true` (essai à blanc, 04/12/2026) : le fichier est LU et contrôlé comme d'habitude, mais JAMAIS recopié (un fichier écrit ne s'annule pas avec le rollback de la transaction).
 */
export async function recevoirPieceCourrier(cx, { stockage, bucket, piece, etiquette, aBlanc = false }) {
  if (!stockage || typeof stockage.lire !== 'function' || typeof stockage.ecrire !== 'function') throw new TypeError('recevoirPieceCourrier : stockage obligatoire');
  const p = piece ?? {};
  if (!UUID.test(String(p.id ?? '')) || !UUID.test(String(p.courriel_id ?? '')) || typeof p.fichier_path !== 'string' || !CHEMIN_COURRIER.test(p.fichier_path) || p.fichier_path.includes('..')) {
    throw refus(400, 'piece_refusee');
  }
  if (etiquette !== 'facture' && etiquette !== ETIQUETTE_BL) throw refus(400, 'piece_refusee');   // les deux seules étiquettes d'Achats : jamais une facture « par défaut »
  const bl = etiquette === ETIQUETTE_BL;
  const type = typeSimple(p.type_mime);
  // Facture : seul le PDF (annoncé PDF ou « octet-stream » à vérifier au contenu). Refusé AVANT de lire le fichier quand le type annoncé le dit déjà.
  if (!bl && type !== 'application/pdf' && type !== 'application/octet-stream') throw refus(400, 'pdf_seulement');
  const ref = `${p.courriel_id}/${p.id}`;
  const relatif = `courrier/${ref}`;   // le chemin DANS le dossier `factures` : « courrier/<e-mail>/<pièce> » (identifiants seulement, jamais un nom reçu)
  const source = await stockage.lire(bucket, p.fichier_path);
  if (!source || !Buffer.isBuffer(source.contenu) || source.contenu.length === 0) throw refus(503, 'fichier_introuvable');
  if (!bl && !commencePdf(source.contenu)) throw refus(400, 'pdf_seulement');
  const contentType = !bl ? 'application/pdf' : (type || source.contentType || 'application/octet-stream');
  // La copie vers le dossier `factures` : sans remplacer. « Existe déjà » (409) = déjà copié par un appel précédent : on continue.
  // Essai à blanc : aucune écriture de fichier (seul `aBlanc === true` la coupe : toute autre valeur écrit, comme avant).
  if (aBlanc !== true) {
    try {
      await stockage.ecrire(bucket, `factures/${relatif}`, source.contenu, { contentType, remplacer: false });
    } catch (e) {
      if (!(e instanceof ErreurPorte && e.statut === 409)) throw e;
    }
  }
  if (bl) {
    const reponseBl = (id, texte, court = texte) => ({ id, fiche_id: null, texte, texte_court: court, lien_libelle: null, lien_cible: null, action_suivante: null });
    // La pièce déjà rangée par ce courrier garde sa réponse ; sinon, le même fichier sous une autre pièce ne crée rien.
    const memeFichier = (await cx.interroger(SQL_BL_EXISTANT, [SOURCE_NOM_COURRIER, ref])).rows[0]
      ? null : await bonDuMemeFichier(cx, { stockage, bucket, contenu: source.contenu });
    if (memeFichier) {
      return memeFichier.supprime === true ? reponseBl(memeFichier.id, MESSAGES_ACHATS_COURRIER.bl_supprime)
        : reponseBl(memeFichier.id, MESSAGES_ACHATS_COURRIER.bl_deja_la, MESSAGES_ACHATS_COURRIER.bl_deja_la_court);
    }
    const l = await trouverOuInserer(cx, SQL_BL_EXISTANT, SQL_BL_AJOUT, [SOURCE_NOM_COURRIER, ref],
      [SOURCE_NOM_COURRIER, ref, p.courriel_id, p.id, relatif, p.nom_fichier ?? null, contentType, p.recu_le]);
    if (l.deja && (await cx.interroger(SQL_BL_SUPPRIME_INSTALLE)).rows[0]?.ok === true && (await cx.interroger(SQL_BL_SUPPRIME, [l.id])).rows[0]?.supprime === true) {
      return reponseBl(l.id, MESSAGES_ACHATS_COURRIER.bl_supprime);
    }
    return reponseBl(l.id, MESSAGES_ACHATS_COURRIER.bl_range);
  }
  // Le MÊME FICHIER est déjà dans Achats (ajout direct, autre courrier…) : aucune seconde fiche, on désigne celle qui existe. La pièce déjà rangée par ce courrier garde sa fiche.
  const deja = (await cx.interroger(SQL_SCAN_EXISTANT, [SOURCE_NOM_COURRIER, ref])).rows[0]
    ? null : await factureDuMemeFichier(cx, { stockage, bucket, contenu: source.contenu, sansRejetees: true });   // 250 : renvoyé après un rejet, il fait une facture neuve
  if (deja?.supprimee === true) {   // 206 : jamais de lien vers une fiche cachée
    return { id: deja.id, fiche_id: deja.facture_id, texte: MESSAGES_ACHATS_COURRIER.facture_supprimee, texte_court: MESSAGES_ACHATS_COURRIER.facture_supprimee, lien_libelle: null, lien_cible: null, action_suivante: null };
  }
  if (deja && lienInterneValide(`achatsfactures/examiner/${deja.facture_id}`)) {
    return {
      id: deja.id, fiche_id: deja.facture_id, texte: MESSAGES_ACHATS_COURRIER.facture_deja_la, texte_court: MESSAGES_ACHATS_COURRIER.facture_rangee_court,
      lien_libelle: MESSAGES_ACHATS_COURRIER.facture_lien, lien_cible: `achatsfactures/examiner/${deja.facture_id}`, action_suivante: null,
    };
  }
  const s = await trouverOuInserer(cx, SQL_SCAN_EXISTANT, SQL_SCAN_AJOUT, [SOURCE_NOM_COURRIER, ref],
    [SOURCE_NOM_COURRIER, ref, relatif, ref, 'lecture non branchée']);
  if (s.supprimee === true) {   // 206 : la pièce déjà rangée dont la fiche est supprimée
    return { id: s.id, fiche_id: s.facture_id, texte: MESSAGES_ACHATS_COURRIER.facture_supprimee, texte_court: MESSAGES_ACHATS_COURRIER.facture_supprimee, lien_libelle: null, lien_cible: null, action_suivante: null };
  }
  const lien = `achatsfactures/examiner/${s.facture_id}`;
  if (!s.facture_id || !lienInterneValide(lien)) throw refus(500, 'piece_refusee');
  // R1 (migration 104) : les cases attendues de la facture, dans la même transaction ; l'arrivée n'échoue jamais pour cela (rattrapage par la routine de lecture).
  await assurerCasesFacture(cx, s.facture_id, 'arrivee');
  return {
    id: s.id, fiche_id: s.facture_id, texte: MESSAGES_ACHATS_COURRIER.facture_rangee, texte_court: MESSAGES_ACHATS_COURRIER.facture_rangee_court,
    lien_libelle: MESSAGES_ACHATS_COURRIER.facture_lien, lien_cible: lien, action_suivante: { nom: ACTION_LANCER_LECTURE, fiche_id: s.facture_id },
  };
}

/** Ce que Courrier reçoit d'Achats (seule forme acceptée par la suite : un lien non interne est refusé, critère 4.14). */
export function reponseAchatsValide(r) {
  if (!r || typeof r !== 'object') return false;
  if (typeof r.texte !== 'string' || !r.texte || typeof r.texte_court !== 'string' || !r.texte_court) return false;
  if ((r.lien_libelle ?? null) === null) return (r.lien_cible ?? null) === null;
  return typeof r.lien_libelle === 'string' && lienInterneValide(r.lien_cible);
}
