// Code partagé des modules Achats (rang 3 des onglets, 05/12/2026) : LIRE le nom d'un article interne, pour nommer l'onglet d'un article ouvert à froid sur l'adresse d'une facture
// (achatsfactures/article/<id>/<facture> : la facture lue ne dit pas le nom de l'article interne). Lecture seule, colonnes nommées, tri obligatoire. Ne lève jamais : sans nom lu, l'onglet garde « Article ».
const acces = () => import('../../os/acces-base.js');

/** Le nom de l'article interne, ou null (introuvable, illisible). `client` se remplace dans les tests. */
export async function lireNomArticle(id, client) {
  if (id === null || id === undefined || String(id).trim() === '') return null;
  try {
    let c = client;
    if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire('articles_reference', { colonnes: ['id', 'nom'], filtres: [['id', 'eq', String(id)]], tri: ['id'] });
    const nom = r.lignes?.[0]?.nom;
    return typeof nom === 'string' && nom.trim() ? nom.trim() : null;
  } catch (e) {
    console.warn('Article : nom illisible', e?.code ?? e?.message);
    return null;
  }
}
