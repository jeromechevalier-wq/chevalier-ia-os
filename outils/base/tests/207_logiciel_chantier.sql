-- 207 : LA COPIE DU LOGICIEL DE CHANTIER, CÔTÉ BASE : miroirs, heures remplacées jour par jour, liens, historique de connexion, voie du robot, vues. Critères L3-A1 à L3-A23.
-- Données INVENTÉES seulement, montants à partir de 100 €.
\ir aides.inc
-- 207 se teste sans 209 (les droits exacts du robot et la remise à l'identique) : le test 209 vérifie les droits que 209 ajoute.
reset role;
\ir ../scripts/209-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';
-- 207 se teste sans 210 (droits exacts et remise à l'identique) : le test 210 vérifie ce que 210 ajoute, avec ses rejeux et son retour arrière.
\ir ../scripts/210-revenir.sql
-- 212 change le mode autonome après un retour (vendu et heures reçus gardés) : ses règles sont prouvées par son test ; ici on prouve la base d'avant.
\ir ../scripts/212-revenir.sql
-- 219 (créer un chantier chez le logiciel) a son propre test : ici on prouve la base d'avant (207-revenir la retirerait sans que le rejeu la remette).
\ir ../scripts/219-revenir.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- La voie du robot : le rôle, la personne et « par où ». Le drapeau de tiers_entrer_copie() vaut pour l'instruction (transaction) où il est posé.
create or replace function pg_temp.voie_robot(p_espace text) returns void language plpgsql as $$
begin
  set role robot_tiers;
  perform pg_temp.devant(p_espace, 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
end $$;
create or replace function pg_temp.voie_personne(p_espace text default 'espace-a') returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.devant(p_espace, 'alice@exemple.test', 'ecran');
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_detail text; v_etat text;
begin
  execute p_sql;
  return 'aucun refus';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail, v_etat = returned_sqlstate;
  return case when coalesce(v_detail, '') <> '' and v_etat = 'P0001' then v_detail else 'sqlstate:' || v_etat end;
end $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create temp table p207 (nom text primary key, id uuid);
grant select, insert, update on p207 to public;
create or replace function pg_temp.id(p_nom text) returns uuid language sql as $$ select id from p207 where nom = p_nom $$;
-- Une copie complète en une fois : commencer, ranger, finir.
create or replace function pg_temp.lot(p_nom text, p_genre text default 'copie_nuit') returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.tiers_commencer_echange('essai', p_genre, 'nuit');
  insert into p207 values (p_nom, v) on conflict (nom) do update set id = excluded.id;
  return v;
end $$;
create or replace function pg_temp.chantiers(p_lot uuid, p_lignes text, p_complet boolean default true) returns text language sql as $$
  select (r ->> 'ajoutes') || '/' || (r ->> 'retires') from public.tiers_ranger_objets(p_lot, 'chantiers', null, p_lignes::jsonb, p_complet) r $$;
create or replace function pg_temp.heures(p_lot uuid, p_du date, p_au date, p_lignes text) returns text language sql as $$
  select (r ->> 'jours_inchanges') || '/' || (r ->> 'jours_reecrits') || '/' || (r ->> 'lignes_rangees') from public.tiers_ranger_heures(p_lot, p_du, p_au, p_lignes::jsonb) r $$;
create or replace function pg_temp.h(p_jour date, p_ch text, p_pers text, p_heures numeric, p_cout numeric) returns text language sql as $$
  select jsonb_build_object('jour', p_jour, 'chantier_ref', p_ch, 'personne_ref', p_pers, 'personne_nom', 'Nom ' || p_pers, 'heures', p_heures, 'cout_ht', p_cout)::text $$;
create or replace function pg_temp.lignes(variadic p text[]) returns text language sql as $$ select '[' || array_to_string(p, ',') || ']' $$;
create or replace function pg_temp.renta(p_nom text) returns text language sql as $$
  select coalesce(v.vendu_ht::text, '-') || '|' || v.main_oeuvre_ht || '|' || v.heures || '|' || v.statut || '|' || v.archive || '|' || v.mode
    from public.v_rentabilite_chantiers v where v.chantier_id = pg_temp.id(p_nom) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Nos chantiers (mode autonome), et la photo des deux vues telles que 187 les rend
set role porte;
do $$
declare v_n text;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  foreach v_n in array array['UN', 'DEUX', 'SEUL', 'ARCH'] loop
    insert into p207 values (v_n, public.creer_chantier('Chantier ' || v_n, null, 'Client ' || v_n, null, null, null, null, null, 'alice@exemple.test'));
  end loop;
  perform public.modifier_chantier(pg_temp.id('ARCH'), '{"archive": true}'::jsonb, 'alice@exemple.test');
  perform public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test');
  perform pg_temp.devant('espace-b', 'alice@exemple.test');
  insert into p207 values ('B', public.creer_chantier('Chantier B', null, null, null, null, null, null, null, 'alice@exemple.test'));
end $$;
reset role;

-- ------------------------------------------------------------------ L3-A1, L3-A2, L3-A21 : les cadenas, la voie du robot, ses droits
do $$
declare v_t text;
begin
  foreach v_t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers'] loop
    perform pg_temp.egal((select t.nature from pg_temp.registre() t where t.nom_table = v_t), 'reflet', 'L3-A1 : au registre en reflet : ' || v_t);
    perform pg_temp.egal(exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname = 'ab_reflet_robot_seulement'), true, 'L3-A1 : cadenas : ' || v_t);
    perform pg_temp.egal(has_table_privilege('porte', ('public.' || v_t)::regclass, 'insert, update, delete'), false, 'L3-A1 : la porte n''écrit pas ' || v_t);
  end loop;
end $$;
grant insert on public.ouvriers_tiers to porte;   -- même si quelqu'un redonne le droit par erreur, le cadenas tient ; retiré juste après
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer($q$insert into public.ouvriers_tiers (personne_ref, version, nom, lot_id, source_nom, source_ref) values ('p', 1, 'n', gen_random_uuid(), 'logiciel_chantier:essai', 'p:1')$q$, 'reflet_robot_seulement');
reset role;
revoke insert on public.ouvriers_tiers from porte;

do $$
declare v_role text; v_sql text; v_attendu text;
begin
  -- Le robot sans tiers_entrer_copie() : refus.
  set role robot_tiers;
  perform pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_commencer_echange(''essai'', ''copie_nuit'', ''nuit'')'), 'acces_refuse', 'L3-A2 : sans entrer : commencer');
  perform pg_temp.egal(pg_temp.detail_de('insert into public.ouvriers_tiers (personne_ref, version, nom, lot_id, source_nom, source_ref) values (''p'', 1, ''n'', gen_random_uuid(), ''logiciel_chantier:essai'', ''p:1'')'),
                       'tiers_par_fonction', 'L3-A2 : sans entrer : ajout direct');
  -- Une autre voie sous le même rôle : tiers_entrer_copie refuse.
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_entrer_copie()'), 'acces_refuse', 'L3-A2 : pas la voie du robot');
  perform pg_temp.devant('', 'robot:tiers', 'robot:tiers');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_entrer_copie()'), 'acces_refuse', 'L3-A2 : sans espace');
  -- Avec : l'ajout passe.
  perform pg_temp.voie_robot('espace-a');
  perform pg_temp.lot('A2');
  perform public.tiers_finir_echange(pg_temp.id('A2'), 'reussi');
  reset role;
  -- Tâches des chantiers finis (tiers-copie.js) : le robot relit, dans l'historique, le dernier chantier demandé (une copie sans la clé ne l'efface pas).
  begin
    perform pg_temp.voie_robot('espace-a');
    perform pg_temp.lot('R1');
    perform public.tiers_finir_echange(pg_temp.id('R1'), 'reussi', null, '{}', '{"taches_finies_reprise":"c7"}');
    perform pg_temp.lot('R2');
    perform public.tiers_finir_echange(pg_temp.id('R2'), 'reussi');
    perform pg_temp.egal((select detail ->> 'taches_finies_reprise' from public.tiers_echanges where systeme = 'essai' and detail ? 'taches_finies_reprise' order by ordre desc limit 1), 'c7', 'reprise des tâches finies');
    raise exception 'annuler_reprise';
  exception when raise_exception then
    if sqlerrm <> 'annuler_reprise' then raise; end if;
  end;
  reset role;
  -- La porte (écran, assistant) et n8n : ni les fonctions, ni un ajout direct.
  foreach v_role in array array['porte', 'robot_reflets'] loop
    execute format('set role %I', v_role);
    perform pg_temp.devant('espace-a', 'alice@exemple.test', case when v_role = 'porte' then 'ecran' else 'n8n' end);
    perform set_config('app.tiers_copie', '1', false);
    foreach v_sql in array array[
        'select public.tiers_commencer_echange(''essai'', ''copie_nuit'', ''nuit'')',
        'select public.tiers_finir_echange(gen_random_uuid(), ''reussi'')',
        'select public.tiers_ranger_objets(gen_random_uuid(), ''chantiers'', null, ''[]'', true)',
        'select public.tiers_ranger_heures(gen_random_uuid(), current_date, current_date, ''[]'')',
        'insert into public.chantiers_tiers default values', 'insert into public.taches_tiers default values', 'insert into public.heures_tiers_jours default values',
        'insert into public.heures_tiers default values', 'insert into public.ouvriers_tiers default values', 'insert into public.tiers_echanges default values'] loop
      perform pg_temp.egal(pg_temp.detail_de(v_sql), 'sqlstate:42501', 'L3-A2 : ' || v_role || ' : ' || v_sql);
    end loop;
    perform set_config('app.tiers_copie', '', false);
    reset role;
  end loop;
  -- n8n et les indicateurs ne lisent ni n'écrivent rien de 207.
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal((select string_agg(c.relname, ', ') from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relname = any (array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges',
             'chantiers_correspondances', 'v_chantiers_liens', 'v_chantiers_tiers', 'v_chantiers_a_relier', 'v_taches_tiers', 'v_heures', 'v_rentabilite_heures', 'v_tiers_echanges', 'v_tiers_connexion'])
         and has_table_privilege(v_role, c.oid, 'select, insert, update, delete, truncate')), null::text, 'L3-A21 : ' || v_role || ' : rien');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.relier_chantier_tiers(text, text, text, uuid)', 'execute')
      or has_function_privilege(v_role, 'public.tiers_ranger_heures(uuid, date, date, jsonb)', 'execute')
      or has_function_privilege(v_role, 'public.tiers_commencer_echange(text, text, text, text)', 'execute'), false, 'L3-A21 : ' || v_role || ' : aucune fonction');
  end loop;
end $$;

-- L3-A21 : la liste exacte des droits du robot (tables et vues ; aucun droit sur une colonne seule), aussi après un rejeu de 007 puis 187 puis 207.
create or replace function pg_temp.droits_tiers() returns text language sql as $$
  select string_agg(x, ' ' order by x) from (
    select c.relname || ':' || p.p as x from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('robot_tiers', c.oid, p.p)
    union all
    select 'colonne:' || c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid, lateral aclexplode(a.attacl) x
     where c.relnamespace = 'public'::regnamespace and a.attacl is not null and x.grantee = 'robot_tiers'::regrole) s
$$;
create temp table droits_207 as select 'chantiers_correspondances:SELECT chantiers_tiers:INSERT chantiers_tiers:SELECT heures_tiers:INSERT heures_tiers:SELECT heures_tiers_jours:INSERT heures_tiers_jours:SELECT '
  || 'ouvriers_tiers:INSERT ouvriers_tiers:SELECT rentabilite_modes:SELECT taches_tiers:INSERT taches_tiers:SELECT tiers_echanges:INSERT tiers_echanges:SELECT' as attendu;
select pg_temp.egal(pg_temp.droits_tiers(), (select attendu from droits_207), 'L3-A21 : les droits du robot');
select pg_temp.egal(has_function_privilege('robot_tiers', 'public.relier_chantier_tiers(text, text, text, uuid)', 'execute')
  or has_function_privilege('robot_tiers', 'public.delier_chantier_tiers(text, text, uuid)', 'execute')
  or has_function_privilege('robot_tiers', 'public.creer_chantier(text, text, text, text, numeric, text, date, date, text, uuid)', 'execute')
  or has_function_privilege('robot_tiers', 'public.changer_vendu_chantier(uuid, numeric, text, uuid)', 'execute'), false, 'L3-A21 : aucun geste d''une personne');
select pg_temp.egal((select m.inherit_option::text || m.set_option::text from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member
                      where r.rolname = 'robot_reflets' and c.rolname = 'robot_tiers'), 'falsefalse', 'L3-A21 : membre de robot_reflets sans héritage ni set');

-- ------------------------------------------------------------------ L3-A18, L3-A17 : chantiers et tâches ; une liste coupée ou vide ne retire rien
do $$
declare
  v_c1 text := '{"ref":"c1","nom":"Là-bas 1","client":"Client 1","statut_origine":"En cours","statut":"en_cours","date_debut":"2026-01-05","date_fin":"","cree_le":"2026-01-02","vendu_ht":5000}';
  v_c2 text := '{"ref":"c2","nom":"Là-bas 2","statut_origine":"Archivé","statut":"archive","vendu_ht":0}';
  v_c3 text := '{"ref":"c3","nom":"Là-bas 3","statut_origine":"Bizarre","statut":"inconnu"}';
  v_lot uuid;
begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := pg_temp.lot('L1');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ',' || v_c2 || ',' || v_c3 || ']'), '3/0', 'L3-A18 : trois nouveaux');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ',' || v_c2 || ',' || v_c3 || ']'), '0/0', 'L3-A18 : deux fois la même liste : 0 ligne de plus');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ']', false), '0/0', 'L3-A18 : liste coupée (complet faux) : aucun retrait');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[]', true), '0/0', 'L3-A18 : liste vide : aucun retrait');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ',' || v_c2 || ']'), '0/1', 'L3-A18 : un manquant : un seul retrait');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ',' || v_c2 || ']'), '0/0', 'L3-A18 : un retiré ne l''est pas deux fois');
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || v_c1 || ',' || v_c2 || ',' || v_c3 || ']'), '1/0', 'L3-A18 : revenu : present');
  perform pg_temp.egal((select string_agg(t.etat, ',' order by t.version) from public.chantiers_tiers t where t.chantier_ref = 'c3'), 'present,retire,present', 'L3-A17 : rien n''est effacé');
  -- L3-A17 : le vendu change.
  perform pg_temp.egal(pg_temp.chantiers(v_lot, '[' || replace(v_c1, '5000', '6000') || ',' || v_c2 || ',' || v_c3 || ']'), '1/0', 'L3-A17 : vendu changé : une ligne de plus');
  perform pg_temp.egal((select string_agg(t.vendu_ht::text, ',' order by t.version) from public.chantiers_tiers t where t.chantier_ref = 'c1'), '5000.00,6000.00', 'L3-A17 : l''ancien reste lisible');
  perform pg_temp.egal((select v.vendu_ht from public.chantiers_tiers v where v.chantier_ref = 'c2' order by v.version desc limit 1), null::numeric, 'un vendu à 0 est vide');
  perform pg_temp.egal((select t.source_nom || ' ' || t.source_ref from public.chantiers_tiers t where t.chantier_ref = 'c1' order by t.version desc limit 1), 'logiciel_chantier:essai c1:2', 'source du miroir');
  -- Les tâches : la portée est un chantier.
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t1","chantier_ref":"c1","nom":"Pose","heures_estimees":100},{"ref":"t2","chantier_ref":"c1","nom":"Finitions"}]', true);
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c2', '[{"ref":"t9","chantier_ref":"c2","nom":"Autre"}]', true);
  perform pg_temp.egal((select r ->> 'ajoutes' || '/' || (r ->> 'retires') from public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t1","chantier_ref":"c1","nom":"Pose","heures_estimees":100}]', true) r),
                       '0/1', 'L3-A18 : une tâche manquante de ce chantier seulement');
  perform pg_temp.egal((select t.etat from public.taches_tiers t where t.tache_ref = 't9' order by t.version desc limit 1), 'present', 'L3-A18 : les tâches d''un autre chantier ne sont pas touchées');
  perform pg_temp.egal((select r ->> 'retires' from public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[]', true) r), '0', 'L3-A18 : liste de tâches vide : rien');
  -- L3-A23 : lignes mal formées : tout l'appel est refusé, rien n'est rangé.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.chantiers(%L, %L)', v_lot, l)), 'lignes_invalides', 'L3-A23 : ' || l)
    from unnest(array['{}', '[{"ref":"z","statut":"en_cours"},{"ref":"y","statut":"en_cours","champ_inconnu":"x"}]', '[{"ref":"z","statut":"en_cours","vendu_ht":-100}]',
      '[{"ref":"z","statut":"en_cours","vendu_ht":"NaN"}]', '[{"ref":"z","statut":"en_cours","vendu_ht":100.001}]', '[{"ref":"z","statut":"en_cours","date_debut":"2026-02-30"}]',
      '[{"ref":"z","statut":"en_cours","date_debut":"05/01/2026"}]', '[{"ref":"z","statut":"ouvert"}]', '[{"statut":"en_cours"}]', '[{"ref":1,"statut":"en_cours"}]',
      '[{"ref":"z","statut":"en_cours"},{"ref":"z","statut":"en_cours"}]']) l;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_ranger_objets(%L, ''taches'', ''c1'', %L, true)', v_lot, '[{"ref":"t5","chantier_ref":"c2"}]')), 'lignes_invalides', 'L3-A23 : tâche hors portée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_ranger_objets(%L, ''chantiers'', null, (select jsonb_agg(jsonb_build_object(''ref'', g::text, ''statut'', ''en_cours'')) from generate_series(1, 2001) g), true)', v_lot)),
                       'lignes_invalides', 'L3-A23 : plus de 2000 lignes');
  perform pg_temp.egal((select count(*)::int from public.chantiers_tiers where chantier_ref in ('y', 'z', '1')), 0, 'L3-A23 : rien n''est rangé');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.chantiers(%L, ''[]'')', gen_random_uuid())), 'lot_inconnu', 'un lot inconnu');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.chantiers(%L, ''[]'')', pg_temp.id('A2'))), 'lot_inconnu', 'un lot déjà fini');
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{"nb_lus": 3, "nb_ajoutes": 3}');
  reset role;
end $$;

-- ------------------------------------------------------------------ Les liens (mode autonome) : L3-A10, L3-A11
do $$
declare v text; v_nb int;
begin
  perform pg_temp.voie_personne();
  select count(*) into v_nb from public.chantiers;
  perform pg_temp.egal((select string_agg(t.chantier_ref, ',' order by t.chantier_ref) from public.v_chantiers_a_relier t where t.cote = 'tiers'), 'c1,c2,c3', 'L3-A10 : ceux de là-bas');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_a_relier t where t.cote = 'ici'), 3, 'L3-A10 : les nôtres non archivés');
  perform pg_temp.egal(public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test'), pg_temp.id('UN')::text, 'L3-A11 : relier');
  perform pg_temp.egal(public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test'), 'inchange', 'le même lien : inchange');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.relier_chantier_tiers(''c2'', %L, ''alice@exemple.test'')', pg_temp.id('UN'))), 'chantier_deja_relie', 'L3-A11 : second lien sur notre chantier');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.relier_chantier_tiers(''c1'', %L, ''alice@exemple.test'')', pg_temp.id('DEUX'))), 'chantier_tiers_deja_relie', 'L3-A11 : second lien sur celui de là-bas');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.relier_chantier_tiers(''c2'', %L, ''alice@exemple.test'')', pg_temp.id('ARCH'))), 'chantier_archive', 'L3-A11 : archivé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.relier_chantier_tiers(''c2'', %L, ''alice@exemple.test'')', pg_temp.id('B'))), 'chantier_introuvable', 'L3-A15 : un chantier d''un autre espace');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_chantier_tiers(''c2'', null, ''alice@exemple.test'')'), 'chantier_introuvable', 'sans chantier : jamais une création par erreur');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_chantier_tiers(''c99'', ''creer'', ''alice@exemple.test'')'), 'chantier_tiers_introuvable', 'inconnu');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_chantier_tiers(''c2'', ''creer'', ''n8n'')'), 'personne_obligatoire', 'L3-A11 : pas une personne');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_chantier_tiers(''c2'', ''creer'', ''alice@exemple.test'')'), 'personne_obligatoire', 'écran seulement');
  perform pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
  perform pg_temp.egal(pg_temp.detail_de('select public.delier_chantier_tiers(''c1'', ''alice@exemple.test'')'), 'personne_obligatoire', 'L3-A11 : un robot');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.chantiers_correspondances (chantier_ref, chantier_id, geste, qui) values (''c2'', %L, ''relie'', ''alice@exemple.test'')', pg_temp.id('DEUX'))),
                       'tiers_par_fonction', 'pas d''ajout direct');
  -- « créer » : la fiche avec le code suivant et une trace ; en mode autonome.
  v := public.relier_chantier_tiers('c2', 'creer', 'alice@exemple.test');
  insert into p207 values ('CREE', v::uuid);
  perform pg_temp.egal((select c.nom || '|' || c.statut::text || '|' || c.budget_ht::int || '|' || (c.code ~ '^CH') from public.chantiers c where c.id = v::uuid), 'Là-bas 2|termine|0|true', 'L3-A11 : la fiche créée');
  perform pg_temp.egal((select count(*)::int from public.chantiers), v_nb + 1, 'L3-A11 : une seule fiche');
  perform pg_temp.egal((select count(*) > 0 from public.journal_modifications j where j.table_nom = 'chantiers' and j.enregistrement_id = v::uuid and j.qui = 'alice@exemple.test'), true, 'L3-A11 : une trace');
  perform pg_temp.egal((select t.geste from public.v_chantiers_tiers t where t.chantier_ref = 'c2'), 'cree_ici', 'geste');
  perform pg_temp.egal(public.delier_chantier_tiers('c2', 'alice@exemple.test') <> 'inchange', true, 'délier');
  perform pg_temp.egal(public.delier_chantier_tiers('c2', 'alice@exemple.test'), 'inchange', 'délier deux fois');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_a_relier t where t.chantier_ref = 'c2' or t.chantier_id = v::uuid), 2, 'les deux côtés reviennent dans la liste');
  reset role;
end $$;

-- ------------------------------------------------------------------ L3-A3 à L3-A6, L3-A19, L3-A23 : les heures
do $$
declare d date := date '2026-06-10'; v_lot uuid; v_l text; v_versions int;
begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := pg_temp.lot('H1');
  v_l := pg_temp.lignes(pg_temp.h(d, 'c1', 'p1', 8, 200), pg_temp.h(d, 'c1', 'p2', 7, 0), pg_temp.h(d + 1, 'c1', 'p1', 4, 100), pg_temp.h(d + 1, 'c1', 'p1', 4, 100),
                        pg_temp.h(d + 2, null, 'p1', 3, 100));
  perform pg_temp.egal(pg_temp.heures(v_lot, d, d + 5, v_l), '0/3/5', 'L3-A3 : première fois');
  perform pg_temp.egal(pg_temp.heures(v_lot, d, d + 5, v_l), '3/0/0', 'L3-A3 : deux fois la même période : rien de plus');
  -- L3-A19 : un autre ordre d'arrivée ; des jours vides jamais vus n'écrivent rien.
  perform pg_temp.egal(pg_temp.heures(v_lot, d, d + 5, pg_temp.lignes(pg_temp.h(d + 2, null, 'p1', 3, 100), pg_temp.h(d + 1, 'c1', 'p1', 4, 100), pg_temp.h(d, 'c1', 'p2', 7, 0),
                        pg_temp.h(d + 1, 'c1', 'p1', 4, 100), pg_temp.h(d, 'c1', 'p1', 8, 200))), '3/0/0', 'L3-A19 : ordre d''arrivée sans effet');
  perform pg_temp.egal((select count(*)::int from public.heures_tiers_jours), 3, 'L3-A19 : aucun jour vide jamais vu écrit');
  perform pg_temp.egal((select nb_lignes || '|' || total_heures || '|' || total_cout_ht from public.heures_tiers_jours where jour = d + 1), '2|8.00|200.00', 'L3-A6 : deux lignes identiques restent deux');
  -- L3-A4 : une heure passe de 8 à 6.
  perform pg_temp.egal(pg_temp.heures(v_lot, d, d, pg_temp.lignes(pg_temp.h(d, 'c1', 'p1', 6, 150), pg_temp.h(d, 'c1', 'p2', 7, 0))), '0/1/2', 'L3-A4 : une version de plus');
  perform pg_temp.egal((select string_agg(h.version || ':' || h.heures, ',' order by h.version) from public.heures_tiers h where h.jour = d and h.personne_ref = 'p1'), '1:8.00,2:6.00', 'L3-A4 : la version d''avant reste (R12)');
  -- L3-A23.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.heures(%L, %L, %L, %L)', v_lot, d, d, pg_temp.lignes(pg_temp.h(d, 'c1', 'p1', 1, 100), l))), 'lignes_invalides', 'L3-A23 : ' || l)
    from unnest(array[pg_temp.h(d + 1, 'c1', 'p1', 1, 100), pg_temp.h(d, 'c1', 'p1', -1, 100), pg_temp.h(d, 'c1', 'p1', 1, 100.005), pg_temp.h(d, null, 'p1', 0, 0),
                      '{"jour":"2026-06-10","chantier_ref":"c1","personne_ref":"p1","heures":1,"cout_ht":100,"note":"x"}', '{"jour":"2026-06-10","chantier_ref":"c1","heures":1,"cout_ht":100}']) l;
  perform pg_temp.egal((select max(version) from public.heures_tiers_jours where jour = d), 2, 'L3-A23 : rien n''est rangé');
  -- Les personnes : un nom nouveau ou changé, jamais retirées.
  perform pg_temp.egal((select count(*)::int from public.ouvriers_tiers), 2, 'personnes vues');
  perform pg_temp.heures(v_lot, d, d, pg_temp.lignes(replace(pg_temp.h(d, 'c1', 'p1', 6, 150), 'Nom p1', 'Nouveau nom'), pg_temp.h(d, 'c1', 'p2', 7, 0)));
  perform pg_temp.egal((select string_agg(o.nom, ',' order by o.version) from public.ouvriers_tiers o where o.personne_ref = 'p1'), 'Nom p1,Nouveau nom', 'un nom changé = une ligne de plus');
  -- L3-A5 : un jour qui se vide ; un jour hors de la période relue n'est pas touché.
  perform pg_temp.egal(pg_temp.heures(v_lot, d + 1, d + 1, '[]'), '0/1/0', 'L3-A5 : le jour se vide');
  perform pg_temp.egal((select version || '|' || nb_lignes from public.heures_tiers_jours where jour = d + 1 order by version desc limit 1), '2|0', 'L3-A5 : version à 0 ligne');
  perform pg_temp.egal(pg_temp.heures(v_lot, d + 1, d + 1, '[]'), '1/0/0', 'L3-A5 : encore vide : rien');
  perform pg_temp.egal((select max(version) from public.heures_tiers_jours where jour = d + 2), 1, 'L3-A5 : hors période : intact');
  perform public.tiers_finir_echange(v_lot, 'reussi');
  reset role;
end $$;

-- ------------------------------------------------------------------ L3-A7, L3-A22 : en mode autonome, les deux vues de 187 rendent ligne pour ligne ce que rendait 187
create or replace function pg_temp.photo_vues() returns text language sql as $$
  select (select string_agg(v::text, ';' order by v.chantier_id) from public.v_rentabilite_chantiers v)
      || (select string_agg(v::text, ';' order by v.chantier_id) from public.v_chantiers_vendu v) $$;
create or replace function pg_temp.colonnes_vues() returns text language sql as $$
  select string_agg(c.relname || '.' || a.attnum || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ' ' order by c.relname, a.attnum)
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relname in ('v_chantiers_vendu', 'v_rentabilite_chantiers') and a.attnum > 0 $$;
grant execute on function pg_temp.photo_vues() to public;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table avec_207 as select pg_temp.photo_vues() as photo, pg_temp.colonnes_vues() as colonnes;
\ir ../scripts/207-revenir.sql
\ir ../scripts/207-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select photo from avec_207), pg_temp.photo_vues(), 'L3-A7 : mode autonome : comme 187');
select pg_temp.egal((select colonnes from avec_207), pg_temp.colonnes_vues(), 'L3-A22 : mêmes colonnes et mêmes types que 187');
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql

-- ------------------------------------------------------------------ L3-A8, L3-A9, L3-A10, L3-A20, L3-A22 : le mode relié
do $$
declare d date := date '2026-06-10'; v text; v_nb int;
begin
  perform pg_temp.voie_personne();
  perform pg_temp.egal(pg_temp.renta('UN'), '1000.00|0.00|0.00|en_cours|false|autonome', 'avant');
  perform pg_temp.egal((select count(*)::int from public.v_heures), 0, 'mode autonome : aucune heure reçue');
  perform public.regler_mode_rentabilite('relie', d + 2, 'alice@exemple.test');
  -- Depuis d + 2 : la ligne sans chantier n'est jamais additionnée ; les jours d'avant ne comptent pas.
  perform pg_temp.egal(pg_temp.renta('UN'), '6000.00|0.00|0.00|en_cours|false|relie', 'L3-A8 : un jour d''avant le mode ne compte pas');
  perform public.regler_mode_rentabilite('relie', d, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta('UN'), '6000.00|150.00|13.00|en_cours|false|relie', 'L3-A8 : vendu et main-d''œuvre reçus');
  perform pg_temp.egal((select r.heures || '|' || r.main_oeuvre_ht || '|' || r.heures_cout_zero || '|' || (r.dernier_jour = d) from public.v_rentabilite_heures r where r.chantier_id = pg_temp.id('UN')),
                       '13.00|150.00|1|true', 'L3-A8 : lignes sans coût comptées');
  perform pg_temp.egal((select v2.vendu_origine || '|' || v2.nb_changements || '|' || (v2.vendu_depuis_le = pg_temp.aujourdhui()) from public.v_chantiers_vendu v2 where v2.chantier_id = pg_temp.id('UN')), 'tiers|2|true', 'L3-A8 : origine et changements');
  -- L3-A10 : sans lien : affiché, vendu et heures vides, notre statut.
  perform pg_temp.egal(pg_temp.renta('SEUL'), '-|0.00|0.00|en_cours|false|relie', 'L3-A10 : sans lien');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_a_relier t where t.chantier_id = pg_temp.id('SEUL')), 1, 'L3-A10 : dans la liste');
  -- L3-A20 : en mode relié, la création à la main est refusée sous chaque voie ; « créer ici » passe.
  select count(*) into v_nb from public.chantiers;
  foreach v in array array['ecran', 'assistant:claude', 'assistant', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v);
    perform pg_temp.egal(pg_temp.detail_de('select public.creer_chantier(''Main'', null, null, null, null, null, null, null, ''alice@exemple.test'')'), 'chantier_mode_relie', 'L3-A20 : ' || v);
    perform pg_temp.egal(pg_temp.detail_de('insert into public.chantiers (nom, code) values (''Main'', ''CH-MAIN'')'), 'chantier_mode_relie', 'L3-A20 : ajout direct ' || v);
  end loop;
  reset role;
  set role robot_reflets;
  perform pg_temp.devant('espace-a', 'n8n', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de('select public.creer_chantier(''Main'', null, null, null, null, null, null, null, ''alice@exemple.test'')'), 'chantier_mode_relie', 'L3-A20 : n8n');
  reset role;
  perform pg_temp.voie_personne();
  perform pg_temp.egal((select count(*)::int from public.chantiers), v_nb, 'L3-A20 : rien de créé');
  v := public.relier_chantier_tiers('c3', 'creer', 'alice@exemple.test');
  insert into p207 values ('CREE3', v::uuid);
  perform pg_temp.egal((select c.code ~ '^CH' and c.statut::text = 'en_cours' from public.chantiers c where c.id = v::uuid), true, 'L3-A20 : créer ici en mode relié (statut inconnu)');
  -- L3-A22 : archive là-bas = termine et archive vrai ; inconnu garde notre statut.
  perform public.delier_chantier_tiers('c3', 'alice@exemple.test');
  perform public.relier_chantier_tiers('c2', pg_temp.id('DEUX')::text, 'alice@exemple.test');
  perform public.relier_chantier_tiers('c3', pg_temp.id('SEUL')::text, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta('DEUX'), '-|0.00|0.00|termine|true|relie', 'L3-A22 : archive');
  perform pg_temp.egal((select statut_fr from public.v_rentabilite_chantiers where chantier_id = pg_temp.id('DEUX')), 'Terminé', 'L3-A22 : statut_fr');
  perform pg_temp.egal(pg_temp.renta('SEUL'), '-|0.00|0.00|en_cours|false|relie', 'L3-A22 : inconnu garde notre statut');
  perform pg_temp.egal((select v2.vendu_origine || '|' || (v2.vendu_ht is null) from public.v_chantiers_vendu v2 where v2.chantier_id = pg_temp.id('DEUX')), 'tiers|true', 'vendu 0 là-bas : vide');
  -- L3-A9 : autonome à partir de d + 1, puis relié de nouveau à partir de d + 3 : un jour n'a jamais deux origines, rien n'est perdu (R14).
  perform public.regler_mode_rentabilite('autonome', d + 1, 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_mode_au(d) || '|' || public.rentabilite_mode_au(d + 1), 'relie|autonome', 'L3-A9 : le mode de chaque jour');
  perform pg_temp.egal(pg_temp.renta('UN'), '1000.00|0.00|0.00|en_cours|false|autonome', 'L3-A9 : autonome : le vendu saisi revient');
  perform pg_temp.egal(pg_temp.detail_de('select public.creer_chantier(''Main'', null, null, null, null, null, null, null, ''alice@exemple.test'')'), 'aucun refus', 'L3-A20 : autonome : comme avant');
  perform public.regler_mode_rentabilite('relie', d + 3, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from (select 1 from public.v_heures group by jour, chantier_id, personne_ref having count(distinct origine) > 1 or count(*) > 1) x), 0, 'L3-A9 : jamais deux origines');
  perform pg_temp.egal((select string_agg(distinct (h.jour - d)::text, ',') from public.v_heures h), '0', 'L3-A9 : les jours du premier « relié » restent');
  perform public.regler_mode_rentabilite('relie', d, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta('UN'), '6000.00|150.00|13.00|en_cours|false|relie', 'L3-A9 : rien n''est perdu');
  -- Délié : les heures quittent le chantier, rien n'est effacé.
  perform public.delier_chantier_tiers('c1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta('UN'), '-|0.00|0.00|en_cours|false|relie', 'délié');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_taches_tiers where chantier_id = pg_temp.id('UN')), 1, 'les tâches présentes du chantier');
  reset role;
end $$;

-- ------------------------------------------------------------------ L3-A12, L3-A13, L3-A14 : l'historique et l'état
do $$
declare v_lot uuid; v_autre uuid; v_cle text;
begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := pg_temp.lot('E1');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_commencer_echange(''essai'', ''mise_a_jour'', ''personne'', ''alice@exemple.test'')'), 'copie_en_cours', 'L3-A13 : une copie à la fois');
  v_autre := public.tiers_commencer_echange('essai', 'connexion', 'personne', 'alice@exemple.test');
  perform public.tiers_finir_echange(v_autre, 'echec', 'injoignable', '{}', '{"appels":[{"appel":"chantiers","code":503}]}');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_finir_echange(%L, ''reussi'')', v_autre)), 'echange_deja_fini', 'une seule fin');
  perform pg_temp.voie_personne();
  perform pg_temp.egal((select etat from public.v_tiers_connexion), 'en_panne', 'L3-A14 : le dernier échange a échoué');
  perform pg_temp.voie_robot('espace-a');
  foreach v_cle in array array['{"api_token":"x"}', '{"appels":[{"cle":"x"}]}', '{"a":{"b":{"Authorization":"x"}}}', '{"mot_de_passe":1}', '{"token":1}', '{"jeton":1}', '{"password":1}', '{"api_key":1}', '{"apikey":1}', '{"a":[{"secret":1}]}', '{"Key":1}', '{"bearer":1}', '[1]'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_finir_echange(%L, ''reussi'', null, ''{}'', %L)', v_lot, v_cle)), 'detail_secret', 'L3-A12 : ' || v_cle);
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.tiers_echanges (echange_id, moment, systeme, genre, lance_par, resultat, detail) values (%L, ''fin'', ''essai'', ''connexion'', ''nuit'', ''reussi'', %L)', v_lot, v_cle)),
                         'sqlstate:23514', 'L3-A12 : la contrainte : ' || v_cle);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_finir_echange(%L, ''echec'')', v_lot)), 'resultat_invalide', 'un échec a une raison');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.tiers_finir_echange(%L, ''reussi'', null, ''{"nom": 1}'')', v_lot)), 'nombres_invalides', 'nombres');
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{"nb_appels": 4, "nb_ignores": 1}', '{"notes":["1 ligne sans chantier ignorée"]}');
  perform pg_temp.voie_personne();
  perform pg_temp.egal((select etat || '|' || nb_ignores || '|' || (derniere_copie_le is not null) || '|' || (dernier_probleme_id is not null) || '|' || (dernier_jour_heures = date '2026-06-12')
                          from public.v_tiers_connexion), 'a_jour|1|true|true|true', 'L3-A14 : a_jour');
  reset role;
end $$;
-- L3-A12 : ni modification ni suppression, propriétaire compris.
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.detail_de('update public.tiers_echanges set resultat = ''reussi'''), 'ajout_seul', 'L3-A12 : update refusé');
select pg_temp.egal(pg_temp.detail_de('delete from public.tiers_echanges'), 'suppression_interdite', 'L3-A12 : delete refusé');
set role porte;
select pg_temp.egal(pg_temp.detail_de('update public.tiers_echanges set resultat = ''reussi'''), 'sqlstate:42501', 'L3-A12 : la porte non plus');
reset role;

-- L3-A13, L3-A14 et L3-A15 sur un espace neuf, avec des débuts datés du passé (posés par le propriétaire, drapeau compris).
create or replace function pg_temp.vieux(p_espace text, p_age interval, p_fin text default null) returns void language plpgsql as $$
declare v uuid := gen_random_uuid(); v_qui text := current_setting('app.utilisateur', true);
begin
  perform pg_temp.devant(p_espace, 'robot:tiers', 'robot:tiers');
  perform set_config('app.tiers_copie', '1', true);
  insert into public.tiers_echanges (id, echange_id, moment, quand, systeme, genre, lance_par, resultat) values (v, v, 'debut', now() - p_age, 'essai', 'copie_nuit', 'nuit', 'en_cours');
  if p_fin is not null then
    insert into public.tiers_echanges (echange_id, moment, quand, systeme, genre, lance_par, resultat) values (v, 'fin', now() - p_age, 'essai', 'copie_nuit', 'nuit', p_fin);
  end if;
end $$;
do $$
begin
  perform pg_temp.devant('espace-c', 'alice@exemple.test');
  perform pg_temp.egal((select etat from public.v_tiers_connexion), 'jamais', 'L3-A14 : jamais sans copie');
  perform pg_temp.egal((select count(*)::int from public.v_tiers_connexion), 1, 'une seule ligne');
  perform pg_temp.vieux('espace-c', interval '40 hours', 'reussi');
  perform pg_temp.egal((select etat from public.v_tiers_connexion), 'en_retard', 'L3-A14 : plus de 36 h');
  perform pg_temp.vieux('espace-d', interval '11 minutes');
  perform pg_temp.egal((select resultat || '|' || raison from public.v_tiers_echanges where espace_id = 'espace-d'), 'echec|interrompu', 'L3-A13 : sans fin après 10 minutes : interrompu');
  perform pg_temp.egal((select etat from public.v_tiers_connexion), 'en_panne', 'L3-A14 : interrompu = en panne');
  perform pg_temp.vieux('espace-e', interval '9 minutes');
  perform pg_temp.egal((select resultat from public.v_tiers_echanges where espace_id = 'espace-e'), 'en_cours', 'en cours');
  perform pg_temp.voie_robot('espace-e');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_commencer_echange(''essai'', ''copie_nuit'', ''nuit'')'), 'copie_en_cours', 'L3-A13 : moins de 10 minutes : refus');
  perform pg_temp.voie_robot('espace-d');
  perform pg_temp.egal(pg_temp.detail_de('select public.tiers_commencer_echange(''essai'', ''copie_nuit'', ''nuit'')'), 'aucun refus', 'L3-A13 : après 10 minutes : la suivante passe');
  reset role;
end $$;

-- Les clés métier (020) : chaque table neuve a sa raison écrite.
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select coalesce(string_agg(table_nom || ' : ' || probleme, ', '), '') from public.controle_cles_metier()), '', 'aucune clé métier en attente');

-- ------------------------------------------------------------------ L3-A15 : un second espace ne voit rien
set role porte;
do $$
declare v_t text; v_n bigint;
begin
  perform pg_temp.devant('espace-b', 'alice@exemple.test');
  foreach v_t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'chantiers_correspondances',
                             'v_chantiers_tiers', 'v_taches_tiers', 'v_heures', 'v_rentabilite_heures', 'v_tiers_echanges'] loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    perform pg_temp.egal(v_n, 0::bigint, 'L3-A15 : ' || v_t);
  end loop;
  perform pg_temp.egal((select etat || '|' || (dernier_jour_heures is null) from public.v_tiers_connexion), 'jamais|true', 'L3-A15 : état');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_chantier_tiers(''c1'', ''creer'', ''alice@exemple.test'')'), 'chantier_tiers_introuvable', 'L3-A15 : pas de lien à travers les espaces');
end $$;
reset role;

-- ------------------------------------------------------------------ Les heures, les coûts et les noms ne sortent pas : ni par le journal, ni par une lecture de n8n
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.journal_modifications
                      where table_nom in ('chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges')), 0, 'aucune ligne de la copie au journal');
select pg_temp.egal((select count(*) > 0 from public.journal_modifications where table_nom = 'chantiers_correspondances'), true, 'les liens restent journalisés');
grant select on public.heures_tiers, public.heures_tiers_jours, public.ouvriers_tiers to robot_reflets, indicateurs;   -- comme un rejeu de 007 ; retiré juste après
do $$
declare v_role text; v_t text; v_n bigint;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.devant('espace-a', 'n8n', 'n8n');
    foreach v_t in array array['heures_tiers', 'heures_tiers_jours', 'ouvriers_tiers'] loop
      execute format('select count(*) from public.%I', v_t) into v_n;
      perform pg_temp.egal(v_n, 0::bigint, v_role || ' ne voit aucune ligne de ' || v_t);
    end loop;
    reset role;
  end loop;
end $$;
revoke select on public.heures_tiers, public.heures_tiers_jours, public.ouvriers_tiers from robot_reflets, indicateurs;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*) > 0 from public.heures_tiers) and (select count(*) > 0 from public.ouvriers_tiers), true, 'porte les lit');
reset role;

-- ------------------------------------------------------------------ L3-A16, L3-A21 : rejeux : la même base
create or replace function pg_temp.schema_207() returns text language sql as $$
  select string_agg(x, E'\n' order by x) from (
    select format('rel|%s|%s|%s', c.relname, c.relkind, case when c.relkind = 'v' then md5(pg_get_viewdef(c.oid)) end) as x from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'i')
    union all select format('col|%s|%s|%s|%s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull) from pg_attribute a join pg_class c on c.oid = a.attrelid
     where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
    union all select format('con|%s|%s|%s|%s', c.relname, k.conname, pg_get_constraintdef(k.oid), k.convalidated) from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace
    union all select format('dec|%s|%s', c.relname, pg_get_triggerdef(g.oid)) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal
    union all select format('rls|%s|%s|%s|%s', c.relname, p.polname, p.polpermissive, pg_get_expr(p.polqual, p.polrelid)) from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace
    union all select format('fn|%s|%s', p.oid::regprocedure, md5(p.prosrc)) from pg_proc p where p.pronamespace = 'public'::regnamespace
    union all select format('droit|%s|%s|%s', c.relname, r.r, p.p) from pg_class c cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(p) where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege(r.r, c.oid, p.p)
    union all select format('droitcol|%s|%s|%s|%s', c.relname, a.attname, x.grantee::regrole, x.privilege_type) from pg_attribute a join pg_class c on c.oid = a.attrelid, lateral aclexplode(a.attacl) x
     where c.relnamespace = 'public'::regnamespace and a.attacl is not null
    union all select format('droitfn|%s|%s', p.oid::regprocedure, r.r) from pg_proc p cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
     where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.r, p.oid, 'execute')) s
$$;
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
create temp table schema_avant as select pg_temp.schema_207() as s;
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_207() = (select s from schema_avant), true, 'L3-A16 : rejouer 207 deux fois : même base');
\ir ../migrations/187_rentabilite_socle.sql
-- 187 rejouée SEULE (207 oubliée) : n8n crée encore un chantier.
set role robot_reflets;
select pg_temp.devant('espace-b', 'n8n', 'n8n');
select pg_temp.egal(pg_temp.detail_de('select public.creer_chantier(''Après 187 seule'', null, null, null, null, null, null, null, ''alice@exemple.test'')'), 'aucun refus', '187 rejouée seule : n8n crée encore un chantier');
reset role;
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_207() = (select s from schema_avant), true, 'L3-A16 : 187 puis 207 : même base');
\ir ../scripts/207-revenir.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_207() = (select s from schema_avant), true, 'L3-A16 : 207-revenir puis 207 : même base');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.droits_tiers(), (select attendu from droits_207), 'L3-A21 : après un rejeu de 007');
select pg_temp.egal(has_table_privilege('robot_reflets', 'public.chantiers_tiers', 'select, insert') or has_table_privilege('indicateurs', 'public.tiers_echanges', 'select')
  or has_table_privilege('robot_reflets', 'public.v_heures', 'select') or has_function_privilege('robot_reflets', 'public.relier_chantier_tiers(text, text, text, uuid)', 'execute'), false, 'L3-A21 : après un rejeu de 007 : n8n n''a rien');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*) > 0 from public.chantiers_tiers) and (select count(*) > 0 from public.tiers_echanges) and (select count(*) > 0 from public.chantiers_correspondances), true,
                    'les lignes restent après les retours arrière et les rejeux');
-- Retour arrière de 187 : il joue celui de 207 d'abord ; n8n et l'écran créent de nouveau des chantiers. Puis réinstallation.
\ir ../scripts/187-revenir.sql
select pg_temp.egal(to_regclass('public.v_heures') is null and to_regprocedure('public.rentabilite_mode_au(date)') is null, true, '187-revenir a joué 207-revenir');
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\echo 207 : L3-A1 à L3-A23 : vert
