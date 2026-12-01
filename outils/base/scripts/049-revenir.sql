-- 049 : RETOUR ARRIÈRE. Retire les deux vues du surcoût par fournisseur (v_hausses_surcout_fournisseurs, puis v_hausses_surcout_mois), et rien d'autre :
-- les vues de 047 (v_hausses_surcout_lignes, v_hausses_calcul_surcout), v_hausses_cartes (046) et 044 ne sont pas touchées. Les écrans et l'assistant se
-- replient seuls (« pas disponible pour l’instant », « Le surcoût par fournisseur n'est pas encore installé »). Aucune ligne n'est écrite ni effacée.
-- Ce n'est PAS une migration (le test 50 le joue sur une base jetable ; les tests 45, 46, 47 et 48 le jouent au début pour repartir de la base de 047).
-- ORDRE des retours arrière : 049-revenir, puis 047-revenir (qui refuse tant que 049 est installée), puis 046-revenir, 044-revenir, 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/049-revenir.sql
--   commit;
-- Rejouable : sans 049, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/049_surcout_fournisseurs.sql.

drop view if exists public.v_hausses_surcout_fournisseurs;
drop view if exists public.v_hausses_surcout_mois;
