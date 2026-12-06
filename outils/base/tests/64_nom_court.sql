-- 64 : « NOM COURT » du fournisseur et de l'article fournisseur (migration 062, décision de Jérôme du 06/12/2026). Données INVENTÉES (espaces espace-a / espace-b, @exemple.test).
-- NC1 : colonnes facultatives, 14 caractères passent et 15 sont refusés (fournisseur), 24 passent et 25 sont refusés (article), espaces seuls = null, aucune ligne réécrite.
-- NC2 : modifier_fournisseur : nom court seul (nom, e-mail et essai intacts), effacer = null, trop long refusé, type faux refusé, garde « essai » inchangée, journal avant/après + par_ou,
--       rien de changé = rien d'écrit, isolement par espace.
-- NC3 : modifier_article_fournisseur : seul nom_court permis (désignation refusée), 24/25, introuvable, isolement, journal, droits (porte oui, indicateurs non).
-- NC4 : le vrai nom n'est jamais modifié ; les clés métier ne changent pas ; 062 rejouée = identique.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7400001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ NC1 + NC2 : le fournisseur
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_nom text; v_email text; v_n int;
begin
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), null::text, 'NC1 : le nom court est vide au départ (la migration ne remplit rien)');
  v_nom := (select nom from public.fournisseurs where id = v_four);
  v_email := (select email from public.fournisseurs where id = v_four);
  perform public.modifier_fournisseur(v_four, '{"nom_court": "  Mat.   Sud  "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), 'Mat. Sud', 'NC2 : nom court écrit (espaces rangés)');
  perform pg_temp.egal((select nom from public.fournisseurs where id = v_four), v_nom, 'NC4 : le vrai nom est inchangé');
  perform pg_temp.egal((select email from public.fournisseurs where id = v_four), v_email, 'NC2 : un appel {nom_court} seul laisse l''e-mail intact');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), false, 'NC2 : ... et la case essai');
  perform pg_temp.egal((select avant::text || '|' || apres::text || '|' || par_ou from public.journal_modifications
                         where table_nom = 'fournisseurs' and enregistrement_id = v_four and action = 'modification' and apres ? 'nom_court' and qui = 'alice-marqa@exemple.test'),
                       '{"nom": "' || v_nom || '", "email": null, "nom_court": null}|{"nom": "' || v_nom || '", "email": null, "nom_court": "Mat. Sud"}|ecran',
                       'NC2 : journal avant/après et par_ou');
  -- 14 caractères passent, 15 sont refusés.
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom_court', repeat('é', 14)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select char_length(nom_court) from public.fournisseurs where id = v_four), 14, 'NC1 : 14 caractères passent');
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, jsonb_build_object('nom_court', repeat('é', 15)), 'alice-marqa@exemple.test'), 'nom_court_trop_long');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom_court": 12}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('update public.fournisseurs set nom_court = %L where id = %L', repeat('x', 15), v_four), null);
  perform pg_temp.doit_echouer(format('update public.fournisseurs set nom_court = %L where id = %L', ' x', v_four), null);
  perform pg_temp.doit_echouer(format('update public.fournisseurs set nom_court = %L where id = %L', '', v_four), null);
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'NC2 : un refus n''écrit rien');
  -- Rien de changé = rien d'écrit.
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom_court', repeat('é', 14)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'NC2 : rien de changé = rien d''écrit');
  -- Nom court avec le nom : les deux changent, l'essai reste gardé (écran seulement).
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA", "nom_court": "Court"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || nom_court from public.fournisseurs where id = v_four), 'Fournisseur MARQA|Court', 'NC2 : nom et nom court ensemble');
  perform public.modifier_fournisseur(v_four, '{"essai": true, "nom_court": "Court"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), true, 'NC2 : essai (écran) toujours accepté avec un nom court');
  perform public.modifier_fournisseur(v_four, '{"essai": false}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), 'Court', 'NC2 : un appel sans nom_court laisse le nom court intact');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": true}', 'alice-marqa@exemple.test'), 'essai_reserve');
  perform set_config('app.par_ou', 'ecran', false);
  -- Effacer : espaces seuls et null = retour au vrai nom.
  perform public.modifier_fournisseur(v_four, '{"nom_court": "   "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), null::text, 'NC2 : espaces seuls = null');
  perform public.modifier_fournisseur(v_four, '{"nom_court": "Court"}', 'alice-marqa@exemple.test');
  perform public.modifier_fournisseur(v_four, '{"nom_court": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), null::text, 'NC2 : effacer = null');
  perform pg_temp.egal((select nom from public.fournisseurs where id = v_four), 'Fournisseur MARQA', 'NC4 : le vrai nom est toujours là');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"siren": "x"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  -- NC2b : l'espace insécable (U+00A0) est rangé comme une espace ordinaire AVANT btrim (fournisseur)
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom_court', chr(160) || 'Mat.' || chr(160) || chr(160) || 'Nord' || chr(160)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), 'Mat. Nord', 'NC2b : espaces insécables rangés (fournisseur)');
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom_court', chr(160) || chr(160)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.fournisseurs where id = v_four), null::text, 'NC2b : un nom court fait seulement d''espaces insécables = retour au vrai nom');
  perform public.modifier_fournisseur(v_four, '{"nom_court": "Mat. Sud"}', 'alice-marqa@exemple.test');
  begin
    update public.fournisseurs set nom_court = 'Mat.' || chr(160) || 'Sud' where id = v_four;
    perform pg_temp.egal(1, 0, 'NC2b : la contrainte doit refuser une espace insécable');
  exception when check_violation then null; end;
end $$;

-- Isolement : l'espace B ne voit ni ne modifie le fournisseur de A.
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_four_a uuid := (select fournisseur_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four_a, '{"nom_court": "Intrus"}', 'alice-marqb@exemple.test'), 'fournisseur_introuvable');
end $$;

-- ------------------------------------------------------------------ NC3 : l'article fournisseur
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_art uuid := (select article_id from ids_a); v_des text; v_ref text; v_unite text; v_n int; v_total int;
begin
  perform pg_temp.egal((select nom_court from public.articles_fournisseur where id = v_art), null::text, 'NC1 : le nom court de l''article est vide au départ');
  select designation, reference, unite into v_des, v_ref, v_unite from public.articles_fournisseur where id = v_art;
  perform public.modifier_article_fournisseur(v_art, '{"nom_court": "  Ciment   25 kg "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.articles_fournisseur where id = v_art), 'Ciment 25 kg', 'NC3 : nom court écrit (espaces rangés)');
  perform pg_temp.egal((select designation || '|' || reference || '|' || unite from public.articles_fournisseur where id = v_art), v_des || '|' || v_ref || '|' || v_unite,
                       'NC4 : désignation, référence et unité inchangées');
  perform pg_temp.egal((select avant::text || '|' || apres::text || '|' || par_ou from public.journal_modifications
                         where table_nom = 'articles_fournisseur' and enregistrement_id = v_art and action = 'modification' and qui = 'alice-marqa@exemple.test'),
                       '{"nom_court": null}|{"nom_court": "Ciment 25 kg"}|ecran', 'NC3 : journal avant/après et par_ou');
  perform public.modifier_article_fournisseur(v_art, jsonb_build_object('nom_court', repeat('é', 24)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select char_length(nom_court) from public.articles_fournisseur where id = v_art), 24, 'NC1 : 24 caractères passent');
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, jsonb_build_object('nom_court', repeat('é', 25)), 'alice-marqa@exemple.test'), 'nom_court_trop_long');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, '{"designation": "Autre"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, '{"nom_court": "x", "reference": "R"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, '{"nom_court": 3}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, '[]', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art, '{"nom_court": "x"}', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', gen_random_uuid(), '{"nom_court": "x"}', 'alice-marqa@exemple.test'), 'article_introuvable');
  perform pg_temp.doit_echouer(format('update public.articles_fournisseur set nom_court = %L where id = %L', repeat('x', 25), v_art), null);
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'NC3 : un refus n''écrit rien');
  perform public.modifier_article_fournisseur(v_art, jsonb_build_object('nom_court', repeat('é', 24)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'NC3 : rien de changé = rien d''écrit');
  perform public.modifier_article_fournisseur(v_art, '{"nom_court": ""}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.articles_fournisseur where id = v_art), null::text, 'NC3 : effacer = null');
  -- Aucune ligne n'a été réécrite : seul cet article a un nom court (le test ne l'a remis qu'à null).
  v_total := (select count(*)::int from public.articles_fournisseur where nom_court is not null);
  perform pg_temp.egal(v_total, 0, 'NC1 : aucun article n''a de nom court une fois effacé');
  perform public.modifier_article_fournisseur(v_art, jsonb_build_object('nom_court', chr(160) || 'Ciment' || chr(160) || '25' || chr(160)), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_court from public.articles_fournisseur where id = v_art), 'Ciment 25', 'NC3b : espaces insécables rangés (article)');
  perform public.modifier_article_fournisseur(v_art, '{"nom_court": "Ciment 25 kg"}', 'alice-marqa@exemple.test');
  begin
    update public.articles_fournisseur set nom_court = 'Ciment' || chr(160) || '25' where id = v_art;
    perform pg_temp.egal(1, 0, 'NC3b : la contrainte doit refuser une espace insécable');
  exception when check_violation then null; end;
end $$;

select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_art_a uuid := (select article_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('select public.modifier_article_fournisseur(%L, %L, %L)', v_art_a, '{"nom_court": "Intrus"}', 'alice-marqb@exemple.test'), 'article_introuvable');
end $$;

-- ------------------------------------------------------------------ Droits, mode d'emploi, clés métier, rejeu
reset role;
do $$
declare f text; r text;
begin
  foreach f in array array['public.modifier_fournisseur(uuid, jsonb, text, uuid)', 'public.modifier_article_fournisseur(uuid, jsonb, text, uuid)'] loop
    if has_function_privilege('public', f, 'EXECUTE') then raise exception 'Droits : % ouverte à tous', f; end if;
    if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'Droits : % ouverte à indicateurs', f; end if;
    foreach r in array array['porte', 'robot_reflets'] loop
      if not has_function_privilege(r, f, 'EXECUTE') then raise exception 'Droits : % refusée à %', f, r; end if;
    end loop;
  end loop;
  perform pg_temp.egal((select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ)
                          from pg_temp.mode_champs() where archive_le is null and champ = 'nom_court'),
                       'articles_fournisseur.nom_court:oui:|fournisseurs.nom_court:oui:', 'NC4 : mode d''emploi (oui, sans phrase)');
  -- Pas une clé métier : la désignation reste sous cadenas, le nom court n'y est pas.
  perform pg_temp.egal((select cle_metier::text like '%nom_court%' from pg_temp.registre() where nom_table = 'articles_fournisseur'), false, 'NC4 : nom_court n''est pas une clé métier (articles)');
  perform pg_temp.egal((select cle_metier::text like '%nom_court%' from pg_temp.registre() where nom_table = 'fournisseurs'), false, 'NC4 : nom_court n''est pas une clé métier (fournisseurs)');
  perform pg_temp.egal((select count(*) from pg_temp.controle_cles()), 0::bigint, 'NC4 : contrôle des clés métier inchangé');
end $$;

create temp table avant_062 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || nom || ':' || coalesce(nom_court, ''), ',' order by id) from public.fournisseurs) as fournisseurs,
         (select string_agg(id::text || ':' || coalesce(nom_court, ''), ',' order by id) from public.articles_fournisseur) as articles;
\ir ../migrations/062_nom_court.sql
do $$
declare a record;
begin
  select * into a from avant_062;
  perform pg_temp.egal((select count(*) from public.journal_modifications), a.journal, 'NC4 : 062 rejouée n''écrit rien au journal');
  perform pg_temp.egal((select string_agg(id::text || ':' || nom || ':' || coalesce(nom_court, ''), ',' order by id) from public.fournisseurs), a.fournisseurs, 'NC4 : 062 rejouée ne change aucun fournisseur');
  perform pg_temp.egal((select string_agg(id::text || ':' || coalesce(nom_court, ''), ',' order by id) from public.articles_fournisseur), a.articles, 'NC4 : 062 rejouée ne change aucun article');
end $$;
