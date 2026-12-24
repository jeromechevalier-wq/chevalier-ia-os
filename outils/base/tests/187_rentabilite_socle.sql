-- 187 : LE SOCLE DE LA RENTABILITÉ D'UN CHANTIER : le vendu et son historique, le mode, les quatre chiffres, les catégories par facture. Données INVENTÉES seulement, montants à partir de
-- 100 €. Critères RC-B1 à RC-B13. Aides : celles de AF2 (une facture lue par le robot, puis affectée ou décidée par une personne).
\ir aides.inc
-- RC-B6 range une facture sur un chantier AVANT ses contrôles : permis seulement sur une base éteinte (182), comme dans AF2 et 177.
reset role;
\ir interrupteur-eteint.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p187 (nom text primary key, id uuid);
grant select, insert, update on p187 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p187 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p187 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return case when sqlstate = 'P0001' then coalesce(nullif(v_d, ''), 'sans detail') else 'sqlstate:' || sqlstate end;
  end;
  return 'ok';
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
create or replace function pg_temp.lg(p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', p_q, 'unite', 'sac', 'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, lignes, en-tête, type) : une facture « à traiter » lue par le robot.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_entete numeric, p_type text default 'facture') returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, p_entete, 0, p_entete, p_type, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7100031'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_facture uuid, p_chantier uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = p_chantier,
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
-- aff(...) : affecter comme l'écran (« ou » : un chantier ou un partage ; « quoi » : une catégorie), toute la facture ou une ligne.
create or replace function pg_temp.aff(p_f uuid, p_q text, p_ligne uuid, p_reponse text, p_ch uuid default null, p_cat text default null, p_parts jsonb default null) returns void language plpgsql as $$
declare v_niveau text := case when p_ligne is null then 'facture' else 'ligne' end;
begin
  perform public.affecter_facture(p_f, p_q, v_niveau, null, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, p_parts,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_q and e.niveau = v_niveau and e.bon_numero is null and e.ligne_id is not distinct from p_ligne),
    (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.part(p_ou text, p_ch uuid, p_q numeric) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('ou', p_ou, 'chantier_id', p_ch, 'quantite', p_q))
$$;
-- hors(sql) : une préparation jouée par le propriétaire, déclencheurs de chantiers coupés (archiver, terminer). Base jetable seulement.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  alter table public.chantiers disable trigger user;
  execute p_sql;
  alter table public.chantiers enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
create or replace function pg_temp.vendre(p_ch text, p_montant numeric) returns text language sql as $$
  select public.changer_vendu_chantier(pg_temp.id(p_ch), p_montant, current_setting('app.utilisateur'))
$$;
-- chiffres(chantier) : « vendu|achats|factures comptées|marge|%|état ».
create or replace function pg_temp.chiffres(p_ch text) returns text language sql as $$
  select concat_ws('|', coalesce(r.vendu_ht::text, '-'), r.achats_ht, r.nb_factures_comptees, coalesce(r.marge_ht::text, '-'), coalesce(r.marge_pct::text, '-'), r.marge_etat)
    from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id(p_ch)
$$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
-- r7(quoi) : les achats de la rentabilité sont ceux de l'écran Chantiers, au centime, pour CHAQUE chantier.
create or replace function pg_temp.r7(p_quoi text) returns void language plpgsql as $$
begin
  perform pg_temp.egal((select count(*) from public.v_rentabilite_chantiers), (select count(*) from public.chantiers), p_quoi || ' : une rangée par chantier');
  perform pg_temp.egal((select count(*)::int from public.v_td_chantiers t join public.v_rentabilite_chantiers r using (chantier_id) where r.achats_ht is distinct from t.accepte_ht), 0,
                       p_quoi || ' : achats_ht = v_td_chantiers.accepte_ht');
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : une agence et des chantiers (budget de 5 000 € : jamais lu par la rentabilité)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform pg_temp.egal((select count(*)::int from public.v_rentabilite_chantiers), 0, 'cas vide : un espace sans chantier'); end $$;
do $$
declare x record; c text; v_s text := pg_temp.siren('7100031');
begin
  select y.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test') y;
  perform pg_temp.garder('AG', x.agence_id);
  foreach c in array array['UN', 'SANS', 'NEUF', 'PERTE', 'SUITE', 'MIXTE', 'PART1', 'PART2', 'ARCH', 'FINI', 'CAT', 'MODE'] loop
    perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c, null, 'Client ' || c, 'Adresse', 5000, 'en_cours', null, null, 'alice@exemple.test'));
  end loop;
end $$;
select pg_temp.hors(format('update public.chantiers set archive = true where id = %L', pg_temp.id('ARCH')));
select pg_temp.hors(format('update public.chantiers set statut = ''termine'' where id = %L', pg_temp.id('FINI')));
create temp table chantiers_avant as select md5(string_agg(c::text, '|' order by c.id)) as e from public.chantiers c;
grant select on chantiers_avant to public;

-- ------------------------------------------------------------------ RC-B1 à RC-B4 : les quatre chiffres
do $$
begin
  perform pg_temp.accepter(pg_temp.fa('F-UN', jsonb_build_array(pg_temp.lg('Ciment', 3, 300)), 300), pg_temp.id('UN'));
  perform pg_temp.vendre('UN', 1000);
  perform pg_temp.egal(pg_temp.chiffres('UN'), '1000.00|300.00|1|700.00|70.0|ok', 'RC-B1');
  perform pg_temp.egal((select r.mode || '|' || r.main_oeuvre_ht || '|' || r.heures || '|' || r.chantier || '|' || r.client || '|' || r.statut_fr || '|' || r.archive || '|' || (r.code like 'CH-%')
                          from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id('UN')), 'autonome|0.00|0.00|Chantier UN|Client UN|En cours|false|true', 'RC-B1 : les autres colonnes');
  perform pg_temp.egal(pg_temp.chiffres('SANS'), '-|0|0|-|-|vendu_absent', 'RC-B2 : sans vendu ni facture, la rangée est là');
  perform pg_temp.accepter(pg_temp.fa('F-SANS', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100), pg_temp.id('SANS'));
  perform pg_temp.egal(pg_temp.chiffres('SANS'), '-|100.00|1|-|-|vendu_absent', 'RC-B2 : des achats, toujours pas de vendu');
  perform pg_temp.vendre('NEUF', 1000);
  perform pg_temp.egal(pg_temp.chiffres('NEUF'), '1000.00|0|0|1000.00|100.0|aucun_cout', 'RC-B3');
  perform pg_temp.accepter(pg_temp.fa('F-PERTE', jsonb_build_array(pg_temp.lg('Ciment', 1, 1250)), 1250), pg_temp.id('PERTE'));
  perform pg_temp.vendre('PERTE', 1000);
  perform pg_temp.egal(pg_temp.chiffres('PERTE'), '1000.00|1250.00|1|-250.00|-25.0|ok', 'RC-B4');
end $$;
\echo RC-B1 a RC-B4 :
select chantier, vendu_ht, achats_ht, nb_factures_comptees, main_oeuvre_ht, marge_ht, marge_pct, marge_etat from public.v_rentabilite_chantiers where chantier in ('Chantier UN', 'Chantier SANS', 'Chantier NEUF', 'Chantier PERTE') order by code;

-- ------------------------------------------------------------------ RC-B5 et RC-B8 : l'historique ; le même montant n'ajoute rien ; 0 = non renseigné
do $$
declare v_id text;
begin
  perform pg_temp.egal(pg_temp.vendre('SUITE', 0), 'inchange', 'RC-B5 : 0 sur un chantier jamais renseigné : rien d''écrit');
  v_id := pg_temp.vendre('SUITE', 1000);
  perform pg_temp.vendre('SUITE', 1200); perform pg_temp.vendre('SUITE', 900);
  perform pg_temp.egal((select string_agg(h.montant_ht || ':' || h.en_cours || ':' || h.origine || ':' || (h.depuis_le = pg_temp.aujourdhui()), ' ' order by h.ordre desc)
                          from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('SUITE')), '900.00:true:saisie:true 1200.00:false:saisie:true 1000.00:false:saisie:true', 'RC-B5 : trois lignes');
  perform pg_temp.egal((select array_agg(x.montant_ht) from (select h.montant_ht from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('SUITE')) x), array[900, 1200, 1000]::numeric(12,2)[],
                       'RC-B5 : la plus récente d''abord');
  perform pg_temp.egal(pg_temp.chiffres('SUITE'), '900.00|0|0|900.00|100.0|aucun_cout', 'RC-B5 : la marge suit');
  perform pg_temp.egal(pg_temp.vendre('SUITE', 900.00), 'inchange', 'RC-B5 : resaisir 900');
  perform pg_temp.egal((select v.nb_changements || '|' || v.vendu_ht || '|' || v.vendu_origine || '|' || (v.vendu_depuis_le = pg_temp.aujourdhui()) from public.v_chantiers_vendu v where v.chantier_id = pg_temp.id('SUITE')),
                       '3|900.00|saisie|true', 'RC-B5 : v_chantiers_vendu');
  perform pg_temp.egal((select v.cree_par || '|' || v.par_ou from public.chantiers_vendus v where v.id = v_id::uuid), 'alice@exemple.test|ecran', 'RC-B5 : qui et par où');
  perform pg_temp.egal((select string_agg(j.action || ':' || j.qui, ' ' order by j.id) from public.journal_modifications j where j.table_nom = 'chantiers_vendus' and j.enregistrement_id = v_id::uuid),
                       'insert:alice@exemple.test creation:alice@exemple.test', 'RC-B5 : au journal');
  -- L'assistant d'une personne peut le faire ; un chantier terminé aussi (un avenant après la fin).
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.vendre('FINI', 1000);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.chiffres('FINI'), '1000.00|0|0|1000.00|100.0|aucun_cout', 'RC-B5 : chantier terminé');
end $$;
\echo RC-B5 :
select ordre, depuis_le, montant_ht, origine, en_cours from public.v_chantiers_vendus_historique where chantier_id = pg_temp.id('SUITE');
do $$
begin
  perform pg_temp.vendre('SUITE', 0);
  perform pg_temp.egal(pg_temp.chiffres('SUITE'), '-|0|0|-|-|vendu_absent', 'RC-B8 : remis à 0 : non renseigné');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('SUITE')), 4, 'RC-B8 : l''historique garde tout');
  perform pg_temp.egal(pg_temp.vendre('SUITE', 0), 'inchange', 'RC-B8 : encore 0 : rien');
end $$;

-- ------------------------------------------------------------------ RC-B6 et RC-B7 : ce qui compte ; les achats = ceux de l'écran Chantiers (facture partagée et avoir compris)
do $$
declare v uuid;
begin
  perform pg_temp.vendre('MIXTE', 1000);
  perform pg_temp.accepter(pg_temp.fa('F-M1', jsonb_build_array(pg_temp.lg('Ciment', 1, 200)), 200), pg_temp.id('MIXTE'));
  v := pg_temp.fa('F-M2', jsonb_build_array(pg_temp.lg('Ciment', 1, 110)), 110);
  perform pg_temp.accepter(v, pg_temp.id('MIXTE'));
  perform public.rejeter_facture(v, 'erreur', 'Une phrase', null, 'acceptee', 'alice@exemple.test');
  v := pg_temp.fa('F-M3', jsonb_build_array(pg_temp.lg('Ciment', 1, 120)), 120);
  perform pg_temp.accepter(v, pg_temp.id('MIXTE'));
  perform public.marquer_test_facture(v, true, 'alice@exemple.test');
  perform pg_temp.aff(pg_temp.fa('F-M4', jsonb_build_array(pg_temp.lg('Ciment', 1, 130)), 130), 'ou', null, 'chantier', pg_temp.id('MIXTE'));
  perform pg_temp.egal((select t.en_attente_ht from public.v_td_chantiers t where t.chantier_id = pg_temp.id('MIXTE')), 130.00, 'RC-B6 : la facture à traiter est bien sur ce chantier');
  perform pg_temp.egal(pg_temp.chiffres('MIXTE'), '1000.00|200.00|1|800.00|80.0|ok', 'RC-B6 : ni rejetée, ni de test, ni à traiter');
  -- Une facture partagée : ligne 1 (10 sacs, 200 €) : 3 sacs à PART1, 7 à PART2 ; ligne 2 (100 €) : PART1 (toute la facture). Et un avoir de 100 € sur PART1.
  v := pg_temp.fa('F-P', jsonb_build_array(pg_temp.lg('Ciment', 10, 200), pg_temp.lg('Sable', 1, 100)), 300);
  perform pg_temp.aff(v, 'ou', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('PART1'), 3), pg_temp.part('chantier', pg_temp.id('PART2'), 7)));
  perform pg_temp.accepter(v, pg_temp.id('PART1'));
  perform pg_temp.accepter(pg_temp.fa('F-AV', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100, 'avoir'), pg_temp.id('PART1'));
  perform pg_temp.vendre('PART1', 1000); perform pg_temp.vendre('PART2', 1000);
  perform pg_temp.egal(pg_temp.chiffres('PART1') || ' ' || pg_temp.chiffres('PART2'), '1000.00|60.00|2|940.00|94.0|ok 1000.00|140.00|1|860.00|86.0|ok', 'RC-B7 : partage et avoir');
  perform pg_temp.r7('RC-B7');
end $$;
\echo RC-B7 :
select r.chantier, r.achats_ht, t.accepte_ht as ecran_chantiers, r.nb_factures_comptees from public.v_rentabilite_chantiers r join public.v_td_chantiers t using (chantier_id) order by r.code;

-- ------------------------------------------------------------------ RC-B9 : les refus du vendu, chacun avec son code ; rien n'est écrit
create temp table avant_b9 as select count(*) as n from public.chantiers_vendus;
grant select on avant_b9 to public;
do $$
declare v_n text; r text; v_un uuid := pg_temp.id('UN'); v_sql text := 'select public.changer_vendu_chantier(%L, %s, %L)'; v_ligne uuid := (select v.id from public.chantiers_vendus v limit 1);
begin
  foreach v_n in array array['null', '-1', '''NaN''', '''Infinity''', '100.001', '10000000000'] loop
    perform pg_temp.egal(pg_temp.detail_de(format(v_sql, v_un, v_n, 'alice@exemple.test')), 'vendu_invalide', 'RC-B9 : montant ' || v_n);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, pg_temp.id('ARCH'), 100, 'alice@exemple.test')), 'chantier_archive', 'RC-B9 : archivé');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, gen_random_uuid(), 100, 'alice@exemple.test')), 'chantier_introuvable', 'RC-B9 : introuvable');
  perform pg_temp.egal(pg_temp.detail_de('select public.changer_vendu_chantier(null, 100, ''alice@exemple.test'')'), 'chantier_introuvable', 'RC-B9 : sans chantier');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, v_un, 100, 'n8n')), 'personne_obligatoire', 'RC-B9 : la personne donnée n''en est pas une');
  perform pg_temp.devant('espace-a', 'n8n', '');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, v_un, 100, 'alice@exemple.test')), 'personne_obligatoire', 'RC-B9 : n8n');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, v_un, 100, 'alice@exemple.test')), 'personne_obligatoire', 'RC-B9 : la voie de n8n, même au nom d''une personne');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, v_un, 100, 'alice@exemple.test')), 'personne_obligatoire', 'RC-B9 : un robot');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- L'écriture directe : le cadenas, puis les droits.
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.chantiers_vendus (chantier_id, montant_ht) values (%L, 100)', v_un)), 'rentabilite_par_fonction', 'RC-B9 : ajout direct');
  perform pg_temp.egal(pg_temp.detail_de('insert into public.rentabilite_modes (mode, depuis_le) values (''relie'', current_date)'), 'rentabilite_par_fonction', 'RC-B9 : ajout direct d''un mode');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.chantiers_vendus set montant_ht = 100 where id = %L', v_ligne)), 'sqlstate:42501', 'RC-B9 : la porte ne modifie pas');
  perform pg_temp.egal(pg_temp.detail_de(format('delete from public.chantiers_vendus where id = %L', v_ligne)), 'sqlstate:42501', 'RC-B9 : ni ne supprime');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.chantiers_vendus', 'select, insert, update, delete') or has_table_privilege(r, 'public.rentabilite_modes', 'select, insert, update, delete')
      or has_table_privilege(r, 'public.v_rentabilite_chantiers', 'select') or has_table_privilege(r, 'public.v_chantiers_vendu', 'select') or has_table_privilege(r, 'public.v_chantiers_vendus_historique', 'select')
      or has_function_privilege(r, 'public.changer_vendu_chantier(uuid, numeric, text, uuid)', 'execute') or has_function_privilege(r, 'public.regler_mode_rentabilite(text, date, text, uuid)', 'execute')
      or has_function_privilege(r, 'public.rentabilite_factures_chantier(uuid)', 'execute') or has_function_privilege(r, 'public.rentabilite_mode()', 'execute'), false, 'RC-B9 : ' || r || ' : rien');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and (p.proname like 'rentabilite%' or p.proname in ('changer_vendu_chantier', 'regler_mode_rentabilite'))),
                       0, 'RC-B9 : aucune fonction « security definer »');
  perform pg_temp.egal((select count(*) from public.chantiers_vendus), (select n from avant_b9), 'RC-B9 : rien n''est écrit');
end $$;
reset role;
do $$
declare v_ligne uuid;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  select v.id into v_ligne from public.chantiers_vendus v where v.espace_id = 'espace-a' limit 1;
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.chantiers_vendus (chantier_id, montant_ht) values (%L, 100)', pg_temp.id('UN'))), 'rentabilite_par_fonction', 'RC-B9 : le propriétaire non plus');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.chantiers_vendus set montant_ht = 100 where id = %L', v_ligne)), 'ajout_seul', 'RC-B9 : ajout seul, propriétaire compris');
  perform pg_temp.egal(pg_temp.detail_de(format('delete from public.chantiers_vendus where id = %L', v_ligne)), 'suppression_interdite', 'RC-B9 : jamais supprimé');
end $$;
set role porte;

-- ------------------------------------------------------------------ RC-B10 : le mode
create or replace function pg_temp.regler(p_mode text, p_date date) returns text language sql as $$ select public.regler_mode_rentabilite(p_mode, p_date, current_setting('app.utilisateur')) $$;
do $$
declare d date := pg_temp.aujourdhui(); v_sql text := 'select public.regler_mode_rentabilite(%L, %L, %L)';
begin
  perform pg_temp.egal(public.rentabilite_mode(), 'autonome', 'RC-B10 : aucune ligne : autonome');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, 'autre', d, 'alice@exemple.test')), 'mode_inconnu', 'RC-B10 : mode hors liste');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, null, d, 'alice@exemple.test')), 'mode_inconnu', 'RC-B10 : mode vide');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, 'relie', null, 'alice@exemple.test')), 'date_mode_obligatoire', 'RC-B10 : date vide');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, 'relie', d, 'n8n')), 'qui_obligatoire', 'RC-B10 : pas une personne');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.egal(pg_temp.detail_de(format(v_sql, 'relie', d, 'alice@exemple.test')), 'reglage_par_ecran', 'RC-B10 : écran seulement');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.rentabilite_modes), 0, 'RC-B10 : aucun refus n''écrit');
  perform pg_temp.regler('relie', d + 1);
  perform pg_temp.egal(public.rentabilite_mode(), 'autonome', 'RC-B10 : relié demain : encore autonome');
  perform pg_temp.egal(pg_temp.vendre('MODE', 1000) <> 'inchange', true, 'RC-B10 : et le vendu se change encore');
  perform pg_temp.egal(pg_temp.regler('relie', d + 1), 'inchange', 'RC-B10 : même mode, même date : rien');
  perform pg_temp.regler('relie', d);
  perform pg_temp.egal(public.rentabilite_mode() || '|' || (select string_agg(distinct r.mode, ',') from public.v_rentabilite_chantiers r), 'relie|relie', 'RC-B10 : relié aujourd''hui');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_vendu_chantier(%L, 1100, %L)', pg_temp.id('MODE'), 'alice@exemple.test')), 'rentabilite_mode_relie', 'RC-B10 et RC-B9 : le vendu ne se change plus ici');
  perform pg_temp.regler('autonome', d);
  perform pg_temp.egal(public.rentabilite_mode() || '|' || (select string_agg(m.mode, ',' order by m.ordre) from public.rentabilite_modes m), 'autonome|relie,relie,autonome', 'RC-B10 : retour : une ligne de plus, rien d''effacé');
  perform pg_temp.egal(pg_temp.vendre('MODE', 1100) <> 'inchange', true, 'RC-B10 : le vendu se change de nouveau');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'rentabilite_modes' and j.action = 'creation'), 3, 'RC-B10 : au journal');
end $$;

-- ------------------------------------------------------------------ RC-B11 : les factures d'un chantier et leurs catégories
do $$
declare v uuid; v_cat uuid := pg_temp.id('CAT');
begin
  v := pg_temp.fa('F-C1', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
  perform pg_temp.aff(v, 'quoi', null, 'categorie', null, 'materiaux'); perform pg_temp.accepter(v, v_cat);
  v := pg_temp.fa('F-C2', jsonb_build_array(pg_temp.lg('Pose', 1, 200), pg_temp.lg('Ciment', 1, 150)), 350);
  perform pg_temp.aff(v, 'quoi', pg_temp.lig(v, 1), 'categorie', null, 'sous_traitants'); perform pg_temp.aff(v, 'quoi', pg_temp.lig(v, 2), 'categorie', null, 'materiaux'); perform pg_temp.accepter(v, v_cat);
  perform pg_temp.accepter(pg_temp.fa('F-C3', jsonb_build_array(pg_temp.lg('Ciment', 1, 120)), 120), v_cat);
  -- Un avoir de sous-traitance (compte en moins) ; une facture à traiter (là, mais ne compte pas) ; une facture partagée (seule la part de CE chantier, et ses seules catégories).
  v := pg_temp.fa('F-C4', jsonb_build_array(pg_temp.lg('Pose', 1, 100)), 100, 'avoir');
  perform pg_temp.aff(v, 'quoi', null, 'categorie', null, 'sous_traitants'); perform pg_temp.accepter(v, v_cat);
  v := pg_temp.fa('F-C5', jsonb_build_array(pg_temp.lg('Ciment', 1, 140)), 140);
  perform pg_temp.aff(v, 'ou', null, 'chantier', v_cat); perform pg_temp.aff(v, 'quoi', null, 'categorie', null, 'outils');
  v := pg_temp.fa('F-C6', jsonb_build_array(pg_temp.lg('Pose', 10, 300), pg_temp.lg('Sable', 1, 100)), 400);
  perform pg_temp.aff(v, 'ou', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', v_cat, 4), pg_temp.part('chantier', pg_temp.id('PART2'), 6)));
  perform pg_temp.aff(v, 'quoi', pg_temp.lig(v, 1), 'categorie', null, 'sous_traitants'); perform pg_temp.aff(v, 'quoi', pg_temp.lig(v, 2), 'categorie', null, 'materiaux');
  perform pg_temp.accepter(v, pg_temp.id('PART2'));
  perform pg_temp.egal((select string_agg(concat_ws('|', f.numero, f.montant_ht, f.compte, array_to_string(f.categories, '+'), f.sous_traitance_ht), ' ' order by f.numero) from public.rentabilite_factures_chantier(v_cat) f),
    'F-C1|100.00|t|materiaux|0 F-C2|350.00|t|materiaux+sous_traitants|200.00 F-C3|120.00|t||0 F-C4|-100.00|t|sous_traitants|-100.00 F-C5|140.00|f|outils|0 F-C6|120.00|t|sous_traitants|120.00',
    'RC-B11 : montants, catégories dans l''ordre de la liste, sous-traitance');
  perform pg_temp.egal((select bool_and(f.categories is not null and f.fournisseur_affiche = 'Fournisseur A' and f.date_facture = current_date - 3) from public.rentabilite_factures_chantier(v_cat) f), true, 'RC-B11 : rien choisi = tableau vide ; fournisseur et date');
  perform pg_temp.egal((select count(*)::int from public.chantiers c join public.v_rentabilite_chantiers r on r.chantier_id = c.id
                         cross join lateral (select coalesce(sum(f.montant_ht) filter (where f.compte), 0) as somme, count(*) filter (where f.compte) as nb from public.rentabilite_factures_chantier(c.id) f) s
                         where s.somme <> r.achats_ht or s.nb <> r.nb_factures_comptees), 0, 'RC-B11 : pour chaque chantier, la somme des factures comptées = les achats');
  perform pg_temp.egal((select count(*)::int from public.rentabilite_factures_chantier(pg_temp.id('NEUF'))) + (select count(*)::int from public.rentabilite_factures_chantier(null)), 0, 'RC-B11 : chantier sans facture : aucune rangée');
  perform pg_temp.r7('RC-B7 (après RC-B11)');
end $$;

-- ------------------------------------------------------------------ RC-B12 : registre, mode d'emploi, espace_id ; un second espace ne voit rien du premier
reset role;
do $$
declare t text;
begin
  foreach t in array array['chantiers_vendus', 'rentabilite_modes'] loop
    perform pg_temp.entrer(public.espace_modele(), 'migration');
    perform pg_temp.egal((select r.nature || '|' || (r.verite_ou is null) || '|' || (r.raison_sans_cle_metier is not null) from public.registre_tables r where r.nom_table = t and r.espace_id = public.espace_modele()), 'source|true|true', 'RC-B12 : registre, ' || t);
    perform pg_temp.egal((select o.creer::text || '|' || (o.phrase_sans_creer <> '') from public.mode_emploi_objets o where o.objet = t and o.espace_id = public.espace_modele()), 'false|true', 'RC-B12 : mode d''emploi, ' || t);
    perform pg_temp.egal((select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and c.column_name = 'espace_id' and c.is_nullable = 'NO'), 1, 'RC-B12 : espace_id, ' || t);
  end loop;
  perform pg_temp.egal((select c.phrase_cadenas from public.mode_emploi_champs c where c.objet = 'chantiers_vendus' and c.champ = 'montant_ht' and c.espace_id = public.espace_modele()), 'Le vendu se change par le bouton « Modifier le vendu ».', 'RC-B12 : phrase du vendu');
  perform pg_temp.egal((select c.phrase_cadenas from public.mode_emploi_champs c where c.objet = 'rentabilite_modes' and c.champ = 'mode' and c.espace_id = public.espace_modele()), 'Seul l''administrateur de l''appli change le mode.', 'RC-B12 : phrase du mode');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.regler('relie', pg_temp.aujourdhui());
create temp table un_de_a as select pg_temp.id('UN') as id;
grant select on un_de_a to public;
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$
declare v_un uuid := (select id from un_de_a);
begin
  perform pg_temp.egal((select count(*)::int from public.v_rentabilite_chantiers) + (select count(*)::int from public.v_chantiers_vendu) + (select count(*)::int from public.v_chantiers_vendus_historique)
                       + (select count(*)::int from public.chantiers_vendus) + (select count(*)::int from public.rentabilite_modes) + (select count(*)::int from public.rentabilite_factures_chantier(v_un)), 0, 'RC-B12 : l''autre espace ne voit rien');
  perform pg_temp.egal(public.rentabilite_mode(), 'autonome', 'RC-B12 : le mode du premier espace ne vaut pas ici');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_vendu_chantier(%L, 100, %L)', v_un, 'bob@exemple.test')), 'chantier_introuvable', 'RC-B12 : le chantier d''un autre espace');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.regler('autonome', pg_temp.aujourdhui());

-- ------------------------------------------------------------------ RC-B13 : rejeux, retour arrière deux fois, réinstallation, retour arrière de 103 : aucune ligne perdue
create or replace function pg_temp.photo() returns text language sql as $$
  select md5((select string_agg(v::text, '|' order by v.ordre) from public.chantiers_vendus v) || (select string_agg(m::text, '|' order by m.ordre) from public.rentabilite_modes m))
$$;
create temp table avant_b13 as select pg_temp.photo() as p, (select md5(string_agg(t::text, '|' order by t.chantier_id)) from public.v_td_chantiers t) as td,
  (select md5(string_agg(r::text, '|' order by r.chantier_id)) from public.v_rentabilite_chantiers r) as re;
grant select on avant_b13 to public;
create or replace function pg_temp.intact(p_quoi text) returns void language plpgsql as $$
begin
  perform pg_temp.egal(pg_temp.photo(), (select p from avant_b13), p_quoi || ' : aucune ligne changée');
  perform pg_temp.egal((select md5(string_agg(t::text, '|' order by t.chantier_id)) from public.v_td_chantiers t), (select td from avant_b13), p_quoi || ' : v_td_chantiers inchangée');
  perform pg_temp.egal((select md5(string_agg(c::text, '|' order by c.id)) from public.chantiers c), (select e from chantiers_avant), p_quoi || ' : chantiers inchangée');
end $$;
create or replace function pg_temp.intact_187(p_quoi text) returns void language plpgsql as $$
begin
  perform pg_temp.intact(p_quoi);
  perform pg_temp.egal((select md5(string_agg(r::text, '|' order by r.chantier_id)) from public.v_rentabilite_chantiers r), (select re from avant_b13), p_quoi || ' : les quatre chiffres sont les mêmes');
  perform pg_temp.egal((select count(*)::int from public.rentabilite_factures_chantier(pg_temp.id('CAT'))), 6, p_quoi || ' : les factures d''un chantier se lisent');
  perform pg_temp.egal(has_table_privilege('porte', 'public.chantiers_vendus', 'update') or has_table_privilege('robot_reflets', 'public.chantiers_vendus', 'select')
                       or has_table_privilege('indicateurs', 'public.rentabilite_modes', 'select'), false, p_quoi || ' : droits');
end $$;
-- (1) Rejeu de 100, 103 et 108 SANS 187 : rien ne casse (187 ne donne aucun droit sur leurs vues).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/108_repartition_rangee.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.intact_187('RC-B13 : 100, 103 et 108 rejouées sans 187');
-- (2) 187-revenir deux fois : le reste marche, la porte ne lit plus rien, le cadenas tient ; puis réinstallation.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/187-revenir.sql
\ir ../scripts/187-revenir.sql
do $$ begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.intact('RC-B13 : après le retour arrière');
  perform pg_temp.egal(to_regclass('public.v_rentabilite_chantiers') is null and to_regprocedure('public.rentabilite_socle()') is null and to_regprocedure('public.changer_vendu_chantier(uuid, numeric, text, uuid)') is null, true, 'RC-B13 : vues et fonctions retirées');
  perform pg_temp.egal(has_table_privilege('porte', 'public.chantiers_vendus', 'select, insert') or has_table_privilege('porte', 'public.rentabilite_modes', 'select, insert'), false, 'RC-B13 : droits retirés');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.chantiers_vendus (chantier_id, montant_ht) values (%L, 100)', pg_temp.id('UN'))), 'rentabilite_par_fonction', 'RC-B13 : le cadenas reste');
end $$;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/187_rentabilite_socle.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.intact_187('RC-B13 : réinstallée');
-- (3) 187 installée : le retour arrière de 103 passe (il joue d'abord ceux de 187 et de 108) ; puis tout est remis.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/103-revenir.sql
select pg_temp.egal(to_regprocedure('public.rentabilite_socle()') is null and to_regclass('public.v_td_factures_chantiers') is null, true, 'RC-B13 : 103-revenir a joué 187-revenir');
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/108_repartition_rangee.sql
\ir ../migrations/187_rentabilite_socle.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.intact_187('RC-B13 : après le retour arrière de 103, tout remis');
-- (4) Rejeu de 007 (il redonne des droits sur toutes les tables), puis 187 : ils sont retirés.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/187_rentabilite_socle.sql
do $$ begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.chantiers_vendus', 'update') or has_table_privilege('porte', 'public.rentabilite_modes', 'delete') or has_table_privilege('robot_reflets', 'public.rentabilite_modes', 'select')
                       or has_table_privilege('robot_reflets', 'public.v_rentabilite_chantiers', 'select') or has_table_privilege('indicateurs', 'public.chantiers_vendus', 'select'), false, 'RC-B13 : 007 puis 187 : aucun droit en trop');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
