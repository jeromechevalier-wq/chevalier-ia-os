// Un client désactivé (fiche marques/<client> absente, ou `actif` différent de vrai) n'a plus accès à rien : chaque fonction appelable et chaque tâche planifiée le vérifie ICI.
// Rien n'est effacé : réactiver la fiche rend tout. Les règles Firestore font le même contrôle pour le navigateur (firestore.plateforme.rules).
export async function clientActif(db, client) {
  const fiche = await db.doc(`marques/${client}`).get();
  return fiche.exists && fiche.get('actif') === true;
}
