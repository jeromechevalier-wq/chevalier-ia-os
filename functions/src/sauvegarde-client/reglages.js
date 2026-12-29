// Le contenu de Firestore pour la sauvegarde du client : toutes les collections et sous-collections, sauf celles qu'écarte secrets.js.
// `firestore` : l'API du SDK admin (listCollections, listDocuments, get). Aucune écriture.
import { collectionEcartee, sansSecrets } from './secrets.js';

const PAQUET = 50;

/** Une valeur Firestore → une valeur JSON simple. */
export function simple(v) {
  if (v === null || v === undefined) return null;
  if (typeof v.toDate === 'function') return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return Buffer.from(v).toString('base64');
  if (Array.isArray(v)) return v.map(simple);
  if (typeof v !== 'object') return v;
  if (typeof v.path === 'string' && v.firestore) return v.path; // référence à un document
  if (typeof v.latitude === 'number' && typeof v.longitude === 'number') return { latitude: v.latitude, longitude: v.longitude };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, simple(x)]));
}

/**
 * Rend { collections: Map<nom, [{ chemin, donnees }]>, ecartees: [chemin] }. Le nom d'une sous-collection est « parente--enfant ».
 * Un document absent qui a des sous-collections est quand même visité.
 */
export async function lireReglages(firestore) {
  const collections = new Map();
  const ecartees = new Set();
  async function visiter(collection, parents) {
    if (collectionEcartee(collection.id)) { ecartees.add(collection.path); return; }
    const nom = [...parents, collection.id].join('--');
    if (!collections.has(nom)) collections.set(nom, []);
    const refs = await collection.listDocuments();
    for (let i = 0; i < refs.length; i += PAQUET) {
      const lus = await Promise.all(refs.slice(i, i + PAQUET).map(async (ref) => ({ ref, doc: await ref.get(), sous: await ref.listCollections() })));
      for (const { ref, doc, sous } of lus) {
        if (doc.exists) collections.get(nom).push({ chemin: ref.path, donnees: sansSecrets(simple(doc.data())) });
        for (const s of sous) await visiter(s, [...parents, collection.id]);
      }
    }
  }
  for (const c of await firestore.listCollections()) await visiter(c, []);
  for (const [nom, docs] of collections) if (!docs.length) collections.delete(nom);
  return { collections, ecartees: [...ecartees] };
}
