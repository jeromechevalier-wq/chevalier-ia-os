-- 92 : le REGISTRE des erreurs connues de la lecture IA (migration 092, PR R-B1). Données INVENTÉES seulement (espaces espace-a et espace-b, personne alice@exemple.test, Fournisseur A). Exemples à 100 €.
-- Chaque message d'erreur commence par le numéro du critère (RBS1 à RBS13). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
-- Les dates sont RELATIVES au jour de Paris (jamais en dur). Un écart de « ecarts_lecture » est écrit directement (comme le ferait un futur module) ; les corrections de factures le sont par les vraies fonctions.
\ir aides.inc

-- Le test COMMENCE par rejouer 007 puis 091 puis 092 : 007 redonne des droits à n8n et aux indicateurs sur TOUT (sinon les tests de droits plus bas ne prouveraient rien) ; 092 les reprend.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.erreurs_connues', 'select') and has_table_privilege('indicateurs', 'public.v_erreurs_connues_etat', 'select')
                       and has_function_privilege('robot_reflets', 'public.erreurs_constater_reapparition(uuid)', 'execute'), true, 'RBS2 : (le rejeu de 007 a bien redonné des droits : les tests de droits qui suivent sont utiles)');
end $$;
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql

create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- « lignes:N » ou « erreur:<code> » (jamais un texte qui citerait une valeur).
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- Le detail de l'erreur d'une requête qui doit échouer (« ok » si elle passe ; « sqlstate:… » si l'erreur n'a pas de detail).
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
create temp table t92 (nom text primary key, id uuid, txt text);
grant select, insert, update on t92 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t92 where nom = p $$;
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, lignes) : une facture « à valider » du Fournisseur A de l'espace courant, lue par le robot (un scan « depot » avec extraction) ; HT = la somme des lignes.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, v_m, 0, v_m,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', (select txt from t92 where nom = current_setting('app.espace_id') || '/FO'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into t92 values (current_setting('app.espace_id') || '/' || p_nom, v_f, null);
  return v_f;
end $$;
-- hors(sql) : joue une requête DE PRÉPARATION avec les déclencheurs des tables de factures coupés (propriétaire seulement : une base d'essai jetable). Sert à fabriquer des scans de sources et de dates
-- choisies (les cadenas réels n'ouvrent ces chemins qu'à des robots) ; rien d'autre. Le rôle, la personne et la voie d'avant sont remis.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  reset role;
  alter table public.factures_scans disable trigger user;
  alter table public.lignes_facture_lues disable trigger user;
  alter table public.factures_corrections disable trigger user;
  alter table public.factures_identite disable trigger user;
  begin
    execute p_sql;
  exception when others then
    alter table public.factures_scans enable trigger user;
    alter table public.lignes_facture_lues enable trigger user;
    alter table public.factures_corrections enable trigger user;
    alter table public.factures_identite enable trigger user;
    execute format('set role %I', v_role);
    raise;
  end;
  alter table public.factures_scans enable trigger user;
  alter table public.lignes_facture_lues enable trigger user;
  alter table public.factures_corrections enable trigger user;
  alter table public.factures_identite enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- Le premier scan (celui du robot) devient le scan d'ARRIVÉE du Courrier (« courriel:courrier », sans extraction, avec l'erreur « lecture non branchée »), daté de p_jours jours avant.
create or replace function pg_temp.arrivee(p_f uuid, p_jours integer) returns uuid language plpgsql as $$
declare v_s uuid := (select id from public.factures_scans where facture_id = p_f order by rang limit 1);
begin
  perform pg_temp.hors(format('update public.factures_scans set source_nom = ''courriel:courrier'', source_ref = %L, cree_le = now() - make_interval(days => %s), extraction = null, extraction_erreur = ''lecture non branchée'' where id = %L',
                              gen_random_uuid()::text, p_jours, v_s));
  return v_s;
end $$;
-- Le premier scan (celui du robot) change de source et de date, SANS toucher à son extraction (une lecture « lecture:courrier » ordinaire, par exemple).
create or replace function pg_temp.premier_scan(p_f uuid, p_source text, p_jours integer) returns uuid language plpgsql as $$
declare v_s uuid := (select id from public.factures_scans where facture_id = p_f order by rang limit 1);
begin
  perform pg_temp.hors(format('update public.factures_scans set source_nom = %L, source_ref = %L, cree_le = now() - make_interval(days => %s) where id = %L', p_source, gen_random_uuid()::text, p_jours, v_s));
  return v_s;
end $$;
-- Une extraction de lecture, avec le SIREN du Fournisseur A de l'espace courant : mode de lecture et règle du fournisseur.
create or replace function pg_temp.ext(p_numero text, p_regle text default null, p_mode text default 'ia') returns jsonb language sql as $$
  select jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', (select txt from t92 where nom = current_setting('app.espace_id') || '/FO')))
         || case when p_mode is null then '{}'::jsonb else jsonb_build_object('lecture', p_mode) end
         || case when p_regle is null then '{}'::jsonb else jsonb_build_object('regle_fournisseur', p_regle) end
$$;
-- Un scan de plus sur la facture (copie des colonnes du premier), de source, de date (maintenant + p_minutes) et d'extraction choisies.
create or replace function pg_temp.scan_plus(p_f uuid, p_source text, p_minutes integer, p_extraction jsonb, p_erreur text default null) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  perform pg_temp.hors(format('insert into public.factures_scans (id, source_nom, source_ref, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur, cree_le, cree_par, par_ou, fichier_path) '
    || 'select %L, %L, %L, s.facture_id, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, %L::jsonb, %L, now() + make_interval(mins => %s), ''robot:lecture'', ''robot:lecture'', s.fichier_path '
    || 'from public.factures_scans s where s.facture_id = %L order by s.rang limit 1', v_id, p_source, gen_random_uuid()::text, p_extraction, p_erreur, p_minutes, p_f));
  return v_id;
end $$;
-- La ligne d'une facture (position) : la plus récente non archivée.
create or replace function pg_temp.lig(p_f uuid, p_pos int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_f and l."position" = p_pos and l.archive_le is null
$$;
-- La ligne lue d'une facture, rattachée à un scan donné.
create or replace function pg_temp.ligne_sur(p_f uuid, p_scan uuid, p_pos int, p_des text, p_ht numeric) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  perform pg_temp.hors(format('insert into public.lignes_facture_lues (id, facture_id, scan_id, "position", designation, quantite, unite, prix_unitaire_ht, montant_ht, taux_tva, source_nom, source_ref, cree_par, par_ou) '
    || 'values (%L, %L, %L, %s, %L, 1, ''sac'', %s, %s, 20, ''lecture:essai'', %L, ''robot:lecture'', ''robot:lecture'')', v_id, p_f, p_scan, p_pos, p_des, p_ht, p_ht, gen_random_uuid()::text));
  return v_id;
end $$;
create or replace function pg_temp.corr(p_f uuid, p_champ text, p_valeur text, p_motif text default 'erreur_de_lecture') returns uuid language sql as $$
  select (public.corriger_champ(p_f, p_champ, p_valeur, p_motif) ->> 'correction_id')::uuid
$$;
-- La vue des écarts (091), une ligne.
create or replace function pg_temp.lu_le_de(p_id uuid) returns timestamptz language sql as $$ select lu_le from public.v_ecarts_lecture where ecart_id = p_id $$;

-- ----- Les jours (Paris) : jamais de date en dur.
create or replace function pg_temp.ajd() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
-- jour(n, h, m) : le jour de Paris d'il y a n jours, à h heures m minutes (heure de Paris), en date-heure.
create or replace function pg_temp.jour(p_n integer, p_h integer default 12, p_m integer default 0) returns timestamptz language sql as $$
  select (((now() at time zone 'Europe/Paris')::date - p_n) + make_interval(hours => p_h, mins => p_m))::timestamp at time zone 'Europe/Paris'
$$;
-- tot_ce_matin(minutes) : aujourd'hui à 00 h 0X (Paris), mais jamais après maintenant. Joué juste après minuit, 00 h 05 est encore dans le futur
-- (la garde refuse alors l'écart, à raison) : on prend le milieu entre minuit et maintenant, toujours aujourd'hui et toujours avant maintenant.
create or replace function pg_temp.tot_ce_matin(p_m integer) returns timestamptz language sql as $$
  select least(pg_temp.jour(0, 0, p_m), pg_temp.jour(0, 0) + (now() - pg_temp.jour(0, 0)) / 2)
$$;
-- ----- Écrire (sans type de retour composite : les vues sont retirées et remises par RBS10).
create or replace function pg_temp.er(p_lib text, p_champ text default 'montant_ttc', p_entite text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.erreurs_connues (libelle, type_lecture, champ, entite_id) values (p_lib, 'facture_achat', p_champ, p_entite) returning id into v;
  return v;
end $$;
-- ec(objet, champ, lu, entite, valeur humaine) : un écart de ecarts_lecture.
create or replace function pg_temp.ec(p_objet text, p_champ text, p_lu timestamptz, p_entite text default null, p_humaine text default '120') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, entite_id, lu_le)
  values ('facture_achat', 'facture', p_objet, p_champ, '100', p_humaine, p_entite, p_lu) returning id into v;
  return v;
end $$;
create or replace function pg_temp.rat(p_erreur uuid, p_ecart uuid, p_source text default 'ecarts_lecture', p_retire boolean default false, p_origine text default 'main') returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (p_erreur, p_source, p_ecart, p_origine, p_retire);
end $$;
-- cor(erreur, jours) : un correctif noté, mis en ligne il y a p_jours jours (jour de Paris) ; null = sans date.
create or replace function pg_temp.cor(p_erreur uuid, p_jours integer, p_type text default 'code', p_ref text default null) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, correctif_ref, description, mis_en_ligne_le)
  values (p_erreur, 'correctif_note', p_type, p_ref, 'Correctif d''essai', case when p_jours is null then null else pg_temp.ajd() - p_jours end);
end $$;
create or replace function pg_temp.ges(p_erreur uuid, p_geste text, p_descr text default null) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_journal (erreur_id, geste, description) values (p_erreur, p_geste, p_descr);
end $$;
-- ----- Lire (par le nom de colonne : aucune dépendance au type de la vue).
create or replace function pg_temp.col(p_erreur uuid, p_col text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from public.v_erreurs_connues_etat where erreur_id = $1', p_col) into v using p_erreur;
  return v;
end $$;
-- resume : statut | cycle courant | nb de cas | nb de retours | nb de récidives.
create or replace function pg_temp.resume(p_erreur uuid) returns text language sql as $$
  select statut || '|' || cycle_courant || '|' || nb_cas || '|' || nb_cas_apres_correctif || '|' || nb_recidives from public.v_erreurs_connues_etat where erreur_id = p_erreur
$$;
create or replace function pg_temp.nb_gestes(p_erreur uuid, p_geste text) returns integer language sql as $$
  select count(*)::integer from public.erreurs_connues_journal where erreur_id = p_erreur and geste = p_geste
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces, chacun avec son Fournisseur A
set role porte;
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '9200001' else '9200002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    insert into t92 values (e || '/FOID', x.entreprise_id, null), (e || '/FO', null, v_s);
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ RBS1 : numérotation E1, E2, E3 sans trou ; ajout seul
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare a uuid; b uuid; c uuid; d uuid;
begin
  a := pg_temp.er('Montant TTC lu de travers 1');
  b := pg_temp.er('Montant TTC lu de travers 2', 'montant_ht');
  insert into t92 values ('RBS1a', a, null), ('RBS1b', b, null);
  perform pg_temp.egal(pg_temp.col(a, 'numero') || '|' || pg_temp.col(b, 'numero'), '1|2', 'RBS1 : E1 puis E2');
  -- Un numéro donné par l'appelant est ÉCRASÉ.
  insert into public.erreurs_connues (numero, libelle, type_lecture, champ) values (99, 'Numéro donné', 'facture_achat', 'montant_tva') returning id into c;
  perform pg_temp.egal(pg_temp.col(c, 'numero'), '3', 'RBS1 : un numéro donné par l''appelant (99) est écrasé : E3');
  -- Une insertion dans une transaction annulée ne consomme PAS de numéro.
  begin
    perform pg_temp.er('Annulée');
    raise exception 'annulation voulue';
  exception when others then
    if sqlerrm <> 'annulation voulue' then raise; end if;
  end;
  d := pg_temp.er('Après l''annulation');
  perform pg_temp.egal(pg_temp.col(d, 'numero'), '4', 'RBS1 : le numéro de l''insertion annulée n''est pas perdu : E4, sans trou');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues), 4, 'RBS1 : quatre erreurs dans espace-a');
  -- Deux numéros identiques sont impossibles (index unique par espace) : essai en direct, triggers coupés, par le propriétaire (plus bas).
end $$;
-- L'autre espace repart à E1.
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$
declare x uuid;
begin
  x := pg_temp.er('Une erreur d''espace-b');
  perform pg_temp.egal(pg_temp.col(x, 'numero'), '1', 'RBS1 : espace-b repart à E1');
  insert into t92 values ('RBS1x', x, null);
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$update public.erreurs_connues set libelle = 'x'$q$), 'erreur:42501', 'RBS1 : porte ne modifie pas une erreur');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.erreurs_connues$q$), 'erreur:42501', 'RBS1 : porte ne supprime pas une erreur');
  perform pg_temp.egal(pg_temp.essai($q$update public.erreurs_connues_journal set geste = 'rouverte'$q$), 'erreur:42501', 'RBS1 : porte ne modifie pas le journal');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.erreurs_connues_journal$q$), 'erreur:42501', 'RBS1 : porte ne supprime pas le journal');
  perform pg_temp.egal(pg_temp.essai($q$update public.erreurs_connues_ecarts set retire = true$q$), 'erreur:42501', 'RBS1 : porte ne modifie pas un rattachement');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.erreurs_connues_ecarts$q$), 'erreur:42501', 'RBS1 : porte ne supprime pas un rattachement');
end $$;
-- Un geste et un rattachement pour que les essais du propriétaire aient une ligne à viser.
do $$
declare v_e uuid := pg_temp.id('RBS1a'); v_x uuid;
begin
  perform pg_temp.cor(v_e, 8);
  v_x := pg_temp.ec('rbs1-x', 'montant_ttc', pg_temp.jour(9));
  perform pg_temp.rat(v_e, v_x);
  insert into t92 values ('RBS1ecart', v_x, null);
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare t text;
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.erreurs_connues set libelle = 'x'$q$), 'ajout_seul', 'RBS1 : une MODIFICATION d''une erreur est refusée par le déclencheur ajout_seul');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.erreurs_connues_journal set description = 'x'$q$), 'ajout_seul', 'RBS1 : une MODIFICATION du journal est refusée par ajout_seul');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.erreurs_connues_ecarts set retire = true$q$), 'ajout_seul', 'RBS1 : une MODIFICATION d''un rattachement est refusée par ajout_seul');
  foreach t in array array['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts'] loop
    perform pg_temp.egal(pg_temp.detail_de('delete from public.' || t), 'suppression_interdite', 'RBS1 : une SUPPRESSION dans ' || t || ' est refusée par le socle');
    if t <> 'erreurs_connues' then   -- la table mère est référencée par les deux autres : la clé étrangère refuserait d'abord un TRUNCATE seul
      perform pg_temp.egal(pg_temp.detail_de('truncate public.' || t), 'suppression_interdite', 'RBS1 : un TRUNCATE de ' || t || ' est refusé par le socle');
    end if;
  end loop;
  perform pg_temp.egal(pg_temp.detail_de('truncate public.erreurs_connues, public.erreurs_connues_journal, public.erreurs_connues_ecarts'), 'suppression_interdite', 'RBS1 : un TRUNCATE des trois tables ensemble est refusé par le socle');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ RBS2 : voies, personnes, isolement des espaces
do $$
declare
  v_voie text; v_qui text; v_e uuid := pg_temp.id('RBS1b'); v_x uuid := pg_temp.id('RBS1ecart');
  v_ins text := 'insert into public.erreurs_connues (libelle, type_lecture, champ) values (''Essai de voie'', ''facture_achat'', ''montant_ttc'')';
  v_jou text := format('insert into public.erreurs_connues_journal (erreur_id, geste, description) values (%L, ''classee_sans_suite'', ''essai'')', v_e);
  v_rat text := format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (%L, ''ecarts_lecture'', %L, ''main'')', pg_temp.id('RBS1a'), v_x);
begin
  foreach v_voie in array array['n8n', 'n8n:wf_1#12', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'migration', 'base', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    perform pg_temp.egal(pg_temp.detail_de(v_ins), 'erreur_voie_refusee', 'RBS2 : la voie « ' || v_voie || ' » n''écrit aucune erreur');
    perform pg_temp.egal(pg_temp.detail_de(v_jou), 'erreur_voie_refusee', 'RBS2 : la voie « ' || v_voie || ' » n''écrit aucun geste');
    perform pg_temp.egal(pg_temp.detail_de(v_rat), 'erreur_voie_refusee', 'RBS2 : la voie « ' || v_voie || ' » n''écrit aucun rattachement');
  end loop;
  foreach v_voie in array array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    foreach v_qui in array array['n8n', 'robot:lecture', 'robot:regles', 'migration', 'base', 'pas-un-mail'] loop
      perform pg_temp.devant('espace-a', v_qui, v_voie);
      perform pg_temp.egal(pg_temp.detail_de(v_ins), 'erreur_personne_obligatoire', 'RBS2 : « ' || v_voie || ' » sans personne valide (« ' || v_qui || ' ») : refusé (erreur)');
      perform pg_temp.egal(pg_temp.detail_de(v_jou), 'erreur_personne_obligatoire', 'RBS2 : même refus pour un geste (« ' || v_voie || ' », « ' || v_qui || ' »)');
      perform pg_temp.egal(pg_temp.detail_de(v_rat), 'erreur_personne_obligatoire', 'RBS2 : même refus pour un rattachement (« ' || v_voie || ' », « ' || v_qui || ' »)');
    end loop;
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    perform pg_temp.egal(pg_temp.detail_de(v_ins), 'ok', 'RBS2 : « ' || v_voie || ' » avec une personne valide : une erreur est acceptée');
    perform pg_temp.egal((select par_ou || '|' || cree_par from public.erreurs_connues where libelle = 'Essai de voie' order by numero desc limit 1), v_voie || '|alice@exemple.test', 'RBS2 : la voie et la personne sont notées');
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  -- Un geste et un rattachement avec une personne valide sont acceptés (l'erreur RBS1b est ouverte, l'écart a le bon champ : voir RBS1a ; ici RBS1a/montant_ttc).
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, description) values (%L, ''classee_sans_suite'', ''essai'')', v_e)), 'ok', 'RBS2 : un geste avec une personne valide est accepté');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (%L, ''ecarts_lecture'', %L, ''main'', true)', pg_temp.id('RBS1a'), v_x)), 'ok',
    'RBS2 : un rattachement (retiré) avec une personne valide est accepté');
  -- Isolement : une erreur d'espace-a est invisible depuis espace-b (tables et vues).
  perform pg_temp.devant('espace-b', 'bob@exemple.test', 'ecran');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues where id = pg_temp.id('RBS1a')), 0, 'RBS2 : une erreur d''espace-a est invisible depuis espace-b');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_journal), 0, 'RBS2 : (son journal aussi)');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_ecarts), 0, 'RBS2 : (ses rattachements aussi)');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_etat where erreur_id = pg_temp.id('RBS1a')), 0, 'RBS2 : (la vue d''état aussi)');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas), 0, 'RBS2 : (la vue des cas aussi)');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_correctifs), 0, 'RBS2 : (la vue des correctifs aussi)');
  -- Un rattachement d'espace-b vers une erreur d'espace-a : refusé (la clé étrangère composite est dans le même espace).
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, description) values (%L, ''classee_sans_suite'', ''x'')', pg_temp.id('RBS1a'))) like 'erreur:%', true,
    'RBS2 : un geste d''espace-b sur une erreur d''espace-a est refusé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
end $$;
-- Les droits de chaque rôle (table par table, vue par vue, fonction par fonction), APRÈS le rejeu de 007 puis de 091 et 092 qui ouvre ce fichier.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create or replace function pg_temp.droits_92() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || has_table_privilege(r, 'public.' || o, d)::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts', 'v_erreurs_connues_correctifs', 'v_erreurs_connues_cas', 'v_erreurs_connues_etat']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
create or replace function pg_temp.droits_92_attendus() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || (r = 'porte' and ((d = 'select') or (d = 'insert' and o not like 'v\_%')))::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts', 'v_erreurs_connues_correctifs', 'v_erreurs_connues_cas', 'v_erreurs_connues_etat']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
-- Les fonctions de 092 : le droit d'exécuter, rôle par rôle (seule la fonction de constat est ouverte, à porte seul).
create or replace function pg_temp.droits_fonctions_92() returns text language sql as $$
  select string_agg(r || ':' || p.proname || '=' || has_function_privilege(r, p.oid, 'execute')::text, ',' order by r, p.proname)
    from pg_proc p, unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r
   where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition')
$$;
create or replace function pg_temp.droits_fonctions_92_attendus() returns text language sql as $$
  select string_agg(r || ':' || p.proname || '=' || (r = 'porte' and p.proname = 'erreurs_constater_reapparition')::text, ',' order by r, p.proname)
    from pg_proc p, unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r
   where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition')
$$;
grant execute on function pg_temp.droits_92(), pg_temp.droits_92_attendus(), pg_temp.droits_fonctions_92(), pg_temp.droits_fonctions_92_attendus() to public;
do $$
declare v_r text; v_t text;
begin
  perform pg_temp.egal(pg_temp.droits_92(), pg_temp.droits_92_attendus(), 'RBS2 : porte lit et ajoute (les vues : lit) ; robot_reflets, indicateurs, robot_courrier, robot_lecture : AUCUN droit sur les tables NI sur les trois vues, même après un rejeu de 007');
  perform pg_temp.egal(pg_temp.droits_fonctions_92(), pg_temp.droits_fonctions_92_attendus(), 'RBS2 : seule erreurs_constater_reapparition est exécutable, par porte seul ; AUCUN droit de fonction pour n8n, indicateurs, robot_courrier, robot_lecture');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition')), 8,
    'RBS2 : huit fonctions (cinq gardes et numéro et cycle, deux déclencheurs de constat, la fonction de constat : 8 en tout)');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition') and p.prosecdef), 0, 'RBS2 : aucune fonction « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition') and p.provolatile <> 'v'), 0, 'RBS2 : toutes volatiles (jamais « stable »)');
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_t in array array['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts', 'v_erreurs_connues_correctifs', 'v_erreurs_connues_cas', 'v_erreurs_connues_etat'] loop
      execute format('set role %I', v_r);
      perform pg_temp.egal(pg_temp.essai(format('select 1 from public.%I limit 1', v_t)), 'erreur:42501', 'RBS2 : ' || v_r || ' ne lit pas ' || v_t);
      perform pg_temp.egal(pg_temp.essai(format('insert into public.%I default values', v_t)) like 'erreur:%', true, 'RBS2 : ' || v_r || ' n''écrit pas dans ' || v_t);
      reset role;
    end loop;
    execute format('set role %I', v_r);
    perform pg_temp.egal(pg_temp.essai('select public.erreurs_constater_reapparition(gen_random_uuid())'), 'erreur:42501', 'RBS2 : ' || v_r || ' n''appelle pas la fonction de constat');
    reset role;
  end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ RBS3 : listes fermées, cohérence geste <-> colonnes, dates, bornes
reset role;
do $$
declare
  v_a text[]; v_b text[]; v_c text[]; v_d text[]; c text;
begin
  -- Les listes de type et de champ du registre = celles d'ecarts_lecture (comparées par leurs définitions, valeurs triées).
  select array_agg(distinct m[1] order by m[1]) into v_a from regexp_matches(pg_get_constraintdef((select k.oid from pg_constraint k where k.conname = 'ecarts_lecture_champ_liste'), true), '''([a-z_]+)''', 'g') m;
  select array_agg(distinct m[1] order by m[1]) into v_b from regexp_matches(pg_get_constraintdef((select k.oid from pg_constraint k where k.conname = 'erreurs_connues_champ_liste'), true), '''([a-z_]+)''', 'g') m;
  perform pg_temp.egal(v_b, v_a, 'RBS3 : la liste des champs du registre est EXACTEMENT celle d''ecarts_lecture');
  select array_agg(distinct m[1] order by m[1]) into v_c from regexp_matches(pg_get_constraintdef((select k.oid from pg_constraint k where k.conname = 'ecarts_lecture_type_liste'), true), '''([a-z_]+)''', 'g') m;
  select array_agg(distinct m[1] order by m[1]) into v_d from regexp_matches(pg_get_constraintdef((select k.oid from pg_constraint k where k.conname = 'erreurs_connues_type_liste'), true), '''([a-z_]+)''', 'g') m;
  perform pg_temp.egal(v_d, v_c, 'RBS3 : la liste des types du registre est EXACTEMENT celle d''ecarts_lecture');
  perform pg_temp.egal(array_length(v_b, 1), 17, 'RBS3 : 16 champs plus le type « facture_achat »');
  foreach c in array (public.liste_champs_entete_facture() || public.liste_champs_ligne_facture()) loop
    perform pg_temp.egal(c = any (v_b), true, 'RBS3 : le champ « ' || c || ' » est dans la liste du registre');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('erreurs_connues_type_liste', 'erreurs_connues_champ_liste', 'erreurs_connues_texte_liste', 'erreurs_connues_journal_geste_liste',
       'erreurs_connues_journal_correctif_type_liste', 'erreurs_connues_journal_coherence', 'erreurs_connues_journal_texte_liste', 'erreurs_connues_ecarts_source_liste', 'erreurs_connues_ecarts_origine_liste',
       'erreurs_connues_ecarts_retire_liste') and convalidated), 10, 'RBS3 : les dix contraintes de liste et de cohérence sont posées et validées');
  -- La clé étrangère de l'erreur (journal et rattachements) : dans le même espace.
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('erreurs_connues_journal_erreur_fk', 'erreurs_connues_ecarts_erreur_fk') and contype = 'f'), 2, 'RBS3 : erreur_id a sa clé étrangère (journal et rattachements)');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
do $$
declare
  v_e uuid := pg_temp.id('RBS1a'); v_x uuid := pg_temp.id('RBS1ecart');
  v_er text := 'insert into public.erreurs_connues (libelle, type_lecture, champ, entite_id, detectee_le) values (%L, %L, %L, %L, %L)';
  v_j text := 'insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, correctif_ref, description, mis_en_ligne_le) values (%L, %L, %L, %L, %L, %L)';
begin
  -- Listes fermées : type, champ, geste, correctif_type, source, origine.
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', 'montant_ht', null, null)), 'lignes:1', 'RBS3 : une erreur valide est acceptée');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'courrier', 'montant_ht', null, null)), 'erreur:23514', 'RBS3 : un type hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', 'couleur', null, null)), 'erreur:23514', 'RBS3 : un champ hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', null, null, null)), 'erreur:23502', 'RBS3 : un champ vide est refusé (obligatoire)');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'inventé', null, null, null, null)), 'erreur:23514', 'RBS3 : un geste hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'inventé', null, 'x', null)), 'erreur:23514', 'RBS3 : un type de correctif hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (%L, ''courrier'', %L, ''main'')', v_e, v_x)), 'erreur:23514', 'RBS3 : une source hors liste est refusée');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (%L, ''ecarts_lecture'', %L, ''machine'')', v_e, v_x)), 'erreur:23514', 'RBS3 : une origine hors liste est refusée');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (%L, ''ecarts_lecture'', %L, ''ia_propose'', true)', v_e, v_x)), 'erreur:23514', 'RBS3 : « retire » est toujours faux pour une proposition de l''IA');
  -- Libellé : 1 à 200, sans espace de bord ni caractère de contrôle.
  perform pg_temp.egal(pg_temp.essai(format(v_er, '', 'facture_achat', 'montant_ht', null, null)), 'erreur:23514', 'RBS3 : un libellé vide est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, repeat('x', 201), 'facture_achat', 'montant_ht', null, null)), 'erreur:23514', 'RBS3 : 201 caractères refusés');
  perform pg_temp.egal(pg_temp.essai(format(v_er, repeat('x', 200), 'facture_achat', 'montant_ht', null, null)), 'lignes:1', 'RBS3 : 200 caractères acceptés');
  perform pg_temp.egal(pg_temp.essai(format(v_er, ' x', 'facture_achat', 'montant_ht', null, null)), 'erreur:23514', 'RBS3 : un espace de bord est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, E'a\nb', 'facture_achat', 'montant_ht', null, null)), 'erreur:23514', 'RBS3 : un caractère de contrôle est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', 'montant_ht', '', null)), 'erreur:23514', 'RBS3 : un fournisseur vide est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', 'montant_ht', repeat('x', 81), null)), 'erreur:23514', 'RBS3 : un fournisseur de 81 caractères est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_er, 'Lib', 'facture_achat', 'montant_ht', 'fournisseur-a', null)), 'lignes:1', 'RBS3 : un fournisseur de 1 à 80 caractères est accepté');
  -- Cohérence geste <-> colonnes.
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'reapparue', null, null, 'x', null)) like 'erreur:%', true, 'RBS3 : « reapparue » avec une description est refusé (la contrainte de cohérence est essayée plus bas, déclencheurs coupés)');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'rouverte', 'code', null, null, null)), 'erreur:23514', 'RBS3 : « rouverte » n''a pas de type de correctif');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'rouverte', null, 'ref', null, null)), 'erreur:23514', 'RBS3 : « rouverte » n''a pas de référence de correctif');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'classee_sans_suite', null, null, null, pg_temp.ajd() - 1)), 'erreur:23514', 'RBS3 : « classee_sans_suite » n''a pas de jour de mise en ligne');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', null, null, 'x', null)), 'erreur:23514', 'RBS3 : un correctif a un type');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'code', null, null, null)), 'erreur:23514', 'RBS3 : un correctif a une description');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'code', null, repeat('x', 301), null)), 'erreur:23514', 'RBS3 : une description de 301 caractères est refusée');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'code', null, E'a\nb', null)), 'erreur:23514', 'RBS3 : une description avec un caractère de contrôle est refusée');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'code', null, ' x', null)), 'erreur:23514', 'RBS3 : une description à espace de bord est refusée');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'code', repeat('x', 81), 'x', null)), 'erreur:23514', 'RBS3 : une référence de 81 caractères est refusée');
  perform pg_temp.egal(pg_temp.essai(format(v_j, v_e, 'correctif_note', 'regle_livre', repeat('x', 80), repeat('x', 300), null)), 'lignes:1', 'RBS3 : référence de 80 et description de 300 caractères acceptées (correctif sans date)');
  -- Le cycle donné par l'appelant est ÉCRASÉ (jamais lu) : essai direct.
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, cycle, description) values (%L, ''rouverte'', 77, ''x'')', v_e)), 'ok', 'RBS3 : un cycle donné par l''appelant est accepté mais écrasé');
  perform pg_temp.egal((select cycle from public.erreurs_connues_journal where erreur_id = v_e and geste = 'rouverte' order by ordre desc limit 1), 1, 'RBS3 : le cycle posé par la base est 1 (jamais 77)');
end $$;
do $$
declare v_e uuid := pg_temp.id('RBS1a'); v_n int;
  v_er text := 'insert into public.erreurs_connues (libelle, type_lecture, champ, detectee_le) values (''Dates'', ''facture_achat'', ''montant_ht'', %L)';
begin
  -- Les dates : refusées par la garde (jamais par un « check » qui appellerait now()), jour de Paris.
  perform pg_temp.egal(pg_temp.detail_de(format(v_er, pg_temp.ajd() + 1)), 'erreur_date_invalide', 'RBS3 : un jour de détection dans le futur est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_er, date '2019-12-31')), 'erreur_date_invalide', 'RBS3 : un jour de détection avant 2020 est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_er, date '2020-01-01')), 'ok', 'RBS3 : le 01/01/2020 est accepté (saisie après coup)');
  perform pg_temp.egal(pg_temp.detail_de(format(v_er, pg_temp.ajd())), 'ok', 'RBS3 : aujourd''hui est accepté');
  perform pg_temp.egal(pg_temp.detail_de('insert into public.erreurs_connues (libelle, type_lecture, champ) values (''Défaut'', ''facture_achat'', ''montant_ht'')'), 'ok', 'RBS3 : sans jour donné');
  perform pg_temp.egal((select detectee_le from public.erreurs_connues where libelle = 'Défaut'), pg_temp.ajd(), 'RBS3 : le jour de détection par défaut est aujourd''hui (Paris)');
  select count(*) into v_n from public.erreurs_connues_journal where erreur_id = v_e;
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description, mis_en_ligne_le) values (%L, ''correctif_note'', ''code'', ''x'', %L)', v_e, pg_temp.ajd() + 1)), 'erreur_date_invalide', 'RBS3 : un jour de mise en ligne dans le futur est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description, mis_en_ligne_le) values (%L, ''correctif_note'', ''code'', ''x'', %L)', v_e, date '2019-12-31')), 'erreur_date_invalide', 'RBS3 : un jour de mise en ligne avant 2020 est refusé');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_journal where erreur_id = v_e), v_n, 'RBS3 : les gestes refusés n''ont rien écrit');
end $$;
-- Le propriétaire (sans les déclencheurs « utilisateur » : base d'essai jetable) ne peut pas écrire deux fois le même numéro (index unique par espace).
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
alter table public.erreurs_connues disable trigger user;
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$insert into public.erreurs_connues (numero, libelle, type_lecture, champ) values (1, 'Doublon de numéro', 'facture_achat', 'montant_ht')$q$), 'erreur:23505', 'RBS1 : deux fois le numéro 1 dans le même espace : refusé par l''index unique');
  perform pg_temp.egal(pg_temp.essai($q$insert into public.erreurs_connues (numero, libelle, type_lecture, champ) values (1, 'Même numéro', 'facture_achat', 'montant_ht')$q$) = 'erreur:23505', true, 'RBS1 : (idem)');
end $$;
alter table public.erreurs_connues enable trigger user;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');

-- ------------------------------------------------------------------ RBS4 : la RÉCIDIVE, le cœur
do $$
declare
  x uuid; v_old uuid; v_n1 uuid; v_n2 uuid; v_n3 uuid; y uuid; v_j5 uuid; z uuid; v_j6 uuid; v_j0 uuid;
begin
  x := pg_temp.er('Récidive : TTC', 'montant_ttc');
  -- Un écart lu il y a 10 jours, rattaché ; le correctif est mis en ligne il y a 5 jours : « corrigée », AUCUN geste.
  v_old := pg_temp.ec('rbs4-vieux', 'montant_ttc', pg_temp.jour(10));
  perform pg_temp.rat(x, v_old);
  perform pg_temp.egal(pg_temp.resume(x), 'ouverte|1|1|0|0', 'RBS4 : avant le correctif : ouverte, un cas, aucun retour');
  perform pg_temp.cor(x, 5, 'code', 'PR-essai-1');
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|1|1|0|0', 'RBS4 : un écart lu à J-10 (avant la mise en ligne à J-5), même corrigé aujourd''hui : « corrigée », aucun retour, aucun geste');
  perform pg_temp.egal(pg_temp.nb_gestes(x, 'reapparue'), 0, 'RBS4 : aucun geste reapparue');
  -- Trois écarts (trois objets DIFFÉRENTS) lus à J-2, rattachés : « réapparue », UN SEUL geste (cycle 2), les trois comptés.
  v_n1 := pg_temp.ec('rbs4-n1', 'montant_ttc', pg_temp.jour(2));
  v_n2 := pg_temp.ec('rbs4-n2', 'montant_ttc', pg_temp.jour(2, 15));
  v_n3 := pg_temp.ec('rbs4-n3', 'montant_ttc', pg_temp.jour(2, 18));
  perform pg_temp.rat(x, v_n1);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|2|1|1', 'RBS4 : le premier retour : réapparue, cycle 2, un geste');
  perform pg_temp.rat(x, v_n2);
  perform pg_temp.rat(x, v_n3);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|4|3|1', 'RBS4 : trois retours comptés (nb_cas_apres_correctif = 3), UN seul geste (nb_recidives = 1)');
  perform pg_temp.egal(pg_temp.nb_gestes(x, 'reapparue'), 1, 'RBS4 : UN seul geste reapparue pour trois écarts');
  perform pg_temp.egal((select cycle from public.erreurs_connues_journal where erreur_id = x and geste = 'reapparue'), 2, 'RBS4 : le geste reapparue est du cycle 2');
  perform pg_temp.egal(pg_temp.col(x, 'derniere_reapparition_le') is not null and pg_temp.col(x, 'premiere_lecture_apres_correctif') is not null, true, 'RBS4 : la date de réapparition et la première lecture après le correctif sont rendues');
  perform pg_temp.egal(pg_temp.col(x, 'premiere_lecture_apres_correctif')::timestamptz, pg_temp.jour(2), 'RBS4 : « lue pour la première fois le … » = la plus petite date de lecture des retours (J-2 à midi)');
  perform pg_temp.egal(pg_temp.col(x, 'mis_en_ligne_le') || '|' || pg_temp.col(x, 'correctif_type') || '|' || pg_temp.col(x, 'correctif_ref') || '|' || pg_temp.col(x, 'correctif_cycle'),
    (pg_temp.ajd() - 5)::text || '|code|PR-essai-1|1', 'RBS4 : la vue d''état rend le correctif en vigueur (date, type, référence, cycle)');
  -- Le jour de la mise en ligne : un écart lu CE jour-là compte seulement s'il est lu APRÈS la note du correctif (décision de R-B1 après relecture) ; lu la veille à 23 h 59, jamais.
  y := pg_temp.er('Récidive : le jour même', 'montant_ht');
  z := pg_temp.er('Récidive : la veille', 'montant_tva');
  perform pg_temp.cor(y, 5);
  perform pg_temp.cor(z, 5);
  v_j5 := pg_temp.ec('rbs4-j5', 'montant_ht', pg_temp.jour(5, 0, 30));
  v_j6 := pg_temp.ec('rbs4-j6', 'montant_tva', pg_temp.jour(6, 23, 59));
  perform pg_temp.rat(y, v_j5);
  perform pg_temp.rat(z, v_j6);
  perform pg_temp.egal(pg_temp.resume(y), 'corrigee|1|1|0|0', 'RBS4 : un écart lu le JOUR de la mise en ligne (J-5, 00 h 30 Paris) mais AVANT la note du correctif ne compte pas : corrigée');
  perform pg_temp.egal(pg_temp.resume(z), 'corrigee|1|1|0|0', 'RBS4 : un écart lu la veille à 23 h 59 ne compte pas : corrigée');
  v_j0 := pg_temp.er('Récidive : le jour même, après la note', 'montant_ttc');
  perform pg_temp.cor(v_j0, 0);
  perform pg_temp.rat(v_j0, pg_temp.ec('rbs4-j0', 'montant_ttc', now()));
  perform pg_temp.egal(pg_temp.resume(v_j0), 'reapparue|2|1|1|1', 'RBS4 : un écart lu le jour de la mise en ligne APRÈS la note du correctif compte : réapparue');
  insert into t92 values ('RBS4x', x, null), ('RBS4y', y, null), ('RBS4z', z, null);
end $$;

-- ------------------------------------------------------------------ RBS5 : la date de lecture est celle du scan DE LA CORRECTION (leçon de R-A), recette réalisable
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
do $$
declare
  v_f uuid; v_r1 uuid; v_n uuid; c1 uuid; c2 uuid; e_ht uuid; e_ttc uuid; l1 uuid; l2 uuid; v_h uuid; v_k uuid; c3 uuid; c4 uuid; ck uuid; e_des uuid; e_lig uuid; e_k uuid;
begin
  -- En-tête : facture lue (scan lecture:courrier) à J-10 ; correction n° 1 faite, puis sa date reculée à J-3 ; relecture à J-1 ; correction n° 2 faite maintenant.
  v_f := pg_temp.fa('G1', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.premier_scan(v_f, 'lecture:courrier', 10);
  c1 := pg_temp.corr(v_f, 'montant_ht', '900');
  perform pg_temp.hors(format('update public.factures_corrections set corrige_le = now() - interval ''3 days'' where id = %L', c1));
  v_r1 := pg_temp.scan_plus(v_f, 'relecture:fond', -24 * 60, pg_temp.ext('G1', 'regle-2'));
  c2 := pg_temp.corr(v_f, 'montant_ttc', '1100');
  insert into t92 values ('G1c1', c1, null), ('G1c2', c2, null);
  perform pg_temp.egal(pg_temp.lu_le_de(c1), (select cree_le from public.factures_scans where facture_id = v_f and source_nom = 'lecture:courrier'), 'RBS5 : la correction n° 1 (faite à J-3) garde la lecture de J-10');
  perform pg_temp.egal(pg_temp.lu_le_de(c2), (select cree_le from public.factures_scans where id = v_r1), 'RBS5 : la correction n° 2 (faite maintenant) prend la relecture de J-1');
  e_ht := pg_temp.er('Scan : montant HT', 'montant_ht');
  e_ttc := pg_temp.er('Scan : montant TTC', 'montant_ttc');
  perform pg_temp.cor(e_ht, 5);
  perform pg_temp.cor(e_ttc, 5);
  perform pg_temp.rat(e_ht, c1, 'factures_corrections');
  perform pg_temp.rat(e_ttc, c2, 'factures_corrections');
  perform pg_temp.egal(pg_temp.resume(e_ht), 'corrigee|1|1|0|0', 'RBS5 : la correction n° 1 (lue à J-10) n''est PAS un retour pour un correctif à J-5 : corrigée');
  perform pg_temp.egal(pg_temp.resume(e_ttc), 'reapparue|2|1|1|1', 'RBS5 : la correction n° 2 (relecture à J-1) est un retour : réapparue');

  -- Cas de LIGNE : c'est le scan de la ligne qui décide (le scan J-10 pour la ligne d'origine, la relecture J-1 pour la ligne de la relecture).
  v_h := pg_temp.fa('G2', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000), pg_temp.lg('B2000', 'Sable fin', 1, 100)));
  perform pg_temp.premier_scan(v_h, 'lecture:courrier', 10);
  l1 := pg_temp.lig(v_h, 1);
  v_r1 := pg_temp.scan_plus(v_h, 'relecture:fond', -24 * 60, pg_temp.ext('G2', 'regle-2'));
  v_n := pg_temp.ligne_sur(v_h, v_r1, 9, 'Chaux', 100);
  c3 := (public.corriger_ligne(l1, 'ligne_designation', 'Ciment blanc') ->> 'correction_id')::uuid;
  c4 := (public.corriger_ligne(v_n, 'ligne_montant_ht', '90') ->> 'correction_id')::uuid;
  insert into t92 values ('G2c3', c3, null), ('G2c4', c4, null);
  e_des := pg_temp.er('Scan : désignation de ligne', 'ligne_designation');
  e_lig := pg_temp.er('Scan : montant de ligne', 'ligne_montant_ht');
  perform pg_temp.cor(e_des, 5);
  perform pg_temp.cor(e_lig, 5);
  perform pg_temp.rat(e_des, c3, 'factures_corrections');
  perform pg_temp.rat(e_lig, c4, 'factures_corrections');
  perform pg_temp.egal(pg_temp.resume(e_des), 'corrigee|1|1|0|0', 'RBS5 : une ligne du scan J-10 corrigée : pas un retour (c''est le scan de la ligne qui décide)');
  perform pg_temp.egal(pg_temp.resume(e_lig), 'reapparue|2|1|1|1', 'RBS5 : une ligne de la relecture J-1 corrigée : un retour');

  -- Un scan « courriel:courrier » n'est jamais une lecture : la correction garde la dernière vraie lecture (J-10), pas l'arrivée plus récente.
  v_k := pg_temp.fa('G3', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.premier_scan(v_k, 'lecture:courrier', 10);
  perform pg_temp.scan_plus(v_k, 'courriel:courrier', -24 * 60, pg_temp.ext('G3'));
  ck := pg_temp.corr(v_k, 'montant_ht', '900');
  e_k := pg_temp.er('Scan : arrivée du courrier', 'montant_ht');
  perform pg_temp.cor(e_k, 5);
  perform pg_temp.rat(e_k, ck, 'factures_corrections');
  perform pg_temp.egal(pg_temp.lu_le_de(ck), (select cree_le from public.factures_scans where facture_id = v_k and source_nom = 'lecture:courrier'), 'RBS5 : le scan « courriel:courrier » n''est jamais une lecture (la lecture reste celle de J-10)');
  perform pg_temp.egal(pg_temp.resume(e_k), 'corrigee|1|1|0|0', 'RBS5 : donc pas un retour');
  insert into t92 values ('RBS5ht', e_ht, null), ('RBS5ttc', e_ttc, null);
end $$;

-- ------------------------------------------------------------------ RBS6 : journal et cycles
do $$
declare
  x uuid; e1 uuid; e2 uuid; e3 uuid; e4 uuid; b uuid; c uuid; d uuid; v_n int; v_g text;
begin
  x := pg_temp.er('Cycles : HT', 'montant_ht');
  e1 := pg_temp.ec('rbs6-e1', 'montant_ht', pg_temp.jour(2));
  e2 := pg_temp.ec('rbs6-e2', 'montant_ht', pg_temp.tot_ce_matin(5));
  e3 := pg_temp.ec('rbs6-e3', 'montant_ht', pg_temp.tot_ce_matin(1));
  e4 := null;
  perform pg_temp.cor(x, 5, 'code', 'PR-1');
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|1|0|0|0', 'RBS6 : correctif noté à J-5 : corrigée, cycle 1');
  perform pg_temp.rat(x, e1);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|1|1|1', 'RBS6 : premier retour : réapparue, un geste (cycle 2)');
  -- Un NOUVEAU correctif après la réapparition : « corrigée », cycle 2 sur le correctif ; le journal garde TOUT.
  perform pg_temp.cor(x, 1, 'regle_livre', 'REGLE-2');
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|2|1|0|1', 'RBS6 : nouveau correctif (J-1) : « corrigée », cycle courant 2, le retour de J-2 est avant la mise en ligne');
  perform pg_temp.egal(pg_temp.col(x, 'correctif_cycle'), '2', 'RBS6 : le correctif du cycle 2 a le cycle 2');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_journal where erreur_id = x), 3, 'RBS6 : le journal garde tous les gestes (correctif, réapparue, correctif)');
  -- Nouvelle récidive : second geste, nb_recidives = 2, cycle 3.
  perform pg_temp.rat(x, e2);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|3|2|1|2', 'RBS6 : nouvelle récidive (lue après le jour de la mise en ligne, J-1) : second geste, nb_recidives = 2, cycle 3');
  perform pg_temp.egal((select string_agg(geste || cycle, ',' order by ordre) from public.erreurs_connues_journal where erreur_id = x), 'correctif_note1,reapparue2,correctif_note2,reapparue3', 'RBS6 : les cycles posés par la base');
  -- La date de mise en ligne d'un nouveau correctif ne précède pas celle du cycle précédent (J-1) : J-3 refusé, J-1 accepté.
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description, mis_en_ligne_le) values (%L, ''correctif_note'', ''code'', ''x'', %L)', x, pg_temp.ajd() - 3)),
    'erreur_date_anterieure', 'RBS6 : un jour de mise en ligne antérieur à celui du cycle précédent est refusé');
  perform pg_temp.cor(x, 0, 'autre', null);
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|3|2|0|2', 'RBS6 : un correctif mis en ligne aujourd''hui : « corrigée », cycle 3 (les deux retours sont antérieurs)');
  perform pg_temp.egal(pg_temp.col(x, 'correctif_cycle') || '|' || pg_temp.col(x, 'correctif_type'), '3|autre', 'RBS6 : le correctif du cycle 3');
  -- La décision « le jour compte seulement si la lecture est postérieure à la note du correctif » (I1/I2 de la relecture) :
  -- scénario 1 : un écart lu aujourd'hui à 00 h 01, rattaché APRÈS un correctif mis en ligne aujourd'hui : un cas, jamais un retour (lu avant la note).
  perform pg_temp.rat(x, e3);
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|3|3|0|2', 'RBS6 : écart lu le jour de la mise en ligne, avant la note du correctif : un cas, pas un retour, aucun geste de plus');
  -- scénario 2 : un écart lu aujourd'hui APRÈS la note du correctif : un retour.
  e4 := pg_temp.ec('rbs6-e4', 'montant_ht', now());
  perform pg_temp.rat(x, e4);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|4|4|1|3', 'RBS6 : écart lu le jour de la mise en ligne, après la note du correctif : un retour, un geste (cycle 4)');
  insert into t92 values ('RBS6x', x, null);
end $$;
do $$
declare x2 uuid; x2b uuid; x3 uuid; x4 uuid; e uuid; v_x uuid := pg_temp.id('RBS4x');
begin
  -- Un correctif SANS date : « ouverte » (jamais « corrigée » sans date), même avec un écart rattaché lu après ; la note qui le remplace avec une date : « corrigée ».
  x2 := pg_temp.er('Cycles : sans date', 'montant_ht');
  e := pg_temp.ec('rbs6-sd', 'montant_ht', pg_temp.jour(10));
  perform pg_temp.rat(x2, e);
  perform pg_temp.cor(x2, null);
  perform pg_temp.egal(pg_temp.resume(x2), 'ouverte|1|1|0|0', 'RBS6 : un correctif SANS date : « ouverte »');
  perform pg_temp.egal(pg_temp.col(x2, 'correctif_ordre') is not null and pg_temp.col(x2, 'mis_en_ligne_le') is null, true, 'RBS6 : (le correctif sans date est bien le correctif en vigueur)');
  perform pg_temp.cor(x2, 5);
  perform pg_temp.egal(pg_temp.resume(x2), 'corrigee|1|1|0|0', 'RBS6 : la note qui le remplace, avec une date : « corrigée »');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_journal where erreur_id = x2 and geste = 'correctif_note'), 2, 'RBS6 : les deux notes restent dans le journal');
  x2b := pg_temp.er('Cycles : sans date, un écart lu après', 'montant_ht');
  perform pg_temp.rat(x2b, pg_temp.ec('rbs6-sd2', 'montant_ht', pg_temp.jour(2)));
  perform pg_temp.cor(x2b, null);
  perform pg_temp.egal(pg_temp.resume(x2b), 'ouverte|1|1|0|0', 'RBS6 : sans date, même un écart lu après n''est jamais un retour : « ouverte », aucun geste');
  -- Un correctif noté AVEC une date alors que des écarts rattachés sont déjà lus après : « réapparue » d'emblée, UN SEUL geste.
  x3 := pg_temp.er('Cycles : réapparue d''emblée', 'montant_ht');
  perform pg_temp.rat(x3, pg_temp.ec('rbs6-d1', 'montant_ht', pg_temp.jour(2)));
  perform pg_temp.rat(x3, pg_temp.ec('rbs6-d2', 'montant_ht', pg_temp.jour(3)));
  perform pg_temp.egal(pg_temp.resume(x3), 'ouverte|1|2|0|0', 'RBS6 : avant le correctif : ouverte, deux cas');
  perform pg_temp.cor(x3, 5);
  perform pg_temp.egal(pg_temp.resume(x3), 'reapparue|2|2|2|1', 'RBS6 : le correctif noté avec des écarts déjà lus après : réapparue d''emblée, UN geste, les deux comptés');
  -- « rouverte » : redevient « ouverte », le correctif n'est plus en vigueur, le journal est complet.
  x4 := pg_temp.er('Cycles : rouverte', 'montant_ht');
  perform pg_temp.cor(x4, 5);
  perform pg_temp.egal(pg_temp.resume(x4), 'corrigee|1|0|0|0', 'RBS6 : corrigée avant la réouverture');
  perform pg_temp.ges(x4, 'rouverte', 'Le correctif ne tient pas');
  perform pg_temp.egal(pg_temp.resume(x4), 'ouverte|1|0|0|0', 'RBS6 : rouverte : « ouverte »');
  perform pg_temp.egal(pg_temp.col(x4, 'correctif_ordre'), null, 'RBS6 : le correctif n''est plus en vigueur');
  perform pg_temp.egal((select string_agg(geste, ',' order by ordre) from public.erreurs_connues_journal where erreur_id = x4), 'correctif_note,rouverte', 'RBS6 : le journal est complet');
  perform pg_temp.cor(x4, 4);
  perform pg_temp.egal(pg_temp.resume(x4), 'corrigee|1|0|0|0', 'RBS6 : un nouveau correctif après la réouverture : « corrigée »');
  -- Un second « reapparue » écrit à la main dans le même cycle : refusé (la garde)…
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''reapparue'')', v_x)), 'erreur_reapparition_injustifiee', 'RBS6 : un second « reapparue » dans le même cycle écrit à la main : refusé par la garde');
  perform pg_temp.egal(pg_temp.nb_gestes(v_x, 'reapparue'), 1, 'RBS6 : (toujours un seul)');
end $$;
-- … et par l'index unique partiel (le filet), garde et cycle coupés : le propriétaire écrit directement le même cycle.
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
alter table public.erreurs_connues_journal disable trigger user;
do $$
declare v_x uuid := pg_temp.id('RBS4x');
begin
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, cycle) values (%L, ''reapparue'', 2)', v_x)), 'erreur:23505', 'RBS6 : l''index unique partiel refuse un second « reapparue » du même cycle (filet de la garde)');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, cycle) values (%L, ''reapparue'', 9)', v_x)), 'lignes:1', 'RBS6 : un autre cycle passe l''index (le filet vise le cycle)');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, cycle, description) values (%L, ''reapparue'', 10, ''x'')', v_x)), 'erreur:23514', 'RBS3 : « reapparue » avec une description est refusé par la contrainte de cohérence (déclencheurs coupés)');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, cycle, mis_en_ligne_le) values (%L, ''rouverte'', 10, current_date)', v_x)), 'erreur:23514', 'RBS3 : un jour de mise en ligne hors « correctif_note » est refusé par la contrainte de cohérence (déclencheurs coupés)');
end $$;
alter table public.erreurs_connues_journal enable trigger user;
-- La ligne d'essai du filet (cycle 9) fausse le compte de l'erreur RBS4x : on ne s'en sert plus.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');

-- ------------------------------------------------------------------ RBS7 : statut recalculé, trace gardée
do $$
declare x uuid; e uuid; x2 uuid; e1 uuid; e1b uuid; xt uuid; xt2 uuid; f uuid; f2 uuid; c uuid; c2 uuid; autre uuid; v_ok boolean;
begin
  x := pg_temp.er('Statut recalculé : « Autre »', 'montant_ttc');
  e := pg_temp.ec('rbs7-e', 'montant_ttc', pg_temp.jour(2));
  perform pg_temp.cor(x, 5);
  perform pg_temp.rat(x, e);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|1|1|1', 'RBS7 : un retour : réapparue, un geste');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values ('ecarts_lecture', e, 'autre', 'avoir envoyé par le fournisseur');
  perform pg_temp.egal(pg_temp.resume(x), 'corrigee|2|1|0|1', 'RBS7 : l''écart devient « Autre » (091) : l''erreur redevient « corrigée », le geste et nb_recidives restent');
  perform pg_temp.egal(pg_temp.nb_gestes(x, 'reapparue'), 1, 'RBS7 : le geste reapparue est gardé');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', e, 'ia_trompee');
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|1|1|1', 'RBS7 : repassé à « L''IA s''est trompée » : « réapparue » de nouveau, SANS second geste');
  perform pg_temp.egal(pg_temp.nb_gestes(x, 'reapparue'), 1, 'RBS7 : toujours UN geste');

  -- Un écart annulé (une correction plus récente de la même clé) : « corrigée », la trace reste.
  x2 := pg_temp.er('Statut recalculé : écart annulé', 'montant_ttc');
  perform pg_temp.cor(x2, 5);
  e1 := pg_temp.ec('rbs7-annule', 'montant_ttc', pg_temp.jour(2));
  perform pg_temp.rat(x2, e1);
  perform pg_temp.egal(pg_temp.resume(x2), 'reapparue|2|1|1|1', 'RBS7 : un retour : réapparue');
  e1b := pg_temp.ec('rbs7-annule', 'montant_ttc', pg_temp.jour(2, 14), null, '100');   -- même clé, valeur humaine = valeur lue : l'ancien n'est plus en vigueur et le nouveau n'est pas un écart
  perform pg_temp.egal(pg_temp.resume(x2), 'corrigee|2|1|0|1', 'RBS7 : l''écart est annulé par une correction plus récente : « corrigée », le geste reste');

  -- Un « rattrapage » : l'appel direct de la fonction de constat d'une erreur « réapparue » sans geste écrit UN geste ; idempotent.
  -- Facture de TEST démarquée APRÈS le rattachement : « réapparue » avec nb_recidives = 0 (trace en retard).
  f := pg_temp.fa('T1', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.premier_scan(f, 'lecture:courrier', 2);
  c := pg_temp.corr(f, 'montant_ht', '900');
  perform public.marquer_test_facture(f, true, 'alice@exemple.test');
  xt := pg_temp.er('Statut recalculé : facture de test', 'montant_ht');
  perform pg_temp.cor(xt, 5);
  perform pg_temp.rat(xt, c, 'factures_corrections');
  perform pg_temp.egal(pg_temp.resume(xt), 'corrigee|1|1|0|0', 'RBS7 : une facture de test ne compte jamais : « corrigée », aucun geste');
  perform public.marquer_test_facture(f, false, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.resume(xt), 'reapparue|1|1|1|0', 'RBS7 : facture démarquée : « réapparue » avec nb_recidives = 0 (la trace a du retard, le statut est juste)');
  perform pg_temp.egal(public.erreurs_constater_reapparition(xt), true, 'RBS7 : la fonction de constat d''une erreur « réapparue » sans geste écrit UN geste');
  perform pg_temp.egal(pg_temp.resume(xt), 'reapparue|2|1|1|1', 'RBS7 : le geste est écrit (cycle 2)');
  perform pg_temp.egal(public.erreurs_constater_reapparition(xt), false, 'RBS7 : idempotente : un second appel n''écrit rien');
  perform pg_temp.egal(pg_temp.nb_gestes(xt, 'reapparue'), 1, 'RBS7 : toujours UN geste');
  perform pg_temp.egal(public.erreurs_constater_reapparition(x2), false, 'RBS7 : une erreur « corrigée » : rien à constater');
  -- Un geste SUIVANT rattrape la trace : un autre rattachement sur l'erreur.
  f2 := pg_temp.fa('T2', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.premier_scan(f2, 'lecture:courrier', 2);
  c2 := pg_temp.corr(f2, 'montant_ht', '900');
  perform public.marquer_test_facture(f2, true, 'alice@exemple.test');
  xt2 := pg_temp.er('Statut recalculé : rattrapage par un geste', 'montant_ht');
  perform pg_temp.cor(xt2, 5);
  perform pg_temp.rat(xt2, c2, 'factures_corrections');
  perform public.marquer_test_facture(f2, false, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.resume(xt2), 'reapparue|1|1|1|0', 'RBS7 : (deuxième facture démarquée) réapparue sans geste');
  perform pg_temp.rat(xt2, pg_temp.ec('rbs7-rattrape', 'montant_ht', pg_temp.jour(9)));
  perform pg_temp.egal(pg_temp.resume(xt2), 'reapparue|2|2|1|1', 'RBS7 : un rattachement suivant rattrape la trace : un geste, nb_recidives = 1');
  insert into t92 values ('RBS7x', x, null);
end $$;

-- ------------------------------------------------------------------ RBS8 : rattachement
do $$
declare
  a uuid; b uuid; eA uuid; eC uuid; eD uuid; eE uuid; f uuid; v_ligne uuid := gen_random_uuid(); c uuid; cx uuid; ch uuid; en uuid; d uuid; ex uuid; v_n int; v_cas int;
  v_rat text := 'insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (%L, %L, %L, %L, %L)';
begin
  a := pg_temp.er('Rattachement : A', 'montant_ttc');
  b := pg_temp.er('Rattachement : B', 'montant_ttc');
  eA := pg_temp.ec('rbs8-1', 'montant_ttc', pg_temp.jour(3));
  eC := pg_temp.ec('rbs8-c', 'montant_ttc', pg_temp.jour(3));
  eD := pg_temp.ec('rbs8-d', 'montant_ttc', pg_temp.jour(3));
  -- Un seul motif courant par écart : re-rattacher à un autre motif (l'ancien ne l'a plus), retirer ne le lui rend pas.
  perform pg_temp.rat(a, eA);
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eA and erreur_id = a), 1, 'RBS8 : l''écart est rattaché à A');
  perform pg_temp.rat(b, eA);
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eA and erreur_id = a), 0, 'RBS8 : re-rattaché à B : A ne l''a plus');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eA and erreur_id = b), 1, 'RBS8 : B l''a');
  perform pg_temp.egal(pg_temp.col(a, 'nb_cas') || '|' || pg_temp.col(b, 'nb_cas'), '0|1', 'RBS8 : les comptes suivent');
  perform pg_temp.rat(b, eA, 'ecarts_lecture', true);
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eA), 0, 'RBS8 : retiré : l''écart n''est plus rattaché, et A ne le retrouve PAS');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, a, 'ecarts_lecture', eA, 'main', true)), 'rattachement_rien_a_retirer', 'RBS8 : retirer un écart déjà retiré : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, a, 'ecarts_lecture', eD, 'main', true)), 'rattachement_rien_a_retirer', 'RBS8 : retirer un écart jamais rattaché : refusé');
  perform pg_temp.rat(a, eC);
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, b, 'ecarts_lecture', eC, 'main', true)), 'rattachement_rien_a_retirer', 'RBS8 : retirer d''un AUTRE motif que le courant : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, a, 'ecarts_lecture', eC, 'main', false)), 'rattachement_deja', 'RBS8 : rattacher deux fois au même motif : refusé');
  perform pg_temp.rat(a, eA);   -- retiré puis rattaché de nouveau : permis
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eA and erreur_id = a), 1, 'RBS8 : un écart retiré peut être rattaché de nouveau');
  -- Proposition simulée de l'IA : refusée pour un écart déjà rattaché par une personne (même retiré) ; ignorée des vues sinon.
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, b, 'ecarts_lecture', eC, 'ia_propose', false)), 'rattachement_ia_refuse', 'RBS8 : une proposition de l''IA pour un écart déjà rattaché par une personne : refusée');
  perform pg_temp.rat(a, eD, 'ecarts_lecture', false, 'main');
  perform pg_temp.rat(a, eD, 'ecarts_lecture', true, 'main');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, b, 'ecarts_lecture', eD, 'ia_propose', false)), 'rattachement_ia_refuse', 'RBS8 : (même retiré) refusée');
  eE := pg_temp.ec('rbs8-e', 'montant_ttc', pg_temp.jour(3));
  perform pg_temp.cor(b, 5);
  perform pg_temp.rat(b, eE, 'ecarts_lecture', false, 'ia_propose');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_ecarts where ecart_id = eE and origine = 'ia_propose'), 1, 'RBS8 : une proposition de l''IA pour un écart sans choix de personne est écrite');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_cas where ecart_id = eE), 0, 'RBS8 : une ligne ia_propose seule ne compte dans AUCUNE vue (cas)');
  perform pg_temp.egal(pg_temp.resume(b), 'corrigee|1|0|0|0', 'RBS8 : ni dans la vue d''état (aucun cas, aucun retour)');
  perform pg_temp.rat(b, eE);
  perform pg_temp.egal(pg_temp.resume(b), 'reapparue|2|1|1|1', 'RBS8 : le choix d''une personne par-dessus une proposition de l''IA est permis et compte');
  -- Refus : champ différent, champ nul, fournisseur différent ou absent, écart inexistant.
  ch := pg_temp.er('Rattachement : HT', 'montant_ht');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, ch, 'ecarts_lecture', pg_temp.ec('rbs8-ttc', 'montant_ttc', pg_temp.jour(3)), 'main', false)), 'rattachement_type_champ_different', 'RBS8 : un champ différent : refusé');
  f := pg_temp.fa('R1', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := gen_random_uuid();
  perform pg_temp.hors(format('insert into public.factures_corrections (id, facture_id, ligne_id, champ, valeur, valeur_lue, genre, motif_type, regle_m16, cree_par, par_ou) values (%L, %L, %L, null, null, null, ''ajout_ligne'', ''non_precise'', true, ''alice@exemple.test'', ''ecran'')', c, f, v_ligne));
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where ecart_id = c), 1, 'RBS8 : (la ligne ajoutée à la main est bien dans la vue des écarts)');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, ch, 'factures_corrections', c, 'main', false)), 'rattachement_type_champ_different', 'RBS8 : une ligne ajoutée à la main (champ nul) : refusée');
  en := pg_temp.er('Rattachement : un fournisseur', 'montant_ttc', 'fournisseur-x');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, en, 'ecarts_lecture', pg_temp.ec('rbs8-y', 'montant_ttc', pg_temp.jour(3), 'fournisseur-y'), 'main', false)), 'rattachement_entite_differente', 'RBS8 : un autre fournisseur : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, en, 'ecarts_lecture', pg_temp.ec('rbs8-sans', 'montant_ttc', pg_temp.jour(3)), 'main', false)), 'rattachement_entite_differente', 'RBS8 : un écart sans fournisseur pour un motif qui en vise un : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, en, 'ecarts_lecture', pg_temp.ec('rbs8-x', 'montant_ttc', pg_temp.jour(3), 'fournisseur-x'), 'main', false)), 'ok', 'RBS8 : le bon fournisseur : accepté');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, a, 'ecarts_lecture', gen_random_uuid(), 'main', false)), 'rattachement_ecart_introuvable', 'RBS8 : un écart inexistant : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_rat, a, 'factures_corrections', eC, 'main', false)), 'rattachement_ecart_introuvable', 'RBS8 : un écart d''ecarts_lecture n''est pas une correction de facture : refusé');
  -- Un écart DISPARU de l'historique (correction archivée) : la ligne reste (« donnée manquante »), comptée dans nb_cas, jamais un retour.
  f := pg_temp.fa('R2', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.premier_scan(f, 'lecture:courrier', 2);
  cx := pg_temp.corr(f, 'montant_ttc', '1100');
  d := pg_temp.er('Rattachement : disparu', 'montant_ttc');
  perform pg_temp.cor(d, 5);
  perform pg_temp.rat(d, cx, 'factures_corrections');
  perform pg_temp.egal(pg_temp.resume(d), 'reapparue|2|1|1|1', 'RBS8 : (avant l''archivage) un retour');
  perform pg_temp.hors(format('update public.factures_corrections set archive_le = now(), archive_par = ''alice@exemple.test'' where id = %L', cx));
  perform pg_temp.egal((select ecart_present::text || '|' || est_retour::text || '|' || coalesce(objet_id, '∅') from public.v_erreurs_connues_cas where ecart_id = cx), 'false|false|∅', 'RBS8 : écart disparu : la ligne RESTE, ecart_present faux, jamais un retour');
  perform pg_temp.egal(pg_temp.resume(d), 'corrigee|2|1|0|1', 'RBS8 : comptée dans nb_cas, plus un retour : « corrigée » (le geste reste)');
  insert into t92 values ('RBS8d', d, null);
end $$;

-- ------------------------------------------------------------------ RBS9 : machine à états
do $$
declare x uuid; xc uuid; xo uuid; xr uuid; xs uuid; e uuid;
begin
  x := pg_temp.er('États : classée', 'montant_ttc');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''rouverte'')', x)), 'erreur_rien_a_rouvrir', 'RBS9 : rouvrir une erreur sans correctif ni classement : refusé');
  perform pg_temp.ges(x, 'classee_sans_suite', 'Pas une vraie erreur');
  perform pg_temp.egal(pg_temp.col(x, 'statut') || '|' || (pg_temp.col(x, 'classee_le') is not null)::text, 'classee_sans_suite|true', 'RBS9 : classée sans suite');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''classee_sans_suite'')', x)), 'erreur_deja_classee', 'RBS9 : classer deux fois : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description) values (%L, ''correctif_note'', ''code'', ''x'')', x)), 'erreur_classee', 'RBS9 : un correctif sur une erreur classée : refusé');
  e := pg_temp.ec('rbs9-e', 'montant_ttc', pg_temp.jour(2));
  perform pg_temp.rat(x, e);
  perform pg_temp.egal(pg_temp.resume(x), 'classee_sans_suite|1|1|0|0', 'RBS9 : classée : un rattachement est permis, le statut reste « classée sans suite »');
  perform pg_temp.ges(x, 'rouverte');
  perform pg_temp.egal(pg_temp.resume(x), 'ouverte|1|1|0|0', 'RBS9 : rouvrir une erreur classée : « ouverte »');
  perform pg_temp.egal(pg_temp.col(x, 'classee_le'), null, 'RBS9 : (plus de date de classement)');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''rouverte'')', x)), 'erreur_rien_a_rouvrir', 'RBS9 : rouvrir une erreur déjà rouverte (rien à rouvrir) : refusé');
  perform pg_temp.cor(x, 5);
  perform pg_temp.egal(pg_temp.resume(x), 'reapparue|2|1|1|1', 'RBS9 : après la réouverture, un correctif : l''écart déjà rattaché et lu après : réapparue');
  -- Un « reapparue » écrit à la main sans justification : refusé (erreur ouverte, corrigée, ou déjà tracée).
  xo := pg_temp.er('États : faux geste (ouverte)', 'montant_ttc');
  xc := pg_temp.er('États : faux geste (corrigée)', 'montant_ttc');
  perform pg_temp.cor(xc, 5);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''reapparue'')', xo)), 'erreur_reapparition_injustifiee', 'RBS9 : un « reapparue » sur une erreur ouverte : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''reapparue'')', xc)), 'erreur_reapparition_injustifiee', 'RBS9 : un « reapparue » sur une erreur corrigée : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''reapparue'')', x)), 'erreur_reapparition_injustifiee', 'RBS9 : un « reapparue » déjà tracé pour ce cycle : refusé');
  -- Rouvrir un correctif sans date est permis (il existe un correctif en vigueur).
  xs := pg_temp.er('États : correctif sans date', 'montant_ttc');
  perform pg_temp.cor(xs, null);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''rouverte'')', xs)), 'ok', 'RBS9 : rouvrir une erreur dont le correctif n''a pas de date : permis');
  -- Une erreur inconnue : la clé étrangère refuse (23503), jamais un faux succès.
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''rouverte'')', gen_random_uuid())), 'erreur:23503', 'RBS9 : un geste sur une erreur inconnue : refusé par la clé étrangère');
end $$;

-- ------------------------------------------------------------------ RBS11 : le retour arrière retire seulement les droits de porte ; rien n'est effacé ; la mesure de R-A marche encore ; rejouer 092 remet les droits
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table avant_revenir_92 as
  select (select count(*) from public.erreurs_connues) as n_erreurs, (select count(*) from public.erreurs_connues_journal) as n_journal, (select count(*) from public.erreurs_connues_ecarts) as n_ecarts,
         (select count(*) from public.ecarts_causes) as n_causes, (select count(*) from public.factures_corrections) as n_corr;
\ir ../scripts/092-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
declare t text;
begin
  foreach t in array array['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts', 'v_erreurs_connues_correctifs', 'v_erreurs_connues_cas', 'v_erreurs_connues_etat'] loop
    perform pg_temp.egal(pg_temp.essai(format('select 1 from public.%I limit 1', t)), 'erreur:42501', 'RBS11 : après le retour arrière, porte ne lit plus ' || t);
  end loop;
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues (libelle, type_lecture, champ) values (''Après le retour'', ''facture_achat'', ''montant_ht'')')), 'erreur:42501', 'RBS11 : porte n''écrit plus d''erreur');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste) values (%L, ''rouverte'')', pg_temp.id('RBS4x'))), 'erreur:42501', 'RBS11 : ni de geste');
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (%L, ''ecarts_lecture'', %L, ''main'')', pg_temp.id('RBS4x'), pg_temp.id('RBS1ecart'))), 'erreur:42501', 'RBS11 : ni de rattachement');
  perform pg_temp.egal(pg_temp.essai(format('select public.erreurs_constater_reapparition(%L)', pg_temp.id('RBS4x'))), 'erreur:42501', 'RBS11 : ni n''appelle la fonction de constat');
  -- La mesure de R-A (091) marche encore : le « pourquoi » d'un écart s'écrit, la vue des écarts se lit.
  perform pg_temp.egal(pg_temp.essai(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', pg_temp.id('RBS1ecart'))), 'lignes:1', 'RBS11 : le changement de « pourquoi » de R-A marche encore');
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.v_ecarts_lecture') like 'lignes:%', true, 'RBS11 : la vue des écarts de R-A se lit encore');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select n_erreurs || '|' || n_journal || '|' || n_ecarts || '|' || n_corr from avant_revenir_92),
    (select (select count(*) from public.erreurs_connues) || '|' || (select count(*) from public.erreurs_connues_journal) || '|' || (select count(*) from public.erreurs_connues_ecarts) || '|' || (select count(*) from public.factures_corrections)),
    'RBS11 : aucune ligne n''est effacée par le retour arrière');
  perform pg_temp.egal((select count(*)::int from public.v_erreurs_connues_etat) > 0, true, 'RBS11 : les lignes restent lisibles par le propriétaire');
end $$;
\ir ../migrations/092_erreurs_connues.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_92(), pg_temp.droits_92_attendus(), 'RBS11 : rejouer 092 remet les droits des tables et des vues');
  perform pg_temp.egal(pg_temp.droits_fonctions_92(), pg_temp.droits_fonctions_92_attendus(), 'RBS11 : et ceux des fonctions');
end $$;
-- Après un rejeu de 007 puis de 091 puis de 092, les droits sont encore exactement ceux de la spec.
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_92(), pg_temp.droits_92_attendus(), 'RBS2 : APRÈS un nouveau rejeu de 007, 091 puis 092, les droits des tables et des vues sont encore ceux de la spec');
  perform pg_temp.egal(pg_temp.droits_fonctions_92(), pg_temp.droits_fonctions_92_attendus(), 'RBS2 : et ceux des fonctions');
end $$;

-- ------------------------------------------------------------------ RBS10 et RBS13 : la mesure de R-A est INTACTE ; le fichier de 092 ne recalcule rien de la lecture et ne cite ni adresse ni 088
-- Le fichier de la migration est lu par psql (depuis la racine du dépôt ; sinon la vérification du texte est signalée « non faite » au lieu d'échouer en silence).
\set f092 `cat outils/base/migrations/092_erreurs_connues.sql 2>/dev/null || cat ../migrations/092_erreurs_connues.sql 2>/dev/null || true`
create temp table fichier_092 as select :'f092'::text as t;
do $$
declare v text := (select t from fichier_092);
begin
  if coalesce(v, '') = '' then
    raise exception 'RBS10 : fichier de la migration introuvable : lancer tester.js depuis la racine du dépôt';
  end if;
  perform pg_temp.egal(v ~* '(factures_scans|scan_affiche_facture|lignes_facture_lues|source_nom)', false, 'RBS10 : aucun des mots factures_scans, scan_affiche_facture, lignes_facture_lues, source_nom dans le fichier de 092 (commentaires compris)');
  perform pg_temp.egal(v ~* 'reglages_ia', false, 'RBS10 : aucune mention de la table de la migration 088 dans 092');
  perform pg_temp.egal(v ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', false, 'RBS13 : aucune adresse e-mail dans 092');
  perform pg_temp.egal(v ~* '(alter\s+table\s+public\.(ecarts_|factures_)|create\s+trigger[^;]*\s+on\s+public\.(ecarts_lecture|ecarts_causes)\s)', false, 'RBS10 : 092 ne modifie aucune table de 091 et ne pose aucun déclencheur dessus');
end $$;
create or replace function pg_temp.empreinte_92() returns table(quoi text, valeur text) language plpgsql as $$
declare t text;
begin
  foreach t in array array['ecarts_lecture', 'ecarts_causes', 'factures_corrections', 'factures_scans', 'lignes_facture_lues'] loop
    quoi := t || ' : lignes';
    execute format('select count(*)::text || ''|'' || coalesce(md5(string_agg(x::text, ''|'' order by x.id)), '''') from public.%I x', t) into valeur;
    return next;
    quoi := t || ' : colonnes';
    select md5(string_agg(c.column_name || ':' || c.data_type || ':' || c.is_nullable || ':' || coalesce(c.column_default, ''), ',' order by c.ordinal_position)) into valeur
      from information_schema.columns c where c.table_schema = 'public' and c.table_name = t;
    return next;
    quoi := t || ' : déclencheurs et contraintes';
    select md5(coalesce((select string_agg(g.tgname, ',' order by g.tgname) from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and not g.tgisinternal), '')
               || coalesce((select string_agg(k.conname || pg_get_constraintdef(k.oid), ',' order by k.conname) from pg_constraint k where k.conrelid = ('public.' || t)::regclass), '')) into valeur;
    return next;
  end loop;
  quoi := 'v_ecarts_lecture : colonnes';
  select md5(string_agg(c.column_name || ':' || c.data_type, ',' order by c.ordinal_position)) into valeur from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'v_ecarts_lecture';
  return next;
end $$;
grant execute on function pg_temp.empreinte_92() to public;
create temp table empreintes_92 (quand text, quoi text, valeur text);
-- Les trois vues, les trois tables et les fonctions de 092 sont retirées (base d'essai jetable) ; l'empreinte « avant » est prise SANS elles ; 092 est jouée DEUX fois ; les empreintes sont comparées.
-- 107 : ses deux vues de suivi lisent les tables du registre : les retirer d'abord (elles ne sont pas remises : la fin du fichier ne lit que 092).
-- 116 : sa vue lit v_erreurs_connues_cas ; les retirer d'abord (elles ne sont pas remises : la fin du fichier ne les lit pas).
drop view if exists public.v_ecarts_suivi, public.v_erreurs_connues_suivi, public.v_erreurs_connues_rallumage;
drop view if exists public.v_erreurs_connues_etat, public.v_erreurs_connues_cas, public.v_erreurs_connues_correctifs;
drop table public.erreurs_connues_ecarts, public.erreurs_connues_journal, public.erreurs_connues;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition') loop
    execute format('drop function %s', f.sig);
  end loop;
end $$;
insert into empreintes_92 select 'avant', quoi, valeur from pg_temp.empreinte_92();
\ir ../migrations/092_erreurs_connues.sql
insert into empreintes_92 select 'apres', quoi, valeur from pg_temp.empreinte_92();
\ir ../migrations/092_erreurs_connues.sql
insert into empreintes_92 select 'apres2', quoi, valeur from pg_temp.empreinte_92();
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare x record;
begin
  perform pg_temp.egal((select count(*)::int from empreintes_92 where quand = 'avant'), 16, 'RBS10 : seize empreintes avant (lignes, colonnes, déclencheurs et contraintes de cinq tables, colonnes de la vue des écarts)');
  for x in select a.quoi, a.valeur v0, b.valeur v1, c.valeur v2 from empreintes_92 a join empreintes_92 b on b.quand = 'apres' and b.quoi = a.quoi join empreintes_92 c on c.quand = 'apres2' and c.quoi = a.quoi where a.quand = 'avant' loop
    perform pg_temp.egal(x.v1, x.v0, 'RBS10 : ' || x.quoi || ' identique après l''installation de 092');
    perform pg_temp.egal(x.v2, x.v0, 'RBS10 : ' || x.quoi || ' identique après son rejeu');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues), 0, 'RBS10 : les trois tables neuves naissent vides (aucune donnée métier)');
  perform pg_temp.egal((select count(*)::int from public.erreurs_connues_journal) + (select count(*)::int from public.erreurs_connues_ecarts), 0, 'RBS10 : (journal et rattachements aussi)');
  perform pg_temp.egal(pg_temp.droits_92(), pg_temp.droits_92_attendus(), 'RBS10 : droits exacts après la réinstallation');
end $$;
