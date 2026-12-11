// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026) : l'AFFICHAGE du cadre « Négociations chez ce fournisseur » de LA fiche du fournisseur (règle A53 :
// une seule fiche pour tous les écrans). Depuis le 11/12/2026 (dessin « une carte par article » validé le 09/12) : trois chiffres en haut (hausse, avoir, surcoût), les deux boutons, une carte par
// article, la ligne « à décider » avec son lien, puis « Négociations terminées » et « Historique » repliés.
// AUCUN calcul ici : les chiffres viennent de la base (negociation-fournisseur-donnees.js), les mots et les arrondis de negociation-fournisseur.js (pur, testé par node).
// Règles de Jérôme : les autres fournisseurs sont écrits par leur nom court (plus de lettres dans ce cadre) ; deux montants de surcoût ; une donnée manquante est DITE : « – » suivi du ⓘ commun
// (`valeurManquante`), la raison entière dans la bulle ; UNE cause = UN seul « – ⓘ » pour le groupe de cases qu'elle vide ; une information (« aucun : c'est le moins cher ») reste écrite.
// Le cadre garde sa place : il se redessine SUR PLACE (lecture, échec avec « Réessayer », ok), la fiche n'est pas redessinée.
import { texteSansNouvelles, detailSansNouvelles, BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { h, iconeInfo, valeurManquante, toast } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { feuilleCommune } from './fenetre-iban.js';
import { phraseBulle } from './donnee-manquante.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { periodeAchats } from './periode.js';
import { jjmm } from './qui-quand.js';
import { adresseADecider } from './onglet-fournisseur-liens.js';
import { TEXTES, modeleFournisseur, bullesSurcout, bullesEconomies, phraseNegociees, enteteMoyen, libelleMoyenTexte, legendeLettres, modeleHistorique, modeleTerminees, TEXTES_TERMINEES, resumeStatuts, phraseArticlesHausse, phraseADecider } from './negociation-fournisseur.js';
import { etatDeLigne, pastilleEtat, contacteLe, origine, actionsArticle } from './negociation-fournisseur-suivi.js';
import { modeleAvoirs, avoirCarte, chiffreAvoir, TEXTES_AVOIR } from './negociation-fournisseur-avoir.js';
import { LIBELLE_HAUSSE, RAISONS_MONTANT, hausseFournisseur, hausseArticle, celluleHausse } from './hausse-an.js';
import { creerEncartNegociation } from './negociation-fournisseur-encart.js';
import { fenetreResultat } from './fenetre-resultat.js';
import { TEXTES as TEXTES_NEGOCIER, corpsSuivi, alarmeDeNegociation, lignePrixAvant, discussionDeNegociation, noteSuiviVisible } from './a-negocier.js';
import { NEGOCIATION_TERMINEE, etatDepuisNegociation } from './negociations.js';
import { recompterNegociations, recompterHaussesATraiter } from './periode-base.js';

/** Le texte de la bulle de chaque case sans valeur du cadre (règle du 02/12/2026 : « – » suivi d'un ⓘ ; les mêmes mots que le tableau Négociations pour les deux prix). */
export const BULLES_CADRE = Object.freeze({
  dernierPrixInconnu: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  prixMoyenInconnu: 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.',
  depenseNonLue: 'Dépense non lue : les dépenses des fournisseurs n’ont pas pu être lues.',
  calculNonLu: 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.',
  sansRaison: 'Pas assez de données pour le calculer.',
});
/**
 * Une INFORMATION n'est pas un manque (cas 4 tranché par Jérôme) : « aucun : c'est le moins cher », « 0 € (au prix du moins cher) », « moins de 1 € » restent écrits dans la case.
 */
export const estInformation = (texte) => { const t = String(texte ?? '').trim(); return t === TEXTES.aucunMoinsCher || /^(0 €|moins de 1 €)/.test(t); };
/** Le texte de la bulle d'une raison du cadre : la raison ENTIÈRE, en phrase ; « pas disponible pour l'instant » dit en plus pourquoi. */
export const bulleDeRaison = (texte) => { const t = String(texte ?? '').trim(); return t === TEXTES.moinsCherIndisponible ? BULLES_CADRE.calculNonLu : phraseBulle(t) || BULLES_CADRE.sansRaison; };
/**
 * Une raison dans une case du cadre (règle du 02/12/2026) : une information reste écrite ; un manque (« pas assez de données pour le calculer (article pas rapproché…) »,
 * « rien à comparer… », « pas disponible pour l'instant ») devient « – ⓘ », la raison entière dans la bulle (plus de texte coupé ni de « voir tout »). `libelle` : le nom de la case.
 */
export function celluleRaison(texte, role = 'raison', libelle = '') {
  const t = String(texte ?? '').trim();
  return h('span', { class: 'nf-raison', dataset: { role } }, estInformation(t) ? t : valeurManquante(bulleDeRaison(t), libelle));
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

// ------------------------------------------------------------------ La carte d'un article
const MANQUE = Object.freeze({ depuis: 'Date de la décision non lue.' });
/** Des morceaux d'une même ligne, séparés par « · ». */
const enLigneAvecPoints = (morceaux) => morceaux.filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]).flat());

/** « sans nouvelles depuis N jours » ; la date n'est répétée que si elle n'est pas déjà écrite sur la ligne (décision ou contact). */
function sansNouvelles(r, d) {
  const i = r.inactivite;
  const le = i ? `${i.le.slice(8, 10)}/${i.le.slice(5, 7)}` : null;
  const dejaDit = i && ((i.quoi === 'decision' && r.depuisLe === i.le) || (i.quoi === 'contact' && jjmm(d?.contacte_le) === le));
  return h('span', { dataset: { role: 'sans-nouvelles' } }, 'sans nouvelles depuis ',
    i ? [h('span', { class: i.aRelancer ? 'nf-relancer' : null }, texteSansNouvelles(i)), dejaDit ? null : ` (${detailSansNouvelles(i)})`] : valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'Sans nouvelles depuis'));
}

/** La comparaison avec les autres fournisseurs : rien à comparer = UNE ligne « – ⓘ » ; `dejaDit` (un seul article : le « – ⓘ » du haut le dit déjà) : rien de plus. */
function comparaison(r, { dejaDit }) {
  const mc = r.moinsCher;
  const manque = (x) => x.raison && !estInformation(x.texte);
  const s = r.surcout;
  const sansSurcout = (x) => !x.montant && !estInformation(x.raison);
  if (manque(mc.dernier) && manque(mc.moyen) && sansSurcout(s.dernier) && sansSurcout(s.moyen)) {
    if (dejaDit) return [];
    return [h('p', { class: 'nf-fait', dataset: { role: 'moins-cher' } }, 'Moins cher ailleurs : ', h('span', { dataset: { role: 'moins-cher-raison' } },
      valeurManquante(mc.dernier.pasRapproche ? TEXTES.rienAComparerArticle : bulleDeRaison(mc.dernier.texte), 'Moins cher ailleurs')))];
  }
  // Le même prix (ou la même cause de manque) aux deux calculs ne s'écrit qu'une fois.
  const moyenIdentique = mc.dernier.texte === mc.moyen.texte && (!mc.dernier.raison || manque(mc.moyen));
  const qui = (x, cle) => (x.raison ? celluleRaison(x.texte, `moins-cher-${cle}-raison`, 'Moins cher ailleurs') : h('span', { title: x.nom && x.nom !== x.qui ? x.nom : null, dataset: { role: `moins-cher-${cle}` } }, x.texte));
  const montant = (cle, libelle) => {
    const m = s[cle];
    return h('span', { dataset: { role: `surcout-${cle}`, raison: m.raison ? '1' : '' } },
      m.montant ? h('strong', {}, m.montant) : celluleRaison(m.raison, 'surcout-raison', `Surcoût sur un an, ${libelle}`), ` (${libelle})`);
  };
  return [
    h('p', { class: 'nf-fait', dataset: { role: 'moins-cher' } }, 'Moins cher ailleurs : ', qui(mc.dernier, 'dernier'),
      moyenIdentique ? null : [' · au prix moyen : ', qui(mc.moyen, 'moyen')]),
    h('p', { class: 'nf-fait' }, 'Surcoût sur un an : ', montant('dernier', 'dernier prix'), ' · ', montant('moyen', 'prix moyen')),
  ];
}

/** La hausse d'un article, comme sur sa carte du Kanban. */
function hausseDeLArticle(hausse, r) {
  if (!hausse) return h('span', { dataset: { role: 'hausse-article', decision: r.id } }, 'hausse sur un an ', valeurManquante(`${RAISONS_MONTANT.nonLu}.`, LIBELLE_HAUSSE));
  const statut = Object.entries(hausse.ligne?.statuts ?? {}).find(([, l]) => l.some((a) => String(a.id) === String(r.articleId)))?.[0];
  return h('span', { dataset: { role: 'hausse-article', decision: r.id } }, 'hausse sur un an ', celluleHausse(hausseArticle(statut, r.articleId, hausse.details)));
}

/**
 * La carte d'un article en négociation. `seul` : il est le seul du cadre, les chiffres du haut sont les siens (l'avoir et le « rien à comparer » ne sont pas répétés).
 * `ligne` absente (jamais attendu) : les chiffres restent, sans état ni gestes.
 */
function carteArticle(r, { ligne, discussions, gestes, hausse, avoirs, mois, seul, surcoutManquant }) {
  const etat = ligne ? etatDeLigne(discussions, ligne) : null;
  const source = etat ? origine(etat) : null;
  const note = etat ? noteSuiviVisible(etat.d) : null;
  const avoir = seul ? null : avoirCarte(avoirs, r.id);
  const corps = [
    h('div', { class: 'nf-carte-tete' }, h('span', { class: 'nf-nom' }, r.nom), etat ? pastilleEtat(etat) : null),
    h('p', { class: 'nf-fait nf-dates', dataset: { role: 'dates' } }, enLigneAvecPoints([
      r.depuis ?? h('span', {}, 'depuis le ', valeurManquante(MANQUE.depuis, 'Date de la décision')),
      etat ? contacteLe(etat) : null,
      sansNouvelles(r, etat?.d),
      source?.court ? source.noeud : null,
    ])),
    h('p', { class: 'nf-fait' }, enLigneAvecPoints([
      h('span', { dataset: { role: 'dernier-prix' } }, 'Dernier prix ', r.dernier.prix ?? valeurManquante(BULLES_CADRE.dernierPrixInconnu, 'Dernier prix'), r.dernier.prix && r.dernier.quand ? ` (${r.dernier.quand})` : null),
      h('span', { dataset: { role: 'prix-moyen' } }, `${enteteMoyen(mois).toLowerCase()} `, r.moyen.prix ?? valeurManquante(BULLES_CADRE.prixMoyenInconnu, 'Prix moyen')),
      hausseDeLArticle(hausse, r),
    ])),
    avoir ? h('p', { class: 'nf-fait' }, avoir) : null,
    ...comparaison(r, { dejaDit: seul && surcoutManquant }),
    note ? h('p', { class: 'nf-note', title: note, dataset: { role: 'note-suivi' } }, `Note : ${note}`) : null,
    source && !source.court ? source.noeud : null,
    ligne && gestes ? actionsArticle({ ligne, etat, ...gestes }) : null,
  ].filter(Boolean);
  return h('li', { class: 'nf-carte', dataset: { role: 'ligne-negociation', decision: r.id, article: r.articleId ?? '' } },
    ligne ? h('div', { class: 'nf-carte-corps', dataset: { role: 'ligne-suivi', decision: r.id } }, corps) : h('div', { class: 'nf-carte-corps' }, corps));
}

// ------------------------------------------------------------------ Les trois chiffres du haut
function chiffre({ role, libelle, info = null, valeur, sous = null }) {
  return h('div', { class: 'nf-chiffre-case', dataset: { role } },
    h('p', { class: 'nf-chiffre-titre' }, h('span', {}, libelle), info ? [' ', info] : null),
    h('div', { class: 'nf-chiffre-valeur' }, valeur),
    sous ? h('p', { class: 'nf-sous', dataset: { role: `${role}-sous` } }, sous) : null);
}

/** « Hausse sur un an » du fournisseur : le montant de la liste des fournisseurs, et les articles qu'il compte. */
function chiffreHausse(hausse) {
  const x = hausse ? hausseFournisseur(hausse.ligne, hausse.details) : { total: null, sansCalcul: 0, raisons: [RAISONS_MONTANT.nonLu] };
  return chiffre({ role: 'hausse-fournisseur', libelle: LIBELLE_HAUSSE, info: x.total === null ? null : iconeInfo(TEXTES.bulleHausse, LIBELLE_HAUSSE), valeur: celluleHausse(x), sous: phraseArticlesHausse(hausse?.ligne?.statuts) });
}

/** La raison d'un surcoût dont aucun des deux montants n'existe : une seule bulle. */
function raisonSansSurcout(m) {
  if (!m.nbANegocier) return TEXTES.videANegocier;
  if (m.aNegocier.every((r) => r.moinsCher.dernier.pasRapproche)) return TEXTES.rienAComparerTous;
  return bulleDeRaison(m.surcout.raisonDernier ?? m.surcout.raisonMoyen);
}

/** « Surcoût sur un an » : les deux montants sur une ligne et UN seul ⓘ qui montre les deux calculs ; sans aucun montant, « – ⓘ » une seule fois. */
function chiffreSurcout(m) {
  const s = m.surcout;
  if (!s.dernier && !s.moyen) return chiffre({ role: 'negociation-resume', libelle: 'Surcoût sur un an', valeur: valeurManquante(raisonSansSurcout(m), 'Surcoût sur un an') });
  const calculs = bullesSurcout(m);
  const detail = boutonVoirCalcul({ role: 'voir-calcul-surcout', contenu: [h('p', { class: 'cs-note' }, TEXTES.introSurcout), ...contenuBulle(calculs.dernier, 'surcout-dernier'), ...contenuBulle(calculs.moyen, 'surcout-moyen')] });
  const montant = (valeur, raison, libelle, role) => h('span', { class: 'nf-montant', dataset: { role, raison: valeur ? '' : '1' } },
    valeur ? h('strong', {}, valeur) : celluleRaison(raison ?? TEXTES.sansRaison, `${role}-raison`, `Total ${libelle}`), ' ', h('span', { class: 'nf-libelle' }, libelle));
  return chiffre({ role: 'negociation-resume', libelle: 'Surcoût sur un an', valeur: [
    montant(s.dernier, s.raisonDernier, 'au dernier prix', 'surcout-dernier-total'), h('span', { 'aria-hidden': 'true' }, ' · '),
    montant(s.moyen, s.raisonMoyen, libelleMoyenTexte(m.mois), 'surcout-moyen-total'), ' ', detail] });
}

/** Un montant des économies (« ≈ 700 € au dernier prix ⓘ ») : le montant ou, sinon, « – ⓘ » (sa raison dans la bulle) ; le ⓘ du calcul suit toujours (il montre le calcul ligne par ligne). */
function ligneMontant({ cle, libelle, montant, raison, bulle, role, suffixe = '' }) {
  return h('span', { class: `nf-montant nf-montant-${cle}`, dataset: { role, raison: montant ? '' : '1' } },
    montant ? h('span', { class: 'nf-chiffre' }, `${montant}${suffixe}`) : celluleRaison(raison ?? 'pas assez de données pour le calculer', `${role}-raison`, `Total ${libelle}`),
    ' ', h('span', { class: 'nf-libelle' }, libelle), ' ', infoBulle(bulle, `voir-calcul-${role}`));
}

/** Un tiroir (HTML natif) qui reste ouvert quand le cadre se redessine (`etat` : { ouvert }). */
function tiroir({ classe, role, titre, etat = {} }, ...contenu) {
  const bloc = h('details', { class: classe, open: etat.ouvert === true, dataset: { role } }, h('summary', {}, titre), contenu);
  bloc.addEventListener('toggle', () => { etat.ouvert = bloc.open; });
  return bloc;
}

/** L'historique (journal 063), rangé par article, replié ; null quand il n'y a rien (base sans la migration, panne, aucun événement). */
function blocHistorique(groupes, tronque, etat) {
  if (!groupes?.length) return null;
  const nombre = groupes.reduce((n, g) => n + g.evenements.length, 0);
  return tiroir({ classe: 'nf-historique', role: 'negociation-historique', titre: `Historique (${nombre})`, etat },
    groupes.map((g) => h('div', { dataset: { role: 'historique-article', article: g.articleId } },
      h('p', { class: 'nf-nom' }, g.nom),
      h('ul', { class: 'nf-historique-liste' }, g.evenements.map((e) => h('li', { dataset: { role: 'historique-ligne', type: e.type } }, e.phrase))))),
    tronque ? h('p', { class: 'cs-note', dataset: { role: 'historique-tronque' } }, 'Seuls les événements les plus récents sont affichés.') : null);
}

/**
 * « Négociations terminées » : sans aucune, une simple phrase ; sinon un tiroir replié avec les économies obtenues en tête, puis la liste. `enTete` : un contenu en plus avant les économies.
 * `terminaison` : { etat: { ouvert }, surChanger (absent en lecture seule) }.
 */
function blocTerminees(entrees, m, { etat = {}, surChanger = null } = {}, enTete = null) {
  if (!entrees.length) return h('p', { class: 'nf-vide', dataset: { role: 'terminees-vide' } }, TEXTES_TERMINEES.vide);
  const economies = bullesEconomies(m.lignesNegociees, { mois: m.mois, totaux: { dernier: m.economies.brutDernier, moyen: m.economies.brutMoyen } });
  const obtenues = m.nbNegociees === 0 ? h('p', { class: 'nf-economies nf-vide', dataset: { role: 'economies-vide' } }, TEXTES.videNegocie) : [
    h('div', { class: 'nf-economies', dataset: { role: 'economies-fiche' } },
      h('span', { class: 'nf-resume-tete' }, 'Économies obtenues chez ce fournisseur :'),
      h('span', { class: 'nf-montants' },
        ligneMontant({ cle: 'dernier', libelle: 'au dernier prix', montant: m.economies.dernier, raison: 'pas assez de données pour le calculer', bulle: economies.dernier, role: 'economies-dernier-total', suffixe: '/an' }),
        ligneMontant({ cle: 'moyen', libelle: libelleMoyenTexte(m.mois), montant: m.economies.moyen, raison: 'pas assez de données pour le calculer', bulle: economies.moyen, role: 'economies-moyen-total', suffixe: '/an' }))),
    h('p', { class: 'aide', dataset: { role: 'negociees-liste' } }, phraseNegociees(m))];
  const ligne = (t) => {
    const faits = [
      t.contacte ? `contacté le ${t.contacte}` : t.detailLu ? null : ['contacté le ', valeurManquante(TEXTES_TERMINEES.contactNonLu, 'Date du contact')],
      t.quand ? `résultat noté le ${t.quand}` : null,
      t.remplaceeLe ? `remplacée le ${t.remplaceeLe}` : null,
      t.somme ? `somme remboursée ${t.somme}` : t.detailLu || t.resultat !== 'obtenu' ? null : ['somme remboursée ', valeurManquante(TEXTES_TERMINEES.sommeNonLue, 'Somme remboursée')],
      t.finAccord ? `accord valable jusqu’au ${t.finAccord}` : null,
    ].filter(Boolean);
    return h('li', { class: 'nf-terminee', dataset: { role: 'negociation-terminee', decision: t.id } },
      h('p', {}, h('span', { class: 'nf-nom' }, t.nom), ' ', h('span', { class: 'ct-pastille ct-pastille-acceptee', dataset: { role: 'pastille-terminee' } }, NEGOCIATION_TERMINEE)),
      h('p', { dataset: { role: 'prix-retenu' } }, h('strong', {}, t.phrase), t.manque ? [' ', valeurManquante(t.manque, 'Prix retenu')] : null,
        t.anManque ? [' · sur un an : ', valeurManquante(t.anManque, 'Économies sur un an')] : null),
      faits.length ? h('p', { class: 'nf-sous', dataset: { role: 'terminee-faits' } }, faits.flatMap((x, i) => [i ? ' · ' : '', x].flat())) : null,
      t.note ? h('p', { class: 'nf-sous', dataset: { role: 'terminee-note' } }, `Note : ${t.note}`) : null,
      surChanger && t.modifiable ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'changer-resultat', decision: t.id }, onclick: () => { void surChanger(t); } }, TEXTES_TERMINEES.changer) : null,
      surChanger && t.correctionBloquee ? h('p', { class: 'nf-sous', dataset: { role: 'correction-impossible' } }, `${TEXTES_TERMINEES.changer} : `, valeurManquante(t.correctionBloquee, TEXTES_TERMINEES.changer)) : null);
  };
  return tiroir({ classe: 'nf-terminees', role: 'negociations-terminees', titre: `${TEXTES_TERMINEES.titre} (${entrees.length})`, etat },
    enTete, obtenues, h('ul', { class: 'nf-terminees-liste' }, entrees.map(ligne)));
}

/** Le module « Articles » est-il ouvert dans cet espace ? Son entrée est au menu (la même règle que le Tableau de bord). */
const articlesAuMenu = () => Boolean(document.querySelector('.menu a.menu-entree[data-chemin^="achatsarticles/"]'));

/** La ligne « N autres hausses sont à décider chez ce fournisseur. Voir ces articles » (sans le lien quand le module « Articles » n'est pas ouvert) ; statuts illisibles : « – ⓘ » ; aucune : rien. */
function ligneADecider(hausse, fournisseurId, autres) {
  if (!hausse) return h('p', { class: 'nf-a-decider', dataset: { role: 'a-decider' } }, 'Hausses à décider : ', valeurManquante('Pas disponible pour l’instant : les hausses à décider n’ont pas pu être comptées.', 'Hausses à décider'));
  const n = hausse.ligne?.statuts.a_decider.length ?? 0;
  if (!n) return null;
  return h('p', { class: 'nf-a-decider', dataset: { role: 'a-decider' } }, `${phraseADecider(n, { autres })} `,
    articlesAuMenu() ? h('a', { class: 'ct-lien', href: lien(adresseADecider(fournisseurId)), dataset: { role: 'voir-a-decider' } }, n > 1 ? 'Voir ces articles' : 'Voir cet article') : null);
}

// ------------------------------------------------------------------ Le cadre
/**
 * Crée le cadre : { element, dessiner(p), liberer() }. `element` est une <section> qui GARDE sa place ; `dessiner` la remplit sur place selon `p.etat` :
 *   'lecture' : « Lecture des négociations… » ; 'echec' : « Les négociations n'ont pas pu être lues. » + « Réessayer » ; 'ok' : le cadre complet (`p.modele`, de modeleFournisseur).
 * `p` : { etat, modele, fournisseurId, surReessayer(), lignes (Map décision → ligne), discussions, gestes (ou null : lecture seule), zoneContact (boutons et encart, ou null), avoirs, hausse,
 *   historique, historiqueTronque, historiqueEtat ({ ouvert }), terminees (modeleTerminees), terminaison ({ etat, surChanger }) }.
 * `ecran` (blocs repliables, dessins du 05/12/2026) : le type d'écran qui retient ouvert / fermé ; le cadre est alors un bloc repliable du gabarit commun (js/os/bloc-repliable.js), avec le résumé
 * sur la ligne du titre (« · 1 en négociation · 6 à décider »). Sans `ecran` (détail du Tableau de bord), le cadre est toujours ouvert.
 */
export function creerBlocNegociation({ ecran = null, ouvertParDefaut = false } = {}) {
  feuilleCommune();
  const repliable = ecran ? creerBlocRepliable({ ecran, cle: 'negociation', titre: TEXTES.titreCadre, ouvertParDefaut, role: 'negociation-fiche' }) : null;
  const element = repliable ? repliable.element : h('section', { class: 'nf-cadre', 'aria-label': TEXTES.titreCadre, dataset: { role: 'negociation-fiche' } });
  const liberer = () => {};
  let dejaDessine = false; // le bloc sans rien n'est replié qu'au PREMIER dessin complet : ensuite (dernier résultat noté, par exemple) la main est à la personne
  /** Pose le cadre : `corps` (les enfants sous le titre), `resume` (sur la ligne du titre). */
  function poser(info, corps, resume) {
    if (repliable) { repliable.mettre({ info, resume, corps: corps.filter(Boolean) }); return; }
    element.replaceChildren(h('div', { class: 'nf-entete' }, h('h3', { class: 'nf-titre' }, TEXTES.titreCadre), ' ', info,
      typeof resume === 'string' ? h('span', { class: 'nf-libelle', dataset: { role: 'bloc-resume' } }, ` · ${resume}`) : null), ...corps.filter(Boolean));
  }
  const reessayer = (p) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-negociation' }, onclick: () => p.surReessayer?.() }, TEXTES.reessayer);
  const resumeManque = () => valeurManquante(TEXTES.erreurCadre, TEXTES.titreCadre);
  function dessiner(p) {
    // Filet (relecture Fable de la PR 899, mineur 12) : un plantage du dessin ne laisse jamais le cadre vide ou à moitié dessiné.
    try { dessinerCadre(p); } catch (e) {
      console.warn('Négociations : le cadre n’a pas pu être dessiné', e?.message);
      element.dataset.etat = 'echec';
      poser(null, [h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'negociation-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTES.erreurCadre, ' ', reessayer(p))], resumeManque());
    }
  }
  function dessinerCadre(p) {
    element.dataset.etat = p.etat;
    const info = boutonVoirCalcul({ role: 'voir-aide-negociation', contenu: [h('p', { class: 'cs-note' }, TEXTES.aideCadre)] });
    if (p.etat === 'lecture') { poser(info, [h('p', { class: 'nf-lecture', role: 'status', dataset: { role: 'negociation-lecture' } }, TEXTES.lectureCadre)], '…'); return; }
    if (p.etat !== 'ok' || !p.modele) {
      poser(info, [h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'negociation-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTES.erreurCadre, ' ', reessayer(p))], resumeManque());
      return;
    }
    const m = p.modele;
    const statuts = resumeStatuts(p.hausse?.ligne?.statuts);
    // Rien en cours, et on le SAIT (les statuts ont été lus) : ni hausse à décider ni négociation.
    const rien = Boolean(p.hausse) && !statuts && m.nbANegocier === 0;
    const terminees = p.terminees ?? [];
    const historique = blocHistorique(p.historique, p.historiqueTronque, p.historiqueEtat);
    const premierDessin = !dejaDessine;
    dejaDessine = true;
    const aucuneEnCours = terminees.length ? `aucune en cours · ${terminees.length} terminée${terminees.length > 1 ? 's' : ''}` : null;
    if (rien) {
      // La hausse des articles terminés (montrée par la liste des fournisseurs) reste lisible, dans leur tiroir.
      const x = terminees.length ? hausseFournisseur(p.hausse.ligne, p.hausse.details) : null;
      poser(info, [h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES.videTout),
        terminees.length ? blocTerminees(terminees, m, p.terminaison, h('p', { dataset: { role: 'hausse-fournisseur' } }, `${LIBELLE_HAUSSE} (articles terminés) : `, celluleHausse(x))) : null, historique], aucuneEnCours ?? 'aucune négociation');
      if (premierDessin) repliable?.replier({ retenir: false });
      return;
    }
    const avoir = chiffreAvoir(p.avoirs);
    const surcoutManquant = !m.surcout.dernier && !m.surcout.moyen;
    const enfants = [
      h('div', { class: 'nf-chiffres', dataset: { role: 'chiffres' } },
        chiffreHausse(p.hausse),
        chiffre({ role: 'avoir-fournisseur', libelle: TEXTES_AVOIR.libelle, ...avoir }),
        chiffreSurcout(m)),
      m.surcout.nbSansMontant > 0 ? h('p', { class: 'nf-vide nf-sous', dataset: { role: 'negociation-sans-montant' } }, `${m.surcout.nbSansMontant} ${m.surcout.nbSansMontant > 1 ? 'articles sans montant' : 'article sans montant'} : pas assez de données pour le calculer`) : null,
      p.zoneContact,
      m.nbANegocier === 0 ? h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES.videANegocier)
        : h('ul', { class: 'nf-cartes', dataset: { role: 'cartes-negociation' } }, m.aNegocier.map((r) => carteArticle(r, {
          ligne: p.lignes?.get(r.id), discussions: p.discussions, gestes: p.gestes, hausse: p.hausse, avoirs: p.avoirs, mois: m.mois, seul: m.nbANegocier === 1, surcoutManquant }))),
      ligneADecider(p.hausse, m.fournisseurId, m.nbANegocier > 0),
      h('div', { class: 'nf-tiroirs' }, blocTerminees(terminees, m, p.terminaison), historique),
    ];
    // Le chiffre clé reste visible bloc replié (rien n'est perdu en repliant).
    poser(info, enfants, statuts || (m.nbANegocier ? `${m.nbANegocier} en cours` : aucuneEnCours ?? 'aucune en cours'));
  }
  return { element, dessiner, liberer };
}

/** Le libellé de la ligne de la fiche (bloc « Détails »). */
export const libelleDepense = (mois) => `Dépensé sur ${mois} mois`;

/**
 * Le cadre AVEC sa lecture : { element, liberer, recharger }. `lire(fournisseurId)` rend ce que lit negociation-fournisseur-donnees.js (lève une erreur si les négociations sont illisibles).
 * La lecture part à la création ; le cadre dit « Lecture… » puis se redessine sur place ; une réponse tardive d'un écran quitté (`vivant()` faux) ou d'une lecture dépassée est ignorée.
 * `gestes` (facultatif, negociation-fournisseur-gestes.js) : contact, suivi et résultat article par article ; sans lui le cadre est en lecture seule. `surGeste()` : l'hôte relit ses propres chiffres.
 */
export function creerCadreNegociation({ fournisseurId, lire, vivant = () => true, ecran = null, ouvertParDefaut = false, gestes = null, surGeste = null }) {
  const bloc = creerBlocNegociation({ ecran, ouvertParDefaut });
  let numero = 0;
  let dernier = null; // la dernière lecture réussie
  const brouillons = new Map(); // décision → note en cours de saisie (gardée quand le cadre se redessine)
  const enCours = new Set(); // décisions dont un geste est déjà ouvert (double clic)
  const terminees = { ouvert: false }; // « Négociations terminées » reste ouvert quand le cadre se redessine
  const historiqueEtat = { ouvert: false }; // « Historique » aussi
  const ouverts = new Set(); // décisions dont le champ « Noter un suivi » est ouvert
  // « Dépensé sur N mois » (la dépense de CE fournisseur, avant dans la légende du cadre) : la fiche la pose dans son bloc « Détails », le cadre la remplit à chaque lecture.
  const depense = h('span', { dataset: { role: 'depense-fournisseur' } }, '…');
  function remplirDepense(r) {
    const texte = r?.lettresFiables ? legendeLettres([fournisseurId], r.lettres)[0]?.depense ?? null : null;
    depense.replaceChildren(texte ?? (r?.lettresFiables ? `aucune dépense sur ${r.mois ?? periodeAchats()} mois` : valeurManquante(BULLES_CADRE.depenseNonLue, 'Dépensé')));
    const libelle = depense.closest('[data-ligne="depense"]')?.querySelector('dt, [data-role="depense-libelle"]');
    if (libelle && r?.mois) libelle.textContent = libelleDepense(r.mois);
  }
  // « Contacter le fournisseur » groupé et « Préparer l'appel » : seulement quand l'hôte fournit les gestes.
  const encart = gestes ? creerEncartNegociation({ gestes, vivant, apresEcriture: async () => {
    void recompterNegociations();
    surGeste?.();
    if (!(await recharger({ silencieux: true })) && vivant()) toast('La liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
  } }) : null;

  function dessinerLecture() {
    const r = dernier;
    const modele = modeleFournisseur({ fournisseurId, lignes: r.lignes, totaux: r.totaux, calculs: r.calculs, fournisseurDe: r.fournisseurDe ?? null, lettres: r.lettres, lettresFiables: r.lettresFiables, nomsCourts: r.nomsCourts ?? null, periode: r.mois ?? null, journal: r.journal });
    remplirDepense(r);
    const lignes = new Map(r.lignes.map((l) => [l.decision_id, l]));
    bloc.dessiner({
      zoneContact: encart?.dessiner({ modele, lignes, discussions: r.discussions, nom: r.nom }) ?? null,
      etat: 'ok', modele, fournisseurId, surReessayer: () => recharger(), historique: modeleHistorique(r.journal?.evenements, r.lignes), historiqueTronque: r.journal?.tronque, historiqueEtat,
      lignes, discussions: r.discussions,
      avoirs: modeleAvoirs(modele.aNegocier, r.avoirs),
      hausse: r.hausse,
      terminees: modeleTerminees(r.lignes, r.discussions), terminaison: { etat: terminees, surChanger: gestes ? changer : null },
      gestes: gestes ? { brouillons, ouverts, surResultat: noter, surSuivi: noterNote } : null,
    });
  }
  /** `silencieux` (après un geste) : le cadre reste affiché pendant la relecture ; rend false si elle échoue. */
  async function recharger({ silencieux = false } = {}) {
    const mien = ++numero;
    if (!silencieux) bloc.dessiner({ etat: 'lecture', fournisseurId });
    let r = null;
    try { r = await lire(fournisseurId); } catch (e) { console.warn('Négociations du fournisseur : lecture impossible', e?.code ?? e?.message); r = null; }
    if (!vivant() || mien !== numero) return true;
    if (!r) { if (!silencieux) { remplirDepense(null); bloc.dessiner({ etat: 'echec', fournisseurId, surReessayer: () => recharger() }); } return false; }
    dernier = r;
    dessinerLecture();
    return true;
  }

  async function apresGeste(message, recompteurs = []) {
    toast(message);
    for (const recompter of recompteurs) void recompter();
    surGeste?.();
    if (!(await recharger({ silencieux: true })) && vivant()) toast(`${message}, mais la liste n’a pas pu être relue : actualise la page pour la voir à jour.`, { type: 'erreur' });
  }
  /** Un geste à la fois par négociation ; une porte qui refuse laisse la fenêtre ouverte (saisie gardée) et le cadre se relit à sa fermeture. */
  async function unSeul(id, faire) {
    if (enCours.has(id)) return;
    enCours.add(id);
    let refus = false;
    const surveiller = (ecrire) => async (corps) => { try { return await ecrire(corps); } catch (e) { refus = true; throw e; } };
    try {
      const fait = await faire(surveiller);
      if (!fait && refus && vivant()) await recharger({ silencieux: true });
    } finally { enCours.delete(id); }
  }
  const noter = (ligne, d) => unSeul(ligne.decision_id, async (surveiller) => {
    const libelle = libelleMoyenTexte(dernier.mois).replace(/^au /, '');
    const r = await fenetreResultat({ discussion: d, alarme: alarmeDeNegociation(ligne), details: ligne, factureId: d.facture_origine_id ?? '', complement: lignePrixAvant(ligne, libelle), ecrire: surveiller(gestes.noterResultat), ecrireSuivi: surveiller(gestes.noterSuivi) });
    if (!r?.ok || !vivant()) return false;
    if (r.resultat?.suivi) await apresGeste(TEXTES_NEGOCIER.noteEnregistree);
    else { brouillons.delete(ligne.decision_id); terminees.ouvert = true; await apresGeste(TEXTES_NEGOCIER.resultatEnregistre, [recompterNegociations, recompterHaussesATraiter]); }
    return true;
  });
  /** « Changer le prix » d'une négociation terminée : la même fenêtre, pré-remplie. Sans v_discussions (base sans 052), la négociation est reconstruite depuis v_negociations. */
  const changer = (t) => noter(t.ligne, t.discussion ?? discussionDeNegociation({ ...t.ligne, etat_discussion: etatDepuisNegociation(t.ligne), discussion: null }));
  const noterNote = (ligne, bouton) => unSeul(ligne.decision_id, async () => {
    const id = ligne.decision_id;
    const note = brouillons.get(id) ?? '';
    if (!note.trim()) return false;
    bouton.disabled = true;
    try { await gestes.noterSuivi(corpsSuivi({ decisionId: id, note })); } catch (e) {
      toast(e?.message || 'La note n’a pas pu être enregistrée.', { type: 'erreur' });
      bouton.disabled = false;
      if (vivant()) await recharger({ silencieux: true });
      return false;
    }
    if (brouillons.get(id) === note) brouillons.delete(id); // un texte tapé pendant l'envoi est gardé
    if (vivant()) await apresGeste(TEXTES_NEGOCIER.noteEnregistree);
    return true;
  });

  void recharger();
  return { element: bloc.element, depense, liberer: () => { numero += 1; bloc.liberer(); }, recharger: () => recharger() };
}
