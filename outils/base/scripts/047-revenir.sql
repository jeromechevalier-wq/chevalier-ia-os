-- 047 : RETOUR ARRIÈRE. Retire les deux vues du calcul du surcoût en deux montants (v_hausses_calcul_surcout, puis v_hausses_surcout_lignes, qu'elle lit),
-- et rien d'autre : v_hausses_cartes (046), 044 et v_td_prix_lignes ne sont pas touchées. Les écrans se replient seuls (montant « au dernier prix »
-- de v_hausses_cartes, « au prix moyen : pas disponible pour l'instant »). Aucune ligne n'est écrite ni effacée.
-- Ce n'est PAS une migration (le test 48 le joue sur une base jetable ; les tests 45, 46 et 47 le jouent au début pour repartir de la base de 046).
-- ORDRE des retours arrière : 047-revenir, puis 046-revenir (qui refuse tant que 047 est installée), puis 044-revenir, puis 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/047-revenir.sql
--   commit;
-- Rejouable : sans 047, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/047_calcul_surcout.sql.

drop view if exists public.v_hausses_calcul_surcout;
drop view if exists public.v_hausses_surcout_lignes;
