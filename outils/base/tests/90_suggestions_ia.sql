-- 90 : « Demander des suggestions à l'IA » par le serveur (migration 090, PR A du brief SIA) : les passes (une seule en cours, une finie ne repart jamais), les lots et leur coût, la raison et la confiance
-- de l'IA sur le rapprochement (enveloppe de la fonction de 042), les articles à regarder, le tri préalable des frais et charges, les droits par rôle, l'isolement des espaces.
-- Chaque message d'erreur commence par le numéro du critère (S3, S4, S11, S14, S15, S25 à S29). Données INVENTÉES (espaces espace-a et espace-b, personne alice@exemple.test, exemples à 100 €).
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(v_d, 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'ok';
end $$;
-- Un article libre, ajouté dans l'espace courant.
create or replace function pg_temp.article(p_fournisseur uuid, p_designation text, p_unite text default 'u') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.articles_fournisseur (fournisseur_id, designation, unite) values (p_fournisseur, p_designation, p_unite) returning id into v;
  return v;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7490001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7490002');
create temp table g90 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g90 to public;
reset role;

-- Les articles libres d'espace-a (ajoutés par le propriétaire des tables, comme une acceptation de facture le ferait).
select pg_temp.devant('espace-a', 'alice@exemple.test');
insert into g90 select 'ciment_a', pg_temp.article((select fournisseur_id from ids_a), 'Ciment gris sac 25 kg', 'sac');
insert into g90 select 'ciment_b', pg_temp.article((select fournisseur_id from ids_a), 'Ciment gris sac 35 kg', 'sac');
insert into g90 select 'transport', pg_temp.article((select fournisseur_id from ids_a), 'Transport camion', 'u');
insert into g90 select 'vis', pg_temp.article((select fournisseur_id from ids_a), 'Vis 5x50 boite', 'boite');
select pg_temp.devant('espace-b', 'bob@exemple.test');
insert into g90 select 'autre_espace', pg_temp.article((select fournisseur_id from ids_b), 'Ciment autre espace', 'sac');
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ S4 / S26 : les articles à regarder = libres, de nature « article », dans l'espace de la requête seulement
set role porte;
do $$
declare v_ids uuid[];
begin
  select array_agg(article_fournisseur_id) into v_ids from public.articles_a_suggerer();
  perform pg_temp.egal(coalesce(array_length(v_ids, 1), 0), 4, 'S4 : 4 articles libres (le rapproché d''espace-a n''y est pas, ni ceux d''espace-b)');
  perform pg_temp.egal((select id from g90 where nom = 'autre_espace') = any (v_ids), false, 'S4 : aucun article d''un autre espace');
end $$;
reset role;

-- ------------------------------------------------------------------ S25 / S27 : le tri préalable écrit une PROPOSITION ; jamais par-dessus un choix de personne ni une proposition déjà là
set role porte;
do $$
declare t uuid := (select id from g90 where nom = 'transport'); v boolean;
begin
  perform pg_temp.egal((select count(*)::int from public.articles_a_trier_nature() where article_fournisseur_id = t), 1, 'S25 : le transport est à trier (aucune nature)');
  v := public.proposer_nature_article(t, 'frais', 'regle', 'mot : transport');
  perform pg_temp.egal(v, true, 'S25 : la règle propose « frais »');
  perform pg_temp.egal(public.proposer_nature_article(t, 'charge', 'ia', 'autre avis'), false, 'S27 : une proposition déjà là n''est jamais remplacée');
  perform pg_temp.egal((select nature from public.v_articles_nature where article_fournisseur_id = t), 'frais', 'S25 : la nature en vigueur est « frais »');
  perform pg_temp.egal((select count(*)::int from public.articles_a_suggerer() where article_fournisseur_id = t), 0, 'S26 : un frais n''est dans aucun lot');
  perform pg_temp.egal((select count(*)::int from public.articles_a_trier_nature() where article_fournisseur_id = t), 0, 'S25 : un article qui a une nature n''est plus à trier');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.proposer_nature_article(gen_random_uuid(), 'article', 'regle', 'x')$q$), 'nature_invalide', 'S25 : « article » n''est pas une proposition');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.proposer_nature_article(gen_random_uuid(), 'frais', 'regle', 'x', 'moyenne')$q$), 'nature_invalide', 'S27 : seulement la confiance haute');
end $$;
reset role;

-- S29 : le choix d'une PERSONNE (journalisé) ; un acteur sans personne ne choisit pas ; la proposition reste gardée à côté
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
declare t uuid := (select id from g90 where nom = 'transport');
begin
  perform public.choisir_nature_article(t, 'article', 'alice@exemple.test');
  perform pg_temp.egal((select nature from public.v_articles_nature where article_fournisseur_id = t), 'article', 'S29 : la personne remet « article »');
  perform pg_temp.egal((select nature_proposee from public.articles_fournisseur where id = t), 'frais', 'S29 : la proposition de la règle reste gardée à côté');
  perform pg_temp.egal((select count(*)::int from public.articles_a_suggerer() where article_fournisseur_id = t), 1, 'S26 : remis en « article », il revient à la passe suivante');
  perform pg_temp.egal(public.proposer_nature_article(t, 'charge', 'ia', 'raison'), false, 'S27 : jamais par-dessus une personne');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.choisir_nature_article((select id from g90 where nom = 'vis'), 'frais', 'n8n')$q$), 'personne_obligatoire', 'S29 : un acteur sans personne ne choisit pas');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.choisir_nature_article((select id from g90 where nom = 'vis'), 'autre', 'alice@exemple.test')$q$), 'nature_invalide', 'S29 : valeur hors liste refusée');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_fournisseur' and action = 'update' and avant ->> 'nature_choisie' is null and apres ->> 'nature_choisie' = 'article'), 1, 'S29 : le choix est au journal (qui et par où)');
end $$;

-- I7 : le cadenas de la nature choisie et du « ce fournisseur vend » : une personne par l'écran seulement ; n8n, un robot ou l'IA sont refusés par la base elle-même
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.articles_fournisseur set nature_choisie = 'frais' where id = (select id from g90 where nom = 'vis')$q$), 'personne_obligatoire', 'I7 : n8n ne choisit pas la nature d''un article');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.fournisseurs set vend = 'services'$q$), 'personne_obligatoire', 'I7 : n8n ne change pas ce que vend un fournisseur');
end $$;
reset role;
select pg_temp.devant('espace-a', 'n8n', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.articles_fournisseur set nature_choisie = 'frais' where id = (select id from g90 where nom = 'vis')$q$), 'personne_obligatoire', 'I7 : un acteur sans personne ne choisit pas, même par l''écran');
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.fournisseurs set vend = 'services' where id = (select fournisseur_id from public.articles_fournisseur limit 1)$q$), 'ok', 'I7 : une personne, par l''écran, peut dire ce que vend le fournisseur');
  -- 110 : « services » compte tout de suite (les articles libres de ce fournisseur ne sont plus à regarder) : on remet « inconnu » pour que la suite (S5, S14) garde son jeu.
  perform pg_temp.egal(pg_temp.detail_de($q$update public.fournisseurs set vend = null$q$), 'ok', 'I7 : une personne remet « inconnu »');
end $$;
reset role;

-- ------------------------------------------------------------------ S11 : une seule passe en cours par espace ; une passe finie ne repart jamais ; qui, plafond et modèle ne changent pas
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
declare p uuid;
begin
  insert into public.suggestions_ia_passes (lancee_par, bail_expire_le, plafond_eur, modele, articles_total) values ('alice@exemple.test', now() + interval '150 seconds', 2, 'modele-essai', 4) returning id into p;
  insert into g90 values ('passe', p);
  perform pg_temp.egal(pg_temp.essai($q$insert into public.suggestions_ia_passes (lancee_par, bail_expire_le, plafond_eur, modele) values ('bob@exemple.test', now(), 2, 'm')$q$), 'erreur:23505', 'S11 : une seconde passe en cours dans le même espace est refusée par la base');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.suggestions_ia_passes set plafond_eur = 50$q$), 'suggestion_passe_figee', 'S12 : le plafond d''une passe ne change pas');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.suggestions_ia_passes set lancee_par = 'bob@exemple.test'$q$), 'suggestion_passe_figee', 'S11 : qui l''a lancée ne change pas');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.suggestions_ia_passes$q$), 'erreur:42501', 'S11 : porte ne supprime pas');
end $$;
reset role;

-- ------------------------------------------------------------------ S15 / S3 : un groupe proposé porte sa raison, sa confiance et sa passe ; jamais validé ; les anciennes suggestions restent nulles
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
declare p uuid := (select id from g90 where nom = 'passe'); a uuid := (select id from g90 where nom = 'ciment_a'); b uuid := (select id from g90 where nom = 'ciment_b'); r jsonb;
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('Sac de ciment', 'sac', '[{"article_fournisseur_id":"%s","coefficient":1},{"article_fournisseur_id":"%s","coefficient":0.714}]'::jsonb, '', 'haute', %L, 'alice@exemple.test')$q$, a, b, p)), 'raison_invalide', 'S15 : raison vide refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('Sac de ciment', 'sac', '[{"article_fournisseur_id":"%s","coefficient":1},{"article_fournisseur_id":"%s","coefficient":0.714}]'::jsonb, 'même ciment', 'sûre', %L, 'alice@exemple.test')$q$, a, b, p)), 'confiance_invalide', 'S15 : confiance hors liste refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('Sac de ciment', 'sac', '[{"article_fournisseur_id":"%s","coefficient":1},{"article_fournisseur_id":"%s","coefficient":0.714}]'::jsonb, repeat('x', 161), 'haute', %L, 'alice@exemple.test')$q$, a, b, p)), 'raison_invalide', 'S15 : raison de plus de 160 caractères refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('Sac de ciment', 'sac', '[{"article_fournisseur_id":"%s","coefficient":1},{"article_fournisseur_id":"%s","coefficient":0.714}]'::jsonb, 'même ciment', 'haute', gen_random_uuid(), 'alice@exemple.test')$q$, a, b)), 'passe_non_en_cours', 'S15 : passe inconnue refusée');
  r := public.suggerer_groupe_ia('Sac de ciment', 'sac', jsonb_build_array(jsonb_build_object('article_fournisseur_id', a, 'coefficient', 1), jsonb_build_object('article_fournisseur_id', b, 'coefficient', 0.714)),
                                 'même ciment gris, 25 kg contre 35 kg', 'moyenne', p, 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'ecrits')::int, 2, 'S15 : deux suggestions écrites');
  perform pg_temp.egal((select count(*)::int from public.v_suggestions_ia_raisons where passe_ia_id = p and raison_ia = 'même ciment gris, 25 kg contre 35 kg' and confiance_ia = 'moyenne'), 2, 'S15 : chaque ligne écrite porte raison, confiance et passe');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where valide_le is not null and article_fournisseur_id in (a, b)), 0, 'S3 : rien n''est validé');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where raison_ia is null and article_fournisseur_id = (select article_id from (select a2.id as article_id from public.articles_fournisseur a2 where a2.designation like 'Ciment MARQA%') x)), 1, 'S15 : l''ancien rapprochement garde une raison nulle');
  perform pg_temp.egal((select count(*)::int from public.articles_a_suggerer() where article_fournisseur_id in (a, b)), 0, 'S5 : les articles proposés ne sont plus libres');
end $$;
reset role;

-- ------------------------------------------------------------------ S14 : le coût se lit sur les lots ; un article regardé passe après ceux jamais regardés (C4.5)
set role porte;
do $$
declare p uuid := (select id from g90 where nom = 'passe'); l uuid; v uuid := (select id from g90 where nom = 'vis');
begin
  insert into public.suggestions_ia_lots (passe_id, rang, essai, etat, source_ref, cout_engage_eur, cout_eur, taux_usd_eur, date_taux, jetons_entree, jetons_sortie, duree_ms, nb_groupes)
  values (p, 1, 1, 'fait', p::text || '/1/1', 0.05, 0.12, 0.9, date '2026-12-03', 1000, 200, 3000, 1) returning id into l;
  insert into public.suggestions_ia_lots_articles (lot_id, passe_id, article_fournisseur_id) values (l, p, v);
  insert into public.suggestions_ia_lots (passe_id, rang, essai, etat, source_ref, cout_engage_eur) values (p, 2, 1, 'a_refaire', p::text || '/2/1', 0.05);
  perform pg_temp.egal((select cout_eur from public.v_suggestions_ia_couts where passe_id = p), 0.12::numeric, 'S14 : le coût d''une passe est la somme de ses lots');
  perform pg_temp.egal((select nb_lots from public.v_suggestions_ia_couts where passe_id = p), 2, 'S14 : deux lots');
  perform pg_temp.egal(pg_temp.essai(format($q$insert into public.suggestions_ia_lots (passe_id, rang, essai, etat, source_ref) values (%L, 1, 1, 'fait', 'x')$q$, p)), 'erreur:23505', 'S14 : un lot (passe, rang, essai) est unique');
  perform pg_temp.egal((select count(*)::int from public.articles_a_suggerer(5000, p) where article_fournisseur_id = v), 0, 'S5 : un article déjà regardé dans CETTE passe n''est pas renvoyé');
  perform pg_temp.egal((select article_fournisseur_id from public.articles_a_suggerer(5000) order by regarde_le nulls first limit 1) <> v, true, 'S5 : un article déjà regardé passe après ceux jamais regardés');
  perform pg_temp.egal((select regarde_le is not null from public.articles_a_suggerer(5000) where article_fournisseur_id = v), true, 'S5 : la date du dernier regard est rendue');
  update public.suggestions_ia_passes set etat = 'plafond', fin_le = now() where id = p;
  perform pg_temp.egal(pg_temp.detail_de(format($q$update public.suggestions_ia_passes set etat = 'en_cours' where id = %L$q$, p)), 'suggestion_passe_finie', 'S12 : une passe finie ne repart jamais');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('X', 'u', '[]'::jsonb, 'raison', 'haute', %L, 'alice@exemple.test')$q$, p)), 'passe_non_en_cours', 'S12 : plus d''écriture dans une passe finie');
end $$;
reset role;

-- ------------------------------------------------------------------ S4 : isolement : une passe d'espace-a n'est ni lisible ni écrivable depuis espace-b
select pg_temp.devant('espace-b', 'bob@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.suggestions_ia_passes), 0, 'S4 : espace-b ne voit aucune passe d''espace-a');
  perform pg_temp.egal((select count(*)::int from public.suggestions_ia_lots), 0, 'S4 : espace-b ne voit aucun lot d''espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_suggestions_ia_raisons), 0, 'S4 : espace-b ne voit aucune raison d''espace-a');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.suggerer_groupe_ia('Y', 'u', '[]'::jsonb, 'raison', 'haute', %L, 'bob@exemple.test')$q$, (select id from g90 where nom = 'passe'))), 'passe_non_en_cours', 'S4 : une passe d''un autre espace n''est pas reprenable');
  insert into public.suggestions_ia_passes (lancee_par, bail_expire_le, plafond_eur, modele) values ('bob@exemple.test', now() + interval '150 seconds', 2, 'modele-essai');
  perform pg_temp.egal((select count(*)::int from public.suggestions_ia_passes where etat = 'en_cours'), 1, 'S11 : une passe en cours par espace : celle d''espace-a ne gêne pas espace-b');
end $$;
reset role;

-- ------------------------------------------------------------------ Contexte : exemples = groupes VALIDÉS seulement ; refus transmis
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
declare c jsonb; a uuid := (select id from g90 where nom = 'ciment_a'); b uuid := (select id from g90 where nom = 'ciment_b');
begin
  c := public.contexte_suggestion(array[a, b]);
  perform pg_temp.egal(jsonb_array_length(c -> 'exemples'), 0, 'S17 : une suggestion non validée n''est jamais un exemple');
  perform pg_temp.egal(jsonb_array_length(c -> 'refus'), 0, 'S17 : aucun refus au départ');
  perform public.refuser_suggestion(b, 'alice@exemple.test');
  c := public.contexte_suggestion(array[a, b]);
  perform pg_temp.egal(jsonb_array_length(c -> 'refus'), 1, 'S17 : le refus est transmis');
  perform pg_temp.egal(jsonb_array_length(c -> 'references') >= 1, true, 'S17 : les références existantes sont rendues');
end $$;
reset role;

-- ------------------------------------------------------------------ Droits : n8n, indicateurs et les robots du Courrier n'ont aucun droit sur les tables neuves ; les fonctions ne sont pas pour public
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'public'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.suggestions_ia_passes', 'select') or has_table_privilege(r, 'public.suggestions_ia_lots', 'insert') or has_table_privilege(r, 'public.suggestions_ia_lots_articles', 'select'), false, 'droits : ' || r || ' n''a aucun droit sur les tables de suggestions');
    perform pg_temp.egal(has_function_privilege(r, 'public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid)', 'execute'), false, 'droits : ' || r || ' n''exécute pas suggerer_groupe_ia');
    perform pg_temp.egal(has_function_privilege(r, 'public.proposer_nature_article(uuid, text, text, text, text)', 'execute'), false, 'droits : ' || r || ' ne propose pas de nature');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid)', 'execute'), true, 'droits : porte exécute suggerer_groupe_ia');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)', 'execute'), true, 'C3 : n8n garde l''ancienne fonction de 042, intacte');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in ('suggerer_groupe_ia', 'articles_a_suggerer', 'contexte_suggestion', 'articles_a_trier_nature', 'proposer_nature_article', 'choisir_nature_article')), 0, 'C3 : aucune fonction security definer');
end $$;

-- ------------------------------------------------------------------ Retour arrière : scripts/090-revenir.sql retire les droits de porte sans effacer une ligne, se rejoue ; 090 rejouée les redonne
select set_config('app.lignes_avant', (select count(*) from public.suggestions_ia_passes)::text, false);
\ir ../scripts/090-revenir.sql
\ir ../scripts/090-revenir.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.suggestions_ia_passes', 'select'), false, 'retour : porte n''a plus aucun droit sur les passes');
  perform pg_temp.egal(has_function_privilege('porte', 'public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid)', 'execute'), false, 'retour : porte n''exécute plus suggerer_groupe_ia');
  perform pg_temp.egal((select count(*) from public.suggestions_ia_passes), current_setting('app.lignes_avant')::bigint, 'retour : aucune ligne n''est effacée');
end $$;
\ir ../migrations/090_suggestions_ia.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.suggestions_ia_passes', 'insert'), true, 'retour : 090 rejouée redonne le droit à porte');
end $$;
