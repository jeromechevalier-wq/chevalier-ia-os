-- 228 : LE COMPTAGE DU RAPPORT MENSUEL (porte `comptageMensuel`). Données INVENTÉES, montants à partir de 100 €.
-- Les requêtes préparées ici sont celles de functions/src/base/comptage-mensuel.js (tests/comptage-mensuel.test.js vérifie qu'elles restent identiques).
\ir aides.inc
reset role;
\ir ../migrations/228_comptage_mensuel.sql
\ir ../migrations/228_comptage_mensuel.sql

-- Données posées sans les déclencheurs (on veut choisir les dates d'entrée).
alter table public.fournisseurs disable trigger user;
alter table public.factures_identite disable trigger user;
alter table public.factures_decisions disable trigger user;
alter table public.achats_bl_recus disable trigger user;
alter table public.achats_suppressions disable trigger user;
alter table public.couts_ia disable trigger user;

do $$
declare v_essai uuid := gen_random_uuid(); v_f uuid; v_b uuid; r record; v_source uuid; v_piece uuid;
begin
  perform pg_temp.entrer('espace-228', 'alice@exemple.test');
  insert into public.fournisseurs (id, nom, essai) values (v_essai, 'Fournisseur d''essai', true);
  -- Factures : (entrée dans l'outil, sorte)
  for r in select * from (values
      ('2026-10-31 22:59:59+00'::timestamptz, 'avant'),      -- 31/10 à 23:59:59 à Paris : octobre
      ('2026-10-31 23:00:00+00', 'simple'),                  -- 01/11 à 0 h à Paris : novembre
      ('2026-11-30 22:59:59+00', 'simple'),                  -- 30/11 à 23:59:59 à Paris : novembre
      ('2026-11-30 23:00:00+00', 'apres'),                   -- 01/12 à Paris
      ('2026-11-10 10:00+00', 'test'), ('2026-11-10 10:00+00', 'fournisseur_essai'),
      ('2026-11-10 10:00+00', 'rejetee'), ('2026-11-10 10:00+00', 'rouverte'), ('2026-11-10 10:00+00', 'supprimee')) x(le, sorte) loop
    v_f := gen_random_uuid();
    insert into public.factures_identite (id, cree_le, test, fournisseur_id)
    values (v_f, r.le, r.sorte = 'test', case when r.sorte = 'fournisseur_essai' then v_essai end);
    if r.sorte in ('rejetee', 'rouverte') then
      insert into public.factures_decisions (facture_id, decision, decide_par, motif_refus) values (v_f, 'refuser', 'alice@exemple.test', 'Essai');
    end if;
    if r.sorte = 'rouverte' then
      insert into public.factures_decisions (facture_id, decision, decide_par, motif) values (v_f, 'rouverte', 'alice@exemple.test', 'Essai');
    end if;
    if r.sorte = 'supprimee' then
      insert into public.achats_suppressions (facture_id, geste) values (v_f, 'supprimer');
    end if;
  end loop;
  -- Bons de livraison : un d'octobre, deux de novembre dont un supprimé.
  for r in select * from (values ('2026-10-31 12:00+00'::timestamptz, false), ('2026-11-15 12:00+00', false), ('2026-11-16 12:00+00', true)) x(le, supprime) loop
    v_b := gen_random_uuid(); v_source := gen_random_uuid(); v_piece := gen_random_uuid();
    insert into public.achats_bl_recus (id, source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le)
    values (v_b, 'courriel:courrier', v_source || '/' || v_piece, 'courrier', v_source::text, v_piece::text, 'courrier/essai/bl.pdf', r.le);
    if r.supprime then insert into public.achats_suppressions (bl_recu_id, geste) values (v_b, 'supprimer'); end if;
  end loop;
  -- Coûts de l'IA : deux avec prix, un sans prix, un de décembre.
  insert into public.couts_ia (cree_le, workflow, etape, source_nom, source_ref, cout_eur, taux_usd_eur, date_taux) values
    ('2026-11-02 08:00+00', 'essai', 'lecture', 'openrouter', 'a', 0.1234, 0.9, '2026-11-02'),
    ('2026-11-03 08:00+00', 'essai', 'lecture', 'openrouter', 'b', 1.0000, 0.9, '2026-11-03'),
    ('2026-11-04 08:00+00', 'essai', 'lecture', 'openrouter', 'c', null, null, null),
    ('2026-11-30 23:30+00', 'essai', 'lecture', 'openrouter', 'd', 100, 0.9, '2026-12-01');
  -- Un autre espace : jamais compté.
  perform pg_temp.entrer('autre-228', 'alice@exemple.test');
  insert into public.factures_identite (id, cree_le, test) values (gen_random_uuid(), '2026-11-10 10:00+00', false);
  insert into public.couts_ia (cree_le, workflow, etape, source_nom, source_ref, cout_eur, taux_usd_eur, date_taux)
  values ('2026-11-02 08:00+00', 'essai', 'lecture', 'openrouter', 'a', 100, 0.9, '2026-11-02');
end $$;

set role robot_comptage;
select pg_temp.entrer('espace-228', 'robot:comptage');
-- Les trois requêtes de la porte, mot pour mot.
prepare factures228 (text) as
select count(*)::int as n
  from public.factures_identite i
 where i.espace_id = public.espace_courant()
   and i.cree_le >= ($1::date::timestamp at time zone 'Europe/Paris') and i.cree_le < (($1::date + interval '1 month')::timestamp at time zone 'Europe/Paris')
   and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)
   and coalesce((select d.decision from public.factures_decisions d where d.espace_id = i.espace_id and d.facture_id = i.id order by d.rang desc limit 1), '') <> 'refuser'
   and coalesce((select s.geste from public.achats_suppressions s where s.espace_id = i.espace_id and s.facture_id = i.id order by s.ordre desc limit 1), '') <> 'supprimer';
prepare bons228 (text) as
select count(*)::int as n
  from public.achats_bl_recus b
 where b.espace_id = public.espace_courant()
   and b.recu_le >= ($1::date::timestamp at time zone 'Europe/Paris') and b.recu_le < (($1::date + interval '1 month')::timestamp at time zone 'Europe/Paris')
   and coalesce((select s.geste from public.achats_suppressions s where s.espace_id = b.espace_id and s.bl_recu_id = b.id order by s.ordre desc limit 1), '') <> 'supprimer';
prepare couts228 (text) as
select round(coalesce(sum(c.cout_eur), 0), 2)::float8 as eur,
       count(*)::int as appels,
       (count(*) filter (where c.cout_eur is null))::int as sans_prix
  from public.couts_ia c
 where c.espace_id = public.espace_courant()
   and c.cree_le >= ($1::date::timestamp at time zone 'Europe/Paris') and c.cree_le < (($1::date + interval '1 month')::timestamp at time zone 'Europe/Paris');
create temp table r_f as execute factures228('2026-11-01');
create temp table r_b as execute bons228('2026-11-01');
create temp table r_c as execute couts228('2026-11-01');
do $$ begin
  perform pg_temp.egal((select n from r_f), 3, '228 : factures de novembre (2 bornes de Paris + la rouverte ; ni test, ni rejetée, ni supprimée, ni autre espace)');
  perform pg_temp.egal((select n from r_b), 1, '228 : bons de novembre sans le supprimé');
  perform pg_temp.egal((select concat_ws('|', eur, appels, sans_prix) from r_c), '1.12|3|1', '228 : coût, appels, appels sans prix');
end $$;
do $$
begin
  -- Le rôle ne lit QUE les colonnes du comptage et n'écrit rien.
  perform pg_temp.doit_echouer('select nom from public.fournisseurs', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('select modele from public.couts_ia', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('select decide_par from public.factures_decisions', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('select nom_fichier from public.achats_bl_recus', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('select * from public.factures', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.couts_ia', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.factures_identite set test = true', 'MESSAGE:permission denied');
end $$;
reset role;
