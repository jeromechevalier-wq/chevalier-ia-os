-- 157 : LES LIENS ENTRE LES BL SCANNÉS ET LES FACTURES (migration 157, rapprochement des BL, PR B). Données INVENTÉES seulement (« Fournisseur 1 », factures à 100 €, exemple.test).
-- Chaque message commence par le critère du brief : LB1 à LB18 et LB20 (LB13, LB14 et LB16 ont aussi leur part côté serveur : tests/bl-liens-porte.test.js ; LB19, la vitesse :
-- scripts/157-volume.sql, à la main). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ Aides
create temp table p157 (nom text primary key, id uuid);
grant select, insert, update on p157 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p157 where nom = p $$;
create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
-- fa(nom, bons, siren, type, colle, date, numéro) : une facture « à valider » de 100 € lue par le robot, deux lignes de 50 €. p_bons : [{numero, premiere_ligne, derniere_ligne}] ;
-- p_colle faux : la lecture ne colle pas aux lignes.
create or replace function pg_temp.fa(p_nom text, p_bons jsonb, p_siren text default '7100001', p_type text default 'facture', p_colle boolean default true, p_date date default '2032-03-10',
                                      p_numero text default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur 1', coalesce(p_numero, p_nom), p_date, 100, 0, 100, p_type,
          jsonb_build_object('numero', coalesce(p_numero, p_nom), 'lignes_lues', case when p_colle then '[50, 50]'::jsonb else '[50, 49]'::jsonb end)
          || case when p_siren is null then '{}'::jsonb else jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren(p_siren))) end
          || case when p_bons is null then '{}'::jsonb else jsonb_build_object('bons', p_bons) end) returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, '[{"designation":"Sac A","quantite":5,"montant_ht":50},{"designation":"Sac B","quantite":5,"montant_ht":50}]', 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into p157 values (p_nom, v_f);
  return v_f;
end $$;
create or replace function pg_temp.bons(variadic p text[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('numero', x, 'premiere_ligne', least(o, 2), 'derniere_ligne', least(o, 2)) order by o) from unnest(p) with ordinality u(x, o)
$$;
-- bl(nom, numéro, fournisseur, début de SIREN, date, minutes) : un BL scanné, lu par l'IA ; reçu p_min minutes après les autres. Numéro vide et raison vide : pas encore lu.
create or replace function pg_temp.bl(p_nom text, p_numero text, p_four text default 'Fournisseur 1', p_siren text default '7100001', p_date date default '2032-03-01', p_min int default 0,
                                      p_raison text default null) returns uuid language plpgsql as $$
declare v_c uuid := gen_random_uuid(); v_p uuid := gen_random_uuid(); v_id uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  reset role;
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le)
    values ('courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p, p_nom || '.pdf', 'application/pdf', '2032-03-01 08:00+00'::timestamptz + make_interval(mins => p_min)) returning id into v_id;
  if p_numero is not null or p_raison is not null then
    perform set_config('app.utilisateur', 'robot:lecture', false);
    perform set_config('app.par_ou', 'robot:lecture', false);
    set role robot_lecture;
    insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref)
      values (v_id, 'ia', 'lecture', p_numero, case when p_numero is not null then p_four end, case when p_numero is not null and p_siren is not null then pg_temp.siren(p_siren) end,
              case when p_numero is not null then p_date end, case when p_numero is null then 'illisible' else 'lu' end, p_raison, 1, 'exemple/modele', v_id || '/1');
    reset role;
  end if;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into p157 values (p_nom, v_id);
  return v_id;
end $$;
-- Les cinq gestes, avec ce que l'écran a lu juste avant (ordre et numéro).
create or replace function pg_temp.vu(p_f text, p_bon text, p_bl text) returns bigint language sql as $$
  select l.ordre from public.achats_bl_liens l where l.facture_id = pg_temp.id(p_f) and l.bon_numero = p_bon and l.bl_recu_id = pg_temp.id(p_bl) order by l.ordre desc limit 1 $$;
create or replace function pg_temp.lier(p_f text, p_bon text, p_bl text, p_force boolean default false) returns jsonb language sql as $$
  select public.valider_lien_bl(pg_temp.id(p_f), p_bon, pg_temp.id(p_bl), pg_temp.vu(p_f, p_bon, p_bl), (select numero from public.v_bl_recus where bl_recu_id = pg_temp.id(p_bl)), p_force) $$;
create or replace function pg_temp.refuser(p_f text, p_bon text, p_bl text) returns jsonb language sql as $$ select public.refuser_lien_bl(pg_temp.id(p_f), p_bon, pg_temp.id(p_bl), pg_temp.vu(p_f, p_bon, p_bl)) $$;
create or replace function pg_temp.reprendre(p_f text, p_bon text, p_bl text) returns jsonb language sql as $$ select public.reprendre_lien_bl(pg_temp.id(p_f), p_bon, pg_temp.id(p_bl), pg_temp.vu(p_f, p_bon, p_bl)) $$;
create or replace function pg_temp.defaire(p_f text, p_bon text, p_bl text) returns jsonb language sql as $$ select public.defaire_lien_bl(pg_temp.id(p_f), p_bon, pg_temp.id(p_bl), pg_temp.vu(p_f, p_bon, p_bl)) $$;
create or replace function pg_temp.numero(p_bl text, p_numero text, p_four text default null, p_remettre boolean default false) returns jsonb language sql as $$
  select public.corriger_numero_bl(pg_temp.id(p_bl), p_numero, p_four, (select ordre_vu from public.v_bl_recus where bl_recu_id = pg_temp.id(p_bl)), p_remettre) $$;
-- Ce que dit la vue : « sens:raison:BL » d'un bon ; « sens:raison » d'un BL sans facture.
create or replace function pg_temp.bon(p_f text, p_bon text) returns text language sql as $$
  select string_agg(r.sens || ':' || coalesce(r.raison, '-') || ':' || coalesce((select nom from p157 where id = r.bl_recu_id), '-'), ' | ') from public.v_bl_rapprochement r
   where r.facture_id = pg_temp.id(p_f) and r.bon_numero = p_bon $$;
create or replace function pg_temp.seul(p_bl text) returns text language sql as $$
  select string_agg(r.sens || ':' || coalesce(r.raison, '-'), ' | ') from public.v_bl_rapprochement r where r.bl_recu_id = pg_temp.id(p_bl) and r.facture_id is null $$;
create or replace function pg_temp.alerte(p_f text, p_bon text) returns text language sql as $$
  select coalesce(r.alerte || ':' || r.alerte_niveau || ':' || r.alerte_texte, '-') from public.v_bl_rapprochement r where r.facture_id = pg_temp.id(p_f) and r.bon_numero = p_bon $$;
create or replace function pg_temp.compte(p_f text) returns text language sql as $$
  select v.cites || '/' || v.recus || '/' || v.a_valider || '/' || coalesce(v.pct::text, '-') || '/' || coalesce(v.raison, '-') || '/' || v.deja_ailleurs from public.v_bl_facture v where v.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.n() returns int language sql as $$ select count(*)::int from public.achats_bl_liens $$;
-- hors(requête) : une préparation jouée par le propriétaire, déclencheurs coupés (archiver une facture, ajouter un scan daté : aucune fonction ne le fait). Base jetable seulement.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
begin
  reset role;
  alter table public.factures_identite disable trigger user;
  alter table public.factures_scans disable trigger user;
  execute p_sql;
  alter table public.factures_scans enable trigger user;
  alter table public.factures_identite enable trigger user;
  set role porte;
end $$;
create or replace function pg_temp.refus157(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_d = pg_exception_detail;
  return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
end $$;
create or replace function pg_temp.siret157(p_debut text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop v := pg_temp.siren(p_debut) || '000' || lpad(i::text, 2, '0'); if public.luhn_valide(v) then return v; end if; end loop;
  raise exception 'pas de SIRET';
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : espace-a, un fournisseur (avec SIREN), le même nom sans ce SIREN plus bas
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
select count(*) from public.creer_fournisseur(pg_temp.siren('7100002'), 'Négoce Éxemple', null, null, null, null, 'alice@exemple.test');

-- LB1, LB1 bis, LB17 : les bons cités
do $$
declare v_f record; v_n int := 0;
begin
  perform pg_temp.fa('F1', pg_temp.bons('BL-000101'));
  perform pg_temp.fa('F2', pg_temp.bons('BL 102', 'BL 103'));
  perform pg_temp.fa('F3', null);
  perform pg_temp.fa('F4', pg_temp.bons('104', '104'));                               -- numéro répété
  perform pg_temp.fa('F5', pg_temp.bons('105'), '7100001', 'avoir');
  perform pg_temp.fa('F6', pg_temp.bons('106'), '7100001', 'facture', false);         -- la lecture ne colle pas
  perform pg_temp.fa('F7', pg_temp.bons('107'), null);                                -- fournisseur non lu
  perform pg_temp.fa('F8', pg_temp.bons('BL'));                                       -- un « numéro » sans clé
  perform pg_temp.fa('F9', pg_temp.bons('BL-109', '109'));                            -- deux numéros, même clé
  perform pg_temp.fa('F10', '[]'::jsonb);
  for v_f in select nom, id from p157 loop
    v_n := v_n + 1;
    perform pg_temp.egal((select string_agg(distinct b.bon_numero, '|' order by b.bon_numero) from public.v_bons_facture b where b.facture_id = v_f.id),
                         (select string_agg(distinct b.numero, '|' order by b.numero) from public.bons_de_facture(v_f.id) b), 'LB1 : mêmes bons, ' || v_f.nom);
  end loop;
  perform pg_temp.egal(v_n, 10, 'LB1 : dix factures');
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(pg_temp.id('F4'))), 2, 'LB1 : numéro répété, deux lignes dans la fonction');
  perform pg_temp.egal((select string_agg(b.rang || ':' || b.premiere_ligne || '-' || b.derniere_ligne, ',') from public.v_bons_facture b where b.facture_id = pg_temp.id('F4')), '1:1-2', 'LB1 : une seule ligne dans la vue, ses deux plages');
  perform pg_temp.egal(pg_temp.compte('F6'), '0/0/0/-/bons_non_surs/0', 'LB1 bis : la lecture ne colle pas');
  perform pg_temp.egal(pg_temp.compte('F3'), '0/0/0/-/aucun_bl_cite/0', 'LB1 bis : aucun bon');
  perform pg_temp.egal(pg_temp.compte('F10'), '0/0/0/-/aucun_bl_cite/0', 'LB1 bis : liste de bons vide');
  perform pg_temp.egal(pg_temp.bon('F8', 'BL'), 'cite_sans_recu:pas_encore_recu:-', 'LB1 : un bon sans clé reste, jamais proposé');
  perform pg_temp.egal((select b.fournisseur_id from public.v_bons_facture b where b.facture_id = pg_temp.id('F1')), public.fournisseur_facture_ia(pg_temp.id('F1')), 'LB1 : le fournisseur de la facture');
  -- LB1 : la date EN VIGUEUR (corrigée par une personne).
  perform public.corriger_champ(pg_temp.id('F2'), 'date_facture', '2032-03-05', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal((select max(b.date_facture) from public.v_bons_facture b where b.facture_id = pg_temp.id('F2')), '2032-03-05'::date, 'LB1 : la date corrigée');
end $$;
-- LB1 bis : le scan lu par v_bl_facture (vue factures) est celui de bons_de_facture, sur une facture DÉCIDÉE qui a reçu un scan plus récent (sans bons) après la décision.
do $$
declare v_f uuid;
begin
  v_f := pg_temp.fa('DEC', pg_temp.bons('190'), '7100001', 'facture', false);
  perform public.rejeter_facture(v_f, 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.hors(format('insert into public.factures_scans (facture_id, fournisseur, numero, extraction, source_nom, source_ref, copie_le) values (%L, ''Fournisseur 1'', ''DEC'', ''{"lignes_lues":[50,50],"bons":[]}'', ''lecture:courrier'', ''dec-157'', now() + interval ''1 hour'')', v_f));
  perform pg_temp.egal((select f.extraction -> 'bons' from public.factures f where f.id = v_f),
    (select s0.extraction -> 'bons' from public.factures_scans s0, lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = v_f order by d0.rang desc limit 1) d
      where s0.facture_id = v_f order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc limit 1), 'LB1 bis : même scan que bons_de_facture (100)');
  perform pg_temp.egal((select jsonb_array_length(f.extraction -> 'bons') from public.factures f where f.id = v_f), 1, 'LB1 bis : le scan d''avant la décision');
end $$;

-- LB2, LB3, LB4, LB8 : ce qui est proposé
do $$
begin
  perform pg_temp.bl('b101', '101');
  perform pg_temp.egal(pg_temp.bon('F1', 'BL-000101'), 'propose:-:b101', 'LB2 : même clé, même SIREN');
  perform pg_temp.egal(pg_temp.seul('b101'), null, 'LB2 : un BL proposé n''est pas dans « reçu sans cité »');
  perform pg_temp.bl('b102', '102', 'Fournisseur 1', '7100009');
  perform pg_temp.egal(pg_temp.bon('F2', 'BL 102') || ' / ' || pg_temp.seul('b102'), 'cite_sans_recu:fournisseur_different:b102 / recu_sans_cite:fournisseur_different', 'LB2 : SIREN différents, noms égaux : pas proposé');
  perform pg_temp.bl('b103', '103', ' FOURNISSEUR   1', null);
  perform pg_temp.egal(pg_temp.bon('F2', 'BL 103'), 'propose:-:b103', 'LB2 : un SIREN absent, noms égaux : proposé');
  -- LB3
  perform pg_temp.fa('G1', pg_temp.bons('201', '202'));
  perform pg_temp.bl('b201', '201', 'Autre maison', null);
  perform pg_temp.bl('b202', '202', null, null);
  perform pg_temp.egal(pg_temp.bon('G1', '201') || ' / ' || pg_temp.seul('b201'), 'cite_sans_recu:fournisseur_different:b201 / recu_sans_cite:fournisseur_different', 'LB3 : fournisseur différent');
  perform pg_temp.egal(pg_temp.bon('G1', '202') || ' / ' || pg_temp.seul('b202'), 'cite_sans_recu:fournisseur_non_lu:b202 / recu_sans_cite:fournisseur_non_lu', 'LB3 : fournisseur non lu sur le BL');
  perform pg_temp.bl('b107', '107');
  perform pg_temp.egal(pg_temp.bon('F7', '107') || ' / ' || pg_temp.seul('b107'), 'cite_sans_recu:fournisseur_non_lu:b107 / recu_sans_cite:fournisseur_non_lu', 'LB3 : facture sans fournisseur');
  perform pg_temp.fa('G2', pg_temp.bons('203', '204'));
  perform pg_temp.bl('b203', '203', 'Fournisseur 1', '7100001', '2032-03-11');
  perform pg_temp.bl('b204', '204', 'Fournisseur 1', '7100001', null);
  perform pg_temp.egal(pg_temp.bon('G2', '203') || ' / ' || pg_temp.seul('b203'), 'cite_sans_recu:bl_posterieur:b203 / recu_sans_cite:bl_posterieur', 'LB3 : BL daté après la facture');
  perform pg_temp.egal(pg_temp.bon('G2', '204'), 'propose:-:b204', 'LB3 : date absente : proposé');
  perform pg_temp.egal((select r.raison_texte from public.v_bl_rapprochement r where r.bl_recu_id = pg_temp.id('b203') and r.facture_id is null), public.bl_raison_texte('bl_posterieur'), 'LB3 : la phrase');
  -- LB4
  perform pg_temp.bl('bx1', null, p_raison => 'document_illisible');
  perform pg_temp.bl('bx2', null);
  perform pg_temp.bl('bx3', '999');
  perform pg_temp.egal(pg_temp.seul('bx1'), 'recu_sans_cite:document_illisible', 'LB4 : la raison de la lecture');
  perform pg_temp.egal(pg_temp.seul('bx2'), 'recu_sans_cite:lecture_en_cours', 'LB4 : pas encore lu');
  perform pg_temp.egal(pg_temp.seul('bx3'), 'recu_sans_cite:-', 'LB4 : lu, cité par aucune facture');
  perform pg_temp.egal((select count(distinct r.bl_recu_id)::int from public.v_bl_rapprochement r where r.sens <> 'cite_sans_recu'), (select count(*)::int from public.achats_bl_recus), 'LB4 : un BL n''est jamais absent');
  -- F9 : deux numéros de même clé : proposé au premier seulement
  perform pg_temp.bl('b109', '0109');
  perform pg_temp.egal(pg_temp.bon('F9', 'BL-109') || ' / ' || pg_temp.bon('F9', '109'), 'propose:-:b109 / cite_sans_recu:pas_encore_recu:-', 'LB2 : deux numéros de même clé');
  -- LB8
  perform pg_temp.fa('H1', pg_temp.bons('301'));
  perform pg_temp.bl('b301b', 'BL 301', p_min => 5);
  perform pg_temp.bl('b301a', '301');
  perform pg_temp.egal(pg_temp.bon('H1', '301') || ' / ' || pg_temp.seul('b301b'), 'propose:-:b301a / recu_sans_cite:doublon_de_scan', 'LB8 : le premier reçu est proposé, l''autre est un doublon de scan');
  perform pg_temp.lier('H1', '301', 'b301a');
  perform pg_temp.egal(pg_temp.bon('H1', '301') || ' / ' || pg_temp.seul('b301b'), 'lie:-:b301a / recu_sans_cite:doublon_de_scan', 'LB8 : après la validation aussi');
end $$;
-- LB4 : test, refusée, archivée : absentes des vues.
do $$
declare v_n int;
begin
  perform pg_temp.fa('T1', pg_temp.bons('401')); perform pg_temp.fa('T2', pg_temp.bons('402')); perform pg_temp.fa('T3', pg_temp.bons('403'));
  perform public.marquer_test_facture(pg_temp.id('T1'), true, 'alice@exemple.test');
  perform public.rejeter_facture(pg_temp.id('T2'), 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.hors(format('update public.factures_identite set archive_le = now(), archive_par = ''alice@exemple.test'' where id = %L', pg_temp.id('T3')));
  perform pg_temp.egal((select count(*)::int from public.v_bons_facture where facture_id in (pg_temp.id('T1'), pg_temp.id('T2'), pg_temp.id('T3')))
    + (select count(*)::int from public.v_bl_facture where facture_id in (pg_temp.id('T1'), pg_temp.id('T2'), pg_temp.id('T3')))
    + (select count(*)::int from public.v_bl_rapprochement where facture_id in (pg_temp.id('T1'), pg_temp.id('T2'), pg_temp.id('T3'))), 0, 'LB4 : test, refusée et archivée absentes');
  perform pg_temp.bl('b402', '402'); perform pg_temp.bl('b403', '403'); perform pg_temp.bl('b401', '401');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('T2', '402', 'b402')$q$, 'facture_refusee');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('T3', '403', 'b403')$q$, 'facture_archivee');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('T1', '401', 'b401')$q$, 'bon_inconnu');
end $$;

-- LB5, LB6, LB9, LB11 : les gestes
do $$
declare r jsonb; v_n int; v_o bigint;
begin
  v_n := pg_temp.n();
  -- a_change : un ordre ou un numéro qui n'est plus le bon ; rien n'est écrit.
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''BL-000101'', %L, 99999, ''101'', false)', pg_temp.id('F1'), pg_temp.id('b101')), 'a_change');
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''BL-000101'', %L, null, ''BL 101'', false)', pg_temp.id('F1'), pg_temp.id('b101')), 'a_change');
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''101'', %L, null, ''101'', false)', pg_temp.id('F1'), pg_temp.id('b101')), 'bon_inconnu');
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''101'', %L, null, ''101'', false)', gen_random_uuid(), pg_temp.id('b101')), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''BL-000101'', %L, null, ''101'', false)', pg_temp.id('F1'), gen_random_uuid()), 'bl_inconnu');
  perform pg_temp.egal(pg_temp.n(), v_n, 'LB5 : rien d''écrit par un refus');
  r := pg_temp.lier('F1', 'BL-000101', 'b101');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'sens') || ':' || (r ? 'avertissement')::text, 'ecrit:lie:false', 'LB5 : écrit, et rend l''état');
  v_o := (r ->> 'ordre')::bigint;
  -- Double clic : la MÊME demande (ordre_vu d'avant) : l'état courant, sans nouvelle ligne.
  r := public.valider_lien_bl(pg_temp.id('F1'), 'BL-000101', pg_temp.id('b101'), null, '101', false);
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'sens') || ':' || (r ->> 'ordre'), 'deja_fait:lie:' || v_o, 'LB5 : double clic');
  perform pg_temp.egal(pg_temp.n(), v_n + 1, 'LB5 : une seule ligne');
  perform pg_temp.egal((select l.cle_facture_vue || ':' || l.cle_bl_vue || ':' || l.force || ':' || l.par_ou || ':' || l.cree_par from public.achats_bl_liens l where l.ordre = v_o), '101:101:false:ecran:alice@exemple.test', 'LB14 : clés, voie et personne notées');
  -- LB9
  perform pg_temp.doit_echouer(format('select public.defaire_lien_bl(%L, ''BL-000101'', %L, null)', pg_temp.id('F1'), pg_temp.id('b101')), 'a_change');
  r := pg_temp.defaire('F1', 'BL-000101', 'b101');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'sens'), 'ecrit:propose', 'LB9 : la paire redevient proposée');
  perform pg_temp.egal((select string_agg(l.geste, ',' order by l.ordre) from public.achats_bl_liens l where l.facture_id = pg_temp.id('F1')), 'valide,defait', 'LB9 : les deux gestes restent');
  perform pg_temp.egal(pg_temp.defaire('F1', 'BL-000101', 'b101') ->> 'resultat', 'deja_fait', 'LB9 : double clic');
  perform pg_temp.doit_echouer($q$select pg_temp.defaire('F2', 'BL 103', 'b103')$q$, 'pas_de_lien');
  -- LB11
  r := pg_temp.refuser('F1', 'BL-000101', 'b101');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'sens') || ':' || (r ->> 'raison'), 'ecrit:cite_sans_recu:pas_encore_recu', 'LB11 : refusé');
  perform pg_temp.egal(pg_temp.bon('F1', 'BL-000101') || ' / ' || pg_temp.seul('b101'), 'cite_sans_recu:pas_encore_recu:b101 / recu_sans_cite:-', 'LB11 : plus proposé, le BL refusé est nommé');
  perform pg_temp.egal((select v.geste_vu || ':' || (v.ordre_vu = pg_temp.vu('F1', 'BL-000101', 'b101')) from public.v_bl_rapprochement v where v.facture_id = pg_temp.id('F1')), 'refuse:true', 'LB11 : de quoi reprendre le refus');
  perform pg_temp.egal(pg_temp.refuser('F1', 'BL-000101', 'b101') ->> 'resultat', 'deja_fait', 'LB11 : double clic');
  perform pg_temp.egal(pg_temp.reprendre('F1', 'BL-000101', 'b101') ->> 'sens', 'propose', 'LB11 : repris, proposé de nouveau');
  perform pg_temp.doit_echouer($q$select pg_temp.reprendre('F2', 'BL 103', 'b103')$q$, 'pas_de_refus');
  perform pg_temp.doit_echouer($q$select pg_temp.refuser('F2', 'BL 102', 'b102')$q$, 'pas_de_proposition');
  -- LB6
  perform pg_temp.doit_echouer($q$select pg_temp.lier('F2', 'BL 102', 'b102')$q$, 'fournisseur_different');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('F2', 'BL 102', 'b102')$q$, 'MESSAGE:' || public.bl_raison_texte('fournisseur_different'));
  perform pg_temp.doit_echouer($q$select pg_temp.lier('G1', '202', 'b202')$q$, 'fournisseur_non_lu');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('G2', '203', 'b203')$q$, 'bl_posterieur');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('F2', 'BL 102', 'b103', true)$q$, 'numero_different');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('F2', 'BL 102', 'bx1', true)$q$, 'numero_different');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('F8', 'BL', 'bx1', true)$q$, 'numero_different');
  perform pg_temp.egal(pg_temp.lier('F2', 'BL 102', 'b102', true) ->> 'sens', 'lie', 'LB6 : force lève le fournisseur différent');
  perform pg_temp.egal(pg_temp.lier('G1', '202', 'b202', true) ->> 'sens', 'lie', 'LB6 : et le fournisseur non lu');
  perform pg_temp.egal(pg_temp.lier('G2', '203', 'b203', true) ->> 'sens', 'lie', 'LB6 : et la date');
  perform pg_temp.egal((select l.force from public.achats_bl_liens l where l.facture_id = pg_temp.id('G2')), true, 'LB6 : la trace dit que le lien a été forcé');
  perform pg_temp.lier('F2', 'BL 103', 'b103', true);
  perform pg_temp.egal((select l.force from public.achats_bl_liens l where l.bl_recu_id = pg_temp.id('b103')), false, 'LB6 : rien à lever : pas forcé');
end $$;

-- LB7, LB7 bis, LB7 ter : le même BL sur deux factures
do $$
declare r jsonb; v_n int; v_attendu text := 'deja_lie:orange:Ce bon de livraison est déjà sur la facture ';
begin
  perform pg_temp.fa('J1', pg_temp.bons('501', '502')); perform pg_temp.fa('J2', pg_temp.bons('501', '502')); perform pg_temp.fa('J3', pg_temp.bons('501'));
  perform pg_temp.bl('b501', '501'); perform pg_temp.bl('b502', '502'); perform pg_temp.bl('b501bis', '501', p_min => 9);
  perform pg_temp.egal(pg_temp.bon('J1', '501') || pg_temp.alerte('J1', '501') || pg_temp.alerte('J2', '501'), 'propose:-:b501--', 'LB7 : proposé aux deux, sans alerte tant que rien n''est lié');
  perform pg_temp.lier('J1', '501', 'b501');
  perform pg_temp.egal(pg_temp.alerte('J1', '501'), '-', 'LB7 : un seul lien, pas d''alerte');
  perform pg_temp.egal(pg_temp.bon('J2', '501') || ' ' || pg_temp.alerte('J2', '501'), 'propose:-:b501 ' || v_attendu || 'J1 : facturé deux fois ?', 'LB7 ter : l''alerte se lit AVANT le clic');
  perform pg_temp.egal(pg_temp.compte('J2'), '2/0/2/0.0/-/0', 'LB7 ter : proposé ne compte pas dans deja_ailleurs');
  r := pg_temp.lier('J2', '501', 'b501');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'avertissement') || ':' || (r ->> 'alerte_niveau') || ':' || (r ->> 'alerte_texte'), 'ecrit:' || v_attendu || 'J1 : facturé deux fois ?', 'LB7 : écrit sans force, avec l''alerte');
  perform pg_temp.egal((r ->> 'autre_facture_id')::uuid = pg_temp.id('J1') and r ->> 'autre_facture_numero' = 'J1', true, 'LB7 : l''autre facture');
  perform pg_temp.egal((select l.autre_facture_vue from public.achats_bl_liens l where l.facture_id = pg_temp.id('J2')), pg_temp.id('J1'), 'LB7 : la trace de l''alerte');
  perform pg_temp.egal(pg_temp.alerte('J1', '501') || ' / ' || pg_temp.alerte('J2', '501'), v_attendu || 'J2 : facturé deux fois ? / ' || v_attendu || 'J1 : facturé deux fois ?', 'LB7 ter : sur les DEUX factures');
  perform pg_temp.egal(pg_temp.alerte('J3', '501'), v_attendu || 'J1 : facturé deux fois ?', 'LB7 ter : plusieurs autres : celle du lien le plus ancien');
  perform pg_temp.egal(pg_temp.compte('J1') || ' ' || pg_temp.compte('J2') || ' ' || pg_temp.compte('J3'), '2/1/1/50.0/-/1 2/1/1/50.0/-/1 1/0/1/0.0/-/0', 'LB7 ter : deja_ailleurs 1, 1, 0');
  perform pg_temp.lier('J1', '502', 'b502'); perform pg_temp.lier('J2', '502', 'b502');
  perform pg_temp.egal(pg_temp.compte('J1') || ' ' || pg_temp.compte('J2'), '2/2/0/100.0/-/2 2/2/0/100.0/-/2', 'LB7 ter : deja_ailleurs 2');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('J1', '501', 'b501bis')$q$, 'bon_deja_lie');
  perform pg_temp.doit_echouer($q$select pg_temp.lier('J1', '501', 'b501bis', true)$q$, 'bon_deja_lie');
  -- Sans numéro : « une autre facture » ; le numéro EN VIGUEUR (corrigé) sinon.
  perform pg_temp.egal(public.bl_alerte_texte('deja_lie', null), 'Ce bon de livraison est déjà sur une autre facture : facturé deux fois ?', 'LB7 : sans numéro');
  perform public.corriger_champ(pg_temp.id('J1'), 'numero', 'J1-CORRIGE', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.alerte('J2', '501'), v_attendu || 'J1-CORRIGE : facturé deux fois ?', 'LB7 : le numéro en vigueur');
  -- LB7 bis : l'autre facture rejetée, puis le rejet annulé : l'alerte part et revient, sans aucune écriture de lien.
  v_n := pg_temp.n();
  perform public.rejeter_facture(pg_temp.id('J1'), 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.alerte('J2', '501') || ' ' || pg_temp.compte('J2'), '- 2/2/0/100.0/-/0', 'LB7 bis : autre facture rejetée : aucune alerte');
  perform pg_temp.egal(public.bl_autre_facture(pg_temp.id('J2'), pg_temp.id('b501')), null::uuid, 'LB7 bis : la règle elle-même, hors de la vue');
  perform public.annuler_rejet_facture(pg_temp.id('J1'), 'Une phrase', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.compte('J2') || ' ' || pg_temp.n(), '2/2/0/100.0/-/2 ' || v_n, 'LB7 bis : le rejet annulé, l''alerte revient, rien d''écrit');
  perform public.marquer_test_facture(pg_temp.id('J1'), true, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.alerte('J2', '501'), '-', 'LB7 bis : autre facture de test');
  perform pg_temp.egal(public.bl_autre_facture(pg_temp.id('J2'), pg_temp.id('b501')), null::uuid, 'LB7 bis : la règle elle-même, hors de la vue');
  perform public.marquer_test_facture(pg_temp.id('J1'), false, 'alice@exemple.test');
  perform pg_temp.hors(format('update public.factures_identite set archive_le = now(), archive_par = ''alice@exemple.test'' where id = %L', pg_temp.id('J1')));
  perform pg_temp.egal(pg_temp.alerte('J2', '501'), '-', 'LB7 bis : autre facture archivée');
  perform pg_temp.egal(public.bl_autre_facture(pg_temp.id('J2'), pg_temp.id('b501')), null::uuid, 'LB7 bis : la règle elle-même, hors de la vue');
  perform pg_temp.hors(format('update public.factures_identite set archive_le = null, archive_par = null where id = %L', pg_temp.id('J1')));
  perform pg_temp.egal(pg_temp.compte('J2'), '2/2/0/100.0/-/2', 'LB7 bis : témoin, l''alerte est revenue');
  perform public.corriger_champ(pg_temp.id('J1'), 'type_document', 'avoir', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.compte('J1') || ' ' || pg_temp.compte('J2') || ' ' || pg_temp.alerte('J3', '501'), '2/2/0/100.0/-/0 2/2/0/100.0/-/0 ' || v_attendu || 'J2 : facturé deux fois ?', 'LB7 bis : un type corrigé en avoir : ni sur l''une ni sur l''autre');
  -- La réponse d'un lien posé sur un avoir : aucun avertissement.
  perform pg_temp.fa('J4', pg_temp.bons('501'), '7100001', 'avoir');
  r := pg_temp.lier('J4', '501', 'b501');
  perform pg_temp.egal((r ->> 'sens') || ':' || (r ? 'avertissement') || ':' || (r ? 'alerte_texte'), 'lie:false:false', 'LB7 bis : lié à un avoir, la réponse n''a pas d''alerte');
end $$;

-- LB10, LB12 : le numéro change
do $$
declare r jsonb; v record; v_n int;
begin
  perform pg_temp.fa('K1', pg_temp.bons('601', '602')); perform pg_temp.bl('b601', 'BL 601'); perform pg_temp.bl('b602', '602');
  perform pg_temp.lier('K1', '601', 'b601'); perform pg_temp.lier('K1', '602', 'b602');
  -- LB12
  r := pg_temp.numero('b601', '777');
  select * into v from public.v_bl_recus where bl_recu_id = pg_temp.id('b601');
  perform pg_temp.egal((r ->> 'resultat') || ':' || ((r ->> 'ordre')::bigint = v.ordre_vu), 'ecrit:true', 'LB12 : écrit, avec le nouvel ordre');
  perform pg_temp.egal(v.numero || '|' || v.fournisseur || '|' || v.siren || '|' || v.date_bon || '|' || v.numero_lu_ia || '|' || v.numero_origine, '777|Fournisseur 1|' || pg_temp.siren('7100001') || '|2032-03-01|BL 601|personne', 'LB12 : le reste est gardé, la lecture de l''IA visible');
  select count(*)::int into v_n from public.achats_bl_lectures;
  perform pg_temp.egal(public.corriger_numero_bl(pg_temp.id('b601'), '777', null, 1, false) ->> 'resultat', 'deja_fait', 'LB12 : double clic');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures), v_n, 'LB12 : rien de plus');
  perform pg_temp.doit_echouer(format('select public.corriger_numero_bl(%L, ''778'', null, 1, false)', pg_temp.id('b601')), 'a_change');
  perform pg_temp.doit_echouer(format('select public.corriger_numero_bl(%L, ''778'', null, null, false)', gen_random_uuid()), 'bl_inconnu');
  perform pg_temp.doit_echouer($q$select pg_temp.numero('b601', 'BL')$q$, 'numero_invalide');
  perform pg_temp.doit_echouer(format('select pg_temp.numero(''b601'', %L)', repeat('1', 81)), 'numero_invalide');
  perform pg_temp.doit_echouer(format('select pg_temp.numero(''b601'', ''778'', %L)', repeat('n', 161)), 'fournisseur_invalide');
  perform pg_temp.doit_echouer($q$select pg_temp.numero('bx1', null, 'Fournisseur 1')$q$, 'numero_invalide');
  -- LB10
  perform pg_temp.egal(pg_temp.bon('K1', '601'), 'lie:numero_change:b601', 'LB10 : le lien reste, « numéro changé »');
  perform pg_temp.numero('b601', '777', 'Négoce Éxemple');
  select * into v from public.v_bl_recus where bl_recu_id = pg_temp.id('b601');
  perform pg_temp.egal(v.fournisseur || '|' || coalesce(v.siren, '-') || '|' || v.date_bon, 'Négoce Éxemple|-|2032-03-01', 'LB12 : un nom corrigé vide le SIREN');
  r := pg_temp.numero('b601', null, null, true);
  select * into v from public.v_bl_recus where bl_recu_id = pg_temp.id('b601');
  perform pg_temp.egal((r ->> 'resultat') || '|' || v.numero || '|' || v.fournisseur || '|' || v.siren || '|' || v.numero_origine, 'ecrit|BL 601|Fournisseur 1|' || pg_temp.siren('7100001') || '|ia', 'LB12 : « remettre » rend la lecture de l''IA');
  perform pg_temp.egal(pg_temp.numero('b601', null, null, true) ->> 'resultat', 'deja_fait', 'LB12 : remettre deux fois');
  perform pg_temp.doit_echouer($q$select pg_temp.numero('b602', null, null, true)$q$, 'rien_a_remettre');
  perform pg_temp.egal(pg_temp.bon('K1', '601'), 'lie:-:b601', 'LB10 : le numéro remis, plus rien à revoir');
  -- Une saisie sur un BL jamais lu, et un BL illisible.
  perform pg_temp.egal(pg_temp.numero('bx2', 'BL 888', 'Fournisseur 1') ->> 'resultat', 'ecrit', 'LB12 : un BL pas encore lu se saisit');
  -- LB10 : le bon disparaît (une nouvelle lecture de la facture n'en cite plus qu'un).
  perform pg_temp.hors(format('insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, extraction, fournisseur_siren, numero_normalise, source_nom, source_ref) select facture_id, fournisseur, numero, date_facture, jsonb_set(extraction, ''{bons}'', ''[{"numero":"601","premiere_ligne":1,"derniere_ligne":2}]''), fournisseur_siren, numero_normalise, ''lecture:courrier'', ''k1-157'' from public.factures_scans where facture_id = %L', pg_temp.id('K1')));
  perform pg_temp.egal(pg_temp.bon('K1', '602'), 'lie:numero_change:b602', 'LB10 : bon disparu, le lien reste');
  perform pg_temp.egal(pg_temp.compte('K1'), '1/1/0/100.0/-/0', 'LB10 : un bon disparu ne compte plus');
  perform pg_temp.egal(pg_temp.seul('b602'), null, 'LB10 : son BL est toujours lié');
  perform pg_temp.egal(pg_temp.defaire('K1', '602', 'b602') ->> 'resultat', 'ecrit', 'LB10 : et il se défait');
  perform pg_temp.egal(coalesce(pg_temp.bon('K1', '602'), 'rien') || ' / ' || pg_temp.seul('b602'), 'rien / recu_sans_cite:-', 'LB10 : défait');
end $$;

-- LB17 : cinq factures à la main (cités / reçus / à valider / pct / raison / déjà ailleurs)
do $$ begin
  perform pg_temp.fa('L1', pg_temp.bons('701', '702')); perform pg_temp.bl('b701', '701');
  perform pg_temp.egal(pg_temp.compte('F2'), '2/2/0/100.0/-/0', 'LB17 : F2');
  perform pg_temp.egal(pg_temp.compte('F3'), '0/0/0/-/aucun_bl_cite/0', 'LB17 : F3');
  perform pg_temp.egal(pg_temp.compte('G1'), '2/1/0/50.0/-/0', 'LB17 : G1');
  perform pg_temp.egal(pg_temp.compte('L1'), '2/0/1/0.0/-/0', 'LB17 : L1');
  perform pg_temp.egal(pg_temp.compte('F4'), '1/0/0/0.0/-/0', 'LB17 : F4 (numéro répété : un bon)');
  perform pg_temp.egal((select raison_texte from public.v_bl_facture where facture_id = pg_temp.id('F3')), public.bl_raison_texte('aucun_bl_cite'), 'LB17 : la phrase');
end $$;

-- LB13 : qui peut écrire
do $$
declare t text; f text;
begin
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste) values (%L, ''701'', %L, ''valide'')', pg_temp.id('L1'), pg_temp.id('b701')), 'bl_voie_refusee');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat) values (%L, ''personne'', ''saisie'', ''55'', ''lu'')', pg_temp.id('b701')), 'bl_voie_refusee');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat) values (%L, ''ia'', ''lecture'', ''55'', ''lu'')', pg_temp.id('b701')), 'bl_voie_refusee');
  -- Les fonctions vident leur marque : une écriture directe de la même transaction reste refusée.
  perform pg_temp.lier('L1', '701', 'b701');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste) values (%L, ''701'', %L, ''refuse'')', pg_temp.id('L1'), pg_temp.id('b701')), 'bl_voie_refusee');
  perform pg_temp.doit_echouer('update public.achats_bl_liens set geste = ''refuse''', null);
  perform pg_temp.doit_echouer('delete from public.achats_bl_liens', null);
  foreach t in array array['', 'n8n', 'robot:lecture', 'robot:routine'] loop
    perform set_config('app.par_ou', t, false);
    foreach f in array array['defaire', 'refuser', 'reprendre', 'lier'] loop
      perform pg_temp.egal(pg_temp.refus157(format('select pg_temp.%I(''L1'', ''701'', ''b701'')', f)), 'voie_refusee', 'LB13 : ' || f || ' par « ' || t || ' »');
    end loop;
    perform pg_temp.egal(pg_temp.refus157('select pg_temp.numero(''b701'', ''55'')'), 'voie_refusee', 'LB13 : numero par « ' || t || ' »');
  end loop;
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'robot', false);
  perform pg_temp.egal(pg_temp.refus157('select pg_temp.defaire(''L1'', ''701'', ''b701'')') || pg_temp.refus157('select pg_temp.numero(''b701'', ''55'')'), 'personne_obligatoirepersonne_obligatoire', 'LB13 : sans personne');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare v_r text; v_o text;
begin
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_o in array array['achats_bl_liens', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture'] loop
      perform pg_temp.egal(has_table_privilege(v_r, 'public.' || v_o, 'SELECT') or has_any_column_privilege(v_r, 'public.' || v_o, 'INSERT'), false, 'LB13 : ' || v_r || ' n''a aucun droit sur ' || v_o);
    end loop;
    perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl',
      'bl_lien_ecrire', 'bl_lien_geste') and has_function_privilege(v_r, p.oid, 'EXECUTE')), 0, 'LB13 : ' || v_r || ' n''appelle aucune des fonctions');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and (p.proname like 'bl\_%' or p.proname like '%\_lien\_bl' or p.proname in ('corriger_numero_bl', 'achats_bl_liens_garde'))), 0, 'LB13 : aucun « security definer »');
  perform pg_temp.egal(has_table_privilege('porte', 'public.achats_bl_liens', 'UPDATE') or has_table_privilege('porte', 'public.achats_bl_liens', 'DELETE'), false, 'LB13 : porte ne modifie ni ne supprime');
end $$;

-- LB14 : « par où » et la personne, pour l'écran, Claude et ChatGPT
set role porte;
do $$
declare v_v text;
begin
  foreach v_v in array array['assistant:claude', 'assistant:chatgpt', 'ecran'] loop
    perform set_config('app.par_ou', v_v, false);
    perform pg_temp.defaire('L1', '701', 'b701');
    perform pg_temp.lier('L1', '701', 'b701');
    perform pg_temp.numero('b701', '701 ' || case v_v when 'ecran' then 'A' when 'assistant:claude' then 'B' else 'C' end);
    perform pg_temp.numero('b701', null, null, true);
    perform pg_temp.egal((select string_agg(distinct x.par_ou || ':' || x.cree_par, ',') from ((select l.par_ou, l.cree_par, l.ordre from public.achats_bl_liens l order by l.ordre desc limit 2)
      union all (select l.par_ou, l.cree_par, l.ordre from public.achats_bl_lectures l order by l.ordre desc limit 2)) x), v_v || ':alice@exemple.test', 'LB14 : ' || v_v);
  end loop;
end $$;

-- LB15 : un autre espace ne voit ni ne lie rien
select pg_temp.devant('espace-b');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bons_facture) + (select count(*)::int from public.v_bl_rapprochement) + (select count(*)::int from public.v_bl_facture) + pg_temp.n(), 0, 'LB15 : B ne voit rien de A');
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''701'', %L, null, ''701'', false)', pg_temp.id('L1'), pg_temp.id('b701')), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.defaire_lien_bl(%L, ''701'', %L, null)', pg_temp.id('L1'), pg_temp.id('b701')), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.corriger_numero_bl(%L, ''55'', null, null, false)', pg_temp.id('b701')), 'bl_inconnu');
  -- Une facture de B, un BL de A.
  perform pg_temp.fa('Z1', pg_temp.bons('701'));
  perform pg_temp.doit_echouer(format('select public.valider_lien_bl(%L, ''701'', %L, null, ''701'', false)', pg_temp.id('Z1'), pg_temp.id('b701')), 'bl_inconnu');
end $$;

-- LB18 : ce que 157 ne change pas. Une facture qui porte l'alerte s'accepte comme avant (le motif écrit vient avec l'écran) ; la case BL reste éteinte.
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid;
begin
  perform pg_temp.egal(public.module_bl_actif(), false, 'LB18 : la case BL reste éteinte');
  perform pg_temp.egal((select v.deja_ailleurs from public.v_bl_facture v where v.facture_id = pg_temp.id('J2')), 0, 'LB18 : témoin (J1 est devenue un avoir)');
  perform public.corriger_champ(pg_temp.id('J1'), 'type_document', 'facture', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal((select v.deja_ailleurs from public.v_bl_facture v where v.facture_id = pg_temp.id('J2')), 2, 'LB18 : J2 porte l''alerte');
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(pg_temp.siret157('7100001'), null, 'Fournisseur 1', 'Agence 1', 'Ville', 'alice@exemple.test') a;
  perform public.decider_facture(pg_temp.id('J2'), 'accepter', v_ag, null, null, null, 'alice@exemple.test');
  perform pg_temp.egal(public.statut_de_facture(pg_temp.id('J2'))::text || ':' || pg_temp.compte('J2'), 'acceptee:2/2/0/100.0/-/2', 'LB18 : acceptée sans motif, comme avant');
end $$;
reset role;

-- LB20 (et LB18) : 157 rejouée deux fois ne change rien ; retour arrière puis 157 : les liens reviennent ; aucune fonction ni vue voisine touchée.
create or replace function pg_temp.photo157() returns text language sql as $$
  select md5(string_agg(t, '|' order by t)) from (
    select p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(p.proacl::text, '') as t from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    union all select c.relname || coalesce(c.relacl::text, '') || case when c.relkind = 'v' then md5(pg_get_viewdef(c.oid)) else '' end from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'i')
    union all select a.attrelid::regclass::text || a.attname || a.attacl::text from pg_attribute a where a.attrelid = 'public.achats_bl_lectures'::regclass and a.attacl is not null
    union all select k.conrelid::regclass::text || k.conname || pg_get_constraintdef(k.oid) from pg_constraint k where k.connamespace = 'public'::regnamespace) x
$$;
create or replace function pg_temp.voisines157() returns text language sql as $$
  select md5(string_agg(pg_get_functiondef(p.oid), '|' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('affecter_facture', 'bons_de_facture', 'bons_de_extraction', 'valider_cases_ia', 'decider_facture', 'bl_raison_texte', 'cle_bl', 'module_bl_actif', 'statut_de_facture', 'fournisseur_facture_ia')
$$;
create temp table photo_157 as select pg_temp.photo157() as avant, pg_temp.voisines157() as voisines, (select md5(string_agg(to_jsonb(l)::text, '|' order by l.ordre)) from public.achats_bl_liens l) as liens;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/157_bl_liens.sql
\ir ../migrations/157_bl_liens.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.photo157(), (select avant from photo_157), 'LB20 : rejouée deux fois, aucune différence');
end $$;
select pg_temp.entrer(null, 'migration');
\ir ../scripts/157-revenir.sql
\ir ../scripts/157-revenir.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.valider_lien_bl(uuid, text, uuid, bigint, text, boolean)') is null and to_regclass('public.v_bl_facture') is null, true, 'LB16 : après le retour arrière, « pas encore installé »');
  perform pg_temp.egal(has_any_column_privilege('porte', 'public.achats_bl_lectures', 'INSERT') or has_table_privilege('porte', 'public.achats_bl_liens', 'SELECT'), false, 'LB20 : porte n''écrit plus');
  perform pg_temp.egal((select md5(string_agg(to_jsonb(l)::text, '|' order by l.ordre)) from public.achats_bl_liens l), (select liens from photo_157), 'LB20 : les lignes restent');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'achats_bl_liens' and archive_le is null), 0, 'LB20 : registre archivé');
  perform pg_temp.egal(pg_temp.voisines157(), (select voisines from photo_157), 'LB18 : aucune fonction voisine changée par le retour arrière');
end $$;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/157_bl_liens.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.photo157(), (select avant from photo_157), 'LB20 : 157 rejouée après le retour : tout est revenu');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'achats_bl_liens' and archive_le is null), 1, 'LB20 : registre réactivé');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'achats_bl_liens' and archive_le is null), 1, 'LB20 : mode d''emploi réactivé');
end $$;
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.compte('J2') || ' ' || pg_temp.compte('L1'), '2/2/0/100.0/-/2 2/1/0/50.0/-/0', 'LB20 : les liens reviennent');
end $$;
reset role;
-- LB18 : 139 rejouée seule (piège du rejeu) reprend à porte l'ajout dans achats_bl_lectures ; 157 rejouée le redonne.
select pg_temp.entrer(null, 'migration');
\ir ../migrations/139_bl_lectures.sql
do $$ begin perform pg_temp.egal(has_column_privilege('porte', 'public.achats_bl_lectures', 'numero', 'INSERT'), false, 'LB20 : 139 seule'); end $$;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/157_bl_liens.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(has_column_privilege('porte', 'public.achats_bl_lectures', 'numero', 'INSERT'), true, 'LB20 : 139 puis 157');
  perform pg_temp.egal(pg_temp.voisines157(), (select voisines from photo_157), 'LB18 : aucune fonction voisine changée');
end $$;
