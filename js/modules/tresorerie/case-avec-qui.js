// Module Trésorerie, D2b (19/12/2026), D2c (types de fiche) : la case « Bénéficiaire » (décaissement) ou « Payeur » (encaissement) de la fenêtre d'ajout. UNE seule liste qui se cherche en tapant : les
// fournisseurs des Achats et les fiches de la base des fiches (personnes et organisations mêlées, chacune avec UNE pastille : son type), une rangée de filtres « Je cherche un : Tous · Fournisseur · … » en haut,
// puis « + Créer « … » » qui ouvre, SOUS la case, un petit bloc (Nom, Type : cinq choix, aucun préchoisi sans filtre). Le genre (personne / organisation) n'apparaît nulle part. Aucune écriture ici et
// aucune règle métier : le choix (ou la création) est rendu à la fenêtre (`etat`), qui l'envoie par UNE porte (corpsAjout, logique-avec-qui.js). Les classes de la liste sont celles des autres cases
// de l'application (css/os.css : suggestions, suggestion-groupe, suggestion-creer…) pour que tout se ressemble.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { TEXTES_AJOUT as T } from './logique-fenetres.js';
import { NOM_DU_TYPE, TYPES_A_LA_CREATION, TYPES_DU_FILTRE, NOM_MAX, couleurSure, etiquetteDuType, ligneCreerVisible, ligneDeFiche, lignesProposees, libelleAvecQui, phraseDuFiltre, rangerChoix, texteAffiner, typeParDefaut } from './logique-avec-qui.js';

const DELAI_MS = 200;   // attente après la dernière lettre avant d'interroger la liste
let compteur = 0;

/** La pastille d'un type : une seule par fiche, dans la teinte du type (palette du CRM) ; « – ⓘ » quand la fiche n'a pas encore de type (la ligne ne disparaît jamais). */
export function pastilleDeType(type, { raison = T.sansType } = {}) {
  if (!type) return h('span', { class: 'tresorerie-avec-qui-etiquettes', dataset: { role: 'sans-type' } }, valeurManquante(raison, T.type));
  const p = h('span', { class: 'pastille-etiquette tresorerie-etiquette-pastille', dataset: { role: 'pastille', type: type.code } }, type.nom);
  const c = couleurSure(type.couleur);
  if (c) p.style.setProperty('--couleur', c); else p.classList.add('tresorerie-etiquette-neutre');
  return h('span', { class: 'tresorerie-avec-qui-etiquettes' }, p);
}

/**
 * @param {{ sens: 'sortie'|'entree', donnees: { choisir: Function, lireFiche: Function }, surChange: Function }} p
 * Rend { element, etat, montrerDoublon, ouvrirCreation }. `etat` : { choix, creation, texte } (lu par la fenêtre à chaque `surChange`).
 */
export function creerCaseAvecQui({ sens, donnees, surChange }) {
  const id = `tresorerie-avec-qui-${++compteur}`;
  const etat = { choix: null, creation: null, texte: '' };
  let rangees = rangerChoix(null);
  let ouvert = false;
  let numero = 0;
  let minuteur = null;
  let actif = -1;
  let statut = null;   // 'chargement' | 'erreur' | null
  let bloc = null;
  let filtre = null;   // le type cherché (code) ; null = « Tous »
  let filtreBarre = null;
  let redessine = false;   // vrai le temps de remplacer la liste (le focusout de la rangée des types ne ferme alors rien)

  const saisie = h('input', { type: 'text', class: 'champ champ-intelligent-saisie tresorerie-case-ecrire', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${id}-liste`, 'aria-autocomplete': 'list',
    'aria-required': 'true', 'aria-label': libelleAvecQui(sens), autocomplete: 'off', maxlength: NOM_MAX, placeholder: T.tapeUnNom, dataset: { role: 'saisie-avec-qui' } });
  const marque = h('span', { class: 'tresorerie-avec-qui-pastilles', dataset: { role: 'choisi' }, hidden: true });
  const liste = h('ul', { class: 'suggestions', id: `${id}-liste`, role: 'listbox', hidden: true, dataset: { role: 'liste-avec-qui' } });
  const zoneBloc = h('div', { class: 'pile', dataset: { role: 'zone-creation' } });
  const zoneDoublon = h('div', { class: 'tresorerie-doublon', role: 'status', hidden: true, dataset: { role: 'doublon' } });
  const element = h('div', { class: 'pile tresorerie-avec-qui', dataset: { role: 'avec-qui' } },
    h('div', { class: 'champ-intelligent' }, saisie, marque, h('span', { class: 'tresorerie-avec-qui-crayon', 'aria-hidden': 'true' }, icone('pencil', { taille: 14 })), liste), zoneBloc, zoneDoublon);

  const changer = () => surChange?.();
  function montrerChoix() {
    marque.hidden = !etat.choix;
    marque.replaceChildren(...(etat.choix ? [pastilleDeType(etat.choix.type)] : []));
    saisie.classList.toggle('tresorerie-avec-qui-choisi', Boolean(etat.choix));
    if (etat.choix) saisie.title = etat.choix.survol ?? '';
    else saisie.removeAttribute('title');
  }
  function fermer() { ouvert = false; liste.hidden = true; saisie.setAttribute('aria-expanded', 'false'); actif = -1; saisie.removeAttribute('aria-activedescendant'); }
  function choisirLigne(l) {
    etat.choix = l; etat.creation = null; etat.texte = l.nom; saisie.value = l.nom;
    zoneBloc.replaceChildren(); bloc = null; zoneDoublon.hidden = true;
    montrerChoix(); fermer(); changer();
  }

  const options = () => [...liste.querySelectorAll('[role="option"]')];
  function activer(i) {
    const o = options();
    if (!o.length) return;
    actif = (i + o.length) % o.length;
    o.forEach((x, k) => { x.classList.toggle('actif', k === actif); x.setAttribute('aria-selected', String(k === actif)); });
    saisie.setAttribute('aria-activedescendant', o[actif].id);
    o[actif].scrollIntoView?.({ block: 'nearest' });
  }

  function ligneOption(l, k) {
    return h('li', { class: 'suggestion', role: 'option', id: `${id}-o${k}`, 'aria-selected': 'false', title: l.survol, dataset: { role: 'option-avec-qui' },
      onmousedown: (ev) => ev.preventDefault(), onclick: () => choisirLigne(l) },
    h('span', { class: 'suggestion-nom tresorerie-avec-qui-nom' }, l.nom), h('span', { onclick: (ev) => ev.stopPropagation() }, pastilleDeType(l.type)));
  }
  /** « Je cherche un : Tous · Fournisseur · Organisme · Client particulier · Client entreprise · Salarié » : un seul actif (radiogroup), « Tous » par défaut ; l'actif porte un ✓ (le sens ne tient pas à la couleur). */
  function rangeeFiltre() {
    const choix = [{ code: null, nom: T.tous }, ...TYPES_DU_FILTRE.map((code) => ({ code, nom: NOM_DU_TYPE[code] }))];
    const boutons = choix.map((c) => {
      const actifB = c.code === filtre;
      return h('button', { type: 'button', role: 'radio', 'aria-checked': String(actifB), tabindex: actifB ? '0' : '-1', class: `tresorerie-filtre-type${actifB ? ' actif' : ''}`, dataset: { role: 'filtre-type', valeur: c.code ?? 'tous' },
        onmousedown: (ev) => ev.preventDefault(), onclick: () => changerFiltre(c.code) }, actifB ? h('span', { 'aria-hidden': 'true' }, '✓ ') : null, c.nom);
    });
    filtreBarre = h('div', { class: 'tresorerie-filtre-types', role: 'radiogroup', 'aria-label': T.jeCherche, dataset: { role: 'filtre-types' },
      onkeydown: (ev) => {
        if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
        ev.preventDefault();
        const i = choix.findIndex((c) => c.code === filtre);
        const suivant = choix[(i + (ev.key === 'ArrowRight' ? 1 : choix.length - 1)) % choix.length];
        changerFiltre(suivant.code, true);
      } }, ...boutons);
    return h('li', { class: 'tresorerie-filtre-ligne', role: 'presentation' }, h('span', { class: 'tresorerie-filtre-libelle' }, T.jeCherche), filtreBarre);
  }
  function dessiner() {
    const enfants = [rangeeFiltre()];
    let k = 0;
    if (statut === 'chargement') enfants.push(h('li', { class: 'suggestion-statut', role: 'status', dataset: { role: 'chargement' } }, T.chargement));
    else if (statut === 'erreur') enfants.push(h('li', { class: 'suggestion-statut erreur', role: 'alert', dataset: { role: 'erreur-liste' } }, h('span', { class: 'suggestion-statut-texte' }, T.erreurListe)));
    else {
      for (const l of rangees.lignes) enfants.push(ligneOption(l, k++));
      const phrase = phraseDuFiltre(filtre, rangees);
      if (phrase) enfants.push(h('li', { class: 'suggestion-statut', role: 'status', dataset: { role: 'phrase-filtre' } }, phrase));
      else if (!lignesProposees(rangees).length && etat.texte.trim() === '') enfants.push(h('li', { class: 'suggestion-vide', role: 'status', dataset: { role: 'liste-vide' } }, T.listeVide));
      const affiner = filtre === null ? texteAffiner(rangees) : null;   // avec un filtre, la phrase du filtre le dit déjà
      if (affiner) enfants.push(h('li', { class: 'suggestion-statut', role: 'status', dataset: { role: 'affiner' } }, affiner));
      if (ligneCreerVisible(etat.texte, rangees)) {
        enfants.push(h('li', { class: 'suggestion suggestion-creer', role: 'option', id: `${id}-o${k++}`, 'aria-selected': 'false', dataset: { role: 'creer' },
          onmousedown: (ev) => ev.preventDefault(), onclick: () => ouvrirCreation() }, h('span', {}, T.creer(etat.texte.trim()))));
      }
    }
    // Le clavier est dans la rangée des types : la redessiner ne doit ni fermer la liste ni faire perdre le focus (focusout ignoré le temps du remplacement).
    const focusDansLaRangee = Boolean(filtreBarre && filtreBarre.contains(document.activeElement));
    redessine = true;
    liste.replaceChildren(...enfants);
    redessine = false;
    if (focusDansLaRangee) filtreBarre?.querySelector('[aria-checked="true"]')?.focus?.();
    actif = -1;
  }
  /** Changer le type cherché : le texte tapé est gardé, la liste est relue tout de suite (une réponse plus ancienne ne remplace jamais la plus récente : même garde `numero` que la frappe). */
  function changerFiltre(code, garderFocus = false) {
    if (code === filtre) return;
    filtre = code;
    charger(etat.texte);
    if (garderFocus) requestAnimationFrame(() => filtreBarre?.querySelector('[aria-checked="true"]')?.focus?.());
  }

  async function charger(texte) {
    const mon = ++numero;
    statut = 'chargement'; dessiner();
    try {
      const r = rangerChoix(await donnees.choisir(texte, filtre));
      if (mon !== numero) return;   // une réponse plus ancienne ne remplace jamais la plus récente
      rangees = r; statut = null;
    } catch { if (mon !== numero) return; statut = 'erreur'; }
    dessiner();
  }
  function ouvrir(immediat) {
    ouvert = true; liste.hidden = false; saisie.setAttribute('aria-expanded', 'true');
    clearTimeout(minuteur);
    if (immediat) charger(etat.texte); else { statut = 'chargement'; dessiner(); minuteur = setTimeout(() => charger(etat.texte), DELAI_MS); }
  }

  // ———— « + Créer » : le bloc s'ouvre SOUS la case et remplace la liste.
  function ouvrirCreation() {
    fermer();
    const type = typeParDefaut(filtre);   // le type du filtre actif est déjà choisi ; sans filtre, aucun (décision 70)
    etat.choix = null; montrerChoix();
    etat.creation = { nom: etat.texte.trim().slice(0, NOM_MAX), type, etiquetteId: type ? etiquetteDuType(rangees.etiquettes, type) : '' };
    dessinerBloc(); changer();
    bloc?.querySelector('input[type="text"]')?.focus();
  }
  function fermerCreation() { etat.creation = null; bloc = null; zoneBloc.replaceChildren(); zoneDoublon.hidden = true; changer(); }
  function dessinerBloc() {
    const c = etat.creation;
    const nom = h('input', { type: 'text', class: 'champ tresorerie-case-ecrire', maxlength: NOM_MAX, value: c.nom, 'aria-required': 'true', dataset: { role: 'creation-nom' },
      oninput: (ev) => { c.nom = ev.target.value; zoneDoublon.hidden = true; changer(); } });
    const types = h('div', { class: 'tresorerie-actions', role: 'radiogroup', 'aria-required': 'true', dataset: { role: 'creation-type' } }, TYPES_A_LA_CREATION.map((code) => {
      const radio = h('input', { type: 'radio', name: `${id}-type`, value: code, checked: c.type === code,
        onchange: () => { c.type = code; c.etiquetteId = etiquetteDuType(rangees.etiquettes, code); for (const x of types.children) x.classList.toggle('choisie', x.dataset.valeur === code); changer(); } });
      return h('label', { class: `tresorerie-action${c.type === code ? ' choisie' : ''}`, dataset: { valeur: code } }, radio, NOM_DU_TYPE[code]);
    }));
    bloc = h('div', { class: 'tresorerie-bloc-neuf pile', dataset: { role: 'creation' } },
      h('h3', {}, T.creerUneFiche),
      h('label', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, T.nom, h('span', { class: 'tresorerie-etoile' }, ' *')), nom),
      h('div', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, T.type, h('span', { class: 'tresorerie-etoile' }, ' *'), ` ${T.typeUnSeulChoix}`), types),
      h('p', { class: 'tresorerie-aide' }, T.aideType),
      h('div', { class: 'tresorerie-actions' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { role: 'creation-annuler' }, onclick: () => { fermerCreation(); saisie.focus(); } }, 'Annuler')));
    zoneBloc.replaceChildren(bloc);
  }

  // ———— Événements de la case
  // La liste s'ouvre au CLIC, à une lettre ou à la flèche du bas, jamais au seul focus (la fenêtre met le curseur dans la première case à son ouverture : dessins 1, 2 et 9).
  saisie.addEventListener('click', () => { if (!ouvert && !etat.creation) ouvrir(true); });
  saisie.addEventListener('input', () => {
    etat.texte = saisie.value;
    if (etat.choix && saisie.value !== etat.choix.nom) { etat.choix = null; montrerChoix(); }   // retaper oublie le choix
    if (etat.creation) fermerCreation();
    zoneDoublon.hidden = true;
    ouvrir(false); changer();
  });
  saisie.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (!ouvert) ouvrir(true); else activer(actif + 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (ouvert) activer(actif - 1); }
    else if (ev.key === 'Enter' && ouvert && actif >= 0) { ev.preventDefault(); options()[actif]?.click(); }
    else if (ev.key === 'Escape' && ouvert) { ev.preventDefault(); ev.stopPropagation(); fermer(); }
  });
  element.addEventListener('focusout', (ev) => { if (!redessine && !element.contains(ev.relatedTarget)) { clearTimeout(minuteur); fermer(); } });

  /** Une fiche porte déjà ce nom (refus de la base) : la ligne et ses deux boutons. `ficheExistante` : { genre, id } ou null ; `creerQuandMeme` : la fenêtre renvoie la demande avec la confirmation. */
  function montrerDoublon({ ficheExistante, creerQuandMeme }) {
    const utiliser = ficheExistante ? h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { role: 'utiliser-celle-ci' }, onclick: async () => {
      try {
        const l = ligneDeFiche((await donnees.lireFiche(ficheExistante.genre, ficheExistante.id))?.fiche);
        if (!l) throw new Error('fiche illisible');
        choisirLigne(l);
      } catch { zoneDoublon.replaceChildren(icone('triangle-alert', { taille: 16 }), h('div', {}, T.fichePerdue)); }
    } }, T.utiliserCelleCi) : null;
    zoneDoublon.hidden = false;
    zoneDoublon.replaceChildren(icone('triangle-alert', { taille: 16 }), h('div', { class: 'pile' }, h('strong', {}, T.nomDejaPris),
      h('div', { class: 'tresorerie-actions' }, utiliser, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { role: 'creer-quand-meme' }, onclick: () => { zoneDoublon.hidden = true; creerQuandMeme(); } }, T.creerQuandMeme))));
  }

  return { element, etat, montrerDoublon, libelle: libelleAvecQui(sens), saisie };
}
