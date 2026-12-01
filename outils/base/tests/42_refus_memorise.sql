-- 42 : un refus de suggestion est mémorisé, l'IA ne repropose plus la même paire (migration 040, décision de Jérôme du 30/11/2026).
-- Données INVENTÉES (espaces espace-a, espace-b ; e-mails @exemple.test).
-- R1 : refuser une suggestion écrit UNE ligne en cours pour la paire (qui, quand, par où), archive la suggestion, écrit le journal ; l'article est libre.
-- R2 : suggerer_rapprochement sur une paire refusée : rien d'écrit, pas d'erreur, pas de journal, référence pas réactivée.
-- R3 : suggerer_groupe_rapprochement saute les paires refusées et les compte (ignores_refuses) ; ecrits et raison inchangés ; tous refusés → aucun_membre_libre.
-- R4 : une paire refusée ne bloque pas une AUTRE référence pour le même article ; l'article refusé revient dans catalogue_a_rapprocher et lot_articles_a_suggerer.
-- R5 : valider soi-même la paire refusée est permis et archive CE refus (journal « retrait du refus (rapprochement validé) ») ; un refus du même article
--      vers une autre référence reste.
-- R6 : oublier_refus_suggestion archive le refus (journal « archiver », raison « oubli du refus ») ; ensuite l'IA peut reproposer la paire ; sans refus :
--      refus_introuvable ; autre espace : introuvable ; qui vide : qui_obligatoire ; sans espace : espace_manquant.
-- R7 : annuler_refus_suggestion remet la suggestion ET archive le refus de la paire ; reprendre_suggestion prend le refus le plus récent et n'archive que lui.
-- R8 : droits : oublier_refus_suggestion au rôle porte seulement (ni robot_reflets, ni indicateurs, ni public), encore après fermer_voie_n8n() ; n8n ne
--      peut ni l'appeler ni écrire dans la table ; la vue v_refus_rapprochements se lit par la porte.
-- R9 : 040 rejouée ne change rien (index, droits, fonctions, lignes) ; un rejeu complet 001 → 040 avec deux refus en cours pour un même article ne casse
--      pas (l'index de 002 n'est pas remis) ; course (dblink, deux connexions) : un refus et une suggestion simultanés de la même paire → jamais de
--      suggestion vivante sur une paire refusée.
-- R1 ter : un 2e refus de la même paire archive l'ancien refus et écrit une ligne neuve (nouveau « qui », nouvelle date).
-- R9 bis (M3) : course (dblink) : un groupe attend le verrou de sa référence pendant qu'un membre y est suggéré puis refusé ; relu sous le verrou, ce
--      membre est écarté (ignores_refuses = 1) et le groupe trop petit n'écrit rien, la référence reste désactivée.
-- R16 : scripts/040-revenir.sql remet le texte d'avant 040 de chaque fonction, retire oublier_refus_suggestion et la vue, garde l'index de la paire ;
--      040 rejouée ensuite redonne les mêmes fonctions.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '60s';

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7420001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7420002');
create temp table g42 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g42 to public;

select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test'; v_nom text;
begin
  foreach v_nom in array array['R1', 'R2', 'RX', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'] loop
    insert into g42 values (v_nom, public.creer_article_reference('Référence ' || v_nom || ' MARQA', 'kg', v_qui));
  end loop;
  foreach v_nom in array array['a1', 'b1', 'b2', 'c1', 'd1', 'd2', 'e1', 'f1', 'g1', 'h1', 'h2'] loop
    insert into g42 values (v_nom, public.article_pour_ligne(v_four, 'REF-42-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null));
  end loop;
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from g42 where nom = p $$;
create or replace function pg_temp.ref_de(p text) returns uuid language sql as $$
  select article_reference_id from public.rapprochements_articles where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.nb_journal() returns int language sql as $$ select count(*)::int from public.journal_modifications $$;
create or replace function pg_temp.refus_en_cours(p_art text, p_ref text) returns int language sql as $$
  select count(*)::int from public.suggestions_refusees where article_fournisseur_id = pg_temp.id(p_art) and article_reference_id = pg_temp.id(p_ref) $$;
grant execute on function pg_temp.id(text), pg_temp.ref_de(text), pg_temp.nb_journal(), pg_temp.refus_en_cours(text, text) to public;

-- Les suggestions de l'IA (n8n) du départ.
do $$ begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('R1'), 2, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('b1'), pg_temp.id('R2'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('b2'), pg_temp.id('R2'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ R1 : le refus retient la paire
do $$
declare v_j int := pg_temp.nb_journal(); v_s record;
begin
  perform public.refuser_suggestion(pg_temp.id('a1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('a1') and archive_le is null), 1,
                       'R1 : une seule ligne en cours pour l''article');
  select s.refuse_par, s.refuse_le, s.par_ou, s.article_reference_id, s.coefficient into v_s
    from public.suggestions_refusees_tous s where s.article_fournisseur_id = pg_temp.id('a1') and s.archive_le is null;
  perform pg_temp.egal(v_s.article_reference_id, pg_temp.id('R1'), 'R1 : la paire refusée (référence)');
  perform pg_temp.egal(v_s.coefficient, 2::numeric, 'R1 : le coefficient refusé');
  perform pg_temp.egal(v_s.refuse_par, 'alice-marqa@exemple.test', 'R1 : qui');
  perform pg_temp.egal(v_s.refuse_le is not null, true, 'R1 : quand');
  perform pg_temp.egal(v_s.par_ou, 'ecran', 'R1 : par où (posé par le socle)');
  perform pg_temp.egal(pg_temp.ref_de('a1'), null::uuid, 'R1 : l''article est libre');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id = pg_temp.id('a1') and archive_le is not null), 1,
                       'R1 : la suggestion est archivée, pas effacée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('a1')
                          and action = 'refus de suggestion' and qui = 'alice-marqa@exemple.test'), 1, 'R1 : le journal « refus de suggestion »');
  perform pg_temp.egal((select count(*)::int from public.v_refus_rapprochements where article_fournisseur_id = pg_temp.id('a1')), 1, 'R1 : la vue montre le refus');
  -- b1 aussi (R2 reste active : b2 y est encore suggéré).
  perform public.refuser_suggestion(pg_temp.id('b1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.refus_en_cours('b1', 'R2'), 1, 'R1 : b1 refusé vers R2');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R1')), false, 'R1 : R1 orpheline désactivée (comme avant)');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R2')), true, 'R1 : R2 reste active');
end $$;

-- ------------------------------------------------------------------ R2 : suggérer une paire refusée → rien, sans erreur
do $$
declare v_j int := pg_temp.nb_journal();
begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('R1'), 2, 'n8n');   -- R1 désactivée : pas d'erreur reference_inactive non plus
  perform public.suggerer_rapprochement(pg_temp.id('b1'), pg_temp.id('R2'), 1, 'n8n');   -- R2 active
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('a1'), null::uuid, 'R2 : a1 reste libre');
  perform pg_temp.egal(pg_temp.ref_de('b1'), null::uuid, 'R2 : b1 reste libre');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'R2 : rien au journal');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R1')), false, 'R2 : R1 pas réactivée');
  perform pg_temp.egal(pg_temp.refus_en_cours('a1', 'R1'), 1, 'R2 : le refus reste');
end $$;

-- ------------------------------------------------------------------ R3 : le groupe saute les paires refusées et les compte
do $$
declare v_r jsonb; v_j int;
begin
  perform pg_temp.robot('n8n');
  -- b1 (refusé vers R2) + c1 (libre) ; b2 est déjà suggéré vers R2 (compté dans les existants) : seul c1 est écrit.
  v_r := public.suggerer_groupe_rapprochement('Référence R2 MARQA', 'kg', jsonb_build_array(
           jsonb_build_object('article_fournisseur_id', pg_temp.id('b1'), 'coefficient', 1),
           jsonb_build_object('article_fournisseur_id', pg_temp.id('c1'), 'coefficient', 1)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_r, jsonb_build_object('ecrits', 1, 'raison', null, 'ignores_refuses', 1), 'R3 : un écrit, un ignoré');
  perform pg_temp.egal(pg_temp.ref_de('c1'), pg_temp.id('R2'), 'R3 : c1 suggéré vers R2');
  perform pg_temp.egal(pg_temp.ref_de('b1'), null::uuid, 'R3 : b1 reste libre');
  -- Tous les membres libres sont des paires refusées : aucun_membre_libre (code inchangé), rien d'écrit.
  v_j := pg_temp.nb_journal();
  perform pg_temp.robot('n8n');
  v_r := public.suggerer_groupe_rapprochement('Référence R2 MARQA', 'kg', jsonb_build_array(
           jsonb_build_object('article_fournisseur_id', pg_temp.id('b1'), 'coefficient', 1)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_r, jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', 1), 'R3 : tous refusés');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'R3 : rien au journal');
  -- Groupe sans refus : la clé vaut 0, ecrits et raison comme avant.
  perform pg_temp.robot('n8n');
  v_r := public.suggerer_groupe_rapprochement('Référence R8 MARQA', 'kg', jsonb_build_array(
           jsonb_build_object('article_fournisseur_id', pg_temp.id('h1'), 'coefficient', 1)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_r, jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', 0), 'R3 : groupe_trop_petit inchangé');
  -- Le même article vers une AUTRE référence (nom nouveau) : pas de refus, il est écrit.
  perform pg_temp.robot('n8n');
  v_r := public.suggerer_groupe_rapprochement('Référence neuve R3 MARQA', 'kg', jsonb_build_array(
           jsonb_build_object('article_fournisseur_id', pg_temp.id('b1'), 'coefficient', 1),
           jsonb_build_object('article_fournisseur_id', pg_temp.id('h1'), 'coefficient', 1)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_r, jsonb_build_object('ecrits', 2, 'raison', null, 'ignores_refuses', 0), 'R3 : autre référence, b1 est écrit');
  perform pg_temp.egal(pg_temp.refus_en_cours('b1', 'R2'), 1, 'R3 : le refus vers R2 reste');
end $$;

-- ------------------------------------------------------------------ R4 : une paire refusée ne bloque pas une autre référence
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(400) c where c.id = pg_temp.id('a1')), 1, 'R4 : a1 dans catalogue_a_rapprocher');
  perform pg_temp.robot('n8n');
  perform pg_temp.egal((select count(*)::int from public.lot_articles_a_suggerer(40) l where l.id = pg_temp.id('a1')), 1, 'R4 : a1 dans le lot de l''IA');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('RX'), 3, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('a1'), pg_temp.id('RX'), 'R4 : a1 suggéré vers une autre référence');
  -- Un 2e refus du même article, vers RX : deux refus en cours (un par paire).
  perform public.refuser_suggestion(pg_temp.id('a1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('a1')), 2, 'R4 : deux refus en cours pour a1');
end $$;

-- ------------------------------------------------------------------ R5 : rapprocher soi-même la paire refusée efface CE refus
do $$ begin
  perform public.valider_rapprochement(pg_temp.id('a1'), pg_temp.id('R1'), 2, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select valide_le is not null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('a1')), true, 'R5 : validation permise');
  perform pg_temp.egal(pg_temp.refus_en_cours('a1', 'R1'), 0, 'R5 : le refus de la paire validée est archivé');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('a1') and article_reference_id = pg_temp.id('R1')
                          and archive_le is not null), 1, 'R5 : archivé, pas effacé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'suggestions_refusees' and enregistrement_id = pg_temp.id('a1')
                          and action = 'retrait du refus (rapprochement validé)' and (avant ->> 'article_reference_id')::uuid = pg_temp.id('R1')), 1,
                       'R5 : journal « retrait du refus (rapprochement validé) »');
  perform pg_temp.egal(pg_temp.refus_en_cours('a1', 'RX'), 1, 'R5 : le refus vers une autre référence reste');
end $$;

-- ------------------------------------------------------------------ R6 : « Oublier ce refus »
do $$
declare v_j int;
begin
  perform public.oublier_refus_suggestion(pg_temp.id('b1'), pg_temp.id('R2'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.refus_en_cours('b1', 'R2'), 0, 'R6 : plus de refus en cours');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('b1') and archive_le is not null), 1,
                       'R6 : archivé, pas effacé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'suggestions_refusees' and enregistrement_id = pg_temp.id('b1')
                          and action = 'archiver' and qui = 'alice-marqa@exemple.test' and apres ->> 'raison' = 'oubli du refus'
                          and (avant ->> 'article_reference_id')::uuid = pg_temp.id('R2')), 1, 'R6 : journal « archiver », raison « oubli du refus »');
  -- Plus de refus : 2e oubli → refus_introuvable, rien au journal.
  v_j := pg_temp.nb_journal();
  perform pg_temp.doit_echouer(format('select public.oublier_refus_suggestion(%L, %L, %L)', pg_temp.id('b1'), pg_temp.id('R2'), 'alice-marqa@exemple.test'), 'refus_introuvable');
  perform pg_temp.doit_echouer(format('select public.oublier_refus_suggestion(%L, %L, %L)', pg_temp.id('a1'), pg_temp.id('RX'), ' '), 'qui_obligatoire');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'R6 : refus sans écriture');
  -- L'IA peut reproposer la paire oubliée (b1 était suggéré vers la référence neuve de R3 : on la refuse d'abord, pour qu'il soit libre).
  perform public.refuser_suggestion(pg_temp.id('b1'), 'alice-marqa@exemple.test');
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('b1'), pg_temp.id('R2'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('b1'), pg_temp.id('R2'), 'R6 : l''IA repropose la paire oubliée');
end $$;
-- Autre espace : le refus de A est invisible depuis B.
select pg_temp.entrer('espace-b', 'bruno-marqb@exemple.test');
select pg_temp.doit_echouer(format('select public.oublier_refus_suggestion(%L, %L, %L)', pg_temp.id('a1'), pg_temp.id('RX'), 'bruno-marqb@exemple.test'), 'refus_introuvable');
select pg_temp.entrer('', 'alice-marqa@exemple.test');
select pg_temp.doit_echouer(format('select public.oublier_refus_suggestion(%L, %L, %L)', pg_temp.id('a1'), pg_temp.id('RX'), 'alice-marqa@exemple.test'), 'espace_manquant');
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select pg_temp.egal(pg_temp.refus_en_cours('a1', 'RX'), 1, 'R6 : le refus de A n''a pas bougé');

-- ------------------------------------------------------------------ R7 : « Annuler » et reprendre_suggestion
do $$ begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('d1'), pg_temp.id('R3'), 4, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('d2'), pg_temp.id('R3'), 4, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('e1'), pg_temp.id('R4'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('d1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.refus_en_cours('d1', 'R3'), 1, 'R7 : d1 refusé');
  perform public.annuler_refus_suggestion(pg_temp.id('d1'), pg_temp.id('R3'), 4, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('d1'), pg_temp.id('R3'), 'R7 : la suggestion revient');
  perform pg_temp.egal(pg_temp.refus_en_cours('d1', 'R3'), 0, 'R7 : le refus de la paire est archivé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'suggestions_refusees' and enregistrement_id = pg_temp.id('d1')
                          and action = 'archiver' and apres ->> 'raison' = 'annulation du refus'), 1, 'R7 : journal « archiver », raison « annulation du refus »');
  -- e1 : deux refus en cours (R4 puis R5, dans deux transactions : le 2e est le plus récent).
  perform public.refuser_suggestion(pg_temp.id('e1'), 'alice-marqa@exemple.test');
end $$;
do $$ begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('e1'), pg_temp.id('R5'), 5, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('e1'), 'alice-marqa@exemple.test');
end $$;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('e1')), 2, 'R7 : deux refus en cours pour e1');
  perform public.reprendre_suggestion(pg_temp.id('e1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('e1'), pg_temp.id('R5'), 'R7 : reprendre prend le refus le plus récent (R5)');
  perform pg_temp.egal((select coefficient from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('e1')), 5::numeric, 'R7 : son coefficient');
  perform pg_temp.egal(pg_temp.refus_en_cours('e1', 'R5'), 0, 'R7 : seul ce refus est archivé');
  perform pg_temp.egal(pg_temp.refus_en_cours('e1', 'R4'), 1, 'R7 : l''autre refus reste');
end $$;

-- ------------------------------------------------------------------ R8 : droits
reset role;
create or replace function pg_temp.droits_oubli() returns void language plpgsql as $$
declare v_f text := 'public.oublier_refus_suggestion(uuid, uuid, text, uuid)';
begin
  perform pg_temp.egal(has_function_privilege('porte', v_f, 'EXECUTE'), true, 'R8 : porte');
  perform pg_temp.egal(has_function_privilege('robot_reflets', v_f, 'EXECUTE'), false, 'R8 : jamais robot_reflets (n8n)');
  perform pg_temp.egal(has_function_privilege('indicateurs', v_f, 'EXECUTE'), false, 'R8 : jamais indicateurs');
  perform pg_temp.egal(has_function_privilege('public', v_f, 'EXECUTE'), false, 'R8 : jamais public');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_refus_rapprochements', 'SELECT'), true, 'R8 : la vue se lit par la porte');
  perform pg_temp.egal(has_table_privilege('public', 'public.v_refus_rapprochements', 'SELECT'), false, 'R8 : la vue jamais pour public');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_refus_rapprochements', 'INSERT'), false, 'R8 : la vue ne s''écrit pas');
end $$;
select pg_temp.droits_oubli();
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
select pg_temp.doit_echouer(format('select public.oublier_refus_suggestion(%L, %L, %L)', pg_temp.id('a1'), pg_temp.id('RX'), 'n8n'), null);
reset role;
select public.fermer_voie_n8n();
select pg_temp.droits_oubli();
do $$ begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.suggestions_refusees_tous', 'INSERT'), false, 'R8 : voie fermée : n8n n''écrit pas de refus');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.suggestions_refusees_tous', 'UPDATE'), false, 'R8 : voie fermée : n8n ne change pas un refus');
end $$;
-- Voie fermée : refuser par la porte écrit l'identité vérifiée (023), et la paire est toujours retenue.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform public.refuser_suggestion(pg_temp.id('d1'), 'nom-envoye@exemple.test');
  perform pg_temp.egal((select refuse_par from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('d1') and article_reference_id = pg_temp.id('R3')),
                       'alice-marqa@exemple.test', 'R8 : voie fermée : qui = l''identité vérifiée');
end $$;
reset role;
select public.rouvrir_voie_n8n();

-- ------------------------------------------------------------------ R9 : 040 rejouée ; rejeu complet ; course
create temp table avant_rejeu as
select (select count(*) from public.suggestions_refusees_tous) as n, (select count(*) from public.journal_modifications) as j,
       (select pg_get_indexdef('public.suggestions_refusees_un_en_cours'::regclass)) as idx,
       (select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('refuser_suggestion', 'suggerer_rapprochement', 'suggerer_groupe_rapprochement', 'catalogue_a_rapprocher', 'lot_articles_a_suggerer',
                            'retirer_suggestion_refusee', 'annuler_refus_suggestion', 'reprendre_suggestion', 'oublier_refus_suggestion')) as fonctions;
\ir ../migrations/040_refus_memorise.sql
-- 042 : tout rejeu va jusqu'à la DERNIÈRE migration qui redéfinit ces fonctions (042 recopie suggerer_groupe_rapprochement de 040 avec le balai).
\ir ../migrations/042_balai_suggestions_seules.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.suggestions_refusees_tous) = n and (select count(*) from public.journal_modifications) = j from avant_rejeu),
                       true, 'R9 : 040 rejouée n''écrit rien');
  perform pg_temp.egal(pg_get_indexdef('public.suggestions_refusees_un_en_cours'::regclass), (select idx from avant_rejeu), 'R9 : index inchangé');
  perform pg_temp.egal((select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('refuser_suggestion', 'suggerer_rapprochement', 'suggerer_groupe_rapprochement', 'catalogue_a_rapprocher', 'lot_articles_a_suggerer',
                            'retirer_suggestion_refusee', 'annuler_refus_suggestion', 'reprendre_suggestion', 'oublier_refus_suggestion')),
                       (select fonctions from avant_rejeu), 'R9 : fonctions inchangées');
end $$;
select pg_temp.droits_oubli();

-- Rejeu complet 001 → 040 avec deux refus en cours pour un même article (a1 vers RX ; f1 vers R6 et R7) : l'index de 002 n'est pas remis.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('f1'), pg_temp.id('R6'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('f1'), 'alice-marqa@exemple.test');
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('f1'), pg_temp.id('R7'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('f1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('f1')), 2, 'R9 : deux refus en cours pour f1');
end $$;
reset role;
\ir ../migrations/001_socle.sql
\ir ../migrations/002_referentiels.sql
\ir ../migrations/003_reflets.sql
\ir ../migrations/004_factures.sql
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/006_vues.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/008_porte.sql
\ir ../migrations/009_listes_fermees.sql
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/011_derniere_information.sql
\ir ../migrations/012_cadenas_et_tracage.sql
\ir ../migrations/013_mode_d_emploi.sql
\ir ../migrations/014_catalogue_vente.sql
\ir ../migrations/015_ouvrages_composants.sql
\ir ../migrations/016_articles_vente_references.sql
\ir ../migrations/017_devis.sql
\ir ../migrations/018_noms_generiques_catalogue.sql
\ir ../migrations/019_ibans_faux.sql
\ir ../migrations/020_cles_metier.sql
\ir ../migrations/021_fournisseurs_modifiables.sql
\ir ../migrations/022_decider_facture.sql
\ir ../migrations/023_voie_n8n.sql
\ir ../migrations/024_iban_malgre_alerte.sql
\ir ../migrations/025_code_chantier_fige.sql
\ir ../migrations/026_changer_chantier_facture.sql
\ir ../migrations/027_fournisseur_essai.sql
\ir ../migrations/028_iban_saisi_et_fournisseur_cree.sql
\ir ../migrations/029_defaire_groupe.sql
\ir ../migrations/030_refus_sans_trace.sql
\ir ../migrations/031_valider_rapprochement.sql
\ir ../migrations/032_verrou_iban.sql
\ir ../migrations/033_iban_saisi_antifraude.sql
\ir ../migrations/034_ancien_chantier_attendu.sql
\ir ../migrations/035_poids_et_sans_equivalent.sql
\ir ../migrations/036_facture_test.sql
\ir ../migrations/037_iban_facture_refusee.sql
\ir ../migrations/038_suggestion_verrou_reference.sql
\ir ../migrations/039_vues_prix_rapides.sql
-- R16 : le texte des fonctions d'avant 040 (remis par le rejeu de 005, 030 et 038), pour le retour arrière plus bas.
create temp table defs_avant_040 as
select p.proname::text as nom, md5(pg_get_functiondef(p.oid)) as empreinte from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('refuser_suggestion', 'suggerer_rapprochement', 'suggerer_groupe_rapprochement', 'catalogue_a_rapprocher', 'lot_articles_a_suggerer',
                            'retirer_suggestion_refusee', 'annuler_refus_suggestion', 'reprendre_suggestion');
\ir ../migrations/040_refus_memorise.sql
-- 042 : tout rejeu va jusqu'à la DERNIÈRE migration qui redéfinit ces fonctions (042 recopie suggerer_groupe_rapprochement de 040 avec le balai).
\ir ../migrations/042_balai_suggestions_seules.sql
do $$ begin
  perform pg_temp.egal(pg_get_indexdef('public.suggestions_refusees_un_en_cours'::regclass), (select idx from avant_rejeu), 'R9 : rejeu complet : index sur la paire');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('f1') and archive_le is null), 2,
                       'R9 : rejeu complet : les deux refus de f1 restent en cours');
end $$;
select pg_temp.droits_oubli();

-- Course : un refus et une suggestion SIMULTANÉS de la même paire (deux connexions, extension dblink, comme le test 40 ; sauté si dblink ne
-- peut pas s'installer, en mode « comme Cloud SQL »). La connexion 1 refuse g1 (suggéré vers R8) sans valider ; la 2e (n8n) suggère g1 vers R8 :
-- elle ATTEND le verrou de R8 ; après la validation du refus, elle ne doit rien écrire (la paire est refusée).
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('g1'), pg_temp.id('R8'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('h2'), pg_temp.id('R8'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;
reset role;
create temp table deux (possible boolean, pid_c2 int);
grant select, update on deux to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'R9 course sautée : dblink ne peut pas s''installer ici (%) ; R2 prouve le saut de la paire sous le verrou', sqlerrm;
  end;
end $$;
do $$ begin
  if (select possible from deux) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''n8n''');
    perform essai_dblink.dblink_exec('c2', 'set role robot_reflets');
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
create or replace function pg_temp.c2_attend_verrou() returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux); i int;
begin
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and not granted) then return true; end if;
    if essai_dblink.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  set role porte;
  perform public.refuser_suggestion(pg_temp.id('g1'), 'alice-marqa@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_rapprochement(%L, %L, 1, %L)::text', pg_temp.id('g1'), pg_temp.id('R8'), 'n8n'));
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'R9 : la suggestion de n8n ATTEND le refus en cours');
end $$;
commit;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal((select count(*)::int from essai_dblink.dblink_get_result('c2', false) as t(r text)), 1, 'R9 : la suggestion de n8n se termine (rend une ligne)');
  perform pg_temp.egal(coalesce(essai_dblink.dblink_error_message('c2'), 'OK'), 'OK', 'R9 : la suggestion de n8n se termine sans erreur');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal(pg_temp.ref_de('g1'), null::uuid, 'R9 : course : aucune suggestion vivante sur la paire refusée');
  perform pg_temp.egal(pg_temp.refus_en_cours('g1', 'R8'), 1, 'R9 : course : le refus est retenu');
end $$;
reset role;

-- ------------------------------------------------------------------ R1 ter : un 2e refus de la MÊME paire (suggestion d'avant, cas rare)
-- Une suggestion vivante sur une paire déjà refusée ne peut venir que de données d'avant (écrite ici à la main, compte propriétaire). La refuser
-- ARCHIVE l'ancien refus et écrit une ligne neuve : le nouveau « qui » avec la nouvelle date, jamais l'ancien nom avec une nouvelle date.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test';
begin
  insert into g42 values ('RK', public.creer_article_reference('Référence RK MARQA', 'kg', v_qui));
  insert into g42 values ('k1', public.article_pour_ligne(v_four, 'REF-42-k1', 'Article k1', 'kg', null, null, v_qui, null));
  insert into g42 values ('k2', public.article_pour_ligne(v_four, 'REF-42-k2', 'Article k2', 'kg', null, null, v_qui, null));
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('k1'), pg_temp.id('RK'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('k2'), pg_temp.id('RK'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('k1'), 'alice-marqa@exemple.test');
end $$;
reset role;
update public.suggestions_refusees_tous set refuse_le = now() - interval '3 days'
 where article_fournisseur_id = pg_temp.id('k1') and archive_le is null;
insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, suggere_par_ia)
values (pg_temp.id('k1'), pg_temp.id('RK'), 1, true);
set role porte;
select pg_temp.entrer('espace-a', 'bob-marqa@exemple.test');
do $$ begin
  perform public.refuser_suggestion(pg_temp.id('k1'), 'bob-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.refus_en_cours('k1', 'RK'), 1, 'R1 ter : un seul refus en cours pour la paire');
  perform pg_temp.egal((select refuse_par from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('k1')), 'bob-marqa@exemple.test',
                       'R1 ter : le refus en cours porte le nouveau « qui »');
  perform pg_temp.egal((select refuse_le > now() - interval '1 hour' from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('k1')), true,
                       'R1 ter : avec la nouvelle date');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('k1') and archive_le is not null
                          and refuse_par = 'alice-marqa@exemple.test'), 1, 'R1 ter : l''ancien refus est archivé (rien d''effacé)');
end $$;

-- ------------------------------------------------------------------ R9 bis (M3) : un membre refusé PENDANT que le groupe attend le verrou
-- La connexion 1 tient le verrou de RM3 (active, sans membre) ; la 2e (n8n) lance le groupe « RM3 » avec m3 et m3b, tous deux libres : elle ATTEND.
-- Pendant ce temps, la 1re suggère m3 vers RM3 (n8n) puis le refuse (une personne) : RM3 est désactivée (plus de membre). Relu sous le verrou, m3 est
-- écarté : un seul membre libre, groupe trop petit, rien n'est écrit, RM3 reste désactivée.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test';
begin
  insert into g42 values ('RM3', public.creer_article_reference('Référence RM3 MARQA', 'kg', v_qui));
  insert into g42 values ('m3', public.article_pour_ligne(v_four, 'REF-42-m3', 'Article m3', 'kg', null, null, v_qui, null));
  insert into g42 values ('m3b', public.article_pour_ligne(v_four, 'REF-42-m3b', 'Article m3b', 'kg', null, null, v_qui, null));
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RM3')), true, 'R9 bis : RM3 active au départ');
end $$;
reset role;
do $$ begin
  if (select possible from deux) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''n8n''');
    perform essai_dblink.dblink_exec('c2', 'set role robot_reflets');
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform 1 from public.articles_reference a where a.id = pg_temp.id('RM3') for update;   -- compte propriétaire : le verrou de la ligne, rien d'autre
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_groupe_rapprochement(%L, %L, %L::jsonb, %L)::text', 'Référence RM3 MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('m3'), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id('m3b'), 'coefficient', 1)), 'n8n'));
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'R9 bis : le groupe ATTEND le verrou de RM3');
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('m3'), pg_temp.id('RM3'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.refuser_suggestion(pg_temp.id('m3'), 'alice-marqa@exemple.test');
  reset role;
end $$;
commit;
create temp table resultat_m3 (r jsonb);
do $$ begin
  if not (select possible from deux) then return; end if;
  insert into resultat_m3 select r::jsonb from essai_dblink.dblink_get_result('c2', false) as t(r text);
  perform pg_temp.egal(coalesce(essai_dblink.dblink_error_message('c2'), 'OK'), 'OK', 'R9 bis : le groupe se termine sans erreur');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
  perform pg_temp.egal((select r from resultat_m3), '{"ecrits": 0, "raison": "groupe_trop_petit", "ignores_refuses": 1}'::jsonb,
                       'R9 bis : m3 refusé pendant l''attente est écarté sous le verrou (groupe trop petit, ignores_refuses 1)');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal(pg_temp.ref_de('m3b'), null::uuid, 'R9 bis : m3b n''a reçu aucune suggestion');
  perform pg_temp.egal(pg_temp.ref_de('m3'), null::uuid, 'R9 bis : m3 reste libre');
  perform pg_temp.egal(pg_temp.refus_en_cours('m3', 'RM3'), 1, 'R9 bis : le refus de m3 est retenu');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RM3')), false, 'R9 bis : RM3 reste désactivée');
end $$;
reset role;

-- ------------------------------------------------------------------ R16 : retour arrière (scripts/040-revenir.sql), puis 040 rejouée
reset role;
create temp table idx_avant_revenir as select pg_get_indexdef('public.suggestions_refusees_un_en_cours'::regclass) as idx,
  (select count(*) from public.suggestions_refusees_tous) as n, (select count(*) from public.journal_modifications) as j;
\ir ../scripts/040-revenir.sql
do $$ begin
  perform pg_temp.egal((select string_agg(p.proname || '=' || md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.proname in ('refuser_suggestion', 'suggerer_rapprochement', 'suggerer_groupe_rapprochement', 'catalogue_a_rapprocher', 'lot_articles_a_suggerer',
                            'retirer_suggestion_refusee', 'annuler_refus_suggestion', 'reprendre_suggestion')),
                       (select string_agg(nom || '=' || empreinte, ',' order by nom) from defs_avant_040), 'R16 : chaque fonction retrouve son texte d''avant 040');
  perform pg_temp.egal((select count(*)::int from defs_avant_040), 8, 'R16 : les 8 fonctions comparées');
  perform pg_temp.egal(to_regprocedure('public.oublier_refus_suggestion(uuid, uuid, text, uuid)') is null, true, 'R16 : oublier_refus_suggestion retirée');
  perform pg_temp.egal(to_regclass('public.v_refus_rapprochements') is null, true, 'R16 : vue v_refus_rapprochements retirée');
  perform pg_temp.egal(pg_get_indexdef('public.suggestions_refusees_un_en_cours'::regclass), (select idx from idx_avant_revenir), 'R16 : index de la paire gardé');
  perform pg_temp.egal((select (select count(*) from public.suggestions_refusees_tous) = n and (select count(*) from public.journal_modifications) = j
                          from idx_avant_revenir), true, 'R16 : aucune ligne écrite ni effacée');
end $$;
\ir ../scripts/040-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.oublier_refus_suggestion(uuid, uuid, text, uuid)') is null, true, 'R16 : 040-revenir.sql rejouable');
end $$;
\ir ../migrations/040_refus_memorise.sql
-- 042 : tout rejeu va jusqu'à la DERNIÈRE migration qui redéfinit ces fonctions (042 recopie suggerer_groupe_rapprochement de 040 avec le balai).
\ir ../migrations/042_balai_suggestions_seules.sql
do $$ begin
  perform pg_temp.egal((select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('refuser_suggestion', 'suggerer_rapprochement', 'suggerer_groupe_rapprochement', 'catalogue_a_rapprocher', 'lot_articles_a_suggerer',
                            'retirer_suggestion_refusee', 'annuler_refus_suggestion', 'reprendre_suggestion', 'oublier_refus_suggestion')),
                       (select fonctions from avant_rejeu), 'R16 : 040 rejouée après le retour arrière : mêmes fonctions');
  perform pg_temp.egal(to_regclass('public.v_refus_rapprochements') is not null, true, 'R16 : 040 rejouée : la vue revient');
end $$;
select pg_temp.droits_oubli();
