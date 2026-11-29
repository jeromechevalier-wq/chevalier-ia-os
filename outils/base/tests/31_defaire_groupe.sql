-- 31 : « défaire le groupe » en un seul geste, et plus jamais un groupe réduit à 1 article (migration 029, PR A43 b du 29/11/2026). Données INVENTÉES.
-- A43b-1 : defaire_groupe défait un groupe de 2 puis un groupe de 3 : tous les articles redeviennent libres, une ligne « dissociation » au journal
--          pour chacun (signée par la personne), la référence se désactive ; les suggestions de l'IA de la même référence ne sont pas touchées.
-- A43b-2 : dissocier 1 article d'un groupe de 2 est refusé (groupe_un_seul_article) et rien ne change ; d'un groupe de 3, c'est permis ;
--          un article seul sur sa référence (« Seul ») se dissocie toujours.
-- A43b-5 : defaire_groupe reçoit la liste des articles que la personne a vus : si les validés de la référence ne sont pas exactement ceux-là (un en plus,
--          un en moins), refus groupe_a_relire et rien ne bouge (relecture Fable du 29/11/2026).
-- A43b-3 : defaire_groupe reprend les contrôles de dissocier_rapprochement : qui obligatoire, référence d'un autre espace introuvable (et intacte),
--          rien à défaire, que des suggestions ; droits : rôle porte seulement (jamais robot_reflets, indicateurs ni public).
\ir aides.inc

set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7310001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7310001');
create temp table g31 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g31 to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- Les groupes : un article fournisseur par nom, rattaché (validé) à sa référence ; m2 et m3 sont des suggestions de l'IA.
do $$
declare
  v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test';
  v_g record; v_ref uuid; v_art uuid; v_nom text;
begin
  for v_g in select * from (values ('R2', array['a1', 'a2']), ('R3', array['b1', 'b2', 'b3']), ('R2B', array['c1', 'c2']),
                                   ('R3B', array['d1', 'd2', 'd3']), ('RSEUL', array['e1']), ('RMIX', array['m1']), ('RSUG', array[]::text[])) as t(ref, membres) loop
    v_ref := public.creer_article_reference('Référence ' || v_g.ref || ' MARQA', 'kg', v_qui);
    insert into g31 values (v_g.ref, v_ref);
    foreach v_nom in array v_g.membres loop
      v_art := public.article_pour_ligne(v_four, 'REF-31-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null);
      insert into g31 values (v_nom, v_art);
      perform public.valider_rapprochement(v_art, v_ref, 1, v_qui);
    end loop;
  end loop;
  -- Suggestions de l'IA (non validées) : m2, m3 sur RMIX ; s1, s2 sur RSUG.
  foreach v_nom in array array['m2', 'm3', 's1', 's2'] loop
    v_art := public.article_pour_ligne(v_four, 'REF-31-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null);
    insert into g31 values (v_nom, v_art);
    perform public.suggerer_rapprochement(v_art, (select id from g31 where nom = case when v_nom like 'm%' then 'RMIX' else 'RSUG' end), 1, 'n8n');
  end loop;
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from g31 where nom = p $$;
create or replace function pg_temp.valides(p_ref text) returns int language sql as $$
  select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id(p_ref) and valide_le is not null $$;
create or replace function pg_temp.dissociations(p_art text) returns int language sql as $$
  select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id(p_art) and action = 'dissociation' $$;
-- ids(noms) : les identifiants des articles nommés (la liste que l'écran a montrée et que la personne a confirmée).
create or replace function pg_temp.ids(p text[]) returns uuid[] language sql as $$ select array_agg(id order by id) from g31 where nom = any(p) $$;
grant execute on function pg_temp.id(text), pg_temp.valides(text), pg_temp.dissociations(text), pg_temp.ids(text[]) to public;

-- ------------------------------------------------------------------ A43b-2 : dissocier un seul article
do $$ begin
  perform pg_temp.egal(pg_temp.valides('R2B'), 2, 'A43b-2 départ : groupe de 2');
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('c1'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('c2'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.egal(pg_temp.valides('R2B'), 2, 'A43b-2 : groupe de 2 refusé, les 2 articles restent rattachés');
  perform pg_temp.egal(pg_temp.dissociations('c1') + pg_temp.dissociations('c2'), 0, 'A43b-2 : rien au journal après le refus');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R2B')), true, 'A43b-2 : la référence reste active');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id in (pg_temp.id('c1'), pg_temp.id('c2')) and archive_le is not null), 0,
                       'A43b-2 : aucun rapprochement archivé');

  -- Groupe de 3 : un article sort (il en reste 2) ; le suivant est refusé (il n'en resterait qu'un).
  perform public.dissocier_rapprochement(pg_temp.id('d1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('R3B'), 2, 'A43b-2 : groupe de 3 → 2 permis');
  perform pg_temp.egal(pg_temp.dissociations('d1'), 1, 'A43b-2 : la dissociation de d1 est au journal');
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('d2'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.egal(pg_temp.valides('R3B'), 2, 'A43b-2 : le groupe devenu 2 ne descend pas à 1');

  -- « Seul » : un article seul sur sa référence se dissocie toujours (la référence se désactive).
  perform public.dissocier_rapprochement(pg_temp.id('e1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('RSEUL'), 0, 'A43b-2 : un article seul se dissocie');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RSEUL')), false, 'A43b-2 : référence seule désactivée');

  -- Un validé avec des suggestions sur la même référence : seul le validé compte, il se dissocie (les suggestions restent).
  perform public.dissocier_rapprochement(pg_temp.id('m1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('RMIX'), 0, 'A43b-2 : un seul validé (plus des suggestions) se dissocie');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RMIX') and valide_le is null), 2,
                       'A43b-2 : les suggestions de la même référence restent');
  perform public.valider_rapprochement(pg_temp.id('m1'), pg_temp.id('RMIX'), 1, 'alice-marqa@exemple.test');   -- remis pour A43b-1

  -- Les anciens refus de dissocier_rapprochement restent les mêmes.
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('s1'), 'alice-marqa@exemple.test'), 'rapprochement_non_valide');
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('e1'), 'alice-marqa@exemple.test'), 'rapprochement_introuvable');
  perform pg_temp.doit_echouer(format('select public.dissocier_rapprochement(%L, %L)', pg_temp.id('a1'), ' '), 'qui_obligatoire');
end $$;

-- ------------------------------------------------------------------ A43b-5 : la liste des articles vus doit être EXACTEMENT celle des validés (relecture Fable)
do $$ begin
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), pg_temp.ids(array['a1']), 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), pg_temp.ids(array['a1', 'a2', 'c1']), 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), pg_temp.ids(array['a1', 'c1']), 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, null, %L)', pg_temp.id('R2'), 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), '{}', 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.egal(pg_temp.valides('R2'), 2, 'A43b-5 : un refus « à relire » ne touche à rien');
  perform pg_temp.egal(pg_temp.dissociations('a1') + pg_temp.dissociations('a2'), 0, 'A43b-5 : rien au journal');
  -- Un 3e article validé arrive APRÈS la photo de l'écran : la liste vue (a1, a2) est refusée, le nouveau n'est jamais dissocié en silence.
  insert into g31 values ('n1', public.article_pour_ligne((select fournisseur_id from ids_a), 'REF-31-n1', 'Article n1', 'kg', null, null, 'alice-marqa@exemple.test', null));
  perform public.valider_rapprochement(pg_temp.id('n1'), pg_temp.id('R2'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), pg_temp.ids(array['a1', 'a2']), 'alice-marqa@exemple.test'), 'groupe_a_relire');
  perform pg_temp.egal(pg_temp.valides('R2'), 3, 'A43b-5 : le groupe de 3 est intact');
  perform public.dissocier_rapprochement(pg_temp.id('n1'), 'alice-marqa@exemple.test');   -- le groupe redevient (a1, a2)
end $$;

-- ------------------------------------------------------------------ A43b-1 : défaire tout un groupe d'un seul coup
do $$ begin
  -- Groupe de 2 : la liste exacte (dans n'importe quel ordre, un doublon ne gêne pas) est acceptée.
  perform public.defaire_groupe(pg_temp.id('R2'), array[pg_temp.id('a2'), pg_temp.id('a1'), pg_temp.id('a2')], 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id in (pg_temp.id('a1'), pg_temp.id('a2'))), 0,
                       'A43b-1 : groupe de 2 défait, les 2 articles sont libres');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id in (pg_temp.id('a1'), pg_temp.id('a2')) and archive_le is not null), 2,
                       'A43b-1 : les 2 rapprochements sont gardés (archivés)');
  perform pg_temp.egal(pg_temp.dissociations('a1'), 1, 'A43b-1 : journal de a1');
  perform pg_temp.egal(pg_temp.dissociations('a2'), 1, 'A43b-1 : journal de a2');
  perform pg_temp.egal((select string_agg(distinct qui, ',') from public.journal_modifications where table_nom = 'rapprochements_articles'
                         and enregistrement_id in (pg_temp.id('a1'), pg_temp.id('a2')) and action = 'dissociation'), 'alice-marqa@exemple.test', 'A43b-1 : journal signé par la personne');
  perform pg_temp.egal((select (avant ->> 'article_reference_id')::uuid from public.journal_modifications where table_nom = 'rapprochements_articles'
                         and enregistrement_id = pg_temp.id('a1') and action = 'dissociation'), pg_temp.id('R2'), 'A43b-1 : le journal garde le rapprochement d''avant');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R2')), false, 'A43b-1 : la référence se désactive');

  -- Groupe de 3.
  perform public.defaire_groupe(pg_temp.id('R3'), pg_temp.ids(array['b1', 'b2', 'b3']), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('R3'), 0, 'A43b-1 : groupe de 3 défait');
  perform pg_temp.egal(pg_temp.dissociations('b1') + pg_temp.dissociations('b2') + pg_temp.dissociations('b3'), 3, 'A43b-1 : 3 lignes au journal');

  -- Le groupe réduit à 2 (R3B) se défait aussi en un geste.
  perform public.defaire_groupe(pg_temp.id('R3B'), pg_temp.ids(array['d2', 'd3']), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('R3B'), 0, 'A43b-1 : groupe de 3 devenu 2, défait');

  -- Validés et suggestions sur la même référence : seuls les validés sortent, la référence reste active (les suggestions la visent encore).
  perform public.defaire_groupe(pg_temp.id('RMIX'), pg_temp.ids(array['m1']), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('RMIX'), 0, 'A43b-1 : le validé de RMIX sort');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RMIX') and valide_le is null), 2,
                       'A43b-1 : les suggestions de l''IA ne sont pas touchées');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RMIX')), true, 'A43b-1 : référence encore visée par des suggestions : active');
end $$;

-- ------------------------------------------------------------------ A43b-3 : contrôles et droits de defaire_groupe
do $$ begin
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2B'), pg_temp.ids(array['c1', 'c2']), ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, null)', pg_temp.id('R2B'), pg_temp.ids(array['c1', 'c2'])), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('R2'), pg_temp.ids(array['a1', 'a2']), 'alice-marqa@exemple.test'), 'rapprochement_introuvable');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', gen_random_uuid(), pg_temp.ids(array['a1']), 'alice-marqa@exemple.test'), 'rapprochement_introuvable');
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', pg_temp.id('RSUG'), pg_temp.ids(array['s2']), 'alice-marqa@exemple.test'), 'rapprochement_non_valide');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RSUG')), 2, 'A43b-3 : les suggestions restent');
  perform pg_temp.egal(pg_temp.valides('R2B'), 2, 'A43b-3 : un refus ne touche à rien');
  -- Une référence de l'espace B, depuis A : invisible, donc introuvable.
  perform pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', (select reference_id from ids_b), array[(select article_id from ids_b)], 'alice-marqa@exemple.test'), 'rapprochement_introuvable');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = (select reference_id from ids_b) and valide_le is not null), 1,
                       'A43b-3 : le rapprochement de B est intact');
end $$;
-- Sans espace : rien n'est visible, donc rien à défaire.
select pg_temp.entrer('', 'alice-marqa@exemple.test');
select pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', (select reference_id from ids_b), array[(select article_id from ids_b)], 'alice-marqa@exemple.test'), null);

-- Le robot de n8n (ancienne voie) ne lance pas defaire_groupe.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
select pg_temp.doit_echouer(format('select public.defaire_groupe(%L, %L, %L)', (select id from g31 where nom = 'R2B'), (select array_agg(id) from g31 where nom in ('c1', 'c2')), 'n8n'), 'MESSAGE:permission denied');
reset role;
do $$
declare r text;
begin
  if not has_function_privilege('porte', 'public.defaire_groupe(uuid, uuid[], text, uuid)', 'EXECUTE') then raise exception 'A43b-3 : defaire_groupe refusée à porte'; end if;
  foreach r in array array['public', 'robot_reflets', 'indicateurs'] loop
    if has_function_privilege(r, 'public.defaire_groupe(uuid, uuid[], text, uuid)', 'EXECUTE') then raise exception 'A43b-3 : defaire_groupe ouverte à %', r; end if;
  end loop;
end $$;
