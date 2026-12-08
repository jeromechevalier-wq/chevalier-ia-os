// Réglages du module Courrier (PR 9, 05/12/2026) : la logique pure (aucune lecture, aucun affichage). Textes de la spec §5.5 et §9, au « tu », sans prénom.
// L'écran n'invente aucune règle : il affiche ce que les vues rendent (règles ACTIVES et leur bilan, e-mails sans pièce par mois) et montre les refus de la porte tels quels.
import { etiquettesActives } from './logique.js';

export const TEXTES_REGLAGES = Object.freeze({
  reglesTitre: 'Règles du tri',
  reglesAide: 'Quand l’objet d’un e-mail commence par ton texte (majuscules, minuscules et accents ne comptent pas), ses pièces sont classées toutes seules à leur arrivée ; les pièces déjà là reçoivent seulement une proposition. Le bilan compte les pièces triées à la main avec la règle ; «\u00a0corrigée\u00a0» veut dire que l’étiquette a été changée au moment du tri.',
  colSi: 'Si l’objet commence par',
  colEtiquette: 'Étiquette',
  colBilan: 'Bilan',
  retirer: 'Retirer',
  ouvrirCourrier: 'Ouvrir Courrier',
  ajouterRegle: 'Ajouter une règle',
  ajouter: 'Ajouter',
  annuler: 'Annuler',
  champDebut: 'Si l’objet commence par',
  champEtiquette: 'Étiquette',
  aucuneRegle: 'Aucune règle : rien n’est proposé, tout se trie à la main.',
  aucuneEtiquetteActive: 'Aucune étiquette active : active d’abord un module qui reçoit des étiquettes.',
  bilanVide: 'Aucune pièce triée à la main avec cette règle : les pièces classées automatiquement ne comptent pas.',
  sansPieceTitre: 'E-mails sans pièce jointe',
  sansPieceBulle: 'Ces e-mails n’ont pas de pièce jointe : ils sont gardés, mais ils n’apparaissent pas dans la liste du Courrier.',
  sansPieceZero: 'Aucun e-mail sans pièce jointe ce mois-ci.',
  etiquettesTitre: 'Étiquettes',
  etiquettesAide: 'Chaque étiquette dit dans quel module la pièce est rangée après « Valider ».',
  colRang: 'Rang',
  colNom: 'Nom affiché',
  colRange: 'Range dans',
  colEtat: 'État',
  colActions: 'Actions',
  renommer: 'Renommer',
  desactiver: 'Désactiver',
  plusEtiquette: '+ Étiquette',
  bullePlusTard: 'Disponible dans une prochaine version',
  bulleAchats: 'Facture et BL viennent du module Achats : elles ne se renomment pas et ne se désactivent pas.',
  // Étiquette dont le module qui la reçoit est Courrier (« Sans suite ») : le tri est écrit, rien n’est rangé ailleurs ni effacé.
  bulleResteAuCourrier: 'La pièce reste dans le Courrier et sort de « À valider ». Rien n’est supprimé.',
  active: 'Active',
  moduleNonActive: 'module non activé',
  erreurChargement: 'Impossible de charger les réglages du Courrier.',
  chargement: 'Chargement…',
  reessayer: 'Réessayer',
  pasPossible: (raison) => `Impossible pour l’instant : ${raison}. Réessaie.`,
  pasPossibleSimple: 'Impossible pour l’instant : réessaie dans un instant.',
  titreRetrait: (numero) => `Retirer la règle n° ${numero} ?`,
  texteRetrait: 'Elle ne proposera plus rien. Les pièces déjà rangées ne changent pas.',
  regleRetiree: (numero) => `Règle n° ${numero} retirée`,
  regleAjoutee: (numero) => `Règle n° ${numero} ajoutée`,
  sansPieceCompte: (n) => `${n} e-mail${n > 1 ? 's' : ''} sans pièce jointe ignoré${n > 1 ? 's' : ''} ce mois-ci`,
});

const texteOuNull = (t) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s || null; };
const entierOuNull = (n) => { const v = Number(n); return n !== null && n !== '' && n !== undefined && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null; };

/** Le libellé du module qui reçoit l'étiquette (« Range dans »). */
export function libelleModuleCible(module) {
  const m = texteOuNull(module);
  if (m === 'achats') return 'Achats';
  if (m === 'courrier') return 'Courrier';
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : null;
}

/** « 13 pièces · 1 corrigée » : les pièces triées avec la règle, puis (seulement s'il y en a) celles dont l'étiquette a été changée au tri (triées moins justes).
 *  Une règle sans pièce triée : null, l'écran montre « – » et un ⓘ. Aucun pourcentage, aucun score. */
export function bilanRegle(nbJustes, nbTriees) {
  const m = entierOuNull(nbTriees);
  if (!m) return null;
  const corrigees = m - Math.min(entierOuNull(nbJustes) ?? 0, m);
  const pieces = `${m} ${m > 1 ? 'pièces' : 'pièce'}`;
  return corrigees ? `${pieces} · ${corrigees} ${corrigees > 1 ? 'corrigées' : 'corrigée'}` : pieces;
}

/** Une ligne de v_courrier_regles_etat, mise en forme. Les lignes sans identifiant ou sans numéro sont écartées par `reglesDeLignes`. */
export function regleDeLigne(l) {
  const numero = entierOuNull(l?.numero);
  const id = texteOuNull(l?.regle_id);
  if (!id || numero === null) return null;
  return {
    id, numero, debut: String(l.debut_objet ?? ''), etiquette: texteOuNull(l.etiquette), etiquetteNom: texteOuNull(l.etiquette_nom) ?? texteOuNull(l.etiquette) ?? '–',
    module: texteOuNull(l.module_cible), bilan: bilanRegle(l.nb_justes, l.nb_triees),
  };
}
export const reglesDeLignes = (lignes) => (Array.isArray(lignes) ? lignes : []).map(regleDeLigne).filter(Boolean).sort((a, b) => a.numero - b.numero);

const moisParis = (date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
};
/** Le nombre d'e-mails sans pièce jointe reçus CE MOIS-CI (mois de Paris) : la ligne de la vue dont `mois` est le mois courant, 0 s'il n'y en a pas. */
export function sansPieceDuMois(lignes, maintenant = new Date()) {
  const mois = moisParis(maintenant);
  return (Array.isArray(lignes) ? lignes : [])
    .filter((l) => typeof l?.mois === 'string' && l.mois.slice(0, 7) === mois)
    .reduce((s, l) => s + (entierOuNull(l.nb_courriels) ?? 0), 0);
}

/** Les étiquettes du tableau : leur état (Active, ou « module non activé » quand le module qui les reçoit n'est pas allumé). Rien n'est modifiable en version 1. */
export function lignesEtiquettes(etiquettes, modulesActifs, carte) {
  const actives = new Set(etiquettesActives(etiquettes, modulesActifs, carte).map((e) => e.code));
  return etiquettes.map((e, i) => ({ code: e.code, rang: e.rang || i + 1, nom: e.libelle, range: libelleModuleCible(e.module), module: e.module, active: actives.has(e.code), duAchats: e.module === 'achats', resteAuCourrier: e.module === 'courrier' }));
}

/** Le texte d'un refus ou d'une panne à l'ajout ou au retrait d'une règle : la phrase de la porte telle quelle (400, 404, 409), sinon un texte général. */
export function messageRegle(e) {
  const serveur = texteOuNull(e?.messageServeur);
  if (serveur) return serveur;
  if (e?.code === 'refus' && Number(e?.statut) >= 400 && Number(e?.statut) < 500 && e?.codeServeur && texteOuNull(e?.message)) return texteOuNull(e.message);
  const m = texteOuNull(e?.message);
  if (!m) return TEXTES_REGLAGES.pasPossibleSimple;
  return TEXTES_REGLAGES.pasPossible(m.replace(/[.\s]+$/, '').replace(/^./, (c) => c.toLowerCase()));
}
