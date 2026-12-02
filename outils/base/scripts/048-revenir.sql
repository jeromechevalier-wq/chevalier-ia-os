-- 048 : RETOUR ARRIÈRE. Retire ce que 048 a ajouté pour lire et noter les négociations : les quatre vues (v_negociations_totaux, v_negociations_a_traiter,
-- v_negociations, v_resultats_decisions) et la fonction noter_resultat_decision ; retire à la porte le droit d'écrire dans resultats_decisions (ajouter, archiver).
-- Ce n'est PAS une migration (le test 49 le joue sur une base jetable ; les tests 45, 46, 47 et 48 le jouent au début pour repartir de la base de 047).
--
-- GARDÉ exprès : la table resultats_decisions et ses lignes (les résultats déjà notés restent lisibles et dans le journal), sa garde, son registre,
-- son mode d'emploi, et liste_resultats_decision() (la contrainte de liste de la table l'utilise). Aucune ligne n'est écrite ni effacée.
-- Aucune vue existante n'avait été modifiée par 048 : rien d'autre à remettre. L'écran et l'assistant se replient seuls (vues absentes : cas vide, sans erreur).
--
-- ORDRE complet des retours arrière : 051-revenir (ce fichier refuse tant que 051 est installée), 049-revenir (s'il existe), puis CE fichier, puis 047-revenir (qui refuse tant que 048 est installée), 046-revenir,
-- 044-revenir, 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/048-revenir.sql
--   commit;
-- Rejouable : sans 048, il ne fait rien. Après un retour arrière, la prochaine installation se refait par migrations/048_resultats_negociation.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 051 (02/12/2026) : refus tant que 051 est installée (051-revenir d'abord) : 051 a refait v_hausses_etat et v_negociations, et ses vues lisent les tables de 043 et 048.
select (to_regclass('public.v_prix_reference') is not null) as revenir_048_bloque_051 \gset
\if :revenir_048_bloque_051
do $$ begin raise exception '048-revenir : la migration 051 est installée : joue d''abord scripts/051-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

drop view if exists public.v_negociations_totaux;
drop view if exists public.v_negociations_a_traiter;
drop view if exists public.v_negociations;
drop view if exists public.v_resultats_decisions;
drop function if exists public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid);
do $$ begin
  if to_regclass('public.resultats_decisions') is not null then
    revoke insert, update on public.resultats_decisions from porte;
  end if;
end $$;
