-- 140 : RELIRE PAR LE CODE TOUTE FACTURE (brief B6b). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses personne1@exemple.fr et personne2@exemple.fr,
-- « Fournisseur Relu », lignes « L1 » à 100 €). Ces tests portent sur la MÉCANIQUE (droits, états, ce qui est gardé ou remplacé, journal) : ils ne disent RIEN de la qualité
-- d'une lecture. Chaque message d'erreur commence par le numéro du critère du brief (R1 à R9, R18, R19).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur), y compris après 128 et 004 (règles de rejeu de l'en-tête).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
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
create temp table p140 (nom text primary key, id uuid);
grant select, insert, update on p140 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p140 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p140 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7140001' else '7140002' end)
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 10..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Une ligne anonyme : « L1 », quantité q, prix p.
create or replace function pg_temp.lg(p_ref text, p_q numeric, p_prix numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', 'L1 ' || p_ref, 'quantite', p_q, 'unite', 'u', 'prix_unitaire_ht', p_prix, 'montant_ht', p_q * p_prix, 'taux_tva', 20)
$$;
-- fa(nom, lignes) : une facture « à traiter » de 100 € HT lue par le robot de n8n (lignes données, ou aucune).
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb default null, p_plus jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Relu', p_nom, current_date - 3, 100, 20, 120, 'factures/' || p_nom || '.pdf',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) || p_plus)
  returning id into v_f;
  if p_lignes is not null then
    perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
end $$;
-- relire(facture, clés ajoutées, type, scan copié) : la relecture par le code écrit son scan sous le rôle de lecture (voie robot:lecture). Rend 'ok' ou le code du refus.
create or replace function pg_temp.relire(p_f uuid, p_plus jsonb default '{}'::jsonb, p_type text default null, p_ref uuid default null, p_montant numeric default null,
                                          p_par_ou text default 'robot:lecture') returns text language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  select * into s from public.scan_affiche_facture(p_f);
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', p_par_ou, false);
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('relecture:facture', p_f || '/' || coalesce(p_ref, s.id), p_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
            s.date_facture, coalesce(p_montant, s.montant_ht), s.montant_tva, s.montant_ttc, coalesce(p_type, s.type_document), s.extraction || p_plus);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
-- remplacer(facture, lignes) : relecture_code_remplacer_lignes sous le rôle de lecture. Rend le jsonb, ou {"refus": code}.
create or replace function pg_temp.remplacer(p_f uuid, p_lignes jsonb, p_role text default 'robot_lecture', p_par_ou text default 'robot:lecture') returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb; v_d text;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', p_par_ou, false);
  execute format('set role %I', p_role);
  begin
    v_r := public.relecture_code_remplacer_lignes(p_f, p_lignes, 'robot:lecture');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_r := jsonb_build_object('refus', coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate));
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
-- relier(facture) : relier_lignes_relues sous la porte, voie routine.
create or replace function pg_temp.relier(p_f uuid, p_role text default 'porte', p_par_ou text default 'robot:routine') returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb; v_d text;
begin
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', p_par_ou, false);
  execute format('set role %I', p_role);
  begin
    v_r := public.relier_lignes_relues(p_f);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_r := jsonb_build_object('refus', coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate));
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
create or replace function pg_temp.actives(p_f uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is null $$;
create or replace function pg_temp.archivees(p_f uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is not null $$;
create or replace function pg_temp.nb_scans(p_f uuid) returns int language sql as $$
  select count(*)::int from public.factures_scans s where s.facture_id = p_f $$;
-- L'empreinte des tables qu'une relecture ne doit JAMAIS écrire (décisions, identité, corrections, affectations, négociations).
create or replace function pg_temp.empreinte() returns text language sql as $$
  select md5(coalesce((select string_agg(to_jsonb(d)::text, '|' order by d.id) from public.factures_decisions d), '')
          || coalesce((select string_agg(to_jsonb(i)::text, '|' order by i.id) from public.factures_identite i), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.factures_corrections c), '')
          || coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.affectations_achats a), '')
          || coalesce((select string_agg(to_jsonb(h)::text, '|' order by h.id) from public.decisions_hausses h), '')
          || coalesce((select string_agg(to_jsonb(t)::text, '|' order by t.id) from public.contestations t), ''))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Préparation : un fournisseur, une agence, un chantier ; des factures dans chaque état
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid; v_four uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_espace()), null, 'Fournisseur Relu', 'Agence Relu', 'Ville Relu', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('AG', v_ag);
  perform pg_temp.garder('FOUR', v_four);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier Relu', null, 'Client Relu', 'Adresse Relu', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  -- A : facture dont l'agence est choisie (une ligne de 100 €, reliée à son article à la décision) ; affectée EN ENTIER au chantier (le cadre de la décision).
  perform pg_temp.fa('A', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('A'));
  -- B : une autre facture dont l'agence est choisie (pour le type).
  perform pg_temp.fa('B', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('B'));
  -- R : facture rejetée.
  perform pg_temp.fa('R', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform public.rejeter_facture(pg_temp.id('R'), 'doublon', null, pg_temp.id('A'), 'a_valider', current_setting('app.utilisateur'));
  -- X : facture dont l'agence est choisie, puis archivée.
  perform pg_temp.fa('X', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('X'));
  -- L'archivage n'existe plus (117) : une facture archivée AVANT 117 est simulée en coupant le déclencheur le temps d'une ligne (données de test seulement).
  alter table public.factures_identite disable trigger aa_fin_archivage;
  update public.factures_identite set archive_le = now() where id = pg_temp.id('X');
  alter table public.factures_identite enable trigger aa_fin_archivage;
  -- T : facture à traiter ; C : à traiter avec une correction d'en-tête en vigueur ; V : à traiter sans aucune ligne.
  perform pg_temp.fa('T', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.fa('C', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform public.corriger_champ(pg_temp.id('C'), 'montant_tva', '19', 'erreur_de_lecture', current_setting('app.utilisateur'));
  perform pg_temp.fa('V');
  perform pg_temp.egal(public.statut_de_facture(pg_temp.id('A'))::text, 'acceptee', 'préparation : A décidée');
  perform pg_temp.egal(public.statut_de_facture(pg_temp.id('R'))::text, 'refusee', 'préparation : R rejetée');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                         where l.facture_id = pg_temp.id('A') and a.archive_le is null), 1, 'préparation : la ligne de A est reliée à son article');
end $$;

-- La valeur de bons_de_facture AVANT toute relecture (comparée en R2).
create temp table b140 as select (select count(*)::int from public.bons_de_facture(pg_temp.id('A'))) as n;
grant select on b140 to public;

-- ------------------------------------------------------------------ R1 : un scan conforme entre dans les cinq cas ; un scan non conforme est refusé
do $$
declare n text;
begin
  foreach n in array array['A', 'R', 'X', 'T', 'C'] loop
    perform pg_temp.egal(pg_temp.relire(pg_temp.id(n)), 'ok', 'R1 : le scan conforme de la facture ' || n || ' entre');
    perform pg_temp.egal((select s.source_nom from public.scan_affiche_facture(pg_temp.id(n)) s), 'relecture:facture', 'R1 : le scan relu est le scan affiché de ' || n);
  end loop;
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{}', null, null, 101), 'relecture_refusee', 'R1 : en-tête modifié (HT) : refusé');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{}', null, (select s.id from public.factures_scans s where s.facture_id = pg_temp.id('T') order by s.rang limit 1)),
    'relecture_refusee', 'R1 : source_ref = un scan qui n''est plus le scan affiché : refusé');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{}', null, (select s.id from public.factures_scans s where s.facture_id = pg_temp.id('A') order by s.rang desc limit 1)),
    'relecture_refusee', 'R1 : source_ref = le scan d''une autre facture : refusé');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{}', null, null, null, 'ecran'), 'relecture_refusee', 'R1 : autre voie que robot:lecture : refusé');
end $$;
-- 138 installée (déclencheurs zy_controles_* sur factures_scans et lignes_facture_lues) : une relecture par le code sous le rôle de lecture PASSE, et le déclencheur ajoute une
-- demande de contrôle (file factures_controles_a_refaire, raison « scan », puis « lignes_lues » au remplacement des lignes).
do $$
declare f uuid; n0 int; n1 int; n2 int; r jsonb;
begin
  perform pg_temp.egal(to_regclass('public.factures_controles_a_refaire') is not null, true, '138 : la migration 138 est installée pendant ce test');
  f := pg_temp.fa('K138', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  n0 := (select count(*)::int from public.factures_controles_a_refaire d where d.facture_id = f);
  perform pg_temp.egal(pg_temp.relire(f), 'ok', '138 : la relecture par le code passe avec 138 installée');
  n1 := (select count(*)::int from public.factures_controles_a_refaire d where d.facture_id = f and d.raison = 'scan');
  perform pg_temp.egal(n1 >= 1, true, '138 : une demande de contrôle « scan » est ajoutée pour la facture relue');
  r := pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25)));
  perform pg_temp.egal(r ->> 'refus', null, '138 : le remplacement des lignes passe avec 138 installée');
  n2 := (select count(*)::int from public.factures_controles_a_refaire d where d.facture_id = f and d.raison = 'lignes_lues');
  perform pg_temp.egal(n2 >= 1, true, '138 : une demande de contrôle « lignes_lues » est ajoutée au remplacement');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire d where d.facture_id = f) > n0, true, '138 : la file a grandi (ajout seul)');
end $$;
-- Autre rôle : la porte (ou n8n) ne peut pas écrire un scan de relecture.
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id, montant_ht) values (''relecture:facture'', %L, %L, 100)',
    pg_temp.id('T') || '/' || gen_random_uuid(), pg_temp.id('T')), null);
end $$;
reset role;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ R2 : le copie_le du scan copié ; le scan relu est affiché, facture décidée comprise ; un courriel arrivé après la décision ne l'est pas
do $$
declare f uuid := pg_temp.id('A'); v_nouveau record; v_copie record;
begin
  select * into v_nouveau from public.factures_scans s where s.facture_id = f order by s.rang desc limit 1;
  select * into v_copie from public.factures_scans s where s.id = right(v_nouveau.source_ref, 36)::uuid;
  perform pg_temp.egal(v_nouveau.copie_le, v_copie.copie_le, 'R2 : facture décidée : le scan relu porte le copie_le du scan copié');
  perform pg_temp.egal((select s.id from public.scan_affiche_facture(f) s), v_nouveau.id, 'R2 : scan_affiche_facture rend le scan relu');
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(f)), (select b.n from b140 b), 'R2 : bons_de_facture rend la même chose qu''avant la relecture');
  -- Un scan de courriel arrivé APRÈS la décision (même facture) reste sans effet sur le scan affiché.
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Relu', 'A', current_date - 3, 77, 0, 77, jsonb_build_object('numero', 'A', 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())));
  reset role;
  perform pg_temp.egal((select s.id from public.scan_affiche_facture(f) s), v_nouveau.id, 'R2 : un courriel arrivé après la décision ne devient pas le scan affiché');
  perform pg_temp.egal((select f2.montant_ht from public.factures f2 where f2.id = f), 100::numeric, 'R2 : la vue factures garde le montant du scan affiché');
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ R3 : les douze clés libres passent ; une autre clé modifiée est refusée
do $$
begin
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), jsonb_build_object('bons', '[{"numero":"BL1","vehicule":"V","carte":"C","heure":"10:00"}]'::jsonb, 'prix_catalogue', '[]'::jsonb,
    'eco_unitaires', '[]'::jsonb, 'lignes_lues', 1, 'regle_fournisseur', 'aucune', 'relecture', '{"lecture":"code"}'::jsonb, 'contact_fournisseur', '{"telephone":"0000"}'::jsonb,
    'remises_par_unite', '[]'::jsonb, 'frais_imprimes', '[]'::jsonb, 'totaux_imprimes', '{"ht":100}'::jsonb, 'prix_nets_imprimes', '[]'::jsonb, 'mentions_imprimees', '[]'::jsonb)), 'ok', 'R3 : les douze clés libres passent');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{"autre_cle":1}'::jsonb), 'relecture_refusee', 'R3 : une autre clé modifiée est refusée');
end $$;

-- ------------------------------------------------------------------ R4 : une correction d'en-tête posée avant gagne toujours ; « remettre la valeur lue » rend la valeur du scan relu
do $$
declare f uuid := pg_temp.id('C');
begin
  perform pg_temp.egal((select x.montant_tva from public.factures x where x.id = f), 19::numeric, 'R4 : la correction posée avant la relecture gagne');
  set role porte;
  perform public.revenir_valeur_lue(f, null, 'montant_tva', null, current_setting('app.utilisateur'));
  reset role;
  perform pg_temp.egal((select x.montant_tva from public.factures x where x.id = f), 20::numeric, 'R4 : remettre la valeur lue rend la valeur du scan relu');
end $$;

-- ------------------------------------------------------------------ R4b : le type
do $$
declare f uuid := pg_temp.id('B'); v_l uuid; e text;
begin
  -- (1) facture dont l'agence est choisie, type lu différent : le scan relu porte le nouveau type, aucune ligne archivée.
  perform pg_temp.egal(pg_temp.relire(f, '{"relecture":{"type_change":true,"type_avant":"facture","type_apres":"avoir"}}'::jsonb, 'avoir'), 'ok', 'R4b (1) : le type change');
  perform pg_temp.egal((select s.type_document from public.scan_affiche_facture(f) s), 'avoir', 'R4b (1) : le scan affiché porte le nouveau type');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R4b (1) : aucune ligne archivée');
  -- Sans la marque type_change : refusé.
  perform pg_temp.egal(pg_temp.relire(f, '{"relecture":{"lecture":"code"}}'::jsonb, 'facture'), 'relecture_refusee', 'R4b : un autre type sans type_change est refusé');
  -- (2) avec une réponse de chantier sur une ligne : le type change quand même.
  select l.id into v_l from public.lignes_facture_lues l where l.facture_id = pg_temp.id('T') and l.archive_le is null;
  perform public.affecter_facture(pg_temp.id('T'), 'ou', 'ligne', null, v_l, 1, 'chantier', pg_temp.id('CH'), null, null,
    (select e2.ordre from public.v_affectation_endroits e2 where e2.facture_id = pg_temp.id('T') and e2.question = 'ou' and e2.niveau = 'ligne' and e2.ligne_id = v_l), null,
    current_setting('app.utilisateur'));
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('T')), true, 'R4b (2) : préparation : une ligne a son chantier');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('T'), '{"relecture":{"type_change":true}}'::jsonb, 'avoir'), 'ok', 'R4b (2) : le type change malgré la réponse de ligne');
  -- (3) une correction du type (en vigueur puis annulée) : refusé dans les deux cas.
  perform pg_temp.fa('TY', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform public.corriger_champ(pg_temp.id('TY'), 'type_document', 'facture', 'erreur_de_lecture', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('TY'), '{"relecture":{"type_change":true}}'::jsonb, 'avoir'), 'relecture_refusee', 'R4b (3) : correction du type en vigueur : refusé');
  set role porte;
  perform public.revenir_valeur_lue(pg_temp.id('TY'), null, 'type_document', null, current_setting('app.utilisateur'));
  reset role;
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('TY'), '{"relecture":{"type_change":true}}'::jsonb, 'avoir'), 'relecture_refusee', 'R4b (3) : correction du type annulée : refusé quand même');
end $$;

-- ------------------------------------------------------------------ R4c / R5 : les lignes, sur une facture à traiter ET une facture dont l'agence est choisie
do $$
declare f uuid; r jsonb; v_avant text := pg_temp.empreinte(); v_scan uuid; v_art uuid;
begin
  -- R5 + R4c (1) : A (décidée) : anciennes lignes qui font le total ; nouvelles justes au centime, quantité et prix différents : remplacées ; le lien est reporté (même clé).
  f := pg_temp.id('A');
  select a.article_fournisseur_id into v_art from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = f and a.archive_le is null;
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R5 : scan relu (le serveur écrit le scan puis les lignes dans la même transaction)');
  v_scan := (select s.id from public.scan_affiche_facture(f) s);
  r := pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25)));
  perform pg_temp.egal(r ->> 'refus', null, 'R5 : facture décidée : pas de refus');
  perform pg_temp.egal((r ->> 'archivees')::int, 1, 'R5 : l''ancienne ligne est archivée');
  perform pg_temp.egal((r ->> 'posees')::int, 1, 'R5 : la nouvelle ligne est posée');
  perform pg_temp.egal((r ->> 'liens_reportes')::int, 1, 'R5 : le lien est reporté par la clé (référence, désignation, unité)');
  perform pg_temp.egal(pg_temp.archivees(f), 1, 'R5 : l''ancienne ligne est encore là, archivée (jamais supprimée)');
  perform pg_temp.egal((select l.scan_id from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null), v_scan, 'R5 : nouvelle ligne avec scan_id = le scan relu');
  perform pg_temp.egal((select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                         where l.facture_id = f and l.archive_le is null and a.archive_le is null), v_art, 'R5 : même article');
  perform pg_temp.egal(pg_temp.empreinte(), v_avant, 'R5 : décisions, identité, corrections, affectations, hausses, contestations : rien d''écrit');
  -- R4c (2) : une référence différente : remplacées (la nouvelle ligne reste sans article : la clé ne correspond pas).
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R4c (2) : nouveau scan relu');
  r := pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R9', 4, 25)));
  perform pg_temp.egal((r ->> 'sans_article')::int, 1, 'R4c (2) : une référence différente : ligne posée sans article');
  -- R4c (5) : nouvelles lignes qui ne font pas le total : refus, rien d'archivé.
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R4c (5) : nouveau scan relu');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 50))) ->> 'refus', 'lecture_pas_juste', 'R4c (5) : pas le total : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 2, 'R4c (5) : rien d''archivé de plus');
  -- R4c (3) : anciennes lignes qui ne font pas le total (C) : remplacées.
  f := pg_temp.id('C');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 50), pg_temp.lg('R2', 1, 50))) ->> 'posees', '2', 'R4c (1)/(3) : facture à traiter : remplacées');
  -- R4c (4) : aucune ancienne ligne (V) : posées.
  f := pg_temp.id('V');
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R4c (4) : scan relu');
  r := pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 100)));
  perform pg_temp.egal(((r ->> 'archivees')::int, (r ->> 'posees')::int), (0, 1), 'R4c (4) : aucune ancienne ligne : posées');
  -- Une seule fois par scan relu : un second appel sur le MÊME scan est refusé, rien d'archivé de plus.
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 2, 50))) ->> 'refus', 'relecture_refusee', 'R4c : un second remplacement sur le même scan relu : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R4c : second remplacement refusé : rien d''archivé');
  -- Un appel quand le scan affiché n'est pas une relecture par le code : refusé.
  perform pg_temp.fa('N', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.egal(pg_temp.remplacer(pg_temp.id('N'), jsonb_build_array(pg_temp.lg('R1', 1, 100))) ->> 'refus', 'relecture_refusee', 'R4c : sans scan relu : refus');
  -- Autre rôle ou autre voie : refusé.
  perform pg_temp.egal(pg_temp.remplacer(pg_temp.id('V'), jsonb_build_array(pg_temp.lg('R1', 1, 100)), 'robot_lecture', 'ecran') ->> 'refus', 'appel_refuse', 'R4c : autre voie : refus');
  perform pg_temp.egal(pg_temp.remplacer(pg_temp.id('V'), jsonb_build_array(pg_temp.lg('R1', 1, 100)), 'porte') ->> 'refus', 'sqlstate:42501', 'R4c : la porte n''a pas le droit');
  perform pg_temp.egal(pg_temp.remplacer(pg_temp.id('V'), jsonb_build_array(pg_temp.lg('R1', 1, 100)), 'robot_reflets') ->> 'refus', 'sqlstate:42501', 'R4c : n8n n''a pas le droit');
end $$;

-- ------------------------------------------------------------------ R6 : les gestes, la facture rejetée : refus, rien d'archivé ; une réponse pour la facture ENTIÈRE ne bloque pas
do $$
declare f uuid; v_l uuid; r jsonb;
begin
  -- Rejetée.
  f := pg_temp.id('R');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 100))) ->> 'refus', 'rejetee', 'R6 : facture rejetée : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 : facture rejetée : rien d''archivé');
  -- Réponse de ligne (T, posée plus haut).
  f := pg_temp.id('T');
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6 : scan relu (T)');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 100))) ->> 'refus', 'geste_sur_ligne', 'R6 : réponse de ligne : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 : réponse de ligne : rien d''archivé');
  -- Correction de ligne.
  perform pg_temp.fa('G1', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  f := pg_temp.id('G1');
  select l.id into v_l from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null;
  set role porte;
  perform public.corriger_ligne(v_l, 'ligne_designation', 'L1 corrigée', false, 'erreur_de_lecture', current_setting('app.utilisateur'));
  reset role;
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6 : scan relu (G1)');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 100))) ->> 'refus', 'geste_sur_ligne', 'R6 : correction de ligne : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 : correction de ligne : rien d''archivé');
  -- Réponse de chantier pour la facture ENTIÈRE (A est affectée en entier par sa décision) : ne bloque pas (vu en R5).
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('A')), false, 'R6 : une réponse pour la facture entière n''est pas un geste de ligne');
end $$;

-- R6 (suite) : décision de hausse d'origine : refus. R20 (côté base) : une négociation ouverte sur l'article d'une facture ne la bloque pas et n'est jamais écrite.
do $$
declare f uuid; v_art uuid; v_avant text;
begin
  select a.article_fournisseur_id into v_art from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
   where l.facture_id = pg_temp.id('X') and a.archive_le is null limit 1;
  perform pg_temp.fa('H', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('H'));
  perform pg_temp.fa('G2', jsonb_build_array(pg_temp.lg('R5', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('G2'));
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, coefficient_decision, decide_par)
  values (v_art, 'a_negocier', 50, current_date, 1, 'personne1@exemple.fr');
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, coefficient_decision, decide_par, facture_origine_id)
  values ((select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
            where l.facture_id = pg_temp.id('G2') and a.archive_le is null limit 1), 'a_negocier', 50, current_date, 1, 'personne1@exemple.fr', pg_temp.id('G2'));
  perform set_config('app.hausse_par_fonction', '', true);
  f := pg_temp.id('G2');
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6 : scan relu (G2)');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 1, 100))) ->> 'refus', 'geste_sur_ligne', 'R6 : décision de hausse d''origine : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 : décision de hausse d''origine : rien d''archivé');
  -- R20 : H porte le même article qu'une négociation ouverte (sans en être l'origine) : relue et remplacée comme les autres ; rien d'écrit côté négociation.
  f := pg_temp.id('H');
  v_avant := pg_temp.empreinte();
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R20 : scan relu (H)');
  perform pg_temp.egal((pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25))) ->> 'posees')::int, 1, 'R20 : négociation ouverte sur l''article : lignes remplacées');
  perform pg_temp.egal(pg_temp.empreinte(), v_avant, 'R20 : hausses, contestations, décisions : rien d''écrit');
end $$;

-- R6 (suite) : réponse de chantier pour un BON (niveau « bon ») : refus, rien d'archivé.
do $$
declare f uuid;
begin
  f := pg_temp.fa('BN', jsonb_build_array(pg_temp.lg('R1', 2, 50)),
                  jsonb_build_object('lignes_lues', jsonb_build_array(100), 'bons', jsonb_build_array(jsonb_build_object('numero', 'BL7', 'premiere_ligne', 1, 'derniere_ligne', 1))));
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(f)), 1, 'R6 bon : préparation : la facture a un bon');
  perform public.affecter_facture(f, 'ou', 'bon', 'BL7', null, null, 'chantier', pg_temp.id('CH'), null, null,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = f and e.question = 'ou' and e.niveau = 'bon' and e.bon_numero = 'BL7'),
    (select i.chantier_id from public.factures_identite i where i.id = f), current_setting('app.utilisateur'));
  perform pg_temp.egal(public.facture_a_lignes_affectees(f), true, 'R6 bon : préparation : le bon a son chantier');
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6 bon : scan relu');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25))) ->> 'refus', 'geste_sur_ligne', 'R6 bon : réponse de BON : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 bon : réponse de BON : rien d''archivé');
end $$;
-- R6 (suite) : ligne ajoutée à la main. La base ne sait pas encore en ajouter (075 : « lignes_ajoutees_pas_installees ») : la marque est SIMULÉE en coupant la garde le temps
-- d'une ligne (données de test seulement), pour prouver que le jour où elle existera, la relecture par le code la garde.
do $$
declare f uuid; v_l uuid;
begin
  f := pg_temp.fa('AM', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
  select l.id into v_l from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null;
  alter table public.lignes_facture_corrigees disable trigger ab_lignes_corrigees_garde;
  insert into public.lignes_facture_corrigees (ligne_id, facture_id, ajoutee_a_la_main) values (v_l, f, true);
  alter table public.lignes_facture_corrigees enable trigger ab_lignes_corrigees_garde;
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6 main : scan relu');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25))) ->> 'refus', 'geste_sur_ligne', 'R6 ligne ajoutée à la main : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6 ligne ajoutée à la main : rien d''archivé');
end $$;
-- R6-main : facture SAISIE À LA MAIN, avec un PDF (scan) et des lignes. La marque est posée comme le fait la saisie (porte, marque de la fonction). Sous le rôle de lecture (qui
-- LIT la marque depuis 140) : (a) un scan qui change le type est refusé ; (b) un scan conforme passe, mais le remplacement des lignes est refusé, rien d'archivé.
do $$
begin
  perform pg_temp.fa('MA', jsonb_build_array(pg_temp.lg('R1', 2, 50)));
end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_a_la_main (facture_id) values (pg_temp.id('MA'));
  perform set_config('app.facture_main_porte', '', true);
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('MA');
begin
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_a_la_main', 'select'), true, 'R6-main : le rôle de lecture lit la marque');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_a_la_main', 'insert'), false, 'R6-main : il ne l''écrit pas');
  perform pg_temp.egal(pg_temp.relire(f, '{"relecture":{"type_change":true}}'::jsonb, 'avoir'), 'relecture_refusee', 'R6-main (a) : saisie à la main, type changé : refusé par la base');
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'R6-main (b) : scan conforme : passe');
  perform pg_temp.egal(pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('R1', 4, 25))) ->> 'refus', 'saisie_a_la_main', 'R6-main (b) : remplacement refusé par la base');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'R6-main (b) : rien d''archivé');
end $$;

-- ------------------------------------------------------------------ R7 : les autres voies restent fermées sur une facture décidée
do $$
declare f uuid := pg_temp.id('A');
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', f, jsonb_build_array(pg_temp.lg('R1', 1, 100))), null);
  reset role;
  perform pg_temp.devant('espace-a');
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  perform pg_temp.doit_echouer(format('select public.relecture_remplacer_lignes(%L, %L, ''robot:lecture'')', f, jsonb_build_array(pg_temp.lg('R1', 1, 100))), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('insert into public.lignes_facture_lues (facture_id, "position", designation, montant_ht) values (%L, 9, ''L9'', 1)', f), 'facture_decidee_figee');
  reset role;
  perform pg_temp.devant('espace-a');
end $$;

-- ------------------------------------------------------------------ R8 : chantier : la répartition rend le même chantier et le même total après le remplacement
do $$
declare f uuid := pg_temp.id('A');
begin
  perform pg_temp.egal((select count(*)::int from public.v_affectations_reparties_ecarts e where e.facture_id = f), 0, 'R8 : aucun écart de répartition');
  perform pg_temp.egal((select string_agg(distinct v.chantier_id::text, ',') from public.v_affectation_lignes v where v.facture_id = f and v.ou = 'chantier'),
    pg_temp.id('CH')::text, 'R8 : même chantier (celui de la facture entière) pour les lignes relues');
  perform pg_temp.egal((select sum(v.part_montant_ht) from public.v_affectation_lignes v where v.facture_id = f), 100::numeric, 'R8 : même total');
end $$;

-- ------------------------------------------------------------------ R9 : relier_lignes_relues
do $$
declare f uuid := pg_temp.id('A'); r jsonb;
begin
  r := pg_temp.relier(f);
  perform pg_temp.egal((r ->> 'reliees')::int, 1, 'R9 : la ligne sans lien de la facture décidée est reliée');
  perform pg_temp.egal((r ->> 'articles_crees')::int, 1, 'R9 : un article créé pour la référence nouvelle');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null
                          and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null)), 0, 'R9 : plus aucune ligne sans article');
  perform pg_temp.egal((pg_temp.relier(f) ->> 'reliees')::int, 0, 'R9 : rien au second appel');
  perform pg_temp.egal(pg_temp.relier(pg_temp.id('R')) ->> 'raison', 'facture_rejetee', 'R9 : rien pour une facture rejetée');
  perform pg_temp.egal((pg_temp.relier(pg_temp.id('C')) ->> 'reliees')::int, 2, 'R9 : facture à traiter : la règle de l''arrivée relie ses lignes');
  perform pg_temp.egal(pg_temp.relier(f, 'robot_lecture') ->> 'refus', 'sqlstate:42501', 'R9 : refusée au rôle de lecture');
  perform pg_temp.egal(pg_temp.relier(f, 'robot_reflets') ->> 'refus', 'sqlstate:42501', 'R9 : refusée à n8n');
  perform pg_temp.egal(pg_temp.relier(f, 'indicateurs') ->> 'refus', 'sqlstate:42501', 'R9 : refusée aux indicateurs');
  perform pg_temp.egal(pg_temp.relier(f, 'porte', 'ecran') ->> 'refus', 'appel_refuse', 'R9 : refusée hors de la voie routine');
end $$;

-- ------------------------------------------------------------------ C : le croisement avec les carnets des hausses (137 ; relecture Fable du 22/12)
-- Une facture dont l'agence est choisie, son article a un carnet. Le remplacement des lignes (sous le rôle de lecture) ne refait AUCUN carnet : la vue de contrôle montre
-- l'écart (c'est l'état laissé par une seconde transaction en échec ou coupée). relier_lignes_relues, appelée ensuite alors que les liens sont DÉJÀ à jour (le rattrapage
-- sur la marque « liens à refaire »), refait les carnets : écarts = 0, le carnet porte la nouvelle ligne. Même chose quand le type passe à « avoir » (l'achat sort) puis revient.
create or replace function pg_temp.ecarts_article(p_art uuid, p_sens text default null) returns int language sql as $c$
  select count(*)::int from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id = p_art and (p_sens is null or e.sens = p_sens) $c$;
create or replace function pg_temp.carnet_facture(p_art uuid, p_f uuid) returns jsonb language sql as $c$
  select jsonb_build_object('lignes', count(*), 'quantite', coalesce(sum(l.quantite), 0),
         'sur_lignes_en_vigueur', coalesce(bool_and(ll.archive_le is null), true))
    from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id join public.lignes_facture_lues ll on ll.id = l.ligne_id
   where l.archive_le is null and c.archive_le is null and c.sorte = 'annuel' and c.article_fournisseur_id = p_art and l.facture_id = p_f
     -- le plus ancien carnet permanent de l'article (celui que lit la vue de contrôle ; un carnet par 1er janvier)
     and c.date_depart = (select min(c2.date_depart) from public.carnets_hausses c2 where c2.article_fournisseur_id = p_art and c2.sorte = 'annuel' and c2.archive_le is null) $c$;
grant execute on function pg_temp.ecarts_article(uuid, text), pg_temp.carnet_facture(uuid, uuid) to public;
do $$
declare f uuid; v_art uuid; r jsonb;
begin
  if to_regclass('public.carnets_hausses') is null or to_regclass('public.v_carnets_hausses_ecarts') is null then
    raise exception 'C : la migration 137 (carnets des hausses) doit être dans la base d''essai pour ce test';
  end if;
  perform pg_temp.fa('CK', jsonb_build_array(pg_temp.lg('RK', 2, 50)));
  perform pg_temp.accepter(pg_temp.id('CK'));
  f := pg_temp.id('CK');
  select a.article_fournisseur_id into v_art from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = f and a.archive_le is null;
  perform pg_temp.egal(v_art is not null, true, 'C préparation : la ligne est reliée à son article');
  -- AVANT : un carnet porte l'achat ; la vue de contrôle ne montre rien pour cet article.
  perform pg_temp.egal(pg_temp.carnet_facture(v_art, f), '{"lignes": 1, "quantite": 2, "sur_lignes_en_vigueur": true}'::jsonb, 'C avant : le carnet porte la ligne (quantité 2)');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art), 0, 'C avant : aucun écart');
  -- (1) Lignes remplacées (5 × 20, même total) sous le rôle de lecture : aucun carnet refait ; la vue de contrôle montre l'ancienne ligne en trop et la nouvelle qui manque.
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'C (1) : scan relu');
  r := pg_temp.remplacer(f, jsonb_build_array(pg_temp.lg('RK', 5, 20)));
  perform pg_temp.egal(((r ->> 'liens_reportes')::int, (r ->> 'sans_article')::int), (1, 0), 'C (1) : le lien est reporté par la clé, aucune ligne sans article');
  perform pg_temp.egal((pg_temp.ecarts_article(v_art, 'en_trop'), pg_temp.ecarts_article(v_art, 'manque')), (1, 1),
                       'C (1) : seconde transaction pas encore faite (en échec ou coupée) : l''écart se voit dans la vue de contrôle');
  -- (2) Rattrapage : relier, liens déjà à jour (rien à relier), refait quand même les carnets.
  r := pg_temp.relier(f);
  perform pg_temp.egal(r ->> 'refus', null, 'C (2) : relier passe');
  perform pg_temp.egal(((r ->> 'reliees')::int, (r ->> 'carnets_refaits')::boolean), (0, true), 'C (2) : rien à relier, carnets refaits');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art), 0, 'C (2) : après le rattrapage, écarts = 0');
  perform pg_temp.egal(pg_temp.carnet_facture(v_art, f), '{"lignes": 1, "quantite": 5, "sur_lignes_en_vigueur": true}'::jsonb, 'C (2) : le carnet porte la NOUVELLE ligne (quantité 5)');
  -- (3) Le type passe à « avoir » : l'achat sort ; écart jusqu'à relier, puis 0 et plus aucune ligne de carnet pour la facture.
  perform pg_temp.egal(pg_temp.relire(f, '{"relecture":{"type_change":true,"type_avant":"facture","type_apres":"avoir"}}'::jsonb, 'avoir'), 'ok', 'C (3) : le type change');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art, 'en_trop'), 1, 'C (3) : avant relier, la ligne rangée n''est plus un achat');
  perform pg_temp.egal((pg_temp.relier(f) ->> 'carnets_refaits')::boolean, true, 'C (3) : relier refait les carnets');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art), 0, 'C (3) : écarts = 0');
  perform pg_temp.egal((pg_temp.carnet_facture(v_art, f) ->> 'lignes')::int, 0, 'C (3) : l''avoir ne compte dans aucun carnet');
  -- (4) Retour à « facture » : l'achat rentre.
  perform pg_temp.egal(pg_temp.relire(f, '{"relecture":{"type_change":true,"type_avant":"avoir","type_apres":"facture"}}'::jsonb, 'facture'), 'ok', 'C (4) : le type revient');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art, 'manque'), 1, 'C (4) : avant relier, l''achat manque au carnet');
  perform pg_temp.egal((pg_temp.relier(f) ->> 'carnets_refaits')::boolean, true, 'C (4) : relier refait les carnets');
  perform pg_temp.egal(pg_temp.ecarts_article(v_art), 0, 'C (4) : écarts = 0');
  perform pg_temp.egal(pg_temp.carnet_facture(v_art, f), '{"lignes": 1, "quantite": 5, "sur_lignes_en_vigueur": true}'::jsonb, 'C (4) : le carnet porte de nouveau la ligne');
end $$;

-- ------------------------------------------------------------------ R18 : enquête : je retrouve l'avant et l'après d'une facture relue
-- La fiche est écrite par le serveur sous le rôle de lecture AU NOM de la personne (app.utilisateur = son e-mail, même forme que la PR 1303) ; ici elle est écrite comme le serveur
-- l'écrit, puis relue par la SEULE vue, sous la porte. La seconde fiche (B) garde l'ancienne forme « demandee_par » : la vue la lit aussi.
do $$
declare f uuid := pg_temp.id('A');
begin
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  perform public.journaliser_modification('factures', f, 'modification', 'personne1@exemple.fr', null,
    jsonb_build_object('scan_id', 's-avant', 'entete', jsonb_build_object('type_document', 'facture', 'montant_ht', 100),
                       'lignes', jsonb_build_array(jsonb_build_object('position', 1, 'quantite', 2, 'prix_unitaire_ht', 50, 'montant_ht', 100))),
    jsonb_build_object('quoi', 'relue par le code', 'lance_par', 'personne1@exemple.fr', 'demandee_par_ou', 'ecran', 'version_regles', 'abcdef012345',
                       'resultat', 'lignes_remplacees', 'raisons', '[]'::jsonb, 'signalements', '[]'::jsonb, 'negociations_ouvertes', 0, 'lot', null,
                       'scan_id', 's-apres', 'entete', jsonb_build_object('type_document', 'avoir', 'montant_ht', 100),
                       'lignes', jsonb_build_array(jsonb_build_object('position', 1, 'quantite', 4, 'prix_unitaire_ht', 25, 'montant_ht', 100)),
                       'lecture_du_jour', jsonb_build_object('entete', '{}'::jsonb, 'lignes', '[]'::jsonb), 'lignes_gardees', '[]'::jsonb));
  perform public.journaliser_modification('factures', pg_temp.id('B'), 'modification', 'personne1@exemple.fr', null,
    jsonb_build_object('scan_id', 's-b'),
    jsonb_build_object('quoi', 'relue par le code', 'demandee_par', 'personne1@exemple.fr', 'demandee_par_ou', 'assistant_claude', 'version_regles', 'abcdef012345',
                       'resultat', 'gardee', 'raisons', '["tresorerie_engagee"]'::jsonb, 'signalements', '["tresorerie_engagee"]'::jsonb, 'negociations_ouvertes', 0,
                       'lecture_du_jour', jsonb_build_object('entete', jsonb_build_object('type_document', 'avoir'), 'lignes', '[]'::jsonb)));
  reset role;
end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('A'); v record; v_jid bigint;
begin
  select * into v from public.v_relectures_code r where r.facture_id = f;
  perform pg_temp.egal(v.qui, 'personne1@exemple.fr', 'R18 enquête : je retrouve l''avant et l''après d''une facture relue : qui');
  perform pg_temp.egal(v.par_ou, 'ecran', 'R18 enquête : par où');
  perform pg_temp.egal((select j.qui from public.journal_modifications j where j.id = v.journal_id), 'personne1@exemple.fr', 'R18 enquête : la colonne qui du journal dit la personne');
  perform pg_temp.egal(v.version_regles, 'abcdef012345', 'R18 enquête : version des règles');
  perform pg_temp.egal(v.quand is not null, true, 'R18 enquête : quand');
  perform pg_temp.egal(v.entete_avant ->> 'type_document', 'facture', 'R18 enquête : en-tête d''avant');
  perform pg_temp.egal(v.entete_apres ->> 'type_document', 'avoir', 'R18 enquête : en-tête d''après');
  perform pg_temp.egal(v.lignes_avant -> 0 ->> 'quantite', '2', 'R18 enquête : lignes d''avant, valeurs comprises');
  perform pg_temp.egal(v.lignes_apres -> 0 ->> 'quantite', '4', 'R18 enquête : lignes d''après');
  perform pg_temp.egal(v.resultat, 'lignes_remplacees', 'R18 enquête : résultat');
  -- Les preuves de fond : l'ancien scan est toujours là ; les anciennes lignes sont archivées avec leur scan ; la fiche ne se modifie pas.
  perform pg_temp.egal(pg_temp.nb_scans(f) >= 3, true, 'R18 enquête : les anciens scans sont toujours là');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is not null and l.scan_id is not null), 2,
    'R18 enquête : les anciennes lignes sont archivées avec leur scan');
  v_jid := v.journal_id;
  perform pg_temp.doit_echouer(format('update public.journal_modifications set apres = null where id = %s', v_jid), null);
  -- Une facture GARDÉE : la fiche dit pourquoi et porte la lecture du jour ; « tresorerie_engagee » est dans la fiche et dans la liste à reprendre.
  select * into v from public.v_relectures_code r where r.facture_id = pg_temp.id('B');
  perform pg_temp.egal(v.qui, 'personne1@exemple.fr', 'R18 enquête : une fiche de forme ancienne (demandee_par) se lit aussi');
  perform pg_temp.egal(v.raisons, '["tresorerie_engagee"]'::jsonb, 'R18 enquête : facture gardée : la raison');
  perform pg_temp.egal(v.lecture_du_jour -> 'entete' ->> 'type_document', 'avoir', 'R18 enquête : facture gardée : la lecture du jour');
  perform pg_temp.egal((select count(*)::int from public.v_relectures_code_a_reprendre r where r.facture_id = pg_temp.id('B')), 1, 'R18 enquête : B est à reprendre');
  perform pg_temp.egal((select count(*)::int from public.v_relectures_code_a_reprendre r where r.facture_id = f), 0, 'R18 enquête : A (sans signalement) ne l''est pas');
end $$;

-- ------------------------------------------------------------------ R19 : droits de l'historique
select pg_temp.devant('espace-b');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_relectures_code), 0, 'R19 : la porte d''un autre espace ne voit aucune fiche');
  perform pg_temp.egal((select count(*)::int from public.v_relectures_code_a_reprendre), 0, 'R19 : ni aucune facture à reprendre');
end $$;
reset role;
do $$
declare r text; v text;
begin
  foreach r in array array['robot_lecture', 'robot_reflets', 'robot_courrier', 'indicateurs'] loop
    foreach v in array array['v_relectures_code', 'v_relectures_code_a_reprendre'] loop
      execute format('set role %I', r);
      perform pg_temp.egal(pg_temp.detail_de(format('select count(*) from public.%I', v)), 'sqlstate:42501', 'R19 : ' || v || ' refusée à ' || r);
      reset role;
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ Rejeu : 128 puis 004 puis 140 (règles de l'en-tête) ; le retour arrière puis la réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- 151 redéfinit aussi le cadenas : son retour arrière d'abord (140-revenir s'arrête si 151 est installée) ; 151 est remise après 140.
\ir ../scripts/194-revenir.sql
\ir ../scripts/151-revenir.sql
\ir ../scripts/140-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.relecture_code_remplacer_lignes(uuid, jsonb, text)') is null, true, 'retour arrière : la fonction est retirée');
  perform pg_temp.egal(to_regclass('public.v_relectures_code') is null, true, 'retour arrière : la vue est retirée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.apres ->> 'quoi' = 'relue par le code') >= 2, true,
    'retour arrière : les fiches d''enquête restent dans le journal');
end $$;
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/194_joindre_pdf_facture_main.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(public.relecture_code_toute_facture(), true, 'réinstallation : le repère est là');
end $$;
