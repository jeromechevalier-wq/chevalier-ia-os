-- 150-revenir : RETOUR ARRIÈRE de la migration 150 (le regroupement suit la référence corrigée). Pas une migration ; joué par le test 150.
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Ce qu'il fait : retire la fonction regroupement_suit_reference et le repère regroupement_suit_reference_installee. Le serveur voit alors « pas installée » et ne fait plus
-- suivre aucun regroupement (comme avant 150).
-- Ce qu'il ne fait PAS : il ne remet AUCUN regroupement à sa place d'avant. Les regroupements déjà déplacés restent sur le nouvel article ; l'ancien est archivé (pas effacé) et
-- le journal (rapprochements_articles, « regroupement suit la reference corrigee ») dit d'où il vient : une personne peut le refaire à la main depuis l'écran des articles.
-- Pour tout remettre : rejouer migrations/150_regroupement_suit_reference.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.regroupement_suit_reference(uuid);
drop function if exists public.regroupement_suit_reference_installee();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
