// Le nombre jaune « Courrier » du menu (PR 8, 03/12/2026 ; PERF1 · P2, 16/12/2026) : les PIÈCES à valider, lues dans la vue v_courrier_compteurs (une seule ligne ; la règle vit
// dans la base, migrations 055 à 057). UN SEUL endroit pour cette lecture : l'écran (donnees.js) ET le serveur (action `compteurs_menu` de la porte, functions/src/base/compteurs-menu.js,
// copie faite par scripts/preparer-fonctions.js) l'importent. Fichier pur : aucun import, aucun réseau ; `client` = { lire(vue, { colonnes, tri }) } (navigateur ou serveur).
export const VUE_COMPTEURS = 'v_courrier_compteurs';

const entier = (n) => { const v = Number(n); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0; };

/** Les compteurs en PIÈCES (une seule ligne) : { aValider, ranges, tous }. Une lecture en échec lève (jamais un faux nombre). */
export async function lireCompteursCourrier(client) {
  const r = await client.lire(VUE_COMPTEURS, { colonnes: ['a_valider', 'ranges', 'tous'], tri: ['tous'] });
  const l = r.lignes[0] ?? {};
  return { aValider: entier(l.a_valider), ranges: entier(l.ranges), tous: entier(l.tous) };
}

/** Le nombre jaune du menu : les pièces à valider. Une lecture en échec lève (la coque n'affiche rien plutôt qu'un faux nombre). */
export async function compterPiecesAValider(client) {
  return (await lireCompteursCourrier(client)).aValider;
}
