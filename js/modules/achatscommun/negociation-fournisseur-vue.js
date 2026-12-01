// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026, dessins v2 validés par Jérôme : diapos 3 et 4) : l'AFFICHAGE du cadre « À négocier chez ce fournisseur »
// de LA fiche du fournisseur (règle A53 : une seule fiche pour tous les écrans) avec ses quatre ⓘ, et les petits morceaux que la fiche d'appel réutilise (lettre en pastille, légende, cellules).
// AUCUN calcul ici : les chiffres viennent de la base (negociation-fournisseur-donnees.js), les mots et les arrondis de negociation-fournisseur.js (pur, testé par node).
// Règles de Jérôme : fournisseurs en lettres A, B, C… avec leur légende ; deux montants partout ; une donnée manquante est DITE ; au plus 3 lignes par cellule (le reste derrière « voir tout »).
// Le cadre garde sa place : il se redessine SUR PLACE (lecture, échec avec « Réessayer », ok), la fiche n'est pas redessinée.
import { h } from '../../os/ui.js';
import { feuilleCommune } from './fenetre-iban.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { periodeAchats } from './periode.js';
import { TEXTES, modeleFournisseur, bullesSurcout, bullesEconomies, phraseNegociees, enteteMoyen, libelleMoyenTexte, phraseLegende } from './negociation-fournisseur.js';

/** La route de la fiche d'appel (nouvel onglet, à imprimer). */
export const routeAppel = (fournisseurId) => `#/tableauachats/appel/${encodeURIComponent(fournisseurId)}`;
/** L'adresse complète de la fiche d'appel (même page, autre onglet). */
export const adresseAppel = (fournisseurId) => `${String(globalThis.location?.href ?? '').split('#')[0]}${routeAppel(fournisseurId)}`;

/**
 * Le module « Tableau de bord des achats » est-il allumé dans cet espace ? La fiche d'appel en dépend (« chaque module est utilisable seul ») : sans lui, pas de bouton « Préparer l'appel ». Le menu de
 * l'application liste les modules actifs ; sans menu (fiche montrée seule, tests), on ne cache rien.
 */
export function tableauAchatsActif() {
  const menu = globalThis.document?.querySelector?.('.menu-nav');
  if (!menu) return true;
  return Boolean(menu.querySelector('[data-chemin^="tableauachats"]'));
}

/** La lettre d'un fournisseur en pastille (jamais la lettre seule, jamais sans la feuille de style commune). */
export const pastilleLettre = (lettre, role = 'lettre') => { feuilleCommune(); return h('span', { class: 'cg-lettre', dataset: { role } }, lettre); };

/**
 * Une raison (« pas assez de données pour le calculer (article pas rapproché…) ») dans une cellule étroite : la partie avant la parenthèse, puis « voir tout » qui montre le texte entier
 * (règle « 3 lignes au plus par cellule, le reste derrière voir tout »). Un texte court reste tel quel.
 */
export function celluleRaison(texte, role = 'raison') {
  const t = String(texte ?? '');
  const i = t.indexOf(' (');
  if (t.length <= 48 || i < 0) return h('span', { class: 'nf-raison', dataset: { role } }, t.length > 90 ? `${t.slice(0, 87)}…` : t);
  return h('span', { class: 'nf-raison', dataset: { role } }, t.slice(0, i), ' ',
    h('details', { class: 'nf-voir' }, h('summary', {}, 'voir tout'), h('span', { class: 'nf-voir-texte' }, t)));
}

/** Le contenu d'une des quatre bulles : titre, formule, une ligne par article, total, note, légende des lettres. */
function contenuBulle(b, role) {
  return [
    h('p', { class: 'cs-bulle-titre', dataset: { role: `${role}-titre` } }, b.titre),
    h('p', { class: 'cs-phrase', dataset: { role: `${role}-formule` } }, b.formule),
    b.lignes.length ? h('div', { class: 'nf-lignes' }, b.lignes.map((l) => h('p', { class: `nf-ligne${l.raison ? ' nf-ligne-raison' : ''}`, dataset: { role: 'ligne-bulle' } }, l.texte))) : null,
    h('p', { class: 'nf-total', dataset: { role: 'total-bulle' } }, b.total),
    b.note ? h('p', { class: 'cs-note', dataset: { role: 'note-bulle' } }, b.note) : null,
    b.legende ? h('p', { class: 'cs-note nf-legende-texte', dataset: { role: 'legende-bulle' } }, b.legende) : null,
  ];
}
/** Un ⓘ (HTML natif : s'ouvre sans JavaScript) qui montre une bulle de negociation-fournisseur.js. */
export const infoBulle = (b, role) => boutonVoirCalcul({ role, contenu: contenuBulle(b, role) });

/**
 * La légende des lettres : un cadre avec le titre « Les fournisseurs de ces articles, classés par dépense sur 12 mois », une ligne par fournisseur (lettre en pastille, nom, dépense) ; sur le
 * fournisseur de la fiche : « (ce fournisseur) ». Lettres rangées par nom (dépenses illisibles) : le titre et une phrase le disent.
 */
export function legendeCadre(entrees, { titre, fiables = true, mois = periodeAchats(), role = 'legende-fournisseurs' } = {}) {
  feuilleCommune();
  if (!entrees.length) return null;
  return h('div', { class: 'nf-legende', dataset: { role } },
    h('p', { class: 'nf-legende-titre' }, titre ?? (fiables ? `Les fournisseurs de ces articles, classés par dépense sur ${mois} mois :` : 'Les fournisseurs de ces articles, classés par ordre alphabétique :')),
    h('ul', { class: 'nf-legende-liste' }, entrees.map((e) => h('li', { class: 'nf-legende-ligne', dataset: { lettre: e.lettre } },
      pastilleLettre(e.lettre), h('span', { class: 'nf-legende-nom' }, e.nom, e.ceFournisseur ? h('span', { class: 'nf-ce' }, ' (ce fournisseur)') : null),
      h('span', { class: 'nf-legende-depense' }, e.depense ?? (fiables ? `aucune dépense sur ${mois} mois` : 'dépense non lue'))))),
    fiables ? null : h('p', { class: 'cs-note', dataset: { role: 'lettres-secours' } }, TEXTES.lettresSansDepense));
}

// ------------------------------------------------------------------ Le tableau des articles du cadre
const sous = (t) => (t ? h('span', { class: 'nf-sous' }, t) : null);

function ligneArticle(r) {
  const retard = r.enRetard ? ' · plus de 14 jours sans résultat' : '';
  const mc = r.moinsCher;
  const moyenIdentique = mc.dernier.texte === mc.moyen.texte && !mc.dernier.raison;
  const cellMc = [
    mc.dernier.raison ? celluleRaison(mc.dernier.texte, 'moins-cher-raison') : h('span', { dataset: { role: 'moins-cher-dernier' } }, mc.dernier.texte),
    moyenIdentique ? null : sous(`moyen : ${mc.moyen.texte}`),
  ];
  const montant = (cle, libelle) => {
    const m = r.surcout[cle];
    return h('div', { class: `nf-an nf-an-${cle}`, dataset: { role: `surcout-${cle}`, raison: m.raison ? '1' : '' } },
      m.montant ? h('span', { class: 'nf-chiffre' }, m.montant) : celluleRaison(m.raison, 'surcout-raison'), sous(libelle));
  };
  return h('tr', { dataset: { role: 'ligne-negociation', decision: r.id, article: r.articleId ?? '' } },
    h('th', { scope: 'row', class: 'nf-article' }, h('span', { class: 'nf-nom' }, r.nom), sous(`${r.depuis}${retard}`)),
    h('td', { class: 'nf-droite', dataset: { role: 'dernier-prix' } }, r.dernier.prix ?? h('span', { class: 'nf-raison' }, 'prix inconnu'), sous(r.dernier.quand)),
    h('td', { class: 'nf-droite', dataset: { role: 'prix-moyen' } }, r.moyen.prix ?? h('span', { class: 'nf-raison' }, r.moyen.manque)),
    h('td', { class: 'nf-droite', dataset: { role: 'moins-cher' } }, cellMc),
    h('td', { class: 'nf-droite' }, montant('dernier', 'dernier prix'), montant('moyen', 'prix moyen')));
}

function tableauCadre(modele) {
  return h('div', { class: 'cs-defile' }, h('table', { class: 'nf-table', dataset: { role: 'table-negociation' } },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col' }, 'Article'), h('th', { scope: 'col', class: 'nf-droite' }, 'Dernier prix'), h('th', { scope: 'col', class: 'nf-droite' }, enteteMoyen(modele.mois)),
      h('th', { scope: 'col', class: 'nf-droite' }, 'Moins cher ailleurs'), h('th', { scope: 'col', class: 'nf-droite' }, 'Surcoût sur un an'))),
    h('tbody', {}, modele.aNegocier.map(ligneArticle))));
}

/** Un montant du cadre (ligne « ≈ 700 € au dernier prix ⓘ ») : le montant ou, sinon, sa raison ; la bulle suit toujours (elle dit pourquoi). */
function ligneMontant({ cle, libelle, montant, raison, bulle, role, suffixe = '' }) {
  return h('span', { class: `nf-montant nf-montant-${cle}`, dataset: { role, raison: montant ? '' : '1' } },
    montant ? h('span', { class: 'nf-chiffre' }, `${montant}${suffixe}`) : celluleRaison(raison ?? 'pas assez de données pour le calculer', `${role}-raison`),
    ' ', h('span', { class: 'nf-libelle' }, libelle), ' ', infoBulle(bulle, `voir-calcul-${role}`));
}

// ------------------------------------------------------------------ Le cadre
/**
 * Crée le cadre : { element, dessiner(p), liberer() }. `element` est une <section> qui GARDE sa place ; `dessiner` la remplit sur place selon `p.etat` :
 *   'lecture' : « Lecture des négociations… » ; 'echec' : « Les négociations n'ont pas pu être lues. » + « Réessayer » ; 'ok' : le cadre complet (`p.modele`, de modeleFournisseur).
 * `p` : { etat, modele, fournisseurId, surReessayer(), periodeMois }.
 */
export function creerBlocNegociation() {
  feuilleCommune();
  const element = h('section', { class: 'nf-cadre', 'aria-label': TEXTES.titreCadre, dataset: { role: 'negociation-fiche' } });
  const liberer = () => {};
  function dessiner(p) {
    // Filet (relecture Fable de la PR 899, mineur 12) : un plantage du dessin ne laisse jamais le cadre vide ou à moitié dessiné.
    try { dessinerCadre(p); } catch (e) {
      console.warn('Négociations : le cadre n’a pas pu être dessiné', e?.message);
      element.dataset.etat = 'echec';
      element.replaceChildren(h('div', { class: 'nf-entete' }, h('h3', { class: 'nf-titre' }, TEXTES.titreCadre)),
        h('p', { class: 'cs-erreur', role: 'status', dataset: { role: 'negociation-erreur' } }, TEXTES.indisponible, ' ',
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-negociation' }, onclick: () => p.surReessayer?.() }, TEXTES.reessayer)));
    }
  }
  function dessinerCadre(p) {
    element.dataset.etat = p.etat;
    const tete = h('div', { class: 'nf-entete' }, h('h3', { class: 'nf-titre' }, TEXTES.titreCadre), ' ',
      boutonVoirCalcul({ role: 'voir-aide-negociation', contenu: [h('p', { class: 'cs-note' }, TEXTES.aideCadre)] }));
    if (p.etat === 'lecture') { element.replaceChildren(tete, h('p', { class: 'nf-lecture', role: 'status', dataset: { role: 'negociation-lecture' } }, TEXTES.lectureCadre)); return; }
    if (p.etat !== 'ok' || !p.modele) {
      element.replaceChildren(tete, h('p', { class: 'cs-erreur', role: 'status', dataset: { role: 'negociation-erreur' } }, TEXTES.erreurCadre, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-negociation' }, onclick: () => p.surReessayer?.() }, TEXTES.reessayer)));
      return;
    }
    const m = p.modele;
    const surcouts = bullesSurcout(m);
    const economies = bullesEconomies(m.lignesNegociees, { mois: m.mois, totaux: { dernier: m.economies.brutDernier, moyen: m.economies.brutMoyen } });
    const mois = p.periodeMois ?? periodeAchats();
    const enfants = [tete];
    if (m.nbANegocier === 0) {
      enfants.push(h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES.videANegocier));
    } else {
      enfants.push(
        h('div', { class: 'nf-resume', dataset: { role: 'negociation-resume' } },
          h('span', { class: 'nf-resume-tete' }, `${m.nbANegocier} ${m.nbANegocier > 1 ? 'articles' : 'article'} · surcoût sur un an :`),
          h('span', { class: 'nf-montants' },
            ligneMontant({ cle: 'dernier', libelle: 'au dernier prix', montant: m.surcout.dernier, raison: m.surcout.raisonDernier, bulle: surcouts.dernier, role: 'surcout-dernier-total' }),
            ligneMontant({ cle: 'moyen', libelle: libelleMoyenTexte(m.mois), montant: m.surcout.moyen, raison: m.surcout.raisonMoyen, bulle: surcouts.moyen, role: 'surcout-moyen-total' }))),
        m.surcout.nbSansMontant > 0 ? h('p', { class: 'nf-vide', dataset: { role: 'negociation-sans-montant' } }, `${m.surcout.nbSansMontant} ${m.surcout.nbSansMontant > 1 ? 'articles sans montant' : 'article sans montant'} : pas assez de données pour le calculer`) : null,
        legendeCadre(m.legende, { fiables: m.lettresFiables, mois }),
        tableauCadre(m),
        // Le bouton n'existe que si le module Tableau de bord des achats est allumé (c'est lui qui porte la fiche d'appel).
        tableauAchatsActif() ? h('p', { class: 'nf-appel-ligne' },
          h('a', { class: 'bouton bouton-secondaire', href: adresseAppel(m.fournisseurId), target: '_blank', rel: 'noopener', dataset: { action: 'preparer-appel' } }, h('span', { 'aria-hidden': 'true' }, '☎ '), TEXTES.boutonAppel),
          ' ', h('span', { class: 'aide' }, TEXTES.aideAppel)) : null);
    }
    if (m.nbNegociees === 0) {
      enfants.push(h('p', { class: 'nf-economies nf-vide', dataset: { role: 'economies-vide' } }, TEXTES.videNegocie));
    } else {
      enfants.push(h('div', { class: 'nf-economies', dataset: { role: 'economies-fiche' } },
        h('span', { class: 'nf-resume-tete' }, 'Économies obtenues chez ce fournisseur :'),
        h('span', { class: 'nf-montants' },
          ligneMontant({ cle: 'dernier', libelle: 'au dernier prix', montant: m.economies.dernier, raison: 'pas assez de données pour le calculer', bulle: economies.dernier, role: 'economies-dernier-total', suffixe: '/an' }),
          ligneMontant({ cle: 'moyen', libelle: libelleMoyenTexte(m.mois), montant: m.economies.moyen, raison: 'pas assez de données pour le calculer', bulle: economies.moyen, role: 'economies-moyen-total', suffixe: '/an' }))),
      h('p', { class: 'aide', dataset: { role: 'negociees-liste' } }, phraseNegociees(m)));
    }
    element.replaceChildren(...enfants.filter(Boolean));
  }
  return { element, dessiner, liberer };
}

/**
 * Le cadre AVEC sa lecture : { element, liberer, recharger }. `lire(fournisseurId)` rend ce que lit negociation-fournisseur-donnees.js (lève une erreur si les négociations sont illisibles).
 * La lecture part à la création ; le cadre dit « Lecture… » puis se redessine sur place ; une réponse tardive d'un écran quitté (`vivant()` faux) ou d'une lecture dépassée est ignorée.
 */
export function creerCadreNegociation({ fournisseurId, lire, vivant = () => true }) {
  const bloc = creerBlocNegociation();
  let numero = 0;
  async function recharger() {
    const mien = ++numero;
    bloc.dessiner({ etat: 'lecture', fournisseurId });
    let r = null;
    try { r = await lire(fournisseurId); } catch (e) { console.warn('Négociations du fournisseur : lecture impossible', e?.code ?? e?.message); r = null; }
    if (!vivant() || mien !== numero) return;
    if (!r) { bloc.dessiner({ etat: 'echec', fournisseurId, surReessayer: recharger }); return; }
    const modele = modeleFournisseur({ fournisseurId, lignes: r.lignes, totaux: r.totaux, calculs: r.calculs, fournisseurDe: r.fournisseurDe ?? null, lettres: r.lettres, lettresFiables: r.lettresFiables });
    bloc.dessiner({ etat: 'ok', modele, fournisseurId, surReessayer: recharger, periodeMois: r.mois });
  }
  void recharger();
  return { element: bloc.element, liberer: () => { numero += 1; bloc.liberer(); }, recharger };
}

export { phraseLegende };
