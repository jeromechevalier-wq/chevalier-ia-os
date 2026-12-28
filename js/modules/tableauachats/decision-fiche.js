// La décision sur le prix, sur la fiche d'un article (menu « Prix en hausse », 08/12/2026). Rien de neuf : la MÊME zone que les cartes de « Prix et hausses »
// (hausses.js : mêmes boutons, mêmes portes, mêmes grisés avec leur raison), les mêmes chiffres (base, sinon calcul de la courbe) et les mêmes badges.
import { marquerArticles } from '../achatscommun/a-verifier.js';
import { h, icone, remplir, toast } from '../../os/ui.js';
import { annoncerCompteur } from '../../os/badges.js';
import { recompterNegociations, lirePeriodeAchats } from '../achatscommun/periode-base.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { lirePrix, lireNegociationsPourCartes, compterHaussesATraiter } from './donnees.js';
import { CLE_COMPTEUR_HAUSSES } from './compteur-hausses.js';
import { memoireParDefaut } from './filtrage.js';
import { achatsDe, chiffresCarte, evolutionArticles, filtrerLignesPrix, pontDe, seriesGroupe } from './prix.js';
import { chiffresDeLaBase } from './hausses-logique.js';
import { chargerMoi, zoneDecision } from './hausses.js';
import { negociationDe, libelleMoyenCourt, moisDeLaListe } from './negociations-logique.js';
import { AVERTISSEMENT_TRONQUE } from './onglet-prix.js';
import { alerte } from './composants.js';
import { articleAvecReference } from '../achatscommun/a-negocier.js';

export const TEXTE_LECTURE = 'Lecture de la décision sur le prix…';
export const TEXTE_ILLISIBLE = 'La décision sur le prix n’a pas pu être lue.';
export const TEXTE_NEGOCIATIONS_NON_LUES = 'La négociation n’a pas pu être relue.';
export const TEXTE_INDISPONIBLE = 'Décision indisponible : l’état des hausses n’a pas pu être lu.';

function ajouterFeuille() {
  if (document.querySelector('link[data-tableauachats]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tableauachats.css', import.meta.url).href;
  l.dataset.tableauachats = '1';
  document.head.append(l);
}

/**
 * `membres` : [{ id, entete, nom, fournisseur }] (les articles fournisseurs de la fiche, `entete` = nœud qui nomme le fournisseur ; `nom` et `fournisseur` : l'en-tête de la fenêtre « Ouvrir la négociation »). `surChange` : après une décision ou un résultat.
 * Rend l'élément tout de suite ; il se remplit quand les prix sont lus. Une panne se dit, avec « Réessayer ».
 */
export function zoneDecisionFiche({ membres, surChange = () => {} }) {
  ajouterFeuille();
  const racine = h('div', { class: 'page-tableauachats ta-fiche-decision', dataset: { role: 'decision-prix' } });
  const recompter = () => {
    compterHaussesATraiter().then((n) => annoncerCompteur(CLE_COMPTEUR_HAUSSES, n)).catch((e) => console.warn('Hausses à décider : compteur non relu', e?.code ?? e?.message));
    void recompterNegociations();
  };
  const reessayer = (action, surClic) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action }, onclick: surClic }, icone('refresh-cw', { taille: 14 }), 'Réessayer');
  const avisNegociations = h('div', {});
  let numeroCharge = 0;
  let numeroNegociations = 0; // une lecture plus récente rend l'ancienne caduque (une réponse lente n'écrase jamais la nouvelle)
  async function lireNegociations(donnees) {
    const numero = ++numeroNegociations;
    let n = null;
    try { n = await lireNegociationsPourCartes(); } catch (e) { console.warn('Fiche article : négociations indisponibles', e?.code ?? e?.message); }
    if (numero !== numeroNegociations) return true;
    donnees.negociations = n ?? donnees.negociations ?? null;
    remplir(avisNegociations, n === null ? h('p', { class: 'aide', role: 'alert', dataset: { role: 'negociations-non-lues' } }, TEXTE_NEGOCIATIONS_NON_LUES, ' ', reessayer('reessayer-negociations', () => { void lireNegociations(donnees); })) : null);
    for (const z of racine.querySelectorAll('[data-role="hausse"]')) z._redessiner?.();
    return n !== null;
  }
  async function charger() {
    const numero = ++numeroCharge;
    numeroNegociations += 1;
    remplir(racine, h('p', { class: 'aide', role: 'status' }, TEXTE_LECTURE));
    let donnees;
    try { [donnees] = await Promise.all([lirePrix(), chargerMoi(), lirePeriodeAchats()]); } catch (e) {
      if (numero !== numeroCharge) return;
      console.warn('Fiche article : décision illisible', e?.code ?? e?.message);
      remplir(racine, h('p', { class: 'aide', role: 'alert' }, TEXTE_ILLISIBLE, ' ', h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-decision' }, onclick: () => { void charger(); } }, icone('refresh-cw', { taille: 14 }), 'Réessayer')));
      return;
    }
    if (numero !== numeroCharge) return;
    remplir(avisNegociations, null);
    const filtres = memoireParDefaut().prix;
    const tous = marquerArticles(evolutionArticles(filtrerLignesPrix(donnees.lignes, filtres), donnees.attributs), donnees.aVerifier);
    const lignes = filtrerLignesPrix(donnees.lignes, { ...filtres, periode: undefined });
    const fenetre = fenetrePeriode();
    remplir(racine, donnees.tronque ? alerte(AVERTISSEMENT_TRONQUE) : null, donnees.tronque && donnees.message ? alerte(donnees.message) : null, avisNegociations, membres.map((m) => {
      const a = tous.find((x) => x.article_fournisseur_id === m.id) ?? null;
      const achats = achatsDe(lignes, m.id).sort((x, y) => y.date_prix.localeCompare(x.date_prix) || x.ligne_id.localeCompare(y.ligne_id));
      const serie = a ? seriesGroupe(achats, [a], new Map())[0] : null;
      const carte = chiffresDeLaBase((donnees.hausses ?? []).find((x) => x.article_fournisseur_id === m.id) ?? null, donnees.cartes?.get(m.id) ?? null, serie?.unite ?? '')
        ?? (a ? chiffresCarte(a, serie, achats, fenetre) : null);
      const zone = zoneDecision({ articleId: m.id, carte, hausses: donnees.hausses, filtres, donnees, dernierAchat: achats[0] ?? null, fournisseurId: a?.fournisseur_id ?? m.fournisseurId ?? null, nom: a ? articleAvecReference(a) : m.nom ?? '', fournisseur: m.fournisseur ?? a?.fournisseur ?? '', contacterApres: true,
        negociation: (id, decisionId) => negociationDe(donnees.negociations ?? [], id, decisionId), libelleMoyen: () => libelleMoyenCourt(moisDeLaListe(donnees.negociations ?? [])),
        surDecision: () => { recompter(); void lireNegociations(donnees); surChange(); },
        surPerime: () => { toast('Le prix a changé : la fiche est relue.'); void charger(); } });
      const pont = pontDe(donnees.ponts, m.id);
      return h('section', { class: 'ta-fiche-decision-article', dataset: { article: m.id } }, m.entete,
        pont && !pont.source_rapprochee ? h('p', { class: 'ta-prix-pont', role: 'note' }, h('strong', {}, 'Rapprochement automatique'), pont.applique ? '' : ' proposé (pas encore utilisé dans les prix)', ` : ${pont.motif ?? 'article relié à un article du même fournisseur'}. À confirmer dans l’écran des articles.`) : null,
        zone ? [zone, zone._pied] : h('p', { class: 'aide', role: 'alert', dataset: { role: 'decision-absente' } }, TEXTE_INDISPONIBLE, ' ', reessayer('reessayer-decision', () => { void charger(); })));
    }));
    void lireNegociations(donnees);
  }
  void charger();
  return racine;
}
