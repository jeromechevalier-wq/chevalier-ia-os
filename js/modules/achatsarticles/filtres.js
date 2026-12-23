// Fenêtre « Filtres » de l'écran Articles, « Tout effacer » et « Appliquer ». La recherche garde son champ dans la barre.
// Règle du 29/11/2026 (A38) : aucune boîte qui défile dans la fenêtre ; 3 valeurs ou moins = cases en ligne ; plus de 3 = liste déroulante à cases avec « Rechercher » (js/os/liste-a-cases.js).
// Vue table (A39, partie 2, règles validées le 29/11/2026) : un groupe par colonne du tableau affiché, dans l'ordre des colonnes (types communs de js/os/filtres-colonnes.js).
//  - une ligne par article : Article du fournisseur (contient), Fournisseur (valeurs), Dernier prix HT (de … à …), Acheté (N mois, la période de l'espace) (de … à …, A75), Rapprochement (valeurs : les cases d'état d'avant) ;
//  - onglet « Rapprochés » : Article interne (contient), Fournisseurs (valeurs), Dernier prix HT (de … à …), Acheté (12 mois), Rapprochement (Groupe / Sans équivalent), puis les cases d'état d'avant (gardées).
// « Poids » (A75) : les mêmes cases que la liste de la barre (colonne « Poids », juste après « Acheté ») ; poids pas lu : la raison à la place des cases.
// Une suggestion de l'IA garde son étincelle dans les cases : elle ne ressemble jamais à un rapprochement validé.
import { h, icone, dialogue } from '../../os/ui.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { groupeContient, groupeIntervalle, amenerGroupe } from '../../os/filtres-colonnes.js';
import { CLASSES_POIDS, MOTS_POIDS } from '../../os/poids-euros.js';
import { estFournisseurFavori, groupeMesFavoris, ligneFavori, marqueFavori, optionsFavoris } from '../achatscommun/favoris-partages.js';
import { libelleAchete } from '../achatscommun/periode.js';
import { STATUTS_FOURNISSEUR, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { statutsVoulus, LIBELLE_A_RELANCER } from './vue-negociations.js';
import { CRITERES_ARTICLES_VIDES, ETATS, libelleEtatFiltre, TAILLES_ASSOCIATION } from './logique.js';

/**
 * Ouvre la fenêtre. `parAssociation` : l'onglet « Rapprochés » (une ligne par article interne) est affiché. `groupe` : colonne sur laquelle ouvrir la fenêtre
 * (clic sur l'entonnoir de son en-tête). Renvoie une promesse : les nouveaux critères, ou null si elle est fermée sans appliquer.
 */
export function ouvrirFiltres({ criteres, fournisseurs, parAssociation = false, groupe = null, avecNegociation = false, avecPoids = false, raisonPoids = '' }) {
  const etats = new Set(criteres.etats ?? []);
  const choisis = new Set(criteres.fournisseurs ?? []);
  const tailles = new Set(criteres.tailles ?? []);
  const statuts = new Set(statutsVoulus(criteres));
  const classes = new Set(criteres.poids ?? []);
  const relancer = new Set(criteres.aRelancer ? ['oui'] : []);
  let brouillon = { favoris: criteres.favoris ?? '', article: criteres.article ?? '', prixDe: criteres.prixDe ?? '', prixA: criteres.prixA ?? '', acheteDe: criteres.acheteDe ?? '', acheteA: criteres.acheteA ?? '' };
  const case_ = (ensemble, valeur, ...libelle) => h('label', { class: 'case' },
    h('input', { type: 'checkbox', checked: ensemble.has(valeur), dataset: { valeur }, onchange: (e) => { if (e.target.checked) ensemble.add(valeur); else ensemble.delete(valeur); } }), ...libelle);
  const groupeFournisseurs = () => {
    if (fournisseurs.length === 0) return h('span', { class: 'aide' }, 'Aucun pour l’instant.');
    if (!enListeDeroulante(fournisseurs.length)) return h('div', { class: 'cases' }, optionsFavoris(fournisseurs, estFournisseurFavori).filter((o) => !o.separateur).map((o) => case_(choisis, o.valeur, o.libelle, o.favori ? marqueFavori() : null)));
    return listeACases({ libelle: 'Fournisseur', options: optionsFavoris(fournisseurs, estFournisseurFavori), ligne: ligneFavori, choisis: [...choisis],
      surChange: (valeurs) => { choisis.clear(); for (const v of valeurs) choisis.add(v); } }).element;
  };
  // Les cases d'état (le filtre d'avant) : « Suggestions IA à valider » garde son étincelle, comme son bouton de filtre et sa pastille dans la liste.
  const casesEtats = () => h('div', { class: 'cases' }, ETATS.map((e) => case_(etats, e.id, e.id === 'suggere' ? icone('sparkles', { taille: 14 }) : null, libelleEtatFiltre(e.id))));
  const groupeValeurs = (cle, titre, ...contenu) => h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: cle, type: 'valeurs' } }, h('legend', { class: 'etiquette' }, titre), ...contenu);
  const contenu = h('div', { class: 'pile filtres-corps' },
    groupeMesFavoris(brouillon.favoris, (v) => { brouillon = { ...brouillon, favoris: v }; }),
    groupeContient({ cle: 'article', libelle: parAssociation ? 'Article interne' : 'Article fournisseur', valeur: brouillon.article, surChange: (v) => { brouillon = { ...brouillon, article: v }; } }),
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { filtre: 'fournisseurs', groupe: 'fournisseur', type: 'valeurs' } },
      h('legend', { class: 'etiquette' }, parAssociation ? 'Fournisseurs' : 'Fournisseur'), groupeFournisseurs()),
    groupeIntervalle({ type: 'montant', cle: 'prix', libelle: 'Dernier prix HT', de: brouillon.prixDe, a: brouillon.prixA, cles: { de: 'prixDe', a: 'prixA' },
      surChange: ({ de, a }) => { brouillon = { ...brouillon, prixDe: de, prixA: a }; } }),
    groupeIntervalle({ type: 'montant', cle: 'achete', libelle: libelleAchete(), de: brouillon.acheteDe, a: brouillon.acheteA, cles: { de: 'acheteDe', a: 'acheteA' },
      surChange: ({ de, a }) => { brouillon = { ...brouillon, acheteDe: de, acheteA: a }; } }),
    !avecPoids ? null : groupeValeurs('poids', 'Poids', raisonPoids ? h('span', { class: 'aide' }, raisonPoids)
      : h('div', { class: 'cases' }, CLASSES_POIDS.map((c) => case_(classes, c, MOTS_POIDS[c])))),
    parAssociation
      ? groupeValeurs('rapprochement', 'Rapprochement', h('div', { class: 'cases' }, TAILLES_ASSOCIATION.map((t) => case_(tailles, t.id, t.libelle))))
      : groupeValeurs('rapprochement', 'Rapprochement', casesEtats()),
    parAssociation ? groupeValeurs('etats', 'État des articles', casesEtats()) : null,
    // Négociations (07/12/2026) : les colonnes « État de la négociation » et « Sans nouvelles depuis », filtrables même cachées.
    !avecNegociation ? null : groupeValeurs('negociation', 'État de la négociation', h('div', { class: 'cases' }, STATUTS_FOURNISSEUR.map((s) => case_(statuts, s, LIBELLES_STATUT[s])))),
    !avecNegociation ? null : groupeValeurs('nouvelles', 'Sans nouvelles depuis', h('div', { class: 'cases' }, case_(relancer, 'oui', LIBELLE_A_RELANCER))));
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
        ...(!avecPoids ? {} : { poids: CLASSES_POIDS.filter((c) => classes.has(c)) }),
        ...(!avecNegociation ? {} : { statuts: STATUTS_FOURNISSEUR.filter((x) => statuts.has(x)), aRelancer: relancer.has('oui') }),
      }), style: 'principal' },
    ],
    auMontage: groupe ? () => amenerGroupe(contenu, groupe) : undefined,
  });
}
