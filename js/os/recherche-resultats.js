// Page « Résultats » de la recherche globale (H5, décisions de Jérôme du 05/12/2026, dessins validés pages 8 et 9) : s'ouvre dans un onglet de travail (« Résultats : point q »).
// Types à gauche avec leur compteur (décision 11 : les types à 0 passent en bas, grisés) ; un type qui n'a pas pu être cherché est DIT, avec « Réessayer » (décision 14) ;
// un type pas encore branché est dit en gris avec un ⓘ, « – » à la place du compteur (donnée manquante, règle du 02/12/2026). Aucun prénom, aucun texte propre à un client.
// Un clic sur un résultat s'ouvre dans SON onglet (`ouvrir`) : la page Résultats reste là pour y revenir sans refaire la recherche.
import { h, icone, vider, remplir, iconeInfo, valeurManquante } from './ui.js';
import { lien } from './router.js';
import { saisieAssezLongue, TEXTE_MOINS_DE_2_LETTRES, typesDeResultats, totalResultats, phraseTypesVides, iconeDuType, texteAucunResultat, etatDuStatut, EVENEMENT_RECHERCHE } from './recherche-logique.js';

/**
 * @param {HTMLElement} conteneur
 * @param {{ saisie: string, chercher: (saisie: string) => { groupes: any[], statuts: any[] }, ouvrir?: (chemin: string) => void }} o
 * @returns {() => void} arrêt
 */
// Au rechargement (F5) ou à l'ouverture dans un nouvel onglet du navigateur, les données des modules arrivent APRÈS le premier affichage : la page relit donc la recherche
// à intervalles courts pendant ses premières secondes (elle ne redessine que si le résultat a changé), et ne dit « Aucun résultat » qu'après ce délai de grâce.
const PAS_RELECTURE_MS = 700;
const DELAI_GRACE_MS = 3000;
const DUREE_RELECTURE_MS = 15000;

export function monterResultats(conteneur, { saisie, chercher, ouvrir = null }) {
  let vivant = true;
  let enChargement = saisieAssezLongue(saisie);
  const debut = Date.now();
  const signature = () => JSON.stringify([reponse.groupes.map((g) => [g.titre, (g.resultats || []).map((r) => r.chemin || r.libelle)]), reponse.statuts.map((s) => [s.cle, s.etat, s.texte])]);
  let typeChoisi = null; // null = « Tout »
  let reponse = { groupes: [], statuts: [] };
  const lancer = () => {
    try { reponse = chercher(saisie) || { groupes: [], statuts: [] }; } catch (e) {
      console.warn('Recherche : la page Résultats a échoué', e);
      reponse = { groupes: [], statuts: [{ cle: 'erreur-page', etat: 'erreur', texte: "La recherche n'a pas pu aboutir.", types: [] }] };
    }
  };

  const racine = h('section', { class: 'resultats-recherche', dataset: { role: 'page-resultats' }, 'aria-label': 'Résultats de la recherche' });
  conteneur.append(racine);

  function ligneStatut(s) {
    const erreur = s.etat === 'erreur';
    return h('div', { class: `resultats-statut ${erreur ? 'erreur' : 'indisponible'}`, dataset: { role: 'statut-recherche', etat: etatDuStatut(s) } },
      h('span', {}, s.texte),
      !erreur && s.info ? iconeInfo(s.info, 'recherche') : null,
      erreur || s.reessayer ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { role: 'reessayer-recherche' }, onclick: () => { s.relancer?.(); lancer(); dessiner(); } }, 'Réessayer') : null);
  }

  function ligneResultat(el) {
    const lib = el.segments ? el.segments.map((s) => (s.fort ? h('strong', {}, s.texte) : s.texte)) : el.libelle;
    const a = h('a', { class: 'resultat-ligne', href: el.chemin ? lien(el.chemin) : '#', dataset: { role: 'resultat' } },
      h('span', { class: 'resultat-icone' }, icone(el.icone || 'search', { taille: 16 })),
      h('span', { class: 'resultat-libelle' }, lib),
      el.sousTitre ? h('span', { class: 'resultat-sous' }, el.sousTitre) : null);
    // Clic simple : l'onglet du résultat s'ouvre à côté de la page Résultats (Cmd/Ctrl/Maj + clic : le navigateur fait comme d'habitude).
    a.addEventListener('click', (e) => {
      if (!ouvrir || !el.chemin || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      ouvrir(el.chemin);
    });
    return a;
  }

  function dessiner() {
    if (!vivant) return;
    const types = typesDeResultats(reponse.groupes, reponse.statuts);
    const total = totalResultats(reponse.groupes);
    const longue = saisieAssezLongue(saisie);
    // Un type choisi qui n'existe plus (relance) : retour à « Tout ».
    if (typeChoisi && !types.some((t) => t.titre === typeChoisi)) typeChoisi = null;
    const enRoute = reponse.statuts.some((s) => s.etat === 'attente' && s.cle === 'achats-attente');
    const attente = longue && (enChargement || enRoute) && total === 0;
    const titre = h('h1', { class: 'resultats-titre', dataset: { role: 'titre-resultats' } }, `« ${saisie} » · `, h('span', {}, attente ? '…' : longue ? `${total} ${total > 1 ? 'résultats' : 'résultat'}` : '–'));
    if (attente) {
      remplir(racine, h('p', { class: 'resultats-sur-titre' }, 'Recherche'), titre, h('p', { class: 'aide', role: 'status', dataset: { role: 'chargement-resultats' } }, 'Chargement des données…'));
      return;
    }
    if (!longue) {
      remplir(racine, h('p', { class: 'resultats-sur-titre' }, 'Recherche'), titre, h('p', { class: 'aide', dataset: { role: 'moins-de-2-lettres' } }, TEXTE_MOINS_DE_2_LETTRES));
      return;
    }
    // Une rangée = un bouton (le nom du type) + son compteur à côté, JAMAIS dans le bouton : le « – ⓘ » d'un type manquant est lui-même un bouton (pas de bouton dans un bouton).
    const bouton = (titreType, compteur, actif) => h('div', { class: `resultats-type${actif ? ' actif' : ''}`, dataset: { role: 'type-resultats', type: titreType ?? 'tout' } },
      h('button', { type: 'button', class: 'resultats-type-nom', 'aria-pressed': String(actif), onclick: () => { typeChoisi = titreType; dessiner(); } }, titreType ?? 'Tout'), compteur);
    const gauche = h('nav', { class: 'resultats-types', 'aria-label': 'Types de résultats' },
      bouton(null, h('span', { class: 'resultats-compteur' }, String(total)), typeChoisi === null),
      ...types.map((t) => {
        const statut = reponse.statuts.find((s) => (s.types || []).includes(t.titre));
        const compteur = t.manque ? valeurManquante(statut?.info || statut?.texte || 'Ce type n\'a pas pu être cherché.', t.titre) : h('span', { class: 'resultats-compteur' }, String(t.nombre));
        const b = bouton(t.titre, compteur, typeChoisi === t.titre);
        if (t.nombre === 0 || t.manque) b.classList.add('grise');
        return b;
      }));
    const groupes = reponse.groupes.filter((g) => g.resultats?.length && (typeChoisi === null || g.titre === typeChoisi));
    const droite = h('div', { class: 'resultats-liste' },
      ...groupes.map((g) => h('div', { class: 'resultats-groupe', dataset: { role: 'groupe-resultats', type: g.titre } },
        h('h2', { class: 'resultats-groupe-titre' }, h('span', { 'aria-hidden': 'true' }, '▾ '), g.titre, ' ', h('span', { class: 'resultats-compteur' }, `· ${g.resultats.length}`)),
        h('div', { class: 'resultats-lignes' }, ...g.resultats.map((el) => ligneResultat(el.icone ? el : { ...el, icone: g.icone ?? iconeDuType(g.titre) }))))),
      !groupes.length ? h('div', { class: 'resultats-vide', dataset: { role: 'aucun-resultat' } }, h('strong', {}, texteAucunResultat(saisie)), h('p', { class: 'aide' }, 'Vérifie l’orthographe, ou cherche un morceau du nom, du numéro ou du SIREN.')) : null,
      ...reponse.statuts.map(ligneStatut),
      phraseTypesVides(types) ? h('p', { class: 'aide', dataset: { role: 'types-vides' } }, phraseTypesVides(types)) : null);
    remplir(racine, h('p', { class: 'resultats-sur-titre' }, 'Recherche'), titre, h('div', { class: 'resultats-corps' }, gauche, droite));
  }

  lancer();
  dessiner();
  let derniere = signature();
  const minuteur = setInterval(() => {
    if (!vivant) return;
    const ecoule = Date.now() - debut;
    lancer();
    const nouvelle = signature();
    const finAttente = enChargement && (ecoule >= DELAI_GRACE_MS || reponse.groupes.some((g) => g.resultats?.length));
    if (finAttente) enChargement = false;
    if (nouvelle !== derniere || finAttente) { derniere = nouvelle; dessiner(); }
    if (ecoule >= DUREE_RELECTURE_MS) clearInterval(minuteur);
  }, PAS_RELECTURE_MS);
  // La réponse d'une porte du serveur peut arriver après les relectures : on relit à son arrivée.
  const arrivee = () => { if (!vivant) return; lancer(); const nouvelle = signature(); if (nouvelle !== derniere) { derniere = nouvelle; if (reponse.groupes.some((g) => g.resultats?.length)) enChargement = false; dessiner(); } };
  window.addEventListener(EVENEMENT_RECHERCHE, arrivee);
  return () => { vivant = false; clearInterval(minuteur); window.removeEventListener(EVENEMENT_RECHERCHE, arrivee); vider(racine); racine.remove(); };
}
