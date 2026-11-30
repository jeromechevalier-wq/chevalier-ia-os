-- 32 : refuser une suggestion de l'IA rend l'article libre ; retour en arrière juste après (migration 030, PR A57 du 29/11/2026). Données INVENTÉES
-- (espaces espace-a / espace-b, e-mails @exemple.test, SIREN de test).
-- A57-1 (renversé par 040) : un refus retient la PAIRE refusée (une ligne en cours par paire) ; la suggestion est archivée, pas effacée.
-- A57-2 : l'article refusé revient dans catalogue_a_rapprocher et dans le lot de l'IA (lot_articles_a_suggerer) ; (renversé par 040) l'IA ne peut
--         plus reproposer la MÊME paire (suggerer_groupe_rapprochement la saute et la compte dans ignores_refuses).
-- A57-3 : le journal est écrit (« refus de suggestion » avec la suggestion d'avant ; « reprise de suggestion » au retour en arrière).
-- A57-4 : annuler_refus_suggestion recrée la suggestion lue juste avant : même article interne, même coefficient, suggérée par l'IA, jamais validée ;
--         la référence désactivée par le refus est réactivée ; (040) le refus de la paire est archivé.
-- A57-5 : contrôles : qui, espace (article ou référence d'un autre espace = introuvable), article déjà rapproché, coefficient, espace absent.
-- A57-6 : droits : porte seulement (ni robot_reflets, donc ni n8n, ni indicateurs, ni public), même après le 2e passage des migrations.
-- A57-8 : annuler_refus_suggestion refuse (refus_introuvable) une référence ou un coefficient autres que ceux du dernier refus de l'article (journal).
-- A57-7 (renversé par 040) : le script outils/base/scripts/030-liberer-refus.sql est PÉRIMÉ : après 040 il refuse de tourner (il effacerait la
--         mémoire voulue des refus) ; rien n'est archivé, dans aucun espace. Les refus d'avant 030 ne cachent plus l'article (040 : la paire seulement).
\ir aides.inc

create or replace function pg_temp.code_erreur(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'aucune';
exception when others then
  return sqlstate;
end $$;
grant execute on function pg_temp.code_erreur(text) to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7320001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7320002');
create temp table a32 (nom text primary key, id uuid);
grant select, insert on ids_a, ids_b, a32 to public;

-- ------------------------------------------------------------------ A57-1 à A57-4 dans l'espace A
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare
  v_four uuid := (select fournisseur_id from ids_a);
  v_a1 uuid; v_a2 uuid; v_a3 uuid; v_ref uuid; v_res jsonb; v_j record;
begin
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'S1', 'Sable A57 25 kg', 'sac') returning id into v_a1;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'S2', 'Sable A57 35 kg', 'sac') returning id into v_a2;
  insert into a32 values ('a1', v_a1), ('a2', v_a2);
  v_res := public.suggerer_groupe_rapprochement('Sable A57', 'kg', jsonb_build_array(
    jsonb_build_object('article_fournisseur_id', v_a1, 'coefficient', 25), jsonb_build_object('article_fournisseur_id', v_a2, 'coefficient', 35)), 'n8n');
  perform pg_temp.egal((v_res ->> 'ecrits')::int, 2, 'groupe suggéré');
  select r.article_reference_id into v_ref from public.rapprochements_articles r where r.article_fournisseur_id = v_a1;
  insert into a32 values ('ref', v_ref);

  -- A57-1 : refuser les deux suggestions du groupe.
  perform public.refuser_suggestion(v_a1, 'alice@exemple.test');
  perform public.refuser_suggestion(v_a2, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id in (v_a1, v_a2) and article_reference_id = v_ref), 2,
    'A57-1 (renversé par 040) : un refus en cours par paire');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id in (v_a1, v_a2)), 2, 'A57-1 (renversé par 040) : deux refus écrits');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id in (v_a1, v_a2)), 0, 'A57-1 plus de rapprochement en cours');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id in (v_a1, v_a2) and archive_le is not null), 2,
    'A57-1 suggestions archivées, pas effacées');
  perform pg_temp.egal((select actif from public.articles_reference where id = v_ref), false, 'A57-1 référence orpheline désactivée (comme avant)');

  -- A57-2 : les articles sont libres pour la base aussi.
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(400) c where c.id in (v_a1, v_a2)), 2, 'A57-2 retour au catalogue à rapprocher');
  perform pg_temp.egal((select count(*)::int from public.lot_articles_a_suggerer(40) l where l.id in (v_a1, v_a2)), 2, 'A57-2 dans le lot de l''IA');

  -- A57-3 : le journal du refus, avec la suggestion d'avant (référence et coefficient).
  select j.qui, j.avant into v_j from public.journal_modifications j
   where j.table_nom = 'rapprochements_articles' and j.enregistrement_id = v_a1 and j.action = 'refus de suggestion' order by j.id desc limit 1;
  perform pg_temp.egal(v_j.qui, 'alice@exemple.test', 'A57-3 refus signé');
  perform pg_temp.egal((v_j.avant ->> 'article_reference_id')::uuid, v_ref, 'A57-3 le journal garde l''article interne refusé');
  perform pg_temp.egal((v_j.avant ->> 'coefficient')::numeric, 25::numeric, 'A57-3 le journal garde le coefficient refusé');

  -- A57-4 : retour en arrière juste après : la suggestion lue juste avant revient.
  perform public.annuler_refus_suggestion(v_a1, v_ref, 25, 'alice@exemple.test');
  perform public.annuler_refus_suggestion(v_a2, v_ref, 35, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles r
                         where r.article_fournisseur_id in (v_a1, v_a2) and r.article_reference_id = v_ref and r.suggere_par_ia and r.valide_le is null and r.valide_par is null), 2,
    'A57-4 les 2 suggestions reviennent, suggérées par l''IA, jamais validées');
  perform pg_temp.egal((select coefficient from public.rapprochements_articles where article_fournisseur_id = v_a2), 35::numeric, 'A57-4 même coefficient');
  perform pg_temp.egal((select actif from public.articles_reference where id = v_ref), true, 'A57-4 référence réactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref
                         and action = 'reactivation (suggestion reprise)'), 1, 'A57-4 réactivation au journal');
  select j.qui, j.apres into v_j from public.journal_modifications j
   where j.table_nom = 'rapprochements_articles' and j.enregistrement_id = v_a1 and j.action = 'reprise de suggestion' order by j.id desc limit 1;
  perform pg_temp.egal(v_j.qui, 'alice@exemple.test', 'A57-3 retour en arrière signé');
  perform pg_temp.egal((v_j.apres ->> 'annulation_du_refus')::boolean, true, 'A57-3 retour en arrière au journal');
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(400) c where c.id in (v_a1, v_a2)), 0, 'A57-4 plus au catalogue (suggérés)');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id in (v_a1, v_a2)), 0,
    'A57-4 (renversé par 040) : plus aucun refus en cours (l''annulation les archive)');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id in (v_a1, v_a2) and archive_le is not null), 2,
    'A57-4 (renversé par 040) : les refus sont archivés, pas effacés');

  -- A57-5 : déjà rapproché (la suggestion est revenue) → deja_rapproche ; rien ne change.
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', v_a1, v_ref, 'alice@exemple.test'), 'deja_rapproche');
  -- Refuser encore, puis les contrôles du retour en arrière.
  perform public.refuser_suggestion(v_a1, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', v_a1, v_ref, ' '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 0, %L)', v_a1, v_ref, 'alice@exemple.test'), 'coefficient_invalide');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, null, %L)', v_a1, v_ref, 'alice@exemple.test'), 'coefficient_invalide');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 2000000, %L)', v_a1, v_ref, 'alice@exemple.test'), 'coefficient_invalide');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', gen_random_uuid(), v_ref, 'alice@exemple.test'), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', v_a1, gen_random_uuid(), 'alice@exemple.test'), 'reference_introuvable');
  -- L'espace B : son article et sa référence sont invisibles depuis A (sécurité par ligne).
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 1, %L)', (select article_id from ids_b), v_ref, 'alice@exemple.test'), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 1, %L)', v_a1, (select reference_id from ids_b), 'alice@exemple.test'), 'reference_introuvable');
  -- A57-8 (relecture Fable) : on ne remet que la suggestion du DERNIER refus de cet article (journal) : autre coefficient, autre article interne
  -- du même espace, ou article jamais refusé → refus_introuvable ; rien n'est écrit.
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 30, %L)', v_a1, v_ref, 'alice@exemple.test'), 'refus_introuvable');
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', v_a1, (select reference_id from ids_a), 'alice@exemple.test'), 'refus_introuvable');
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'S3', 'Sable A57 jamais refusé', 'sac') returning id into v_a3;
  perform pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', v_a3, v_ref, 'alice@exemple.test'), 'refus_introuvable');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_a3), 0, 'A57-8 article jamais refusé : rien d''écrit');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_a1), 0, 'A57-5 aucun refus de contrôle n''a écrit');
  -- A57-2 bis (renversé par 040) : l'IA ne repropose PAS la paire refusée (a1 vers la même référence) : rien n'est écrit, le membre est compté.
  v_res := public.suggerer_groupe_rapprochement('Sable A57', 'kg', jsonb_build_array(jsonb_build_object('article_fournisseur_id', v_a1, 'coefficient', 25)), 'n8n');
  perform pg_temp.egal(v_res, jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', 1), 'A57-2 (renversé par 040) : la paire refusée est sautée');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_a1), 0, 'A57-2 (renversé par 040) : a1 reste libre');
end $$;

-- Sans espace : refusé avant tout.
select pg_temp.entrer('', 'alice@exemple.test');
select pg_temp.doit_echouer(format('select public.annuler_refus_suggestion(%L, %L, 1, %L)', (select id from a32 where nom = 'a2'), (select id from a32 where nom = 'ref'), 'alice@exemple.test'),
  'espace_manquant');
reset role;

-- ------------------------------------------------------------------ A57-6 droits : porte seulement ; n8n (robot_reflets) refusé
do $$
declare v_f text := 'public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid)';
begin
  perform pg_temp.egal(has_function_privilege('porte', v_f, 'EXECUTE'), true, 'A57-6 porte');
  perform pg_temp.egal(has_function_privilege('robot_reflets', v_f, 'EXECUTE'), false, 'A57-6 jamais robot_reflets (n8n)');
  perform pg_temp.egal(has_function_privilege('indicateurs', v_f, 'EXECUTE'), false, 'A57-6 jamais indicateurs');
  perform pg_temp.egal(has_function_privilege('public', v_f, 'EXECUTE'), false, 'A57-6 jamais public');
  -- refuser_suggestion garde ses droits (ceux de 005, 007 et 023) : porte l'exécute toujours.
  perform pg_temp.egal(has_function_privilege('porte', 'public.refuser_suggestion(uuid, text, uuid)', 'EXECUTE'), true, 'A57-6 refuser_suggestion reste à porte');
end $$;
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
select pg_temp.egal(pg_temp.code_erreur(format('select public.annuler_refus_suggestion(%L, %L, 25, %L)', (select id from a32 where nom = 'a1'), (select id from a32 where nom = 'ref'), 'n8n')),
  '42501', 'A57-6 n8n refusé par la base');
reset role;

-- ------------------------------------------------------------------ A57-7 le script de nettoyage des refus d'AVANT 030
-- Des refus écrits comme avant 030 (ligne en cours dans suggestions_refusees_tous), dans les espaces A et B.
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_x uuid; v_y uuid;
begin
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'V1', 'Vis A57 ancienne 1', 'u') returning id into v_x;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'V2', 'Vis A57 ancienne 2', 'u') returning id into v_y;
  insert into a32 values ('x', v_x), ('y', v_y);
  insert into public.suggestions_refusees_tous (article_fournisseur_id, refuse_par, article_reference_id, coefficient)
  values (v_x, 'alice@exemple.test', (select id from a32 where nom = 'ref'), 1), (v_y, 'alice@exemple.test', null, null);
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(400) c where c.id in (v_x, v_y)), 2,
    'A57-7 (renversé par 040) : un refus d''avant 030 ne cache plus l''article du catalogue');
end $$;
select pg_temp.entrer('espace-b', 'bob@exemple.test');
insert into public.suggestions_refusees_tous (article_fournisseur_id, refuse_par, article_reference_id, coefficient)
values ((select article_id from ids_b), 'bob@exemple.test', null, null);
reset role;

-- Le script, joué comme sur la vraie base (compte de la séance, une variable « espace »), pour l'espace A : (renversé par 040) il REFUSE de tourner.
-- Son erreur est attendue : on la laisse passer le temps du script, puis on lit le dernier message d'erreur de psql.
\set espace espace-a
\set ON_ERROR_STOP 0
\ir ../scripts/030-liberer-refus.sql
\set ON_ERROR_STOP 1
select pg_temp.egal(strpos(:'LAST_ERROR_MESSAGE', 'PÉRIMÉ depuis 040') > 0, true, 'A57-7 (renversé par 040) : le script refuse de tourner après 040');

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_x uuid := (select id from a32 where nom = 'x'); v_y uuid := (select id from a32 where nom = 'y');
begin
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id in (v_x, v_y)), 2, 'A57-7 (renversé par 040) : rien n''est archivé dans A');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'suggestions_refusees' and enregistrement_id in (v_x, v_y)
                         and action = 'update' and qui = 'migration'), 0, 'A57-7 (renversé par 040) : rien au journal');
end $$;
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id = (select article_id from ids_b)), 1, 'A57-7 espace B pas touché');
reset role;
