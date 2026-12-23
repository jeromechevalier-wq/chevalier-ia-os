// A4 « fiche sans Rouvrir » (22/12/2026, brief FICHE-SANS-ROUVRIR, PR B1a ; dessins pages 02 à 09 validés) : la logique PURE de la fiche d'une facture sans carte « Décision » ni
// bouton « Rouvrir ». Aucune lecture ni écriture ici : le résumé du bouton « 1 · Contrôles », la phrase « compte depuis le … », l'étiquette du titre et les mots de la case « Agence ».
// Testé par tests/achatsfactures-fiche-sans-rouvrir.test.js.

import { TEXTES_SANS_VALIDATION } from '../achatscommun/sans-validation.js';

/** Les mots de la fiche (écrits une fois ici). */
export const TEXTES_FICHE_COMPTE = Object.freeze({
  compte: (date) => `Cette facture compte dans les prix et les budgets depuis le ${date}.`,
  compteSansDate: 'Cette facture compte dans les prix et les budgets depuis le',
  neComptePas: 'Cette facture ne compte pas encore dans les prix ni dans les budgets.',
  depuisLe: 'Depuis le',
  bulleIllisible: 'Impossible de savoir si cette facture compte : recharge la page.',
  bulleAbsente: 'Cette information n’est pas encore installée dans la base de cette maison.',
  // La case « Agence » de « La facture » (dessin page 07).
  agence: 'Agence',
  bulleSansAgence: 'Aucune agence choisie pour ce fournisseur.',
  bulleAgenceIllisible: 'L’agence de cette facture n’a pas pu être lue : recharge la page.',
  agenceChangee: 'Agence changée.',
  // La liste de choix unique (23/12/2026).
  chercherAgence: 'Chercher une agence',
  creerAgence: 'Créer une agence',
  aucuneAgence: 'Aucun résultat. Essaie un autre mot.',
  lueSurLaFacture: '(lue sur la facture)',
  avantReouverture: '(avant la réouverture)',
  aChoisir: 'À choisir',
  pasEncoreEnregistree: 'Choisie, pas encore enregistrée : elle le sera avec la facture.',
});
/** Durée de la fenêtre « Agence changée. » (dessin page 07 : 8 secondes). */
export const DUREE_AGENCE_CHANGEE = 8000;

/**
 * Le résumé du bouton « 1 · Contrôles », tiré de la pastille de la liste (`niveauPastille` de pastilles.js, calculée comme pour une facture à traiter : le nombre ne dépend
 * pas de la décision) : { etat: 'points', n } s'il reste des points ; { etat: 'ok' } si rien n'empêche le vert ; { etat: 'nonFait', bulle } sinon (contrôle non fait,
 * facture pas lue, document qui n'est pas une facture : la bulle est le texte de la pastille grise). Pastille absente ou de forme inconnue : « non fait », jamais vert.
 */
export function resumeControles(pastille, bulleParDefaut) {
  if (!pastille || typeof pastille !== 'object') return { etat: 'nonFait', bulle: bulleParDefaut };
  if (pastille.niveau === 'danger') return { etat: 'points', n: Array.isArray(pastille.points) ? pastille.points.length : 0 };
  if (pastille.niveau === 'ok') return { etat: 'ok' };
  return { etat: 'nonFait', bulle: String(pastille.texte ?? '').trim() || bulleParDefaut };
}

/**
 * La phrase « compte depuis » de la carte « Nos contrôles » (dessin page 02). `f` : la facture ; `comptage` : la lecture de `v_factures_comptage`
 * ({ etat: 'ok', comptee, comptee_le } | { etat: 'absente' } | { etat: 'panne' } | null) ; `dateFr` : la mise en forme de l'écran.
 * Rend null (facture rejetée : l'étiquette « Rejetée » suffit), { texte } ou { prefixe, bulle } (« Depuis le – ⓘ »).
 * PR B2 : `allume` (interrupteur de l'espace) : une facture qui ne compte pas dit le nombre de ses points (`points`). Éteint : la phrase courte, comme avant.
 */
export function phraseComptage(f, comptage, dateFr = (x) => String(x ?? ''), { allume = false, points = 0 } = {}) {
  if (!f || f.statut === 'refusee') return null;
  const T = TEXTES_FICHE_COMPTE;
  if (allume && f.statut === 'a_valider') return { texte: points > 0 ? TEXTES_SANS_VALIDATION.neComptePas(points) : TEXTES_SANS_VALIDATION.neComptePasSansNombre };
  if (!comptage || comptage.etat === 'panne') return { prefixe: T.depuisLe, bulle: T.bulleIllisible };
  if (comptage.etat === 'absente') return { prefixe: T.depuisLe, bulle: T.bulleAbsente };
  if (comptage.comptee !== true) return { texte: T.neComptePas };
  return comptage.comptee_le ? { texte: T.compte(dateFr(comptage.comptee_le)) } : { prefixe: T.compteSansDate, bulle: T.bulleIllisible };
}

/** Une seule étiquette reste en haut de la fiche : « Rejetée » (décision de 2 h 39 ; plus de « À traiter », « En cours » ni « Traitée »). */
export const etiquetteDuTitre = (f) => f?.statut === 'refusee';

/**
 * La case « Agence » d'une facture qui compte ou rejetée : { texte } (le libellé de l'agence) ou { manque: bulle } (« – ⓘ »). `agences` : la liste lue (null : illisible) ;
 * `libelle(agence)` : la mise en forme de l'écran (libelleAgence).
 */
export function valeurCaseAgence(f, agences, libelle = (a) => String(a?.nom_agence ?? '')) {
  const id = f?.etablissement_id ?? null;
  if (!id) return { manque: TEXTES_FICHE_COMPTE.bulleSansAgence };
  if (!Array.isArray(agences)) return { manque: TEXTES_FICHE_COMPTE.bulleAgenceIllisible };
  const a = agences.find((x) => String(x.id) === String(id));
  const t = a ? String(libelle(a) ?? '').trim() : '';
  return t ? { texte: t } : { manque: TEXTES_FICHE_COMPTE.bulleAgenceIllisible };
}

/** Le crayon de la case « Agence » : seulement sur une facture qui compte, qui a déjà une agence (la porte `changer_agence` part de celle-ci), liste lue, compte non lecteur. */
export const crayonAgencePossible = (f, agences, lecteur) => f?.statut === 'acceptee' && Boolean(f.etablissement_id) && Array.isArray(agences) && !lecteur;

/**
 * Qui a posé l'agence du moment : la ligne de `v_agences_posees` (175) si elle parle bien de cette agence ; sinon, sur une facture qui compte, qui l'a décidée ; null : on ne sait pas.
 * `posee` : { etat, ligne: { etablissement_id, pose_par } | null } | null.
 */
export function auteurDeLAgence(f, posee) {
  const l = posee?.ligne;
  if (f?.etablissement_id && l?.pose_par && String(l.etablissement_id) === String(f.etablissement_id)) return l.pose_par;
  return f?.statut === 'acceptee' ? f.decide_par ?? null : null;
}
