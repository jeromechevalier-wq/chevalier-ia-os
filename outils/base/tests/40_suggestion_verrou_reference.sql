-- 40 : suggerer_rapprochement prend le verrou de la référence (migration 038, sujet A81 du 30/11/2026). Données INVENTÉES (espaces espace-a,
-- espace-b ; e-mails @exemple.test).
-- A81-1 : le cas normal ne change pas : une suggestion de n8n s'écrit (une ligne « suggestion » au journal) ; un article déjà rapproché : rien
--         n'est écrit, sans erreur, rien au journal. La fonction tient le verrou de la référence (la ligne de la référence est verrouillée par
--         la transaction de la séance) et le prend AVANT d'écrire (le refus A81-2 n'écrit rien).
-- A81-2 : référence DÉSACTIVÉE : refus reference_inactive ; rien n'est écrit (ni rapprochement, ni journal, ni réactivation).
-- A81-3 : référence d'un autre espace ou inconnue : refus reference_introuvable ; rien n'est écrit.
-- A81-4 : suggerer_groupe_rapprochement reprend toujours une référence désactivée du même nom pour un groupe de 2 : elle est réactivée, UNE ligne
--         « reactivation (nouveau rapprochement) » signée « base » (comme le déclencheur de 009 avant 038), deux lignes « suggestion ».
-- A81-5 : DEUX CONNEXIONS pour de vrai (extension dblink, seulement si le compte des tests peut l'installer : pas en mode « comme Cloud SQL ») :
--         la 1re transaction valide u1 ailleurs (031, A59 (4) : la suggestion de u2, restée seule, est archivée, RU se désactive) sans valider ;
--         la 2e connexion (n8n) suggère w1 vers RU : elle ATTEND le verrou de RU ; la 1re valide ; la 2e est alors refusée (reference_inactive) :
--         ni w1 ni u2 ne restent en suggestion seule sur RU, RU reste désactivée.
-- A81-5b : la même course avec suggerer_groupe_rapprochement (un membre libre, l'autre suggestion de la référence archivée par la validation) :
--          le groupe attend, recompte sous le verrou : { ecrits: 0, raison: groupe_trop_petit } ; rien écrit, pas de réactivation.
-- A81-5c : un membre du groupe est validé pendant que le groupe attend : relu sous le verrou (aucun_membre_libre), « ecrits » = vraiment écrits.
-- 040 : suggerer_groupe_rapprochement rend en plus la clé ignores_refuses (paires refusées sautées) ; les réponses attendues ci-dessous l'ont.
-- A81-6 : 038 rejouée : rien n'est écrit, droits inchangés (porte, robot_reflets, indicateurs ; jamais public) ; n8n suggère encore après
--         fermer_voie_n8n() (023).
\ir aides.inc
-- Jamais de blocage sans fin (A81-5 attend une 2e connexion).
set lock_timeout = '20s';
set statement_timeout = '60s';

set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7400001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400001');
create temp table g40 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g40 to public;

-- Espace b : une référence (pour A81-3).
select pg_temp.entrer('espace-b', 'bruno-marqb@exemple.test');
do $$ begin
  insert into g40 values ('RB', public.creer_article_reference('Référence RB MARQB', 'kg', 'bruno-marqb@exemple.test'));
end $$;

select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test'; v_nom text;
begin
  foreach v_nom in array array['R1', 'RU', 'RU2', 'RG3', 'RCIBLE', 'ROFF', 'ROFF2'] loop
    insert into g40 values (v_nom, public.creer_article_reference('Référence ' || v_nom || ' MARQA', 'kg', v_qui));
  end loop;
  foreach v_nom in array array['a1', 'a2', 'b1', 'b2', 'g1', 'g2', 'u1', 'u2', 'w1', 'u3', 'u4', 'w2', 's1', 's2', 'x1', 'y1', 'y2', 'z1', 'z2', 'z3', 'z4'] loop
    insert into g40 values (v_nom, public.article_pour_ligne(v_four, 'REF-40-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null));
  end loop;
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from g40 where nom = p $$;
create or replace function pg_temp.ref_de(p text) returns uuid language sql as $$
  select article_reference_id from public.rapprochements_articles where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.nb_journal() returns int language sql as $$ select count(*)::int from public.journal_modifications $$;
grant execute on function pg_temp.id(text), pg_temp.ref_de(text), pg_temp.nb_journal() to public;

-- ROFF et ROFF2 : désactivées (leur seul article validé puis dissocié), pour A81-2, A81-4 et A81-6.
do $$ begin
  perform public.valider_rapprochement(pg_temp.id('b1'), pg_temp.id('ROFF'), 1, 'alice-marqa@exemple.test');
  perform public.dissocier_rapprochement(pg_temp.id('b1'), 'alice-marqa@exemple.test');
  perform public.valider_rapprochement(pg_temp.id('b2'), pg_temp.id('ROFF2'), 1, 'alice-marqa@exemple.test');
  perform public.dissocier_rapprochement(pg_temp.id('b2'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('ROFF')), false, 'A81 départ : ROFF désactivée');
end $$;

-- ------------------------------------------------------------------ A81-1 : le cas normal ne change pas, la référence est verrouillée
begin;
do $$
declare v_j int;
begin
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('R1'), 2, 'n8n');
  perform pg_temp.egal((select xmax::text from public.articles_reference where id = pg_temp.id('R1')), (pg_current_xact_id()::xid)::text,
                       'A81-1 : la ligne de la référence est verrouillée par cette transaction');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;
commit;
do $$
declare v_j int;
begin
  perform pg_temp.egal(pg_temp.ref_de('a1'), pg_temp.id('R1'), 'A81-1 : la suggestion est écrite');
  perform pg_temp.egal((select suggere_par_ia and valide_le is null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('a1')), true,
                       'A81-1 : c''est une suggestion de l''IA');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('a1')
                          and action = 'suggestion' and qui = 'n8n' and apres ->> 'coefficient' = '2'), 1, 'A81-1 : une ligne « suggestion » au journal');
  -- Déjà suggéré : rien n'est écrit, sans erreur.
  v_j := pg_temp.nb_journal();
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('RCIBLE'), 5, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('a1'), pg_temp.id('R1'), 'A81-1 : déjà suggéré, rien ne change');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'A81-1 : rien au journal');
  -- Déjà suggéré, vers une référence DÉSACTIVÉE : toujours rien, sans erreur (comme avant 038).
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('a1'), pg_temp.id('ROFF'), 1, 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'A81-1 : déjà suggéré, référence désactivée : rien au journal, pas d''erreur');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('ROFF')), false, 'A81-1 : ROFF reste désactivée');
  perform pg_temp.egal(position('for update' in pg_get_functiondef('public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid)'::regprocedure)) > 0, true,
                       'A81-1 : la fonction verrouille');
end $$;

-- ------------------------------------------------------------------ A81-2 : référence désactivée → reference_inactive, rien n'est écrit
do $$
declare v_j int := pg_temp.nb_journal();
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('a2'), pg_temp.id('ROFF'), 'n8n'), 'reference_inactive');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('a2'), pg_temp.id('ROFF'), 'n8n'), 'reference_inactive');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id = pg_temp.id('a2')), 0, 'A81-2 : aucun rapprochement écrit');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('ROFF')), false, 'A81-2 : la référence reste désactivée');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'A81-2 : journal inchangé');
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(400) c where c.id = pg_temp.id('a2')), 1, 'A81-2 : l''article reste libre');
end $$;

-- ------------------------------------------------------------------ A81-3 : référence d'un autre espace ou inconnue → reference_introuvable
do $$
declare v_j int := pg_temp.nb_journal();
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('a2'), pg_temp.id('RB'), 'n8n'), 'reference_introuvable');
  perform pg_temp.doit_echouer(format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('a2'), gen_random_uuid(), 'n8n'), 'reference_introuvable');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id = pg_temp.id('a2')), 0, 'A81-3 : rien n''est écrit');
  perform pg_temp.egal(pg_temp.nb_journal(), v_j, 'A81-3 : journal inchangé');
end $$;
select pg_temp.entrer('espace-b', 'bruno-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles r where r.article_reference_id = pg_temp.id('RB')), 0, 'A81-3 : rien chez l''espace b');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ A81-4 : un groupe reprend une référence désactivée du même nom
do $$
declare v_j int; v_r jsonb;
begin
  perform pg_temp.robot('n8n');
  v_r := public.suggerer_groupe_rapprochement('Référence ROFF MARQA', 'kg',
           -- membres donnés dans l'ordre DÉCROISSANT des identifiants : la fonction les écrit dans l'ordre croissant (038).
           jsonb_build_array(jsonb_build_object('article_fournisseur_id', greatest(pg_temp.id('g1'), pg_temp.id('g2')), 'coefficient', 1),
                             jsonb_build_object('article_fournisseur_id', least(pg_temp.id('g1'), pg_temp.id('g2')), 'coefficient', 1)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_r ->> 'ecrits', '2', 'A81-4 : deux suggestions écrites');
  perform pg_temp.egal(pg_temp.ref_de('g1'), pg_temp.id('ROFF'), 'A81-4 : g1 sur la référence reprise');
  perform pg_temp.egal(pg_temp.ref_de('g2'), pg_temp.id('ROFF'), 'A81-4 : g2 sur la référence reprise');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('ROFF')), true, 'A81-4 : la référence est réactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('ROFF')
                          and action = 'reactivation (nouveau rapprochement)' and qui = 'base'
                          and apres ->> 'article_fournisseur_id' = least(pg_temp.id('g1'), pg_temp.id('g2'))::text), 1,
                       'A81-4 : une ligne de réactivation, comme le déclencheur de 009');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('ROFF')
                          and action like 'reactivation%'), 1, 'A81-4 : pas deux réactivations');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and action = 'suggestion'
                          and enregistrement_id in (pg_temp.id('g1'), pg_temp.id('g2'))), 2, 'A81-4 : deux lignes « suggestion »');
  perform pg_temp.egal((select enregistrement_id from public.journal_modifications where table_nom = 'rapprochements_articles' and action = 'suggestion'
                          and enregistrement_id in (pg_temp.id('g1'), pg_temp.id('g2')) order by id limit 1), least(pg_temp.id('g1'), pg_temp.id('g2')),
                       'A81-4 : membres écrits dans l''ordre des identifiants (pas d''étreinte fatale entre deux groupes qui se chevauchent)');
end $$;

-- ------------------------------------------------------------------ A81-5 : deux connexions pour de vrai (si dblink peut s'installer)
do $$ begin
  perform public.suggerer_rapprochement(pg_temp.id('u1'), pg_temp.id('RU'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('u2'), pg_temp.id('RU'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('u3'), pg_temp.id('RU2'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('u4'), pg_temp.id('RU2'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('s1'), pg_temp.id('RG3'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('s2'), pg_temp.id('RG3'), 1, 'n8n');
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
    raise notice 'A81-5 sauté : dblink ne peut pas s''installer ici (%), A81-1 et A81-2 prouvent le verrou et le refus', sqlerrm;
  end;
end $$;

-- La 2e connexion : même base, même prise locale, même compte ; espace-a, robot n8n.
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

-- Attend (5 s au plus) que la 2e connexion soit bloquée sur un verrou ; rend vrai si c'est le cas.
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
do $$
declare v_attend boolean;
begin
  if not (select possible from deux) then return; end if;
  set role porte;
  -- Connexion 1 : u1 validé vers RCIBLE ; la suggestion de u2, restée seule sur RU, est archivée ; RU se désactive (pas encore validé).
  perform public.valider_rapprochement(pg_temp.id('u1'), pg_temp.id('RCIBLE'), 1, 'alice-marqa@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('w1'), pg_temp.id('RU'), 'n8n'));
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'A81-5 : la suggestion de n8n vers RU ATTEND la validation en cours');
end $$;
commit;
do $$
declare v_n int;
begin
  if not (select possible from deux) then return; end if;
  select count(*)::int into v_n from essai_dblink.dblink_get_result('c2', false) as t(r text);
  perform pg_temp.egal(strpos(coalesce(essai_dblink.dblink_error_message('c2'), ''), 'désactivé') > 0, true,
                       'A81-5 : après l''attente, la suggestion de n8n est refusée (reference_inactive)');
  perform essai_dblink.dblink_get_result('c2', false);   -- le résultat vide de fin
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal(pg_temp.ref_de('u1'), pg_temp.id('RCIBLE'), 'A81-5 : u1 validé vers RCIBLE');
  perform pg_temp.egal(pg_temp.ref_de('u2'), null::uuid, 'A81-5 : u2 libre (suggestion archivée, pas refusée)');
  perform pg_temp.egal(pg_temp.ref_de('w1'), null::uuid, 'A81-5 : w1 libre (rien n''a été écrit)');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RU')), 0,
                       'A81-5 : aucune suggestion seule sur RU');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RU')), false, 'A81-5 : RU reste désactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('w1')), 0,
                       'A81-5 : rien au journal pour w1');
end $$;

-- A81-5b : même course avec suggerer_groupe_rapprochement (un seul membre libre, w2, vers RU2 dont l'autre suggestion u4 va être archivée) :
-- le groupe ATTEND le verrou de RU2, puis recompte sous le verrou : groupe_trop_petit, rien n'est écrit, RU2 n'est pas réactivée.
reset role;
begin;
do $$
declare v_attend boolean;
begin
  if not (select possible from deux) then return; end if;
  set role porte;
  perform public.valider_rapprochement(pg_temp.id('u3'), pg_temp.id('RCIBLE'), 1, 'alice-marqa@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_groupe_rapprochement(%L, %L, %L::jsonb, %L)::text', 'Référence RU2 MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('w2'), 'coefficient', 1))::text, 'n8n'));
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'A81-5b : le groupe de n8n vers RU2 ATTEND la validation en cours');
end $$;
commit;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal((select r from essai_dblink.dblink_get_result('c2', false) as t(r text)), '{"ecrits": 0, "raison": "groupe_trop_petit", "ignores_refuses": 0}',
                       'A81-5b : après l''attente, le groupe est trop petit (recompté sous le verrou)');
  perform essai_dblink.dblink_get_result('c2', false);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal(pg_temp.ref_de('u4'), null::uuid, 'A81-5b : u4 libre (suggestion archivée)');
  perform pg_temp.egal(pg_temp.ref_de('w2'), null::uuid, 'A81-5b : w2 libre (rien n''a été écrit)');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id('RU2')), 0,
                       'A81-5b : aucune suggestion seule sur RU2');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RU2')), false, 'A81-5b : RU2 reste désactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('RU2')
                          and action like 'reactivation%'), 0, 'A81-5b : aucune réactivation au journal');
end $$;

-- A81-5c : un membre est validé vers RG3 par la connexion 1 pendant que le groupe attend le verrou de RG3 : sous le verrou, le groupe relit
-- ses membres libres. Seul membre pris → aucun_membre_libre ; un membre pris sur deux → ecrits = 1 (ce qui est VRAIMENT écrit).
reset role;
create or replace function pg_temp.course_groupe(p_membres text[]) returns void language plpgsql as $$
begin
  perform essai_dblink.dblink_send_query('c2', format('select public.suggerer_groupe_rapprochement(%L, %L, %L::jsonb, %L)::text', 'Référence RG3 MARQA', 'kg',
    (select jsonb_agg(jsonb_build_object('article_fournisseur_id', pg_temp.id(m), 'coefficient', 1)) from unnest(p_membres) m)::text, 'n8n'));
end $$;
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  set role porte;
  perform public.valider_rapprochement(pg_temp.id('x1'), pg_temp.id('RG3'), 1, 'alice-marqa@exemple.test');
  reset role;
  perform pg_temp.course_groupe(array['x1']);
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'A81-5c : le groupe [x1] attend');
end $$;
commit;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal((select r from essai_dblink.dblink_get_result('c2', false) as t(r text)), '{"ecrits": 0, "raison": "aucun_membre_libre", "ignores_refuses": 0}',
                       'A81-5c : x1 pris pendant l''attente : aucun membre libre (relu sous le verrou)');
  perform essai_dblink.dblink_get_result('c2', false);
end $$;
begin;
do $$ begin
  if not (select possible from deux) then return; end if;
  set role porte;
  perform public.valider_rapprochement(pg_temp.id('y1'), pg_temp.id('RG3'), 1, 'alice-marqa@exemple.test');
  reset role;
  perform pg_temp.course_groupe(array['y1', 'y2']);
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'A81-5c : le groupe [y1, y2] attend');
end $$;
commit;
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal((select r from essai_dblink.dblink_get_result('c2', false) as t(r text)), '{"ecrits": 1, "raison": null, "ignores_refuses": 0}',
                       'A81-5c : y1 pris pendant l''attente : ecrits = 1 (seul y2 est écrit)');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  if not (select possible from deux) then return; end if;
  perform pg_temp.egal((select valide_le is not null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('y1')), true, 'A81-5c : y1 reste validé');
  perform pg_temp.egal((select article_reference_id = pg_temp.id('RG3') and valide_le is null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('y2')),
                       true, 'A81-5c : y2 suggéré vers RG3');
end $$;

-- ------------------------------------------------------------------ A81-6 : 038 rejouée ; droits ; n8n après fermer_voie_n8n()
reset role;
create temp table avant_rejeu as select (select count(*) from public.rapprochements_articles_tous) as n, (select count(*) from public.journal_modifications) as j;
\ir ../migrations/038_suggestion_verrou_reference.sql
-- 040 : tout rejeu va jusqu'à la DERNIÈRE migration qui redéfinit ces fonctions (040 les recopie de 038 avec le refus mémorisé).
\ir ../migrations/040_refus_memorise.sql
-- 042 : idem (042 recopie suggerer_groupe_rapprochement de 040 avec le balai).
\ir ../migrations/042_balai_suggestions_seules.sql
do $$
declare f text;
begin
  perform pg_temp.egal((select (select count(*) from public.rapprochements_articles_tous) = n and (select count(*) from public.journal_modifications) = j from avant_rejeu),
                       true, 'A81-6 : 038 rejouée n''écrit rien');
  foreach f in array array['public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid)', 'public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)'] loop
    perform pg_temp.egal((select string_agg(r, ',' order by r) from unnest(array['porte', 'robot_reflets', 'indicateurs']) r where has_function_privilege(r, f, 'execute')),
                         'indicateurs,porte,robot_reflets', 'A81-6 : droits inchangés ' || f);
    perform pg_temp.egal(has_function_privilege('public', f, 'EXECUTE'), false, 'A81-6 : jamais public ' || f);
  end loop;
end $$;
select public.fermer_voie_n8n();
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  -- 042 : R1 (où a1 était resté seule suggestion) a été désactivée par le balai d'un groupe plus haut : n8n suggère ici vers une référence neuve.
  insert into g40 values ('RZ', public.creer_article_reference('Référence RZ MARQA', 'kg', 'alice-marqa@exemple.test'));
  perform pg_temp.robot('n8n');
  perform public.suggerer_rapprochement(pg_temp.id('z1'), pg_temp.id('RZ'), 1, 'n8n');
  perform pg_temp.doit_echouer(format('select public.suggerer_rapprochement(%L, %L, 1, %L)', pg_temp.id('z2'), pg_temp.id('ROFF2'), 'n8n'), 'reference_inactive');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('z1'), pg_temp.id('RZ'), 'A81-6 : voie n8n fermée : n8n suggère encore');
  perform pg_temp.egal(pg_temp.ref_de('z2'), null::uuid, 'A81-6 : voie n8n fermée : référence désactivée toujours refusée');
  -- Un groupe de 2 reprend ROFF2 (désactivée), voie fermée : réactivée, journal signé par l'identité vérifiée, deux suggestions écrites et comptées.
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(public.suggerer_groupe_rapprochement('Référence ROFF2 MARQA', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', pg_temp.id('z3'), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', pg_temp.id('z4'), 'coefficient', 1)), 'n8n')::text, '{"ecrits": 2, "raison": null, "ignores_refuses": 0}',
                       'A81-6 : voie n8n fermée : un groupe reprend une référence désactivée');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('ROFF2')), true, 'A81-6 : ROFF2 réactivée');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('ROFF2')
                          and action like 'reactivation%'), 'n8n', 'A81-6 : réactivation signée « n8n » (voie fermée : 023 remplace « base » par l''identité vérifiée, comme pour le déclencheur de 009)');
end $$;
reset role;
select public.rouvrir_voie_n8n();
