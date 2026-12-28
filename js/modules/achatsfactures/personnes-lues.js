// 220 (26/12/2026, spec et dessin « chantier proposé d'après Pris par ») : ce que l'étape « 3 · Chantier » montre d'une personne écrite sur un bon. La base décide tout (personne,
// chantier proposé, raison, ordre des chantiers du jour) ; ici on ne fait que ranger et dessiner. Jamais un nombre d'heures, un coût ni une absence : la porte n'en rend aucun.
import { h } from '../../os/ui.js';
import { caseChoix, ouvrirListe } from '../regles/liste-choix.js';
import { correspondSaisie } from '../crm/recherche-texte.js';
import { MOTS_PERSONNE, MOTS_OU, raisonPersonne } from './affectation-mots.js';
import { TEXTES_LIEN_IA, modeDecrit } from '../regles/textes.js';

const cleDe = (p) => `${p.source}:${p.ref}`;

/** La réponse de `personnes_lues_facture` rangée par endroit ; null : rien à montrer. */
export function personnesDeFacture(r) {
  if (!r) return null;
  if (r.panne) return { panne: true, parBon: new Map(), facture: null, liste: [] };
  if (!r.bons?.length && !r.facture) return null; // `{ ok: true }` : aucun texte de personne
  const parBon = new Map((r.bons ?? []).map((x) => [String(x.bon ?? '').trim(), x]));
  return { panne: false, parBon, facture: r.facture ?? null, liste: r.personnes ?? [] };
}

/** Les liens « texte → personne » au format des étoiles (etoile-lien.js) : la validation automatique n'existe pas pour eux. */
export function liensPersonnes(personnes) {
  if (!personnes) return [];
  const rangees = [...[...personnes.parBon].map(([n, x]) => [`bon:${n}`, x]), ...(personnes.facture ? [['facture', personnes.facture]] : [])];
  return rangees.map(([endroit, x]) => ({ endroit, case_code: 'personne', valeur: x.lien_id ? x.personne?.nom ?? null : null, texte_lu: x.texte, lien_id: x.lien_id, choix_id: x.personne ? cleDe(x.personne) : null, mode_ia: x.raison === 'sans_ia' ? 'sans_ia' : 'manuel',
    validations_de_suite: 0, retenable: true, sansAuto: true,
    mots: { choix: { ...TEXTES_LIEN_IA.choix, auto: MOTS_PERSONNE.pasEncore }, aria: (texte, mode) => `« ${texte} », la personne. Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage` } }));
}

/** Le jour du bon, JJ/MM/AAAA, ou null. */
export function dateDuBon(bon) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(bon?.date ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/**
 * « Lu sur le bon : « … » (une personne : <nom>, <raison>) · ce n'est pas lui ». Le nom n'est écrit que pour un lien retenu (ou sa raison) ; « ne pas utiliser l'IA » : le texte seul.
 */
export function ligneLue(cle, rangee, date, { pasLui = null, annuler = null, desactive = false } = {}) {
  const lu = MOTS_PERSONNE.lu(cle === 'facture' ? 'facture' : 'bon', rangee.texte);
  const attrs = { class: 'aide etape-proposition etape-personne', dataset: { role: 'lu-personne' } };
  if (rangee.raison === 'sans_ia') return h('small', attrs, lu);
  const nom = rangee.lien_id ? rangee.personne?.nom ?? null : null;
  const suite = raisonPersonne(rangee.raison, date);
  return h('small', attrs, `${lu} (${MOTS_PERSONNE.unePersonne}`, nom ? [' : ', h('b', {}, nom)] : null, suite ? `, ${suite}` : null, ')',
    pasLui ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: desactive, dataset: { action: 'pas-lui' }, onclick: pasLui }, MOTS_PERSONNE.pasLui)] : null,
    annuler ? [' · ', h('button', { type: 'button', class: 'etape-lien', disabled: desactive, dataset: { action: 'annuler-pas-lui' }, onclick: annuler }, MOTS_PERSONNE.annuler)] : null);
}

/** La liste « Qui est-ce ? » : les personnes qui correspondent au texte d'abord, puis les autres. */
export function listePersonnes(zone, rangee, liste, choisir) {
  const candidats = new Set((rangee.candidats ?? []).map(cleDe));
  ouvrirListe(zone, { libelle: MOTS_PERSONNE.quiEstCe, recherche: { texte: MOTS_PERSONNE.chercher, role: 'chercher-personne' }, aucun: MOTS_PERSONNE.aucun, entrees: (saisie) => {
    const vues = liste.filter((p) => correspondSaisie(saisie, [p.nom], { separateurs: true }));
    const entree = (p) => ({ texte: p.nom, role: 'entree-personne', choisir: () => choisir(p) });
    const tete = vues.filter((p) => candidats.has(cleDe(p))).map(entree);
    const autres = vues.filter((p) => !candidats.has(cleDe(p))).map(entree);
    return [...tete, tete.length && autres.length ? { separation: true, role: 'fin-candidats' } : null, ...autres];
  } });
}

/** La case « Qui est-ce ? » : une seule personne du nom, en pointillés avec sa coche ; sinon « À choisir ». */
export function caseQui({ cle, rangee, unique, desactive, enCours, ouvrir, valider, etoile }) {
  const nom = unique?.nom ?? null;
  return caseChoix({ etat: nom ? 'propose' : 'a_choisir', texte: nom ?? MOTS_OU.a_choisir, role: 'case-qui', cle: `qui:${cle}`, desactive, enCours, surOuvrir: ouvrir,
    coche: valider ? { valeur: nom, enCours, onclick: valider } : null, etoile });
}

/** Les chantiers ouverts coupés en deux : ceux du jour (dans l'ordre donné par la base) en haut, les autres. */
export function duJour(jour, ouverts) {
  if (!jour) return { enHaut: [], reste: ouverts };
  const enHaut = jour.ids.map((id) => ouverts.find((c) => String(c.id) === String(id))).filter(Boolean);
  const reste = ouverts.filter((c) => !enHaut.includes(c));
  // Le trait « fin des favoris » reste, même quand le dernier favori est monté dans le groupe du jour.
  if (!enHaut.some((c) => c.finFavoris)) return { enHaut, reste };
  const dernier = reste.findLastIndex((c) => c.favori);
  return { enHaut, reste: reste.map((c, i) => (i === dernier && i < reste.length - 1 ? { ...c, finFavoris: true } : c)) };
}
