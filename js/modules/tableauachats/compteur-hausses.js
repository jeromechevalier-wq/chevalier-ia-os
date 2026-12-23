// Menu « Achats » rangé par métiers, entrée « Hausses de prix » (A21 ; plan C8, dessin validé par Jérôme le 30/11/2026, point 1) : le compteur = NOMBRE de hausses À DÉCIDER,
// compté par la base (vue v_hausses_a_traiter de 043 : articles en hausse sur la période de l'espace, Poids € A, sans décision à jour). Le nombre seul dans le badge (« 20 »),
// coche verte seulement à 0, rien si la lecture échoue (jamais un faux 0).
// Remplace (décision de Jérôme du 30/11/2026, plan C8) le compteur d'avant : « nouvelles hausses depuis ta dernière visite », calculé dans le navigateur sur toutes les lignes
// d'achat, avec une mémoire de la visite par appareil (localStorage) et une lecture partagée avec l'écran : tout cela disparaît.
// Clé renommée (achats.hausses-nouvelles → achats.hausses-a-traiter) : elle ne vit qu'en mémoire de la session, rien n'est rangé sous l'ancien nom.
export { CLE_COMPTEUR_HAUSSES_A_TRAITER as CLE_COMPTEUR_HAUSSES } from '../achatscommun/periode-base.js'; // 'achats.hausses-a-traiter'
/** Adresse du raccourci du menu (tableauachats/tableau/hausses) : onglet « Prix et hausses », pastille « À décider » allumée. */
export const FILTRE_HAUSSES = 'hausses';
/** « Prix et hausses » sans la pastille « À décider » (23/12/2026 : `tableauachats/tableau` seul est devenu le tableau de bord en une page). */
export const ROUTE_TABLEAU = 'tableauachats/tableau/prix';
