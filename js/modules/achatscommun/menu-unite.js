// Le MENU des unités d'un article interne (chantier C2, 15/12/2026) : une liste déroulante native (<select class="champ">, la taille des champs de l'application ;
// 35 unités ne tiennent pas en pastilles sur une ligne). Réutilisé par la fenêtre d'un groupe (Articles), la fenêtre « + Article » d'une facture et, plus tard, le crayon
// « Unité de référence » (C3). Les règles (options, choix de départ, contrôle) sont PURES, dans unites.js ; ici, le rendu et le chargeur de la liste.
// Repli (la liste n'a pas pu être lue) : le champ texte d'avant, avec une ligne d'info ; aucune fonction perdue, la base reste le juge.
import { h } from '../../os/ui.js';
import { MESSAGE_LISTE_UNITES_ILLISIBLE, groupesMenuUnite, unitesLues } from './unite-achat.js';

/**
 * Chargeur de la liste des unités, créé UNE fois par ouverture d'écran (comme chargeurUnites de Devis 0.2) : un seul appel à la base, gardé en mémoire ;
 * un échec n'est pas gardé (la fenêtre suivante réessaie). `appeler()` rend la liste de la base (fonction liste_unites).
 * Rend `() => Promise<{ unites } | { erreur: true }>` ; `.deja()` rend le résultat déjà lu (ou null), sans appel.
 */
export function creerChargeurUnites(appeler) {
  let memoire = null;
  let enCours = null;
  const charger = () => {
    if (memoire) return Promise.resolve(memoire);
    if (enCours) return enCours;
    enCours = (async () => {
      try {
        const unites = unitesLues(await appeler());
        if (!unites) return { erreur: true };
        memoire = { unites };
        return memoire;
      } catch (e) {
        console.warn('Achats : liste des unités illisible', String(e?.code ?? 'inconnue').slice(0, 40));
        return { erreur: true };
      } finally {
        enCours = null;
      }
    })();
    return enCours;
  };
  charger.deja = () => memoire;
  return charger;
}

/** Le chargeur branché sur la base de l'espace (fonction liste_unites, par la porte : lecture seule). */
export const chargeurUnitesBase = () => creerChargeurUnites(async () => {
  const { clientBase, connexionPrete } = await import('../../os/acces-base.js');
  await connexionPrete();
  return clientBase().appeler('liste_unites', {});
});

/**
 * Le menu. `valeur` : unité déjà enregistrée (gardée même hors liste) ; `depart` : unité lue proposée ; `unites` : la liste de la base ; `surChoix(code)` à chaque choix ;
 * `attributs` : id, dataset, aria-label… posés sur le <select>. La valeur du <select> est toujours un CODE de la base (ou '' : rien de choisi).
 */
export function menuUniteAchat({ valeur = '', depart = '', unites = [], surChoix = null, attributs = {} } = {}) {
  const { groupes, placeholder, choisie } = groupesMenuUnite({ valeur, depart, unites });
  const option = (o) => h('option', { value: o.valeur, disabled: o.grisee === true }, o.libelle);
  // UNITES (19/12/2026) : des <optgroup> natifs (titres non choisissables) ; « Choisis une unité » reste tout en haut, hors de tout groupe.
  const select = h('select', { class: 'champ', ...attributs, onchange: (e) => surChoix?.(e.target.value) },
    ...(placeholder ? [option(placeholder)] : []),
    ...groupes.map((g) => h('optgroup', { label: g.titre }, ...g.options.map(option))));
  select.value = choisie;
  return select;
}

/** Repli : le champ texte d'avant (sans suggestions) et, à part, la ligne d'info à poser sous lui. `surSaisie(texte)` à chaque frappe. */
export function champUniteRepli({ valeur = '', max = 30, surSaisie = null, attributs = {} } = {}) {
  const champ = h('input', { class: 'champ', type: 'text', autocomplete: 'off', maxLength: max, placeholder: 'sac, kg, m2, u…', value: valeur, ...attributs,
    oninput: (e) => surSaisie?.(e.target.value) });
  const info = h('span', { class: 'aide', role: 'status', dataset: { role: 'unites-illisibles' } }, MESSAGE_LISTE_UNITES_ILLISIBLE);
  return { champ, info };
}
