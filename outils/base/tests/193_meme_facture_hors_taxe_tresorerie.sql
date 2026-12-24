-- 193 (R9b-B13) : la Trésorerie après un « Oui » sur « même hors taxe, TTC différents » puis « Prendre la valeur du PDF » (aides du test 128). Données INVENTÉES.
\ir aides.inc
reset role;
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
create temp table p193t (nom text primary key, v text);
grant select, insert, update on p193t to public;

-- Mise en place : un espace qui lit ses factures lui-même, une personne listée, jour J = aujourd'hui
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7193101');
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


-- Une ligne liée à une facture ne garde PAS de montant (contrainte de 082) : il est lu sur la facture, sauf montant écrit sur l'échéance (même règle que la vue de l'écran).
create or replace function pg_temp.montant_de(p uuid) returns numeric language sql as $$
  select sum(coalesce(ec.montant, l.montant_ttc, f.montant_ttc))
    from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id join public.factures f on f.id = l.facture_id
   where l.facture_id = p and ec.remplacee_le is null $$;
grant execute on function pg_temp.montant_de(uuid) to public;

-- La saisie (1 200 € TTC, 1 000 € HT) a sa ligne et elle est PAYÉE ; la facture reçue (1 100 € TTC, même hors taxe) arrive ; « Oui » ; le PDF lu ; « Prendre la valeur du PDF ».
-- Une seconde saisie, non payée, sert de témoin.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; n uuid; e uuid;
begin
  m := pg_temp.saisie(v_four, 1200, public.tresorerie_aujourdhui(), 1000);
  n := pg_temp.saisie(v_four, 2400, public.tresorerie_aujourdhui(), 2000);
  insert into p193t values ('M', m::text), ('N', n::text);
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare m uuid := (select v::uuid from p193t where nom = 'M'); e uuid;
begin
  select ec.id into e from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id where l.facture_id = m and ec.remplacee_le is null;
  perform public.tresorerie_regler(e);
  insert into p193t values ('AVANT', (select jsonb_build_object('lignes', count(*), 'montant', pg_temp.montant_de(m))::text from public.tresorerie_lignes l where l.facture_id = m)),
    ('REGLE', (select jsonb_build_object('le', regle_le, 'montant', montant)::text from public.tresorerie_echeances where id = e));
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_role text := current_user; a record; b record; v_scan uuid; k text;
begin
  select * into a from pg_temp.arrivee('7193101', 1100, public.tresorerie_aujourdhui(), 'FA-T1', 'facture', null, false);
  perform pg_temp.lire_scan(a.scan_id, pg_temp.siren('7193101'), 'FA-T1', 1100, public.tresorerie_aujourdhui(), 1000);
  select * into b from pg_temp.arrivee('7193101', 2300, public.tresorerie_aujourdhui(), 'FA-T2', 'facture', null, false);
  perform pg_temp.lire_scan(b.scan_id, pg_temp.siren('7193101'), 'FA-T2', 2300, public.tresorerie_aujourdhui(), 2000);
  insert into p193t values ('A', a.facture_id::text), ('B', b.facture_id::text);
  foreach k in array array['M:A:1100:1000:FA-T1', 'N:B:2300:2000:FA-T2'] loop
    perform pg_temp.oui((select v::uuid from p193t where nom = split_part(k, ':', 1)), (select v::uuid from p193t where nom = split_part(k, ':', 2)));
    select scan_id into v_scan from public.factures_meme_confirmes where manuelle_id = (select v::uuid from p193t where nom = split_part(k, ':', 1));
    perform pg_temp.lire_scan(v_scan, pg_temp.siren('7193101'), split_part(k, ':', 5), split_part(k, ':', 3)::numeric, public.tresorerie_aujourdhui(), split_part(k, ':', 4)::numeric);
    set role porte;
    perform public.factures_trancher_ecart_saisie((select v::uuid from p193t where nom = split_part(k, ':', 1)), 'montant_ttc', 'pdf');
    execute format('set role %I', v_role);
  end loop;
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); perform pg_temp.passe(); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare m uuid := (select v::uuid from p193t where nom = 'M'); n uuid := (select v::uuid from p193t where nom = 'N');
        apres jsonb; regle jsonb;
begin
  select jsonb_build_object('lignes', count(*), 'montant', pg_temp.montant_de(m)) into apres from public.tresorerie_lignes l where l.facture_id = m;
  select jsonb_build_object('le', ec.regle_le, 'montant', ec.montant) into regle from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id
   where l.facture_id = m and ec.remplacee_le is null;
  perform pg_temp.egal((select montant_ttc from public.factures where id = m), 1100::numeric, 'R9b-B13 : témoin, la facture a bien pris le TTC du PDF');
  perform pg_temp.egal((apres ->> 'lignes')::int, 1, 'R9b-B13 : une seule ligne de trésorerie pour la saisie payée');
  perform pg_temp.egal(regle, (select v::jsonb from p193t where nom = 'REGLE'), 'R9b-B13 : le règlement noté (date, montant écrit sur l''échéance) n''est pas réécrit');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = n), 1, 'R9b-B13 : une seule ligne pour la saisie non payée');
  -- CONSTAT, à trancher par le propriétaire (brief R9b § 5, preuve 2) : la ligne ne garde pas de montant, elle suit la facture. Après « Prendre la valeur du PDF »,
  -- une ligne DÉJÀ PAYÉE affiche 1 100 € au lieu de 1 200 € (date de règlement inchangée, aucune seconde ligne). Rien n'est changé ici.
  perform pg_temp.egal(((select v::jsonb from p193t where nom = 'AVANT') ->> 'montant')::numeric, 1200::numeric, 'R9b-B13 : montant de la ligne payée avant');
  perform pg_temp.egal((apres ->> 'montant')::numeric, 1100::numeric, 'R9b-B13 : constat : la ligne payée suit le TTC du PDF');
  perform pg_temp.egal(pg_temp.montant_de(n), 2300::numeric, 'R9b-B13 : la ligne non payée suit aussi le TTC du PDF');
end $$;
reset role;
