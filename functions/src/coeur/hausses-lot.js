// 118 : le plafond d'un lot « Accepter les N hausses », écrit ICI une seule fois pour la porte (base/achats-base.js) et l'outil de l'assistant (mcp/outils/achats.js).
// La migration 118 (outils/base/migrations/118_accepter_hausses.sql) refait le même contrôle côté base : le test NG-12 vérifie que les deux disent le même nombre.
// 25 et non 100 (18/12/2026) : la lecture d'UN article prend 134 à 158 ms sur la base de DG Concept ; 25 × 0,16 s ≈ 4 s, sous le seuil de 5 s (la porte coupe à 10 s par requête).
export const HAUSSES_LOT_MAX = 25;
