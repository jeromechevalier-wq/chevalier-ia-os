-- 44 : une suggestion de l'IA ne reste jamais seule sur sa référence (migration 042, sujet A83, décision de Jérôme du 30/11/2026).
-- Données INVENTÉES (espaces espace-a, espace-b ; e-mails @exemple.test).
-- B1 : un appel de suggerer_groupe_rapprochement (n8n) balaie l'espace : la suggestion seule {S} est archivée (pas un refus), son article redevient
--      libre, sa référence se désactive ; journal « archiver » (cause suggestion_seule, motif « suggestion restée seule… », signé par l'appelant)
--      et « desactivation (plus aucun rapprochement) ». Le groupe de l'appel est écrit normalement.
-- B2 : jamais touchés : {V} (un seul article VALIDÉ), {S1, S2} (deux suggestions), {V, S} (validé + suggestion), et l'AUTRE espace.
-- B3 : (dblink, deux connexions) une référence verrouillée, ou le rapprochement verrouillé, par une autre transaction est SAUTÉ (skip locked) :
--      le groupe n'attend pas ; le passage suivant (après la fin de l'autre transaction) l'archive.
-- B4 : droits : le rôle de n8n (robot_reflets) balaie encore après fermer_voie_n8n() (023) ; la porte aussi.
-- B5 : (dblink) course C1 : un membre du groupe est validé ailleurs pendant que le groupe l'écrit : le groupe n'a gardé qu'un membre, le balai
--      l'archive dans la même transaction : réponse { ecrits: 0, raison: groupe_trop_petit } ; la référence du groupe reste désactivée.
-- B7 : une sortie anticipée sans erreur (aucun_membre_libre, groupe_trop_petit) balaie aussi.
-- B6 : 042 rejouée ne change rien (lignes, fonction, droits ; jamais public) ; scripts/042-revenir.sql remet le texte de 040 mot pour mot sans écrire
--      de ligne, se rejoue ; 042 rejouée ensuite redonne la même fonction. (Le rejeu complet 001 → 042, deux fois, est fait par tester.js.)
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '60s';

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7440001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7440002');
create temp table g44 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g44 to public;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from g44 where nom = p $$;
create or replace function pg_temp.ref_de(p text) returns uuid language sql as $$
  select article_reference_id from public.rapprochements_articles where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.actif(p text) returns boolean language sql as $$ select actif from public.articles_reference where id = pg_temp.id(p) $$;
create or replace function pg_temp.nb_balai(p text) returns int language sql as $$
  select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id(p)
     and action = 'archiver' and apres ->> 'cause' = 'suggestion_seule' $$;
create or replace function pg_temp.groupe(p_nom text, p_a text, p_b text) returns jsonb language sql as $$
  select public.suggerer_groupe_rapprochement(p_nom, 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id(p_a), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id(p_b), 'coefficient', 1)), 'n8n') $$;
grant execute on function pg_temp.id(text), pg_temp.ref_de(text), pg_temp.actif(text), pg_temp.nb_balai(text), pg_temp.groupe(text, text, text) to public;

-- Espace b : une suggestion seule (ne doit jamais être touchée par un appel de l'espace a).
select pg_temp.entrer('espace-b', 'bruno-marqb@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_b); v_qui text := 'bruno-marqb@exemple.test';
begin
  insert into g44 values ('RB', public.creer_article_reference('Référence RB MARQB', 'kg', v_qui));
  insert into g44 values ('bb1', public.article_pour_ligne(v_four, 'REF-44-bb1', 'Article bb1', 'kg', null, null, v_qui, null));
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('bb1'), pg_temp.id('RB'), 1, 'n8n');
  perform pg_temp.redevenir('porte', v_qui);
end $$;

-- Espace a : les cas de départ.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test'; v_nom text;
begin
  foreach v_nom in array array['RS', 'RV', 'RSS', 'RVS', 'RL', 'RLR', 'RY', 'RP'] loop
    insert into g44 values (v_nom, public.creer_article_reference('Référence ' || v_nom || ' MARQA', 'kg', v_qui));
  end loop;
  foreach v_nom in array array['s1', 'v1', 'ss1', 'ss2', 'vs1', 'vs2', 'l1', 'lr1', 'g1', 'g2', 'h1', 'h2', 'p1', 'q1', 'q2', 'm1', 'm2'] loop
    insert into g44 values (v_nom, public.article_pour_ligne(v_four, 'REF-44-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null));
  end loop;
  perform public.valider_rapprochement(pg_temp.id('v1'), pg_temp.id('RV'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('vs1'), pg_temp.id('RVS'), 1, v_qui);
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('s1'), pg_temp.id('RS'), 2, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('ss1'), pg_temp.id('RSS'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('ss2'), pg_temp.id('RSS'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('vs2'), pg_temp.id('RVS'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('l1'), pg_temp.id('RL'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('lr1'), pg_temp.id('RLR'), 1, 'n8n');
  perform pg_temp.redevenir('porte', v_qui);
  perform pg_temp.egal(pg_temp.ref_de('s1'), pg_temp.id('RS'), 'départ : s1 suggéré seul sur RS');
  perform pg_temp.egal(pg_temp.ref_de('l1'), pg_temp.id('RL'), 'départ : l1 suggéré seul sur RL');
end $$;
reset role;

-- ------------------------------------------------------------------ B1, B2, B3 : le passage de l'IA (deux connexions si dblink peut s'installer)
-- La connexion 1 (compte propriétaire) verrouille la RÉFÉRENCE RL et le RAPPROCHEMENT de lr1 ; la 2e (n8n) lance un groupe : elle ne doit pas attendre.
create temp table deux (possible boolean, pid_c2 int);
grant select, update on deux to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'B3 et B5 sautés : dblink ne peut pas s''installer ici (%) ; B1 se joue sur une seule connexion', sqlerrm;
  end;
end $$;
create or replace function pg_temp.ouvrir_c2() returns void language plpgsql as $$
begin
  perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
    split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
  perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
  perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''n8n''');
  perform essai_dblink.dblink_exec('c2', 'set role robot_reflets');
  perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
  perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
  update deux set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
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
create temp table resultat (etape text primary key, r jsonb);
grant select, insert on resultat to public;
do $$ begin
  if (select possible from deux) then perform pg_temp.ouvrir_c2(); end if;
end $$;
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform 1 from public.articles_reference a where a.id = pg_temp.id('RL') for update;   -- compte propriétaire : le verrou de la ligne, rien d'autre
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = pg_temp.id('lr1') and r.archive_le is null for update;
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_groupe_rapprochement(%L, %L, %L::jsonb, %L)::text', 'Référence G MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('g1'), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id('g2'), 'coefficient', 1)), 'n8n'));
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), false, 'B3 : le groupe n''attend PAS les verrous de RL et du rapprochement de lr1 (skip locked)');
  insert into resultat select 'B1', r::jsonb from essai_dblink.dblink_get_result('c2', false) as t(r text);
  perform pg_temp.egal(coalesce(essai_dblink.dblink_error_message('c2'), 'OK'), 'OK', 'B3 : le groupe se termine sans erreur');
  perform essai_dblink.dblink_get_result('c2', false);
  -- Toujours sous les verrous de la connexion 1 : RL et RLR n'ont pas été balayées.
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles r where r.article_fournisseur_id in (pg_temp.id('l1'), pg_temp.id('lr1'))), 2,
                       'B3 : l1 et lr1 sont encore suggérés (sautés)');
end $$;
commit;
-- Sans dblink : le même passage, sur une seule connexion (sans verrou tenu ailleurs).
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if (select possible from deux) then return; end if;
  perform pg_temp.robot('n8n');
  insert into resultat values ('B1', pg_temp.groupe('Référence G MARQA', 'g1', 'g2'));
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;
do $$
declare v_s record;
begin
  perform pg_temp.egal((select r from resultat where etape = 'B1'), '{"ecrits": 2, "raison": null, "ignores_refuses": 0}'::jsonb, 'B1 : le groupe de l''appel est écrit');
  insert into g44 values ('RG', (select id from public.articles_reference where nom = 'Référence G MARQA'));
  perform pg_temp.egal(pg_temp.ref_de('g1'), pg_temp.id('RG'), 'B1 : g1 suggéré dans le groupe');
  perform pg_temp.egal(pg_temp.ref_de('g2'), pg_temp.id('RG'), 'B1 : g2 suggéré dans le groupe');
  -- {S} : archivée, pas refusée.
  perform pg_temp.egal(pg_temp.ref_de('s1'), null::uuid, 'B1 : s1 est libre (« À rapprocher »)');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id = pg_temp.id('s1') and archive_le is not null), 1,
                       'B1 : la suggestion de s1 est archivée, pas effacée');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous where article_fournisseur_id = pg_temp.id('s1')), 0,
                       'B1 : pas un refus (la paire n''est pas retenue)');
  perform pg_temp.egal(pg_temp.actif('RS'), false, 'B1 : RS désactivée');
  select j.qui, j.avant, j.apres into v_s from public.journal_modifications j
   where j.table_nom = 'rapprochements_articles' and j.enregistrement_id = pg_temp.id('s1') and j.action = 'archiver';
  perform pg_temp.egal(v_s.qui, 'n8n', 'B1 : journal « archiver » signé par l''appelant');
  perform pg_temp.egal(v_s.apres ->> 'cause', 'suggestion_seule', 'B1 : journal : cause suggestion_seule');
  perform pg_temp.egal(left(v_s.apres ->> 'motif', 24), 'suggestion restée seule ', 'B1 : journal : motif (même forme que 031)');
  perform pg_temp.egal((v_s.avant ->> 'article_reference_id')::uuid, pg_temp.id('RS'), 'B1 : journal : « avant » = la suggestion archivée');
  perform pg_temp.egal((v_s.avant ->> 'coefficient')::numeric, 2::numeric, 'B1 : journal : « avant » garde le coefficient');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('RS')
                          and action = 'desactivation (plus aucun rapprochement)'), 1, 'B1 : journal de la désactivation de RS');
  -- B2 : jamais touchés.
  perform pg_temp.egal(pg_temp.ref_de('v1'), pg_temp.id('RV'), 'B2 : {V} : l''article seul validé reste');
  perform pg_temp.egal(pg_temp.actif('RV'), true, 'B2 : {V} : RV reste active');
  perform pg_temp.egal(pg_temp.ref_de('ss1'), pg_temp.id('RSS'), 'B2 : {S1, S2} : ss1 reste suggéré');
  perform pg_temp.egal(pg_temp.ref_de('ss2'), pg_temp.id('RSS'), 'B2 : {S1, S2} : ss2 reste suggéré');
  perform pg_temp.egal(pg_temp.ref_de('vs1'), pg_temp.id('RVS'), 'B2 : {V, S} : vs1 reste');
  perform pg_temp.egal(pg_temp.ref_de('vs2'), pg_temp.id('RVS'), 'B2 : {V, S} : vs2 reste suggéré');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where action = 'archiver' and apres ->> 'cause' = 'suggestion_seule'
                          and enregistrement_id in (pg_temp.id('v1'), pg_temp.id('ss1'), pg_temp.id('ss2'), pg_temp.id('vs1'), pg_temp.id('vs2'), pg_temp.id('g1'), pg_temp.id('g2'))),
                       0, 'B2 : aucune ligne de balai pour les cas permis');
end $$;
-- L'autre espace n'a pas été touché.
select pg_temp.entrer('espace-b', 'bruno-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.ref_de('bb1'), pg_temp.id('RB'), 'B2 : autre espace : bb1 reste suggéré');
  perform pg_temp.egal(pg_temp.actif('RB'), true, 'B2 : autre espace : RB reste active');
  perform pg_temp.egal(pg_temp.nb_balai('bb1'), 0, 'B2 : autre espace : aucune ligne de balai');
end $$;
reset role;

-- ------------------------------------------------------------------ B4 : droits du rôle de n8n (voie fermée) et de la porte ; B3 : le passage suivant
select public.fermer_voie_n8n();
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.groupe('Référence H MARQA', 'h1', 'h2'), '{"ecrits": 2, "raison": null, "ignores_refuses": 0}'::jsonb, 'B4 : voie fermée : le groupe est écrit');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('l1'), null::uuid, 'B3 : passage suivant : l1 (référence qui était verrouillée) est archivé');
  perform pg_temp.egal(pg_temp.ref_de('lr1'), null::uuid, 'B3 : passage suivant : lr1 (rapprochement qui était verrouillé) est archivé');
  perform pg_temp.egal(pg_temp.actif('RL') or pg_temp.actif('RLR'), false, 'B3 : RL et RLR désactivées');
  perform pg_temp.egal((select qui from public.journal_modifications where action = 'archiver' and enregistrement_id = pg_temp.id('l1')), 'n8n',
                       'B4 : voie fermée : le rôle de n8n écrit le journal (identité vérifiée)');
  perform pg_temp.egal(pg_temp.nb_balai('l1') + pg_temp.nb_balai('lr1'), 2, 'B4 : une ligne de balai chacun');
  -- La porte (un groupe appelé par une personne) balaie aussi.
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('p1'), pg_temp.id('RP'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.suggerer_groupe_rapprochement('Référence Q MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('q1'), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id('q2'), 'coefficient', 1)), 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('p1'), null::uuid, 'B4 : appelé par la porte : p1 est archivé');
  perform pg_temp.egal((select qui from public.journal_modifications where action = 'archiver' and enregistrement_id = pg_temp.id('p1')),
                       'alice-marqa@exemple.test', 'B4 : appelé par la porte : journal signé par la personne');
  -- Un second passage ne trouve plus rien.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where action = 'archiver' and apres ->> 'cause' = 'suggestion_seule'), 4,
                       'B4 : quatre lignes de balai en tout dans l''espace a (s1, l1, lr1, p1)');
end $$;
reset role;
select public.rouvrir_voie_n8n();

-- ------------------------------------------------------------------ B5 : course C1 (un membre validé ailleurs pendant que le groupe l'écrit)
-- La connexion 1 valide m2 vers RY sans valider sa transaction ; la 2e (n8n) lance le groupe « RG1 » avec m1 et m2 : elle ATTEND sur l'écriture de m2.
-- Après la validation de la connexion 1, le groupe n'a écrit que m1 ; le balai l'archive : rien ne reste écrit.
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  set role porte;
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
  perform public.valider_rapprochement(pg_temp.id('m2'), pg_temp.id('RY'), 1, 'alice-marqa@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_groupe_rapprochement(%L, %L, %L::jsonb, %L)::text', 'Référence RG1 MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('m1'), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id('m2'), 'coefficient', 1)), 'n8n'));
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'B5 : le groupe ATTEND l''écriture de m2 en cours');
end $$;
commit;
do $$ begin
  if not (select possible from deux) then return; end if;
  insert into resultat select 'B5', r::jsonb from essai_dblink.dblink_get_result('c2', false) as t(r text);
  perform pg_temp.egal(coalesce(essai_dblink.dblink_error_message('c2'), 'OK'), 'OK', 'B5 : le groupe se termine sans erreur');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
  perform pg_temp.egal((select r from resultat where etape = 'B5'), '{"ecrits": 0, "raison": "groupe_trop_petit", "ignores_refuses": 0}'::jsonb,
                       'B5 : le membre resté seul est balayé : rien ne reste écrit');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal(pg_temp.ref_de('m1'), null::uuid, 'B5 : m1 est libre');
  perform pg_temp.egal(pg_temp.ref_de('m2'), pg_temp.id('RY'), 'B5 : m2 reste validé sur RY (« Seul », jamais balayé)');
  perform pg_temp.egal(pg_temp.nb_balai('m1'), 1, 'B5 : journal de balai pour m1');
  perform pg_temp.egal((select actif from public.articles_reference where nom = 'Référence RG1 MARQA'), false, 'B5 : la référence du groupe est désactivée');
end $$;
reset role;

-- ------------------------------------------------------------------ B7 : le balai passe aussi sur les sorties anticipées (sans erreur)
-- Un appel qui répond aucun_membre_libre, puis un appel qui répond groupe_trop_petit, archivent quand même une suggestion restée seule.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test'; v_nom text;
begin
  foreach v_nom in array array['RE1', 'RE2'] loop
    insert into g44 values (v_nom, public.creer_article_reference('Référence ' || v_nom || ' MARQA', 'kg', v_qui));
  end loop;
  foreach v_nom in array array['e1', 'e2', 'x1'] loop
    insert into g44 values (v_nom, public.article_pour_ligne(v_four, 'REF-44-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null));
  end loop;
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('e1'), pg_temp.id('RE1'), 1, 'n8n');
  -- Membres déjà rapprochés (v1 validé, ss1 suggéré) : aucun membre libre.
  perform pg_temp.egal(pg_temp.groupe('Référence X MARQA', 'v1', 'ss1'), '{"ecrits": 0, "raison": "aucun_membre_libre", "ignores_refuses": 0}'::jsonb,
                       'B7 : réponse aucun_membre_libre inchangée');
  perform pg_temp.egal(pg_temp.ref_de('e1'), null::uuid, 'B7 : sortie aucun_membre_libre : e1 resté seul est balayé');
  perform public.suggerer_rapprochement(pg_temp.id('e2'), pg_temp.id('RE2'), 1, 'n8n');
  -- Un seul membre libre (x1), l'autre déjà validé : groupe trop petit.
  perform pg_temp.egal(pg_temp.groupe('Référence X2 MARQA', 'x1', 'v1'), '{"ecrits": 0, "raison": "groupe_trop_petit", "ignores_refuses": 0}'::jsonb,
                       'B7 : réponse groupe_trop_petit inchangée');
  perform pg_temp.egal(pg_temp.ref_de('e2'), null::uuid, 'B7 : sortie groupe_trop_petit : e2 resté seul est balayé');
  perform pg_temp.egal(pg_temp.ref_de('x1'), null::uuid, 'B7 : x1 n''a reçu aucune suggestion');
  perform pg_temp.redevenir('porte', v_qui);
  perform pg_temp.egal(pg_temp.nb_balai('e1') + pg_temp.nb_balai('e2'), 2, 'B7 : une ligne de balai chacun');
  perform pg_temp.egal(pg_temp.actif('RE1') or pg_temp.actif('RE2'), false, 'B7 : RE1 et RE2 désactivées');
end $$;
reset role;

-- ------------------------------------------------------------------ B6 : rejeu de 042 et retour arrière
create temp table avant_rejeu as
select (select count(*) from public.rapprochements_articles_tous) as n, (select count(*) from public.journal_modifications) as j,
       (select count(*) from public.articles_reference where actif) as a,
       md5(pg_get_functiondef('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)'::regprocedure)) as f;
create or replace function pg_temp.verifier(p_quoi text, p_empreinte text) returns void language plpgsql as $$
declare v_f text := 'public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)';
begin
  perform pg_temp.egal((select (select count(*) from public.rapprochements_articles_tous) = n and (select count(*) from public.journal_modifications) = j
                                and (select count(*) from public.articles_reference where actif) = a from avant_rejeu), true, p_quoi || ' : aucune ligne écrite');
  perform pg_temp.egal(md5(pg_get_functiondef(v_f::regprocedure)), p_empreinte, p_quoi || ' : texte de la fonction');
  perform pg_temp.egal((select string_agg(r, ',' order by r) from unnest(array['porte', 'robot_reflets', 'indicateurs']) r where has_function_privilege(r, v_f, 'execute')),
                       'indicateurs,porte,robot_reflets', p_quoi || ' : droits (porte, robot_reflets, indicateurs)');
  perform pg_temp.egal(has_function_privilege('public', v_f, 'EXECUTE'), false, p_quoi || ' : jamais public');
end $$;
\ir ../migrations/042_balai_suggestions_seules.sql
select pg_temp.verifier('B6 : 042 rejouée', (select f from avant_rejeu));
\ir ../migrations/042_balai_suggestions_seules.sql
select pg_temp.verifier('B6 : 042 rejouée deux fois', (select f from avant_rejeu));
-- Le texte de 040 (dernière définition d'avant 042), pour le retour arrière.
\ir ../migrations/040_refus_memorise.sql
create temp table defs_040 as select md5(pg_get_functiondef('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)'::regprocedure)) as f;
do $$ begin
  perform pg_temp.egal((select f from defs_040) <> (select f from avant_rejeu), true, 'B6 : 042 change bien le texte de 040');
end $$;
\ir ../migrations/042_balai_suggestions_seules.sql
select pg_temp.verifier('B6 : 040 puis 042 rejouées', (select f from avant_rejeu));
\ir ../scripts/042-revenir.sql
select pg_temp.verifier('B6 : 042-revenir.sql remet le texte de 040 mot pour mot', (select f from defs_040));
do $$ begin
  perform pg_temp.egal(position('suggestion_seule' in pg_get_functiondef('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)'::regprocedure)), 0,
                       'B6 : après le retour arrière, plus de balai');
end $$;
\ir ../scripts/042-revenir.sql
select pg_temp.verifier('B6 : 042-revenir.sql rejouable', (select f from defs_040));
\ir ../migrations/042_balai_suggestions_seules.sql
select pg_temp.verifier('B6 : 042 rejouée après le retour arrière', (select f from avant_rejeu));
