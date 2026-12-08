// « Poids » (A75, décision du 30/11/2026) : la classe A / B / C de chaque ligne d'une table selon ce qu'elle pèse en euros (Pareto).
// A = les lignes qui font les premiers 80 % du montant, B = les 15 % suivants, C = les 5 % restants et les lignes à 0 €. Le calcul vit dans la base
// (fonction `classe_poids` et vues `v_td_…_poids`) ; ce fichier ne fait que l'afficher et filtrer. Réutilisable par toute table (Articles d'abord).
// Fonctions pures (testées dans tests/poids-euros.test.js) et le composant de la barre « Poids : Fort ▾ ».
// À l'écran, les classes se disent en mots (A = « Fort », B = « Moyen », C = « Faible », décision du 08/12/2026) ; la base, le serveur, les adresses et les vues enregistrées gardent A, B, C.
import { h, icone, iconeInfo, remplir } from './ui.js';
import { MOTS_POIDS } from '../modules/achatscommun/vues-communes.js';
import { periodeAchats } from '../modules/achatscommun/periode.js';

export { MOTS_POIDS };

/** Les trois classes, de la plus lourde à la plus légère. */
export const CLASSES_POIDS = Object.freeze(['A', 'B', 'C']);

/** Phrase grise d'explication de chaque classe (sous sa case). Plan C8 (044) : la période vient du réglage de l'espace (12 ou 24 mois), jamais écrite en dur. */
export const EXPLICATIONS_POIDS = Object.freeze({
  get A() { return `Les articles qui font les premiers 80 % de tes achats en euros sur ${periodeAchats()} mois`; },
  B: 'Les 15 % suivants',
  C: 'Les 5 % restants et les articles sans achat',
});

/** Raison affichée sous la liste grisée quand la base ne sait pas encore calculer le poids (règle du 28/11 : option sans effet = grisée avec sa raison). */
export const TEXTE_POIDS_INDISPONIBLE = 'Pas encore possible avec cette base.';
/** Bulle de l'en-tête de la colonne « Poids » (seuils : classe_poids, migration 035). */
export const TEXTE_POIDS_CLASSES = 'Fort : les premiers 80 % de tes achats. Moyen : les 15 % suivants. Faible : les 5 % restants et les articles sans achat.';
/** Raison quand la vue existe mais que sa lecture a échoué (délai dépassé, base occupée, réseau) : on peut réessayer. */
export const TEXTE_POIDS_ERREUR = 'Poids indisponible pour l’instant';
/** Texte du bouton pendant que la base calcule le poids (la liste est déjà affichée). */
export const TEXTE_POIDS_CALCUL = 'Poids : calcul…';

/** Nombre de lignes de chaque classe : `classes` = liste de 'A' | 'B' | 'C' (une valeur inconnue ou absente est ignorée). */
export function comptesPoids(classes) {
  const n = { A: 0, B: 0, C: 0 };
  for (const c of classes ?? []) if (Object.hasOwn(n, c)) n[c] += 1;
  return n;
}

/** La ligne de classe `classe` passe-t-elle le choix ? Rien de coché = tout passe. */
export const passePoids = (classe, choisis) => !(choisis?.length) || choisis.includes(classe);

/** Texte du bouton fermé : « Poids : tous », « Poids : Fort », « Poids : Fort, Moyen » (toujours dans cet ordre). */
export function texteComboPoids(choisis) {
  const c = CLASSES_POIDS.filter((x) => (choisis ?? []).includes(x));
  return `Poids : ${c.length === 0 || c.length === CLASSES_POIDS.length ? 'tous' : c.map((x) => MOTS_POIDS[x]).join(', ')}`;
}

/** Choix de départ (premier chargement) : A seulement s'il y a des articles A ; sinon rien de coché (tous les articles). */
export const poidsDeDepart = (comptes) => ((comptes?.A ?? 0) > 0 ? ['A'] : []);

const texteNombre = (n) => `${n} article${n > 1 ? 's' : ''}`;

let numero = 0;

/**
 * Liste « Poids » de la barre : un bouton « Poids : Fort ▾ » qui ouvre un petit panneau avec trois cases (Fort, Moyen, Faible : nombre + explication grise),
 * et rien d'autre (30/11/2026, Jérôme : plus de « Tout cocher » ni de « Revenir à Fort »). Chaque case agit tout de suite (pas d'« Appliquer ») ; Échap ou un clic dehors referme.
 * `desactive` : liste grisée (aria-disabled) avec `raison` dans une icône ⓘ juste à côté (30/11/2026 : plus de ligne dessous, qui décalait la barre) ; le bouton ne s'ouvre pas.
 * `reessayer` (fonction) : un petit bouton « Réessayer » juste après l'icône ⓘ, sur la même ligne.
 * `enCours` : la base calcule encore le poids : le bouton dit « Poids : calcul… », grisé, sans icône ⓘ (rien ne bouge quand le poids arrive).
 * Renvoie { element, maj({ choisis, comptes, desactive, raison, enCours, reessayer }) } : `maj` ne recrée rien (le focus reste où il est).
 */
export function comboPoids({ choisis = [], comptes = { A: 0, B: 0, C: 0 }, surChange = () => {}, desactive = false, raison = TEXTE_POIDS_INDISPONIBLE, enCours = false, reessayer = null } = {}) {
  let etat = { choisis: [...choisis], comptes: { ...comptes }, desactive, raison, enCours, reessayer };
  const id = `poids-euros-${++numero}`;
  const texte = h('span', { class: 'poids-euros-texte' });
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire poids-euros-bouton', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': id,
    dataset: { action: 'ouvrir-poids' }, onclick: () => basculer() }, icone('chart-column', { taille: 16 }), texte, icone('chevron-down', { taille: 16 }));
  const cases = Object.fromEntries(CLASSES_POIDS.map((c) => [c, h('input', { type: 'checkbox', dataset: { classe: c }, onchange: (e) => choisir(c, e.target.checked) })]));
  const nombres = Object.fromEntries(CLASSES_POIDS.map((c) => [c, h('span', { class: 'poids-euros-nombre' })]));
  const lignes = CLASSES_POIDS.map((c) => h('label', { class: 'case poids-euros-case', dataset: { classe: c } }, cases[c],
    h('span', { class: 'poids-euros-libelle' }, h('span', {}, h('b', {}, MOTS_POIDS[c]), ' · ', nombres[c]), h('span', { class: 'poids-euros-explication' }, EXPLICATIONS_POIDS[c]))));
  const panneau = h('div', { class: 'poids-euros-panneau', id, role: 'group', 'aria-label': 'Poids : classes affichées', hidden: true },
    lignes);
  const boutonReessayer = h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit poids-euros-reessayer', dataset: { action: 'poids-reessayer' },
    onclick: () => { if (typeof etat.reessayer === 'function') etat.reessayer(); } }, 'Réessayer');
  const raisonEl = h('span', { class: 'poids-euros-raison', hidden: true });
  /** Ce qui est montré à côté du bouton (raison + « Réessayer » ou non) : recréé seulement s'il change (le focus reste). */
  let raisonMontree = null;
  const element = h('div', { class: 'poids-euros', dataset: { role: 'poids-euros' } }, bouton, panneau, raisonEl);

  function surClicExterieur(e) { if (!element.contains(e.target)) fermer(); }
  function surTouche(e) { if (e.key === 'Escape') { e.stopPropagation(); fermer(); bouton.focus(); } }
  function ouvrir() {
    if (etat.desactive || etat.enCours) return;
    panneau.classList.remove('poids-euros-a-droite');
    panneau.hidden = false; bouton.setAttribute('aria-expanded', 'true');
    // Trop près du bord droit de la fenêtre : le panneau s'ouvre vers la gauche (aligné sur le bord droit du bouton).
    if (panneau.getBoundingClientRect().right > document.documentElement.clientWidth) panneau.classList.add('poids-euros-a-droite');
    document.addEventListener('pointerdown', surClicExterieur, true);
    element.addEventListener('keydown', surTouche);
    cases.A.focus();
  }
  function fermer() {
    panneau.hidden = true; bouton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', surClicExterieur, true);
    element.removeEventListener('keydown', surTouche);
  }
  function basculer() { if (panneau.hidden) ouvrir(); else fermer(); }
  function changer(nouveaux) {
    etat = { ...etat, choisis: CLASSES_POIDS.filter((c) => nouveaux.includes(c)) };
    dessiner();
    surChange([...etat.choisis]);
  }
  function choisir(c, coche) { changer(coche ? [...etat.choisis, c] : etat.choisis.filter((x) => x !== c)); }
  function dessiner() {
    const enCours = !!etat.enCours;
    const grise = etat.desactive || enCours;
    texte.textContent = enCours ? TEXTE_POIDS_CALCUL : texteComboPoids(etat.choisis);
    element.classList.toggle('poids-euros-actif', !grise && etat.choisis.length > 0 && etat.choisis.length < CLASSES_POIDS.length);
    element.classList.toggle('poids-euros-calcul', enCours);
    for (const c of CLASSES_POIDS) { cases[c].checked = etat.choisis.includes(c); nombres[c].textContent = texteNombre(etat.comptes[c] ?? 0); }
    bouton.setAttribute('aria-disabled', grise ? 'true' : 'false');
    bouton.setAttribute('aria-busy', enCours ? 'true' : 'false');
    bouton.classList.toggle('desactive', grise);
    bouton.setAttribute('aria-label', enCours ? TEXTE_POIDS_CALCUL : etat.desactive ? `${texteComboPoids([])} : ${etat.raison}` : `${texteComboPoids(etat.choisis)} : ouvrir la liste`);
    // Raison dans l'icône ⓘ (pas pendant le calcul), « Réessayer » à côté seulement s'il sert ; recréés seulement si l'un des deux change.
    const avecRaison = etat.desactive && !enCours;
    const avecReessayer = avecRaison && typeof etat.reessayer === 'function';
    raisonEl.hidden = !avecRaison;
    const cle = avecRaison ? `${etat.raison}|${avecReessayer ? 'reessayer' : ''}` : null;
    if (cle !== raisonMontree) { raisonMontree = cle; remplir(raisonEl, avecRaison ? iconeInfo(etat.raison, 'Poids') : null, avecReessayer ? boutonReessayer : null); }
    if (grise && !panneau.hidden) fermer();
  }
  function maj(n = {}) {
    etat = { ...etat, ...n, choisis: n.choisis ? [...n.choisis] : etat.choisis, comptes: n.comptes ? { ...n.comptes } : etat.comptes };
    dessiner();
  }
  dessiner();
  return { element, maj };
}
