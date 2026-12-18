// Module « Prévisionnel » (PR 6) : FORMATS, TEXTES et mise en rangées du tableau. Aucune règle métier : le rapprochement des lignes, la balance, les motifs et les montants viennent du serveur
// (functions/src/base/previsionnel-gestes.js, actions `previsionnel_*`). Logique pure : aucun import, aucun réseau, aucune horloge. Montants en CENTIMES entiers, convertis ici à l'affichage seulement.
// Aucun libellé, aucune année, aucun nom de fichier ni aucune couleur n'est écrit ici : tout vient du fichier déposé (rien d'écrit en dur sur un classeur).

export const ROUTE_TABLEAU = 'previsionnel/tableau';
export const ACTIONS = Object.freeze({
  lireEtat: 'previsionnel_lire_etat',
  deposerFichier: 'previsionnel_deposer_fichier',
  confirmerFichier: 'previsionnel_confirmer_fichier',
  telecharger: 'previsionnel_telecharger_fichier',
  changerMontant: 'previsionnel_changer_montant',
  revenirValeurLue: 'previsionnel_revenir_valeur_lue',
  historiqueCase: 'previsionnel_lire_historique_case',
  validerMois: 'previsionnel_valider_mois',
  rouvrirMois: 'previsionnel_rouvrir_mois',
  exporter: 'previsionnel_exporter',
  deposerDocument: 'previsionnel_deposer_document',
  retirerDocument: 'previsionnel_retirer_document',
  choisirDoublon: 'previsionnel_choisir_doublon',
  lireDocument: 'previsionnel_lire_document',
  lireOrigineCase: 'previsionnel_lire_origine_case',
  reperer: 'previsionnel_reperer_document',
  lireMoisDocument: 'previsionnel_lire_mois_document',
  repondreQuestion: 'previsionnel_repondre_question',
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
/**
 * Une case d'une autre colonne du fichier (« % CA », « 12 MOIS », « TOTAL », numéro de compte…) : { v, pct } un nombre (en centièmes d'unité, comme tous les montants du serveur ; un pourcentage s'écrit déjà en points), { t } un texte,
 * rien = case vide du fichier (elle reste vide : ce n'est pas un montant attendu). `titre` : le titre de la colonne ; un numéro de compte (« N°cte ») s'écrit sans séparateur de milliers.
 */
export function texteAutre(c, titre = '') {
  if (!c) return '';
  if (typeof c.t === 'string') return c.t;
  if (!Number.isFinite(c.v)) return '';
  if (c.pct) return `${c.v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
  if (/cte|compte/i.test(titre)) return String(Math.round(c.v) / 100);
  return montantCase(Math.round(c.v)) ?? '';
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
const sansMontant = (l, mois, moisChoisi) => !l.calculee && !!l.ligne_id && !estASaisir(l.cases?.[moisChoisi] ?? l.case) && mois.every((m) => (l.cases?.[m]?.valeur ?? null) === null && l.cases?.[m]?.question_ouverte !== true) && !Object.values(l.autres ?? {}).some((c) => Number.isFinite(c?.v) && c.v !== 0);   // un chiffre visible ailleurs dans le fichier (autre mois, total) : la ligne ne se replie pas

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
  // PR 12 : le chiffre surligné sur le PDF. Les trois bulles qui disent pourquoi il n'y a pas de cadre (affichées après la phrase, avec « – ⓘ »), et ce que lit un lecteur d'écran sur un cadre.
  reperageIntrouvable: 'Repère non trouvé : le montant est lu mais je ne sais pas où il est écrit sur la page.',
  reperagePlusieurs: 'Ce montant est écrit plusieurs fois sur la page : aucun cadre pour ne pas se tromper.',
  reperageScan: 'Document scanné : le montant ne peut pas être entouré. Saisis-le ou dépose un PDF avec du texte.',
  reperageRoles: Object.freeze({ debit: 'Montant au débit', credit: 'Montant au crédit', brut: 'Salaire brut', charges: 'Charges patronales' }),
  reperageCadre: 'Montant surligné',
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
  dejaDeposeAilleurs: 'Déjà déposé pour un autre mois : pas utilisé.',
  documentMoisValide: 'Ce geste change des chiffres d’un mois déjà validé. Le mois reste validé : il sera marqué « modifié après validation ».',
  fichierAncien: 'Ce fichier semble ancien',
  continuer: 'Continuer quand même',
  casesNonEcrites: 'Certaines cases n’ont pas pu être écrites dans le fichier.',
  retouchesNonRepondues: 'Sans réponse, ton chiffre reste.',
  // PR 7 : corriger au crayon, valider, rouvrir
  valider: 'Valider le mois',
  rouvrir: 'Rouvrir le mois',
  moisValide: 'Mois validé',
  modifieApresValidation: 'Modifié après validation',
  fichierANouveau: 'fichier à télécharger à nouveau',
  entreeEnregistre: 'Entrée = enregistrer · Échap = annuler',
  remettreValeur: 'Remettre cette valeur',
  historiqueCase: 'Historique de cette case',
  aucuneCorrection: 'Aucune correction pour ce mois.',
  montantImpossible: 'Ce montant n’est pas valable : écris un nombre, par exemple 3 050 ou 3 050,50.',
  modifierQuandMeme: 'Modifier quand même',
  validerQuandMeme: 'Valider quand même',
  fermer: 'Fermer',
  historiqueIllisible: 'L’historique de cette case n’a pas pu être lu : réessaie dans un instant.',
  montantNonRange: 'Des montants de la balance ne sont rangés sur aucune ligne : le mois est validé quand même.',
  sansSource: 'Aucun document ne donne ce chiffre : à saisir à la main.',
  // PR 8 : les documents du mois et le panneau à droite
  documents: 'Documents',
  aucunDocument: 'Aucun document pour ce mois.',
  utilisesPour: (mois) => `Utilisés pour ${mois}`,
  ajouterDocuments: 'Ajouter des documents',
  ajouterFenetre: (mois) => `Ajouter les documents ${deMois(mois)}`,
  consigneAjout: (nomFichier) => `Choisis les bulletins de paie, la balance et le fichier ${nomFichier || 'du prévisionnel'} (PDF ou Excel, 10 Mo au plus par fichier).`,
  voirOrigine: 'Voir d’où vient ce chiffre',
  rouvrirPourDocuments: 'Pour ajouter ou retirer un document, il faut d’abord rouvrir le mois.',
  roleSeChange: 'Le rôle de chaque fichier se change dans sa liste.',
  aucunFichierChoisi: 'Aucun fichier choisi.',
  envoyer: 'Envoyer',
  fermerFenetre: 'Fermer',
  aAjouter: 'À ajouter',
  dejaLa: 'Déjà là',
  choisi: 'Choisi',
  garderCelui: 'Garder celui-ci',
  retirerCroix: 'Retirer ce document',
  retirer: 'Retirer',
  pasUtilise: 'pas utilisé',
  lu: 'lu',
  gardeSansLecture: 'gardé',
  // PR 11 : la balance déposée en PDF
  balancePdfIllisible: 'Lecture impossible : demande la balance en Excel ou saisis les montants.',
  comptesNonLus: (comptes) => `Comptes non lus : ${comptes.slice(0, 8).join(', ')}${comptes.length > 8 ? ` et ${comptes.length - 8} autres` : ''}. Saisis ces montants à la main.`,
  lectureNonReglee: 'La lecture automatique n’est pas réglée.',
  lectureGarde: 'Un doute sur le contenu d’une rangée : rien n’a été envoyé à la lecture automatique.',
  lectureRefusee: 'La lecture automatique a refusé la demande : rien n’a été lu par elle.',
  lectureIndisponible: 'La lecture automatique ne répond pas pour l’instant.',
  lectureMalFormee: 'La lecture automatique a répondu de travers : ses réponses ne sont pas gardées.',
  relue: 'La lecture automatique a été refaite pour les comptes non lus.',
  relireInutile: 'Ce fichier est déjà lu : pour le relire, retire le document puis redépose-le.',
  fichierGardeDeCote: 'Le fichier est gardé de côté, il n’est pas détruit.',
  rouvrirLeMois: 'Rouvrir le mois',
  panneauNavigation: 'Document',
  panneauFermer: 'Fermer le document',
  saisiAMain: 'Saisi à la main',
  caseDuFichier: 'Ce chiffre vient du fichier déposé : aucun document ne le donne.',
  excelPasApercu: 'Balance au format Excel : lue par l’application, sans aperçu.',
  telechargerDocument: 'Télécharger ce document',
  documentIllisible: 'Ce document n’a pas pu être ouvert : réessaie dans un instant.',
  nbCasesRemplies: (n) => `${n} ${n > 1 ? 'cases remplies' : 'case remplie'} par ce document`,
  garderCorrection: 'Garder la correction',
  prendreNouveau: 'Prendre le nouveau chiffre',
  titreQuestionsRedepot: 'Un nouveau document donne un autre chiffre',
  // PR 9 : les questions de l'application, une réponse sans changer d'écran
  oui: 'Oui',
  non: 'Non',
  ranger: 'Ranger',
  enregistrer: 'Enregistrer',
  choisirLigne: 'Choisis sa ligne',
  libelleLigneChoisie: 'Ligne du compte',
  libelleRole: 'Rôle',
  lectureImpossible: 'Lecture impossible : dépose un PDF plus net ou saisis le montant.',
  // PR 10 : nouveau salarié reconnu par son matricule
  libelleLigneBrut: 'Ligne du salaire brut',
  libelleLigneCharges: 'Ligne des charges (facultatif)',
  choisirLigneCharges: 'Sans ligne de charges',
  questionSansEcran: 'Cette question se règle dans une prochaine version : elle ne bloque pas la validation.',
  titreHorsTotal: 'Ligne ajoutée sous un total',
  horsTotalAide: 'Excel ne l’additionne pas : étends la somme du bloc dans ton fichier.',
  rolesTousAutreTitre: 'Tout est en « Autre »',
  rolesTousAutre: 'Aucune rubrique n’est marquée comme salaires bruts, charges des salaires ou administratif. Enregistrer quand même ?',
  enregistrerQuandMeme: 'Enregistrer quand même',
  separateur: 'Largeur du tableau',
});

const VOYELLES = /^[aeiouyâàéèêëîïôöûüh]/i;
/** « d’octobre », « de mars » (avec l'apostrophe typographique) : un mois en complément de nom. */
export const deMois = (m) => { const n = nomMois(m); return VOYELLES.test(n) && !/^h/i.test(n) ? `d’${n}` : `de ${n}`; };

/** La note « Données et IA » (texte exact du brief, mis à jour le 11/12/2026). Toute PR qui change ce qui part à l'IA (PR 10 et 11) la met à jour dans la même PR. */
export const NOTE_DONNEES_IA = Object.freeze([
  { titre: 'Envoyé à l’IA, seulement si notre lecture ne suffit pas', lignes: [
    'Bulletin de paie : le mois et quelques montants (salaire brut, charges), sans aucun nom ni matricule.',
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


// ---------------------------------------------------------------- corriger au crayon (PR 7)
/** La saisie d'une case → { vide: true } | { centimes } | { erreur }. Espaces (même insécables), « € », virgule ou point décimal, 2 décimales au plus, signe « - » ; jamais de lettre. Rien n'est écrit si c'est une erreur. */
export function lireMontantSaisi(texte) {
  const t = String(texte ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(/\u2212/g, '-');
  if (t === '') return { vide: true };
  const m = /^(-?)(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return { erreur: TEXTES.montantImpossible };
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return { centimes: m[1] === '-' && c !== 0 ? -c : c };
}
/** Un montant (centimes) tel qu'on l'écrit DANS le champ de saisie : « 2900 », « 2900,50 » (pas d'espace : on peut le retoucher sans effort). Rien = « ». */
export function montantSaisie(centimes) {
  if (!Number.isInteger(centimes)) return '';
  const a = Math.abs(centimes);
  return `${centimes < 0 ? '-' : ''}${Math.trunc(a / 100)}${a % 100 ? `,${String(a % 100).padStart(2, '0')}` : ''}`;
}
/** D'où vient la valeur lue : « le bulletin », « la balance » (le serveur dit le genre du document ; sans lui, « le document »). */
export const sourceValeurLue = (genre) => (genre === 'bulletin' ? 'le bulletin' : genre === 'balance' ? 'la balance' : 'le document');
/** Le nom d'une case dans une phrase : « Salarié 3 · octobre ». */
export const nomCase = (libelle, mois) => `${libelle || 'Ligne'} · ${nomMois(mois)}`;
/** Le titre de l'avertissement d'un mois déjà validé : « Mars 2026 est déjà validé ». */
export const titreMoisValide = (annee, mois) => `${titreMois(annee, mois)} est déjà validé`;
/** UNE ligne, rien d'autre (décision du 10/12/2026) : « Salarié 3 : 2 900 € → 3 050 € ». */
export const phraseChangement = (libelle, avant, apres) => `${libelle || 'Ligne'} : ${montantEuros(avant)} → ${montantEuros(apres)}`;

/** « 05/04 » (jour et mois) et « 31/10 14:32 » (jour, mois, heure) d'une date ISO du serveur ; vide si la date est illisible. */
/** Une date du serveur en objet Date. La base écrit « 2026-12-12 10:11:12.123456+00 » (espace, fuseau sans minutes) : on la remet au format ISO avant de la lire. */
export function dateServeur(iso) {
  if (iso instanceof Date) return iso;
  const s = String(iso ?? '').trim().replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  return new Date(s);
}
export function jourMois(iso) {
  const d = dateServeur(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}
export function jourMoisHeure(iso) {
  const d = dateServeur(iso);
  return Number.isNaN(d.getTime()) ? '' : `${jourMois(iso)} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Par où un changement est arrivé : « fichier du client » (retouche dans son fichier), sinon « écran ». */
export function parOuLibelle(c) {
  if (c?.genre === 'fichier_client') return 'fichier du client';
  if (c?.par_ou === 'ecran') return 'écran';
  return c?.par_ou || '';
}
/** Un changement, dit en mots : « remis à la valeur lue » ou « ancien chiffre remis » pour les retours, vide sinon. */
export const mentionChangement = (c) => (c?.genre === 'retour_valeur_lue' ? 'remis à la valeur lue' : c?.genre === 'retour_ancien' ? 'ancien chiffre remis' : '');

/** Les rangées du cadre « Corrections (N) » : le plus récent d'abord (l'ordre du serveur). `lignes` : les lignes de l'état ; chaque rangée garde la valeur lue de SA case si on la connaît. */
export function rangeesCorrections(rep) {
  const parId = new Map((rep.lignes ?? []).map((l) => [l.ligne_id, l]));
  return (rep.corrections ?? []).map((c) => {
    const l = parId.get(c.ligne_id);
    const k = l?.cases?.[c.mois];
    return { id: c.id, quand: jourMoisHeure(c.quand), qui: c.qui || '', cas: nomCase(l?.libelle ?? c.libelle, c.mois), lue: k?.valeur_lue ?? null, source: sourceValeurLue(k?.valeur_lue_genre), nouvelle: c.nouvelle, mention: mentionChangement(c), parOu: parOuLibelle(c) };
  });
}
/** Les rangées de l'historique d'UNE case (le plus récent d'abord) : avant, après, par où. */
export const rangeesHistorique = (changements) => (changements ?? []).map((c) => ({ id: c.id, quand: jourMoisHeure(c.quand), qui: c.qui || '', avant: c.ancienne, apres: c.nouvelle, mention: mentionChangement(c), parOu: parOuLibelle(c) }));

/** Ce que dit la fenêtre avant de valider un mois avec des cases à saisir ou des questions ouvertes (on avertit, on ne bloque jamais). Rien à dire = []. */
export function avertissementsValidation({ aSaisir = 0, questions = 0, nonRange = null } = {}) {
  const l = [];
  if (aSaisir > 0) l.push(`${aSaisir} ${aSaisir > 1 ? 'cases sont encore à saisir' : 'case est encore à saisir'}.`);
  if (questions > 0) l.push(`${questions} ${questions > 1 ? 'questions restent sans réponse' : 'question reste sans réponse'}.`);
  if (nonRange?.comptes > 0) l.push(`${nonRange.comptes} ${nonRange.comptes > 1 ? 'comptes de la balance ne sont rangés' : 'compte de la balance n’est rangé'} sur aucune ligne : ${montantEuros(nonRange.montant)} ${nonRange.montant < 200 ? 'n’est pas compté' : 'ne sont pas comptés'}.`);
  return l;
}

/** Les rôles des rubriques (liste fermée de la base) et leurs mots. */
export const ROLES_RUBRIQUES = Object.freeze([['salaires_bruts', 'Salaires bruts'], ['charges_salaires', 'Charges des salaires'], ['administratif', 'Administratif'], ['autre', 'Autre']]);

/**
 * Les questions du cadre « N questions avant de valider le mois » : celles de l'application (rôles, comptes, lignes et rubriques renommées…) et celles du redépôt du mois choisi.
 * [{ id, type, texte, objet, mois }] ; une question « un nouveau document donne un autre chiffre » d'un autre mois n'en fait pas partie.
 */
export function questionsDuMois(rep) {
  return (rep?.questions ?? [])
    .filter((q) => q.genre !== 'correction_ou_nouveau_chiffre')                       // celles du redépôt ont leur propre cadre (questionsRedepot)
    .filter((q) => q.type !== 'roles' || q.annee === rep.annee)                       // la question des rôles d'une autre année n'est ni montrée ni comptée
    .map((q) => ({ id: q.id, type: q.type, texte: q.texte, objet: q.objet ?? null, genre: q.genre, mois: q.mois ?? null, annee: q.annee ?? null }));
}
/** LE compte des questions montrées à l'écran (cadre + redépôt) : le titre du cadre et la fenêtre « Valider quand même » n'ont pas d'autre source. */
export const nbQuestionsAffichees = (rep) => questionsDuMois(rep).length + questionsRedepot(rep).length;
/** « 2 questions avant de valider le mois : voir » (le cadre est replié ; le mot « voir » est dans le bouton). */
export const titreQuestionsMois = (n) => `${n} ${n > 1 ? 'questions' : 'question'} avant de valider le mois : voir`;
/** Les lignes qu'on peut proposer pour ranger un compte : celles du tableau qui ne sont pas calculées. */
export const lignesPourCompte = (rep) => (rep?.lignes ?? []).filter((l) => !l.calculee && l.ligne_id).map((l) => ({ id: l.ligne_id, libelle: l.libelle || 'Ligne', compte: l.compte ?? null }));


// ---------------------------------------------------------------- les documents du mois et le panneau à droite (PR 8)
const GENRES = Object.freeze({ bulletin: { un: 'ce bulletin', nom: 'Bulletin de paie', pluriel: 'bulletins de paie' }, balance: { un: 'cette balance', nom: 'Balance', pluriel: 'balances' } });
export const genreDe = (d) => GENRES[d?.genre] ?? { un: 'ce document', nom: 'Document', pluriel: 'documents' };

/** Les documents du mois classés pour la fenêtre : { utilises (actifs, balances d'abord), doublons (groupes à trancher), autresMois (non utilisés) } ; les retirés n'y sont plus. */
export function classerDocuments(rep) {
  const tous = (rep?.documents ?? []).filter((d) => d.etat !== 'retire');
  const doublons = [];
  for (const d of tous.filter((x) => x.doublon)) {
    const cle = `${d.genre}:${d.mois}`;
    let g = doublons.find((x) => x.cle === cle);
    if (!g) { g = { cle, genre: d.genre, mois: d.mois, documents: [] }; doublons.push(g); }
    g.documents.push(d);
  }
  const ordre = (d) => (d.genre === 'balance' ? 0 : 1);
  const utilises = tous.filter((d) => d.etat === 'actif' && !d.doublon).map((d, i) => ({ d, i })).sort((a, b) => ordre(a.d) - ordre(b.d) || a.d.mois - b.d.mois || a.i - b.i).map((x) => x.d);
  // Un fichier « écarté » sans jumeau dans ce mois (le jumeau est dans un autre mois) n'est pas un doublon à trancher : il va avec les documents d'un autre mois, avec sa croix.
  return { utilises, doublons, autresMois: tous.filter((d) => d.etat === 'autre_mois' || (d.etat === 'ecarte_doublon' && !d.doublon)) };
}
/** Ce que le serveur a fait d'un document envoyé, en une phrase (ou rien si tout va bien) : déjà là, doublon, rangé sur un autre mois, non calculé (avec son motif). `r` : la réponse de `previsionnel_deposer_document`. */
export function noteEnvoi(nom, r) {
  if (!r) return null;
  const av = r.avertissements ?? [];
  if (av.includes('relire_inutile')) return `${nom} : ${TEXTES.relireInutile}`;
  if (av.includes('doublon_ecarte') && r.relu !== true) return `${nom} : ${TEXTES.dejaDepose}`;
  if (r.etat === 'ecarte_doublon' && r.relu !== true) return `${nom} : doublon d’un document du même mois, à trancher dans « Documents ».`;
  if (r.etat === 'autre_mois') return `${nom} : ${r.mois_reel ? `c’est ${r.genre === 'bulletin' ? 'un bulletin' : 'la balance'} de ${nomMois(r.mois_reel.mois)}` : 'c’est un document d’un autre mois'}. Il est gardé, pas utilisé.`;
  if (r.lecture === 'illisible') return `${nom} : ${r.motif ?? (r.genre === 'bulletin' ? TEXTES.lectureImpossible : TEXTES.balancePdfIllisible)}`;
  if (r.lecture === 'sans_ligne') return `${nom} : ${r.motif ?? TEXTES.lectureImpossible}`;   // PR 10 : un bulletin d'une personne pas encore reconnue
  const phrases = r.relu === true ? [TEXTES.relue] : [];
  if (r.lecture === 'sans_calcul') phrases.push(`non calculée${r.motif ? ` (${r.motif})` : ''}.`);
  else if (r.mois_range) phrases.push(`rangée sur ${nomMois(r.mois_range)}.`);
  // Balance PDF (PR 11) : le total imprimé qui ne tombe pas juste, les comptes qu'on n'a pas pu lire, la lecture automatique qui n'a pas servi.
  if (r.total?.statut === 'ecart' || r.total?.statut === 'absent') phrases.push(r.total.texte);
  if (Array.isArray(r.comptes_non_lus) && r.comptes_non_lus.length) phrases.push(TEXTES.comptesNonLus(r.comptes_non_lus));
  if (r.motif_ia === 'ia_non_regle') phrases.push(TEXTES.lectureNonReglee);
  else if (r.motif_ia === 'garde') phrases.push(TEXTES.lectureGarde);
  else if (r.motif_ia === 'ia_refus') phrases.push(TEXTES.lectureRefusee);
  else if (r.motif_ia === 'ia_indisponible') phrases.push(TEXTES.lectureIndisponible);
  else if (r.motif_ia === 'reponse_mal_formee') phrases.push(TEXTES.lectureMalFormee);
  return phrases.length ? `${nom} : ${phrases.join(' ')}` : null;
}
/** Tous les documents qu'on peut feuilleter dans le panneau : ceux qui sont utilisés, dans l'ordre de la fenêtre. */
export const documentsNavigables = (rep) => classerDocuments(rep).utilises;

/** Ce qu'il faut pour le mois, et ce qui est déjà là : [{ id, libelle, present }] (fichier, balance du mois, balance du mois d'avant, bulletins). */
export function attendus(rep) {
  const docs = (rep?.documents ?? []).filter((d) => d.etat === 'actif');
  const m = rep.mois;
  const lignes = [
    { id: 'bulletin', libelle: `Bulletins de paie ${deMois(m)}`, present: docs.some((d) => d.genre === 'bulletin' && d.mois === m) },
    { id: 'balance', libelle: `Balance à fin ${nomMois(m)}`, present: docs.some((d) => d.genre === 'balance' && d.mois === m) },
  ];
  if (m > 1) lignes.push({ id: 'balance_precedente', libelle: `Balance à fin ${nomMois(m - 1)}`, present: docs.some((d) => d.genre === 'balance' && d.mois === m - 1) });
  lignes.push({ id: 'fichier', libelle: `Fichier ${rep.fichier?.nom ?? 'du prévisionnel'}`, present: !!rep.fichier });
  return lignes;
}

/** Le rôle qu'un fichier choisi a le plus de chances d'avoir (la personne le change dans la fenêtre) : 'bulletin', 'balance' ou 'fichier'. Un Excel qui ne parle ni de balance ni de bulletin : le prévisionnel s'il en porte le nom, sinon une balance. */
export function devinerRole(nom, nomDuFichier = null) {
  if (nomDuFichier && String(nom ?? '').trim().toLowerCase() === String(nomDuFichier).trim().toLowerCase()) return 'fichier';
  const n = String(nom ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const excel = /\.xlsx$/.test(n);
  if (/balance/.test(n)) return 'balance';
  if (/bulletin|paie|salaire/.test(n)) return 'bulletin';
  if (excel && /previsionnel/.test(n)) return 'fichier';
  return excel ? 'balance' : 'bulletin';
}
export const ROLES = Object.freeze([['bulletin', 'Bulletin de paie'], ['balance', 'Balance du mois'], ['balance_precedente', 'Balance du mois d’avant'], ['fichier', 'Fichier du prévisionnel']]);
export const libelleRole = (role, mois) => (role === 'balance' ? `Balance à fin ${nomMois(mois)}` : role === 'balance_precedente' ? `Balance à fin ${nomMois(mois - 1)}` : role === 'fichier' ? 'Fichier du prévisionnel' : 'Bulletin de paie');
/** Un rôle choisi → ce qu'on envoie à la porte : { genre, mois } pour un document, null pour le fichier du prévisionnel (autre action). Balance du mois d'avant en janvier : aucune. */
export function demandeDeRole(role, mois) {
  if (role === 'bulletin') return { genre: 'bulletin', mois };
  if (role === 'balance') return { genre: 'balance', mois };
  if (role === 'balance_precedente') return mois > 1 ? { genre: 'balance', mois: mois - 1 } : { genre: 'balance', mois };
  return null;
}
/** Les rôles qu'un mois propose (pas de « balance du mois d'avant » en janvier). */
export const rolesDuMois = (mois) => ROLES.filter(([r]) => r !== 'balance_precedente' || mois > 1);

/** L'état d'un document dans la liste : 'lu' (une balance lue, Excel ou PDF), 'gardé' (un bulletin PDF, ou une balance PDF que la lecture n'a pas pu lire). */
export const etatLecture = (d) => (d.lue ? TEXTES.lu : TEXTES.gardeSansLecture);

/** Les cases du mois choisi qui viennent de ce document (ou qui en ont besoin : la balance du mois d'avant) et suivent encore sa valeur lue (pas corrigées à la main). */
export function casesDuDocument(rep, documentId) {
  const sortie = [];
  for (const l of rep?.lignes ?? []) {
    const c = l.case;
    if (!l.calculee && c && c.origine === 'document' && (c.document_id === documentId || c.document_precedent_id === documentId)) sortie.push(l);
  }
  return sortie;
}
/** La phrase de la fenêtre « Retirer … ? » : les cases remplies par ce document redeviennent « ⚠ à saisir ». */
export function phraseRetrait(doc, nbCases) {
  const g = genreDe(doc);
  if (!nbCases) return `Aucune case n’est remplie par ${g.un} : il n’est simplement plus utilisé.`;
  return `${nbCases > 1 ? `Les ${nbCases} cases remplies par ${g.un} redeviennent` : `La case remplie par ${g.un} redevient`} « ⚠ ${TEXTES.aSaisir} ».`;
}

/** Le titre du panneau : « Balance fin octobre · compte 601000 », « Bulletin de paie · bulletin-1.pdf ». */
export function titrePanneau(doc, { mois, compte } = {}) {
  if (!doc) return TEXTES.saisiAMain;
  if (doc.genre === 'balance') return `Balance fin ${nomMois(doc.mois ?? mois)}${compte ? ` · compte ${compte}` : ''}`;
  return `${genreDe(doc).nom} · ${doc.nom}`;
}
/** La phrase du calcul, écrite au-dessus du document : « 34 000 € = 310 000 € (fin octobre, surligné) − 276 000 € (fin septembre). » `o` : la réponse de `previsionnel_lire_origine_case`. */
export function phraseCalcul(o, mois, { surligne = true } = {}) {
  if (!o) return '';
  if (o.source === 'main') return `${TEXTES.saisiAMain}${Number.isInteger(o.valeur) ? ` : ${montantEuros(o.valeur)}` : ''}.`;
  if (o.source === 'fichier') return TEXTES.caseDuFichier;
  if (o.source === 'aucune') return TEXTES.sansSource;
  let p;
  if (o.calcul && Number.isInteger(o.valeur_lue)) {
    const fin = `${montantEuros(o.calcul.total_cumul)} (fin ${nomMois(mois)}${surligne ? ', surligné' : ''})`;
    p = o.precedent ? `${montantEuros(o.valeur_lue)} = ${fin} − ${montantEuros(o.calcul.total_precedent)} (fin ${nomMois(mois - 1)}).` : `${montantEuros(o.valeur_lue)} = ${fin}.`;
  } else p = Number.isInteger(o.valeur_lue) ? `${montantEuros(o.valeur_lue)} : valeur lue dans ${genreDe(o.document).un.replace(/^c(e|ette) /, (x) => (x === 'ce ' ? 'le ' : 'la '))}.` : '';
  return o.corrigee ? `${p} Corrigé à la main : ${montantEuros(o.valeur)}.` : p;
}

/** PR 12 : la bulle qui dit pourquoi le chiffre n'est pas surligné sur le PDF (« – ⓘ » après la phrase), ou null quand il l'est (ou que la réponse est attendue). `statut` : celui de `previsionnel_reperer_document`. */
export function bulleReperage(statut) {
  if (statut === 'introuvable') return TEXTES.reperageIntrouvable;
  if (statut === 'plusieurs') return TEXTES.reperagePlusieurs;
  if (statut === 'scan') return TEXTES.reperageScan;
  return null;
}
/** PR 12 : le mot « surligné » de la phrase ne reste que si le chiffre l'est vraiment (ou si la réponse est encore attendue). */
export const reperageSurligne = (reperage) => !reperage || reperage.statut === 'attente' || reperage.statut === 'trouve';
/** PR 12 : les cadres à poser sur le PDF, avec ce que lit un lecteur d'écran sur chacun. */
export const cadresReperes = (reperage) => (reperage?.statut === 'trouve' ? reperage.reperes.map((r) => ({ ...r, libelle: `${TEXTES.reperageCadre} : ${TEXTES.reperageRoles[r.role] ?? ''}`.replace(/ : $/, '') })) : []);

/** Les lignes (numéros du fichier) qu'un document éclaire dans le tableau : celles qu'il remplit, seulement s'il n'en remplit que trois au plus (un bulletin : brut et charges) ; une balance en remplit trop pour les éclairer toutes. */
export const LIGNES_ECLAIREES_MAX = 3;
export function lignesEclairees(rep, documentId) {
  const l = casesDuDocument(rep, documentId);
  return l.length >= 1 && l.length <= LIGNES_ECLAIREES_MAX ? l.map((x) => x.ligne) : [];
}

/** Les questions « un nouveau document donne un autre chiffre » du mois, avec de quoi les poser : [{ id, ligne, libelle, nouveau, correction, source }]. Une question dont la case n'est plus à l'écran est laissée de côté. */
export function questionsRedepot(rep) {
  const sortie = [];
  for (const q of rep?.questions ?? []) {
    if (q.genre !== 'correction_ou_nouveau_chiffre' || q.mois !== rep.mois) continue;
    const l = (rep.lignes ?? []).find((x) => x.ligne_id === q.ligne_id);
    const c = l?.case;
    if (!l || !c || !Number.isInteger(c.valeur_lue)) continue;
    sortie.push({ id: q.id, ligne: l.ligne, libelle: l.libelle || 'Ligne', nouveau: c.valeur_lue, correction: Number.isInteger(c.valeur) ? c.valeur : null, genre: c.valeur_lue_genre });
  }
  return sortie;
}
/** « Nouvelle balance : 3 000 €. Garder la correction (3 050 €) ou prendre le nouveau chiffre ? » */
export function phraseRedepot(q) {
  const nouvel = q.genre === 'balance' ? 'Nouvelle balance' : q.genre === 'bulletin' ? 'Nouveau bulletin' : 'Nouveau document';
  return `${nouvel} : ${montantEuros(q.nouveau)}. Garder la correction (${montantEuros(q.correction)}) ou prendre le nouveau chiffre ?`;
}

/** La part du tableau (en %) à côté du document : bornée pour que le tableau garde 30 % au moins et le document de quoi se lire (380 px, ou 55 % si la page est étroite). */
export const PART_TABLEAU_DEFAUT = 45;
export const PART_TABLEAU_MIN = 30;
export const PART_TABLEAU_MAX = 70;
export const DOCUMENT_MIN_PX = 380;
export const POIGNEE_PX = 12;
export const PAS_CLAVIER = 2;
export const CLE_PART = 'previsionnel.partTableau';
export function bornerPartTableau(part, largeurTotale) {
  if (!Number.isFinite(part)) return PART_TABLEAU_DEFAUT;
  let haut = PART_TABLEAU_MAX;
  if (largeurTotale > 0) haut = Math.min(haut, Math.max(PART_TABLEAU_MIN, ((largeurTotale - POIGNEE_PX - DOCUMENT_MIN_PX) / largeurTotale) * 100));
  return Math.round(Math.min(haut, Math.max(PART_TABLEAU_MIN, part)) * 10) / 10;
}
export const partDepuisPosition = (clientX, gauche, largeurTotale) => (largeurTotale > 0 ? bornerPartTableau(((clientX - gauche) / largeurTotale) * 100, largeurTotale) : PART_TABLEAU_DEFAUT);
export function lirePartMemorisee(brut) {
  if (brut === null || brut === undefined || String(brut).trim() === '') return PART_TABLEAU_DEFAUT;
  const n = Number(brut);
  return Number.isFinite(n) ? bornerPartTableau(n, 0) : PART_TABLEAU_DEFAUT;
}
