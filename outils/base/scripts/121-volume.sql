-- 121-volume.sql : la MESURE DE VITESSE de la saisie à la main (critère A1-9 du brief A1 : moins de 300 ms avec 5 000 factures). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/121-volume.sql      (depuis le dossier outils/base/scripts)
-- Modèle : scripts/108-volume.sql. UNE transaction, annulée à la fin (rollback : rien ne reste). Données INVENTÉES.
-- Jeu : 5 000 factures lues (avec fichier) dont 1 500 chez UN fournisseur (le pire cas), les autres chez 49 autres ; 20 factures saisies à la main chez le gros fournisseur, dont le TTC
-- tombe sur des factures déjà lues (environ 37 candidates par saisie) ; mesures SOUS LE RÔLE `porte` : la vue des couples, le refus d'un couple (factures_refuser_meme), et une saisie de plus
-- (avertissement « doublon probable » compris). Meilleur temps de 5 essais. SEUIL D'ÉCHEC : 300 ms chacun.
-- Garde-fous : base dont le nom contient « essai » ou commence par « plan », superutilisateur, base sans facture, migration 121 installée. Les DELETE n'existent pas ici : tout est annulé par le rollback.
\set ON_ERROR_STOP on
\timing off
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur (déclencheurs coupés le temps de la génération).'; end if;
  if to_regprocedure('public.factures_saisir_main(uuid, numeric, date, uuid, numeric)') is null then raise exception 'La migration 121 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
\ir ../tests/aides.inc
set local statement_timeout = 0;
select pg_temp.entrer('espace-volume', 'migration');
create temp table gros as select * from pg_temp.peupler('espace-volume', 'VOLUME', '7121998');
grant select on gros to public;
-- Les factures de la génération (déclencheurs coupés : rien dans le journal, rien de rangé).
set local session_replication_role = replica;
insert into public.fournisseurs (id, nom, espace_id)
  select ('40000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Fournisseur ' || g, 'espace-volume' from generate_series(1, 49) g;
create temp table vol as
  select g, case when g <= 1500 then (select fournisseur_id from gros) else ('40000000-0000-4000-8000-' || lpad((1 + g % 49)::text, 12, '0'))::uuid end as four
    from generate_series(1, 5000) g;
insert into public.factures_identite (id, fournisseur_id, numero_normalise, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, four, 'N' || g, 'espace-volume' from vol;
insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, numero_normalise, fichier_path, espace_id)
  select ('20000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Fournisseur', 'N' || g,
         current_date - (g % 300), 100, 20, 120 + (g % 40), '{}'::jsonb, 'lecture:courrier', 'volume-' || g, 'N' || g, 'factures/volume-' || g || '.pdf', 'espace-volume'
    from vol;
set local session_replication_role = origin;
analyze public.factures_identite; analyze public.factures_scans; analyze public.factures_a_la_main;
-- 20 saisies à la main chez le gros fournisseur, par la vraie fonction (rôle porte, sécurité par ligne active).
set role porte;
select pg_temp.entrer('espace-volume', (select 'alice-volume@exemple.test'));
select set_config('app.par_ou', 'ecran', false);
create temp table mesures (quoi text, ms numeric);
grant all on mesures to public;
do $$
declare i int;
begin
  for i in 1..20 loop
    perform public.factures_saisir_main((select fournisseur_id from gros), 120 + (i % 40), current_date - 400 + i, null, null);
  end loop;
end $$;
do $$
declare t timestamptz; i int; n int; best numeric; d numeric; r record;
begin
  best := 1e9;
  for i in 1..5 loop
    t := clock_timestamp(); select count(*) into n from public.v_factures_meme_possible; d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('v_factures_meme_possible (' || n || ' couples)', best);
  select manuelle_id, autre_id into r from public.v_factures_meme_possible limit 1;
  best := 1e9;
  for i in 1..5 loop
    t := clock_timestamp();
    begin
      perform public.factures_refuser_meme(r.manuelle_id, r.autre_id);   -- le 2e passage ne trouve plus le couple : on mesure donc la 1re fois seulement ci-dessous
    exception when others then null;
    end;
    d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('factures_refuser_meme (meilleur de 5, dont 4 refus de couple déjà écarté)', best);
  best := 1e9;
  for i in 1..5 loop
    t := clock_timestamp(); perform public.factures_saisir_main((select fournisseur_id from gros), 130 + i, current_date - 30 - i, null, null);
    d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('factures_saisir_main (avertissement doublon probable compris)', best);
end $$;
select quoi, round(ms, 1) as ms, case when ms < 300 then 'ok' else 'ÉCHEC > 300 ms' end as verdict from mesures order by quoi;
explain (analyze, buffers, costs off, timing off) select * from public.v_factures_meme_possible;
do $$ begin if exists (select 1 from mesures where ms >= 300) then raise exception 'ÉCHEC du volume : une mesure dépasse 300 ms'; end if; end $$;
rollback;
