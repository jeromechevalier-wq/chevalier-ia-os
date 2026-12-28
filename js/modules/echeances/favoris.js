// Module Échéances (E6) : l'étoile (favori, par personne) des lignes, des salariés et du matériel. L'étoile et sa lecture sont communes (js/os/favoris.js).
import { GENRE_ECHEANCE, GENRE_ECHEANCE_SALARIE, GENRE_ECHEANCE_OBJET, chargerFavoris, estFavori, favorisConnus, favorisEnTete, etoileFavori, surFavoris, garderFavoris } from '../../os/favoris.js';

export { favorisConnus, groupeMesFavoris } from '../../os/favoris.js';

const nu = (id) => String(id ?? '').replace(/-/g, '').toLowerCase();
/** La clé d'une ligne : le document puis ce qu'il concerne, sans tirets (l'entreprise : le document seul). Elle survit à « Renouveler ». Rien à étoiler sur une ligne « Manque » (aucune fiche en base). */
export const cleEcheance = (l) => (l.manquant ? null : nu(l.document.id) + (l.concerne.sorte === 'entreprise' ? '' : nu(l.concerne.id)));

const sorte = (genre, cle, libelle) => ({
  est: (x) => estFavori(genre, cle(x)),
  etoile: (x) => etoileFavori(genre, cle(x), libelle(x)),
});
export const ligneEcheance = sorte(GENRE_ECHEANCE, cleEcheance, (l) => (l.concerne.nom ? `${l.document.nom} (${l.concerne.nom})` : l.document.nom));
export const salarie = sorte(GENRE_ECHEANCE_SALARIE, (s) => s.id, (s) => s.nom);
export const objet = sorte(GENRE_ECHEANCE_OBJET, (o) => o.id, (o) => o.nom);

/** Les lignes déjà triées : « Mes favoris seulement » s'il est coché, puis les favoris en haut (le dernier porte `finFavoris` : un trait fin dessous). */
export const rangerFavoris = (lignes, filtres, est) => favorisEnTete(garderFavoris(lignes, filtres, est), est);
/** Ce que la phrase d'une liste ajoute quand le filtre est coché mais que les favoris n'ont pas pu être lus. */
export const avisFavoris = (filtres) => (filtres.favoris === 'oui' && !favorisConnus() ? ' · favoris pas lus pour l’instant : tout est montré' : '');

/** Lit les favoris et redessine l'écran quand ils changent, en gardant le clavier sur l'étoile cliquée. Rend de quoi se désabonner. */
export function suivreFavoris(page, redessiner) {
  const arreter = surFavoris(() => {
    const cle = document.activeElement?.closest?.('[data-role="etoile-favori"]')?.dataset.cle;
    redessiner();
    if (cle) page.querySelector(`[data-role="etoile-favori"][data-cle="${cle}"]`)?.focus({ preventScroll: true });
  });
  return arreter;
}
export const lireFavoris = () => { void chargerFavoris(); };
