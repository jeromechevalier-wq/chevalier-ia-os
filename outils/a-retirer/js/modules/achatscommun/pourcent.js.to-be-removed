// Le pourcentage d'un rond, en euros : la même règle pour la fiche d'une facture, la liste des factures et le tableau de bord. Fichier pur, qui ne dépend d'aucun autre : il est copié au serveur.

/**
 * LA règle : `nombre` morceaux, dont `reste` encore à faire ; `montants` d'entre eux ont un montant ; `total` et `fait` en centimes.
 * Pas de montant lu ou total pas positif : `pct` null (l'écran dit « – ⓘ ») ; plus rien à faire : 100 ; sinon arrondi EN DESSOUS, entre 0 et 99 (jamais 100 tant qu'il reste quelque chose).
 */
export function pourcentDeSommes({ nombre, reste, montants, total, fait }) {
  const aFaire = reste > 0;
  if (!(montants > 0) || !(total > 0)) return { pct: null, complet: nombre > 0 && !aFaire };
  if (!aFaire) return { pct: 100, complet: true };
  return { pct: Math.max(0, Math.min(99, Math.floor(((fait ?? 0) * 100) / total))), complet: false };
}
