// Gabarit « document → étiquettes » (PR G, spec Courrier V1 §5.2 et critères G.1 à G.13, 03/12/2026) : l'écran de tri « une pièce à la fois », commun au Courrier
// (lecteur d'e-mail, PR 8) et, plus tard, à l'écran d'une facture ouverte. Il n'est branché sur AUCUN module dans cette PR : rien ne change pour l'utilisateur.
// À gauche : ce que rend le LECTEUR donné (texte ou élément) ; à droite : la proposition, « Valider » (jaune, le seul) et « Corriger ▾ » (menu des étiquettes données) ;
// en haut : le titre, la pastille d'état et le navigateur « ‹ N sur M › » (touches ← →). États : chargement, vide, erreur du lecteur avec « Réessayer ».
// Il n'écrit rien lui-même : « Valider » appelle le rappel donné ; chaque ouverture, choix et validation passe par le rappel `journaliser`. Aucun appel réseau, aucun stockage.
// Les textes donnés sont toujours posés comme du texte (jamais d'HTML injecté). Un lecteur qui rend un ÉLÉMENT est posé tel quel : le lecteur (celui de l'e-mail,
// PR 8, comme les suivants) fabrique ses éléments avec h() et des nœuds texte, JAMAIS en interprétant du HTML reçu (le corps d'un e-mail est du texte). Pas de version téléphone : la même mise en page, rétrécie, sur un petit écran.
import { h, icone, remplir, ouvrirMenu, valeurManquante, iconeInfo } from '../../os/ui.js';
import {
  TEXTES, optionsConnues, etiquettesValides, propositionValide, raisonSansProposition, etatInitial, choisir, etiquetteAValider, validerPossible,
  debutValidation, validationReussie, validationEchouee, messageErreur, lienSur, ligneProposition, etatNavigation, sensDeTouche, renduVide, champLibreValide, champLibreVisible,
} from './document-etiquettes-logique.js';

/** La feuille de style du gabarit, ajoutée au premier usage (index.html reste inchangé). */
export function feuilleGabarit() {
  if (typeof document === 'undefined' || document.querySelector('link[data-document-etiquettes]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/document-etiquettes.css', import.meta.url).href;
  l.dataset.documentEtiquettes = '1';
  document.head.append(l);
}

/** Un contenu donné : un élément est posé tel quel, tout le reste devient du texte. */
const contenu = (v) => (v instanceof Node ? v : (v === null || v === undefined ? '' : String(v)));

/**
 * Monte le gabarit dans `conteneur`. Options (OPTIONS_GABARIT, toutes facultatives) :
 *  - titre (texte), etat ({ libelle, classe }), retour ({ href, libelle }) : le haut de l'écran ;
 *  - nomDocument (texte ou élément) : en tête du cadre de droite ;
 *  - lecteur() : rend (ou promet) le document à montrer à gauche, texte ou élément ; absent = cas vide (texteVide) ; une erreur = cas d'erreur (texteErreur + « Réessayer ») ;
 *  - proposition ({ etiquette, libelle?, raison, raisonManquante?: { avant, pourquoi, texte? } : « avant – ⓘ » quand la raison n'est pas connue, « texte ⓘ » si donné }) ; sans étiquette = « Pas de proposition » avec la raison donnée ;
 *  - etiquettes ([{ id, libelle }]) : le menu « Corriger », rien d'écrit en dur ;
 *  - rangement ({ etiquette, texte, lien }) : la pièce est déjà validée ;
 *  - valider(etiquette) : rappel (peut promettre { texte, lien: { libelle, href } }) ; une erreur s'affiche sous les boutons ;
 *  - champLibre ({ etiquettes: [ids], libelle, precision?, longueurMax?, compteur?(n, max) }) : une phrase facultative au-dessus des boutons, seulement quand l'étiquette à valider est l'une
 *    de celles-là ; valider(etiquette, saisie) la reçoit alors telle que tapée. Le journal ne la reçoit jamais ;
 *  - navigation ({ position, total, precedent(), suivant() }) : le navigateur « N sur M » ; absent = pas de navigateur ;
 *  - journaliser(evenement) : { type: 'ouverture' | 'choix' | 'validation', etiquette? } ;
 *  - (PR 8 du Courrier) echecRangement ({ texte }) + reessayer() : le tri est écrit mais son rangement a échoué : le texte et « Réessayer » s'affichent sous les boutons ; reessayer() se comporte comme valider() ;
 *  - (PR 8) corrigerBloque ({ texte }) : « Corriger » grisé avec une bulle ⓘ ; le résultat de valider() peut le faire aussi (`bloquerCorriger`) ;
 *  - (PR 8) detail (texte ou élément) : la zone « Détail » sous le cadre ; messageInitial (texte) : message affiché d'entrée sous les boutons.
 * Rend { element, recharger(), actualiserNavigation(navigation), actualiserEtat({ libelle, classe }), detruire() }.
 */
export function monterDocumentEtiquettes(conteneur, options = {}) {
  feuilleGabarit();
  const o = optionsConnues(options);
  const etiquettes = etiquettesValides(o.etiquettes);
  const proposition = o.proposition ?? null;
  let nav = etatNavigation(o.navigation);
  const rappelValider = typeof o.valider === 'function';
  const boutonsNav = {};
  let texteNav = null;
  let elementNav = null;
  let pastille = null;
  let fermerMenu = null;
  let etat = etatInitial(o.rangement, o.messageInitial);
  const champLibre = champLibreValide(o.champLibre);
  let saisie = ''; // le cadre est redessiné à chaque choix : la phrase tapée vit ici, pas dans le champ
  let vivant = true;
  let numeroLecture = 0;
  let ouvert = false;

  const journal = (evenement) => {
    if (typeof o.journaliser !== 'function') return;
    try { o.journaliser(Object.freeze({ ...evenement })); } catch (e) { console.warn('Journal du tri : rappel en échec', e?.message ?? e); }
  };

  const racine = h('section', { class: 'de-gabarit', dataset: { role: 'document-etiquettes' } });
  const corps = h('div', { class: 'de-corps', dataset: { role: 'de-corps' } });
  racine.append(dessinerTete(), corps);
  conteneur.replaceChildren(racine);

  // ------------------------------------------------------------ haut : titre, état, navigateur
  function dessinerTete() {
    const retour = o.retour && lienSur(o.retour.href)
      ? h('a', { class: 'bouton-icone de-retour', href: lienSur(o.retour.href), 'aria-label': String(o.retour.libelle || TEXTES.retour), dataset: { action: 'retour' } }, icone('chevron-left', { taille: 18 }))
      : null;
    pastille = o.etat?.libelle ? h('span', { class: `badge ${o.etat.classe ? String(o.etat.classe) : 'badge-attention'} de-etat`, dataset: { role: 'de-etat' } }, String(o.etat.libelle)) : null;
    const gauche = h('div', { class: 'de-titre-zone' },
      h('h1', { class: 'de-titre', dataset: { role: 'de-titre' } }, retour, h('span', {}, contenu(o.titre))),
      pastille);
    return h('header', { class: 'de-tete' }, gauche, dessinerNavigation());
  }

  function dessinerNavigation() {
    if (!nav) return null;
    const bouton = (sens, nomIcone, libelle, actif) => {
      boutonsNav[sens] = h('button', {
        type: 'button', class: 'bouton-icone de-nav-bouton', 'aria-label': libelle, title: libelle, disabled: !actif, dataset: { action: `nav-${sens}` },
        onclick: () => aller(sens),
      }, icone(nomIcone, { taille: 16 }));
      return boutonsNav[sens];
    };
    texteNav = h('span', { class: 'de-nav-texte', dataset: { role: 'de-nav-texte' } }, nav.texte);
    elementNav = h('nav', { class: 'de-navigation', 'aria-label': TEXTES.navigation, dataset: { role: 'de-navigation' } },
      bouton('precedent', 'chevron-left', TEXTES.precedent, nav.precedent),
      texteNav,
      bouton('suivant', 'chevron-right', TEXTES.suivant, nav.suivant));
    return elementNav;
  }

  /** Le navigateur change sans remonter le gabarit (après un « Valider », le total baisse : Courrier PR 8, critère 8.9). Sans navigateur au départ, rien ne s'ajoute. */
  function actualiserNavigation(navigation) {
    o.navigation = navigation;
    nav = etatNavigation(navigation);
    if (elementNav) elementNav.hidden = !nav; // plus de pièce à valider : le navigateur disparaît
    if (texteNav && nav) { texteNav.textContent = nav.texte; majNavigation(); }
  }

  /** La pastille d'état du haut change sans remonter le gabarit (après un « Valider » : « À valider » devient « Rangé dans … »). */
  function actualiserEtat(e) {
    if (!pastille || !e?.libelle) return;
    pastille.textContent = String(e.libelle);
    pastille.className = `badge ${e.classe ? String(e.classe) : 'badge-attention'} de-etat`;
  }

  /** Les flèches se grisent pendant un « Valider » en cours (on ne quitte pas une pièce dont le rangement n'a pas encore répondu). */
  function majNavigation() {
    const n = etatNavigation(o.navigation, { enCours: etat.enCours });
    if (!n) return;
    for (const sens of ['precedent', 'suivant']) if (boutonsNav[sens]) boutonsNav[sens].disabled = !n[sens];
  }

  function aller(sens) {
    if (!vivant) return;
    const n = etatNavigation(o.navigation, { enCours: etat.enCours });
    if (!n || !n[sens]) return;
    o.navigation[sens]();
  }

  const surTouche = (e) => {
    if (!vivant || e.defaultPrevented) return; // une poignée ou un champ qui a déjà pris la flèche la garde
    if (!racine.isConnected) { detruire(); return; }
    if (!etatNavigation(o.navigation)) return;
    const cible = e.target;
    const saisieActive = Boolean(cible && (cible.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName)));
    const menuOuvert = Boolean(document.querySelector('.menu-pop, dialog[open], [role="dialog"]'));
    const sens = sensDeTouche(e, { saisieActive, menuOuvert, enCours: etat.enCours });
    if (!sens) return;
    e.preventDefault();
    aller(sens);
  };
  if (nav) document.addEventListener('keydown', surTouche); // jamais ajouté sans navigateur au départ

  // ------------------------------------------------------------ corps : chargement, vide, erreur, document
  function etatChargement() {
    return h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'chargement' } }, h('p', {}, TEXTES.chargement));
  }
  function etatVide() {
    return h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, contenu(o.texteVide || TEXTES.vide)));
  }
  function etatErreur() {
    return h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } },
      h('p', { class: 'de-erreur-texte' }, icone('triangle-alert', { taille: 18 }), contenu(o.texteErreur || TEXTES.erreurLecteur)),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => recharger() },
        icone('refresh-cw', { taille: 16 }), TEXTES.reessayer));
  }

  async function recharger() {
    if (!vivant) return;
    const n = ++numeroLecture;
    if (typeof o.lecteur !== 'function') { remplir(corps, etatVide()); return; }
    remplir(corps, etatChargement());
    let rendu;
    try {
      rendu = await o.lecteur();
    } catch (e) {
      if (!vivant || n !== numeroLecture) return;
      console.warn('Lecteur du document : échec', e?.message ?? e);
      remplir(corps, etatErreur());
      return;
    }
    if (!vivant || n !== numeroLecture) return;
    if (renduVide(rendu)) { remplir(corps, etatVide()); return; }
    const zoneDocument = h('div', { class: 'carte-section de-document', dataset: { role: 'de-document' } }, contenu(rendu));
    cadre = h('aside', { class: 'carte-section de-proposition', dataset: { role: 'de-proposition' } });
    remplir(corps, h('div', { class: 'de-grille', dataset: { role: 'de-grille' } }, zoneDocument, cadre));
    dessinerCadre();
    if (!ouvert) { ouvert = true; journal({ type: 'ouverture' }); }
  }

  // ------------------------------------------------------------ cadre de droite : proposition, boutons, résultat
  let cadre = null;
  let boutonCorriger = null;

  function dessinerCadre() {
    if (!cadre) return;
    const ligne = ligneProposition(etat, proposition, etiquettes);
    const p = propositionValide(proposition);
    const valeur = ligne.sansProposition
      ? h('span', { class: 'de-sans-proposition', dataset: { role: 'de-sans-proposition' } }, TEXTES.pasDeProposition)
      : h('span', { class: 'badge badge-calcule de-etiquette', dataset: { role: 'de-etiquette' } }, ligne.etiquette);
    let raison = null;
    if (ligne.raison) {
      if (ligne.sansProposition) {
        const r = raisonSansProposition(proposition);
        raison = r ? h('p', { class: 'de-raison', dataset: { role: 'de-raison' } }, r)
          : h('p', { class: 'de-raison', dataset: { role: 'de-raison' } }, valeurManquante(TEXTES.raisonSansPropositionAbsente, 'Raison'));
      } else if (p) {
        const m = p.raisonManquante;
        const absente = !m ? valeurManquante(TEXTES.raisonAbsente, 'Raison')
          : (m.texte ? [String(m.texte), ' ', iconeInfo(m.pourquoi, 'Raison')] : [String(m.avant ?? ''), valeurManquante(m.pourquoi, 'Raison')]);
        raison = h('p', { class: 'de-raison', dataset: { role: 'de-raison' } }, p.raison ?? absente);
      }
    }
    const champ = champLibreVisible(etat, proposition, champLibre) ? dessinerChampLibre() : null;
    const possible = validerPossible(etat, proposition, { rappel: rappelValider });
    const boutonValider = h('button', {
      type: 'button', class: `bouton bouton-petit ${possible ? 'bouton-principal' : 'bouton-secondaire'}`, disabled: !possible, dataset: { action: 'valider' },
      onclick: () => valider(),
    }, icone('check', { taille: 16 }), TEXTES.valider);
    // « Corriger » grisé (pièce déjà rangée ailleurs) : jamais de menu, une bulle ⓘ dit pourquoi (D33).
    const texteBloque = o.corrigerBloque?.texte || etat.resultat?.bloquerCorriger || null;
    boutonCorriger = h('button', {
      type: 'button', class: 'bouton bouton-petit bouton-secondaire', 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { action: 'corriger' },
      disabled: etat.enCours || Boolean(texteBloque), onclick: () => ouvrirCorriger(),
    }, TEXTES.corriger, icone('chevron-down', { taille: 16 }));
    const bulleBloque = texteBloque ? h('span', { class: 'de-corriger-bloque', dataset: { role: 'de-corriger-bloque' } }, iconeInfo(String(texteBloque), 'Corriger')) : null;
    const echec = o.echecRangement?.texte && !etat.resultat && typeof o.reessayer === 'function'
      ? h('p', { class: 'de-erreur de-echec-rangement', role: 'alert', dataset: { role: 'de-echec-rangement' } }, String(o.echecRangement.texte), ' ',
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: etat.enCours, dataset: { action: 'reessayer-rangement' }, onclick: () => reessayerRangement() },
          icone('refresh-cw', { taille: 16 }), TEXTES.reessayer))
      : null;
    const erreur = etat.erreur ? h('p', { class: 'de-erreur', role: 'alert', dataset: { role: 'de-erreur' } }, etat.erreur) : null;
    const resultat = etat.resultat ? h('p', { class: 'de-resultat', role: 'status', dataset: { role: 'de-resultat' } },
      etat.resultat.texte,
      etat.resultat.lien ? [' · ', h('a', { href: etat.resultat.lien.href, class: 'de-resultat-lien', dataset: { role: 'de-resultat-lien' } }, `${etat.resultat.lien.libelle} →`)] : null) : null;
    remplir(cadre,
      o.nomDocument !== undefined && o.nomDocument !== null && o.nomDocument !== '' ? h('div', { class: 'de-nom', dataset: { role: 'de-nom' } }, contenu(o.nomDocument)) : null,
      h('p', { class: 'de-ligne', dataset: { role: 'de-ligne' } }, h('span', { class: 'de-prefixe' }, ligne.prefixe), ' ', valeur),
      raison,
      champ,
      h('div', { class: 'de-boutons' }, boutonValider, boutonCorriger, bulleBloque),
      echec,
      erreur,
      resultat,
      o.detail !== undefined && o.detail !== null && o.detail !== '' ? h('div', { class: 'de-detail', dataset: { role: 'de-detail' } }, contenu(o.detail)) : null);
    majNavigation();
  }

  /** La phrase facultative. Taper ne redessine pas le cadre (seul le compteur change) : le curseur ne saute jamais. */
  function dessinerChampLibre() {
    const texteCompteur = () => String(champLibre.compteur(saisie.length, champLibre.longueurMax));
    const compteur = h('span', { class: 'de-champ-libre-compteur', dataset: { role: 'de-champ-libre-compteur' } }, texteCompteur());
    const zone = h('textarea', {
      class: 'champ', rows: 2, maxlength: champLibre.longueurMax, disabled: etat.enCours, dataset: { role: 'de-champ-libre-saisie' },
      oninput: (e) => { saisie = e.target.value; compteur.textContent = texteCompteur(); },
    });
    zone.value = saisie;
    return h('div', { class: 'de-champ-libre', dataset: { role: 'de-champ-libre' } },
      h('label', { class: 'de-champ-libre-label' },
        h('span', {}, champLibre.libelle, champLibre.precision ? [' ', h('span', { class: 'de-champ-libre-precision' }, champLibre.precision)] : null),
        zone),
      compteur);
  }

  function ouvrirCorriger() {
    if (!vivant || etat.enCours || !boutonCorriger) return;
    const items = etiquettes.length
      ? etiquettes.map((e) => ({ libelle: e.libelle, action: () => surChoix(e.id) }))
      : [{ texte: TEXTES.menuVide }];
    fermerMenu = ouvrirMenu(boutonCorriger, items);
  }

  function surChoix(id) {
    if (!vivant || etat.enCours) return;
    etat = choisir(etat, id, proposition);
    journal({ type: 'choix', etiquette: String(id) });
    dessinerCadre();
    boutonCorriger?.focus();
  }

  async function valider() {
    if (!vivant || !validerPossible(etat, proposition, { rappel: rappelValider })) return;
    const etiquette = etiquetteAValider(etat, proposition);
    const avecChamp = champLibreVisible(etat, proposition, champLibre);
    etat = debutValidation(etat);
    dessinerCadre();
    journal({ type: 'validation', etiquette });
    try {
      const r = await (avecChamp ? o.valider(etiquette, saisie) : o.valider(etiquette));
      if (!vivant) return;
      if (avecChamp) saisie = '';
      etat = validationReussie(etat, etiquette, r);
    } catch (e) {
      if (!vivant) return;
      etat = validationEchouee(etat, messageErreur(e));
    }
    dessinerCadre();
  }

  /** « Réessayer » le rangement : comme « Valider », avec le rappel `reessayer` (l'étiquette est celle déjà écrite, rien de choisi). */
  async function reessayerRangement() {
    if (!vivant || etat.enCours || typeof o.reessayer !== 'function' || etat.rangee === null) return;
    const etiquette = etat.rangee;
    etat = debutValidation(etat);
    dessinerCadre();
    journal({ type: 'validation', etiquette });
    try {
      const r = await o.reessayer();
      if (!vivant) return;
      etat = validationReussie(etat, etiquette, r);
    } catch (e) {
      if (!vivant) return;
      etat = validationEchouee(etat, messageErreur(e));
    }
    dessinerCadre();
  }

  function detruire() {
    if (!vivant) return;
    vivant = false;
    document.removeEventListener('keydown', surTouche);
    // Un menu « Corriger » encore ouvert est fermé (il est posé dans <body>, hors du gabarit).
    if (fermerMenu && boutonCorriger?.getAttribute('aria-expanded') === 'true') fermerMenu();
    fermerMenu = null;
  }

  recharger();
  return { element: racine, recharger, actualiserNavigation, actualiserEtat, detruire };
}
