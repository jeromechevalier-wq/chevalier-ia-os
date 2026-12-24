// Gabarit « document → étiquettes » (PR G, spec Courrier V1, 03/12/2026) : la LOGIQUE PURE de l'écran de tri (sans DOM, testée par tests/document-etiquettes.test.js).
// Le gabarit montre un document à gauche (rendu par un « lecteur » donné) et, à droite, la proposition (une étiquette et sa raison, ou « Pas de proposition »),
// « Valider » et « Corriger » (menu des étiquettes données). Il ne sait rien des e-mails ni des factures : tout ce qui est métier est donné par l'écran qui le branche.
// Il n'écrit rien lui-même : « Valider » appelle le rappel donné ; le journal passe par le rappel `journaliser`.
// Aucune note chiffrée de fiabilité, nulle part (décision V1-10) : une option de ce genre passée au composant est ignorée (elle n'est pas dans OPTIONS_GABARIT).

/** Les textes fixes du gabarit (au « tu », sans prénom). Les textes métier (raison, résultat, cas vide de Courrier…) sont donnés par l'écran qui branche le gabarit. */
export const TEXTES = Object.freeze({
  propose: 'Proposé :',
  choisi: 'Choisi :',
  pasDeProposition: 'Pas de proposition',
  raisonAbsente: 'La raison de cette proposition n’a pas été donnée.',
  raisonSansPropositionAbsente: 'Aucune raison n’a été donnée : choisis une étiquette dans « Corriger ».',
  valider: 'Valider',
  corriger: 'Corriger',
  menuVide: 'Aucune étiquette disponible.',
  chargement: 'Chargement…',
  reessayer: 'Réessayer',
  erreurLecteur: 'Impossible de charger ce document.',
  vide: 'Aucun document à trier.',
  erreurValider: 'Impossible de valider pour l’instant. Réessaie.',
  valide: 'Validé.',
  precedent: 'Document précédent',
  suivant: 'Document suivant',
  navigation: 'Passer d’un document à l’autre',
  retour: 'Retour à la liste',
  etiquetteSansNom: 'Étiquette sans nom',
});

/** Les options que le gabarit lit (son interface). Toute autre option est ignorée. */
export const OPTIONS_GABARIT = Object.freeze([
  'titre', 'etat', 'retour', 'nomDocument', 'lecteur', 'texteVide', 'texteErreur',
  'proposition', 'etiquettes', 'rangement', 'valider', 'navigation', 'journaliser',
  // Ajoutées par la PR 8 du Courrier (comblent les écarts du « contrat réel du gabarit », spec §5.2) : rangement en échec avec « Réessayer », « Corriger » bloqué avec sa bulle,
  // zone « Détail » sous le cadre, message affiché d'entrée sous les boutons (pièce rechargée après un refus du serveur).
  'echecRangement', 'reessayer', 'corrigerBloque', 'detail', 'messageInitial',
  // Une phrase facultative, pour certaines étiquettes seulement (Courrier, motif du « Sans suite », 24/12/2026).
  'champLibre',
]);

/** Ne garde que les options connues (une option inconnue, comme une note chiffrée, n'atteint jamais le rendu). */
export function optionsConnues(options = {}) {
  const r = {};
  for (const cle of OPTIONS_GABARIT) if (options && Object.prototype.hasOwnProperty.call(options, cle)) r[cle] = options[cle];
  return r;
}

/** Une étiquette donnée par l'écran : { id, libelle }. Les entrées sans id sont écartées ; le libellé manquant prend l'id. */
export function etiquettesValides(etiquettes) {
  if (!Array.isArray(etiquettes)) return [];
  return etiquettes
    .filter((e) => e && (typeof e.id === 'string' || typeof e.id === 'number') && String(e.id).trim() !== '')
    .map((e) => ({ id: String(e.id), libelle: String(e.libelle ?? '').trim() || String(e.id) }));
}

/** La proposition donnée : { etiquette, libelle?, raison? } ; null quand il n'y en a pas (ou qu'elle n'a pas d'étiquette). */
export function propositionValide(p) {
  if (!p || p.etiquette === null || p.etiquette === undefined || String(p.etiquette).trim() === '') return null;
  return { etiquette: String(p.etiquette), libelle: p.libelle ? String(p.libelle) : null, raison: texteOuNull(p.raison), ...(p.raisonManquante ? { raisonManquante: p.raisonManquante } : {}) };
}

/** La raison donnée quand il n'y a pas de proposition (option `proposition: { etiquette: null, raison }`). */
export const raisonSansProposition = (p) => (p && !propositionValide(p) ? texteOuNull(p.raison) : null);

const texteOuNull = (t) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

/** Le libellé d'une étiquette : celui de la liste donnée, sinon celui fourni, sinon un libellé neutre (jamais l'identifiant brut). */
export function libelleEtiquette(etiquettes, id, secours = null) {
  if (id === null || id === undefined) return null;
  return etiquettesValides(etiquettes).find((e) => e.id === String(id))?.libelle ?? texteOuNull(secours) ?? TEXTES.etiquetteSansNom;
}

/** L'état de départ : rien de choisi ; `rangement` (pièce déjà validée) = { etiquette, texte, lien }. */
export function etatInitial(rangement = null, messageInitial = null) {
  const rangee = rangement && rangement.etiquette !== null && rangement.etiquette !== undefined ? String(rangement.etiquette) : null;
  // `rangement.echec` : le tri est écrit mais son rangement a échoué (Courrier PR 8) : l'étiquette est connue (« Choisi : … »), aucun résultat, « Valider » grisé jusqu'à un nouveau choix.
  return Object.freeze({
    choix: null,
    rangee,
    resultat: rangee && !rangement.echec ? resultatValide(rangement) : null,
    enCours: false,
    erreur: texteOuNull(messageInitial),
  });
}

/**
 * Un choix dans « Corriger ». Il ne valide rien. Choisir l'étiquette déjà rangée, ou (avant toute validation) l'étiquette déjà proposée, ne change rien :
 * le cadre reste comme il était et « Valider » garde son état.
 */
export function choisir(etat, id, proposition) {
  const p = propositionValide(proposition);
  const cible = id === null || id === undefined ? null : String(id);
  const inchange = cible === null || (etat.rangee ? cible === etat.rangee : cible === p?.etiquette);
  return Object.freeze({ ...etat, choix: inchange ? null : cible, erreur: null });
}

/** L'étiquette que « Valider » enverra : le choix, sinon (si rien n'est encore rangé) la proposition ; null = rien à valider. */
export function etiquetteAValider(etat, proposition) {
  if (etat.choix) return etat.choix;
  if (etat.rangee) return null;
  return propositionValide(proposition)?.etiquette ?? null;
}

/** Longueur du champ libre : par défaut, et la plus grande acceptée. */
export const CHAMP_LIBRE_DEFAUT = 500;
export const CHAMP_LIBRE_MAX = 2000;

/** L'option `champLibre` : { etiquettes: [ids], libelle, precision?, longueurMax?, compteur?(n, max) } ; null si elle est mal formée (alors rien ne s'affiche). */
export function champLibreValide(c) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.etiquettes)) return null;
  const etiquettes = c.etiquettes.filter((id) => (typeof id === 'string' || typeof id === 'number') && String(id).trim() !== '').map(String);
  const libelle = texteOuNull(c.libelle);
  const longueurMax = c.longueurMax ?? CHAMP_LIBRE_DEFAUT;
  if (!etiquettes.length || !libelle || !Number.isInteger(longueurMax) || longueurMax < 1 || longueurMax > CHAMP_LIBRE_MAX) return null;
  return Object.freeze({ etiquettes: Object.freeze(etiquettes), libelle, precision: texteOuNull(c.precision), longueurMax,
    compteur: typeof c.compteur === 'function' ? c.compteur : (n, max) => `${n} sur ${max}` });
}

/** Le champ libre se montre seulement si l'étiquette que « Valider » enverrait est l'une des siennes. */
export function champLibreVisible(etat, proposition, champ) {
  const cible = etiquetteAValider(etat, proposition);
  return Boolean(champ) && cible !== null && champ.etiquettes.includes(cible);
}

/**
 * « Valider » est cliquable seulement s'il y a quelque chose à valider, qu'aucune validation n'est en cours (un double clic n'envoie rien deux fois)
 * et qu'un rappel « Valider » est donné (`rappel: false` : le bouton reste grisé, rien n'est jamais affiché comme validé).
 */
export const validerPossible = (etat, proposition, { rappel = true } = {}) => rappel && !etat.enCours && etiquetteAValider(etat, proposition) !== null;

/** Début d'une validation (le bouton se grise tout de suite). */
export const debutValidation = (etat) => Object.freeze({ ...etat, enCours: true, erreur: null });

/** Validation réussie : l'étiquette est rangée, le résultat donné s'affiche, le choix est oublié. */
export const validationReussie = (etat, etiquette, resultat) => Object.freeze({
  ...etat, enCours: false, erreur: null, choix: null, rangee: String(etiquette), resultat: resultatValide(resultat),
});

/** Validation en échec : rien n'est affiché comme rangé de plus ; le message s'affiche ; « Valider » redevient cliquable (le choix est gardé). */
export const validationEchouee = (etat, message) => Object.freeze({ ...etat, enCours: false, erreur: texteOuNull(message) || TEXTES.erreurValider });

/** Le message d'une erreur du rappel « Valider » : son texte s'il en a un, sinon le texte par défaut. */
export function messageErreur(e) {
  if (typeof e === 'string') return texteOuNull(e) || TEXTES.erreurValider;
  return texteOuNull(e?.message) || TEXTES.erreurValider;
}

/** Une adresse de lien sûre : « #… », « /… », « http(s)://… » ; tout le reste (javascript:, data:…) est refusé (null). */
export function lienSur(href) {
  const s = String(href ?? '').trim();
  if (!s) return null;
  if (s.startsWith('#') || (s.startsWith('/') && !s.startsWith('//'))) return s;
  return /^https?:\/\//i.test(s) ? s : null;
}

/** Le résultat rendu par le rappel « Valider » : { texte, lien: { libelle, href } } ; texte par défaut « Validé. » ; lien gardé seulement si son adresse est sûre. */
export function resultatValide(r) {
  const texte = texteOuNull(r?.texte) || TEXTES.valide;
  const href = lienSur(r?.lien?.href);
  const libelle = texteOuNull(r?.lien?.libelle);
  // `bloquerCorriger` (texte) : une fois rangée ailleurs (Achats), la pièce ne se corrige plus ici : « Corriger » est grisé avec ce texte en bulle.
  const bloquer = texteOuNull(r?.bloquerCorriger);
  return Object.freeze({ texte, lien: href && libelle ? Object.freeze({ libelle, href }) : null, ...(bloquer ? { bloquerCorriger: bloquer } : {}) });
}

/**
 * Ce que montre la ligne du haut du cadre : « Choisi : X » (un choix en attente, ou une étiquette RANGÉE différente de la proposition : la correction validée
 * se lit, l'ancienne proposition et sa raison ne s'affichent plus), « Proposé : X » ou « Proposé : Pas de proposition ». `raison` : vrai quand la raison de la
 * proposition (ou de son absence) doit s'afficher dessous.
 */
export function ligneProposition(etat, proposition, etiquettes) {
  const p = propositionValide(proposition);
  if (etat.choix) return { prefixe: TEXTES.choisi, etiquette: libelleEtiquette(etiquettes, etat.choix), sansProposition: false, raison: false };
  if (etat.rangee && etat.rangee !== p?.etiquette) return { prefixe: TEXTES.choisi, etiquette: libelleEtiquette(etiquettes, etat.rangee), sansProposition: false, raison: false };
  if (p) return { prefixe: TEXTES.propose, etiquette: libelleEtiquette(etiquettes, p.etiquette, p.libelle), sansProposition: false, raison: true };
  return { prefixe: TEXTES.propose, etiquette: null, sansProposition: true, raison: true };
}

/** Un lecteur qui ne rend rien (null, undefined, texte vide) : le gabarit montre le cas vide. */
export const renduVide = (r) => r === null || r === undefined || (typeof r === 'string' && r.trim() === '');

/** Le navigateur « N sur M » : affiché seulement s'il est donné avec une position et un total cohérents ; flèches grisées aux bouts, sans rappel ou pendant un « Valider » (`enCours`). */
export function etatNavigation(nav, { enCours = false } = {}) {
  if (!nav) return null;
  const position = Number(nav.position);
  const total = Number(nav.total);
  if (!Number.isInteger(position) || !Number.isInteger(total) || position < 1 || total < position) return null;
  return Object.freeze({
    texte: `${position} sur ${total}`,
    // `precedentPossible` / `suivantPossible` (facultatifs, Courrier PR 8) : après un « Valider », la pièce ouverte sort du compte ; les flèches suivent ce qui reste réellement avant et après.
    precedent: !enCours && (typeof nav.precedentPossible === 'boolean' ? nav.precedentPossible : position > 1) && typeof nav.precedent === 'function',
    suivant: !enCours && (typeof nav.suivantPossible === 'boolean' ? nav.suivantPossible : position < total) && typeof nav.suivant === 'function',
  });
}

/**
 * Une touche ← → passe au document voisin, sauf pendant une saisie, avec une touche de modification, une touche gardée enfoncée (répétition),
 * quand un menu ou une fenêtre est ouvert, ou pendant qu'un « Valider » est en cours.
 */
export function sensDeTouche(evenement, { saisieActive = false, menuOuvert = false, enCours = false } = {}) {
  if (saisieActive || menuOuvert || enCours || evenement.repeat) return null;
  if (evenement.altKey || evenement.ctrlKey || evenement.metaKey || evenement.shiftKey) return null;
  if (evenement.key === 'ArrowLeft') return 'precedent';
  if (evenement.key === 'ArrowRight') return 'suivant';
  return null;
}
