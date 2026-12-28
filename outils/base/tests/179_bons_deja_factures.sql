-- 179 : BONS DE LIVRAISON, LOT 2 (migration 179). Données INVENTÉES seulement (« Fournisseur 1 », factures à 100 €, exemple.test). Critères :
--   LC1 le suffixe : -002 = -2 = -02, jamais -001, jamais sans suffixe ; proposé, lié, et un lien validé ne passe pas en « numéro changé » ;
--   LC2 le type du scan : lu, vide ou refusé hors liste ; une correction du numéro ne le perd pas ; seule la lecture automatique l'écrit ;
--   LC3 le même BL sur deux factures : les deux le disent ; une facture rejetée, un avoir, un lien défait : plus rien ;
--   LC4 le point s'acquitte avec une explication, obligatoire (fonction et contrainte) ; les autres points comme avant ;
--   LC5 un geste sur un lien demande de refaire les contrôles ; LC6 cloisonnement et droits ; LC7 rejeu et retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
\ir ../scripts/246-revenir.sql   -- 246 lit les vues des bons : son retour arrière se joue avant (fiche d'un bon : test 246_fiche_bon.sql)
\ir ../scripts/242-revenir.sql   -- ce test vérifie le rapprochement d'avant 242 (bons en double : test 242_bons_en_double.sql)
create or replace function pg_temp.deja(p_f text) returns text language sql as $$
  select coalesce(string_agg(v.bon_numero || '>' || v.autre_facture_numero, ',' order by v.bon_numero), '-') from public.v_bons_deja_factures v where v.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.acq179(p_f text, p_controle text, p_raison text) returns jsonb language sql as $$
  select public.factures_acquitter_point(pg_temp.id(p_f), p_controle, 'alerte', '1 bon déjà sur une autre facture', null, p_raison) $$;
create or replace function pg_temp.demandes179(p_f text) returns int language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where facture_id = pg_temp.id(p_f) and raison = 'lien_bon' $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');

-- ------------------------------------------------------------------ LC1 : le suffixe
do $$
declare c record;
begin
  for c in select * from (values
      ('10000001-002', '10000001-2', true), ('10000001-002', '10000001-02', true), ('BL No 10000001-002', '10000001 - 2', true), ('BL N° 010000001-12', '10000001-012', true),
      ('10000001-002', '10000001002', true),                                                                            -- comme avant : les séparateurs ne comptent pas
      ('10000001-002', '10000001-001', false), ('10000001-002', '10000001', false), ('10000001-1', '10000001', false), ('10000001-002', '10000002-002', false),
      ('2026-12', '2026-012', false)) x(a, b, egal) loop                                                              -- base trop courte : rien n'est complété
    perform pg_temp.egal(public.cle_bl_comparee(c.a) = public.cle_bl_comparee(c.b), c.egal, 'LC1 : ' || c.a || ' et ' || c.b);
  end loop;
  perform pg_temp.egal((select count(*)::int from unnest(array['BL-000101', 'BL / 12-3', 'AB 12', '', 'BL', null, '7', 'A-7', '12345678-002']) x where public.cle_bl_comparee(x) is distinct from public.cle_bl(x)), 0,
    'LC1 : la clé de 139 partout ailleurs');
  perform pg_temp.fa('S1', pg_temp.bons('10000001-002', '10000001-001', '10000003-002'));
  perform pg_temp.bl('s2', '10000001-2');
  perform pg_temp.bl('nu', '10000003');
  perform pg_temp.egal(pg_temp.bon('S1', '10000001-002'), 'propose:-:s2', 'LC1 : -2 proposé pour -002');
  perform pg_temp.egal(pg_temp.bon('S1', '10000001-001'), 'cite_sans_recu:pas_encore_recu:-', 'LC1 : -001 attend toujours');
  perform pg_temp.egal(pg_temp.bon('S1', '10000003-002'), 'cite_sans_recu:pas_encore_recu:-', 'LC1 : sans suffixe, jamais rapproché tout seul');
  perform pg_temp.egal(pg_temp.refus157(format('select pg_temp.lier(%L, %L, %L)', 'S1', '10000001-001', 's2')), 'numero_different', 'LC1 : -2 refusé pour -001');
  perform pg_temp.lier('S1', '10000001-002', 's2');
  perform pg_temp.egal(pg_temp.bon('S1', '10000001-002'), 'lie:-:s2', 'LC1 : lié, le numéro n''est pas dit « changé »');
  perform pg_temp.bl('s2b', '10000001-002', 'Fournisseur 1', '7100001', '2032-03-01', 5);
  perform pg_temp.egal(pg_temp.seul('s2b'), 'recu_sans_cite:doublon_de_scan', 'LC1 : le même bon scanné deux fois, un suffixe écrit autrement');
end $$;

-- ------------------------------------------------------------------ LC2 : le type du scan
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bl_types where type_bon is not null), 0, 'LC2 : les scans déjà lus restent sans type');
  perform pg_temp.bl('r0', null);
  perform pg_temp.egal((select count(*)::int from public.v_bl_types where bl_recu_id = pg_temp.id('r0')), 0, 'LC2 : pas encore lu');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$ begin
  -- La requête du service (SQL_LECTURE_TYPE, lecture-bl.js), mot pour mot.
  execute $q$insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref, type_bon) values ($1, 'ia', 'lecture', $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11)$q$
    using pg_temp.id('r0'), '10000009-1', null::text, null::text, null::date, 'lu', null::text, 1, 'exemple/modele', pg_temp.id('r0') || '/1', 'retour';
  perform pg_temp.egal(pg_temp.refus157(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, essai, modele, lecture_ref, type_bon) values (%L, ''ia'', ''lecture'', ''1000'', ''lu'', 2, ''exemple/modele'', ''x/2'', ''autre'')', pg_temp.id('r0'))),
    'sqlstate:23514', 'LC2 : un type hors liste est refusé');
end $$;
reset role;
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal((select type_bon from public.v_bl_types where bl_recu_id = pg_temp.id('r0')), 'retour', 'LC2 : le type lu');
  perform pg_temp.numero('r0', '10000009-001');
  perform pg_temp.egal((select type_bon from public.v_bl_types where bl_recu_id = pg_temp.id('r0')), 'retour', 'LC2 : le numéro corrigé, le type reste');
  perform pg_temp.egal(has_column_privilege('porte', 'public.achats_bl_lectures', 'type_bon', 'INSERT'), false, 'LC2 : la porte n''écrit pas le type');
end $$;

-- ------------------------------------------------------------------ LC3 : le même BL sur deux factures
do $$
declare v_avant int;
begin
  perform pg_temp.fa('D1', pg_temp.bons('20000001-002', '20000002-002'));
  perform pg_temp.fa('D2', pg_temp.bons('20000001-2'));
  perform pg_temp.fa('AV', pg_temp.bons('20000002-2'), '7100001', 'avoir');
  perform pg_temp.bl('d1', '20000001-002');
  perform pg_temp.bl('d2', '20000002-002');
  perform pg_temp.lier('D1', '20000001-002', 'd1');
  perform pg_temp.egal(pg_temp.deja('D1') || ' ' || pg_temp.deja('D2'), '- -', 'LC3 : une seule facture, rien');
  v_avant := pg_temp.demandes179('D1');
  perform pg_temp.lier('D2', '20000001-2', 'd1');
  perform pg_temp.egal(pg_temp.deja('D1') || ' ' || pg_temp.deja('D2'), '20000001-002>D2 20000001-2>D1', 'LC3 : les deux factures le disent');
  perform pg_temp.egal((select string_agg(v.bon_numero, ',' order by v.bon_numero) from public.v_bl_rapprochement v where v.alerte = 'deja_lie' and v.sens = 'lie' and v.facture_id in (pg_temp.id('D1'), pg_temp.id('D2'))),
    (select string_agg(v.bon_numero, ',' order by v.bon_numero) from public.v_bons_deja_factures v), 'LC3 : la même règle que l''étape « Bons de livraison »');
  perform pg_temp.egal(pg_temp.demandes179('D2') || '/' || (pg_temp.demandes179('D1') - v_avant), '1/1', 'LC5 : les contrôles des deux factures sont à refaire');
  perform pg_temp.lier('D1', '20000002-002', 'd2');
  perform pg_temp.lier('AV', '20000002-2', 'd2');
  perform pg_temp.egal(pg_temp.deja('D1') || ' ' || pg_temp.deja('AV'), '20000001-002>D2 -', 'LC3 : jamais un avoir');
  perform pg_temp.defaire('D2', '20000001-2', 'd1');
  perform pg_temp.egal(pg_temp.deja('D1'), '-', 'LC3 : le lien défait, l''alerte part');
  perform pg_temp.egal(pg_temp.demandes179('D2'), 2, 'LC5 : défaire aussi demande de refaire les contrôles');
  perform pg_temp.lier('D2', '20000001-2', 'd1');
  perform public.rejeter_facture(pg_temp.id('D2'), 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.deja('D1') || pg_temp.deja('D2'), '--', 'LC3 : l''autre facture rejetée, l''alerte part des deux côtés');
end $$;

-- ------------------------------------------------------------------ LC4 : l'explication obligatoire
do $$
declare v jsonb;
begin
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.acq179('D1', 'bons_deja_factures', null)$q$), 'raison_obligatoire', 'LC4 : sans explication, refusé');
  perform pg_temp.egal(pg_temp.refus157($q$select pg_temp.acq179('D1', 'bons_deja_factures', '')$q$), 'raison_obligatoire', 'LC4 : explication vide, refusé');
  v := pg_temp.acq179('D1', 'bons_deja_factures', 'Livraison facturée en deux fois');
  perform pg_temp.egal((select raison from public.v_factures_points_acquittes where facture_id = pg_temp.id('D1') and controle = 'bons_deja_factures'), 'Livraison facturée en deux fois', 'LC4 : acquitté, l''explication est gardée');
  perform public.factures_annuler_acquittement(pg_temp.id('D1'), 'bons_deja_factures');
  perform pg_temp.egal((select count(*)::int from public.v_factures_points_acquittes where facture_id = pg_temp.id('D1')), 0, 'LC4 : annulé');
  v := pg_temp.acq179('D1', 'totaux', null);
  perform pg_temp.egal(v ->> 'deja_acquitte', 'false', 'LC4 : les autres points restent sans explication obligatoire');
end $$;
do $$ begin   -- la contrainte, même si la fonction était contournée
  perform set_config('app.points_acquittes_fonction', '1', false);
  perform pg_temp.egal(pg_temp.refus157(format('insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat) values (%L, ''bons_deja_factures'', ''acquitter'', ''alerte'', ''x'')', pg_temp.id('D1'))),
    'sqlstate:23514', 'LC4 : la contrainte refuse aussi');
  perform set_config('app.points_acquittes_fonction', '', false);
end $$;

-- ------------------------------------------------------------------ LC6 : cloisonnement et droits
do $$ begin
  perform pg_temp.fa('E1', pg_temp.bons('30000001-002')); perform pg_temp.fa('E2', pg_temp.bons('30000001-002')); perform pg_temp.bl('e1', '30000001-002');
  perform pg_temp.lier('E1', '30000001-002', 'e1'); perform pg_temp.lier('E2', '30000001-002', 'e1');
  perform pg_temp.egal((select count(*)::int from public.v_bons_deja_factures), 2, 'LC6 : deux lignes chez A');
end $$;
reset role;
select pg_temp.devant('espace-b');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bons_deja_factures) + (select count(*)::int from public.v_bl_types), 0, 'LC6 : rien chez B');
end $$;
reset role;
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_bons_deja_factures', 'SELECT') or has_table_privilege(r, 'public.v_bl_types', 'SELECT'), false, 'LC6 : aucun droit pour ' || r);
  end loop;
end $$;

-- ------------------------------------------------------------------ LC7 : rejeu, retour arrière, réinstallation
-- 222 redéfinit v_bons_facture et v_bl_facture : elle est retirée avant la photo, comme avant tout rejeu de 157 ou 179.
\ir ../scripts/235-revenir.sql   -- 235 lit le rapprochement : son retour arrière se joue avant
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/222-revenir.sql   -- 222 lit les vues de 157 et 179 : son retour arrière se joue avant le leur
create or replace function pg_temp.photo179() returns text language sql as $$
  select md5(string_agg(x, '|' order by x)) from (
    select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') as x from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('cle_bl', 'cle_bl_comparee', 'valider_lien_bl', 'liste_bl_types', 'liste_controles_demandes', 'factures_acquitter_point', 'factures_annuler_acquittement')
    union all select c.relname || pg_get_viewdef(c.oid) || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture', 'v_bl_types', 'v_bons_deja_factures')
    union all select g.tgrelid::regclass::text || pg_get_triggerdef(g.oid) from pg_trigger g where not g.tgisinternal and g.tgrelid = 'public.achats_bl_liens'::regclass
    union all select k.conname || pg_get_constraintdef(k.oid) || k.convalidated from pg_constraint k where k.connamespace = 'public'::regnamespace and k.contype = 'c') x $$;
create temp table photo_179 as select pg_temp.photo179() as avant;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/138_factures_controles.sql
\ir ../migrations/139_bl_lectures.sql
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/157_bl_liens.sql
\ir ../migrations/179_bons_deja_factures.sql
\ir ../migrations/179_bons_deja_factures.sql
do $$ begin perform pg_temp.egal(pg_temp.photo179(), (select avant from photo_179), 'LC7 : 138, 139, 142 et 157 rejouées puis 179 : rien n''a changé'); end $$;
\ir ../scripts/179-revenir.sql
\ir ../scripts/179-revenir.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_bons_deja_factures') is null and to_regclass('public.v_bl_types') is null and to_regprocedure('public.cle_bl_comparee(text)') is null, true, 'LC7 : retour arrière');
  perform pg_temp.egal(pg_temp.bon('S1', '10000001-002'), 'lie:-:s2', 'LC7 : le lien fait grâce au suffixe reste');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures where type_bon = 'retour'), 1, 'LC7 : le type lu reste rangé');
end $$;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/179_bons_deja_factures.sql
do $$ begin perform pg_temp.egal(pg_temp.photo179(), (select avant from photo_179), 'LC7 : réinstallée'); end $$;
