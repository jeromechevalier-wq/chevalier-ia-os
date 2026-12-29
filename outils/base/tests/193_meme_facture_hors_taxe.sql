-- 193 : « C'EST LA MÊME FACTURE ? » AUSSI SUR LE HORS TAXE, JAMAIS POUR UN AVOIR (migration 193, brief R9b). Données INVENTÉES seulement (espaces espace-a et espace-b).
-- Chaque message commence par le nom du test du brief (R9b-Bn) ; B17 : les trois gestes de la phrase « deux factures différentes ». « node outils/base/tester.js --seul 193 ».
-- B13 (Trésorerie) : 193_meme_facture_hors_taxe_tresorerie.sql. Base allumée.
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' when 'espace-b' then 'alice-marqb@exemple.test' else 'alice-marqt@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p191 (nom text primary key, id uuid);
grant select, insert, update on p191 to public;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$ insert into p191 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p191 where nom = p $$;
create or replace function pg_temp.engage(p uuid) returns numeric language sql as $$ select engage_ht from public.v_budget_chantiers where chantier_id = p $$;
-- 196 : la base ne fait plus compter une saisie toute seule : le serveur le fait quand les contrôles passent. serveur() joue ce rôle (doublon de saisie et agence compris).
create or replace function pg_temp.serveur(r jsonb, m uuid) returns jsonb language plpgsql as $$
declare v_ag uuid;
begin
  if r ->> 'raison' is distinct from 'controles_a_passer' then return r; end if;
  if public.facture_saisie_en_double(m) then return r || jsonb_build_object('raison', 'saisie_en_double'); end if;
  select etablissement_id into v_ag from public.factures where id = m;
  if v_ag is null then return r || jsonb_build_object('raison', 'agence_a_choisir'); end if;
  if (public.factures_compter(m, v_ag, 'alice-marqa@exemple.test') ->> 'comptee')::boolean then return (r - 'raison') || jsonb_build_object('compte', true, 'raison', null); end if;
  return r;
end $$;
create or replace function pg_temp.saisir(p_four uuid, p_ttc numeric, p_ht numeric default null, p_ch uuid default null, p_ag uuid default null, p_date date default date '2026-12-01') returns jsonb language sql as $$
  select pg_temp.serveur(x.r, (x.r ->> 'facture_id')::uuid) from (select public.factures_saisir_main(p_four, p_ttc, p_date, null, p_ht, p_ch, p_ag) as r) x
$$;
create or replace function pg_temp.statut(p uuid) returns text language sql as $$ select public.statut_de_facture(p)::text $$;
-- lire(scan, SIREN, numéro, TTC, HT, date, erreur) : la lecture d'un scan, par les écritures de la routine (le scan « lecture:courrier », rôle de lecture). Sans ligne.
create or replace function pg_temp.lire(p_scan uuid, p_siren text, p_num text, p_ttc numeric, p_ht numeric, p_date date default date '2026-12-03', p_erreur text default null, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v_n uuid;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'lecture:courrier', s.id || '/1', s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur lu', p_num, p_date, p_ht, p_ttc - p_ht, p_ttc, p_type,
         case when p_erreur is null then jsonb_build_object('numero', p_num, 'fournisseur', jsonb_strip_nulls(jsonb_build_object('siren', p_siren))) end, p_erreur
    from public.factures_scans s where s.id = p_scan returning id into v_n;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_n;
end $$;
-- lignes(facture, lignes) : ce que fait la routine pour les lignes d'une saisie qui compte. Rend le nombre, ou le refus.
create or replace function pg_temp.lignes(p_facture uuid, p_lignes jsonb default '[{"designation":"Ciment inventé","reference_fournisseur":"CIM-1","quantite":2,"unite":"sac","prix_unitaire_ht":50,"montant_ht":100},{"designation":"Sable inventé","quantite":1,"unite":"u","prix_unitaire_ht":50,"montant_ht":50}]') returns text language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v text;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin v := public.saisie_main_poser_lignes(p_facture, p_lignes, 'robot:lecture')::text;
  exception when others then get stacked diagnostics v = pg_exception_detail; v := coalesce(nullif(v, ''), 'sqlstate:' || sqlstate); end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v;
end $$;
-- relier() : la passe des liens de la routine (porte, voie routine).
create or replace function pg_temp.relier() returns jsonb language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v jsonb;
begin
  perform set_config('app.utilisateur', 'robot:routine', false); perform set_config('app.par_ou', 'robot:routine', false);
  v := public.relier_lignes_saisies_main(50);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v;
end $$;
-- arrivee(SIREN, TTC, HT, numéro) : une facture qui ARRIVE par Courrier, avec son PDF, lue par la routine, « à traiter ».
create or replace function pg_temp.arrivee(p_siren text, p_ttc numeric, p_ht numeric, p_num text, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid;
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_s, v_f;
  perform pg_temp.lire(v_s, p_siren, p_num, p_ttc, p_ht, date '2026-12-03', null, p_type);
  return v_f;
end $$;
create or replace function pg_temp.scan_du_oui(p uuid) returns uuid language sql as $$ select scan_id from public.factures_meme_confirmes where manuelle_id = p $$;
create or replace function pg_temp.interrupteur(p boolean) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select %s $f$', p::text);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7193001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7193002');
grant select on ids_a, ids_b to public;
do $$
declare q text := 'alice-marqa@exemple.test'; v uuid; s text := pg_temp.siren('7193003');
begin
  perform pg_temp.devant('espace-a');
  perform public.regler_lecture_factures_moteur('notre_code', q);
  perform pg_temp.garder('F1', (select fournisseur_id from ids_a)); perform pg_temp.garder('AG1', (select agence_id from ids_a));
  select agence_id into v from public.creer_agence_et_fournisseur(null, s, 'Fournisseur Deux', 'Agence Nord', 'Nord', q); perform pg_temp.garder('AG2', v);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier R9b', null, null, null, 50000, 'en_cours', null, null, q));
  perform pg_temp.garder('CH2', public.creer_chantier('Chantier R9b bis', null, null, null, 50000, 'en_cours', null, null, q));
end $$;
create or replace function pg_temp.couples(p uuid) returns integer language sql as $$ select count(*)::int from public.v_factures_meme_possible where manuelle_id = p $$;
create or replace function pg_temp.ecrits() returns text language sql as $$
  select (select count(*) from public.factures_decisions)::text || '/' || (select count(*) from public.factures_meme_refus) || '/' || (select count(*) from public.factures_meme_confirmes)
      || '/' || (select count(*) from public.factures_corrections) || '/' || (select count(*) from public.factures_scans)
$$;
grant execute on function pg_temp.couples(uuid), pg_temp.ecrits() to public;

-- ------------------------------------------------------------------ R9b-B4 (cas vide) puis R9b-B1 à B6 : ce qui fait un couple
do $$
declare m uuid; a uuid; x record; s text := pg_temp.siren('7193001'); s2 text := pg_temp.siren('7193003'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible), 0, 'R9b-B4 : aucune saisie à réclamer, aucun couple');
  -- B1 : même hors taxe, TTC différents
  m := (pg_temp.saisir(pg_temp.id('F1'), 1200, 1000) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1100, 1000, 'FA-B1');
  perform pg_temp.egal(pg_temp.couples(m), 1, 'R9b-B1 : même hors taxe : proposé');
  select * into x from public.v_factures_meme_montants where manuelle_id = m;
  perform pg_temp.egal((select montant_ttc from public.v_factures_meme_possible where manuelle_id = m), 1200::numeric, 'R9b-B1 : montant_ttc reste celui de la saisie');
  perform pg_temp.egal(x.ttc_saisie::text || ' ' || x.ttc_recue::text || ' ' || x.ht_saisie::text || ' ' || x.ht_recu::text || ' ' || x.meme_ttc::text || ' ' || x.meme_ht::text,
    '1200.00 1100.00 1000.00 1000.00 false true', 'R9b-B1 : la vue neuve rend les deux côtés');
  -- B2 : même TTC, hors taxe différents ou absents
  m := (pg_temp.saisir(pg_temp.id('F1'), 1310, 1090) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1310, 1080, 'FA-B2');
  perform pg_temp.egal(pg_temp.couples(m), 1, 'R9b-B2 : même TTC, hors taxe différents : proposé');
  m := (pg_temp.saisir(pg_temp.id('F1'), 1320) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1320, null, 'FA-B2b');
  perform pg_temp.egal(pg_temp.couples(m), 1, 'R9b-B2 : même TTC, hors taxe absents : proposé');
  -- B3 : les deux égaux : une seule ligne
  m := (pg_temp.saisir(pg_temp.id('F1'), 1440, 1200) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1440, 1200, 'FA-B3');
  perform pg_temp.egal(pg_temp.couples(m), 1, 'R9b-B3 : une seule ligne');
  perform pg_temp.egal((select meme_ttc and meme_ht from public.v_factures_meme_montants where manuelle_id = m), true, 'R9b-B3 : « même TTC » et « même hors taxe »');
  -- B4 : les deux diffèrent
  m := (pg_temp.saisir(pg_temp.id('F1'), 1550, 1290) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1560, 1300, 'FA-B4');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B4 : rien n''est proposé');
  perform pg_temp.egal(public.facture_meme_a_trancher(a), false, 'R9b-B4 : l''arrivée n''est pas retenue');
  -- B5 : hors taxe vide ou à zéro
  m := (pg_temp.saisir(pg_temp.id('F1'), 1610) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1611, 1340, 'FA-B5a');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B5 : hors taxe vide côté saisie');
  m := (pg_temp.saisir(pg_temp.id('F1'), 1620, 1350) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1621, null, 'FA-B5b');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B5 : hors taxe vide côté reçu');
  m := (pg_temp.saisir(pg_temp.id('F1'), 1630, 0) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1631, 0, 'FA-B5c');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B5 : zéro des deux côtés');
  m := (pg_temp.saisir(pg_temp.id('F1'), 1640, 0) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1641, 1360, 'FA-B5d');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B5 : zéro d''un seul côté');
  -- B6 : même hors taxe, mais autre fournisseur, essai, rejetée, autre saisie à la main
  m := (pg_temp.saisir(pg_temp.id('F1'), 1700, 1400) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(s2, 1701, 1400, 'FB-B6');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B6 : autre fournisseur');
  a := pg_temp.arrivee(s, 1702, 1400, 'FA-B6-essai'); perform pg_temp.egal(pg_temp.couples(m), 1, 'R9b-B6 : témoin avant l''essai');
  perform public.marquer_test_facture(a, true, q);
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B6 : facture d''essai');
  a := pg_temp.arrivee(s, 1703, 1400, 'FA-B6-rejet');
  perform public.rejeter_facture(a, 'erreur', 'Essai du test', null, 'a_valider', q, null);
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B6 : facture rejetée');
  perform pg_temp.saisir(pg_temp.id('F1'), 1704, 1400);
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B6 : une autre saisie à la main');
  -- B6 : facture sans fichier (écrite par le robot qui recopie, comme une arrivée sans PDF)
  declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
  begin
    perform pg_temp.robot('n8n');
    insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('Fournisseur lu', 'FA-B6-sans', date '2026-12-03', 1400, 305, 1705, 'facture', jsonb_build_object('numero', 'FA-B6-sans', 'fournisseur', jsonb_build_object('siren', s)))
    returning id into a;
    perform pg_temp.redevenir(v_role, v_qui);
  end;
  perform pg_temp.egal(public.fournisseur_facture_ia(a) = pg_temp.id('F1'), true, 'R9b-B6 : témoin, même fournisseur');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B6 : facture sans fichier');
  -- B15 : un autre espace ne voit aucun couple
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_montants) > 0, true, 'R9b-B15 : témoin, cet espace a des couples');
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_montants) + (select count(*)::int from public.v_factures_meme_possible), 0, 'R9b-B15 : un autre espace ne voit aucun couple');
end $$;

-- ------------------------------------------------------------------ R9b-B7, B11, B12 : « Non », le verrou des deux côtés
do $$
declare r jsonb; m uuid; a uuid; e0 numeric; ch uuid := pg_temp.id('CH'); s text := pg_temp.siren('7193001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  -- la saisie d'abord : elle compte ; la facture de même hors taxe arrive ensuite
  m := (pg_temp.saisir(pg_temp.id('F1'), 2400, 2000, ch) ->> 'facture_id')::uuid; e0 := pg_temp.engage(ch);
  perform pg_temp.egal(e0, 2000::numeric, 'R9b-B11 : la saisie compte');
  a := pg_temp.arrivee(s, 2300, 2000, 'FA-B11'); update public.factures set chantier_id = ch where id = a;
  perform pg_temp.egal(public.facture_meme_a_trancher(a), true, 'R9b-B11 : l''arrivée attend la réponse');
  perform pg_temp.egal(public.facture_meme_a_trancher(m), true, 'R9b-B11 : la saisie aussi est d''un côté du couple');
  perform pg_temp.egal(public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_a_trancher', 'R9b-B11 : l''arrivée ne compte pas');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'R9b-B11 : le montant n''est engagé qu''une fois');
  -- B7 : « Non » mémorisé
  perform pg_temp.egal((pg_temp.serveur(public.factures_refuser_meme(m, a), m) ->> 'ok')::boolean, true, 'R9b-B7 : « Non » accepté');
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B7 : plus proposé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', m, a)), 'couple_inconnu', 'R9b-B7 : un second clic n''écrit rien (comme 121)');
  perform pg_temp.egal((select count(*)::int from public.factures_meme_refus where manuelle_id = m and autre_id = a), 1, 'R9b-B7 : un seul refus');
  perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'R9b-B7 : après « Non », les deux comptent');
  -- B12 : la facture est déjà arrivée ; la saisie ne compte pas, et l'arrivée non plus
  a := pg_temp.arrivee(s, 2500, 2100, 'FA-B12'); update public.factures set chantier_id = pg_temp.id('CH2') where id = a;
  r := pg_temp.saisir(pg_temp.id('F1'), 2600, 2100, pg_temp.id('CH2')); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'compte') || ' ' || (r ->> 'raison'), 'false meme_facture_a_trancher', 'R9b-B12 : la saisie ne compte pas');
  perform pg_temp.egal(r -> 'meme_possible', jsonb_build_array(a), 'R9b-B12 : meme_possible rendu');
  perform pg_temp.egal(public.factures_compter(m, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_a_trancher', 'R9b-B11 : la saisie refusée aussi');
  perform pg_temp.egal(public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_a_trancher', 'R9b-B11 : et l''arrivée');
  r := pg_temp.serveur(public.factures_refuser_meme(m, a), m);
  perform pg_temp.egal((r ->> 'compte')::boolean, true, 'R9b-B12 : après « Non » elle compte');
end $$;

-- ------------------------------------------------------------------ R9b-B8, B9 : « Oui » sur « même hors taxe, TTC différents », puis le PDF lu
do $$
declare r jsonb; m uuid; a uuid; m2 uuid; a2 uuid; ch uuid := pg_temp.id('CH'); s text := pg_temp.siren('7193001'); e0 numeric; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  -- cas 1 du lot 2 : la saisie compte déjà
  m := (pg_temp.saisir(pg_temp.id('F1'), 3600, 3000, ch) ->> 'facture_id')::uuid; perform pg_temp.garder('M8', m); e0 := pg_temp.engage(ch);
  a := pg_temp.arrivee(s, 3500, 3000, 'FA-B8'); perform pg_temp.garder('A8', a);
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal((r ->> 'ok') || ' ' || (r ->> 'compte'), 'true true', 'R9b-B8 : « Oui » accepté, la saisie compte');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), 'acceptee/refusee', 'R9b-B8 : l''arrivée est rejetée');
  perform pg_temp.egal((select motif_type from public.factures_rejets where facture_id = a), 'doublon', 'R9b-B8 : « Doublon »');
  perform pg_temp.egal((select valeur from public.factures_corrections where facture_id = m and champ = 'type_document'), 'facture', 'R9b-B8 : type verrouillé');
  perform pg_temp.egal(pg_temp.scan_du_oui(m) is not null, true, 'R9b-B8 : la saisie a reçu le scan');
  perform pg_temp.egal((select montant_ttc from public.factures where id = m), 3600::numeric, 'R9b-B8 : le TTC saisi n''a pas bougé');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'R9b-B8 : engagé une seule fois');
  -- cas 2 du lot 2 : la saisie était « à traiter » (la facture était déjà arrivée)
  a2 := pg_temp.arrivee(s, 3700, 3100, 'FA-B8b');
  r := pg_temp.saisir(pg_temp.id('F1'), 3800, 3100, ch); m2 := (r ->> 'facture_id')::uuid; perform pg_temp.garder('M9', m2);
  r := public.factures_confirmer_meme(m2, a2);
  perform pg_temp.egal((r ->> 'compte') || ' ' || pg_temp.statut(m2) || '/' || pg_temp.statut(a2), 'false a_valider/refusee', 'R9b-B8 : saisie à traiter : le « Oui » ne la fait pas compter, les contrôles du PDF passent d''abord (196)');
  -- cas d'erreur : le couple devenu faux entre l'affichage et le clic
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a2)), 'deja_rattachee', 'R9b-B8 : saisie déjà rattachée');
  m2 := (pg_temp.saisir(pg_temp.id('F1'), 3900, 3200) ->> 'facture_id')::uuid; a2 := pg_temp.arrivee(s, 3999, 3300, 'FA-B8c');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m2, a2)), 'couple_inconnu', 'R9b-B8 : deux montants différents : couple inconnu');
  -- B9 : la lecture du PDF, l'écart, « garder »
  perform pg_temp.lire(pg_temp.scan_du_oui(m), s, 'FA-B8', 3500, 3000);
  perform pg_temp.egal((select valeur_saisie::numeric::text || ' ' || valeur_lue::numeric::text from public.v_factures_saisie_ecarts where facture_id = m and champ = 'montant_ttc'), '3600.00 3500.00', 'R9b-B9 : l''écart de TTC');
  perform public.factures_trancher_ecart_saisie(m, 'montant_ttc', 'garder');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m and champ = 'montant_ttc'), 0, 'R9b-B9 : « garder » le fait disparaître');
  perform pg_temp.egal((select montant_ttc from public.factures where id = m), 3600::numeric, 'R9b-B9 : la saisie reste');
  -- B9 : « pdf »
  m2 := pg_temp.id('M9');
  perform pg_temp.lire(pg_temp.scan_du_oui(m2), s, 'FA-B8b', 3700, 3100);
  perform public.factures_trancher_ecart_saisie(m2, 'montant_ttc', 'pdf');
  perform pg_temp.egal((select montant_ht::numeric(12,2)::text || ' ' || montant_tva::numeric(12,2)::text || ' ' || montant_ttc::numeric(12,2)::text from public.factures where id = m2),
    '3100.00 600.00 3700.00', 'R9b-B9 : HT, TVA et TTC lus ensemble');
end $$;

-- ------------------------------------------------------------------ R9b-B10 : un avoir de même montant : aucune question, rien d'écrit
do $$
declare m uuid; a uuid; v text; s text := pg_temp.siren('7193001');
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 4200, 3500, pg_temp.id('CH')) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(s, 4200, 3500, 'AV-B10', 'avoir');
  v := pg_temp.ecrits();
  perform pg_temp.egal(pg_temp.couples(m), 0, 'R9b-B10 : avoir : aucune question');
  perform pg_temp.egal(public.facture_meme_a_trancher(a) or public.facture_meme_a_trancher(m), false, 'R9b-B10 : aucun des deux n''est retenu');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a)), 'couple_inconnu', 'R9b-B10 : « Oui » impossible');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', m, a)), 'couple_inconnu', 'R9b-B10 : « Non » sans objet');
  perform pg_temp.egal(pg_temp.ecrits(), v, 'R9b-B10 : rien d''écrit');
end $$;

-- ------------------------------------------------------------------ R9b-B17 : « deux factures différentes » après un « Oui » à tort, les gestes de la phrase : rejeter la saisie,
-- faire compter la reçue (choisir son agence), ressaisir, « Non ». Depuis une reçue à traiter, puis depuis une reçue qui comptait déjà.
do $$
declare r jsonb; m uuid; a uuid; m2 uuid; ch uuid; s text := pg_temp.siren('7193001'); q text := 'alice-marqa@exemple.test'; c record; d text;
begin
  perform pg_temp.devant('espace-a');
  for c in select * from (values (false, 4800, 4700, 4000, 'FA-B17', 'acceptee'), (true, 4900, 4850, 4100, 'FA-B17b', 'a_valider')) as x(comptait, ttc, ttc_recu, ht, num, statut_saisie) loop
    d := 'R9b-B17 (' || c.num || ') : ';
    ch := public.creer_chantier('Chantier ' || c.num, null, null, null, 50000, 'en_cours', null, null, q);
    if c.comptait then
      a := pg_temp.arrivee(s, c.ttc_recu, c.ht, c.num); update public.factures set chantier_id = ch where id = a;
      perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, d || 'la reçue compte d''abord');
      m := (pg_temp.saisir(pg_temp.id('F1'), c.ttc, c.ht, ch) ->> 'facture_id')::uuid;
    else
      m := (pg_temp.saisir(pg_temp.id('F1'), c.ttc, c.ht, ch) ->> 'facture_id')::uuid;
      a := pg_temp.arrivee(s, c.ttc_recu, c.ht, c.num); update public.factures set chantier_id = ch where id = a;
    end if;
    perform public.factures_confirmer_meme(m, a);
    perform pg_temp.lire(pg_temp.scan_du_oui(m), s, c.num, c.ttc_recu, c.ht);   -- le PDF est lu : la saisie porte le numéro de l'autre
    -- 250 (décision du 29/12/2026) : la saisie compte : annuler le rejet de la reçue referait un doublon, c'est refusé tant que la saisie n'est pas rejetée.
    if c.statut_saisie = 'acceptee' then
      perform pg_temp.egal(pg_temp.detail_de(format('select public.annuler_rejet_facture(%L, %L, %L, null)', a, 'Ce sont deux factures différentes', q)), 'rejet_annule_doublon', d || 'le rejet reste');
    else   -- la saisie ne compte pas encore : le rejet s'annule, et c'est là que la phrase s'affiche
      r := public.annuler_rejet_facture(a, 'Ce sont deux factures différentes', q, null);
      perform pg_temp.egal(r ->> 'retour', 'a_traiter', d || 'elle revient à traiter');
      perform pg_temp.egal(public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_confirmee', d || 'la phrase s''affiche');
    end if;
    -- geste 1 : rejeter la saisie
    perform pg_temp.egal(pg_temp.statut(m), c.statut_saisie, d || 'la saisie après le « Oui » (196 : celle qui ne comptait pas reste à traiter)');
    perform public.rejeter_facture(m, 'erreur', 'Ce sont deux factures différentes', null, c.statut_saisie, q, null);
    if c.statut_saisie = 'acceptee' then
      perform pg_temp.egal(public.annuler_rejet_facture(a, 'Ce sont deux factures différentes', q, null) ->> 'retour', 'a_traiter', d || 'la saisie rejetée : la reçue revient à traiter');
    end if;
    -- geste 2 : faire compter celle-ci
    r := public.factures_compter(a, pg_temp.id('AG1'), q);
    perform pg_temp.egal(coalesce(r ->> 'raison', 'compte'), 'compte', d || 'la reçue compte');
    -- geste 3 : ressaisir l'autre et répondre Non
    r := pg_temp.saisir(pg_temp.id('F1'), c.ttc, c.ht, ch); m2 := (r ->> 'facture_id')::uuid;
    perform pg_temp.egal(r ->> 'raison', 'meme_facture_a_trancher', d || 'la question se repose');
    r := pg_temp.serveur(public.factures_refuser_meme(m2, a), m2);
    perform pg_temp.egal((r ->> 'compte')::boolean, true, d || 'la saisie refaite compte');
    perform pg_temp.egal(pg_temp.statut(m2) || '/' || pg_temp.statut(a), 'acceptee/acceptee', d || 'les deux comptent');
    perform pg_temp.egal(pg_temp.engage(ch), (2 * c.ht)::numeric, d || 'les deux sont engagées');
  end loop;
end $$;

-- ------------------------------------------------------------------ R9b-B14 : mêmes colonnes qu'en 121 ; un rejeu de 121 remet le TTC seul, 193 rejouée remet le hors taxe
do $$
declare m uuid; a uuid;
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 5200, 4300) ->> 'facture_id')::uuid; a := pg_temp.arrivee(pg_temp.siren('7193001'), 5100, 4300, 'FA-B14');
  perform pg_temp.garder('M14', m); perform pg_temp.garder('A14', a);
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, null), ',' order by attnum) from pg_attribute where attrelid = 'public.v_factures_meme_possible'::regclass and attnum > 0),
    'espace_id:text,manuelle_id:uuid,autre_id:uuid,fournisseur_id:uuid,fournisseur:text,montant_ttc:numeric,date_manuelle:date,date_autre:date,numero_autre:text', 'R9b-B14 : les colonnes de 121');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/121_facture_a_la_main.sql
select pg_temp.devant('espace-a');
set role porte;
select pg_temp.egal(pg_temp.couples(pg_temp.id('M14')), 0, 'R9b-B14 : après un rejeu de 121 seul, TTC seul');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
select pg_temp.devant('espace-a');
set role porte;
select pg_temp.egal(pg_temp.couples(pg_temp.id('M14')), 1, 'R9b-B14 : 193 rejouée le remet');

-- ------------------------------------------------------------------ R9b-B15 : droits
reset role;
do $$
declare r text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_meme_montants', 'select'), true, 'R9b-B15 : la porte lit');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_meme_montants', 'select'), false, 'R9b-B15 : ' || r || ' n''a rien');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc where proname = 'facture_meme_a_trancher' and prosecdef), 0, 'R9b-B15 : pas de « security definer »');
end $$;

-- ------------------------------------------------------------------ R9b-B16 : retour arrière joué deux fois, puis réinstallation
create temp table avant193 as select (select count(*) from public.factures_meme_refus) as refus, (select count(*) from public.factures_meme_confirmes) as oui,
  (select count(*) from public.factures_decisions) as decisions;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/193-revenir.sql
\ir ../scripts/193-revenir.sql
do $$ begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_meme_montants', 'select'), false, 'R9b-B16 : la porte ne lit plus la vue neuve');
end $$;
select pg_temp.devant('espace-a');
set role porte;
select pg_temp.egal(pg_temp.couples(pg_temp.id('M14')), 0, 'R9b-B16 : TTC seul');
select pg_temp.egal(public.facture_meme_a_trancher(pg_temp.id('A14')), false, 'R9b-B16 : le verrou se lève sur le couple « même hors taxe »');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/193_meme_facture_hors_taxe.sql
select pg_temp.devant('espace-a');
set role porte;
select pg_temp.egal(pg_temp.couples(pg_temp.id('M14')), 1, 'R9b-B16 : le couple est retrouvé');
reset role;
do $$
declare x record;
begin
  select * into x from avant193;
  perform pg_temp.egal((select count(*) from public.factures_meme_refus) = x.refus and (select count(*) from public.factures_meme_confirmes) = x.oui
    and (select count(*) from public.factures_decisions) = x.decisions, true, 'R9b-B16 : refus, « Oui » et décisions intacts');
end $$;
