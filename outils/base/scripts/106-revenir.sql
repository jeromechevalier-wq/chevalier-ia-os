-- 106 : RETOUR ARRIÈRE. Retire la vue légère des négociations (v_negociations_etats), et rien d'autre : v_negociations et toutes les autres vues restent.
-- Ce n'est PAS une migration (le test 106 le joue sur une base jetable). Aucune ligne n'est écrite ni effacée.
-- L'écran se replie seul : sans la vue légère, le navigateur relit v_negociations (même chiffre « Négociations », mêmes statuts, sans message).
-- Aucune vue ne lit v_negociations_etats : aucun ordre imposé avec les autres retours arrière.
-- Utilisation : compte propriétaire des vues, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/106-revenir.sql
--   commit;
-- Rejouable : sans 106, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/106_vues_legeres.sql.

drop view if exists public.v_negociations_etats;
