-- 047 : RETOUR ARRIÈRE. Retire les deux vues du calcul du surcoût en deux montants (v_hausses_calcul_surcout, puis v_hausses_surcout_lignes, qu'elle lit),
-- et rien d'autre : v_hausses_cartes (046), 044 et v_td_prix_lignes ne sont pas touchées. Les écrans se replient seuls (montant « au dernier prix »
-- de v_hausses_cartes, « au prix moyen : pas disponible pour l'instant »). Aucune ligne n'est écrite ni effacée.
-- Ce n'est PAS une migration (le test 48 le joue sur une base jetable ; les tests 45, 46 et 47 le jouent au début pour repartir de la base de 046).
-- ORDRE des retours arrière : 049-revenir, puis 048-revenir, puis 047-revenir (qui refuse tant que 048 ou 049 est installée), puis 046-revenir (qui refuse
-- tant que 047 est installée), puis 044-revenir, puis 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/047-revenir.sql
--   commit;
-- Rejouable : sans 047, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/047_calcul_surcout.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 049 (idée 33, 01/12/2026) : refus tant que 049 est installée (049-revenir d'abord) : ses vues lisent celles de 047.
select (to_regclass('public.v_hausses_surcout_fournisseurs') is not null or to_regclass('public.v_hausses_surcout_mois') is not null) as revenir_047_bloque_049 \gset
\if :revenir_047_bloque_049
do $$ begin raise exception '047-revenir : la migration 049 est installée : joue d''abord scripts/049-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif
-- 048 : refus tant que 048 est installée (048-revenir d'abord), sinon « drop view » serait refusé au milieu (v_negociations lit v_hausses_calcul_surcout).
select (to_regclass('public.v_negociations') is not null) as revenir_047_bloque_048 \gset
\if :revenir_047_bloque_048
do $$ begin raise exception '047-revenir : la migration 048 est installée : joue d''abord scripts/048-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

drop view if exists public.v_hausses_calcul_surcout;
drop view if exists public.v_hausses_surcout_lignes;
