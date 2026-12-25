-- 204 : RETOUR ARRIÈRE. Retire la vue de l'étape « Chantier » (v_factures_avancement_etape), et rien d'autre.
-- Ce n'est PAS une migration (le test 204 le joue sur une base jetable). Aucune ligne n'est écrite ni effacée.
-- L'écran se replie seul : la liste des factures lit la vue 135, et la colonne « Chantier » dit « – ⓘ ».
-- Aucune vue ne lit v_factures_avancement_etape : aucun ordre imposé avec les autres retours arrière.
-- ATTENTION : elle LIT v_affectation_lignes (100). Une future migration qui RECRÉE v_affectation_lignes doit d'abord jouer ce retour arrière, puis rejouer 204 après elle.
-- Utilisation : compte propriétaire des vues, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/204-revenir.sql
--   commit;
-- Rejouable : sans 204, il ne fait rien. La prochaine installation se refait par migrations/204_factures_avancement_etape.sql.

drop view if exists public.v_factures_avancement_etape;
