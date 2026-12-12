// Module « Prévisionnel » (PR 6) : FORMATS, TEXTES et mise en rangées du tableau. Aucune règle métier : le rapprochement des lignes, la balance, les motifs et les montants viennent du serveur
// (functions/src/base/previsionnel-gestes.js, actions `previsionnel_*`). Logique pure : aucun import, aucun réseau, aucune horloge. Montants en CENTIMES entiers, convertis ici à l'affichage seulement.
// Aucun libellé, aucune année, aucun nom de fichier ni aucune couleur n'est écrit ici : tout vient du fichier déposé (rien d'écrit en dur sur un classeur).

export const ROUTE_TABLEAU = 'previsionnel/tableau';
export const ACTIONS = Object.freeze({
  lireEtat: 'previsionnel_lire_etat',
  deposerFichier: 'previsionnel_deposer_fichier',
  confirmerFichier: 'previsionnel_confirmer_fichier',
  telecharger: 'previsionnel_telecharger_fichier',
});

export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024;
export const TAILLE_MIN_OCTETS = 100;

const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** 10 → « octobre » (minuscules, comme dans une phrase). */
export const nomMois = (m) => MOIS_LONGS[m - 1] ?? '';
/** (2026, 10) → « Octobre 2026 » (le titre de l'écran : le mois choisi et l'année LUE DANS LE FICHIER). */
export const titreMois = (annee, m) => `${majuscule(nomMois(m))} ${annee}`;

/** Montant d'une case, SANS « € » (le tableau dit « en € » dans son en-tête, comme le fichier) : « 2 500 », « 2 500,50 », « -300 ». Les centimes ne s'écrivent que s'il y en a. */
export function montantCase(centimes) {
  if (!Number.isInteger(centimes)) return null;
  const entier = centimes % 100 === 0;
  return (centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: entier ? 0 : 2, maximumFractionDigits: 2 });
}
/** Un montant dans une phrase (récapitulatif) : « 2 900 € », « 2 900,50 € ». */
export const montantEuros = (centimes) => (Number.isInteger(centimes) ? `${montantCase(centimes)} €` : '–');

const HEX = /^#[0-9A-Fa-f]{6}$/;
/** La mise en forme d'une case du fichier → propriétés CSS (jamais une couleur inventée : seulement celles du fichier, ou rien). */
export function styleDeCase(s) {
  if (!s || typeof s !== 'object') return {};
  const css = {};
  if (typeof s.fond === 'string' && HEX.test(s.fond)) css.backgroundColor = s.fond;
  if (typeof s.couleur === 'string' && HEX.test(s.couleur)) css.color = s.couleur;
  if (s.gras) css.fontWeight = '700';
  if (s.italique) css.fontStyle = 'italic';
  if (s.souligne) css.textDecoration = 'underline';
  return css;
}

/** « B7 » : la colonne et la ligne d'une case. */
export const adresse = (colonne, ligne) => `${colonne}${ligne}`;

/**
 * Largeurs des colonnes en pourcentage de la largeur du tableau, à partir des largeurs du fichier (unités Excel). Une colonne sans largeur connue prend la médiane des autres (jamais 0).
 * Les bornes (4 à 60 unités) évitent une colonne cachée (largeur 0) ou démesurée.
 */
export function largeursEnPourcent(colonnes, largeurs) {
  const connues = colonnes.map((c) => Number(largeurs?.[c])).filter((w) => Number.isFinite(w) && w > 0);
  const mediane = connues.length ? [...connues].sort((a, b) => a - b)[Math.floor(connues.length / 2)] : 12;
  const brutes = colonnes.map((c) => Math.min(60, Math.max(4, Number(largeurs?.[c]) > 0 ? Number(largeurs[c]) : mediane)));
  const somme = brutes.reduce((a, b) => a + b, 0);
  return brutes.map((w) => Math.round((w / somme) * 1000) / 10);
}

/** Les lignes qui se suivent, sans aucun montant sur les mois montrés, sont regroupées en UNE ligne dépliable à partir de ce nombre (les salariés partis). Une ligne vide isolée reste visible. */
export const SEUIL_GROUPE = 3;

/** Une ligne se replie seulement si c'est un vrai poste (suivi en base), jamais « à saisir » ce mois, et sans aucun montant (ni question ouverte) sur les mois montrés. Un titre sans chiffre n'est pas un poste. */
const sansMontant = (l, mois, moisChoisi) => !l.calculee && !!l.ligne_id && !estASaisir(l.cases?.[moisChoisi] ?? l.case) && mois.every((m) => (l.cases?.[m]?.valeur ?? null) === null && l.cases?.[m]?.question_ouverte !== true);

/**
 * Met le tableau en rangées d'écran. Entrée : la réponse de `previsionnel_lire_etat`. Sortie : [{ genre: 'ligne', ligne } | { genre: 'vide', numero } | { genre: 'groupe', numero, lignes: [ligne…] }].
 * Une rangée du fichier sans ligne de poste (ligne blanche) est gardée : le tableau garde sa forme ; elle coupe une suite de lignes sans montant. Les lignes sans montant qui se suivent (au moins SEUIL_GROUPE) deviennent un `groupe`.
 */
export function construireRangees(rep) {
  const parNumero = new Map(rep.lignes.map((l) => [l.ligne, l]));
  const mois = rep.mois_affiches ?? [rep.mois];
  const regrouper = mois.length >= 2; // un seul mois montré : rien ne se replie (on ne peut pas dire « sans montant sur ces mois »)
  const rangees = [];
  let suite = [];
  const viderSuite = () => {
    if (suite.length >= SEUIL_GROUPE) rangees.push({ genre: 'groupe', numero: suite[0].ligne, lignes: suite });
    else for (const l of suite) rangees.push({ genre: 'ligne', ligne: l });
    suite = [];
  };
  for (let n = rep.entete.ligne + 1; n <= rep.entete.derniere_ligne; n += 1) {
    const l = parNumero.get(n);
    if (regrouper && l && sansMontant(l, mois, rep.mois)) { suite.push(l); continue; }
    viderSuite();
    rangees.push(l ? { genre: 'ligne', ligne: l } : { genre: 'vide', numero: n });
  }
  viderSuite();
  return rangees;
}

/** Combien de cases du mois choisi sont « à saisir » (lisibles sans la couleur : mot et symbole). Une ligne sans compte (aucun document ne peut la donner : les salaires) EST « à saisir » (dessin B2) ; seul « mois_vide » (autre mois que le mois choisi) porte « – ⓘ ». */
export const CODES_SANS_ALERTE = Object.freeze(['mois_vide']);
export function estASaisir(c) { return (c?.valeur ?? null) === null && !!c?.manque && !CODES_SANS_ALERTE.includes(c.manque.code); }
export function compterASaisir(rep) { return rep.lignes.filter((l) => !l.calculee && estASaisir(l.case)).length; }

export const TEXTES = Object.freeze({
  chargement: 'Lecture du prévisionnel…',
  reessayer: 'Réessayer',
  aucunFichier: 'Aucun fichier Excel du prévisionnel n’a encore été déposé.',
  ajouterFichier: 'Ajouter le fichier Excel du prévisionnel',
  deposerFichier: 'Déposer le fichier',
  aSaisir: 'à saisir',
  donneesIA: 'Données et IA',
  titreDepot: 'Déposer le fichier Excel du prévisionnel',
  consigneDepot: 'Choisis le fichier Excel (.xlsx), 10 Mo au plus. Il est déposé tel qu’il est : ses couleurs et ses formules sont gardées.',
  aucunChoisi: 'Aucun fichier choisi.',
  dejaDepose: 'Ce fichier est déjà là : rien n’a changé.',
  fichierAncien: 'Ce fichier semble ancien',
  continuer: 'Continuer quand même',
  casesNonEcrites: 'Certaines cases n’ont pas pu être écrites dans le fichier.',
  retouchesNonRepondues: 'Sans réponse, ton chiffre reste.',
});

/** La note « Données et IA » (texte exact du brief, mis à jour le 11/12/2026). Toute PR qui change ce qui part à l'IA (PR 10 et 11) la met à jour dans la même PR. */
export const NOTE_DONNEES_IA = Object.freeze([
  { titre: 'Envoyé à l’IA, seulement si notre lecture ne suffit pas', lignes: [
    'Bulletin de paie : le mois, le matricule et les montants (salaire brut, charges), sans aucun nom.',
    'Balance : les numéros des comptes de dépenses et de ventes, et leurs montants.',
  ] },
  { titre: 'Jamais envoyé', lignes: ['Nom, adresse, numéro de sécurité sociale, coordonnées bancaires, le document lui-même.'] },
  { titre: 'Qui voit les salaires', lignes: ['Les personnes autorisées par l’entreprise, et le prestataire qui gère l’application. Les assistants (ChatGPT, Claude) n’y ont pas accès.'] },
]);
/** Le texte de la bulle : un titre par ligne, puis ses lignes (la bulle garde les retours à la ligne). */
export const texteDonneesIA = () => NOTE_DONNEES_IA.map((p) => [p.titre, ...p.lignes].join('\n')).join('\n');

/** Ce que dit la fenêtre « Ce fichier semble ancien » : le ou les mois déjà validés qui manquent, puis le nom réel du dernier fichier. `mois` : numéros de mois. */
export function messageAncienFichier(mois, nomFichier) {
  const noms = (Array.isArray(mois) ? mois : []).map(nomMois).filter(Boolean);
  const dernier = nomFichier ? `la dernière version de ${nomFichier}` : 'la dernière version du fichier';
  if (!noms.length) return `Un mois déjà validé n’y est pas. Ajoute plutôt ${dernier}.`;
  const liste = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}`;
  return `${noms.length === 1 ? `Le mois de ${liste}, déjà validé, n’y est pas` : `Les mois de ${liste}, déjà validés, n’y sont pas`}. Ajoute plutôt ${dernier}.`;
}

/** Le titre du cadre du récapitulatif : « 1 case changée dans votre fichier », « 3 cases changées dans votre fichier ». */
export const titreRecapitulatif = (n) => `${n} ${n > 1 ? 'cases changées' : 'case changée'} dans votre fichier`;

/** Une case du récapitulatif : « Salarié 3 · octobre : 2 900 € → 3 050 € » (avant → après). `lignes` : les lignes de l'état, pour le libellé. */
export function phraseCaseRetouchee(c, lignes) {
  const l = lignes.find((x) => x.ligne_id === c.ligne_id);
  return `${l?.libelle || 'Ligne'} · ${nomMois(c.mois)} : ${montantEuros(c.ancienne)} → ${montantEuros(c.nouvelle)}`;
}

/** Messages d'après le code du serveur (`erreur.codeServeur`), lu AVANT tout traitement « reconnexion » : un compte non autorisé ne lit jamais « Reconnecte-toi ». */
export const MESSAGES_ERREUR = Object.freeze({
  previsionnel_droit_refuse: 'Cet écran est réservé aux personnes autorisées.',
  personne_requise: 'Cet écran est réservé aux personnes autorisées.',
  non_installe: 'Le prévisionnel n’est pas encore installé dans la base de cette maison.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  erreur_base: 'La base a un souci, réessaie dans un instant.',
});
export const MESSAGE_ERREUR_DEFAUT = 'Impossible de lire le prévisionnel. Réessaie dans un instant.';
/** Codes qu'un nouvel essai ne règle pas : pas de bouton « Réessayer ». */
export const CODES_SANS_REESSAI = Object.freeze(['previsionnel_droit_refuse', 'personne_requise', 'non_installe']);

/** Le texte d'un refus pour un toast ou une fenêtre : le message français de nos codes d'abord (un 403 « droit refusé » ne lit jamais « Reconnecte-toi »), puis celui de la porte. */
export const messageGeste = (e) => (Object.hasOwn(MESSAGES_ERREUR, e?.codeServeur) ? MESSAGES_ERREUR[e.codeServeur] : (e?.message || messageErreur(e).texte));
/** Pour `fenetreAction` : null = le texte habituel de la fenêtre. */
export const messageErreurFenetre = (e) => (Object.hasOwn(MESSAGES_ERREUR, e?.codeServeur) ? MESSAGES_ERREUR[e.codeServeur] : null);

export function messageErreur(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  const connu = Object.hasOwn(MESSAGES_ERREUR, code);
  return { texte: connu ? MESSAGES_ERREUR[code] : MESSAGE_ERREUR_DEFAUT, reessayer: !CODES_SANS_REESSAI.includes(code), code, acces: !connu && erreur?.code === 'reconnexion' };
}

// ---------------------------------------------------------------- le fichier choisi pour le dépôt
export const tailleLisibleMo = (octets) => `${(Math.round(octets / 1024 / 1024 * 10) / 10).toString().replace('.', ',')} Mo`;

/** Ce qu'on sait sans lire le fichier : nom, taille. Un message (tutoiement) ou null. Le contenu (un .xlsx est un zip : « PK ») se contrôle dans `verifierContenuExcel`. */
export function verifierMetadonnees(f) {
  if (!/\.xlsx$/i.test(f?.name ?? '')) return 'Ce fichier n’est pas un fichier Excel (.xlsx). Choisis un fichier qui se termine par « .xlsx ».';
  if (f.size === 0) return 'Ce fichier est vide. Choisis un autre fichier.';
  if (f.size < TAILLE_MIN_OCTETS) return 'Ce fichier est trop petit pour être un prévisionnel. Choisis un autre fichier.';
  if (f.size > TAILLE_MAX_OCTETS) return `Ce fichier fait ${tailleLisibleMo(f.size)} : c’est trop gros (maximum ${tailleLisibleMo(TAILLE_MAX_OCTETS)}).`;
  return null;
}
/** Les deux premiers octets d'un .xlsx : « PK » (zip). */
export const verifierContenuExcel = (debut) => (debut?.[0] === 0x50 && debut?.[1] === 0x4b ? null : 'Ce fichier n’est pas un vrai fichier Excel (il a peut-être été renommé). Choisis un autre fichier.');

/** Le toast du téléchargement : « 3 cases n'ont pas pu être écrites dans le fichier » (null si tout est écrit). */
export const phraseCasesNonEcrites = (n) => (n > 0 ? `${n} ${n > 1 ? 'cases n’ont pas pu être écrites' : 'case n’a pas pu être écrite'} dans le fichier` : null);
