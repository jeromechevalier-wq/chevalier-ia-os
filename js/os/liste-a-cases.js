// Liste déroulante à cases des fenêtres « Filtres » (règle de Jérôme du 29/11/2026, A38) : un groupe de PLUS DE 3 valeurs ne s'affiche plus en cases côte à côte
// ni dans une petite boîte qui défile, mais dans un champ « Tous ▾ » (ou « Toutes ▾ ») qui s'ouvre sur un champ « Rechercher » et toutes les cases (plusieurs choix possibles).
// La liste s'ouvre DANS la fenêtre, en entier (aucune boîte qui défile à l'intérieur) : seule la fenêtre défile. 3 valeurs ou moins : cases en ligne (règle du 01/12/2026 : tout ce qui ne tient pas sur une ligne).
// Utilisée par la fenêtre commune (js/modules/crm/filtres.js) et par les fenêtres propres aux modules Achats (Factures, Articles).
import { correspondSaisie } from '../modules/crm/recherche-texte.js';
import { h, icone, remplir } from './ui.js';

/** Au-delà de ce nombre de valeurs, un groupe de cases devient une liste déroulante à cases. */
export const SEUIL_LISTE_A_CASES = 3;

/** Vrai quand un groupe de `n` valeurs doit s'afficher en liste déroulante à cases (plus de 3). */
export const enListeDeroulante = (n) => n > SEUIL_LISTE_A_CASES;

/** Minuscules, sans accents : la recherche trouve « Électro » en tapant « electro ». */
const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Titres de groupe féminins (la seule table d'accord) ; tout autre titre est au masculin. */
const TITRES_FEMININS = new Set(['affaire', 'agence', 'automatisation', 'categorie', 'etape', 'etiquette', 'famille', 'offre', 'organisation', 'origine', 'phase', 'priorite', 'source', 'unite', 'ville']);

/** Vrai quand le titre d'un groupe est féminin : on lit son premier mot, au singulier (« Type de source » reste masculin). */
const titreFeminin = (titre) => TITRES_FEMININS.has(sansAccents(titre).split(/\s+/)[0].replace(/s$/, ''));

/** « Tous » ou « Toutes », accordé avec le titre du groupe. */
export const motTout = (titre) => (titreFeminin(titre) ? 'Toutes' : 'Tous');

/** Texte du champ fermé : « Tous » / « Toutes » (rien de coché = tout), le libellé de la seule valeur cochée, ou « N choisis » / « N choisies ». `libelleTout` explicite prioritaire. */
export function resumeChoix(libelles, titre = '', libelleTout = null) {
  if (!libelles.length) return libelleTout ?? motTout(titre);
  if (libelles.length === 1) return libelles[0];
  return `${libelles.length} ${titreFeminin(titre) ? 'choisies' : 'choisis'}`;
}

let numero = 0;

/**
 * Liste déroulante à cases.
 * - `libelle` : nom du groupe (pour les lecteurs d'écran) ; `cle` : mis en `data-cle` sur chaque case (comme la fenêtre commune) ;
 * - `options` : [{ valeur, libelle }] ou { separateur: true } (trait fin entre les favoris et les autres) ;
 * - `choisis` : valeurs cochées au départ ; `surChange(valeurs)` : appelé à chaque case cochée ou décochée ;
 * - `resume(libelles, valeurs)` : facultatif, texte du champ fermé (null = le texte habituel : « Tous » / « Toutes », la valeur, « N choisis » / « N choisies ») ;
 * - `ligne(o, label)` : facultatif, habille la ligne d'une valeur (ex. : l'étoile des favoris des Achats) ; renvoie l'élément de la ligne.
 * Renvoie { element, redessiner(options), valeurs() }.
 */
export function listeACases({ libelle, cle = '', options, choisis = [], surChange = () => {}, ligne = null, libelleTout = null, resume: resumeSur = null }) {
  let coches = [...choisis];
  let opts = options;
  const id = `liste-a-cases-${++numero}`;
  const resume = h('span', { class: 'liste-a-cases-resume' });
  const bouton = h('button', { type: 'button', class: 'champ liste-a-cases-bouton', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': `${libelle} : ouvrir la liste`, dataset: { action: 'ouvrir-liste-a-cases' }, onclick: () => basculer() },
    resume, icone('chevron-down', { taille: 16 }));
  const recherche = h('input', { type: 'search', class: 'champ liste-a-cases-recherche', placeholder: 'Rechercher', autocomplete: 'off', 'aria-label': `Rechercher : ${libelle}`, oninput: () => appliquerRecherche() });
  const zone = h('div', { class: 'liste-a-cases-options', role: 'group', 'aria-label': libelle });
  const rien = h('p', { class: 'aide liste-a-cases-rien', hidden: true }, 'Aucun résultat.');
  const panneau = h('div', { class: 'liste-a-cases-panneau', id, hidden: true }, recherche, zone, rien);
  const element = h('div', { class: 'liste-a-cases', dataset: { listeACases: '' } }, bouton, panneau);
  // Échap dans la liste ouverte la referme sans fermer la fenêtre « Filtres ».
  element.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panneau.hidden) { e.stopPropagation(); fermer(); bouton.focus(); } });

  const libelleDe = (v) => opts.find((o) => !o.separateur && o.valeur === v)?.libelle ?? String(v);
  function majResume() {
    resume.textContent = resumeSur?.(coches.map(libelleDe), coches) ?? resumeChoix(coches.map(libelleDe), libelle, libelleTout);
    element.classList.toggle('liste-a-cases-active', coches.length > 0);
  }
  function ouvrir() { panneau.hidden = false; bouton.setAttribute('aria-expanded', 'true'); recherche.focus(); }
  function fermer() { panneau.hidden = true; bouton.setAttribute('aria-expanded', 'false'); }
  function basculer() { if (panneau.hidden) ouvrir(); else fermer(); }

  function appliquerRecherche() {
    const vide = recherche.value.trim() === '';
    let visibles = 0;
    for (const l of zone.children) {
      if (l.classList.contains('liste-a-cases-sep')) { l.hidden = !vide; continue; }
      const voir = correspondSaisie(recherche.value, [l.dataset.texte], { phrase: true });
      l.hidden = !voir;
      if (voir) visibles += 1;
    }
    rien.hidden = visibles > 0 || !opts.some((o) => !o.separateur);
  }

  function redessiner(nouvelles = opts) {
    opts = nouvelles;
    remplir(zone, opts.map((o) => {
      if (o.separateur) return h('hr', { class: 'favori-sep liste-a-cases-sep', 'aria-hidden': 'true' });
      const entree = h('input', { type: 'checkbox', checked: coches.includes(o.valeur), dataset: { cle, valeur: o.valeur },
        onchange: (e) => {
          coches = e.target.checked ? [...coches.filter((v) => v !== o.valeur), o.valeur] : coches.filter((v) => v !== o.valeur);
          majResume();
          surChange([...coches]);
        } });
      const label = h('label', { class: 'case' }, entree, o.libelle);
      const el = ligne ? ligne(o, label) : label;
      el.dataset.texte = o.libelle;
      return el;
    }));
    majResume();
    appliquerRecherche();
  }
  redessiner(opts);
  return { element, redessiner, valeurs: () => [...coches] };
}
