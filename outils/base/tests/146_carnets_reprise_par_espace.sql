-- 146 : LA REPRISE DES CARNETS FILTRE EXPLICITEMENT PAR ESPACE (migration 146, correctif de 137). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- « Fournisseur MARQA », adresses en exemple.test). Chaque message commence par le numéro de son critère (R-1 à R-7).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
-- LES DEUX MODES DU TESTEUR NE PROUVENT PAS LA MÊME CHOSE, et ce fichier est vert dans les deux :
--   mode normal        : le compte de la séance est SUPERUTILISATEUR, il passe outre la sécurité par ligne. C'est LA preuve du correctif : avec les corps de 137,
--                        les trois fonctions refusent (témoin R-1) ; avec 146, elles ne refont, pour chaque espace, que ses propres articles ;
--   --comme-cloudsql   : le compte de la séance est soumis à la sécurité par ligne forcée : les corps de 137 étaient déjà justes (témoin R-1), 146 ne change rien
--                        au résultat.
-- Chaque comptage de ce fichier porte une condition EXPLICITE sur l'espace (il ne compte donc pas sur la sécurité par ligne, comme la règle qu'il prouve).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ R-6 (début) : la migration se rejoue (second passage sans erreur)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
-- etat(espace) : « N achetés, N avec carnet, N étranger, N écart », l'espace posé le temps de la lecture ET écrit dans chaque condition.
--   achetés     : articles de l'espace qui portent au moins une ligne de facture reliée ;
--   avec carnet : articles de l'espace qui ont au moins un carnet en vigueur ;
--   étranger    : carnets rangés dans l'espace pour un article qui n'est pas de l'espace (toujours 0) ;
--   écart       : lignes de la vue de contrôle pour un article de l'espace.
create or replace function pg_temp.etat(p_espace text) returns text language plpgsql as $$
declare v_avant text := coalesce(current_setting('app.espace_id', true), ''); v text;
begin
  perform set_config('app.espace_id', p_espace, false);
  select (select count(distinct la.article_fournisseur_id) from public.lignes_facture_articles la where la.espace_id = p_espace and la.archive_le is null)
      || ' achetés, ' || (select count(distinct c.article_fournisseur_id) from public.carnets_hausses c where c.espace_id = p_espace and c.archive_le is null)
      || ' avec carnet, ' || (select count(*) from public.carnets_hausses c where c.espace_id = p_espace
                               and not exists (select 1 from public.articles_fournisseur a where a.id = c.article_fournisseur_id and a.espace_id = p_espace))
      || ' étranger, ' || (select count(*) from public.v_carnets_hausses_ecarts x
                            where exists (select 1 from public.articles_fournisseur a where a.id = x.article_fournisseur_id and a.espace_id = p_espace))
      || ' écart' into v;
  perform set_config('app.espace_id', v_avant, false);
  return v;
end $$;
-- rangees(espace) : carnets (tous / archivés / dernière écriture) et lignes de carnet (toutes / archivées) de l'espace : prouve qu'un passage n'écrit rien.
create or replace function pg_temp.rangees(p_espace text) returns text language plpgsql as $$
declare v_avant text := coalesce(current_setting('app.espace_id', true), ''); v text;
begin
  perform set_config('app.espace_id', p_espace, false);
  select (select count(*) || '/' || count(*) filter (where c.archive_le is not null) || '/' || coalesce(max(c.refait_le)::text, '-') from public.carnets_hausses c where c.espace_id = p_espace)
      || ' ' || (select count(*) || '/' || count(*) filter (where l.archive_le is not null) from public.carnets_hausses_lignes l where l.espace_id = p_espace) into v;
  perform set_config('app.espace_id', v_avant, false);
  return v;
end $$;
-- outre() : le compte courant passe-t-il outre la sécurité par ligne (superutilisateur ou BYPASSRLS) ?
create or replace function pg_temp.outre() returns boolean language sql as $$
  select r.rolsuper or r.rolbypassrls from pg_roles r where r.rolname = current_user
$$;
-- essai(espace, requête) : joue la requête dans l'espace donné puis ANNULE tout ce qu'elle a écrit ; rend « ok:<résultat> » ou le message de l'erreur.
create or replace function pg_temp.essai(p_espace text, p_sql text) returns text language plpgsql as $$
declare v_avant text := coalesce(current_setting('app.espace_id', true), ''); v text; v_msg text;
begin
  perform set_config('app.espace_id', p_espace, false);
  begin
    execute p_sql into v;
    raise exception 'ESSAI_ANNULE' using detail = v;
  exception when others then
    get stacked diagnostics v = pg_exception_detail, v_msg = message_text;
    v := case when v_msg = 'ESSAI_ANNULE' then 'ok:' || coalesce(v, '') else v_msg end;
  end;
  perform set_config('app.espace_id', v_avant, false);
  return v;
end $$;
-- json_de(résultat d'un essai) : le résultat en JSON, ou { erreur } si l'essai a échoué ; essai_json(espace, requête) : les deux à la suite.
create or replace function pg_temp.json_de(p text) returns jsonb language sql as $$
  select case when p like 'ok:%' then substr(p, 4)::jsonb else jsonb_build_object('erreur', p) end
$$;
create or replace function pg_temp.essai_json(p_espace text, p_sql text) returns jsonb language sql as $$
  select pg_temp.json_de(pg_temp.essai(p_espace, p_sql))
$$;
-- filtres() : pour chacune des trois fonctions, son corps porte-t-il la condition explicite sur l'espace ?
create or replace function pg_temp.filtres() returns text language sql as $$
  select string_agg(p.proname || ':' || (pg_get_functiondef(p.oid) ~ 'a\.espace_id = (v_e|v_espace)\)')::text, ' ' order by p.proname)
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('carnets_reprendre', 'carnets_refaire_tout', 'carnets_passage_du_jour')
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : 137 retirée, puis des achats dans DEUX espaces (aucun carnet ne se crée)
-- Espace A : deux articles achetés (deux fournisseurs) ; espace B : un article acheté. Les nombres diffèrent exprès.
begin;
set local lock_timeout = '5s';
\ir ../scripts/137-revenir.sql
commit;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7146001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7146002');
-- Le second article de A : une autre facture du même fournisseur, une autre référence, acceptée par le vrai chemin (comme peupler).
do $$
declare v_qui text := 'achats-marqa@exemple.test'; v_role text := current_user; v_f uuid; a record;
begin
  select * into a from ids_a;
  perform pg_temp.entrer('espace-a', v_qui);
  perform pg_temp.robot(v_qui);
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur MARQA', 'F-3', date '2026-11-03', 200, 40, 240, 'factures/MARQA-3.pdf',
          jsonb_build_object('numero', 'F-3', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7146001'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'REF2-MARQA', 'designation', 'Sable MARQA', 'quantite', 4, 'unite', 'sac',
                       'prix_unitaire_ht', 50, 'montant_ht', 200, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  update public.factures set statut = 'acceptee', etablissement_id = a.agence_id, chantier_id = a.chantier_id, decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');

-- ------------------------------------------------------------------ R-1 : LE TÉMOIN. Les corps de 137 seuls (146 pas encore rejouée)
\ir ../migrations/137_carnets_hausses.sql
\ir aides.inc
select pg_temp.entrer('espace-a', 'migration');
do $$
declare v_outre boolean := pg_temp.outre(); v text;
begin
  raise notice 'R-1 : le compte de la séance passe outre la sécurité par ligne : %', v_outre;
  perform pg_temp.egal(pg_temp.filtres(), 'carnets_passage_du_jour:false carnets_refaire_tout:false carnets_reprendre:false', 'R-1 : témoin : les trois corps de 137 n''ont pas la condition sur l''espace');
  perform pg_temp.egal(pg_temp.etat('espace-a'), '2 achetés, 0 avec carnet, 0 étranger, 2 écart', 'R-1 : espace A avant la reprise : deux articles achetés, aucun carnet');
  perform pg_temp.egal(pg_temp.etat('espace-b'), '1 achetés, 0 avec carnet, 0 étranger, 1 écart', 'R-1 : espace B avant la reprise : un article acheté, aucun carnet');
  v := pg_temp.essai('espace-a', 'select public.carnets_refaire_tout()');
  if v_outre then
    perform pg_temp.egal(v like '%n''est pas dans l''espace posé (espace-a)%', true, 'R-1 : témoin : sans 146, un compte qui passe outre la sécurité par ligne est refusé par « tout refaire » (reçu : ' || v || ')');
  else
    perform pg_temp.egal(v, 'ok:2', 'R-1 : témoin : sans 146, sous la sécurité par ligne, « tout refaire » refait les deux articles de A');
  end if;
  v := pg_temp.essai('espace-a', 'select public.carnets_passage_du_jour()');
  if v_outre then
    perform pg_temp.egal(v like '%n''est pas dans l''espace posé (espace-a)%', true, 'R-1 : témoin : sans 146, le passage du jour est refusé de la même façon (reçu : ' || v || ')');
  else
    perform pg_temp.egal(pg_temp.json_de(v), '{"traites": 2, "refaits": 2, "restants": 0}'::jsonb, 'R-1 : témoin : sans 146, sous la sécurité par ligne, le passage du jour refait les deux articles de A');
  end if;
  perform pg_temp.egal(pg_temp.etat('espace-a'), '2 achetés, 0 avec carnet, 0 étranger, 2 écart', 'R-1 : les essais du témoin n''ont rien écrit');
end $$;

-- ------------------------------------------------------------------ R-2 : avec 146, chaque fonction ne voit que les articles de l'espace posé (dans les DEUX modes)
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal(pg_temp.filtres(), 'carnets_passage_du_jour:true carnets_refaire_tout:true carnets_reprendre:true', 'R-2 : les trois corps portent la condition explicite sur l''espace');
  perform pg_temp.egal(pg_temp.essai('espace-a', 'select public.carnets_refaire_tout()'), 'ok:2', 'R-2 : « tout refaire » dans A : ses deux articles, pas celui de B');
  perform pg_temp.egal(pg_temp.essai('espace-b', 'select public.carnets_refaire_tout()'), 'ok:1', 'R-2 : « tout refaire » dans B : son article, pas ceux de A');
  perform pg_temp.egal(pg_temp.essai_json('espace-a', 'select public.carnets_passage_du_jour()'), '{"traites": 2, "refaits": 2, "restants": 0}'::jsonb, 'R-2 : le passage du jour dans A : ses deux articles');
  perform pg_temp.egal(pg_temp.essai_json('espace-b', 'select public.carnets_passage_du_jour()'), '{"traites": 1, "refaits": 1, "restants": 0}'::jsonb, 'R-2 : le passage du jour dans B : son article');
  perform pg_temp.egal(pg_temp.essai_json('espace-a', 'select public.carnets_passage_du_jour(1)'), '{"traites": 1, "refaits": 1, "restants": 1}'::jsonb, 'R-2 : le passage du jour par lots de 1 dans A : un fait, un restant (jamais celui de B)');
  perform pg_temp.egal(pg_temp.etat('espace-a') || ' | ' || pg_temp.etat('espace-b'),
                       '2 achetés, 0 avec carnet, 0 étranger, 2 écart | 1 achetés, 0 avec carnet, 0 étranger, 1 écart', 'R-2 : ces essais n''ont rien écrit');
end $$;

-- ------------------------------------------------------------------ R-3 : LA REPRISE, jouée par le compte de la séance, hors transaction, par lots de 1
select pg_temp.entrer('espace-a', 'migration');
call public.carnets_reprendre(1) \gset
select pg_temp.egal(:p_refaits, 3, 'R-3 : la reprise ne refuse plus et refait trois articles en tout (deux dans A, un dans B)');
do $$
begin
  perform pg_temp.egal(pg_temp.etat('espace-a'), '2 achetés, 2 avec carnet, 0 étranger, 0 écart', 'R-3 : espace A après la reprise : ses deux articles ont leurs carnets, aucun carnet étranger, vue de contrôle vide');
  perform pg_temp.egal(pg_temp.etat('espace-b'), '1 achetés, 1 avec carnet, 0 étranger, 0 écart', 'R-3 : espace B après la reprise : son article a ses carnets, aucun carnet étranger, vue de contrôle vide');
  -- Chaque carnet et chaque ligne de carnet porte l'espace de son article (lu espace par espace, condition explicite).
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c join public.articles_fournisseur a on a.id = c.article_fournisseur_id where c.espace_id <> a.espace_id), 0,
                       'R-3 : aucun carnet rangé dans un autre espace que celui de son article');
end $$;
create temp table apres3 as select e as espace, pg_temp.rangees(e) as r from unnest(array['espace-a', 'espace-b']) e;

-- ------------------------------------------------------------------ R-4 : rejouable (le vrai geste scripts/137-reprise.sql, puis la procédure encore : rien n'est écrit)
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/137-reprise.sql
select pg_temp.entrer('espace-a', 'migration');
call public.carnets_reprendre(200) \gset
select pg_temp.egal(:p_refaits, 0, 'R-4 : la reprise rejouée ne refait rien');
do $$
declare r record;
begin
  for r in select * from apres3 loop
    perform pg_temp.egal(pg_temp.rangees(r.espace), r.r, 'R-4 : ' || r.espace || ' : la reprise rejouée (le script, puis la procédure) n''ajoute ni n''archive aucune ligne');
  end loop;
  perform pg_temp.egal(pg_temp.essai('espace-a', 'select public.carnets_refaire_tout()'), 'ok:0', 'R-4 : « tout refaire » dans A : tout est déjà juste');
  perform pg_temp.egal(pg_temp.essai_json('espace-b', 'select public.carnets_passage_du_jour()'), '{"traites": 0, "refaits": 0, "restants": 0}'::jsonb, 'R-4 : le passage du jour dans B : rien à faire');
end $$;

-- ------------------------------------------------------------------ R-5 : les droits n'ont pas bougé ; aucune fonction ne passe outre
do $$
declare v_role text;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.carnets_reprendre(integer, integer)', 'execute'), false, 'R-5 : ' || v_role || ' ne lance pas la reprise');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.carnets_refaire_tout()', 'execute'), false, 'R-5 : ' || v_role || ' ne refait pas tout');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.carnets_passage_du_jour(integer)', 'execute'), v_role = 'porte', 'R-5 : le passage du jour : la porte seulement (' || v_role || ')');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                         and p.proname in ('carnets_reprendre', 'carnets_refaire_tout', 'carnets_passage_du_jour')), 0, 'R-5 : aucune des trois n''est « security definer »');
end $$;
-- Sous le rôle de la porte (sécurité par ligne de l'espace posé) : le passage du jour marche comme avant, la reprise reste refusée.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
begin
  perform pg_temp.egal(public.carnets_passage_du_jour(), '{"traites": 0, "refaits": 0, "restants": 0}'::jsonb, 'R-5 : sous la porte, le passage du jour de A : rien à faire');
  perform pg_temp.doit_echouer('call public.carnets_reprendre(1)', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('select public.carnets_refaire_tout()', 'MESSAGE:permission denied');
end $$;
reset role;

-- ------------------------------------------------------------------ R-6 et R-7 : le retour arrière (deux fois), puis 146 rejouée (deux fois) ; aucune donnée ne bouge
select pg_temp.entrer('espace-a', 'migration');
begin;
set local lock_timeout = '5s';
\ir ../scripts/146-revenir.sql
commit;
begin;
set local lock_timeout = '5s';
\ir ../scripts/146-revenir.sql
commit;
\ir aides.inc
do $$
declare r record;
begin
  perform pg_temp.egal(pg_temp.filtres(), 'carnets_passage_du_jour:false carnets_refaire_tout:false carnets_reprendre:false', 'R-7 : le retour arrière remet les trois corps de 137');
  perform pg_temp.egal(has_function_privilege('porte', 'public.carnets_reprendre(integer, integer)', 'execute'), false, 'R-7 : après le retour arrière, la porte ne lance toujours pas la reprise');
  perform pg_temp.egal(has_function_privilege('porte', 'public.carnets_passage_du_jour(integer)', 'execute'), true, 'R-7 : après le retour arrière, la porte garde le passage du jour');
  for r in select * from apres3 loop
    perform pg_temp.egal(pg_temp.rangees(r.espace), r.r, 'R-7 : ' || r.espace || ' : le retour arrière ne touche aucun carnet');
  end loop;
end $$;
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc
do $$
declare r record;
begin
  perform pg_temp.egal(pg_temp.filtres(), 'carnets_passage_du_jour:true carnets_refaire_tout:true carnets_reprendre:true', 'R-6 : 146 rejouée deux fois : les trois corps portent la condition');
  for r in select * from apres3 loop
    perform pg_temp.egal(pg_temp.rangees(r.espace), r.r, 'R-6 : ' || r.espace || ' : 146 ne relance pas la reprise et ne modifie aucun carnet');
  end loop;
  perform pg_temp.egal(pg_temp.etat('espace-a') || ' | ' || pg_temp.etat('espace-b'),
                       '2 achetés, 2 avec carnet, 0 étranger, 0 écart | 1 achetés, 1 avec carnet, 0 étranger, 0 écart', 'R-6 : à la fin, tout est juste dans les deux espaces');
end $$;
