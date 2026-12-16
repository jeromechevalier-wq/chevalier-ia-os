-- 91 : la MESURE de « où l'IA se trompe » (migration 091, PR R-A). Données INVENTÉES seulement (espaces espace-a et espace-b, personne alice@exemple.test, Fournisseur A). Exemples à 100 €.
-- Chaque message d'erreur commence par le numéro du critère (RA1 à RA20). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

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
-- Le detail de l'erreur d'une requête qui doit échouer (« ok » si elle passe).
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
create temp table t91 (nom text primary key, id uuid, txt text);
grant select, insert, update on t91 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t91 where nom = p $$;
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
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', (select txt from t91 where nom = current_setting('app.espace_id') || '/FO'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into t91 values (current_setting('app.espace_id') || '/' || p_nom, v_f, null);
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
-- scan_dernier(f) : l'identifiant du plus récent scan (par rang) de la facture ; scan_de(f, source) : celui d'une source.
create or replace function pg_temp.scan_de(p_f uuid, p_source text) returns uuid language sql as $$
  select id from public.factures_scans where facture_id = p_f and source_nom = p_source order by rang desc limit 1
$$;
-- Le premier scan (celui du robot) devient le scan d'ARRIVÉE du Courrier (« courriel:courrier », sans extraction, avec l'erreur « lecture non branchée »), daté de p_jours jours avant.
create or replace function pg_temp.arrivee(p_f uuid, p_jours integer) returns uuid language plpgsql as $$
declare v_s uuid := (select id from public.factures_scans where facture_id = p_f order by rang limit 1);
begin
  perform pg_temp.hors(format('update public.factures_scans set source_nom = ''courriel:courrier'', source_ref = %L, cree_le = now() - make_interval(days => %s), extraction = null, extraction_erreur = ''lecture non branchée'' where id = %L',
                              gen_random_uuid()::text, p_jours, v_s));
  return v_s;
end $$;
-- Le premier scan (celui du robot) change de source et de date, SANS toucher à son extraction (une lecture « depot » ordinaire, par exemple).
create or replace function pg_temp.premier_scan(p_f uuid, p_source text, p_jours integer) returns uuid language plpgsql as $$
declare v_s uuid := (select id from public.factures_scans where facture_id = p_f order by rang limit 1);
begin
  perform pg_temp.hors(format('update public.factures_scans set source_nom = %L, source_ref = %L, cree_le = now() - make_interval(days => %s) where id = %L', p_source, gen_random_uuid()::text, p_jours, v_s));
  return v_s;
end $$;
-- Une extraction de lecture, avec le SIREN du Fournisseur A de l'espace courant (le recalage de la fiche lit le scan affiché) : mode de lecture et règle du fournisseur.
create or replace function pg_temp.ext(p_numero text, p_regle text default null, p_mode text default 'ia') returns jsonb language sql as $$
  select jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', (select txt from t91 where nom = current_setting('app.espace_id') || '/FO')))
         || case when p_mode is null then '{}'::jsonb else jsonb_build_object('lecture', p_mode) end
         || case when p_regle is null then '{}'::jsonb else jsonb_build_object('regle_fournisseur', p_regle) end
$$;
-- Un scan de plus sur la facture (copie des colonnes du premier), de source, de date et d'extraction choisies (extraction nulle = scan d'arrivée du Courrier).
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
-- La vue, une ligne (par correction ou écart).
create or replace function pg_temp.v(p_id uuid) returns public.v_ecarts_lecture language sql as $$ select * from public.v_ecarts_lecture where ecart_id = p_id $$;
create or replace function pg_temp.corr(p_f uuid, p_champ text, p_valeur text, p_motif text default 'erreur_de_lecture') returns uuid language sql as $$
  select (public.corriger_champ(p_f, p_champ, p_valeur, p_motif) ->> 'correction_id')::uuid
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
    v_s := pg_temp.siren(case e when 'espace-a' then '9100001' else '9100002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    insert into t91 values (e || '/FOID', x.entreprise_id, null), (e || '/FO', null, v_s);
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ RA3 : les listes fermées (type, objet, champ) ; la liste des champs = les deux fonctions de 074 et 075
reset role;
do $$
declare v_def text := pg_get_constraintdef((select k.oid from pg_constraint k where k.conname = 'ecarts_lecture_champ_liste'), true); v_n int := 0; c text;
begin
  perform pg_temp.egal(array_length(public.liste_champs_entete_facture() || public.liste_champs_ligne_facture(), 1), 16, 'RA3 : 8 champs d''en-tête + 8 champs de ligne');
  foreach c in array (public.liste_champs_entete_facture() || public.liste_champs_ligne_facture()) loop
    if v_def like '%''' || c || '''%' then v_n := v_n + 1; end if;
  end loop;
  perform pg_temp.egal(v_n, 16, 'RA3 : la liste fermée des champs contient EXACTEMENT les champs de liste_champs_entete_facture() et de liste_champs_ligne_facture()');
  perform pg_temp.egal((select count(*)::int from regexp_matches(v_def, '''[a-z_]+''', 'g')) - 1, 16, 'RA3 : et rien d''autre (16 valeurs ; le 1 retiré est le type « facture_achat »)');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('ecarts_lecture_type_liste', 'ecarts_lecture_objet_type_liste', 'ecarts_lecture_champ_liste', 'ecarts_causes_source_liste', 'ecarts_causes_cause_liste')
                           and convalidated), 5, 'RA3 : les cinq listes fermées sont posées et validées');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_base text := 'insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values (%L, %L, ''f-1'', %L, ''100'', ''120'', now() - interval ''1 day'')';
begin
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'facture_achat', 'facture', 'montant_ttc')), 'lignes:1', 'RA3 : un écart d''un type, d''un objet et d''un champ déclarés est accepté');
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'courrier', 'facture', 'montant_ttc')), 'erreur:23514', 'RA3 : un type hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'facture_achat', 'devis', 'montant_ttc')), 'erreur:23514', 'RA3 : un objet hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'facture_achat', 'facture', 'couleur')), 'erreur:23514', 'RA3 : un champ hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'facture_achat', 'facture', 'ligne_taux_tva')), 'lignes:1', 'RA3 : un champ de ligne est accepté');
  perform pg_temp.egal(pg_temp.essai(format(v_base, 'facture_achat', 'facture', null)), 'erreur:23502', 'RA3 : un champ vide est refusé (obligatoire)');
end $$;

-- ------------------------------------------------------------------ Les factures de la mesure (pont sur l'historique de corrections) : un cas par ligne
-- F1 : la facture « de bout en bout » : scan d'arrivée (sans lecture), scan de lecture (numéro 1), puis une relecture postérieure à la correction (numéro 2).
select pg_temp.voie('ecran');
do $$
declare
  v_f uuid; v_l1 uuid; v_l2 uuid; v_s1 uuid; v_a0 uuid; v_r1 uuid; v_n uuid; c1 uuid; c2 uuid; c4 uuid; r public.v_ecarts_lecture;
begin
  v_f := pg_temp.fa('F1', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000), pg_temp.lg('B2000', 'Sable fin', 1, 100)));
  insert into t91 values ('F1', v_f, null);
  v_a0 := pg_temp.arrivee(v_f, 6);
  v_s1 := pg_temp.scan_plus(v_f, 'lecture:courrier', -5 * 24 * 60, pg_temp.ext('F1', 'regle-1'));
  perform pg_temp.hors(format('update public.lignes_facture_lues set scan_id = %L where facture_id = %L', v_s1, v_f));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), 2, 'RA19 : deux scans (arrivée, lecture)');
  v_l1 := pg_temp.lig(v_f, 1); v_l2 := pg_temp.lig(v_f, 2);
  -- Une correction d'en-tête et une correction de ligne, AVANT la relecture.
  c1 := pg_temp.corr(v_f, 'montant_ht', '900');
  c2 := (public.corriger_ligne(v_l1, 'ligne_designation', 'Ciment blanc') ->> 'correction_id')::uuid;
  -- La relecture à fond, POSTÉRIEURE aux corrections (+ 1 minute), avec sa propre ligne.
  v_r1 := pg_temp.scan_plus(v_f, 'relecture:fond', 1, pg_temp.ext('F1', 'regle-2'));
  v_n := pg_temp.ligne_sur(v_f, v_r1, 9, 'Chaux', 100);
  c4 := (public.corriger_ligne(v_n, 'ligne_montant_ht', '90') ->> 'correction_id')::uuid;
  insert into t91 values ('F1c1', c1, null), ('F1c2', c2, null), ('F1c4', c4, null), ('F1s1', v_s1, null), ('F1r1', v_r1, null), ('F1a0', v_a0, null);

  -- RA7 : chaque correction en vigueur apparaît UNE fois, avec la date, le numéro de lecture et la valeur brute du scan DE LA CORRECTION.
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where ecart_id in (c1, c2, c4)), 3, 'RA7 : chaque correction apparaît une fois');
  r := pg_temp.v(c1);
  perform pg_temp.egal(r.source_ecart || '|' || r.type_lecture || '|' || r.objet_type || '|' || r.objet_id || '|' || r.champ, 'factures_corrections|facture_achat|facture|' || v_f || '|montant_ht', 'RA7 : l''écart d''en-tête dit quoi');
  perform pg_temp.egal(r.valeur_lue_brute || '|' || r.valeur_humaine || '|' || r.valeur_lue_connue::text, '1100.00|900.00|true', 'RA7 : valeur lue brute (rangée par la lecture), valeur humaine, connue');
  perform pg_temp.egal(r.lu_le, (select cree_le from public.factures_scans where id = v_s1), 'RA19 : la date de lecture est celle du scan de lecture (jamais l''arrivée, jamais la relecture)');
  perform pg_temp.egal(r.numero_lecture, 1, 'RA19 : numéro de lecture 1 (le scan d''arrivée n''est pas une lecture ; la relecture est postérieure à la correction)');
  perform pg_temp.egal(r.mode_lecture, 'ia', 'RA7 : mode de lecture');
  perform pg_temp.egal(r.version_lecture, 'lecture:courrier · règle regle-1', 'RA7 : version de la lecture (source et règle du fournisseur)');
  perform pg_temp.egal(r.entite_id, (select id::text from t91 where nom = 'espace-a/FOID'), 'RA7 : le fournisseur reconnu');
  perform pg_temp.egal(r.entite_libelle, 'Fournisseur A', 'RA7 : son nom');
  perform pg_temp.egal(r.corrige_par || '|' || r.par_ou || '|' || r.genre || '|' || r.en_vigueur::text || '|' || r.cause || '|' || r.cause_automatique::text, 'alice@exemple.test|ecran|correction|true|ia_trompee|false', 'RA7 : qui, par où, genre, en vigueur, cause par défaut');
  perform pg_temp.egal(r.compte_dans_taux, true, 'RA7 : compte dans le taux');
  perform pg_temp.egal(r.raison_non_comptee, null, 'RA7 : aucune raison de ne pas compter');
  perform pg_temp.egal(r.facture_de_test, false, 'RA7 : pas une facture de test');
  r := pg_temp.v(c2);
  perform pg_temp.egal(r.sous_objet_id, v_l1::text, 'RA7 : la ligne est le sous-objet');
  perform pg_temp.egal(r.champ || '|' || r.valeur_lue_brute || '|' || r.valeur_humaine, 'ligne_designation|Ciment gris|Ciment blanc', 'RA7 : correction de ligne');
  perform pg_temp.egal(r.lu_le, (select cree_le from public.factures_scans where id = v_s1), 'RA19 : une correction de ligne prend le scan de la ligne (lu_le)');
  perform pg_temp.egal(r.numero_lecture, 1, 'RA19 : et son numéro (1)');
  r := pg_temp.v(c4);
  perform pg_temp.egal(r.lu_le, (select cree_le from public.factures_scans where id = v_r1), 'RA19 : une correction d''une ligne de la relecture prend la date de la relecture');
  perform pg_temp.egal(r.numero_lecture, 2, 'RA19 : numéro de lecture 2 (deuxième vraie lecture)');
  perform pg_temp.egal(r.version_lecture, 'relecture:fond · règle regle-2', 'RA19 : la version de la relecture');
end $$;

-- ------------------------------------------------------------------ RA8, RA9 : les autres cas du pont, un par facture (chacun reste LISTÉ, avec UNE raison s'il n'est pas compté)
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare
  v_f uuid; c uuid; c2 uuid; r public.v_ecarts_lecture; v_l uuid; v_ligne uuid := gen_random_uuid();
begin
  -- F2 : motif « information du fournisseur » : « Autre » d'office, listé, hors taux.
  v_f := pg_temp.fa('F2', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := pg_temp.corr(v_f, 'montant_tva', '10', 'information_du_fournisseur');
  insert into t91 values ('F2', v_f, null), ('F2c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.cause || '|' || r.cause_automatique::text || '|' || r.compte_dans_taux::text || '|' || coalesce(r.raison_non_comptee, '∅') || '|' || r.motif_type,
    'autre|true|false|cause_autre|information_du_fournisseur', 'RA8 : motif « information du fournisseur » = Autre d''office, automatique, hors taux');
  perform pg_temp.egal(r.mode_lecture, null, 'RA9 : un scan sans clé « lecture » : mode de lecture inconnu (nul, le service dit « Mode de lecture non gardé »)');
  perform pg_temp.egal(r.version_lecture, 'depot', 'RA9 : la version = la source seule quand la règle du fournisseur n''est pas gardée');
  perform pg_temp.egal((pg_temp.v(pg_temp.corr(v_f, 'siren', '910000108', 'autre'))).cause, 'autre', 'RA8 : le motif « autre » est classé Autre d''office');

  -- F3 : annulée (retour à la valeur lue) : listée en non_en_vigueur ; le retour n'est PAS un écart.
  v_f := pg_temp.fa('F3', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := pg_temp.corr(v_f, 'montant_ht', '900');
  perform public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
  insert into t91 values ('F3', v_f, null), ('F3c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.en_vigueur::text || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, 'false|false|non_en_vigueur', 'RA9 : une correction annulée est listée, non en vigueur, hors taux');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where objet_id = v_f::text), 1, 'RA7 : la ligne « retour à la valeur lue » n''est PAS dans la vue');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f), 2, 'RA7 : l''historique des corrections a bien ses deux lignes (rien n''est effacé)');

  -- F4 : remplacée par une correction plus récente du même champ.
  v_f := pg_temp.fa('F4', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := pg_temp.corr(v_f, 'montant_ttc', '1130');
  c2 := pg_temp.corr(v_f, 'montant_ttc', '1140');
  insert into t91 values ('F4', v_f, null), ('F4c1', c, null), ('F4c2', c2, null);
  perform pg_temp.egal((pg_temp.v(c)).raison_non_comptee, 'non_en_vigueur', 'RA9 : une correction remplacée par une plus récente : non_en_vigueur');
  perform pg_temp.egal((pg_temp.v(c2)).compte_dans_taux, true, 'RA9 : la plus récente compte (une seule fois par champ)');

  -- F5 : une « correction » qui remet la même valeur que celle lue : l'IA avait raison.
  v_f := pg_temp.fa('F5', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := pg_temp.corr(v_f, 'montant_ht', '1000');
  insert into t91 values ('F5', v_f, null), ('F5c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.valeur_lue_brute || '|' || r.valeur_humaine || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, '1000.00|1000.00|false|non_en_vigueur',
    'RA9 : une correction identique à la valeur lue est listée, hors taux (non_en_vigueur)');

  -- F6 : correction d'AVANT M16 : pas de valeur lue gardée.
  v_f := pg_temp.fa('F6', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := gen_random_uuid();
  perform pg_temp.hors(format('insert into public.factures_corrections (id, facture_id, champ, valeur, valeur_lue, genre, motif_type, regle_m16, cree_par, par_ou) values (%L, %L, ''montant_ht'', ''55.00'', null, ''correction'', ''non_precise'', false, ''alice@exemple.test'', ''ecran'')', c, v_f));
  insert into t91 values ('F6', v_f, null), ('F6c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.valeur_lue_connue::text || '|' || (r.valeur_lue_brute is null)::text || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, 'false|true|false|valeur_lue_inconnue', 'RA9 : d''avant M16 : valeur lue inconnue, listée, hors taux');

  -- F7 : d'APRÈS M16, la lecture était VIDE (montant non lu) : c'est une vraie lecture vide, connue : elle compte.
  v_f := pg_temp.fa('F7', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.hors(format('update public.factures_scans set montant_tva = null where facture_id = %L', v_f));
  c := pg_temp.corr(v_f, 'montant_tva', '200');
  insert into t91 values ('F7', v_f, null), ('F7c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.valeur_lue_connue::text || '|' || (r.valeur_lue_brute is null)::text || '|' || r.compte_dans_taux::text, 'true|true|true', 'RA9 : une lecture réellement vide d''après M16 est connue et compte');

  -- F8 : facture de test : ne compte dans AUCUN chiffre.
  v_f := pg_temp.fa('F8', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := pg_temp.corr(v_f, 'montant_ht', '900');
  perform public.marquer_test_facture(v_f, true, 'alice@exemple.test');
  insert into t91 values ('F8', v_f, null), ('F8c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.facture_de_test::text || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, 'true|false|facture_de_test', 'RA9 : une facture de test est listée, jamais comptée (priorité sur les autres raisons)');

  -- F9 : une ligne ajoutée à la main (champ nul) : listée, non comptée en V1 (rien n'avait été lu).
  v_f := pg_temp.fa('F9', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  c := gen_random_uuid();
  perform pg_temp.hors(format('insert into public.factures_corrections (id, facture_id, ligne_id, champ, valeur, valeur_lue, genre, motif_type, regle_m16, cree_par, par_ou) values (%L, %L, %L, null, null, null, ''ajout_ligne'', ''non_precise'', true, ''alice@exemple.test'', ''ecran'')', c, v_f, v_ligne));
  insert into t91 values ('F9', v_f, null), ('F9c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal(r.genre || '|' || coalesce(r.champ, '∅') || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, 'ajout_ligne|∅|false|ligne_ajoutee', 'RA9 : une ligne ajoutée (champ nul) est listée, raison ligne_ajoutee, hors taux');
  perform pg_temp.egal(r.lu_le is null, true, 'RA9 : et sa date de lecture est inconnue (rien n''a été lu)');

  -- F10 : le scan d'arrivée seulement (aucune vraie lecture) ET un fournisseur non reconnu : listé, date inconnue, fournisseur inconnu.
  v_f := pg_temp.fa('F10', jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000)));
  perform pg_temp.arrivee(v_f, 6);
  perform pg_temp.hors(format('update public.factures_identite set fournisseur_id = null, fournisseur_siren = null where id = %L', v_f));
  c := pg_temp.corr(v_f, 'montant_ht', '900');
  insert into t91 values ('F10', v_f, null), ('F10c', c, null);
  r := pg_temp.v(c);
  perform pg_temp.egal((r.lu_le is null)::text || '|' || (r.numero_lecture is null)::text || '|' || r.compte_dans_taux::text || '|' || r.raison_non_comptee, 'true|true|false|date_de_lecture_inconnue',
    'RA9 : sans vraie lecture (le scan d''arrivée n''en est pas une) : date inconnue, listé, hors taux');
  perform pg_temp.egal(r.entite_id is null and r.entite_libelle is null, true, 'RA9 : fournisseur non reconnu : entité nulle (le service dit « Fournisseur non reconnu »)');
end $$;

-- ------------------------------------------------------------------ RA7 : la mesure n'écrit JAMAIS dans l'historique de corrections ; RA1 : rejouable, aucune table existante touchée
reset role;
create temp table empreintes_91 (quand text, quoi text, valeur text);
create or replace function pg_temp.empreinte() returns table(quoi text, valeur text) language plpgsql as $$
declare t text;
begin
  foreach t in array array['factures_corrections', 'factures_scans', 'factures_identite', 'lignes_facture_lues'] loop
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
end $$;
insert into empreintes_91 select 'avant', quoi, valeur from pg_temp.empreinte();
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- La première installation sur des données existantes : les deux tables et la vue sont retirées (base d'essai jetable) puis la migration est rejouée DEUX fois.
drop function pg_temp.v(uuid);   -- elle dépend du type de la vue
-- 092 : les trois vues du registre des erreurs connues lisent v_ecarts_lecture : les retirer d'abord (ordre inverse des dépendances), puis les remettre après le rejeu de 091 (\ir 092 plus bas).
-- 116 : sa vue lit v_erreurs_connues_cas ; les retirer d'abord (elles ne sont pas remises : la fin du fichier ne les lit pas).
drop view if exists public.v_erreurs_connues_suivi, public.v_erreurs_connues_rallumage;
drop view if exists public.v_erreurs_connues_etat, public.v_erreurs_connues_cas, public.v_erreurs_connues_correctifs;
drop view public.v_ecarts_lecture;
drop table public.ecarts_causes, public.ecarts_lecture;
\ir ../migrations/091_ecarts_lecture.sql
insert into empreintes_91 select 'apres', quoi, valeur from pg_temp.empreinte();
create or replace function pg_temp.v(p_id uuid) returns public.v_ecarts_lecture language sql as $$ select * from public.v_ecarts_lecture where ecart_id = p_id $$;
grant execute on function pg_temp.v(uuid) to public;
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
insert into empreintes_91 select 'apres2', quoi, valeur from pg_temp.empreinte();
do $$
declare x record;
begin
  perform pg_temp.egal((select count(*)::int from empreintes_91 where quand = 'avant'), 12, 'RA1 : douze empreintes avant (lignes, colonnes, déclencheurs et contraintes de quatre tables)');
  for x in select a.quoi, a.valeur v0, b.valeur v1, c.valeur v2 from empreintes_91 a join empreintes_91 b on b.quand = 'apres' and b.quoi = a.quoi join empreintes_91 c on c.quand = 'apres2' and c.quoi = a.quoi where a.quand = 'avant' loop
    perform pg_temp.egal(x.v1, x.v0, 'RA1 : ' || x.quoi || ' identique après l''installation de 091');
    perform pg_temp.egal(x.v2, x.v0, 'RA1 : ' || x.quoi || ' identique après son rejeu');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.ecarts_lecture), 0, 'RA1 : les deux tables neuves naissent vides (aucune donnée métier)');
  perform pg_temp.egal((select count(*)::int from public.ecarts_causes), 0, 'RA1 : (ecarts_causes aussi)');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ RA10 : le comptage du taux (les MÊMES requêtes que le service : functions/src/base/ecarts-lecture-declarations.js ; un test JS compare les textes)
-- Le comptage se joue AVANT les changements de « pourquoi » ci-dessous (qui font bouger la vue). Période : [du, au[ sur la date de LECTURE.
-- DECL-SQL-DEBUT numerateur
prepare ra_numerateur (text, timestamptz, timestamptz) as
select v.champ, count(*)::integer as nb_ecarts from public.v_ecarts_lecture v
 where v.type_lecture = $1 and v.compte_dans_taux and v.lu_le >= $2 and v.lu_le < $3
 group by v.champ;
-- DECL-SQL-FIN numerateur
-- DECL-SQL-DEBUT lus_entete
prepare ra_lus_entete (timestamptz, timestamptz) as
select count(distinct s.facture_id)::integer as nb_lus from public.factures_scans s
 where s.facture_id is not null and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
   and s.cree_le >= $1 and s.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = s.facture_id);
-- DECL-SQL-FIN lus_entete
-- DECL-SQL-DEBUT lus_lignes
prepare ra_lus_lignes (timestamptz, timestamptz) as
select count(*)::integer as nb_lus from public.lignes_facture_lues l
 where l.archive_le is null and l.cree_le >= $1 and l.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = l.facture_id);
-- DECL-SQL-FIN lus_lignes
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_du timestamptz := now() - interval '30 days'; v_au timestamptz := now() + interval '1 hour'; v_n int; r record; v_somme int := 0;
begin
  -- Le numérateur : seuls les écarts « compte_dans_taux », groupés par champ (la requête du service).
  for r in execute format('execute ra_numerateur(%L, %L::timestamptz, %L::timestamptz)', 'facture_achat', v_du, v_au) loop
    v_somme := v_somme + r.nb_ecarts;
    perform pg_temp.egal(r.nb_ecarts, case r.champ when 'montant_ht' then 1 when 'montant_ttc' then 1 when 'montant_tva' then 1 when 'ligne_designation' then 1 when 'ligne_montant_ht' then 1 end, 'RA10 : un écart compté pour ' || r.champ);
  end loop;
  perform pg_temp.egal(v_somme, 5, 'RA10 : cinq écarts comptés (F1 : en-tête, ligne, ligne de la relecture ; F4 remplacée ; F7 lecture vide) ; F2, F3, F5, F6, F8, F9, F10 : hors taux');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where objet_id in (select id::text from t91 where nom in ('F2', 'F3', 'F5', 'F6', 'F8', 'F9', 'F10')) and compte_dans_taux), 0, 'RA10 : aucun des cas « hors taux » n''est compté');
  -- Un écart non compté reste TOUJOURS listé, avec UNE seule raison.
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where not compte_dans_taux and raison_non_comptee is null), 0, 'RA10 : un écart non compté a toujours sa raison');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where compte_dans_taux and raison_non_comptee is not null), 0, 'RA10 : un écart compté n''a pas de raison');
  -- Les dénominateurs : les scans de LECTURE (jamais l'arrivée), hors facture de test ; les lignes non archivées, hors facture de test.
  execute format('execute ra_lus_entete(%L::timestamptz, %L::timestamptz)', v_du, v_au) into v_n;
  perform pg_temp.egal(v_n, 8, 'RA10 : huit factures lues (F1 à F7 et F9 ; F8 est de test, F10 n''a que son scan d''arrivée)');
  -- La date d'une lecture compte : sur [-2 jours ; +30 secondes[ la lecture de F1 d'il y a 5 jours et sa relecture (+1 minute) sortent : sept factures.
  execute format('execute ra_lus_entete(%L::timestamptz, %L::timestamptz)', now() - interval '2 days', now() + interval '30 seconds') into v_n;
  perform pg_temp.egal(v_n, 7, 'RA10 : la période est celle de la LECTURE (F1 a été lue il y a 5 jours et relue dans une minute : hors de cette période)');
  execute format('execute ra_lus_lignes(%L::timestamptz, %L::timestamptz)', v_du, v_au) into v_n;
  perform pg_temp.egal(v_n, 11, 'RA10 : onze lignes lues non archivées hors facture de test');
  -- Une période qui ne contient aucune lecture : aucun écart, aucune lecture (le service rendra « pas assez de données », jamais zéro).
  execute format('execute ra_lus_entete(%L::timestamptz, %L::timestamptz)', now() - interval '60 days', now() - interval '40 days') into v_n;
  perform pg_temp.egal(v_n, 0, 'RA10 : une période sans lecture compte zéro lecture');
end $$;
deallocate ra_numerateur; deallocate ra_lus_entete; deallocate ra_lus_lignes;

-- ------------------------------------------------------------------ RA4 : qui peut écrire (les deux tables) ; RA5 : la valeur brute est gardée telle quelle
do $$
declare
  v_ins text := 'insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values (''facture_achat'', ''facture'', ''f-voie'', ''montant_ttc'', ''100'', ''120'', now() - interval ''1 day'')';
  v_e uuid; v_voie text; v_qui text;
begin
  -- Un écart existant, pour essayer les causes.
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values ('facture_achat', 'facture', 'f-causes', 'montant_ttc', '100', '120', now() - interval '1 day') returning id into v_e;
  insert into t91 values ('E1', v_e, null);
  foreach v_voie in array array['n8n', 'n8n:wf_1#12', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'migration', 'base', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    perform pg_temp.egal(pg_temp.detail_de(v_ins), 'ecart_voie_refusee', 'RA4 : la voie « ' || v_voie || ' » n''écrit aucun écart');
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', v_e)), 'ecart_voie_refusee',
      'RA4 : la voie « ' || v_voie || ' » n''écrit aucune cause');
  end loop;
  foreach v_voie in array array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    foreach v_qui in array array['n8n', 'robot:lecture', 'robot:regles', 'migration', 'base', 'pas-un-mail'] loop
      perform pg_temp.devant('espace-a', v_qui, v_voie);
      perform pg_temp.egal(pg_temp.detail_de(v_ins), 'ecart_personne_obligatoire', 'RA4 : « ' || v_voie || ' » sans personne valide (« ' || v_qui || ' ») : refusé');
      perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', v_e)), 'ecart_personne_obligatoire',
        'RA4 : même refus pour une cause (« ' || v_voie || ' », « ' || v_qui || ' »)');
    end loop;
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    perform pg_temp.egal(pg_temp.detail_de(v_ins), 'ok', 'RA4 : « ' || v_voie || ' » avec une personne valide : accepté');
    perform pg_temp.egal((select par_ou || '|' || cree_par from public.ecarts_lecture where objet_id = 'f-voie' order by rang desc limit 1), v_voie || '|alice@exemple.test', 'RA4 : la voie et la personne sont notées');
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', v_e)), 'ok', 'RA4 : une cause aussi (« ' || v_voie || ' »)');
  end loop;
end $$;

-- RA5 : la valeur lue est gardée OCTET POUR OCTET.
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
do $$
declare
  v text; v_id uuid; v_vus text[] := array[E'  100,00 \n', E'0012', '', ' ', E'café à 100 €', E'\ttab', E'a\nb\r\nc', repeat('x', 4000)];
begin
  foreach v in array v_vus loop
    insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values ('facture_achat', 'facture', 'f-brute', 'montant_ht', v, 'h', now() - interval '1 hour') returning id into v_id;
    perform pg_temp.egal((select valeur_lue_brute from public.ecarts_lecture where id = v_id), v, 'RA5 : valeur brute gardée telle quelle : « ' || left(v, 20) || ' »');
    perform pg_temp.egal((select valeur_humaine from public.ecarts_lecture where id = v_id), 'h', 'RA5 : la valeur humaine aussi');
    perform pg_temp.egal((select valeur_lue_brute from public.v_ecarts_lecture where ecart_id = v_id), v, 'RA5 : et la vue la rend telle quelle');
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, lu_le) values (''facture_achat'', ''facture'', ''f-4001'', ''montant_ht'', %L, now() - interval ''1 hour'')', repeat('x', 4001))), 'ecart_valeur_trop_longue', 'RA5 : 4 001 caractères refusés (valeur lue)');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_humaine, lu_le) values (''facture_achat'', ''facture'', ''f-4001'', ''montant_ht'', %L, now() - interval ''1 hour'')', repeat('x', 4001))), 'ecart_valeur_trop_longue', 'RA5 : 4 001 caractères refusés (valeur humaine)');
  -- Les dates.
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', 'f-d1', 'montant_ht', now() + interval '10 minutes')$q$), 'ecart_lu_le_invalide', 'RA5 : lu_le dans le futur (plus de 5 minutes) refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', 'f-d2', 'montant_ht', timestamptz '2019-12-31 12:00:00+00')$q$), 'ecart_lu_le_invalide', 'RA5 : lu_le avant 2020 refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', 'f-d3', 'montant_ht', now() + interval '2 minutes')$q$), 'ecart_dates_incoherentes', 'RA5 : corrige_le (maintenant) avant lu_le refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le, corrige_le) values ('facture_achat', 'facture', 'f-d4', 'montant_ht', now() + interval '2 minutes', now() + interval '3 minutes')$q$), 'ok', 'RA5 : lu_le dans moins de 5 minutes et corrige_le après : accepté');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le, corrige_le) values ('facture_achat', 'facture', 'f-d5', 'montant_ht', now() - interval '2 days', now() - interval '3 days')$q$), 'ecart_dates_incoherentes', 'RA5 : corrige_le avant lu_le refusé (explicite)');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le, corrige_le) values ('facture_achat', 'facture', 'f-d6', 'montant_ht', now() - interval '2 days', now() + interval '1 hour')$q$), 'ecart_dates_incoherentes', 'RA5 : corrige_le dans le futur refusé');
  -- Les textes bornés.
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', '', 'montant_ht', now() - interval '1 hour')$q$), 'ecart_texte_invalide', 'RA5 : identifiant vide refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', ' f-1', 'montant_ht', now() - interval '1 hour')$q$), 'ecart_texte_invalide', 'RA5 : espace de bord refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values (''facture_achat'', ''facture'', %L, ''montant_ht'', now() - interval ''1 hour'')', repeat('x', 81))), 'ecart_texte_invalide', 'RA5 : 81 caractères refusés');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values (''facture_achat'', ''facture'', %L, ''montant_ht'', now() - interval ''1 hour'')', E'a\nb')), 'ecart_texte_invalide', 'RA5 : caractère de contrôle refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, sous_objet_id, champ, lu_le) values ('facture_achat', 'facture', 'f-1', '', 'montant_ht', now() - interval '1 hour')$q$), 'ecart_texte_invalide', 'RA5 : sous-objet vide refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, entite_id, lu_le) values ('facture_achat', 'facture', 'f-1', 'montant_ht', ' x', now() - interval '1 hour')$q$), 'ecart_texte_invalide', 'RA5 : entité à espace de bord refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, version_lecture, lu_le) values (''facture_achat'', ''facture'', ''f-1'', ''montant_ht'', %L, now() - interval ''1 hour'')', repeat('x', 121))), 'ecart_texte_invalide', 'RA5 : version de 121 caractères refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, version_lecture, lu_le) values (''facture_achat'', ''facture'', ''f-1'', ''montant_ht'', %L, now() - interval ''1 hour'')', repeat('x', 120))), 'ok', 'RA5 : version de 120 caractères acceptée');
end $$;

-- ------------------------------------------------------------------ RA6 et RA8 : le « pourquoi » (une ligne par changement, l'ancienne reste ; l'explicite gagne sur l'office)
do $$
declare
  v_e uuid; c_off uuid := pg_temp.id('F2c'); c_ia uuid := pg_temp.id('F1c1'); r public.v_ecarts_lecture; v_n int; v_retour uuid;
begin
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values ('facture_achat', 'facture', 'f-pourquoi', 'montant_ttc', '100', '120', now() - interval '1 day') returning id into v_e;
  perform pg_temp.egal((select cause || '|' || cause_automatique::text from public.v_ecarts_lecture where ecart_id = v_e), 'ia_trompee|false', 'RA6 : sans ligne : « L''IA s''est trompée »');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values ('ecarts_lecture', v_e, 'autre', 'le fournisseur a envoyé un avoir');
  perform pg_temp.egal((select cause || '|' || precision_cause || '|' || compte_dans_taux::text || '|' || raison_non_comptee from public.v_ecarts_lecture where ecart_id = v_e), 'autre|le fournisseur a envoyé un avoir|false|cause_autre', 'RA6 : « Autre » + précision : hors taux, raison cause_autre');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', v_e, 'ia_trompee');
  perform pg_temp.egal((select cause || '|' || (precision_cause is null)::text from public.v_ecarts_lecture where ecart_id = v_e), 'ia_trompee|true', 'RA6 : retour à « L''IA s''est trompée » : la précision est partie avec la ligne précédente');
  perform pg_temp.egal((select count(*)::int from public.ecarts_causes where ecart_id = v_e and espace_id = 'espace-a'), 2, 'RA6 : chaque changement est une LIGNE de plus (2 : autre, puis ia_trompee) ; l''ancienne reste');
  perform pg_temp.egal((select count(*)::int from public.ecarts_causes where ecart_id = v_e and cause = 'autre' and precision_cause = 'le fournisseur a envoyé un avoir'), 1, 'RA6 : l''ancienne cause et sa précision sont toujours là');
  -- Les précisions refusées (detail ecart_precision_refusee).
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''ia_trompee'', ''x'')', v_e)), 'ecart_precision_refusee', 'RA6 : une précision avec « L''IA s''est trompée » est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''autre'', '''')', v_e)), 'ecart_precision_refusee', 'RA6 : une précision vide est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''autre'', %L)', v_e, repeat('x', 201))), 'ecart_precision_refusee', 'RA6 : 201 caractères refusés');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''autre'', %L)', v_e, repeat('x', 200))), 'ok', 'RA6 : 200 caractères acceptés');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''autre'', %L)', v_e, E'a\nb')), 'ecart_precision_refusee', 'RA6 : un caractère de contrôle est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values (''ecarts_lecture'', %L, ''autre'', %L)', v_e, ' x')), 'ecart_precision_refusee', 'RA6 : un espace de bord est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''peut-etre'')', v_e)), 'sqlstate:23514', 'RA6 : une cause hors liste est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''courrier'', %L, ''autre'')', v_e)) <> 'ok', true, 'RA6 : une source hors liste est refusée');
  -- L'écart doit exister (et être une vraie correction).
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', gen_random_uuid())), 'ecart_introuvable', 'RA6 : un écart inconnu est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''factures_corrections'', %L, ''autre'')', v_e)), 'ecart_introuvable', 'RA6 : un écart de ecarts_lecture n''est pas une correction de facture');
  select c.id into v_retour from public.factures_corrections c where c.genre = 'retour_lue' limit 1;
  perform pg_temp.egal(v_retour is not null, true, 'RA6 : (il y a bien un « retour à la valeur lue » dans les données)');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''factures_corrections'', %L, ''autre'')', v_retour)), 'ecart_introuvable', 'RA6 : un « retour à la valeur lue » n''est pas un écart : sa cause est refusée');

  -- RA8 : « Autre » d'office (motif « information du fournisseur ») ; une ligne explicite gagne TOUJOURS.
  perform pg_temp.egal((select cause_automatique::text || '|' || compte_dans_taux::text from public.v_ecarts_lecture where ecart_id = c_off), 'true|false', 'RA8 : d''office : Autre, automatique, hors taux');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('factures_corrections', c_off, 'ia_trompee');
  r := pg_temp.v(c_off);
  perform pg_temp.egal(r.cause || '|' || r.cause_automatique::text || '|' || r.compte_dans_taux::text, 'ia_trompee|false|true', 'RA8 : une ligne explicite « L''IA s''est trompée » gagne sur l''office : l''écart compte');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values ('factures_corrections', c_off, 'autre', 'confirmé par le fournisseur');
  r := pg_temp.v(c_off);
  perform pg_temp.egal(r.cause || '|' || r.cause_automatique::text || '|' || r.compte_dans_taux::text || '|' || r.precision_cause, 'autre|false|false|confirmé par le fournisseur', 'RA8 : puis « Autre » explicite : plus automatique, hors taux, avec sa précision');
  -- Une correction « normale » basculée en « Autre » puis remise : elle suit la dernière ligne.
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('factures_corrections', c_ia, 'autre');
  perform pg_temp.egal((pg_temp.v(c_ia)).compte_dans_taux, false, 'RA8 : une correction basculée en « Autre » sort du taux');
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('factures_corrections', c_ia, 'ia_trompee');
  perform pg_temp.egal((pg_temp.v(c_ia)).compte_dans_taux, true, 'RA8 : et y revient quand on la remet');
end $$;

-- ------------------------------------------------------------------ RA2 : ajout seul, isolement des espaces, droits rôle par rôle (même APRÈS un rejeu de 007)
select pg_temp.devant('espace-b', 'bob@exemple.test', 'ecran');
insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values ('facture_achat', 'facture', 'f-b', 'montant_ttc', 'B1', 'B2', now() - interval '1 day');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.ecarts_lecture where objet_id = 'f-b'), 0, 'RA2 : un écart de espace-b est invisible depuis espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where objet_id = 'f-b'), 0, 'RA2 : (la vue aussi)');
  perform pg_temp.egal((select count(*)::int from public.ecarts_causes where ecart_id = (select id from public.ecarts_lecture limit 1)) >= 0, true, 'RA2 : la porte lit les causes');
  perform pg_temp.egal(pg_temp.essai($q$update public.ecarts_lecture set valeur_humaine = 'x'$q$), 'erreur:42501', 'RA2 : porte ne peut pas modifier un écart');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.ecarts_lecture$q$), 'erreur:42501', 'RA2 : porte ne peut pas supprimer un écart');
  perform pg_temp.egal(pg_temp.essai($q$update public.ecarts_causes set cause = 'autre'$q$), 'erreur:42501', 'RA2 : porte ne peut pas modifier une cause');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.ecarts_causes$q$), 'erreur:42501', 'RA2 : porte ne peut pas supprimer une cause');
  perform pg_temp.egal(pg_temp.essai($q$insert into public.v_ecarts_lecture (ecart_id) values (gen_random_uuid())$q$) like 'erreur:%', true, 'RA2 : la vue ne s''écrit pas');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.ecarts_lecture set valeur_humaine = 'x' where objet_id = 'f-causes'$q$), 'ajout_seul', 'RA2 : une MODIFICATION d''un écart est refusée par le déclencheur ajout_seul');
  perform pg_temp.egal(pg_temp.detail_de($q$update public.ecarts_causes set cause = 'autre'$q$), 'ajout_seul', 'RA2 : une MODIFICATION d''une cause est refusée par le déclencheur ajout_seul');
  perform pg_temp.egal(pg_temp.detail_de($q$delete from public.ecarts_lecture where objet_id = 'f-causes'$q$), 'suppression_interdite', 'RA2 : une SUPPRESSION d''un écart est refusée par le socle');
  perform pg_temp.egal(pg_temp.detail_de($q$delete from public.ecarts_causes$q$), 'suppression_interdite', 'RA2 : une SUPPRESSION d''une cause est refusée par le socle');
  perform pg_temp.egal(pg_temp.detail_de($q$truncate public.ecarts_lecture$q$), 'suppression_interdite', 'RA2 : un TRUNCATE aussi');
  perform pg_temp.egal(pg_temp.detail_de($q$truncate public.ecarts_causes$q$), 'suppression_interdite', 'RA2 : (causes)');
end $$;
-- Les droits de chaque rôle (table par table, vue comprise).
create or replace function pg_temp.droits_91() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || has_table_privilege(r, 'public.' || o, d)::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['ecarts_lecture', 'ecarts_causes', 'v_ecarts_lecture']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
create or replace function pg_temp.droits_91_attendus() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || (r = 'porte' and ((d = 'select') or (d = 'insert' and o <> 'v_ecarts_lecture')))::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['ecarts_lecture', 'ecarts_causes', 'v_ecarts_lecture']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
grant execute on function pg_temp.droits_91(), pg_temp.droits_91_attendus() to public;
do $$
declare v_r text; v_t text;
begin
  perform pg_temp.egal(pg_temp.droits_91(), pg_temp.droits_91_attendus(), 'RA2 : porte lit et ajoute (la vue : lit) ; robot_reflets, indicateurs, robot_courrier, robot_lecture : AUCUN droit sur les tables ni sur la vue');
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_t in array array['ecarts_lecture', 'ecarts_causes', 'v_ecarts_lecture'] loop
      execute format('set role %I', v_r);
      perform pg_temp.egal(pg_temp.essai(format('select 1 from public.%I limit 1', v_t)), 'erreur:42501', 'RA2 : ' || v_r || ' ne lit pas ' || v_t);
      perform pg_temp.egal(pg_temp.essai(format('insert into public.%I default values', v_t)) like 'erreur:%', true, 'RA2 : ' || v_r || ' n''écrit pas dans ' || v_t);
      reset role;
    end loop;
  end loop;
end $$;
-- Le rejeu de 007 redonne des droits à n8n et aux indicateurs (sinon ce test ne prouverait rien) ; rejouer 091 les reprend.
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_ecarts_lecture', 'select') or has_table_privilege('indicateurs', 'public.v_ecarts_lecture', 'select')
                       or has_table_privilege('robot_reflets', 'public.ecarts_lecture', 'select'), true, 'RA2 : (le rejeu de 007 a bien redonné des droits : le test qui suit est utile)');
end $$;
\ir ../migrations/091_ecarts_lecture.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_91(), pg_temp.droits_91_attendus(), 'RA2 : APRÈS un rejeu de 007 puis de 091, les droits sont encore exactement ceux de la spec (vue comprise)');
end $$;

-- ------------------------------------------------------------------ RA20 : le retour arrière retire seulement les droits de porte ; rien n'est effacé ; rejouer 091 remet tout
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table avant_revenir_91 as select (select count(*) from public.ecarts_lecture) as n_ecarts, (select count(*) from public.ecarts_causes) as n_causes, (select count(*) from public.factures_corrections) as n_corr;
\ir ../scripts/091-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, lu_le) values ('facture_achat', 'facture', 'f-r', 'montant_ht', now() - interval '1 hour')$q$), 'erreur:42501', 'RA20 : après le retour arrière, porte n''écrit plus d''écart');
  perform pg_temp.egal(pg_temp.essai($q$insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', gen_random_uuid(), 'autre')$q$), 'erreur:42501', 'RA20 : ni de cause');
  perform pg_temp.egal(pg_temp.essai($q$select 1 from public.v_ecarts_lecture limit 1$q$), 'erreur:42501', 'RA20 : ni ne lit la vue');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select n_ecarts || '|' || n_causes || '|' || n_corr from avant_revenir_91), (select (select count(*) from public.ecarts_lecture) || '|' || (select count(*) from public.ecarts_causes) || '|' || (select count(*) from public.factures_corrections)),
    'RA20 : aucune ligne n''est effacée par le retour arrière');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture) > 0, true, 'RA20 : les lignes restent lisibles par le propriétaire');
end $$;
\ir ../migrations/091_ecarts_lecture.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_91(), pg_temp.droits_91_attendus(), 'RA20 : rejouer 091 remet les droits');
end $$;
