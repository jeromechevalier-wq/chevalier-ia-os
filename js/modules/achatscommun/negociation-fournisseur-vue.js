// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026) : l'AFFICHAGE du cadre « Négociations chez ce fournisseur » de LA fiche du fournisseur (règle A53 :
// une seule fiche pour tous les écrans). Depuis la PR N3 (11/12/2026, dessins « parcours complet ») : une phrase (« Leurs hausses te coûtent environ X € par an »), « Contacter le fournisseur »
// (contacts, « Pour toi seulement », message à copier), les articles en cours, la note d'un appel avec les prix, les nouvelles hausses (Négocier / Accepter), puis « Négociations terminées » et
// « Historique » repliés. Le CORPS du cadre est dessiné par negociation-fournisseur-simple-vue.js (son état : brouillon, panneaux ouverts) ; ce fichier garde le cadre, la lecture et « Négociations terminées ».
// AUCUN calcul ici : les chiffres viennent de la base (negociation-fournisseur-donnees.js), les mots et les arrondis de negociation-fournisseur.js (pur, testé par node).
// Règles de Jérôme : les autres fournisseurs sont écrits par leur nom court (plus de lettres dans ce cadre) ; deux montants de surcoût ; une donnée manquante est DITE : « – » suivi du ⓘ commun
// (`valeurManquante`), la raison entière dans la bulle ; UNE cause = UN seul « – ⓘ » pour le groupe de cases qu'elle vide ; une information (« aucun : c'est le moins cher ») reste écrite.
// Le cadre garde sa place : il se redessine SUR PLACE (lecture, échec avec « Réessayer », ok), la fiche n'est pas redessinée.
import { h, iconeInfo, valeurManquante, toast } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { feuilleCommune } from './feuille-commune.js';
import { phraseBulle } from './donnee-manquante.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { periodeAchats } from './periode.js';
import { TEXTES, modeleFournisseur, bullesEconomies, phraseNegociees, libelleMoyenTexte, legendeLettres, modeleTerminees, TEXTES_TERMINEES } from './negociation-fournisseur.js';
import { modeleAvoirs } from './negociation-fournisseur-avoir.js';
import { creerCorpsSimple } from './negociation-fournisseur-simple-vue.js';
import { modeleContacts } from './negociation-fournisseur-simple.js';
import { fenetreResultat } from './fenetre-resultat.js';
import { TEXTES as TEXTES_NEGOCIER, alarmeDeNegociation, lignePrixAvant, discussionDeNegociation } from './a-negocier.js';
import { NEGOCIATION_TERMINEE, etatDepuisNegociation } from './negociations.js';
import { recompterNegociations, recompterHaussesATraiter } from './periode-base.js';
import { appliquerEvidence } from './negociation-evidence.js';
import { TEXTES_CARTE_FICHE, TEXTES_ECRAN, resumeCarteFiche } from './negociation-fournisseur-ecran.js';
import { adresseNegociationsFournisseur } from './onglet-fournisseur-liens.js';
import { lien } from '../../os/router.js';

/** La bulle du « – ⓘ » de la ligne « Contacts » de la fiche quand aucun contact n'est saisi (20/12/2026 : les contacts se gèrent dans l'écran Négociations du fournisseur, plus « plus haut » dans la fiche). */
export const BULLE_AUCUN_CONTACT = 'Aucun contact saisi : ajoute-le avec « Contacter le fournisseur », dans les négociations de ce fournisseur.';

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

/**
 * « Négociations terminées » : sans aucune, une simple phrase ; sinon un tiroir replié avec les économies obtenues en tête, puis la liste. `enTete` : un contenu en plus avant les économies.
 * `terminaison` : { etat: { ouvert }, surChanger (absent en lecture seule) }.
 */
function blocTerminees(entrees, m, { etat = {}, surChanger = null } = {}, enTete = null) {
  // NG3 : le tiroir « Négociations terminées (N) » est TOUJOURS là, même à (0) : la phrase « Aucune négociation terminée… » est DANS le tiroir (on sait où chercher).
  if (!entrees.length) {
    return tiroir({ classe: 'nf-terminees', role: 'negociations-terminees', titre: `${TEXTES_TERMINEES.titre} (0)`, etat }, h('p', { class: 'nf-vide', dataset: { role: 'terminees-vide' } }, TEXTES_TERMINEES.vide));
  }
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
      surChanger && t.modifiable ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'changer-resultat', decision: t.id }, onclick: () => surChanger(t) }, TEXTES_TERMINEES.changer) : null,
      surChanger && t.correctionBloquee ? h('p', { class: 'nf-sous', dataset: { role: 'correction-impossible' } }, `${TEXTES_TERMINEES.changer} : `, valeurManquante(t.correctionBloquee, TEXTES_TERMINEES.changer)) : null);
  };
  return tiroir({ classe: 'nf-terminees', role: 'negociations-terminees', titre: `${TEXTES_TERMINEES.titre} (${entrees.length})`, etat },
    enTete, obtenues, h('ul', { class: 'nf-terminees-liste' }, entrees.map(ligne)));
}

/** Le champ qui a le focus dans `racine` (note, prix, contact…) le garde, avec sa sélection, quand le cadre se redessine : rend la fonction qui le remet. */
function retenirFocus(racine) {
  const actif = document.activeElement;
  if (!actif || actif === document.body || !racine.contains(actif) || !('selectionStart' in actif)) return () => {};
  const { role, decision, champ } = actif.dataset;
  const debut = actif.selectionStart, fin = actif.selectionEnd;
  return () => {
    const sel = [role ? `[data-role="${role}"]` : '', decision ? `[data-decision="${decision}"]` : '', champ ? `[data-champ="${champ}"]` : ''].join('');
    const cible = sel ? racine.querySelector(sel) : null;
    if (!cible || cible === document.activeElement) return;
    cible.focus({ preventScroll: true });
    try { cible.setSelectionRange(debut, fin); } catch { /* type sans sélection */ }
  };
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
  /** Pose le cadre : `corps` (les enfants sous le titre), `resume` (sur la ligne du titre). */
  function poser(info, corps, resume) {
    if (repliable) { repliable.mettre({ info, resume, corps: corps.filter(Boolean) }); return; }
    element.replaceChildren(h('div', { class: 'nf-entete' }, h('h3', { class: 'nf-titre' }, TEXTES.titreCadre), ' ', info,
      typeof resume === 'string' ? h('span', { class: 'nf-libelle', dataset: { role: 'bloc-resume' } }, resume) : null), ...corps.filter(Boolean)); // le résumé est sur sa propre ligne, sous le titre : pas de « · » en tête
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
    if (p.etat !== 'ok' || !p.modele || !p.rendreSimple) {
      poser(info, [h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'negociation-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTES.erreurCadre, ' ', reessayer(p))], resumeManque());
      return;
    }
    // NG3 : le cadre n'est plus replié d'office quand il est vide (« rien à négocier » se lit d'un coup d'œil dans l'écran lui-même) ; la personne garde la main sur le repli.
    const { enfants, resume } = p.rendreSimple();
    poser(info, enfants, resume);
  }
  return { element, dessiner, liberer };
}

/**
 * La CARTE « Négociations » de la fiche d'un fournisseur (décision de Jérôme du 20/12/2026 : « les négociations, c'est dans la partie Négociations ; la fiche peut en parler pour résumer vite fait ») :
 * UNE ligne (« 3 en cours · 3 hausses à décider · 3 494 € / an en jeu », ou « Aucune négociation en cours ») et le lien « Ouvrir les négociations de ce fournisseur → ».
 * Même forme que `creerBlocNegociation` ({ element, dessiner(p), liberer }) : la lecture et les chiffres sont ceux de l'écran Négociations (un seul calcul, `deuxChiffres`).
 * Le lien est TOUJOURS là (lecture en cours ou en échec comprise) : on peut toujours aller négocier.
 */
export function creerCarteNegociations({ fournisseurId }) {
  feuilleCommune();
  const element = h('section', { class: 'nf-carte-fiche', 'aria-label': TEXTES_CARTE_FICHE.titre, dataset: { role: 'carte-negociations' } });
  const ouvrir = () => h('a', { class: 'ct-lien nf-carte-fiche-lien', href: lien(adresseNegociationsFournisseur(fournisseurId)), dataset: { role: 'ouvrir-negociations' } }, TEXTES_CARTE_FICHE.lien);
  const poser = (etat, ...phrase) => {
    element.dataset.etat = etat;
    element.replaceChildren(h('h3', { class: 'nf-carte-fiche-titre' }, TEXTES_CARTE_FICHE.titre), h('p', { class: etat === 'echec' ? 'nf-carte-fiche-phrase cs-erreur' : 'nf-carte-fiche-phrase', role: etat === 'echec' ? 'alert' : 'status', dataset: { role: etat === 'echec' ? 'negociation-erreur' : 'carte-negociations-phrase' } }, ...phrase), ouvrir());
  };
  const echec = (p) => poser('echec', h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTES.erreurCadre, ' ', // la même phrase et le même style d'erreur que le cadre complet (rouge, role alert, ⚠, « Réessayer »)
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-negociation' }, onclick: () => p.surReessayer?.() }, TEXTES.reessayer));
  function dessiner(p) {
    if (p.etat === 'lecture') { poser('lecture', TEXTES_CARTE_FICHE.lecture); return; }
    if (p.etat !== 'ok' || !p.rendreSimple) { echec(p); return; }
    let r = null;
    try { r = resumeCarteFiche(p.rendreSimple().carte); } catch (e) { console.warn('Négociations : la carte n’a pas pu être dessinée', e?.message); echec(p); return; }
    if (r.rien) { poser('vide', TEXTES_CARTE_FICHE.aucune); return; }
    const morceaux = [...r.parties];
    if (r.aDeciderManque) morceaux.push([`${TEXTES_CARTE_FICHE.libelleADecider} : `, valeurManquante(r.aDeciderManque, TEXTES_CARTE_FICHE.libelleADecider)]);
    if (r.enJeu) morceaux.push(r.enJeu.texte ? [h('strong', {}, r.enJeu.texte), r.enJeu.bulle ? [' ', iconeInfo(r.enJeu.bulle, TEXTES_CARTE_FICHE.libelleEnJeu)] : null]
      : [valeurManquante(r.enJeu.manque, TEXTES_CARTE_FICHE.libelleEnJeu), `${TEXTES_ECRAN.parAn}${TEXTES_CARTE_FICHE.enJeu}`]);
    poser('ok', ...morceaux.flatMap((m, i) => (i ? [' · ', m] : [m])));
  }
  return { element, dessiner, liberer: () => {} };
}

/** Le libellé de la ligne de la fiche (bloc « Détails »). */
export const libelleDepense = (mois) => `Dépensé sur ${mois} mois`;

/**
 * Le cadre AVEC sa lecture : { element, liberer, recharger }. `lire(fournisseurId)` rend ce que lit negociation-fournisseur-donnees.js (lève une erreur si les négociations sont illisibles).
 * La lecture part à la création ; le cadre dit « Lecture… » puis se redessine sur place ; une réponse tardive d'un écran quitté (`vivant()` faux) ou d'une lecture dépassée est ignorée.
 * `gestes` (facultatif, negociation-fournisseur-gestes.js) : contact, suivi et résultat article par article ; sans lui le cadre est en lecture seule. `surGeste()` : l'hôte relit ses propres chiffres.
 */
export function creerCadreNegociation({ fournisseurId, lire, vivant = () => true, ecran = null, ouvertParDefaut = false, gestes = null, surGeste = null, forme = 'ecran' }) {
  // `forme: 'carte'` (fiche du fournisseur, 20/12/2026) : la même lecture, résumée en une carte avec le lien vers l'écran Négociations de ce fournisseur ; aucun geste.
  const bloc = forme === 'carte' ? creerCarteNegociations({ fournisseurId }) : creerBlocNegociation({ ecran, ouvertParDefaut });
  let numero = 0;
  let dernier = null; // la dernière lecture réussie
  const enCours = new Set(); // décisions dont un geste est déjà ouvert (double clic)
  const terminees = { ouvert: false }; // « Négociations terminées » reste ouvert quand le cadre se redessine
  const historiqueEtat = { ouvert: false }; // « Historique » aussi
  // « Dépensé sur N mois » (la dépense de CE fournisseur, avant dans la légende du cadre) : la fiche la pose dans son bloc « Détails », le cadre la remplit à chaque lecture.
  const depense = h('span', { dataset: { role: 'depense-fournisseur' } }, '…');
  // « Contacts » de la fiche (à la place du champ « E-mail », D10) : le principal en résumé ; la gestion se fait dans « Contacter le fournisseur ».
  const contacts = h('span', { dataset: { role: 'contacts-fiche' } }, '…');
  function remplirContacts(r) {
    const m = modeleContacts(r?.contacts);
    if (!m.lu) { contacts.replaceChildren(valeurManquante(r?.contacts?.lecture === 'absente' ? 'Pas disponible pour l’instant.' : 'Pas disponible pour l’instant : les contacts n’ont pas pu être lus.', 'Contacts')); return; }
    if (!m.contacts.length) { contacts.replaceChildren(valeurManquante(BULLE_AUCUN_CONTACT, 'Contacts')); return; } // « – ⓘ » : la ligne reste et dit pourquoi
    const p0 = m.contacts[0];
    const ligne = (c) => [c.nom, c.telephone, c.email].filter(Boolean).join(' · ') || 'Contact sans détail';
    // Plusieurs contacts : « (+ 1 autre) » se déplie (HTML natif) et montre la liste ; la gestion complète reste dans « Contacter le fournisseur ».
    // Un seul contact : rien après lui (`replaceChildren(texte, null)` écrivait le mot « null » à la suite de l'adresse).
    contacts.replaceChildren(ligne(p0), ...(m.contacts.length > 1
      ? [h('details', { class: 'nf-contacts-plus', dataset: { role: 'contacts-autres' } }, h('summary', {}, ` (+ ${m.contacts.length - 1} autre${m.contacts.length > 2 ? 's' : ''})`),
        h('ul', { class: 'nf-contacts-liste' }, m.contacts.slice(1).map((c) => h('li', {}, ligne(c)))))]
      : []));
  }
  function remplirDepense(r) {
    const texte = r?.lettresFiables ? legendeLettres([fournisseurId], r.lettres)[0]?.depense ?? null : null;
    depense.replaceChildren(texte ?? (r?.lettresFiables ? `aucune dépense sur ${r.mois ?? periodeAchats()} mois` : valeurManquante(BULLES_CADRE.depenseNonLue, 'Dépensé')));
    const libelle = depense.closest('[data-ligne="depense"]')?.querySelector('dt, [data-role="depense-libelle"]');
    if (libelle && r?.mois) libelle.textContent = libelleDepense(r.mois);
  }
  // Le corps du cadre (contacts, message, en cours, nouvelles hausses, note d'appel, terminées, historique) : son état (brouillon de la note et des prix) vit ici, par fournisseur.
  const corps = creerCorpsSimple({ fournisseurId, gestes, vivant, repeindre: () => { if (dernier && vivant()) dessinerLecture(); }, recharger: (o) => recharger(o), surGeste: (o = {}) => { void recompterNegociations(); if (o.recompter) void recompterHaussesATraiter(); surGeste?.(); },
    changer: (t) => changer(t), terminees, historiqueEtat, aides: { blocTerminees, tiroir, comparaison, celluleRaison, contenuBulle, estInformation } });

  function dessinerLecture() {
    const r = dernier;
    const modele = modeleFournisseur({ fournisseurId, lignes: r.lignes, totaux: r.totaux, calculs: r.calculs, fournisseurDe: r.fournisseurDe ?? null, lettres: r.lettres, lettresFiables: r.lettresFiables, nomsCourts: r.nomsCourts ?? null, periode: r.mois ?? null, journal: r.journal });
    remplirDepense(r);
    remplirContacts(r);
    const lignes = new Map(r.lignes.map((l) => [l.decision_id, l]));
    const termineesModele = modeleTerminees(r.lignes, r.discussions);
    const gardeFocus = retenirFocus(bloc.element);
    bloc.dessiner({
      etat: 'ok', modele, fournisseurId, surReessayer: () => recharger(),
      rendreSimple: () => corps.rendre(r, { modele, lignes, terminees: termineesModele }),
      avoirs: modeleAvoirs(modele.aNegocier, r.avoirs),
    });
    gardeFocus();
    appliquerEvidence(bloc.element); // ancienne adresse d'une décision : sa ligne est mise en évidence
  }
  /** `silencieux` (après un geste) : le cadre reste affiché pendant la relecture ; rend false si elle échoue. */
  async function recharger({ silencieux = false } = {}) {
    const mien = ++numero;
    if (!silencieux) bloc.dessiner({ etat: 'lecture', fournisseurId });
    let r = null;
    try { r = await lire(fournisseurId); } catch (e) { console.warn('Négociations du fournisseur : lecture impossible', e?.code ?? e?.message); r = null; }
    if (!vivant() || mien !== numero) return true;
    if (!r) { if (!silencieux) { remplirDepense(null); remplirContacts(null); bloc.dessiner({ etat: 'echec', fournisseurId, surReessayer: () => recharger() }); } return false; }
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
    else { terminees.ouvert = true; await apresGeste(TEXTES_NEGOCIER.resultatEnregistre, [recompterNegociations, recompterHaussesATraiter]); }
    return true;
  });
  /** « Changer le prix » d'une négociation terminée : la même fenêtre, pré-remplie. Sans v_discussions (base sans 052), la négociation est reconstruite depuis v_negociations. */
  const changer = (t) => noter(t.ligne, t.discussion ?? discussionDeNegociation({ ...t.ligne, etat_discussion: etatDepuisNegociation(t.ligne), discussion: null }));
  void recharger();
  return { element: bloc.element, depense, contacts, liberer: () => { numero += 1; bloc.liberer(); }, recharger: () => recharger() };
}
