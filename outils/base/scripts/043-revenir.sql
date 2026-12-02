-- 043 : RETOUR ARRIÈRE. Retire ce que 043 a ajouté pour décider des hausses : les trois vues (v_hausses_a_traiter, v_decisions_hausses, v_hausses_etat)
-- et la fonction decider_hausse ; retire à la porte le droit d'écrire dans decisions_hausses (ajouter, archiver).
-- Ce n'est PAS une migration (le test 45 le joue sur une base jetable).
--
-- GARDÉ exprès : la table decisions_hausses et ses lignes (les décisions déjà prises restent lisibles et dans le journal), sa garde, son registre,
-- son mode d'emploi, et liste_decisions_hausse() (la contrainte de liste de la table l'utilise). Aucune ligne n'est écrite ni effacée.
-- L'écran se replie seul : sans la vue v_hausses_etat, la carte n'a plus de boutons ni de pastille (lecture de secours de donnees.js) ; l'export
-- « Décisions sur les hausses » donne un fichier avec l'en-tête seul et un message.
--
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/043-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/043_hausses_traitees.sql.
-- ORDRE avec 046 : 046-revenir, puis 044-revenir, puis ce fichier (il refuse tant que 046 est installée : il retirerait sans le dire la vue de 046).

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 051 (02/12/2026) : refus tant que 051 est installée (051-revenir d'abord) : 051 a refait v_hausses_etat et v_negociations, et ses vues lisent les tables de 043 et 048.
select (to_regclass('public.v_prix_reference') is not null) as revenir_043_bloque_051 \gset
\if :revenir_043_bloque_051
do $$ begin raise exception '043-revenir : la migration 051 est installée : joue d''abord scripts/051-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif
select coalesce(pg_get_viewdef(to_regclass('public.v_hausses_cartes')) ~ 'couverture', false) as revenir_043_bloque \gset
\if :revenir_043_bloque
do $$ begin raise exception '043-revenir : la migration 046 est installée : joue d''abord scripts/046-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

drop view if exists public.v_hausses_cartes;     -- 044 (elle lit v_hausses_etat) : si 044-revenir n'a pas été joué avant
drop view if exists public.v_hausses_a_traiter;
drop view if exists public.v_decisions_hausses;
drop view if exists public.v_hausses_etat;
drop function if exists public.decider_hausse(uuid, text, date, numeric, text, uuid);
do $$ begin
  if to_regclass('public.decisions_hausses') is not null then
    revoke insert, update on public.decisions_hausses from porte;
  end if;
end $$;
