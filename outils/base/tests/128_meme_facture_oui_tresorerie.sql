-- 128 (A1b) : la Trésorerie après un « Oui, c'est la même facture » (critères A1b-11 et A1b-12 ; modèle : 83_tresorerie_pont.sql). Données INVENTÉES seulement.
-- A non payée : la routine du pont (inchangée) retire la ligne de A ; la ligne de M ne bouge pas (hors date lue). A déjà payée : la routine ne retire pas la ligne engagée, le contrôle la compte (e).
\ir aides.inc
-- 189 : espace éteint (une saisie qui compte ne reçoit pas encore le « Oui » : lot 2).
reset role;
\ir interrupteur-eteint.inc
-- Jour J = aujourd'hui et arrivées reculées de 11 minutes : jamais à cheval sur minuit (heure de Paris).
select pg_temp.loin_de_minuit();
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- routine(espace) : ce que fait la porte pour la routine du pont (personne et « par où » = robot:routine).
create or replace function pg_temp.routine(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.devant(p_espace, 'robot:routine', 'robot:routine');
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
-- facture(nom, numéro, TTC, type, échéance lue, date de la facture) : une facture d'Achats, écrite par le robot (comme la vraie arrivée), dans l'espace de la séance.
create or replace function pg_temp.facture(p_nom text, p_num text, p_ttc numeric, p_type text, p_echeance text default null, p_date date default date '2026-11-02') returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, p_date, p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001')))))
  returning id into v_f;
  -- M5 : le contrôle (a) ignore les factures arrivées depuis moins de 10 minutes : la facture « arrive » ici il y a 11 minutes (jamais de quoi changer de jour).
  reset role;
  alter table public.factures_identite disable trigger aa_socle_qui_et_quand;   -- ce déclencheur fige cree_le : on le coupe le temps de reculer l'heure d'arrivée
  update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id = v_f;
  alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- lecture_tardive(facture, échéance) : la lecture arrive APRÈS la ligne : un nouveau scan, que la vue factures affiche (le dernier tant que la facture n'est pas décidée).
create or replace function pg_temp.lecture_tardive(p_facture uuid, p_echeance text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fournisseur, numero, date_facture, montant_ttc, type_document, extraction)
  select 'relecture', 'relecture-' || gen_random_uuid()::text, p_facture, f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document,
         jsonb_strip_nulls(jsonb_build_object('numero', f.numero, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
    from public.factures f where f.id = p_facture;
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
-- Les gestes d'Achats (par l'administrateur des tests, en personne listée ou non : ils n'ont rien à voir avec la trésorerie).
create or replace function pg_temp.refuser(p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'refusee', motif_refus = 'Doublon (essai)', decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
-- accepter(facture) : la décision d'acceptation (agence créée pour l'essai), requise avant d'archiver une facture.
create or replace function pg_temp.accepter(p_facture uuid) returns void language plpgsql as $$
declare v_ag uuid; v_ent uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_ent from public.creer_agence_et_fournisseur(pg_temp.siren('7400001') || '00027', null, 'Fournisseur A', 'Agence Nord', 'Lyon', 'bob@exemple.test') a;
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.essai_robot(p_role text, p_sql text) returns text language plpgsql as $$
declare v_avant text := current_user; v_n bigint; v_detail text;
begin
  execute format('set role %I', p_role);
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    execute format('set role %I', v_avant);
    return 'erreur:' || sqlstate || ':' || coalesce(v_detail, '');
  end;
  execute format('set role %I', v_avant);
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- passe() : ce que fait la routine à chaque passage : ajouter, retirer, remettre, dater, page par page. Rend le nombre de gestes FAITS de chaque sorte.
create or replace function pg_temp.passe() returns jsonb language plpgsql as $$
declare r record; v_n jsonb := jsonb_build_object('ajouter', 0, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0);
begin
  for r in select cible_id from public.tresorerie_pont_a_ajouter(null, null, 500) loop
    if (public.tresorerie_pont_ajouter(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{ajouter}', to_jsonb((v_n ->> 'ajouter')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_retirer(null, null, 500) loop
    if (public.tresorerie_pont_retirer(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{retirer}', to_jsonb((v_n ->> 'retirer')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_remettre(null, null, 500) loop
    if (public.tresorerie_pont_remettre(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{remettre}', to_jsonb((v_n ->> 'remettre')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_dater(null, null, 500) loop
    if (public.tresorerie_pont_dater(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{dater}', to_jsonb((v_n ->> 'dater')::int + 1)); end if;
  end loop;
  return v_n;
end $$;
-- La ligne de trésorerie d'une facture, lue par alice (l'écran) : colonnes utiles.
create or replace function pg_temp.ligne(p_facture uuid) returns public.tresorerie_lignes language sql as $$ select l.* from public.tresorerie_lignes l where l.facture_id = p_facture $$;
create or replace function pg_temp.nb_histo(p_ligne uuid, p_action text) returns integer language sql as $$
  select count(*)::int from public.tresorerie_historique h where h.ligne_id = p_ligne and h.action = p_action $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

create or replace function pg_temp.saisie(p_four uuid, p_ttc numeric, p_date date, p_ht numeric default null) returns uuid language plpgsql as $$
declare v_role text := current_user; v_id uuid;
begin
  set role porte;   -- comme en production : la saisie passe par la porte
  begin v_id := (public.factures_saisir_main(p_four, p_ttc, p_date, null, p_ht) ->> 'facture_id')::uuid; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_id;
end $$;
create or replace function pg_temp.lire_scan(p_scan uuid, p_siren text, p_num text, p_ttc numeric, p_date date, p_ht numeric default null, p_type text default 'facture',
                                             p_echeance text default null, p_erreur text default null, p_essai integer default 1, p_lignes boolean default false) returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_par text := current_setting('app.par_ou', true); v_n uuid; v_f uuid;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'lecture:courrier', s.id || '/' || p_essai, s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur lu', p_num, p_date, p_ht, case when p_ht is not null then p_ttc - p_ht end, p_ttc, p_type,
         case when p_erreur is null then jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', p_siren))) end, p_erreur
    from public.factures_scans s where s.id = p_scan returning id, facture_id into v_n, v_f;
  if p_lignes then
    perform public.remplacer_lignes_facture(v_f, '[{"designation":"Ciment (inventé)","quantite":2,"unite":"sac","prix_unitaire_ht":50,"montant_ht":100},{"designation":"Sable (inventé)","quantite":1,"montant_ht":50}]'::jsonb, 'robot:lecture');
  end if;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
  perform set_config('app.par_ou', coalesce(v_par, ''), false);
  return v_n;
end $$;
create or replace function pg_temp.arrivee(p_siren_debut text, p_ttc numeric, p_date date, p_num text, p_type text default 'facture', p_echeance text default null, p_lire boolean default true)
returns table (facture_id uuid, scan_id uuid, lecture_id uuid) language plpgsql as $$
declare v_role text := current_user; v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid; v_l uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, public.factures_scans.facture_id into v_s, v_f;
  execute format('set role %I', v_role);
  if p_lire then v_l := pg_temp.lire_scan(v_s, pg_temp.siren(p_siren_debut), p_num, p_ttc, p_date, null, p_type, p_echeance); end if;
  return query select v_f, v_s, v_l;
end $$;
create or replace function pg_temp.oui(p_m uuid, p_a uuid) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r jsonb;
begin
  set role porte;
  begin v_r := public.factures_confirmer_meme(p_m, p_a); exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_r;
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
create or replace function pg_temp.nombre(p_sql text) returns integer language plpgsql as $$
declare v_role text := current_user; v_n integer;
begin
  set role porte;
  begin execute p_sql into v_n; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_n;
end $$;
-- La photo de la ligne de trésorerie d'une facture (sans la date lue, seule chose que la routine peut remplir).
create or replace function pg_temp.photo(p_facture uuid) returns jsonb language sql as $$
  select jsonb_build_object('ligne', to_jsonb(l) - 'modifie_le' - 'cree_le',
         'echeances', coalesce((select jsonb_agg(to_jsonb(e) - 'date_lue' - 'modifie_le' - 'cree_le' order by e.rang) from public.tresorerie_echeances e where e.ligne_id = l.id), '[]'::jsonb))
    from public.tresorerie_lignes l where l.facture_id = p_facture
$$;
grant execute on function pg_temp.photo(uuid), pg_temp.nombre(text) to public;
create temp table p128t (nom text primary key, v text);
grant select, insert, update on p128t to public;

-- Mise en place : un espace qui lit ses factures lui-même, une personne listée, jour J = aujourd'hui
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7121001');
grant select on ids_a to public;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
select public.regler_lecture_factures_moteur('notre_code', 'alice@exemple.test');
reset role;
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
select public.tresorerie_regler_depart(public.tresorerie_aujourdhui());
reset role;

-- Deux couples (M1, A1) et (M2, A2) ; la routine a passé : chacune des quatre factures a sa ligne.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_aj jsonb;
begin
  m := pg_temp.saisie(v_four, 1200, public.tresorerie_aujourdhui()); select * into a from pg_temp.arrivee('7121001', 1200, public.tresorerie_aujourdhui(), 'FA-T1');
  insert into p128t values ('M1', m::text), ('A1', a.facture_id::text), ('S1', a.scan_id::text);
  m := pg_temp.saisie(v_four, 1300, public.tresorerie_aujourdhui()); select * into a from pg_temp.arrivee('7121001', 1300, public.tresorerie_aujourdhui(), 'FA-T2');
  insert into p128t values ('M2', m::text), ('A2', a.facture_id::text), ('S2', a.scan_id::text);
  -- l'arrivée date de maintenant : le contrôle (a) la tolère 10 minutes ; on la recule comme le test 83
  reset role;
  alter table public.factures_identite disable trigger aa_socle_qui_et_quand;
  update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id in (select v::uuid from p128t);
  alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ declare v jsonb; begin v := pg_temp.passe(); perform pg_temp.egal((v ->> 'ajouter')::int >= 4, true, 'A1b-11 : la routine ajoute les lignes des quatre factures'); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare m1 uuid := (select v::uuid from p128t where nom = 'M1'); a1 uuid := (select v::uuid from p128t where nom = 'A1');
        m2 uuid := (select v::uuid from p128t where nom = 'M2'); a2 uuid := (select v::uuid from p128t where nom = 'A2'); e uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id in (m1, a1, m2, a2)), 4, 'A1b-11 : quatre lignes avant les « Oui »');
  -- A2 est PAYÉE avant le « Oui » (décision 23)
  select ec.id into e from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id where l.facture_id = a2 and ec.remplacee_le is null;
  perform public.tresorerie_regler(e);
  insert into p128t values ('PHOTO_M1', pg_temp.photo(m1)::text), ('PHOTO_M2', pg_temp.photo(m2)::text),
    ('REGLE_A2', (select regle_le::text from public.tresorerie_echeances where id = e));
end $$;
-- Les deux « Oui »
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.oui((select v::uuid from p128t where nom = 'M1'), (select v::uuid from p128t where nom = 'A1'));
  perform pg_temp.oui((select v::uuid from p128t where nom = 'M2'), (select v::uuid from p128t where nom = 'A2'));
end $$;
-- La routine passe (inchangée)
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v jsonb := pg_temp.passe();
begin
  perform pg_temp.egal((v ->> 'retirer')::int, 1, 'A1b-11 : la routine retire la ligne de A1 (non payée) et seulement celle-là ; la ligne payée de A2 reste');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare m1 uuid := (select v::uuid from p128t where nom = 'M1'); a1 uuid := (select v::uuid from p128t where nom = 'A1');
        m2 uuid := (select v::uuid from p128t where nom = 'M2'); a2 uuid := (select v::uuid from p128t where nom = 'A2');
begin
  perform pg_temp.egal((select archive_le is not null from public.tresorerie_lignes where facture_id = a1), true, 'A1b-11 : la ligne de A1 est retirée');
  perform pg_temp.egal(pg_temp.photo(m1)::text, (select v from p128t where nom = 'PHOTO_M1'), 'A1b-11 : la ligne de M1 (montant, parts, règlement, saisie) est inchangée');
  perform pg_temp.egal((select archive_le is null from public.tresorerie_lignes where facture_id = a2), true, 'A1b-12 : la ligne engagée de A2 n''est pas retirée');
  perform pg_temp.egal((select regle_le::text from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id where l.facture_id = a2 and ec.remplacee_le is null), (select v from p128t where nom = 'REGLE_A2'), 'A1b-12 : le paiement de A2 est intact');
  perform pg_temp.egal(pg_temp.photo(m2)::text, (select v from p128t where nom = 'PHOTO_M2'), 'A1b-12 : la ligne de M2 est inchangée');
end $$;
select pg_temp.routine('espace-a');
do $$
declare c jsonb := public.tresorerie_pont_controle();
begin
  perform pg_temp.egal((c ->> 'e')::int, 1, 'A1b-12 : le contrôle de nuit compte A2 « à voir par une personne » (e)');
  perform pg_temp.egal((c ->> 'c')::int, 0, 'A1b-11 : et rien en (c)');
end $$;
reset role;
