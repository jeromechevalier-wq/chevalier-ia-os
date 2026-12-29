-- 222 : LE CHOIX « BL » PAR LIGNE (brief « rapprochement des BL », PR 1a). Données INVENTÉES seulement. Critères : 1.1 à 1.14 (le 1.14 est dans 194_joindre_pdf_facture_main.sql) (le 1.7 côté porte et le 1.9 « base sans 222 » sont
-- aussi dans tests/bl-liens-porte.test.js). Une facture de 100 € : deux lignes de 50 €.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
-- « position=numéro:origine:fait » de chaque endroit ; « - » : pas de numéro.
create or replace function pg_temp.lignes(p_f text) returns text language sql as $$
  select string_agg(coalesce(e."position"::text, e.rangee) || '=' || coalesce(e.numero, '-') || ':' || e.origine || ':' || (case when e.fait then 'fait' else 'non' end), ' | ' order by e."position" nulls last)
    from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.ligne(p_f text, p_pos int) returns uuid language sql as $$
  select l.id from public.lignes_facture_detail l where l.facture_id = pg_temp.id(p_f) and l."position" = p_pos $$;
create or replace function pg_temp.vu222(p_f text, p_pos int) returns bigint language sql as $$
  select e.ordre_vu from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) and e."position" = p_pos $$;
create or replace function pg_temp.choisir(p_f text, p_pos int, p_choix text, p_numero text default null) returns jsonb language sql as $$
  select public.choisir_bl(pg_temp.id(p_f), 'ligne', pg_temp.ligne(p_f, p_pos), p_choix, p_numero, pg_temp.vu222(p_f, p_pos)) $$;
create or replace function pg_temp.bon_entier(p_f text, p_bon text, p_choix text, p_numero text default null) returns jsonb language sql as $$
  select public.choisir_bl_bon(pg_temp.id(p_f), p_bon, p_choix, p_numero, (select max(e.ordre_vu) from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) and e.rangee = 'ligne'
    and (public.cle_bl_comparee(e.numero) = public.cle_bl_comparee(p_bon) or (e.choix = 'pas_de_bl' and public.cle_bl_comparee(e.bon_lu) = public.cle_bl_comparee(p_bon))))) $$;
create or replace function pg_temp.bons_de(p_f text) returns text language sql as $$
  select coalesce(string_agg(v.bon_numero || ':' || v.rang || ':' || coalesce(v.premiere_ligne || '-' || v.derniere_ligne, '-'), ' | ' order by v.rang), '-') from public.v_bons_facture v where v.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.somme(p_f text) returns text language sql as $$
  select s.morceaux || '/' || s.reste || '/' || coalesce(s.total_ht::text, '-') || '/' || coalesce(s.fait_ht::text, '-') from public.v_bl_factures_avancement s where s.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.n222() returns int language sql as $$ select count(*)::int from public.achats_bl_choix $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');

-- ------------------------------------------------------------------ 1.1
do $$ begin
  perform pg_temp.fa('A', pg_temp.bons('101', '102'));
  perform pg_temp.fa('B', null);
  perform pg_temp.egal(pg_temp.lignes('A'), '1=101:lu:non | 2=102:lu:non', '1.1 : chaque ligne porte le numéro lu');
  perform pg_temp.egal(pg_temp.lignes('B'), '1=-:a_choisir:non | 2=-:a_choisir:non', '1.1 : sans numéro lu, à choisir');
  perform pg_temp.egal(pg_temp.somme('B'), '2/2/100.00/-', '1.1 : facture sans bon cité, 0 fait');
  perform pg_temp.egal((select sens || ':' || raison from public.v_bl_lignes where facture_id = pg_temp.id('A') and "position" = 1), 'cite_sans_recu:pas_encore_recu', '1.1 : la ligne dit ce que dit le rapprochement');
end $$;

-- ------------------------------------------------------------------ 1.2 et 1.6
do $$
declare r jsonb; v_n int; v_avant text;
begin
  v_avant := pg_temp.lignes('A') || pg_temp.somme('A') || pg_temp.bons_de('A');
  r := pg_temp.choisir('A', 1, 'pas_de_bl');
  perform pg_temp.egal(r ->> 'resultat', 'ecrit', '1.2 : écrit');
  perform pg_temp.egal(pg_temp.lignes('A'), '1=-:pas_de_bl:fait | 2=102:lu:non', '1.2 : « Aucun BL » = ligne faite');
  perform pg_temp.egal(pg_temp.somme('A'), '2/1/100.00/50.00', '1.2 : « fait HT » monte du montant de la ligne');
  v_n := pg_temp.n222();
  -- 1.6 : double clic (même demande, ordre d'avant) : rien de plus ; ordre périmé : refus, rien d'écrit.
  r := public.choisir_bl(pg_temp.id('A'), 'ligne', pg_temp.ligne('A', 1), 'pas_de_bl', null, null);
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'ordre' = pg_temp.vu222('A', 1)::text), 'deja_fait:true', '1.6 : double clic');
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''ligne'', %L, ''defaut'', null, null)', pg_temp.id('A'), pg_temp.ligne('A', 1)), 'a_change');
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''ligne'', %L, ''defaut'', null, 999999)', pg_temp.id('A'), pg_temp.ligne('A', 1)), 'a_change');
  perform pg_temp.egal(pg_temp.n222(), v_n, '1.6 : rien d''écrit');
  -- Les demandes mal formées.
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''ligne'', null, ''pas_de_bl'', null, null)', pg_temp.id('A')), 'choix_interdit');
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''ligne'', %L, ''bl'', null, null)', pg_temp.id('A'), pg_temp.ligne('A', 1)), 'choix_interdit');
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''reste'', null, ''pas_de_bl'', null, null)', pg_temp.id('A')), 'endroit_inconnu');
  -- 227 (installée dans la base de test) : un numéro inconnu mais bien formé se saisit à la main ; seule une forme fausse est refusée.
  perform pg_temp.doit_echouer(format('select public.choisir_bl(%L, ''ligne'', %L, ''bl'', ''abc'', %s)', pg_temp.id('A'), pg_temp.ligne('A', 1), pg_temp.vu222('A', 1)), 'bl_numero_invalide');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix) values (%L, ''ligne'', %L, ''defaut'')', pg_temp.id('A'), pg_temp.ligne('A', 1)), 'bl_voie_refusee');
  perform pg_temp.choisir('A', 1, 'defaut');
  perform pg_temp.egal(pg_temp.lignes('A') || pg_temp.somme('A') || pg_temp.bons_de('A'), v_avant, '1.2 : « revenir » rend l''état d''avant');
end $$;

-- ------------------------------------------------------------------ 1.3
do $$ begin
  perform pg_temp.bl('b900', '900');
  perform pg_temp.bl('b901', '901', 'Fournisseur 9', '7100009');
  perform pg_temp.choisir('A', 2, 'bl', '900');
  perform pg_temp.egal(pg_temp.bons_de('A'), '101:1:1-1 | 900:3:2-2', '1.3 : le numéro choisi entre, après les cités ; le bon 102, quitté, sort');
  perform pg_temp.egal(pg_temp.lignes('A'), '1=101:lu:non | 2=900:choisi:non', '1.3 : ligne pas faite');
  perform pg_temp.egal(pg_temp.bon('A', '900'), 'propose:-:b900', '1.3 : proposé à valider');
  perform pg_temp.egal(pg_temp.seul('b900'), null, '1.3 : le BL n''est plus « sans facture »');
  perform pg_temp.lier('A', '900', 'b900');
  perform pg_temp.egal(pg_temp.lignes('A'), '1=101:lu:non | 2=900:choisi:fait', '1.3 : validé, la ligne est faite');
  perform pg_temp.egal(pg_temp.somme('A'), '2/1/100.00/50.00', '1.3 : la somme suit');
  -- Fournisseur différent : « cité sans reçu », lien forcé.
  perform pg_temp.choisir('A', 1, 'bl', '901');
  perform pg_temp.egal(pg_temp.bon('A', '901'), 'cite_sans_recu:fournisseur_different:b901', '1.3 : autre fournisseur');
  perform pg_temp.lier('A', '901', 'b901', true);
  perform pg_temp.egal(pg_temp.somme('A'), '2/0/100.00/100.00', '1.3 : lien forcé, faite');
end $$;

-- ------------------------------------------------------------------ 1.4
do $$
declare r jsonb; v_n int;
begin
  -- Lien validé : le changement est refusé (ligne et bon entier), rien d'écrit.
  v_n := pg_temp.n222();
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('A', 2, 'pas_de_bl')$q$, 'lien_a_defaire');
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('A', 2, 'defaut')$q$, 'lien_a_defaire');
  perform pg_temp.doit_echouer($q$select pg_temp.bon_entier('A', '900', 'pas_de_bl')$q$, 'MESSAGE:Défais d''abord le lien');
  perform pg_temp.egal(pg_temp.n222(), v_n, '1.4 : rien d''écrit');
  -- Bon entier, sans lien : il sort du « cité sans reçu » ; revenir le remet.
  perform pg_temp.fa('C', jsonb_build_array(jsonb_build_object('numero', '201', 'premiere_ligne', 1, 'derniere_ligne', 2)));
  perform pg_temp.egal(pg_temp.bon('C', '201'), 'cite_sans_recu:pas_encore_recu:-', '1.4 : avant');
  r := pg_temp.bon_entier('C', '201', 'pas_de_bl');
  perform pg_temp.egal(r ->> 'resultat', 'ecrit', '1.4 : écrit');
  perform pg_temp.egal(pg_temp.lignes('C'), '1=-:pas_de_bl:fait | 2=-:pas_de_bl:fait', '1.4 : toutes ses lignes');
  perform pg_temp.egal(pg_temp.bon('C', '201'), null, '1.4 : plus « cité sans reçu »');
  perform pg_temp.egal(pg_temp.bon_entier('C', '201', 'pas_de_bl') ->> 'resultat', 'deja_fait', '1.4 : double clic');
  perform pg_temp.egal(pg_temp.bon_entier('C', '201', 'defaut') ->> 'resultat', 'ecrit', '1.4 : revenir');
  perform pg_temp.egal(pg_temp.bon('C', '201') || ' ' || pg_temp.lignes('C'), 'cite_sans_recu:pas_encore_recu:- 1=201:lu:non | 2=201:lu:non', '1.4 : remis');
  -- Une seule ligne partie : le bon reste.
  perform pg_temp.choisir('C', 1, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.bons_de('C'), '201:1:1-2', '1.4 : il reste une ligne sur le bon');
  perform pg_temp.doit_echouer($q$select pg_temp.bon_entier('C', '777', 'pas_de_bl')$q$, 'bon_inconnu');
end $$;

-- ------------------------------------------------------------------ 1.10 : -2 et -002 sont un seul bon
do $$ begin
  perform pg_temp.fa('S', pg_temp.bons('10000001-002'));
  perform pg_temp.bl('s2', '10000001-2');
  perform pg_temp.choisir('S', 2, 'bl', '10000001-2');
  perform pg_temp.egal(pg_temp.bons_de('S'), '10000001-002:1:1-1', '1.10 : une seule rangée de bon');
  perform pg_temp.egal(pg_temp.lignes('S'), '1=10000001-002:lu:non | 2=10000001-002:choisi:non', '1.10 : le choix EST ce bon');
  perform pg_temp.egal((select count(*)::int from public.v_bl_lignes where facture_id = pg_temp.id('S')), 2, '1.10 : une rangée par ligne');
end $$;

-- ------------------------------------------------------------------ 1.11 : le tableau de bord (v_bl_facture)
do $$ begin
  perform pg_temp.fa('D', pg_temp.bons('301'));
  perform pg_temp.egal(pg_temp.compte('D'), '1/0/0/0.0/-/0', '1.11 : avant');
  perform pg_temp.bl('d900', '302');
  perform pg_temp.choisir('D', 2, 'bl', '302');
  perform pg_temp.egal(pg_temp.compte('D'), '2/0/1/0.0/-/0', '1.11 : le numéro choisi compte comme cité');
  perform pg_temp.fa('E', pg_temp.bons('401', '402'));
  perform pg_temp.choisir('E', 1, 'pas_de_bl');
  perform pg_temp.choisir('E', 2, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.compte('E'), '0/0/0/-/tous_sans_bl/0', '1.11 : tous « Aucun BL »');
  perform pg_temp.egal((select raison_texte from public.v_bl_facture where facture_id = pg_temp.id('E')), 'Tous les bons de cette facture sont « Aucun BL ».', '1.11 : la phrase');
  perform pg_temp.egal(pg_temp.compte('B'), '0/0/0/-/aucun_bl_cite/0', '1.11 : les autres raisons gardées');
end $$;

-- ------------------------------------------------------------------ 1.5 : les montants comme le chantier (avoir, lignes négatives, reste, facture sans ligne)
reset role;
create or replace function pg_temp.fm(p_nom text, p_type text, p_ht numeric, p_lignes jsonb) returns void language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, fichier_path)
  values ('Fournisseur 1', p_nom, date '2032-03-10', p_ht, 0, p_ht, p_type, jsonb_build_object('numero', p_nom), 'factures/' || p_nom || '.pdf') returning id into v_f;
  if p_lignes is not null then perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n'); end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into p157 values (p_nom, v_f);
end $$;
do $$ begin execute format('grant execute on function %s to public', 'pg_temp.fm(text, text, numeric, jsonb)'::regprocedure); end $$;
set role porte;
do $$ begin
  perform pg_temp.fm('AV', 'avoir', 100, '[{"designation":"A","quantite":1,"montant_ht":-60.005},{"designation":"B","quantite":1,"montant_ht":-30}]');
  perform pg_temp.fm('NEG', 'facture', 100, '[{"designation":"A","quantite":1,"montant_ht":130},{"designation":"Remise","quantite":1,"montant_ht":-20}]');
  perform pg_temp.fm('VIDE', 'facture', 80, null);
  perform pg_temp.egal((select count(*)::int from (
      select e.facture_id, e.rangee, e.ligne_id, e.montant_ht from public.v_bl_endroits e
      except
      select a.facture_id, a.rangee, a.ligne_id, sum(a.part_montant_ht) from public.v_affectation_lignes a group by a.facture_id, a.rangee, a.ligne_id) x), 0, '1.5 : mêmes montants et signes que la vue 100');
  perform pg_temp.egal(pg_temp.somme('NEG'), '3/3/100.00/-', '1.5 : ligne négative et reste');
  perform pg_temp.egal(pg_temp.somme('VIDE'), '1/1/80.00/-', '1.5 : facture sans ligne');
  perform public.choisir_bl(pg_temp.id('VIDE'), 'toute_la_facture', null, 'pas_de_bl', null, null);
  perform pg_temp.egal(pg_temp.somme('VIDE'), '1/0/80.00/80.00', '1.5 : « Aucun BL » sur la facture sans ligne');
  perform public.choisir_bl(pg_temp.id('NEG'), 'reste', null, 'pas_de_bl', null, null);
  perform pg_temp.egal(pg_temp.somme('NEG'), '3/2/100.00/-10.00', '1.5 : « Aucun BL » sur le reste');
end $$;

-- ------------------------------------------------------------------ Facture rejetée, archivée, de test : lecture seule
do $$ begin
  perform pg_temp.fa('T1', pg_temp.bons('501')); perform pg_temp.fa('T2', pg_temp.bons('502')); perform pg_temp.fa('T3', pg_temp.bons('503'));
  perform public.marquer_test_facture(pg_temp.id('T1'), true, 'alice@exemple.test');
  perform public.rejeter_facture(pg_temp.id('T2'), 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.hors(format('update public.factures_identite set archive_le = now(), archive_par = ''alice@exemple.test'' where id = %L', pg_temp.id('T3')));
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('T1', 1, 'pas_de_bl')$q$, 'facture_de_test');
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('T2', 1, 'pas_de_bl')$q$, 'facture_refusee');
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('T3', 1, 'pas_de_bl')$q$, 'facture_archivee');
end $$;

-- ------------------------------------------------------------------ 1.7 : n8n, robots, personne inconnue ; un autre espace
do $$ begin
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('C', 2, 'pas_de_bl')$q$, 'voie_refusee');
  perform set_config('app.par_ou', 'robot:regles', false);
  perform pg_temp.doit_echouer($q$select pg_temp.choisir('C', 2, 'pas_de_bl')$q$, 'voie_refusee');
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'inconnu', false);
  perform pg_temp.doit_echouer($q$select public.choisir_bl(pg_temp.id('C'), 'reste', null, 'pas_de_bl', null, null)$q$, 'personne_obligatoire');
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
end $$;
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.choisir_bl(uuid, text, uuid, text, text, bigint)', 'EXECUTE')
      or has_function_privilege(r, 'public.choisir_bl_bon(uuid, text, text, text, bigint)', 'EXECUTE') or has_table_privilege(r, 'public.achats_bl_choix', 'INSERT'), false, '1.7 : ' || r || ' n''écrit pas');
  end loop;
end $$;
select pg_temp.devant('espace-b');
do $$ begin perform pg_temp.egal((select count(*)::int from public.v_bl_endroits) + pg_temp.n222(), 0, '1.7 : un autre espace ne voit rien'); end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 1.8 : la relecture ne fait rien perdre
do $$ begin
  perform pg_temp.fa('R', pg_temp.bons('601', '602'));
  perform pg_temp.fa('R0', pg_temp.bons('603'));
  perform pg_temp.choisir('R', 1, 'pas_de_bl');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('R')) and not public.facture_a_lignes_affectees(pg_temp.id('R0')), true, '1.8 : un choix retient la relecture');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne('R', 1)) || ':' || coalesce(public.ligne_lue_touchee(pg_temp.ligne('R', 2)), '-'), 'bl:-', '1.8 bis : la ligne avec choix, raison « bl »');
end $$;
reset role;
do $$ begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, ''[{"designation":"Z","quantite":1,"montant_ht":100}]'', ''n8n'')', pg_temp.id('R')), 'lignes_affectees_a_la_main');
  perform public.remplacer_lignes_facture(pg_temp.id('R0'), '[{"designation":"Z","quantite":1,"montant_ht":100}]', 'n8n');   -- sans choix : la ligne s'archive
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.achats_bl_choix', 'SELECT'), true, '1.8 bis : ' || r || ' lit les choix (les gardes tournent avec ses droits)');
  end loop;
end $$;
set role robot_lecture;
do $$ begin perform public.facture_a_lignes_affectees(pg_temp.id('R0')); perform public.ligne_lue_touchee(pg_temp.id('R0')); end $$;
reset role;
select pg_temp.devant('espace-a');
set role porte;
-- Un choix revenu au départ, ou posé par la règle, ne retient pas.
do $$ begin
  perform pg_temp.choisir('R', 1, 'defaut');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('R')), false, '1.8 : revenu au départ');
  perform pg_temp.hors(format('alter table public.achats_bl_choix disable trigger user; insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix, pose_par) values (%L, ''ligne'', %L, ''pas_de_bl'', ''regle''); alter table public.achats_bl_choix enable trigger user', pg_temp.id('R'), pg_temp.ligne('R', 2)));
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('R')), false, '1.8 : un choix de la règle se repose après la relecture');
end $$;

-- ------------------------------------------------------------------ 1.12 : un choix sur le « reste » ou sur la facture entière protège la facture à la relecture, comme sur une ligne
-- La relecture ordinaire (remplacer_lignes_facture, robot n8n) : « ok » ou le code du refus. La relecture par le code (141) : le scan relu puis le remplacement, sous le rôle de lecture.
create or replace function pg_temp.relire_n8n(p_f text, p_ht numeric) returns text language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  begin
    perform public.remplacer_lignes_facture(pg_temp.id(p_f), jsonb_build_array(jsonb_build_object('designation', 'Z', 'quantite', 1, 'montant_ht', p_ht)), 'n8n');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
create or replace function pg_temp.relire_code(p_f text, p_ht numeric) returns text language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  select * into s from public.scan_affiche_facture(pg_temp.id(p_f));
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('relecture:facture', pg_temp.id(p_f) || '/' || s.id, pg_temp.id(p_f), s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur,
            s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction);
    perform public.relecture_code_remplacer_lignes(pg_temp.id(p_f), jsonb_build_array(jsonb_build_object('designation', 'Z', 'quantite', 1, 'montant_ht', p_ht)), 'robot:lecture');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
create or replace function pg_temp.etat_lignes(p_f text) returns text language sql as $$
  select coalesce(string_agg(l.designation, ',' order by l."position"), '-') from public.lignes_facture_lues l where l.facture_id = pg_temp.id(p_f) and l.archive_le is null $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
do $$
declare v_cas record;
begin
  perform pg_temp.bl('v700', '700');
  -- nom, endroit, choix, numéro, HT, lignes avant
  for v_cas in select * from (values
      ('P1', 'toute_la_facture', 'pas_de_bl', null::text, 80, null::jsonb, '-'),
      ('P2', 'toute_la_facture', 'bl', '700', 80, null, '-'),
      ('P3', 'reste', 'pas_de_bl', null, 100, '[{"designation":"A","quantite":1,"montant_ht":90}]'::jsonb, 'A'),
      ('P4', 'reste', 'bl', '700', 100, '[{"designation":"A","quantite":1,"montant_ht":90}]', 'A')) as c(nom, endroit, choix, numero, ht, lignes, avant) loop
    perform pg_temp.fm(v_cas.nom, 'facture', v_cas.ht, v_cas.lignes);
    perform public.choisir_bl(pg_temp.id(v_cas.nom), v_cas.endroit, null, v_cas.choix, v_cas.numero, null);
    perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id(v_cas.nom)), true, '1.12 ' || v_cas.nom || ' : le choix retient la relecture');
    perform pg_temp.egal(pg_temp.relire_n8n(v_cas.nom, v_cas.ht), 'lignes_affectees_a_la_main', '1.12 ' || v_cas.nom || ' : relecture ordinaire refusée');
    perform pg_temp.egal(pg_temp.relire_code(v_cas.nom, v_cas.ht), 'lignes_affectees_a_la_main', '1.12 ' || v_cas.nom || ' : relecture par le code refusée');
    perform pg_temp.egal(pg_temp.etat_lignes(v_cas.nom), v_cas.avant, '1.12 ' || v_cas.nom || ' : rien de remplacé');
    -- Revenu au départ : plus rien ne retient.
    perform public.choisir_bl(pg_temp.id(v_cas.nom), v_cas.endroit, null, 'defaut', null,
      (select e.ordre_vu from public.v_bl_endroits e where e.facture_id = pg_temp.id(v_cas.nom) and e.rangee = v_cas.endroit));
    perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id(v_cas.nom)), false, '1.12 ' || v_cas.nom || ' : revenu au départ');
    perform pg_temp.egal(case when v_cas.nom in ('P1', 'P3') then pg_temp.relire_code(v_cas.nom, v_cas.ht) else pg_temp.relire_n8n(v_cas.nom, v_cas.ht) end, 'ok', '1.12 ' || v_cas.nom || ' : la relecture passe');
    perform pg_temp.egal(pg_temp.etat_lignes(v_cas.nom), 'Z', '1.12 ' || v_cas.nom || ' : lignes remplacées');
  end loop;
  -- Un choix posé par la règle se repose : il ne retient rien.
  perform pg_temp.fm('P5', 'facture', 80, null);
  perform pg_temp.hors(format('alter table public.achats_bl_choix disable trigger user; insert into public.achats_bl_choix (facture_id, endroit, choix, pose_par) values (%L, ''toute_la_facture'', ''pas_de_bl'', ''regle''); alter table public.achats_bl_choix enable trigger user', pg_temp.id('P5')));
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('P5')), false, '1.12 : un choix de la règle ne retient pas');
  perform pg_temp.egal(pg_temp.relire_code('P5', 80), 'ok', '1.12 : la relecture par le code passe');
end $$;

-- ------------------------------------------------------------------ 1.13 : seul un endroit qui existe ENCORE retient (un « reste » disparu ne bloque plus)
do $$ begin
  -- Deux lignes (le refus ne doit pas apparaître à la deuxième ligne archivée) ; le total corrigé à la main fait disparaître le reste.
  perform pg_temp.fm('S1', 'facture', 100, '[{"designation":"A","quantite":1,"montant_ht":45},{"designation":"B","quantite":1,"montant_ht":45}]');
  perform pg_temp.fm('S2', 'facture', 100, '[{"designation":"A","quantite":1,"montant_ht":45},{"designation":"B","quantite":1,"montant_ht":45}]');
  perform public.choisir_bl(pg_temp.id('S1'), 'reste', null, 'pas_de_bl', null, null);
  perform public.choisir_bl(pg_temp.id('S2'), 'reste', null, 'pas_de_bl', null, null);
  perform public.corriger_champ(pg_temp.id('S1'), 'montant_ht', '90', 'erreur_de_lecture', 'alice@exemple.test');
  perform public.corriger_champ(pg_temp.id('S2'), 'montant_ht', '90', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('S1')), false, '1.13 : le reste disparu ne retient plus');
  perform pg_temp.egal(pg_temp.relire_n8n('S1', 90), 'ok', '1.13 : relecture ordinaire');
  perform pg_temp.egal(pg_temp.relire_code('S2', 100), 'ok', '1.13 : relecture par le code');   -- le scan relu garde le total LU (100), la correction reste en vigueur
  perform pg_temp.egal(pg_temp.etat_lignes('S1') || pg_temp.etat_lignes('S2'), 'ZZ', '1.13 : lignes remplacées');
  -- Le reste revenu : le choix, resté en base, retient de nouveau. Les rôles qui lancent la garde savent la jouer avec un choix en cours.
  perform pg_temp.fm('S3', 'facture', 100, '[{"designation":"A","quantite":1,"montant_ht":90}]');
  perform public.choisir_bl(pg_temp.id('S3'), 'reste', null, 'pas_de_bl', null, null);
  perform public.corriger_champ(pg_temp.id('S3'), 'montant_ht', '90', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('S3')), false, '1.13 : disparu');
  perform public.corriger_champ(pg_temp.id('S3'), 'montant_ht', '100', 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('S3')), true, '1.13 : revenu');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_lecture'] loop
    execute format('set role %I', r);
    perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('S3')), true, '1.13 : ' || r || ' joue la garde');
    reset role;
  end loop;
end $$;
set role porte;

-- ------------------------------------------------------------------ 1.9 : rejouée deux fois, retour arrière
reset role;
create or replace function pg_temp.photo222() returns text language sql as $$
  select md5(string_agg(x, '|' order by x)) from (
    select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') as x from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('choisir_bl', 'choisir_bl_bon', 'bl_bons_en_vigueur', 'facture_a_lignes_affectees', 'ligne_lue_touchee', 'achats_bl_choix_relecture_garde', 'bl_choix_hors_ligne')
    union all select c.relname || pg_get_viewdef(c.oid) || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace
       and c.relname in ('v_bons_facture', 'v_bl_facture', 'v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement')
    union all select pg_get_triggerdef(g.oid) from pg_trigger g where g.tgname = 'achats_bl_choix_relecture_garde') y $$;
\ir ../scripts/248-revenir.sql   -- 248 (installée dans la base de test) redéfinit la garde et la relecture de 222 : son retour arrière se joue avant
\ir ../scripts/246-revenir.sql   -- 246 lit les vues des bons : son retour arrière se joue avant (fiche d'un bon : test 246_fiche_bon.sql)
\ir ../scripts/242-revenir.sql   -- 242 aussi, avant 179 et 157
\ir ../scripts/235-revenir.sql   -- 235 lit le rapprochement : son retour arrière se joue avant
\ir ../scripts/227-revenir.sql   -- la photo est celle de 222 seule (227, installée dans la base de test, redéfinit la vue des comptes)
\ir ../migrations/230_vues_plus_rapides.sql  -- 230 reste en place sur la photo : chaque rejeu de 222 la rejoue ensuite
create temp table photo_222 as select pg_temp.photo222() as avant, (select count(*) from public.achats_bl_choix) as n;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/230_vues_plus_rapides.sql  -- 230 réécrit v_bl_facture : un rejeu va jusqu'à la dernière migration
do $$ begin perform pg_temp.egal(pg_temp.photo222(), (select avant from photo_222), '1.9 : rejouée deux fois, aucune différence'); end $$;
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/222-revenir.sql
\ir ../scripts/222-revenir.sql
select pg_temp.devant('espace-a');   -- les lignes se comptent dans le même contexte qu'avant (sécurité par ligne, « comme Cloud SQL »)
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_bl_endroits') is null and to_regprocedure('public.choisir_bl(uuid, text, uuid, text, text, bigint)') is null
    and to_regprocedure('public.achats_bl_choix_relecture_garde()') is null and to_regprocedure('public.bl_choix_hors_ligne(uuid)') is null, true, '1.9 : retour arrière');
  perform pg_temp.egal((select count(*) from public.achats_bl_choix), (select n from photo_222), '1.9 : les lignes restent');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_bons_facture'::regclass), 'bl_bons_en_vigueur') + strpos(pg_get_functiondef('public.ligne_lue_touchee(uuid)'::regprocedure), 'achats_bl_choix')
    + strpos(pg_get_functiondef('public.facture_a_lignes_affectees(uuid)'::regprocedure), 'achats_bl_choix'), 0, '1.9 : les textes d''avant');
end $$;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/230_vues_plus_rapides.sql
do $$ begin perform pg_temp.egal(pg_temp.photo222(), (select avant from photo_222), '1.9 : réinstallée'); end $$;

-- 179 puis 181 rejouées avec 222 installée, puis 222 : tout revient.
\ir ../migrations/179_bons_deja_factures.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/230_vues_plus_rapides.sql
do $$ begin perform pg_temp.egal(pg_temp.photo222(), (select avant from photo_222), '1.9 : 179 et 181 rejouées puis 222, photo identique'); end $$;

-- Un retour arrière plus ancien joué SEUL est refusé tant que 222 est là (sinon la protection « bl » partirait sans le dire).
begin;
\set ON_ERROR_STOP off
\ir ../scripts/181-revenir.sql
select 1;
\set refuse :ERROR
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(:'refuse'::boolean, true, '181-revenir seul est refusé');
begin;
\set ON_ERROR_STOP off
\ir ../scripts/179-revenir.sql
select 1;
\set refuse :ERROR
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(:'refuse'::boolean, true, '179-revenir seul est refusé');
begin;
\set ON_ERROR_STOP off
\ir ../scripts/157-revenir.sql
select 1;
\set refuse :ERROR
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(:'refuse'::boolean, true, '157-revenir seul est refusé');
begin;
\set ON_ERROR_STOP off
\ir ../scripts/141-revenir.sql
select 1;
\set refuse :ERROR
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(:'refuse'::boolean, true, '141-revenir seul est refusé');
do $$ begin perform pg_temp.egal(pg_temp.photo222(), (select avant from photo_222), 'refus : rien n''a changé'); end $$;
