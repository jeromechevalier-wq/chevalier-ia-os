// Module Trésorerie, D2b (19/12/2026) : la case « Bénéficiaire » (décaissement) ou « Payeur » (encaissement) de la fenêtre d'ajout. Une liste qui se cherche en tapant : les fournisseurs des Achats, puis
// les fiches du base des fiches (personnes et organisations, avec leurs pastilles d'étiquette), puis « + Créer « … » » qui ouvre, SOUS la case, un petit bloc (Nom, Type, Étiquette). Aucune écriture ici et
// aucune règle métier : le choix (ou la création) est rendu à la fenêtre (`etat`), qui l'envoie par UNE porte (corpsAjout, logique-avec-qui.js). Les classes de la liste sont celles des autres cases
// de l'application (css/os.css : suggestions, suggestion-groupe, suggestion-creer…) pour que tout se ressemble.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { TEXTES_AJOUT as T } from './logique-fenetres.js';
import { TYPES_FICHE, NOM_MAX, couleurSure, etiquetteParDefaut, ligneCreerVisible, ligneDeFiche, lignesProposees, libelleAvecQui, pastillesDe, rangerChoix, texteAffiner } from './logique-avec-qui.js';

const DELAI_MS = 200;   // attente après la dernière lettre avant d'interroger la liste
let compteur = 0;

function pastilleDe(e) {
  const p = h('span', { class: 'pastille-etiquette tresorerie-etiquette-pastille', dataset: { role: 'pastille' } }, e.nom);
  const c = couleurSure(e.couleur);
  if (c) p.style.setProperty('--couleur', c);
  return p;
}

/** Les pastilles d'une ligne : « Fournisseur » pour un fournisseur des Achats ; deux au plus puis « +N » ; « – ⓘ » pour une fiche sans étiquette. */
export function pastillesDeLigne(l, { dansListe = false } = {}) {
  if (l.genre === 'fournisseur' && dansListe) return null;   // dans la liste, le groupe « Fournisseurs » le dit déjà (dessin 4) ; « Fournisseur » s'écrit sur le choix fait (dessin 5)
  if (l.genre === 'fournisseur') return h('span', { class: 'tresorerie-avec-qui-etiquettes' }, h('span', { class: 'pastille-etiquette tresorerie-etiquette-pastille tresorerie-etiquette-neutre', dataset: { role: 'pastille' } }, T.motFournisseur));
  const { visibles, reste } = pastillesDe(l.etiquettes);
  if (!visibles.length) return h('span', { class: 'tresorerie-avec-qui-etiquettes', dataset: { role: 'sans-etiquette' } }, valeurManquante(T.sansEtiquette, T.etiquette));
  const plus = reste ? h('span', { class: 'pastille-etiquette tresorerie-etiquette-pastille tresorerie-etiquette-neutre', title: l.etiquettes.slice(visibles.length).map((e) => e.nom).join(', '), dataset: { role: 'pastille-plus' } }, `+${reste}`) : null;
  return h('span', { class: 'tresorerie-avec-qui-etiquettes' }, ...visibles.map(pastilleDe), plus);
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
  let proposee = null;   // l'étiquette proposée à l'ouverture du bloc (dite « proposée » dans la liste)

  const saisie = h('input', { type: 'text', class: 'champ champ-intelligent-saisie tresorerie-case-ecrire', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${id}-liste`, 'aria-autocomplete': 'list',
    'aria-required': 'true', autocomplete: 'off', maxlength: NOM_MAX, placeholder: T.tapeUnNom, dataset: { role: 'saisie-avec-qui' } });
  const marque = h('span', { class: 'tresorerie-avec-qui-pastilles', dataset: { role: 'choisi' }, hidden: true });
  const liste = h('ul', { class: 'suggestions', id: `${id}-liste`, role: 'listbox', hidden: true, dataset: { role: 'liste-avec-qui' } });
  const zoneBloc = h('div', { class: 'pile', dataset: { role: 'zone-creation' } });
  const zoneDoublon = h('div', { class: 'tresorerie-doublon', role: 'status', hidden: true, dataset: { role: 'doublon' } });
  const element = h('div', { class: 'pile tresorerie-avec-qui', dataset: { role: 'avec-qui' } },
    h('div', { class: 'champ-intelligent' }, saisie, marque, h('span', { class: 'tresorerie-avec-qui-crayon', 'aria-hidden': 'true' }, icone('pencil', { taille: 14 })), liste), zoneBloc, zoneDoublon);

  const changer = () => surChange?.();
  function montrerChoix() {
    marque.hidden = !etat.choix;
    marque.replaceChildren(...(etat.choix ? [pastillesDeLigne(etat.choix)] : []));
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
    return h('li', { class: 'suggestion', role: 'option', id: `${id}-o${k}`, 'aria-selected': 'false', title: l.survol, dataset: { role: 'option-avec-qui', genre: l.genre },
      onmousedown: (ev) => ev.preventDefault(), onclick: () => choisirLigne(l) },
    h('span', { class: 'suggestion-nom tresorerie-avec-qui-nom' }, l.nom), h('span', { onclick: (ev) => ev.stopPropagation() }, pastillesDeLigne(l, { dansListe: true })));
  }
  function dessiner() {
    const enfants = [];
    let k = 0;
    if (statut === 'chargement') enfants.push(h('li', { class: 'suggestion-statut', role: 'status', dataset: { role: 'chargement' } }, T.chargement));
    else if (statut === 'erreur') enfants.push(h('li', { class: 'suggestion-statut erreur', role: 'alert', dataset: { role: 'erreur-liste' } }, h('span', { class: 'suggestion-statut-texte' }, T.erreurListe)));
    else {
      if (rangees.fournisseurs.length) { enfants.push(h('li', { class: 'suggestion-groupe', role: 'presentation' }, T.groupeFournisseurs)); for (const l of rangees.fournisseurs) enfants.push(ligneOption(l, k++)); }
      if (rangees.fiches.length) { enfants.push(h('li', { class: 'suggestion-groupe', role: 'presentation' }, T.groupeFiches)); for (const l of rangees.fiches) enfants.push(ligneOption(l, k++)); }
      if (!lignesProposees(rangees).length && etat.texte.trim() === '') enfants.push(h('li', { class: 'suggestion-vide', role: 'status', dataset: { role: 'liste-vide' } }, T.listeVide));
      const affiner = texteAffiner(rangees);
      if (affiner) enfants.push(h('li', { class: 'suggestion-statut', role: 'status', dataset: { role: 'affiner' } }, affiner));
      if (ligneCreerVisible(etat.texte, rangees)) {
        enfants.push(h('li', { class: 'suggestion suggestion-creer', role: 'option', id: `${id}-o${k++}`, 'aria-selected': 'false', dataset: { role: 'creer' },
          onmousedown: (ev) => ev.preventDefault(), onclick: () => ouvrirCreation() }, h('span', {}, T.creer(etat.texte.trim()))));
      }
    }
    liste.replaceChildren(...enfants);
    actif = -1;
  }

  async function charger(texte) {
    const mon = ++numero;
    statut = 'chargement'; dessiner();
    try {
      const r = rangerChoix(await donnees.choisir(texte));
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
    const defaut = etiquetteParDefaut(rangees.etiquettes, sens);
    etat.choix = null; montrerChoix();
    etat.creation = { nom: etat.texte.trim().slice(0, NOM_MAX), type: TYPES_FICHE[0], etiquetteId: defaut?.id ?? '' };
    proposee = defaut?.id ?? null;
    dessinerBloc(); changer();
    bloc?.querySelector('input[type="text"]')?.focus();
  }
  function fermerCreation() { etat.creation = null; bloc = null; zoneBloc.replaceChildren(); zoneDoublon.hidden = true; changer(); }
  function dessinerBloc() {
    const c = etat.creation;
    const nom = h('input', { type: 'text', class: 'champ tresorerie-case-ecrire', maxlength: NOM_MAX, value: c.nom, 'aria-required': 'true', dataset: { role: 'creation-nom' },
      oninput: (ev) => { c.nom = ev.target.value; zoneDoublon.hidden = true; changer(); } });
    const genres = h('div', { class: 'tresorerie-actions', role: 'radiogroup', dataset: { role: 'creation-type' } }, TYPES_FICHE.map((g) => {
      const radio = h('input', { type: 'radio', name: `${id}-type`, value: g, checked: c.type === g, onchange: () => { c.type = g; for (const x of genres.children) x.classList.toggle('choisie', x.dataset.valeur === g); changer(); } });
      return h('label', { class: `tresorerie-action${c.type === g ? ' choisie' : ''}`, dataset: { valeur: g } }, radio, g === 'organisation' ? T.organisation : T.personne);
    }));
    const choixEtiquette = h('select', { class: 'champ tresorerie-case-ecrire', 'aria-required': 'true', dataset: { role: 'creation-etiquette' }, onchange: (ev) => { c.etiquetteId = ev.target.value; changer(); } },
      ...rangees.etiquettes.map((e) => h('option', { value: e.id, selected: e.id === c.etiquetteId }, e.id === proposee ? `${e.nom} (${T.etiquetteProposee})` : e.nom)));
    bloc = h('div', { class: 'tresorerie-bloc-neuf pile', dataset: { role: 'creation' } },
      h('label', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, T.nom, h('span', { class: 'tresorerie-etoile' }, ' *')), nom),
      h('div', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, T.type), genres),
      h('label', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, T.etiquette, h('span', { class: 'tresorerie-etoile' }, ' *')), choixEtiquette),
      h('p', { class: 'tresorerie-aide' }, T.aideEtiquette),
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
  element.addEventListener('focusout', (ev) => { if (!element.contains(ev.relatedTarget)) { clearTimeout(minuteur); fermer(); } });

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
