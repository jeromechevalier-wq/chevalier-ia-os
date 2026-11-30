// Fenêtre « Filtres » de l'écran Articles, « Tout effacer » et « Appliquer ». La recherche garde son champ dans la barre.
// Règle du 29/11/2026 (A38) : aucune boîte qui défile dans la fenêtre ; 8 valeurs ou moins = cases en ligne ; plus de 8 = liste déroulante à cases avec « Rechercher » (js/os/liste-a-cases.js).
// Vue table (A39, partie 2, règles validées le 29/11/2026) : un groupe par colonne du tableau affiché, dans l'ordre des colonnes (types communs de js/os/filtres-colonnes.js).
//  - une ligne par article : Article du fournisseur (contient), Fournisseur (valeurs), Dernier prix HT (de … à …), Acheté (N mois, la période de l'espace) (de … à …, A75), Rapprochement (valeurs : les cases d'état d'avant) ;
//  - onglet « Rapprochés » : Article interne (contient), Fournisseurs (valeurs), Dernier prix HT (de … à …), Acheté (12 mois), Rapprochement (Groupe / Sans équivalent), puis les cases d'état d'avant (gardées).
// Les classes « Poids € » (A75) ne sont pas ici : leur liste est dans la barre (« Appliquer » les garde telles quelles, « Tout effacer » les décoche).
// Une suggestion de l'IA garde son étincelle dans les cases : elle ne ressemble jamais à un rapprochement validé.
import { h, icone, dialogue } from '../../os/ui.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { groupeContient, groupeIntervalle, amenerGroupe } from '../../os/filtres-colonnes.js';
import { libelleAchete } from '../achatscommun/periode.js';
import { CRITERES_ARTICLES_VIDES, ETATS, libelleEtatFiltre, TAILLES_ASSOCIATION } from './logique.js';

/**
 * Ouvre la fenêtre. `parAssociation` : l'onglet « Rapprochés » (une ligne par article interne) est affiché. `groupe` : colonne sur laquelle ouvrir la fenêtre
 * (clic sur l'entonnoir de son en-tête). Renvoie une promesse : les nouveaux critères, ou null si elle est fermée sans appliquer.
 */
export function ouvrirFiltres({ criteres, fournisseurs, parAssociation = false, groupe = null }) {
  const etats = new Set(criteres.etats ?? []);
  const choisis = new Set(criteres.fournisseurs ?? []);
  const tailles = new Set(criteres.tailles ?? []);
  let brouillon = { article: criteres.article ?? '', prixDe: criteres.prixDe ?? '', prixA: criteres.prixA ?? '', acheteDe: criteres.acheteDe ?? '', acheteA: criteres.acheteA ?? '' };
  const case_ = (ensemble, valeur, ...libelle) => h('label', { class: 'case' },
    h('input', { type: 'checkbox', checked: ensemble.has(valeur), dataset: { valeur }, onchange: (e) => { if (e.target.checked) ensemble.add(valeur); else ensemble.delete(valeur); } }), ...libelle);
  const groupeFournisseurs = () => {
    if (fournisseurs.length === 0) return h('span', { class: 'aide' }, 'Aucun pour l’instant.');
    if (!enListeDeroulante(fournisseurs.length)) return h('div', { class: 'cases' }, fournisseurs.map((f) => case_(choisis, f, f)));
    return listeACases({ libelle: 'Fournisseur', options: fournisseurs.map((f) => ({ valeur: f, libelle: f })), choisis: [...choisis],
      surChange: (valeurs) => { choisis.clear(); for (const v of valeurs) choisis.add(v); } }).element;
  };
  // Les cases d'état (le filtre d'avant) : « Suggestions IA à valider » garde son étincelle, comme son bouton de filtre et sa pastille dans la liste.
  const casesEtats = () => h('div', { class: 'cases' }, ETATS.map((e) => case_(etats, e.id, e.id === 'suggere' ? icone('sparkles', { taille: 14 }) : null, libelleEtatFiltre(e.id))));
  const groupeValeurs = (cle, titre, ...contenu) => h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: cle, type: 'valeurs' } }, h('legend', { class: 'etiquette' }, titre), ...contenu);
  const contenu = h('div', { class: 'pile filtres-corps' },
    groupeContient({ cle: 'article', libelle: parAssociation ? 'Article interne' : 'Article du fournisseur', valeur: brouillon.article, surChange: (v) => { brouillon = { ...brouillon, article: v }; } }),
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { filtre: 'fournisseurs', groupe: 'fournisseur', type: 'valeurs' } },
      h('legend', { class: 'etiquette' }, parAssociation ? 'Fournisseurs' : 'Fournisseur'), groupeFournisseurs()),
    groupeIntervalle({ type: 'montant', cle: 'prix', libelle: 'Dernier prix HT', de: brouillon.prixDe, a: brouillon.prixA, cles: { de: 'prixDe', a: 'prixA' },
      surChange: ({ de, a }) => { brouillon = { ...brouillon, prixDe: de, prixA: a }; } }),
    groupeIntervalle({ type: 'montant', cle: 'achete', libelle: libelleAchete(), de: brouillon.acheteDe, a: brouillon.acheteA, cles: { de: 'acheteDe', a: 'acheteA' },
      surChange: ({ de, a }) => { brouillon = { ...brouillon, acheteDe: de, acheteA: a }; } }),
    parAssociation
      ? groupeValeurs('rapprochement', 'Rapprochement', h('div', { class: 'cases' }, TAILLES_ASSOCIATION.map((t) => case_(tailles, t.id, t.libelle))))
      : groupeValeurs('rapprochement', 'Rapprochement', casesEtats()),
    parAssociation ? groupeValeurs('etats', 'État des articles', casesEtats()) : null);
  return dialogue({
    titre: 'Filtres',
    contenu,
    classe: 'dialogue-formulaire dialogue-filtres',
    boutons: [
      { libelle: 'Tout effacer', valeur: () => ({ ...CRITERES_ARTICLES_VIDES, recherche: criteres.recherche }) },
      { libelle: 'Appliquer', valeur: () => ({
        ...criteres, ...brouillon,
        etats: ETATS.map((e) => e.id).filter((id) => etats.has(id)),
        fournisseurs: fournisseurs.filter((f) => choisis.has(f)),
        tailles: TAILLES_ASSOCIATION.map((t) => t.id).filter((id) => tailles.has(id)),
      }), style: 'principal' },
    ],
    auMontage: groupe ? () => amenerGroupe(contenu, groupe) : undefined,
  });
}
