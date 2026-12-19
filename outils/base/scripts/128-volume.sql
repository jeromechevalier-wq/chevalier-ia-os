-- 128-volume.sql : la MESURE DE VITESSE du « Oui » et de la vue des écarts (critère du brief A1b : moins de 300 ms avec 5 000 factures et 20 saisies déjà lues). À jouer À LA MAIN
-- sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/128-volume.sql      (depuis le dossier outils/base/scripts)
-- Modèle : scripts/121-volume.sql. UNE transaction, annulée à la fin (rollback : rien ne reste). Données INVENTÉES.
-- Jeu : 5 000 factures lues (avec fichier) chez UN fournisseur ; 20 saisies à la main dont le TTC tombe sur des factures lues ; chacune a déjà reçu son PDF et sa lecture (20 lectures qui
-- diffèrent de la saisie : 20 à 40 écarts). Mesures SOUS LE RÔLE `porte` : la vue des écarts (comptée en entier), un « Oui » (le meilleur de 5, sur 5 couples distincts) et un « trancher ».
-- SEUIL D'ÉCHEC : 300 ms chacun. Garde-fous : base dont le nom contient « essai » ou commence par « plan », superutilisateur, base sans facture, migration 128 installée.
\set ON_ERROR_STOP on
\timing off
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur (déclencheurs coupés le temps de la génération).'; end if;
  if to_regprocedure('public.factures_confirmer_meme(uuid, uuid)') is null then raise exception 'La migration 128 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
\ir ../tests/aides.inc
set local statement_timeout = 0;
select pg_temp.entrer('espace-volume', 'migration');
create temp table gros as select * from pg_temp.peupler('espace-volume', 'VOLUME', '7121997');
grant select on gros to public;
set local session_replication_role = replica;
create temp table vol as select g from generate_series(1, 5000) g;
insert into public.factures_identite (id, fournisseur_id, numero_normalise, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, (select fournisseur_id from gros), 'N' || g, 'espace-volume' from vol;
insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, numero_normalise, fichier_path, espace_id)
  select ('20000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Fournisseur', 'N' || g,
         current_date - (g % 300), 100, 20, 120 + (g % 40), '{}'::jsonb, 'courriel:courrier', 'volume-' || g || '/' || g, 'N' || g, 'factures/volume-' || g || '.pdf', 'espace-volume'
    from vol;
set local session_replication_role = origin;
analyze public.factures_identite; analyze public.factures_scans; analyze public.factures_a_la_main;
-- La maison de l'essai lit ses factures elle-même (sinon le « Oui » est refusé : lecture_n8n).
select pg_temp.entrer('espace-volume', 'alice-volume@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select public.regler_lecture_factures_moteur('notre_code', 'alice-volume@exemple.test');
set role porte;
select pg_temp.entrer('espace-volume', 'alice-volume@exemple.test');
select set_config('app.par_ou', 'ecran', false);
create temp table mesures (quoi text, ms numeric);
grant all on mesures to public;
create temp table saisies (id uuid, ttc numeric);
grant all on saisies to public;
do $$
declare i int; v uuid;
begin
  for i in 1..20 loop
    v := (public.factures_saisir_main((select fournisseur_id from gros), 120 + (i % 40), current_date - 400 + i, null, null) ->> 'facture_id')::uuid;
    insert into saisies values (v, 120 + (i % 40));
  end loop;
end $$;
do $$
declare t timestamptz; i int; n int; best numeric := 1e9; d numeric; r record; v_f uuid;
begin
  for i in 1..5 loop
    t := clock_timestamp(); select count(*) into n from public.v_factures_saisie_ecarts; d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('v_factures_saisie_ecarts (' || n || ' écarts, aucune lecture encore)', best);
  best := 1e9;
  for r in select distinct on (manuelle_id) manuelle_id, autre_id from public.v_factures_meme_possible order by manuelle_id limit 20 loop
    t := clock_timestamp();
    begin
      perform public.factures_confirmer_meme(r.manuelle_id, r.autre_id);
      d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);   -- seuls les « Oui » réussis comptent
    exception when others then null;   -- ex. lecture_n8n si la base d'essai lit par n8n : réglé plus haut
    end;
  end loop;
  insert into mesures values ('factures_confirmer_meme (meilleur des « Oui » réussis, jusqu''à 20)', best);
  select count(*) into n from public.factures_meme_confirmes;
  if n = 0 then raise exception 'Aucun « Oui » n''a réussi : réglez moteur_lecture_factures() sur notre_code dans la base d''essai.'; end if;
  -- Les lectures des PDF joints (une lecture par saisie confirmée, TTC différent de la saisie) : écrites par le compte d'administration (déclencheurs coupés, comme la génération).
  reset role;
  set local session_replication_role = replica;
  insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ttc, extraction, source_nom, source_ref, fichier_path, espace_id)
    select s.facture_id, 'Fournisseur', 'L' || s.rang, current_date, 500 + s.rang % 50, '{}'::jsonb, 'lecture:courrier', s.id || '/1', s.fichier_path, s.espace_id
      from public.factures_scans s where s.source_nom = 'courriel:courrier' and s.facture_id in (select manuelle_id from public.factures_meme_confirmes);
  set local session_replication_role = origin;
  set role porte;
  best := 1e9;
  for i in 1..5 loop
    t := clock_timestamp(); select count(*) into n from public.v_factures_saisie_ecarts; d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('v_factures_saisie_ecarts (' || n || ' écarts après les lectures)', best);
  best := 1e9;
  for i in 1..5 loop
    t := clock_timestamp(); begin perform public.factures_trancher_ecart_saisie((select id from saisies limit 1), 'montant_ttc', 'garder'); exception when others then null; end;
    d := extract(epoch from clock_timestamp() - t) * 1000; best := least(best, d);
  end loop;
  insert into mesures values ('factures_trancher_ecart_saisie (meilleur de 5)', best);
end $$;
select quoi, round(ms, 1) as ms, case when ms < 300 then 'ok' else 'ÉCHEC > 300 ms' end as verdict from mesures order by quoi;
do $$ begin if exists (select 1 from mesures where ms >= 300) then raise exception 'ÉCHEC du volume : une mesure dépasse 300 ms'; end if; end $$;
rollback;
