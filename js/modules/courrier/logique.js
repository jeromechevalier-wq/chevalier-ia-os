// Module « Courrier » (V1, PR 8, 03/12/2026) : la LOGIQUE PURE de l'écran (sans DOM, sans réseau), testée par tests/courrier-ecran-logique.test.js.
// Elle met en forme ce que disent les VUES de la base (`v_courrier`…), choisit les textes de la spec §9 (tous écrits ICI, une seule fois), trie, filtre et fabrique le navigateur « N sur M ».
// Aucun calcul métier : l'état d'une pièce, sa proposition et son rangement sont ceux que la base et Achats rendent ; l'écran ne fait que les lire.
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { tailleLisible, typeLisible, preparerMessage } from '../achatscommun/courriel-commun.js';
import { texteNonGardee } from '../achatscommun/pieces-refusees.js';

export const ROUTE_LISTE = 'courrier/liste';
export const ROUTE_TRI = 'courrier/tri';
/** Clé du compteur jaune du menu (js/os/registre.js, `compteurMenu`) : les PIÈCES à valider (une pièce rangée en échec y reste, D10). */
export const CLE_COMPTEUR_COURRIER = 'courrier.pieces-a-valider';
/** Au plus 2 000 caractères du corps (D28) : le serveur les coupe déjà, l'écran ne montre jamais davantage. */
export const LONGUEUR_CORPS = 2000;
/** Le nom de la boîte de stockage des pièces (route des fichiers, dossier `courrier`). */
export const DOSSIER_PIECES = 'courrier';

/** Les textes de la spec §9 et du dessin (au « tu », sans prénom, sans vouvoiement). Les apostrophes sont typographiques, comme dans le reste de l'application. */
export const TEXTES = Object.freeze({
  titre: 'Courrier de l’assistant',
  menu: 'Courrier',
  astuceTitre: 'Astuce pour tes scans',
  astuce: 'Écris FACTURE, BL ou un autre mot au début de l’objet : une règle réglée dans les Réglages classera la pièce toute seule à son arrivée.',
  recherche: 'Chercher un expéditeur, un objet ou une pièce',
  aValider: 'À valider',
  ranges: 'Rangés',
  tous: 'Tous',
  pastilles: 'Filtrer par état',
  colonnes: Object.freeze({ recu: 'Reçu', expediteur: 'Expéditeur · objet', piece: 'Pièce jointe', proposition: 'Proposition', etat: 'État' }),
  classeAuto: 'classé automatiquement',
  expediteurInconnu: 'expéditeur pas encore autorisé',
  pasDeProposition: 'Pas de proposition',
  pasDeProposition2: 'Aucune règle ne correspond à l’objet',
  sansObjet: '(sans objet)',
  expediteurNonVerifie: 'Expéditeur non vérifié',
  nonEnregistree: 'non enregistrée',
  corpsCoupe: 'Texte coupé : l’e-mail complet est dans la boîte.',
  toutAfficher: 'Tout afficher',
  reduire: 'Réduire',
  voirPiece: 'Afficher cette pièce',
  apercuChargement: 'Chargement de la pièce…',
  apercuImageIllisible: 'L’image n’a pas pu être lue : elle est abîmée, introuvable, ou le lien a expiré.',
  apercuFormatImage: 'Ce format d’image ne s’affiche pas ici.',
  apercuSansLecture: 'Ce fichier ne s’affiche pas ici et ne s’ouvre pas.',
  apercuIntrouvable: 'La pièce n’est pas disponible.',
  apercuType: (type) => `Ce type de fichier${type ? ` (${type})` : ''} ne s’affiche pas ici.`,
  ouvrirImage: 'Ouvrir l’image dans un nouvel onglet',
  telecharger: 'Télécharger la pièce',
  rienAValider: 'Aucun courrier à valider',
  aucunePiece: 'Aucune pièce jointe reçue pour l’instant.',
  rechercheVide: 'Aucune pièce ne correspond à ta recherche.',
  aucuneRangee: 'Aucune pièce rangée pour l’instant.', // hors §9 (pastille « Rangés » vide alors qu'il reste des pièces à valider)
  boitesIllisibles: 'L’état de la boîte n’a pas pu être lu pour l’instant.', // hors §9
  listeIncomplete: 'Liste incomplète : seules les pièces les plus récentes sont affichées. Affine avec la recherche.', // hors §9
  erreurChargement: 'Impossible de charger le courrier.',
  chargement: 'Chargement…',
  reessayer: 'Réessayer',
  lecteurTitre: 'L’e-mail',
  de: 'De :',
  a: 'À :',
  recule: 'Reçu le :',
  objet: 'Objet :',
  pieceJointe: 'Pièce jointe',
  piecesJointes: 'Pièces jointes',
  detail: 'Détail',
  etatAValider: 'À valider',
  retour: 'Retour à la liste',
  validationImpossible: (raison) => `Impossible de valider pour l’instant : ${raison}. Réessaie.`,
  etiquetteInactive: 'Cette étiquette n’est plus active : choisis-en une autre.',
  dejaTriee: 'Cette pièce vient d’être triée par quelqu’un d’autre : recharge-la pour voir son état.',
  corrigerAchatsFacture: 'Déjà rangée dans Achats : toute correction se fait dans Factures.',
  corrigerAchatsBl: 'Déjà rangée dans les BL : si c’est une facture, ajoute-la avec + Facture.',
  rangementEchec: (raison, etiquette = 'facture') => `${etiquette === 'bl' ? 'Rangement comme BL' : 'Rangement dans Factures'} en échec : ${raison}`,
  boiteNonLue: (adresse, depuis) => `La boîte ${adresse} n’a pas pu être lue depuis ${depuis}. Les nouveaux e-mails arriveront dès que la lecture reprendra.`,
  boiteNonLueSansAdresse: (depuis) => `La boîte n’a pas pu être lue depuis ${depuis}. Les nouveaux e-mails arriveront dès que la lecture reprendra.`,
});

const texteOuNull = (t) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s || null; };
const nombre = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : Number.isFinite(Number(n)) && n !== null && n !== '' ? Number(n) : null);
const MOIS_LONG = 'Europe/Paris';

// ------------------------------------------------------------------------------------------------ dates (heure de Paris)
const partiesParis = (iso) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: MOIS_LONG, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { an: p.year, mois: p.month, jour: p.day, heure: p.hour, minute: p.minute };
};
/** « 01/12 » (jour et mois, heure de Paris) ; null si la date est illisible. */
export const dateCourte = (iso) => { const p = partiesParis(iso); return p ? `${p.jour}/${p.mois}` : null; };
/** « 09:12 » ; null si la date est illisible. */
export const heureCourte = (iso) => { const p = partiesParis(iso); return p ? `${p.heure}:${p.minute}` : null; };
/** « 01/12/2026 à 09:12 » ; null si la date est illisible. */
export const dateLongue = (iso) => { const p = partiesParis(iso); return p ? `${p.jour}/${p.mois}/${p.an} à ${p.heure}:${p.minute}` : null; };
/** « 10 h 15 » ; la date s'ajoute (« le 30/11 à 10 h 15 ») quand la panne dure depuis plus d'un jour (spec §5.1, v9-D6). */
export function depuisTexte(iso, maintenant = new Date()) {
  const p = partiesParis(iso);
  if (!p) return null;
  const heure = `${Number(p.heure)} h ${p.minute}`;
  const age = maintenant.getTime() - new Date(iso).getTime();
  return age > 24 * 3600 * 1000 ? `le ${p.jour}/${p.mois} à ${heure}` : heure;
}

// ------------------------------------------------------------------------------------------------ expéditeur
/** L'adresse e-mail d'un en-tête « Nom <adresse> » ou « adresse » ; null s'il n'y en a pas. */
export function adresseDe(brut) {
  const s = String(brut ?? '');
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/) ?? s.match(/([^\s<>"',;]+@[^\s<>"',;]+)/);
  return m ? m[1] : null;
}
/** L'adresse raccourcie quand elle est longue : « promo@… » (spec §2.6, dessin v7-1). */
export function adresseRaccourcie(adresse, longueurMax = 24) {
  const a = texteOuNull(adresse);
  if (!a) return null;
  if (a.length <= longueurMax || !a.includes('@')) return a;
  return `${a.slice(0, a.indexOf('@'))}@…`;
}
/** Le nom montré dans la liste : le nom d'affichage, sinon l'adresse raccourcie ; null si rien n'est connu. */
export const nomExpediteur = (ligne) => texteOuNull(ligne.expediteur_nom) ?? adresseRaccourcie(adresseDe(ligne.expediteur_brut) ?? ligne.expediteur_brut);
/** La ligne « De : » du lecteur : l'ADRESSE de l'en-tête From (dessin v7-3 ; le nom d'affichage est dans la liste), telle quelle, jamais un lien ; l'en-tête entier si on n'y trouve pas d'adresse. */
export const deLecteur = (ligne) => adresseDe(ligne.expediteur_brut) ?? texteOuNull(ligne.expediteur_brut);

// ------------------------------------------------------------------------------------------------ pièce jointe
/** Le texte d'une pièce NON GARDÉE (null pour une pièce gardée) : écrit dans achatscommun/pieces-refusees.js, le même pour l'assistant (T58). */
export { texteNonGardee };
/** « PDF · 84 Ko » (le type puis la taille, séparés par un point médian) ; vide si rien n'est connu. */
export function typeEtTaille(ligne) {
  const type = ligne.nom_fichier || ligne.type_mime ? typeLisible(ligne.type_mime, ligne.nom_fichier) : '';
  const taille = tailleLisible(nombre(ligne.taille_octets));
  return [type, taille].filter(Boolean).join(' · ');
}
const TYPES_EN_ONGLET = /^(application\/pdf|image\/(png|jpeg|webp|gif|tiff|heic))$/;
/** Comment s'ouvre une pièce gardée : « onglet » (PDF et image), « telechargement » (XML et le reste), null (non gardée : pas de lien). L'e-mail brut (.eml) n'est jamais proposé. */
export function modeOuverture(ligne) {
  if (ligne.raison_non_gardee || !ligne.fichier_path) return null;
  const nom = String(ligne.nom_fichier ?? '').toLowerCase();
  const type = String(ligne.type_mime ?? '').toLowerCase();
  if (nom.endsWith('.eml') || type === 'message/rfc822') return null;
  if (TYPES_EN_ONGLET.test(type) || (!type && /\.(pdf|png|jpe?g|webp|gif|tiff?|heic)$/.test(nom))) return 'onglet'; // même liste que TYPES_EN_LIGNE de la porte ; le reste (SVG, XML…) se télécharge
  return 'telechargement';
}
const IMAGES_AFFICHABLES = /^image\/(png|jpeg|webp|gif)$/;
/**
 * Ce que montre la zone « pièce jointe » sous les deux cadres : { genre: 'pdf' | 'image' } ou { genre: 'message', texte, libelleOuvrir? } ; null quand l'e-mail n'a pas de pièce.
 * Même prudence que `modeOuverture` : seuls les types servis en ligne par la porte sont lus dans la page.
 */
export function apercuPiece(ligne) {
  const nonGardee = texteNonGardee(ligne);
  if (nonGardee) return { genre: 'message', texte: nonGardee };
  if (!ligne.fichier_path) return null;
  const mode = modeOuverture(ligne);
  if (!mode) return { genre: 'message', texte: TEXTES.apercuSansLecture };
  if (cheminPiece(ligne.fichier_path) === null) return { genre: 'message', texte: TEXTES.apercuIntrouvable };
  const nom = String(ligne.nom_fichier ?? '').toLowerCase();
  const type = String(ligne.type_mime ?? '').toLowerCase();
  if (mode === 'onglet') {
    if (type === 'application/pdf' || (!type && nom.endsWith('.pdf'))) return { genre: 'pdf' };
    if (IMAGES_AFFICHABLES.test(type) || (!type && /\.(png|jpe?g|webp|gif)$/.test(nom))) return { genre: 'image' };
    return { genre: 'message', texte: TEXTES.apercuFormatImage, libelleOuvrir: TEXTES.ouvrirImage };
  }
  return { genre: 'message', texte: TEXTES.apercuType(typeLisible(ligne.type_mime, ligne.nom_fichier)), libelleOuvrir: TEXTES.telecharger };
}
/** Le chemin d'une pièce DANS le dossier `courrier` (le chemin enregistré commence par « courrier/ » : spec §2.9, CHEMIN_COURRIER). */
export function cheminPiece(fichierPath) {
  const p = String(fichierPath ?? '');
  if (!p || p.split('/').some((s) => s === '..' || s === '')) return null;
  return p.startsWith(`${DOSSIER_PIECES}/`) ? p.slice(DOSSIER_PIECES.length + 1) : null; // hors du dossier de Courrier : jamais de lien
}

// ------------------------------------------------------------------------------------------------ étiquettes
/** Les étiquettes de la base (v_courrier_etiquettes : code, nom_affiche, module_cible, rang), de leur ordre de menu ; entrées sans code écartées. */
export function etiquettesDeLaBase(lignes) {
  return (Array.isArray(lignes) ? lignes : [])
    .filter((e) => e && typeof e.code === 'string' && e.code.trim())
    .map((e) => ({ code: e.code, libelle: texteOuNull(e.nom_affiche) ?? e.code, module: texteOuNull(e.module_cible), rang: nombre(e.rang) ?? 0 }))
    .sort((a, b) => a.rang - b.rang);
}
/**
 * Les étiquettes ACTIVES de l'espace : celles dont le module cible est allumé (lien étiquette → modules LU dans le registre : `carte`, jamais écrit en dur ici).
 * `modulesActifs` inconnu (null) : seules celles qui restent dans Courrier (sans module à allumer ailleurs) sont actives.
 */
export function etiquettesActives(etiquettes, modulesActifs, carte) {
  const actifs = Array.isArray(modulesActifs) ? modulesActifs : null;
  return etiquettes.filter((e) => {
    const requis = carte?.[e.module];
    if (!Array.isArray(requis) || requis.length === 0) return e.module === 'courrier';
    return actifs ? requis.every((m) => actifs.includes(m)) : false;
  });
}
/** « Corriger » d'une pièce non gardée : seulement les étiquettes qui ne partent pas vers un autre module (D90). */
export const etiquettesPourPiece = (actives, ligne) => (ligne.raison_non_gardee ? actives.filter((e) => e.module === 'courrier') : actives);
const libelleDe = (etiquettes, code) => etiquettes.find((e) => e.code === code)?.libelle ?? null;

// ------------------------------------------------------------------------------------------------ une pièce (une ligne de la liste)
/** La « personne » des tris faits par une règle, sans clic (classement automatique). */
export const ROBOT_COURRIER = 'robot:courrier';
/** Une pièce déjà rangée dans Achats (rangement réussi) : « Corriger » est grisé, avec sa bulle (D33). */
const RANGE_DANS_ACHATS = (ligne) => ligne.rangement_cible_module === 'achats';

/**
 * Une ligne de v_courrier mise en forme pour l'écran. `etiquettes` : celles de la base (toutes, actives ou non : le libellé d'une pièce déjà rangée reste lisible).
 * « À valider » = aucun tri, OU un tri dont le rangement a échoué (D10) ; sinon la pièce est rangée.
 */
export function pieceDeLigne(ligne, etiquettes = []) {
  const erreur = texteOuNull(ligne.rangement_erreur);
  const aucunTri = !ligne.tri_id && !ligne.tri_etiquette;
  const aValider = aucunTri || Boolean(erreur) || ligne.a_valider === true;
  const gardee = !ligne.raison_non_gardee;
  const proposeeCode = texteOuNull(ligne.proposition);
  const propose = proposeeCode && !(!gardee && etiquettes.find((e) => e.code === proposeeCode)?.module !== 'courrier') ? proposeeCode : null; // Facture / BL sur une pièce non gardée : « Pas de proposition »
  const rangementModule = texteOuNull(ligne.rangement_cible_module);
  let etatTexte = TEXTES.etatAValider;
  if (!aValider) {
    etatTexte = texteOuNull(ligne.rangement_texte_court) ?? (libelleDe(etiquettes, ligne.tri_etiquette) ? `Rangé dans ${libelleDe(etiquettes, ligne.tri_etiquette)}` : 'Rangé');
  }
  return Object.freeze({
    id: String(ligne.piece_id),
    courrielId: ligne.courriel_id ?? null,
    boiteId: ligne.boite_id ?? null,
    rang: nombre(ligne.rang) ?? 0,
    recuLe: ligne.recu_le ?? null,
    jour: dateCourte(ligne.recu_le),
    heure: heureCourte(ligne.recu_le),
    expediteur: nomExpediteur(ligne),
    objet: texteOuNull(ligne.objet),
    nomFichier: texteOuNull(ligne.nom_fichier),
    gardee,
    texteNonGardee: texteNonGardee(ligne),
    typeTaille: typeEtTaille(ligne),
    aValider,
    etatTexte,
    automatique: !aValider && ligne.tri_par === ROBOT_COURRIER,
    expediteurInconnu: aucunTri && ligne.expediteur_inconnu === true,
    triId: ligne.tri_id ?? null,
    triEtiquette: texteOuNull(ligne.tri_etiquette),
    triMotif: texteOuNull(ligne.tri_motif),
    motifPossible: ligne.motif_possible === true, // la base sait garder un motif (migration 188) : posé par la lecture d'une pièce ouverte
    propositionCode: propose,
    propositionLibelle: propose ? (libelleDe(etiquettes, propose) ?? propose) : null,
    regleNumero: propose ? nombre(ligne.proposition_regle_numero) : null,
    rangementModule,
    rangementTexte: texteOuNull(ligne.rangement_texte),
    rangementLienLibelle: texteOuNull(ligne.rangement_lien_libelle),
    rangementLienCible: texteOuNull(ligne.rangement_lien_cible),
    rangementErreur: erreur,
    rangeeDansAchats: !aValider && RANGE_DANS_ACHATS(ligne),
    ligne,
  });
}

/** Le texte de la bulle de « Corriger » grisé : facture ou BL (jamais pour Sans suite ni pour un rangement en échec) ; null = « Corriger » reste actif. */
export function texteCorrigerBloque(piece) {
  if (!piece?.rangeeDansAchats) return null;
  return piece.triEtiquette === 'bl' ? TEXTES.corrigerAchatsBl : TEXTES.corrigerAchatsFacture;
}

/** Une route interne de l'application (« achatsfactures/examiner/<id> ») : jamais une adresse web, un « javascript: » ni un « // » (spec §2.9 point 3, critère 4.14). */
export function routeInterne(cible) {
  const s = String(cible ?? '').trim().replace(/^#?\/?/, '');
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('/') || s.includes('..') || s.includes('\\') || /\s/.test(s)) return null;
  return /^[a-z][a-z0-9_-]*(\/[A-Za-z0-9._~%-]+)+$/.test(s) ? s : null;
}
/** Le lien « Voir la facture → » rendu par Achats, sans sa flèche (le gabarit l'ajoute lui-même) et seulement vers une route interne ; null sinon (BL : jamais de lien vide). */
export function lienDeRangement(libelle, cible) {
  const route = routeInterne(cible);
  const texte = texteOuNull(String(libelle ?? '').replace(/\s*→\s*$/, ''));
  return route && texte ? { libelle: texte, route, href: `#/${route}` } : null;
}
/** Ce que le gabarit reçoit pour une pièce déjà rangée : { etiquette, texte, lien, bloquerCorriger } ; null si la pièce est à valider. */
export function rangementDePiece(piece) {
  if (!piece || (piece.aValider && !piece.rangementErreur) || !piece.triEtiquette) return null;
  if (piece.rangementErreur) return { etiquette: piece.triEtiquette, texte: '', lien: null, echec: true };
  const texte = piece.rangementTexte ?? piece.etatTexte;
  return { etiquette: piece.triEtiquette, texte, lien: lienDeRangement(piece.rangementLienLibelle, piece.rangementLienCible), bloquerCorriger: texteCorrigerBloque(piece) };
}
/**
 * Ce que rend le serveur après « Valider » (courrier_trier) ou « Réessayer » : { texte, lien, bloquerCorriger }, ou lève une erreur dont le message est celui de §9.
 * `reponse.rangement` : absent (étiquette de Courrier : « Rangé dans Sans suite ») ; { ok: true, texte, lien_libelle, lien_cible, … } (Achats) ; { ok: false, erreur } (rangement en échec).
 */
export function resultatDeReponse(reponse, { etiquette, libelleEtiquette }) {
  const r = reponse?.rangement;
  if (!r) return { texte: `Rangé dans ${libelleEtiquette ?? etiquette}`, lien: null, bloquerCorriger: null };
  if (r.ok === false) throw Object.assign(new Error(TEXTES.rangementEchec(texteOuNull(r.erreur) ?? 'réessaie dans un instant', etiquette)), { rangementEchoue: true, raison: texteOuNull(r.erreur) });
  const texte = texteOuNull(r.texte) ?? `Rangé dans ${libelleEtiquette ?? etiquette}`;
  return { texte, lien: lienDeRangement(r.lien_libelle, r.lien_cible), bloquerCorriger: etiquette === 'bl' ? TEXTES.corrigerAchatsBl : TEXTES.corrigerAchatsFacture };
}
/**
 * La seconde action de lecture (critère 8.26) : seulement si Achats en a rendu une (`action_suivante`), pour UN rangement réussi ; l'écran ne connaît ni « Facture » ni le nom de l'action.
 * Forme acceptée : { action, corps? } ; l'identifiant de la fiche rendue (`fiche_id`) est ajouté au corps. Rend { nom, corps } ou null.
 */
export function actionSuivante(reponse) {
  const r = reponse?.rangement;
  const s = r && r.ok !== false ? r.action_suivante : null;
  if (!s || typeof s !== 'object') return null;
  const nom = typeof s.action === 'string' ? s.action : typeof s.nom === 'string' ? s.nom : null;
  if (!nom || !/^[a-z][a-z0-9_]{1,59}$/.test(nom)) return null;
  const corps = s.corps && typeof s.corps === 'object' && !Array.isArray(s.corps) ? { ...s.corps } : {};
  if (corps.fiche_id === undefined && r.fiche_id) corps.fiche_id = r.fiche_id;
  return { nom, corps };
}
/**
 * Le message d'une erreur de « Valider » : la phrase écrite par la porte (refus 4xx : étiquette devenue inactive, pièce triée par quelqu'un d'autre…) est montrée telle quelle ;
 * toute autre erreur devient « Impossible de valider pour l'instant : <raison>. Réessaie. » (§9).
 */
export function messageValidation(e) {
  const serveur = texteOuNull(e?.messageServeur);
  if (serveur) return serveur;
  const m = texteOuNull(e?.message);
  if (!m) return TEXTES.validationImpossible('réessaie dans un instant');
  if (e?.rangementEchoue || /^Impossible de valider/.test(m)) return m;
  // action() relance un refus 4xx de la porte avec SA phrase comme message (le message de la porte est écrit côté serveur) : on la montre telle quelle.
  if (e?.code === 'refus' && Number(e?.statut) >= 400 && Number(e?.statut) < 500 && e?.codeServeur) return m;
  return TEXTES.validationImpossible(m.replace(/[.\s]+$/, '').replace(/^./, (c) => c.toLowerCase()));
}

// ------------------------------------------------------------------------------------------------ liste : état, recherche, tri
/** Vrai pour une pièce à valider (aucun tri, ou rangement en échec). */
export const estAValider = (p) => p.aValider;
/** Les compteurs en PIÈCES, d'après les lignes lues (menu et sous-titre viennent de v_courrier_compteurs ; ceux-ci servent aux pastilles quand la liste est déjà là). */
export function compter(pieces) {
  const aValider = pieces.filter(estAValider).length;
  return { aValider, ranges: pieces.length - aValider, tous: pieces.length };
}
const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** La loupe : expéditeur, objet et nom de pièce (jamais l'adresse de réception, D8 de §18). */
export function correspond(piece, recherche) {
  const adresse = adresseDe(piece.ligne.expediteur_brut) ?? '';
  return [piece.expediteur, exact(adresse), piece.objet, piece.nomFichier].some((t) => correspondSaisie(recherche, [t], { phrase: true }));
}
export const PASTILLES = Object.freeze(['a_valider', 'ranges', 'tous']);
export function filtrer(pieces, { recherche = '', pastille = 'a_valider' } = {}) {
  return pieces.filter((p) => (pastille === 'tous' || (pastille === 'a_valider' ? p.aValider : !p.aValider)) && correspond(p, recherche));
}
export const COLONNES = Object.freeze(['recu', 'expediteur', 'piece', 'proposition', 'etat']);
export const TRI_DEFAUT = Object.freeze({ col: 'recu', asc: false });
const cleDe = (p, col) => {
  if (col === 'recu') return p.recuLe ? new Date(p.recuLe).getTime() : 0;
  if (col === 'expediteur') return sansAccents(p.expediteur ?? '');
  if (col === 'piece') return sansAccents(p.nomFichier ?? p.texteNonGardee ?? '');
  if (col === 'proposition') return sansAccents(p.propositionLibelle ?? '');
  return sansAccents(p.etatTexte);
};
/** Trie une copie de la liste ; départage toujours par réception (le plus récent d'abord), rang de la pièce, identifiant : le tri est stable et la même liste donne le même ordre. */
export function trier(pieces, tri = TRI_DEFAUT) {
  const col = COLONNES.includes(tri?.col) ? tri.col : TRI_DEFAUT.col;
  const sens = tri?.asc === false ? -1 : 1;
  const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'fr'));
  return [...pieces].sort((a, b) => {
    const c = cmp(cleDe(a, col), cleDe(b, col)) * sens;
    if (c) return c;
    const r = cleDe(b, 'recu') - cleDe(a, 'recu');
    return r || a.rang - b.rang || a.id.localeCompare(b.id);
  });
}
/** Après un clic sur l'en-tête d'une colonne : la même colonne inverse le sens ; une autre colonne repart du sens naturel (« Reçu » : le plus récent d'abord). */
export function triApresClic(tri, col) {
  if (!COLONNES.includes(col)) return tri;
  if (tri?.col === col) return { col, asc: !tri.asc };
  return { col, asc: col !== 'recu' };
}
/** Le sous-titre : « 7 pièces à valider · 23 pièces » (singulier à 1). */
export function sousTitre({ aValider, tous }) {
  const p = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
  return `${p(aValider, 'pièce à valider', 'pièces à valider')} · ${p(tous, 'pièce', 'pièces')}`;
}
/** Le cas vide d'un filtre : « Aucun courrier à valider » (À valider), « Aucune pièce jointe reçue pour l'instant. » (rien du tout), « Aucune pièce ne correspond à ta recherche. » */
export function texteListeVide({ recherche, pastille, total }) {
  if (String(recherche ?? '').trim()) return TEXTES.rechercheVide;
  if (total === 0) return TEXTES.aucunePiece;
  if (pastille === 'ranges') return TEXTES.aucuneRangee;
  return pastille === 'a_valider' ? TEXTES.rienAValider : TEXTES.aucunePiece;
}

// ------------------------------------------------------------------------------------------------ navigateur « N sur M »
/**
 * Le navigateur ne parcourt que les pièces À VALIDER, dans l'ordre et avec la loupe de la liste (D10 révisé). `courante` : l'identifiant de la pièce ouverte.
 * Rend { ids, position, total } ; null pour une pièce déjà rangée (aucun navigateur) ou introuvable.
 */
export function navigationCourrier(pieces, courante, { recherche = '', tri = TRI_DEFAUT } = {}) {
  const piece = pieces.find((p) => p.id === courante);
  if (!piece || !piece.aValider) return null;
  let ids = trier(filtrer(pieces, { recherche, pastille: 'a_valider' }), tri).map((p) => p.id);
  if (!ids.includes(courante)) ids = trier(filtrer(pieces, { recherche: '', pastille: 'a_valider' }), tri).map((p) => p.id); // la loupe de la liste exclut cette pièce : la liste entière des pièces à valider
  const i = ids.indexOf(courante);
  return i < 0 ? null : { ids, position: i + 1, total: ids.length };
}
/**
 * Après un « Valider » : la pièce sort du compte (M baisse). `position` reste celle qu'elle avait, au plus M ; les flèches suivent ce qui reste réellement avant et après.
 * Une pièce déjà sortie du compte (second « Valider » après « Corriger ») ne change rien.
 * Rend { position, total, precedentId, suivantId } ou null quand il ne reste plus aucune pièce à valider.
 */
export function navigationApresTri(nav, courante) {
  const i = nav.ids.indexOf(courante);
  if (i < 0) return nav;
  const reste = nav.ids.filter((id) => id !== courante);
  if (!reste.length) return null;
  return { position: Math.min(i + 1, reste.length), total: reste.length, precedentId: i >= 1 ? reste[i - 1] : null, suivantId: i < reste.length ? reste[i] : null, ids: reste };
}

// ------------------------------------------------------------------------------------------------ bandeau « boîte non lue »
/**
 * Le bandeau (dessin 8) : une entrée par boîte dont `bandeau` est vrai (lecture de v_courrier_bandeau, calculée dans la base). `maintenant` sert à ajouter la date après un jour.
 * Rend [{ boite, texte, depuis, derniereReussie, raison }] ; vide quand tout va bien.
 */
export function bandeauxBoites(lignes, maintenant = new Date()) {
  return (Array.isArray(lignes) ? lignes : []).filter((l) => l && l.bandeau === true).map((l) => {
    const depuis = depuisTexte(l.depuis, maintenant);
    const adresse = texteOuNull(l.adresse);
    const texte = depuis ? (adresse ? TEXTES.boiteNonLue(adresse, depuis) : TEXTES.boiteNonLueSansAdresse(depuis)) : (adresse ? `La boîte ${adresse} n’a pas pu être lue. Les nouveaux e-mails arriveront dès que la lecture reprendra.` : 'La boîte n’a pas pu être lue. Les nouveaux e-mails arriveront dès que la lecture reprendra.');
    return { boite: l.boite_id ?? null, adresse, texte, depuis, derniereReussie: l.derniere_reussie_le ? dateLongue(l.derniere_reussie_le) : null, raison: texteOuNull(l.derniere_raison), robotArrete: l.robot_arrete === true && l.six_ratees !== true };
  });
}

// ------------------------------------------------------------------------------------------------ lecteur d'e-mail
/** Le corps montré : au plus 2 000 caractères, en texte ; `coupe` = l'e-mail était plus long (drapeau du serveur ou coupé ici). */
export function corpsAffiche(ligne) {
  const brut = typeof ligne.corps_texte === 'string' ? ligne.corps_texte : '';
  const coupeIci = brut.length > LONGUEUR_CORPS;
  const texte = preparerMessage(coupeIci ? brut.slice(0, LONGUEUR_CORPS) : brut);
  return { texte, coupe: ligne.corps_coupe === true || coupeIci };
}
/** « (pièce 2 sur 2 de cet e-mail) » quand l'e-mail a plusieurs pièces ; vide sinon. `soeurs` : toutes les pièces du même e-mail. */
export function mentionPiece(piece, soeurs) {
  const liste = (soeurs ?? []).filter((p) => p.courrielId && p.courrielId === piece.courrielId).sort((a, b) => a.rang - b.rang || a.id.localeCompare(b.id));
  if (liste.length < 2) return '';
  const n = liste.findIndex((p) => p.id === piece.id) + 1;
  return n > 0 ? `(pièce ${n} sur ${liste.length} de cet e-mail)` : '';
}

// ------------------------------------------------------------------------------------------------ zone « Détail » (④)
/** Une règle dite en français, avec les mots des Réglages > Courrier (« Si l’objet commence par »). SEULE mise en mots d'une règle : à réutiliser, jamais à recopier. */
export const regleEnMots = (debutObjet) => `l’objet commence par « ${String(debutObjet).replace(/\s+/g, ' ').trim()} »`;
/**
 * La règle d'une proposition : { mots } quand son texte est connu, sinon { manque } (la raison, pour le ⓘ), avec { texte } quand on sait qu'elle a été retirée. `regles` : les règles ACTIVES (v_courrier_regles_etat), null si la lecture a échoué.
 * Un numéro n'est jamais réutilisé et une règle ne change jamais (on la retire, puis on en ajoute une) : le numéro désigne donc toujours le bon texte.
 */
export function regleDeProposition(numero, regles) {
  if (numero === null || numero === undefined) return { manque: 'La règle de cette proposition n’est pas connue.' };
  if (!Array.isArray(regles)) return { manque: 'Les règles n’ont pas pu être lues : recharge la page.' };
  const r = regles.find((x) => Number(x?.numero) === numero);
  // Absente des règles actives : elle a été retirée (le numéro n'est jamais réutilisé). La seule vue lisible ne donne plus son texte.
  if (!r) return { texte: 'Règle retirée depuis', manque: 'Elle n’est plus dans les règles actives (Réglages > Courrier) : son texte n’est plus affiché.' };
  return String(r.debut_objet ?? '').trim() ? { mots: regleEnMots(r.debut_objet) } : { manque: 'Le texte de cette règle n’a pas été lu.' };
}

/** Le motif facultatif du « Sans suite » : ses textes et sa longueur (la porte et la base ont la même borne). */
export const MOTIF_MAX = 500;
export const TEXTES_MOTIF = Object.freeze({ libelle: 'Pourquoi ?', precision: '(facultatif)', compteur: (n, max) => `${n} sur ${max}` });
/** La phrase tapée, prête pour la porte : tout blanc (saut de ligne, tabulation) devient un espace ; vide = null (pas de motif). */
export const motifAEnvoyer = (saisie) => String(saisie ?? '').replace(/\s+/g, ' ').trim() || null;

/** L'historique du tri et la règle appliquée (absent du dessin, gardé, écart V5) : des lignes de texte ; jamais le corps de l'e-mail. */
export function lignesDetail(piece, etiquettes = [], regles = null) {
  const l = piece.ligne;
  const lignes = [];
  if (piece.regleNumero !== null) {
    const regle = regleDeProposition(piece.regleNumero, regles);
    lignes.push(regle.mots ? `Règle appliquée : ${regle.mots}` : { avant: 'Règle appliquée : ', manque: regle.manque, texte: regle.texte });
  }
  else if (l.proposition) lignes.push('Proposition donnée sans règle.');
  else lignes.push('Aucune règle ne correspondait : pas de proposition.');
  if (piece.triEtiquette) {
    const quand = dateLongue(l.tri_le);
    const par = texteOuNull(l.tri_par);
    const auto = par === ROBOT_COURRIER;
    const qui = auto ? `, automatiquement${piece.regleNumero !== null ? ` par la règle n° ${piece.regleNumero}` : ''}` : par ? `, par ${par}` : '';
    lignes.push(`Dernier tri : ${libelleDe(etiquettes, piece.triEtiquette) ?? piece.triEtiquette}${quand ? `, le ${quand}` : ''}${qui}`);
    if (!auto && piece.triMotif) lignes.push(`Motif : « ${piece.triMotif} »`);
    if (auto) lignes.push('Personne ne l’a jugé : il ne compte pas dans le bilan de la règle.');
    else if (l.tri_juste === true) lignes.push('Conforme à la proposition.');
    else if (l.tri_juste === false) lignes.push(`Corrigé : la proposition était ${libelleDe(etiquettes, l.tri_etiquette_proposee) ?? 'vide'}.`);
  } else {
    lignes.push('Pas encore triée.');
    if (piece.expediteurInconnu) lignes.push('Pas classée automatiquement : expéditeur pas encore autorisé. Classe à la main un de ses e-mails (autre que « Sans suite ») pour l’autoriser.');
  }
  if (piece.rangementErreur) lignes.push(TEXTES.rangementEchec(piece.rangementErreur, piece.triEtiquette));
  return lignes;
}
