-- 135 : RETOUR ARRIÈRE. Retire la vue de l'avancement des factures (v_factures_avancement), et rien d'autre.
-- Ce n'est PAS une migration (le test 135 le joue sur une base jetable). Aucune ligne n'est écrite ni effacée.
-- L'écran se replie seul : sans la vue, la liste des factures montre « – ⓘ » dans « Chantiers » et « Catégories », et « Factures en cours » redevient « les factures à valider ».
-- Aucune vue ne lit v_factures_avancement : aucun ordre imposé avec les autres retours arrière.
-- Utilisation : compte propriétaire des vues, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/135-revenir.sql
--   commit;
-- Rejouable : sans 135, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/135_factures_avancement.sql.

drop view if exists public.v_factures_avancement;
