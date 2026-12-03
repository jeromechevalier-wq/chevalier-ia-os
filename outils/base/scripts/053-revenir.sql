-- 053 : RETOUR ARRIÈRE. Remet À L'IDENTIQUE la garde de decisions_hausses que 053 a refaite (le texte de 052, mot pour mot : octet pour octet). Retire ce que 053 a ajouté pour lire et
-- écrire la note de suivi : la vue (v_discussions_suivi) et la fonction (noter_suivi_decision) ; retire à la porte le droit de modifier note_suivi, note_suivi_le, note_suivi_par et
-- note_suivi_par_id. Ce n'est PAS une migration (le test 54 le joue sur une base jetable ; les tests 45 à 50, 52 et 53 le jouent au début pour repartir de la base de 052).
--
-- GARDÉ exprès : les quatre colonnes nouvelles, leurs contraintes, leur mode d'emploi, et TOUTES les lignes (rien n'est écrit ni effacé). Les notes de suivi déjà écrites restent
-- dans la table (et dans le journal) ; elles ne sont plus lisibles par l'écran ni l'assistant (vue absente : cas vide, sans erreur).
-- Après ce retour : la porte ne sait plus écrire une note seule (« pas encore installé » à l'écran), tout le reste marche comme avant 053.
--
-- ORDRE complet des retours arrière : CE fichier, puis 052-revenir (qui refuse tant que 053 est installée), 051-revenir (qui refuse tant que 052 est installée), 049-revenir,
-- 048-revenir, 047-revenir, 046-revenir, 044-revenir, 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/053-revenir.sql
--   commit;
-- Rejouable : sans 053, il remet la garde à l'identique (sans effet) et ne retire rien. Après un retour arrière, la prochaine installation se refait par migrations/053_note_suivi.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- Refuse si 052 n'est pas installée : il remettrait sinon la garde de 052 sans le dire (la garde de 052 appelle des colonnes de 052).
select (to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is null or to_regclass('public.decisions_hausses') is null) as revenir_053_sans_052 \gset
\if :revenir_053_sans_052
do $$ begin raise exception '053-revenir : la migration 052 n''est pas installée (noter_contact_decision) : rien n''a été fait.'; end $$;
\quit
\endif

do $do$ begin
  -- La garde : le texte de 052 (seulement si 052 est installée : sa branche lit contacte_le).
  if to_regclass('public.decisions_hausses') is not null
     and exists (select 1 from pg_attribute a where a.attrelid = 'public.decisions_hausses'::regclass and a.attname = 'contacte_le' and not a.attisdropped) then
    execute $v$
create or replace function public.decisions_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
        v_contact text[] := array['contacte_le', 'contacte_par', 'contacte_par_id'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.hausse_par_fonction', true), '') <> 'oui' then
      raise exception 'Une décision sur une hausse se prend seulement avec les boutons de la carte (Prix et hausses)'
        using errcode = 'P0001', detail = 'decision_par_bouton';
    end if;
    new.decide_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  -- 052 : « C'est fait, je l'ai contacté » : la date et la personne passent de vide à rempli, sur une ligne non archivée, pour la ligne nommée par
  -- app.contact_hausse (posé par noter_contact_decision), tout le reste égal.
  if old.archive_le is null and new.archive_le is null
     and old.contacte_le is null and new.contacte_le is not null and new.contacte_par is not null
     and coalesce(current_setting('app.contact_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres - v_contact) = (to_jsonb(old) - v_geres - v_contact) then
    new.contacte_le := now();   -- comme decide_le à l'insertion : la date du contact est celle de la base
    return new;
  end if;
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;
$v$;
    execute 'revoke all on function public.decisions_hausses_garde() from public';
    execute 'grant execute on function public.decisions_hausses_garde() to porte, robot_reflets, indicateurs';
  end if;
end $do$;

drop view if exists public.v_discussions_suivi;
drop function if exists public.noter_suivi_decision(uuid, text, text, uuid);
do $$ begin
  if to_regclass('public.decisions_hausses') is not null
     and exists (select 1 from pg_attribute a where a.attrelid = 'public.decisions_hausses'::regclass and a.attname = 'note_suivi' and not a.attisdropped) then
    revoke update (note_suivi, note_suivi_le, note_suivi_par, note_suivi_par_id) on public.decisions_hausses from porte;
  end if;
end $$;
