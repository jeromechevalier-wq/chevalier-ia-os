-- Aides des tests des bons de livraison (157, 178) : factures, BL scannés, gestes, et ce que disent les vues. À jouer après aides.inc. Données inventées seulement.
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
