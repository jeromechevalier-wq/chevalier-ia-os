-- 203 : RETOUR ARRIÈRE. Retire la fonction de la liste « Catégorie à choisir » (rapport_categories_factures), et rien d'autre.
-- Ce n'est PAS une migration (le test 203 le joue sur une base jetable). La fonction ne stocke rien : aucune ligne n'est écrite ni effacée.
-- Sans elle, l'écran dit « Cette liste n'est pas encore installée dans cette base. » et propose l'ancienne liste des factures du mois.
-- Utilisation : compte propriétaire, sauvegarde avant, accord du propriétaire, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/203-revenir.sql
--   commit;
-- Rejouable : sans 203, il ne fait rien. Réinstallation : migrations/203_rapport_categories_factures.sql.

drop function if exists public.rapport_categories_factures(date, text);
