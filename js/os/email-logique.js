// Brique « e-mail » du socle (gabarit « fenêtre e-mail », PR E1) : la partie PURE. Aucun import, aucun navigateur.
// Elle dit : si une adresse, un objet, un texte ou une pièce est acceptable ; pourquoi « Envoyer » est gris ; la demande qui part à la porte (`courriel_envoyer`) ;
// et la phrase à montrer pour chaque réponse ou refus du serveur. Le serveur ne rend que des codes fermés : toutes les phrases sont ici.
// L'écran est dans email-brique.js, les appels à la porte dans email-donnees.js.

// ---------------------------------------------------------------- limites (les mêmes qu'au serveur)
/** 10 adresses au plus dans « À », 10 dans « Cc » : le nombre des devis (`MAX_ADRESSES_PAR_CHAMP`), recopié ici parce que ce fichier n'importe rien ; un test compare les deux. */
export const MAX_ADRESSES = 10;
export const MAX_LONGUEUR_ADRESSE = 254;
export const MAX_OBJET = 200;
export const MAX_MESSAGE = 20000;
export const MAX_PIECES = 10;
/** 10 Mo pour toutes les pièces : le plafond déjà utilisé pour un PDF déposé. */
export const POIDS_MAX = 10 * 1024 * 1024;
export const MAX_NOM_PIECE = 100;
/** Types qu'on peut ajouter depuis l'ordinateur (liste fermée, la même qu'au serveur) : jamais d'archive, de programme ni de page web. */
export const EXTENSIONS_PERMISES = Object.freeze(['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'docx', 'csv', 'txt']);
/** Ce que le choix de fichiers du navigateur propose. */
export const ACCEPT_FICHIERS = EXTENSIONS_PERMISES.map((e) => `.${e}`).join(',');

// ---------------------------------------------------------------- phrases
export const T = Object.freeze({
  de: 'De :',
  objet: 'Objet',
  message: 'Message',
  copieAMoi: (adresse) => `M’envoyer une copie (${adresse})`,
  aideAdresse: 'Tape l’adresse du destinataire.',
  envoyer: 'Envoyer',
  copier: 'Copier',
  fermer: 'Fermer',
  ajouterFichier: '+ Ajouter un fichier',
  voir: 'voir',
  telecharger: '↓ télécharger',
  remettre: 'remettre',
  ajoutee: 'ajoutée',
  sansFichier: 'Pas de fichier pour cette facture',
  maximumPoids: '10 Mo au plus',
  chargement: 'Chargement…',
  enCours: 'Envoi en cours…',
  lecture: 'Lecture du fichier…',
  copie: 'Message copié.',
  copieImpossible: 'Le message n’a pas pu être copié. Sélectionne le texte et copie-le à la main.',
  pasBranche: 'L’envoi depuis l’appli n’est pas branché dans cet espace.',
  brancher: 'Brancher la boîte d’envoi',
  indisponible: 'Pas disponible pour l’instant.',
  reessayer: 'Réessayer',
  ajouteAdresse: 'Ajoute au moins une adresse.',
  ecrisObjet: 'Écris un objet.',
  ecrisMessage: 'Écris un message.',
  objetTropLong: `L’objet est trop long : ${MAX_OBJET} caractères au plus.`,
  messageTropLong: 'Le message est trop long : 20 000 caractères au plus.',
  adresseInvalide: (a) => `« ${a} » n’est pas une adresse e-mail valide.`,
  adresseDeja: 'Cette adresse est déjà dans la liste.',
  adresseDejaDansA: 'Cette adresse est déjà dans « À ».',
  adresseDejaEnCopie: 'Cette adresse est déjà en copie.',
  maximumAdresses: `${MAX_ADRESSES} adresses : c’est le maximum.`,
  maximumPieces: `${MAX_PIECES} pièces : c’est le maximum.`,
  typeRefuse: 'Ce type de fichier ne peut pas être joint.',
  fichierVide: 'Ce fichier est vide.',
  fichierIllisible: 'Ce fichier n’a pas pu être lu. Choisis-le à nouveau.',
  gardes: 'Adresses, objet, texte et pièces sont gardés.',
  renvoyer: 'Renvoyer',
  nePasRenvoyer: 'Ne pas renvoyer',
  confirmerRenvoiTitre: 'Renvoyer l’e-mail ?',
  confirmerRenvoi: 'On ne sait pas si le premier e-mail est parti. Si tu as reçu la copie dans ta boîte, il est parti : ne le renvoie pas.',
  garder: 'Garder',
  nonMerci: 'Non merci',
  contactGarde: (adresse) => `✓ ${adresse} est dans les contacts.`,
  contactRefuse: 'Le contact n’a pas pu être gardé. Réessaie.',
});

// ---------------------------------------------------------------- adresses
// La règle de la base (`est_email`, ASCII, sans tenir compte des majuscules) et 254 caractères au plus : la règle unique de l'écran et du serveur (un test les compare en E3).
const FORME_ADRESSE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
export const adresseValide = (a) => typeof a === 'string' && a.length <= MAX_LONGUEUR_ADRESSE && FORME_ADRESSE.test(a);
const pareil = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * Pourquoi une adresse ne peut pas entrer dans « À » (`cle` = 'destinataires') ou « Cc » ('copie') ; null si elle peut.
 * `courante` : la liste du champ ; `autre` : celle de l'autre champ. C'est la fonction `refus` attendue par la saisie d'adresses.
 */
export function refusAdresse(cle, adresse, courante = [], autre = []) {
  if (courante.length >= MAX_ADRESSES) return T.maximumAdresses;
  if (!adresseValide(adresse)) return T.adresseInvalide(String(adresse).slice(0, 80));
  if (courante.some((x) => pareil(x, adresse))) return T.adresseDeja;
  if (autre.some((x) => pareil(x, adresse))) return cle === 'copie' ? T.adresseDejaDansA : T.adresseDejaEnCopie;
  return null;
}

// ---------------------------------------------------------------- objet, message
/**
 * Ce qu'un objet ne contient jamais : un caractère de contrôle (retour à la ligne, tabulation…) ni un séparateur de ligne Unicode. LA règle, écrite une seule fois :
 * l'écran retire ces caractères, le serveur refuse l'objet qui en garde un (ce fichier est copié dans functions/partage/ par scripts/preparer-fonctions.js).
 */
export const CONTROLE_OBJET = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** L'objet tient sur une ligne : un retour à la ligne collé devient un espace, les autres caractères refusés sont retirés. */
export const objetSurUneLigne = (texte) => String(texte ?? '').replace(/[\r\n\t\u2028\u2029]+/g, ' ').replace(new RegExp(CONTROLE_OBJET, 'g'), '');
const vide = (t) => !/\S/.test(String(t ?? ''));

// ---------------------------------------------------------------- pièces
/** L'extension d'un nom de fichier, en minuscules ; '' s'il n'y en a pas. */
export function extension(nom) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(nom ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}

/** Le nom d'une pièce ajoutée, nettoyé : pas de chemin, pas de caractère de contrôle, 100 caractères au plus (l'extension est gardée). '' = nom illisible. */
export function nomPropre(nom) {
    let n = String(nom ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"<>|:*?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || /^\.+$/.test(n)) return '';
  if (n.length > MAX_NOM_PIECE) {
    const ext = extension(n);
    n = ext ? `${n.slice(0, MAX_NOM_PIECE - ext.length - 1).trim()}.${ext}` : n.slice(0, MAX_NOM_PIECE);
  }
  return n;
}

/** Pourquoi un fichier de l'ordinateur ne peut pas être joint ({ nom, taille } en octets) ; null s'il peut. Le poids total et le nombre se jugent sur l'ensemble (bilanPieces). */
export function refusFichier(fichier) {
  const nom = nomPropre(fichier?.nom);
  if (!nom || !(Number(fichier?.taille) > 0)) return T.fichierVide;
  if (!EXTENSIONS_PERMISES.includes(extension(nom))) return T.typeRefuse;
  return null;
}

const virgule = (n) => String(n).replace('.', ',');
/** « 410 Ko », « 1,2 Mo » (virgule française). Sous 1 Ko : « 1 Ko ». Taille inconnue : '' (jamais un chiffre inventé). */
export function tailleLisible(octets) {
  const o = octets === null || octets === undefined || octets === '' ? NaN : Number(octets);
  if (!Number.isFinite(o) || o < 0) return '';
  if (o < 1024 * 1024) return `${Math.max(1, Math.round(o / 1024))} Ko`;
  return `${virgule(Math.round(o / 1024 / 1024 * 10) / 10)} Mo`;
}

const tailleConnue = (p) => p.taille !== null && p.taille !== undefined && p.taille !== '' && Number.isFinite(Number(p.taille)) && Number(p.taille) >= 0;
/** Une pièce proposée part-elle ? Oui si elle a un fichier et n'a pas été retirée. */
export const proposeeJointe = (p) => !p.sansFichier && !p.retiree;

/**
 * Le compte des pièces qui partiront. `proposees` : [{ id, nom, taille (ou null : inconnue), sansFichier, retiree }] ; `ajoutees` : [{ nom, taille, contenu }].
 * Rend { nombre, poids (ce qu'on connaît), inconnu (au moins une taille inconnue), tropLourd, tropNombreuses, titre, phrase }.
 * Une taille inconnue n'est jamais inventée : le total devient « au moins », et c'est le serveur qui tranche (`trop_lourd`).
 */
export function bilanPieces(proposees = [], ajoutees = []) {
  const jointes = proposees.filter(proposeeJointe);
  const nombre = jointes.length + ajoutees.length;
  const connues = [...jointes.filter(tailleConnue), ...ajoutees];
  const poids = connues.reduce((s, p) => s + Number(p.taille), 0);
  const inconnu = jointes.some((p) => !tailleConnue(p));
  const tropLourd = poids > POIDS_MAX;
  const tropNombreuses = nombre > MAX_PIECES;
  let total = '';
  if (connues.length && inconnu) total = ` · total : au moins ${tailleLisible(poids)}`;
  else if (connues.length) total = ` · total ${tailleLisible(poids)}`;
  const phrase = tropLourd ? `Trop lourd : ${inconnu ? 'au moins ' : ''}${tailleLisible(poids)}, 10 Mo au plus. Retire une pièce.` : tropNombreuses ? T.maximumPieces : null;
  return { nombre, poids, inconnu, tropLourd, tropNombreuses, titre: `Pièces jointes (${nombre})${total}`, phrase };
}

// ---------------------------------------------------------------- « Envoyer » gris
/**
 * Pourquoi « Envoyer » est gris ; null s'il est actif. `etat` : { a, cc, objet, message, proposees, ajoutees }, `empechement` : la raison de l'appelant (« Coche au moins un article. »).
 * Une seule raison à la fois, dans l'ordre de l'écran (de haut en bas), l'appelant d'abord.
 */
export function raisonEnvoyerGris(etat, empechement = null) {
  if (empechement) return String(empechement);
  if (!(etat.a ?? []).length) return T.ajouteAdresse;
  if (vide(etat.objet)) return T.ecrisObjet;
  if (String(etat.objet).length > MAX_OBJET) return T.objetTropLong;
  if (vide(etat.message)) return T.ecrisMessage;
  if (String(etat.message).length > MAX_MESSAGE) return T.messageTropLong;
  return bilanPieces(etat.proposees, etat.ajoutees).phrase;
}

// ---------------------------------------------------------------- la demande (contrat du § 17.1 de la spec)
/**
 * La demande `courriel_envoyer`. Les pièces proposées ne portent que leur identifiant (le serveur lit lui-même les fichiers) ; les pièces ajoutées portent { nom, contenu } en base64.
 * L'expéditeur n'y est jamais : il vient du réglage de l'espace.
 */
export function construireDemande({ usage, cible, demandeId, etat, renvoyer = false }) {
  return {
    usage,
    cible: cible ?? {},
    demande_id: demandeId,
    a: [...etat.a],
    cc: [...(etat.cc ?? [])],
    copie_a_moi: etat.copieAMoi === true,
    objet: objetSurUneLigne(etat.objet).trim(),
    message: String(etat.message),
    pieces_proposees: (etat.proposees ?? []).filter(proposeeJointe).map((p) => p.id),
    pieces_ajoutees: (etat.ajoutees ?? []).map((p) => ({ nom: p.nom, contenu: p.contenu })),
    renvoyer: renvoyer === true,
  };
}

// ---------------------------------------------------------------- réponses et refus
const deux = (n) => String(n).padStart(2, '0');
/** « aujourd’hui à 14 h 02 », ou « le 26/12/2026 à 14 h 02 » ; '' si la date est illisible (on n'invente pas une heure). */
export function quandFr(iso, maintenant = new Date()) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const heure = `${d.getHours()} h ${deux(d.getMinutes())}`;
  const memeJour = d.getFullYear() === maintenant.getFullYear() && d.getMonth() === maintenant.getMonth() && d.getDate() === maintenant.getDate();
  return memeJour ? `aujourd’hui à ${heure}` : `le ${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()} à ${heure}`;
}
const heureFr = (iso) => { const d = new Date(iso); return !iso || Number.isNaN(d.getTime()) ? '' : `${d.getHours()} h ${deux(d.getMinutes())}`; };

/**
 * Les refus de la porte (erreur avec un code fermé dans `codeServeur`). Écrits en tableau de paires : jamais un nom de code suivi de deux-points dans ce fichier.
 * ton : 'erreur' (rouge), 'limite' (gris avec « i » : une limite n'est pas une panne), 'attention' (orange).
 * champ : où la phrase s'écrit ('adresses', 'pieces', 'texte') ; sans champ, dans la ligne de résultat.
 * repli : « Copier » devient le bouton jaune pour cet e-mail-là (on peut toujours travailler).
 */
const REFUS = new Map([
  ['pas_branche', { ton: 'limite', repli: true, texte: T.pasBranche }],
  ['boite_refusee', { ton: 'erreur', repli: true, texte: 'La boîte d’envoi refuse la connexion : le mot de passe a peut-être changé. Préviens l’administrateur de ton espace.' }],
  ['boite_injoignable', { ton: 'erreur', texte: 'La boîte d’envoi ne répond pas. Rien n’est parti : réessaie dans un instant.' }],
  ['envoi_refuse', { ton: 'erreur', texte: 'Le serveur d’envoi a refusé l’e-mail (adresse inconnue ou pièce trop lourde). Rien n’est parti.' }],
  ['plafond', { ton: 'limite', repli: true, texte: 'Le maximum d’e-mails du jour est atteint pour cet espace. Utilise « Copier », ou réessaie demain.' }],
  ['adresse_refusee', { ton: 'erreur', champ: 'adresses', texte: 'Une adresse a été refusée. Vérifie les adresses, puis réessaie. Rien n’est parti.' }],
  ['piece_refusee', { ton: 'erreur', champ: 'pieces', texte: 'Une pièce jointe a été refusée. Retire-la, puis réessaie. Rien n’est parti.' }],
  ['trop_lourd', { ton: 'erreur', champ: 'pieces', texte: 'Trop lourd : 10 Mo au plus pour toutes les pièces. Retire une pièce. Rien n’est parti.' }],
  ['texte_refuse', { ton: 'erreur', champ: 'texte', texte: 'L’objet ou le message contient un caractère refusé, ou est trop long. Corrige-le, puis réessaie. Rien n’est parti.' }],
  ['usage_refuse', { ton: 'erreur', repli: true, texte: 'Tu ne peux pas envoyer cet e-mail depuis l’appli. Utilise « Copier ».' }],
  ['autre', { ton: 'erreur', texte: 'L’e-mail n’a pas pu partir. Ton texte est gardé : réessaie dans un instant.' }],
]);
export const CODES_DE_REFUS = Object.freeze([...REFUS.keys()]);

/** Réponse perdue (coupure, délai dépassé) : on ne sait pas. « Deux fois » : le numéro de demande est gardé, le serveur ne l'envoie qu'une fois. */
const SANS_REPONSE = 'On ne sait pas si l’e-mail est parti. Réessaie sans fermer cette fenêtre : il ne partira pas deux fois.';

/**
 * Ce que l'écran fait d'un refus. `code` : le code fermé du serveur, ou rien (coupure du réseau, délai dépassé : on ne sait pas si la demande est arrivée).
 * `certain` : le serveur a dit lui-même que rien n'est parti ; alors seulement le numéro de demande change. Un code inconnu ou absent garde le numéro :
 * si l'e-mail était parti, la même demande reçoit « déjà parti » au lieu de partir deux fois.
 */
export function lireRefus(code) {
  const connu = REFUS.get(String(code ?? ''));
  if (connu) return { code: String(code), certain: true, repli: false, champ: null, ...connu };
  return { code: 'sans_reponse', certain: false, repli: false, champ: null, ton: 'attention', texte: SANS_REPONSE };
}

/**
 * Ce que l'écran fait d'une réponse `ok: true` de `courriel_envoyer`. `a` : les adresses de « À » de la demande.
 * Rend { sorte, lignes: [{ ton, texte }], parti, refusees, minutes } ; sorte : 'parti' | 'deja_parti' | 'a_confirmer' | 'incertain'.
 * Une réponse qu'on ne comprend pas se lit « incertain » : on ne dit jamais « envoyé » sans le savoir, ni « rien n'est parti ».
 */
export function lireReponse(reponse, a = [], maintenant = new Date()) {
  const etat = reponse?.etat;
  if (etat === 'parti') {
    const refusees = (Array.isArray(reponse.refusees) ? reponse.refusees : []).map(String);
    const recues = a.filter((x) => !refusees.some((r) => pareil(r, x)));
    const quand = quandFr(reponse.parti_le, maintenant);
    const lignes = [];
    const metierRefuse = reponse.metier === 'refuse';
    const NOTE = 'Le contact n’a pas pu être noté : note-le avec « Noter un appel ».';
    if (refusees.length) lignes.push({ ton: 'attention', texte: `✓ E-mail envoyé. Refusé par le serveur pour : ${refusees.join(', ')}.` });
    else if (metierRefuse) lignes.push({ ton: 'attention', texte: `✓ E-mail envoyé. ${NOTE}` });
    else lignes.push({ ton: 'bon', texte: `✓ E-mail envoyé à ${a.join(', ')}${quand ? `, ${quand}` : ''}.` });
    if (refusees.length && metierRefuse) lignes.push({ ton: 'attention', texte: NOTE });
    return { sorte: 'parti', lignes, parti: true, refusees, recues, minutes: null };
  }
  if (etat === 'deja_parti') {
    const h = heureFr(reponse.parti_le);
    return { sorte: 'deja_parti', lignes: [{ ton: 'limite', texte: h ? `Cet e-mail est déjà parti à ${h}.` : 'Cet e-mail est déjà parti.' }], parti: true, refusees: [], recues: [], minutes: null };
  }
  if (etat === 'a_confirmer') {
    const m = Number(reponse.minutes);
    const depuis = Number.isFinite(m) && m >= 1 ? `il y a ${Math.round(m)} minute${Math.round(m) > 1 ? 's' : ''}` : 'il y a moins d’une minute';
    return { sorte: 'a_confirmer', lignes: [{ ton: 'attention', texte: `Un e-mail est déjà parti à cette adresse ${depuis}. Renvoyer quand même ?` }], parti: false, refusees: [], recues: [], minutes: Number.isFinite(m) ? m : null };
  }
  return { sorte: 'incertain', lignes: [{ ton: 'attention', texte: 'On ne sait pas si l’e-mail est parti. Regarde dans ta boîte si tu as reçu la copie avant de renvoyer.' }], parti: false, refusees: [], recues: [], minutes: null };
}

/** L'état de la boîte rendu par `courriel_etat` : { branche, de, restant } ; `de` n'est gardé que si c'est une adresse nue. */
export function lireEtat(reponse) {
  const de = adresseValide(reponse?.de) ? reponse.de : null;
  const restant = Number.isFinite(Number(reponse?.restant_aujourd_hui)) && reponse?.restant_aujourd_hui !== null ? Number(reponse.restant_aujourd_hui) : null;
  return { branche: reponse?.branche === true && Boolean(de), de, restant };
}

/** « Garder a@b.test dans les contacts de NOM (agence de VILLE) ? » ; l'agence n'est citée que si l'appelant la donne. */
export function phraseGarderContact(adresse, { nom, agence = null } = {}) {
  return `Garder ${adresse} dans les contacts${nom ? ` de ${nom}` : ''}${agence ? ` (agence de ${agence})` : ''} ?`;
}
