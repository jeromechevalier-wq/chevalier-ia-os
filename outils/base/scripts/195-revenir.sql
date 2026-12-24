-- 195 : RETOUR ARRIÈRE. Retire la fonction du rapport des achats par catégorie (rapport_categories_achat), et rien d'autre.
-- Ce n'est PAS une migration (le test 195 le joue sur une base jetable). La fonction ne stocke rien : aucune ligne n'est écrite ni effacée.
-- Sans elle, l'écran « Rapports » et l'outil de l'assistant disent « Les catégories ne sont pas encore installées dans cette base. ».
-- Utilisation : compte propriétaire, sauvegarde avant, accord du propriétaire, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/195-revenir.sql
--   commit;
-- Rejouable : sans 195, il ne fait rien. Réinstallation : migrations/195_rapport_achats_categories.sql.

drop function if exists public.rapport_categories_achat(date, date);
