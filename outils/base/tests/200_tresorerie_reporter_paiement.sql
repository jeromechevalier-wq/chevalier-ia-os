-- 200 : « Reporter le paiement ici » (lot B du montant payé figé ; critères B1, B3 à B13, B15). Données INVENTÉES seulement. Aides reprises de 128_meme_facture_oui_tresorerie.sql.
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
create temp table p200t (nom text primary key, v text);
grant select, insert, update on p200t to public;

-- ------------------------------------------------------------------ Aides propres à 200
create temp table t200 (cle text primary key, id uuid);
grant select, insert, update on t200 to public;
create or replace function pg_temp.id(p_cle text) returns uuid language plpgsql as $$ declare v uuid; begin select id into strict v from t200 where cle = p_cle; return v; end $$;
-- La ligne de trésorerie d'une facture gardée en clé : « <cle> » = la facture ; la ligne est lue par la facture.
create or replace function pg_temp.lid(p_cle text) returns uuid language sql as $$ select l.id from public.tresorerie_lignes l where l.facture_id = pg_temp.id(p_cle) $$;
create or replace function pg_temp.ech(p_cle text, p_rang integer default null) returns public.tresorerie_echeances language sql as $$
  select e.* from public.tresorerie_echeances e where e.ligne_id = pg_temp.lid(p_cle) and e.remplacee_le is null and (p_rang is null or e.rang = p_rang) order by e.rang limit 1 $$;
create or replace function pg_temp.pay(p_cle text, p_rang integer default null) returns void language plpgsql as $$
begin perform public.tresorerie_regler((pg_temp.ech(p_cle, p_rang)).id, public.tresorerie_aujourdhui(), 'cheque'); end $$;
create or replace function pg_temp.vue(p_cle text) returns public.tresorerie_v_meme_payee language sql as $$
  select v.* from public.tresorerie_v_meme_payee v where v.ligne_gardee_id = pg_temp.lid('M' || p_cle) $$;
create or replace function pg_temp.geste(p_cle text) returns text language plpgsql as $$
begin return pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', pg_temp.lid('M' || p_cle), pg_temp.lid('A' || p_cle))); end $$;
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  begin execute p_sql; exception when others then get stacked diagnostics v = pg_exception_detail; return 'refus:' || coalesce(nullif(v, ''), sqlstate); end;
  return 'fait';
end $$;
create or replace function pg_temp.parts(p_cle text) returns text language sql as $$
  select string_agg(concat_ws('|', e.montant, e.regle_le is not null, e.montant_regle, e.moyen), ';' order by e.rang)
    from public.tresorerie_echeances e where e.ligne_id = pg_temp.lid(p_cle) and e.remplacee_le is null $$;
-- couple(clé, montant) : M saisie + A reçue, arrivées reculées de 11 minutes (comme 128).
create or replace function pg_temp.couple(p_cle text, p_ttc numeric) returns void language plpgsql as $$
declare m uuid; a record;
begin
  m := pg_temp.saisie((select fournisseur_id from ids_a), p_ttc, public.tresorerie_aujourdhui());
  select * into a from pg_temp.arrivee('7121001', p_ttc, public.tresorerie_aujourdhui(), 'FA-' || p_cle);
  insert into t200 values ('M' || p_cle, m), ('A' || p_cle, a.facture_id);
  alter table public.factures_identite disable trigger aa_socle_qui_et_quand;
  update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id = a.facture_id or id = m;
  alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place (comme 128)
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
select public.tresorerie_saisir_solde(10000, public.tresorerie_aujourdhui());
reset role;

-- Les couples : 1 (simple), 2 (A en deux parts), 3 (payé plus que la facture gardée), 4 (les deux payées), 5 (M découpée puis déléguée), 6 (rejet annulé), 7 (A non payée).
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.couple('1', 1200); perform pg_temp.couple('2', 1300); perform pg_temp.couple('3', 1400); perform pg_temp.couple('4', 1500);
  perform pg_temp.couple('5', 1600); perform pg_temp.couple('6', 1700); perform pg_temp.couple('7', 1800);
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id in (select id from t200)), 14, 'Mise en place : quatorze lignes');
  perform pg_temp.pay('A1');
  perform public.tresorerie_decouper(pg_temp.lid('A2'), jsonb_build_array(jsonb_build_object('montant', 500, 'date', public.tresorerie_aujourdhui()), jsonb_build_object('montant', 800, 'date', public.tresorerie_aujourdhui() + 30)));
  perform pg_temp.pay('A2', 1);
  perform pg_temp.pay('A4'); perform pg_temp.pay('M4'); perform pg_temp.pay('A5'); perform pg_temp.pay('A6');
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare c text; begin
  foreach c in array array['1','2','3','4','5','6','7'] loop perform pg_temp.oui(pg_temp.id('M' || c), pg_temp.id('A' || c)); end loop;
end $$;
-- couple 3 : la facture reçue a été payée 1 500 € (noté au paiement) ; la facture saisie dit 1 400 €. Une facture décidée ne se corrige plus : le montant noté est posé
-- ici par le propriétaire des tables, garde coupée le temps d'une ligne.
set role porte;
do $$ begin perform pg_temp.pay('A3'); end $$;
reset role;
-- « comme Cloud SQL » : le propriétaire des tables est lui aussi soumis à la sécurité par ligne (forcée) : levée le temps de cette seule écriture, sinon elle ne touche aucune ligne.
select pg_temp.devant('espace-a', 'alice@exemple.test');
alter table public.tresorerie_echeances disable trigger user;
alter table public.tresorerie_echeances no force row level security;
alter table public.tresorerie_lignes no force row level security;
update public.tresorerie_echeances set montant_regle = 1500 where ligne_id = pg_temp.lid('A3') and remplacee_le is null;
do $$ begin
  perform pg_temp.egal((select montant_regle from public.tresorerie_echeances where ligne_id = pg_temp.lid('A3') and remplacee_le is null), 1500::numeric, 'B7 : mise en place (montant noté à 1 500 €)');
end $$;
alter table public.tresorerie_lignes force row level security;
alter table public.tresorerie_echeances force row level security;
alter table public.tresorerie_echeances enable trigger user;
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); end $$;

-- ------------------------------------------------------------------ B1 : la vue
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v public.tresorerie_v_meme_payee := pg_temp.vue('1');
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_meme_payee), 6, 'B1 : une ligne par couple dont la ligne en trop est payée (le couple 7, non payé, n''y est pas)');
  perform pg_temp.egal(v.ligne_payee_id, pg_temp.lid('A1'), 'B1 : la ligne payée');
  perform pg_temp.egal(v.report_possible, true, 'B1 : report possible');
  perform pg_temp.egal(v.deux_payees, false, 'B1 : une seule payée');
  perform pg_temp.egal(v.payee_le, public.tresorerie_aujourdhui(), 'B1 : date du paiement');
  perform pg_temp.egal(v.payee_montant, 1200::numeric, 'B1 : montant payé');
  perform pg_temp.egal(v.payee_moyen, 'cheque', 'B1 : moyen');
  perform pg_temp.egal(v.gardee_echeance, (pg_temp.ech('M1')).date_saisie, 'B1 : échéance de la ligne gardée') where (pg_temp.ech('M1')).date_saisie is not null;
  perform pg_temp.egal((pg_temp.vue('2')).report_possible, true, 'B1 : couple 2');
  -- B8
  perform pg_temp.egal((pg_temp.vue('4')).deux_payees, true, 'B8 : les deux payées');
  perform pg_temp.egal((pg_temp.vue('4')).report_possible, false, 'B8 : pas de report');
  perform pg_temp.egal(pg_temp.geste('4'), 'refus:reporter_deja_engagee', 'B8 : geste refusé');
end $$;

-- ------------------------------------------------------------------ B12 : chaque refus
do $$
begin
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', pg_temp.lid('M1'), pg_temp.lid('M1'))), 'refus:meme_ligne', 'B12 : même ligne');
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', gen_random_uuid(), pg_temp.lid('A1'))), 'refus:ligne_introuvable', 'B12 : ligne inconnue');
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', pg_temp.lid('M1'), gen_random_uuid())), 'refus:ligne_introuvable', 'B12 : ligne en trop inconnue');
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', pg_temp.lid('M1'), pg_temp.lid('A3'))), 'refus:reporter_pas_meme_facture', 'B12 : deux factures différentes');
  perform public.tresorerie_remettre_ligne(pg_temp.lid('A7'));   -- non payée : la routine l'avait retirée
  perform pg_temp.egal(pg_temp.geste('7'), 'refus:reporter_rien_a_reporter', 'B12 : rien à reporter');
end $$;
do $$ declare v uuid; begin
  v := pg_temp.id_de(public.tresorerie_ajouter_ligne(pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'fournisseur')), 'S-1', public.tresorerie_aujourdhui(), 100));
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', pg_temp.lid('M1'), v)), 'refus:reporter_pas_achats', 'B12 : une ligne saisie à la main');
end $$;
select pg_temp.devant('espace-a', 'zoe@exemple.test');
do $$ begin perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', gen_random_uuid(), gen_random_uuid())), 'refus:acces_refuse', 'B12 : personne non listée'); end $$;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', gen_random_uuid(), gen_random_uuid())), 'refus:acces_refuse', 'B12 : la routine'); end $$;
reset role;
do $$ declare r text; begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.tresorerie_reporter_paiement(uuid,uuid)', 'execute'), r = 'porte', 'B12 : droit d''exécuter pour ' || r);
    perform pg_temp.egal(has_table_privilege(r, 'public.tresorerie_v_meme_payee', 'select'), r = 'porte', 'B12 : droit de lire la vue pour ' || r);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.proname = 'tresorerie_reporter_paiement' and p.prosecdef), 0, 'B12 : pas de security definer');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;

-- ------------------------------------------------------------------ B9 : la ligne gardée découpée, puis en délégation
do $$
begin
  perform public.tresorerie_delegation((pg_temp.ech('M5')).id, true);
  perform pg_temp.egal((pg_temp.vue('5')).report_possible, false, 'B9 : en délégation, pas de report');
  perform pg_temp.egal(pg_temp.geste('5'), 'refus:reporter_deja_engagee', 'B9 : délégation refusée');
  perform public.tresorerie_delegation((pg_temp.ech('M5')).id, false);
  perform public.tresorerie_decouper(pg_temp.lid('M5'), jsonb_build_array(jsonb_build_object('montant', 600, 'date', public.tresorerie_aujourdhui()), jsonb_build_object('montant', 1000, 'date', public.tresorerie_aujourdhui() + 30)));
  perform pg_temp.egal((pg_temp.vue('5')).report_possible, false, 'B9 : découpée, pas de report');
  perform pg_temp.egal(pg_temp.geste('5'), 'refus:reporter_deja_engagee', 'B9 : découpée refusée');
end $$;

-- ------------------------------------------------------------------ B10 : le rejet annulé avant le report
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform public.annuler_rejet_facture(pg_temp.id('A6'), 'Essai : ce n''est pas un doublon', 'alice@exemple.test', gen_random_uuid()); end $$;
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_meme_payee where ligne_gardee_id = pg_temp.lid('M6')), 0, 'B10 : la vue ne rend plus le couple');
  perform pg_temp.egal(pg_temp.geste('6'), 'refus:reporter_pas_meme_facture', 'B10 : geste refusé');
end $$;

-- ------------------------------------------------------------------ B3, B4, B5, B11 : le geste (une part)
do $$
declare v_m uuid := pg_temp.lid('M1'); v_a uuid := pg_temp.lid('A1'); v_ea public.tresorerie_echeances; v_em public.tresorerie_echeances; v_r jsonb;
        v_photo_m jsonb := pg_temp.photo(pg_temp.id('M1')); v_photo_a jsonb := pg_temp.photo(pg_temp.id('A1'));
        v_paye numeric; v_solde numeric; v_nl integer; v_ne integer; v_ech_a text; h public.tresorerie_historique;
begin
  v_ea := pg_temp.ech('A1');
  select paye_depuis, solde_calcule into v_paye, v_solde from public.tresorerie_v_prevision;
  select count(*)::int into v_nl from public.tresorerie_lignes; select count(*)::int into v_ne from public.tresorerie_echeances;
  select string_agg(to_jsonb(e)::text, ';' order by e.rang) into v_ech_a from public.tresorerie_echeances e where e.ligne_id = v_a;
  v_r := public.tresorerie_reporter_paiement(v_m, v_a);
  perform pg_temp.egal(v_r ->> 'retiree', v_a::text, 'B3 : la ligne retirée est rendue');
  v_em := pg_temp.ech('M1');
  perform pg_temp.egal(concat_ws('|', v_em.regle_le, v_em.coche_le, v_em.coche_par, v_em.moyen, v_em.montant_regle, v_em.avoir_regle),
                       concat_ws('|', v_ea.regle_le, v_ea.coche_le, v_ea.coche_par, v_ea.moyen, v_ea.montant_regle, v_ea.avoir_regle), 'B3 : paiement et colonnes figées copiés');
  perform pg_temp.egal(v_em.montant_regle, 1200::numeric, 'B3 : 1 200 € notés');
  perform pg_temp.egal((select commentaire_retrait from public.tresorerie_lignes where id = v_a), 'Doublon : paiement reporté sur la facture gardée', 'B3 : raison exacte');
  perform pg_temp.egal((select archive_le is not null and not retrait_auto and pont_fige from public.tresorerie_lignes where id = v_a), true, 'B3 : retirée à la main, figée');
  perform pg_temp.egal((select pont_fige from public.tresorerie_lignes where id = v_m), true, 'B3 : la gardée est figée');
  select * into h from public.tresorerie_historique where ligne_id = v_m and action = 'reporter';
  perform pg_temp.egal(h.apres ->> 'ligne_source_id', v_a::text, 'B3 : historique de la gardée');
  perform pg_temp.egal((h.apres ->> 'montant_regle')::numeric, 1200::numeric, 'B3 : historique : montant figé');
  perform pg_temp.egal((select apres ->> 'reportee_sur_id' from public.tresorerie_historique where ligne_id = v_a and action = 'reporter'), v_m::text, 'B3 : historique de la retirée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_meme_payee where ligne_gardee_id = v_m), 0, 'B3 : la vue ne rend plus le couple');
  perform pg_temp.egal((select paye_depuis is not distinct from v_paye and solde_calcule is not distinct from v_solde from public.tresorerie_v_prevision), true, 'B4 : payé depuis et solde identiques');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), v_nl, 'B5 : même nombre de lignes');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances), v_ne, 'B5 : même nombre d''échéances');
  perform pg_temp.egal((select string_agg(to_jsonb(e)::text, ';' order by e.rang) from public.tresorerie_echeances e where e.ligne_id = v_a), v_ech_a, 'B5 : les échéances de la retirée sont intactes');
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_reporter_paiement(%L, %L)', v_m, v_a)), 'refus:ligne_retiree', 'B12 : déjà fait : ligne retirée');
  perform public.tresorerie_remettre_ligne(v_a);
  perform pg_temp.egal((select archive_le is null from public.tresorerie_lignes where id = v_a), true, 'B5 : « Remettre » rend la ligne');
  perform pg_temp.egal((select string_agg(to_jsonb(e)::text, ';' order by e.rang) from public.tresorerie_echeances e where e.ligne_id = v_a), v_ech_a, 'B5 : telle quelle');
  perform public.tresorerie_remettre_a_payer((pg_temp.ech('M1')).id);
  perform pg_temp.egal((pg_temp.vue('1')).report_possible, true, 'B11 : la vue rend de nouveau le couple');
  perform pg_temp.egal((pg_temp.photo(pg_temp.id('M1')) -> 'ligne') - array['pont_fige', 'modifie_par', 'par_ou'], (v_photo_m -> 'ligne') - array['pont_fige', 'modifie_par', 'par_ou'], 'B11 : la gardée comme au départ');
  perform pg_temp.egal((select string_agg(concat_ws('|', e.regle_le, e.montant_regle, e.coche_par), ';') from public.tresorerie_echeances e where e.ligne_id = v_m and e.remplacee_le is null), '', 'B11 : plus de paiement sur la gardée');
  perform pg_temp.egal((pg_temp.photo(pg_temp.id('A1')) -> 'echeances'), v_photo_a -> 'echeances', 'B11 : la ligne payée comme au départ');
end $$;

-- ------------------------------------------------------------------ B6 : la ligne payée en deux parts
do $$
declare v_m uuid := pg_temp.lid('M2'); v_a uuid := pg_temp.lid('A2');
begin
  perform pg_temp.egal(pg_temp.geste('2'), 'fait', 'B6 : report en deux parts');
  perform pg_temp.egal(pg_temp.parts('M2'), pg_temp.parts('A2'), 'B6 : mêmes parts, mêmes paiements et montants figés');
  perform pg_temp.egal((pg_temp.ech('M2', 1)).montant_regle, 500::numeric, 'B6 : la part payée est figée');
  perform pg_temp.egal((pg_temp.ech('M2', 2)).regle_le, null::date, 'B6 : l''autre reste à payer');
  perform pg_temp.egal((select apres -> 0 ->> 'ligne_source_id' from public.tresorerie_historique where ligne_id = v_m and action = 'reporter'), v_a::text, 'B6 : historique de la gardée');
  perform pg_temp.egal((select (apres -> 0 ->> 'montant_regle')::numeric from public.tresorerie_historique where ligne_id = v_m and action = 'reporter'), 500::numeric, 'B6 : montant figé à l''historique');
  perform pg_temp.egal((select archive_le is not null from public.tresorerie_lignes where id = v_a), true, 'B6 : la ligne en trop est retirée');
end $$;

-- ------------------------------------------------------------------ B7 : payé 1 500 €, facture gardée à 1 400 € : l'écart (199) suit la ligne gardée
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.geste('3'), 'fait', 'B7 : report');
  perform pg_temp.egal((select ecart from public.tresorerie_v_ecarts_payes where ligne_id = pg_temp.lid('M3')), 100::numeric, 'B7 : le couple est dans les écarts');
end $$;

-- ------------------------------------------------------------------ LIMITE du retour à la main quand la ligne payée était en plusieurs parts (B6) : « Remettre la ligne » puis « Remettre à payer » :
-- la ligne gardée RESTE découpée en deux (elle ne redevient pas d'un seul tenant), l'alerte revient SANS le bouton, et le geste est refusé.
do $$
declare v_parts text;
begin
  perform public.tresorerie_remettre_ligne(pg_temp.lid('A2'));
  perform public.tresorerie_remettre_a_payer((pg_temp.ech('M2', 1)).id);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = pg_temp.lid('M2') and remplacee_le is null), 2, 'limite : la ligne gardée reste en deux parts');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = pg_temp.lid('M2') and remplacee_le is null and regle_le is not null), 0, 'limite : plus rien de payé sur la gardée');
  perform pg_temp.egal((pg_temp.vue('2')).report_possible, false, 'limite : l''alerte revient sans le bouton');
  v_parts := pg_temp.parts('M2');
  perform pg_temp.egal(pg_temp.geste('2') like 'refus:reporter\_%', true, 'limite : le geste est refusé');
  perform pg_temp.egal(pg_temp.parts('M2'), v_parts, 'limite : le refus n''a rien changé');
end $$;

-- ------------------------------------------------------------------ B15 : rejeu (101 puis 199 puis 200), retour arrière deux fois, puis 200
reset role;
select pg_temp.entrer('espace-a', 'migration');
drop function pg_temp.vue(text);   -- l'aide de l'essai dépend de la vue
\ir ../scripts/200-revenir.sql
\ir ../scripts/200-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regclass('public.tresorerie_v_meme_payee') is null, true, 'B15 : la vue est retirée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_reporter_paiement(uuid,uuid)', 'execute'), false, 'B15 : le geste est fermé');
end $$;
-- L'historique se lit comme à l'écran : « comme Cloud SQL », le propriétaire des tables ne voit aucune ligne.
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'reporter') > 0, true, 'B15 : l''historique reste');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_reporter_paiement(uuid,uuid)', 'execute'), true, 'B15 : rejouée, le geste est ouvert');
  perform pg_temp.egal((select pg_get_constraintdef(k.oid) ~ 'reporter' and pg_get_constraintdef(k.oid) ~ 'figer_montant' and pg_get_constraintdef(k.oid) ~ 'pas_doublon' from pg_constraint k where k.conname = 'tresorerie_historique_action_liste'), true, 'B15 : liste des actions complète');
  perform pg_temp.egal((select pg_get_functiondef(to_regprocedure('public.tresorerie_decouper_interne(uuid,jsonb,text)')) like '%''reporter''%'), true, 'B15 : le découpage de 200 est reposé');
end $$;
reset role;
