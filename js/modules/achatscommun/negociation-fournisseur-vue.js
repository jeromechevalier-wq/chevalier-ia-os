// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026, dessins v2 validés par Jérôme : diapos 3 et 4) : l'AFFICHAGE du cadre « À négocier chez ce fournisseur »
// de LA fiche du fournisseur (règle A53 : une seule fiche pour tous les écrans) avec ses quatre ⓘ, et les petits morceaux réutilisés (lettre en pastille, légende, cellules).
// AUCUN calcul ici : les chiffres viennent de la base (negociation-fournisseur-donnees.js), les mots et les arrondis de negociation-fournisseur.js (pur, testé par node).
// Règles de Jérôme : fournisseurs en lettres A, B, C… avec leur légende ; deux montants partout ; une donnée manquante est DITE : depuis le 02/12/2026, « – » suivi du ⓘ commun
// (`valeurManquante`), la raison entière dans la bulle, jamais de phrase dans la case ; une information (« aucun : c'est le moins cher », « 0 € (au prix du moins cher) ») reste écrite.
// Le cadre garde sa place : il se redessine SUR PLACE (lecture, échec avec « Réessayer », ok), la fiche n'est pas redessinée.
import { texteSansNouvelles, detailSansNouvelles, BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { h, valeurManquante, toast } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { feuilleCommune } from './fenetre-iban.js';
import { phraseBulle } from './donnee-manquante.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { periodeAchats } from './periode.js';
import { TEXTES, modeleFournisseur, bullesSurcout, bullesEconomies, phraseNegociees, enteteMoyen, libelleMoyenTexte, phraseLegende, modeleHistorique, modeleTerminees, TEXTES_TERMINEES } from './negociation-fournisseur.js';
import { rangeeSuivi } from './negociation-fournisseur-suivi.js';
import { modeleAvoirs, rangeeAvoir, totalAvoir } from './negociation-fournisseur-avoir.js';
import { LIBELLE_HAUSSE, RAISONS_MONTANT, hausseFournisseur, hausseArticle, celluleHausse } from './hausse-an.js';
import { creerEncartNegociation } from './negociation-fournisseur-encart.js';
import { fenetreResultat } from './fenetre-resultat.js';
import { TEXTES as TEXTES_NEGOCIER, corpsSuivi, alarmeDeNegociation, lignePrixAvant, discussionDeNegociation } from './a-negocier.js';
import { NEGOCIATION_TERMINEE, etatDepuisNegociation } from './negociations.js';
import { recompterNegociations, recompterHaussesATraiter } from './periode-base.js';

/** La lettre d'un fournisseur en pastille (jamais la lettre seule, jamais sans la feuille de style commune). */
export const pastilleLettre = (lettre, role = 'lettre') => { feuilleCommune(); return h('span', { class: 'cg-lettre', dataset: { role } }, lettre); };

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
      // « aucune dépense sur 12 mois » est une information (elle reste écrite) ; une dépense non lue est un manque : « – ⓘ ».
      h('span', { class: 'nf-legende-depense' }, e.depense ?? (fiables ? `aucune dépense sur ${mois} mois` : valeurManquante(BULLES_CADRE.depenseNonLue, `Dépense de ${e.nom}`)))))),
    fiables ? null : h('p', { class: 'cs-note', dataset: { role: 'lettres-secours' } }, TEXTES.lettresSansDepense));
}

// ------------------------------------------------------------------ Le tableau des articles du cadre
const sous = (t) => (t ? h('span', { class: 'nf-sous' }, t) : null);

function ligneArticle(r) {
  const i = r.inactivite;
  const nouvelles = h('span', { class: 'nf-sous', dataset: { role: 'sans-nouvelles' } }, 'sans nouvelles depuis ',
    i ? [h('span', { class: i.aRelancer ? 'nf-relancer' : null }, texteSansNouvelles(i)), ` · ${detailSansNouvelles(i)}`] : valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'Sans nouvelles depuis'));
  const mc = r.moinsCher;
  // Le même prix (ou la même cause de manque) aux deux calculs ne s'écrit qu'une fois : une seule bulle par cause sur la ligne.
  const moyenManque = mc.moyen.raison && !estInformation(mc.moyen.texte);
  const moyenIdentique = mc.dernier.texte === mc.moyen.texte && (!mc.dernier.raison || moyenManque);
  const cellMc = [
    mc.dernier.raison ? celluleRaison(mc.dernier.texte, 'moins-cher-raison', 'Moins cher ailleurs') : h('span', { dataset: { role: 'moins-cher-dernier' } }, mc.dernier.texte),
    moyenIdentique ? null : moyenManque ? h('span', { class: 'nf-sous', dataset: { role: 'moins-cher-moyen-raison' } }, 'moyen : ', valeurManquante(bulleDeRaison(mc.moyen.texte), 'Moins cher ailleurs, au prix moyen')) : sous(`moyen : ${mc.moyen.texte}`),
  ];
  const montant = (cle, libelle) => {
    const m = r.surcout[cle];
    return h('div', { class: `nf-an nf-an-${cle}`, dataset: { role: `surcout-${cle}`, raison: m.raison ? '1' : '' } },
      m.montant ? h('span', { class: 'nf-chiffre' }, m.montant) : celluleRaison(m.raison, 'surcout-raison', `Surcoût sur un an, ${libelle}`), sous(libelle));
  };
  return h('tr', { dataset: { role: 'ligne-negociation', decision: r.id, article: r.articleId ?? '' } },
    h('th', { scope: 'row', class: 'nf-article' }, h('span', { class: 'nf-nom' }, r.nom), sous(r.depuis), nouvelles),
    h('td', { class: 'nf-droite', dataset: { role: 'dernier-prix' } }, r.dernier.prix ?? valeurManquante(BULLES_CADRE.dernierPrixInconnu, 'Dernier prix'), sous(r.dernier.quand)),
    h('td', { class: 'nf-droite', dataset: { role: 'prix-moyen' } }, r.moyen.prix ?? valeurManquante(BULLES_CADRE.prixMoyenInconnu, 'Prix moyen')),
    h('td', { class: 'nf-droite', dataset: { role: 'moins-cher' } }, cellMc),
    h('td', { class: 'nf-droite' }, montant('dernier', 'dernier prix'), montant('moyen', 'prix moyen')));
}

/** « Hausse sur un an » du fournisseur (le montant de la liste et la somme de ses cartes), à côté de « Avoir envisageable ». */
function totalHausse(hausse) {
  if (hausse === undefined) return null;
  const x = hausse ? hausseFournisseur(hausse.ligne, hausse.details) : { total: null, sansCalcul: 0, raisons: [RAISONS_MONTANT.nonLu] };
  const aDecider = hausse?.ligne?.statuts.a_decider.length ?? 0;
  return h('p', { class: 'nf-avoir-total', dataset: { role: 'hausse-fournisseur' } }, `${LIBELLE_HAUSSE} chez ce fournisseur : `, celluleHausse(x), aDecider ? ` (dont ${aDecider} à décider)` : null);
}
/** La rangée d'un article : sa hausse, comme sur sa carte. */
function rangeeHausse(hausse, r) {
  if (!hausse) return null;
  const statut = Object.entries(hausse.ligne?.statuts ?? {}).find(([, l]) => l.some((a) => String(a.id) === String(r.articleId)))?.[0];
  return h('tr', { dataset: { role: 'hausse-article', decision: r.id } }, h('td', { colSpan: 5, class: 'nf-avoir' }, `${LIBELLE_HAUSSE} : `, celluleHausse(hausseArticle(statut, r.articleId, hausse.details))));
}

function tableauCadre(modele, suivi, avoirs, hausse) {
  return h('div', { class: 'cs-defile' }, h('table', { class: 'nf-table', dataset: { role: 'table-negociation' } },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col' }, 'Article fournisseur'), h('th', { scope: 'col', class: 'nf-droite' }, 'Dernier prix'), h('th', { scope: 'col', class: 'nf-droite' }, enteteMoyen(modele.mois)),
      h('th', { scope: 'col', class: 'nf-droite' }, 'Moins cher ailleurs'), h('th', { scope: 'col', class: 'nf-droite' }, 'Surcoût sur un an'))),
    h('tbody', {}, modele.aNegocier.flatMap((r) => {
      const ligne = suivi.lignes.get(r.id);
      const avoir = rangeeAvoir(avoirs, r.id);
      const rangees = [ligneArticle(r), rangeeHausse(hausse, r), avoir];
      return (ligne ? [...rangees, rangeeSuivi({ ligne, discussions: suivi.discussions, gestes: suivi.gestes })] : rangees).filter(Boolean);
    }))));
}

/** Un montant du cadre (ligne « ≈ 700 € au dernier prix ⓘ ») : le montant ou, sinon, « – ⓘ » (sa raison dans la bulle) ; le ⓘ du calcul suit toujours (il montre le calcul ligne par ligne). */
function ligneMontant({ cle, libelle, montant, raison, bulle, role, suffixe = '' }) {
  return h('span', { class: `nf-montant nf-montant-${cle}`, dataset: { role, raison: montant ? '' : '1' } },
    montant ? h('span', { class: 'nf-chiffre' }, `${montant}${suffixe}`) : celluleRaison(raison ?? 'pas assez de données pour le calculer', `${role}-raison`, `Total ${libelle}`),
    ' ', h('span', { class: 'nf-libelle' }, libelle), ' ', infoBulle(bulle, `voir-calcul-${role}`));
}

/** L'historique (journal 063), rangé par article ; null quand il n'y a rien (base sans la migration, panne, aucun événement) : le cadre reste comme avant. */
function blocHistorique(groupes, tronque) {
  if (!groupes?.length) return null;
  return h('div', { class: 'nf-historique', dataset: { role: 'negociation-historique' } },
    h('p', { class: 'nf-legende-titre' }, 'Historique'),
    groupes.map((g) => h('div', { dataset: { role: 'historique-article', article: g.articleId } },
      h('p', { class: 'nf-nom' }, g.nom),
      h('ul', { class: 'nf-historique-liste' }, g.evenements.map((e) => h('li', { dataset: { role: 'historique-ligne', type: e.type } }, e.phrase))))),
    tronque ? h('p', { class: 'cs-note', dataset: { role: 'historique-tronque' } }, 'Seuls les événements les plus récents sont affichés.') : null);
}

/** Le cadre replié « Négociations terminées » (HTML natif). `etat` : { ouvert } gardé quand le cadre se redessine ; `surChanger` : absent en lecture seule. */
function blocTerminees(entrees, { etat = {}, surChanger = null } = {}) {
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
  const bloc = h('details', { class: 'nf-terminees', open: etat.ouvert === true, dataset: { role: 'negociations-terminees' } },
    h('summary', {}, `${TEXTES_TERMINEES.titre} (${entrees.length})`),
    entrees.length ? h('ul', { class: 'nf-terminees-liste' }, entrees.map(ligne)) : h('p', { class: 'nf-vide', dataset: { role: 'terminees-vide' } }, TEXTES_TERMINEES.vide));
  bloc.addEventListener('toggle', () => { etat.ouvert = bloc.open; });
  return bloc;
}

// ------------------------------------------------------------------ Le cadre
/**
 * Crée le cadre : { element, dessiner(p), liberer() }. `element` est une <section> qui GARDE sa place ; `dessiner` la remplit sur place selon `p.etat` :
 *   'lecture' : « Lecture des négociations… » ; 'echec' : « Les négociations n'ont pas pu être lues. » + « Réessayer » ; 'ok' : le cadre complet (`p.modele`, de modeleFournisseur).
 * `p` : { etat, modele, fournisseurId, surReessayer(), periodeMois, lignes (Map décision → ligne), discussions, gestes (ou null : lecture seule), zoneContact (boutons et encart, ou null), terminees (modeleTerminees), terminaison ({ etat, surChanger }) }.
 * `ecran` (blocs repliables, dessins du 05/12/2026) : le type d'écran qui retient ouvert / fermé ; le cadre est alors un bloc repliable du gabarit commun (js/os/bloc-repliable.js), replié au départ,
 * avec son résumé sur la ligne du titre (« · 3 en cours »). Sans `ecran` (détail du Tableau de bord), le cadre reste celui d'avant, toujours ouvert.
 */
export function creerBlocNegociation({ ecran = null, ouvertParDefaut = false } = {}) {
  feuilleCommune();
  const repliable = ecran ? creerBlocRepliable({ ecran, cle: 'negociation', titre: TEXTES.titreCadre, ouvertParDefaut, role: 'negociation-fiche' }) : null;
  const element = repliable ? repliable.element : h('section', { class: 'nf-cadre', 'aria-label': TEXTES.titreCadre, dataset: { role: 'negociation-fiche' } });
  const liberer = () => {};
  /** Pose le cadre : `corps` (les enfants sous le titre), `resume` (la ligne du titre quand le bloc est replié ; ignoré sans ecran). */
  function poser(info, corps, resume) {
    if (repliable) { repliable.mettre({ info, resume, corps: corps.filter(Boolean) }); return; }
    element.replaceChildren(h('div', { class: 'nf-entete' }, h('h3', { class: 'nf-titre' }, TEXTES.titreCadre), ' ', info), ...corps.filter(Boolean));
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
    const surcouts = bullesSurcout(m);
    const economies = bullesEconomies(m.lignesNegociees, { mois: m.mois, totaux: { dernier: m.economies.brutDernier, moyen: m.economies.brutMoyen } });
    const mois = p.periodeMois ?? periodeAchats();
    const enfants = [];
    if (m.nbANegocier === 0) {
      enfants.push(h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES.videANegocier), totalHausse(p.hausse), p.zoneContact);
    } else {
      enfants.push(
        h('div', { class: 'nf-resume', dataset: { role: 'negociation-resume' } },
          h('span', { class: 'nf-resume-tete' }, `${m.nbANegocier} ${m.nbANegocier > 1 ? 'articles' : 'article'} · surcoût sur un an :`),
          h('span', { class: 'nf-montants' },
            ligneMontant({ cle: 'dernier', libelle: 'au dernier prix', montant: m.surcout.dernier, raison: m.surcout.raisonDernier, bulle: surcouts.dernier, role: 'surcout-dernier-total' }),
            ligneMontant({ cle: 'moyen', libelle: libelleMoyenTexte(m.mois), montant: m.surcout.moyen, raison: m.surcout.raisonMoyen, bulle: surcouts.moyen, role: 'surcout-moyen-total' }))),
        m.surcout.nbSansMontant > 0 ? h('p', { class: 'nf-vide', dataset: { role: 'negociation-sans-montant' } }, `${m.surcout.nbSansMontant} ${m.surcout.nbSansMontant > 1 ? 'articles sans montant' : 'article sans montant'} : pas assez de données pour le calculer`) : null,
        totalHausse(p.hausse),
        totalAvoir(p.avoirs),
        legendeCadre(m.legende, { fiables: m.lettresFiables, mois }),
        p.zoneContact,
        tableauCadre(m, { lignes: p.lignes ?? new Map(), discussions: p.discussions, gestes: p.gestes }, p.avoirs, p.hausse));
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
    enfants.push(blocTerminees(p.terminees ?? [], p.terminaison), blocHistorique(p.historique, p.historiqueTronque));
    // Le chiffre clé qui reste visible bloc replié : le nombre d'articles à négocier (rien n'est perdu en repliant).
    poser(info, enfants, m.nbANegocier === 0 ? 'aucun article' : `${m.nbANegocier} en cours`);
  }
  return { element, dessiner, liberer };
}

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
  // « Contacter le fournisseur » groupé et « Préparer l'appel » : seulement quand l'hôte fournit les gestes.
  const encart = gestes ? creerEncartNegociation({ gestes, vivant, apresEcriture: async () => {
    void recompterNegociations();
    surGeste?.();
    if (!(await recharger({ silencieux: true })) && vivant()) toast('La liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
  } }) : null;

  function dessinerLecture() {
    const r = dernier;
    const modele = modeleFournisseur({ fournisseurId, lignes: r.lignes, totaux: r.totaux, calculs: r.calculs, fournisseurDe: r.fournisseurDe ?? null, lettres: r.lettres, lettresFiables: r.lettresFiables, journal: r.journal });
    const lignes = new Map(r.lignes.map((l) => [l.decision_id, l]));
    bloc.dessiner({
      zoneContact: encart?.dessiner({ modele, lignes, discussions: r.discussions, nom: r.nom }) ?? null,
      etat: 'ok', modele, fournisseurId, surReessayer: () => recharger(), periodeMois: r.mois, historique: modeleHistorique(r.journal?.evenements, r.lignes), historiqueTronque: r.journal?.tronque,
      lignes, discussions: r.discussions,
      avoirs: modeleAvoirs(modele.aNegocier, r.avoirs),
      hausse: r.hausse,
      terminees: modeleTerminees(r.lignes, r.discussions), terminaison: { etat: terminees, surChanger: gestes ? changer : null },
      gestes: gestes ? { brouillons, surResultat: noter, surSuivi: noterNote } : null,
    });
  }
  /** `silencieux` (après un geste) : le cadre reste affiché pendant la relecture ; rend false si elle échoue. */
  async function recharger({ silencieux = false } = {}) {
    const mien = ++numero;
    if (!silencieux) bloc.dessiner({ etat: 'lecture', fournisseurId });
    let r = null;
    try { r = await lire(fournisseurId); } catch (e) { console.warn('Négociations du fournisseur : lecture impossible', e?.code ?? e?.message); r = null; }
    if (!vivant() || mien !== numero) return true;
    if (!r) { if (!silencieux) bloc.dessiner({ etat: 'echec', fournisseurId, surReessayer: () => recharger() }); return false; }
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
    else { brouillons.delete(ligne.decision_id); await apresGeste(TEXTES_NEGOCIER.resultatEnregistre, [recompterNegociations, recompterHaussesATraiter]); }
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
  return { element: bloc.element, liberer: () => { numero += 1; bloc.liberer(); }, recharger: () => recharger() };
}

export { phraseLegende };
