// Statuts du tableau de conformité (Console > Conformité, 28/11/2026) : UNE seule table des libellés et des couleurs, commune à l'écran
// (js/modules/console/logique.js, export) et à l'e-mail du robot mensuel (scripts/robots/conformite/rapport.js). Ce fichier n'importe RIEN : le script du robot l'importe tel quel.
// Les clés de chaque élément sont EXACTEMENT les statuts acceptés par le serveur (validerDepot, functions/src/console/conformite.js : functions/ ne peut pas importer js/) :
// un test croisé le vérifie (tests/console-conformite.test.js, K5). « {N} » = nombre de défauts de l'élément ; « {s} » = « s » si N > 1.
// Priorité (règle du robot) : un élément qui a au moins un défaut est « defaut », même s'il a aussi des points « à vérifier ».

/** Couleurs : un nom par couleur (jamais une valeur ici) ; l'écran les traduit en variables CSS, l'e-mail en couleurs à lui. */
export const COULEURS_CONFORMITE = Object.freeze(['vert', 'rouge', 'orange', 'gris']);

export const ELEMENTS_CONFORMITE = Object.freeze(['n8n', 'base', 'alerte']);

export const STATUTS_CONFORMITE = Object.freeze({
  n8n: Object.freeze({
    ok: Object.freeze({ libelle: 'Non', couleur: 'vert' }),
    defaut: Object.freeze({ libelle: 'Oui : {N} nœud{s}', couleur: 'rouge' }),
    a_verifier: Object.freeze({ libelle: 'À vérifier : {N}', couleur: 'orange' }),
    injoignable: Object.freeze({ libelle: 'Injoignable', couleur: 'gris' }),
    sans_cle: Object.freeze({ libelle: 'Sans clé', couleur: 'gris' }),
    partage: Object.freeze({ libelle: 'Partagé', couleur: 'gris', infobulle: 'n8n partagé : voir les appartements' }),
  }),
  base: Object.freeze({
    ok: Object.freeze({ libelle: 'Écriture refusée', couleur: 'vert' }),
    defaut: Object.freeze({ libelle: 'Écriture possible : {N}', couleur: 'rouge' }),
    sans_base: Object.freeze({ libelle: 'Pas de base', couleur: 'gris' }),
    injoignable: Object.freeze({ libelle: 'Injoignable', couleur: 'gris' }),
    // A63 (30/11/2026) : le robot mensuel est en lecture seule, il n'essaie jamais d'écrire dans une base : il dépose « non vérifié », jamais un vert.
    non_verifie: Object.freeze({ libelle: 'Non vérifié', couleur: 'gris' }),
  }),
  alerte: Object.freeze({
    ok: Object.freeze({ libelle: 'En place', couleur: 'vert' }),
    defaut: Object.freeze({ libelle: 'Défaut : {N}', couleur: 'rouge' }),
    a_verifier: Object.freeze({ libelle: 'À vérifier', couleur: 'orange' }),
    sans_base: Object.freeze({ libelle: 'Pas de base', couleur: 'gris' }),
    injoignable: Object.freeze({ libelle: 'Injoignable', couleur: 'gris' }),
    non_verifie: Object.freeze({ libelle: 'Non vérifié', couleur: 'gris' }),
  }),
});

/** Titres des colonnes des trois éléments (écran, export, e-mail). */
export const TITRES_ELEMENTS = Object.freeze({ n8n: 'n8n écrit dans la base', base: 'Droits de la base', alerte: 'Alerte des refus' });

/**
 * Libellé, couleur et infobulle d'un statut : { statut, libelle, couleur, infobulle }. `n` = nombre de défauts de l'élément.
 * Un statut inconnu (ou absent) devient « non vérifié » pour l'alerte, « injoignable » sinon : jamais un vert par défaut.
 */
export function statutAffiche(element, statut, n = 0) {
  const table = STATUTS_CONFORMITE[element];
  if (!table) return { statut: null, libelle: '—', couleur: 'gris', infobulle: null };
  const connu = Object.prototype.hasOwnProperty.call(table, statut) ? statut : (element === 'alerte' ? 'non_verifie' : 'injoignable');
  const d = table[connu];
  const nombre = Number.isInteger(n) && n >= 0 ? n : 0;
  return { statut: connu, libelle: d.libelle.replaceAll('{N}', String(nombre)).replaceAll('{s}', nombre > 1 ? 's' : ''), couleur: d.couleur, infobulle: d.infobulle ?? null };
}
