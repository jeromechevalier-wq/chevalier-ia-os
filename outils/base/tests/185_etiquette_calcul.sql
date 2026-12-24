-- 185 : LA TROISIÈME ÉTIQUETTE « calcul » DU REGISTRE. Critères CA-1 à CA-5. Les contrôles de TOUTES les tables sont dans 01_structure.sql. Données INVENTÉES.
\ir aides.inc
set lock_timeout = '20s';
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7850001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7850002');
reset role;
select public.preparer_espaces();
create or replace function pg_temp.etiquettes(p_espace text) returns text language plpgsql as $$
declare v_avant text := coalesce(current_setting('app.espace_id', true), ''); v text;
begin
  perform set_config('app.espace_id', p_espace, false);
  select string_agg(nom_table, ',' order by nom_table) into v from public.registre_tables where espace_id = p_espace and nature = 'calcul' and archive_le is null;
  perform set_config('app.espace_id', v_avant, false);
  return coalesce(v, '');
end $$;
-- Les droits de tous les rôles sur toutes les tables, en une empreinte.
create or replace function pg_temp.droits_185() returns text language sql as $$
  select md5(string_agg(c.relname || coalesce(c.relacl::text, ''), '|' order by c.relname)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
$$;
create temp table avant_185 as select pg_temp.droits_185() as droits;

-- CA-1 : les quatre tables, au modèle et dans chaque espace ; les cas douteux restent « source ».
do $$
declare e text; v constant text := 'affectations_reparties,carnets_hausses,carnets_hausses_lignes,factures_controles';
begin
  foreach e in array array[public.espace_modele(), 'espace-a', 'espace-b'] loop
    perform pg_temp.egal(pg_temp.etiquettes(e), v, 'CA-1 : les calculs de ' || e);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() where nom_table in ('lignes_facture_corrigees', 'factures_reperes', 'previsionnel_reperes') and nature = 'source'), 3, 'CA-1 : cas douteux inchangés');
end $$;

-- CA-2 : un « calcul » dit d'où il vient, et ne se fait pas passer pour un reflet ; une étiquette inconnue est refusée.
select public.structure_debut();
do $$
declare v_n text;
begin
  foreach v_n in array array[
    'set calcule_depuis = null where nom_table = ''factures_controles''', 'set calcule_depuis = ''{}'' where nom_table = ''factures_controles''',
    'set calcule_depuis = array[null]::text[] where nom_table = ''factures_controles''', 'set robot = ''n8n'' where nom_table = ''factures_controles''',
    'set nature = ''miroir'' where nom_table = ''chantiers'''] loop
    begin
      execute 'update public.registre_tables ' || v_n;
      raise exception 'CA-2 : accepté à tort : %', v_n using errcode = 'P0002';
    exception when check_violation then null;
    end;
  end loop;
end $$;
select public.structure_fin();

-- CA-3 : personne n'écrit un calcul à la main (le cadenas répond avant tout le reste), ni la porte, ni le propriétaire.
create or replace function pg_temp.essai_185() returns void language plpgsql as $$
begin
  perform pg_temp.doit_echouer('insert into public.affectations_reparties (rangee, ou) values (''ligne'', ''stock'')', 'repartition_hors_fonction');
  perform pg_temp.doit_echouer('insert into public.carnets_hausses (sorte, etat) values (''annuel'', ''calcule'')', 'carnet_hors_fonction');
  perform pg_temp.doit_echouer('insert into public.carnets_hausses_lignes (quantite) values (1)', 'carnet_hors_fonction');
  perform pg_temp.doit_echouer('insert into public.factures_controles (cle) values (''n:essai'')', 'controles_par_fonction');
end $$;
grant execute on function pg_temp.essai_185() to porte;
select pg_temp.entrer('espace-a', 'alice-185@exemple.test');
select pg_temp.essai_185();
set role porte;
select pg_temp.essai_185();
reset role;

-- CA-4 : retour arrière, deux fois : plus de « calcul », plus de colonne, les contraintes de 001 ; puis 185 de nouveau.
\ir ../scripts/185-revenir.sql
\ir ../scripts/185-revenir.sql
do $$
begin
  perform pg_temp.egal(pg_temp.etiquettes('espace-a') || pg_temp.etiquettes(public.espace_modele()), '', 'CA-4 : plus de calcul');
  perform pg_temp.egal((select count(*)::int from pg_attribute where attrelid = 'public.registre_tables'::regclass and attname = 'calcule_depuis' and not attisdropped), 0, 'CA-4 : colonne retirée');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.registre_tables'::regclass and pg_get_constraintdef(oid) ~ 'calcul'), 0, 'CA-4 : contraintes de 001');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() where objet = 'registre_tables' and champ = 'calcule_depuis' and archive_le is null), 0, 'CA-4 : mode d''emploi archivé');
end $$;
\ir ../migrations/185_etiquette_calcul.sql

-- CA-5 : un rejeu de 108 et de 138 remet « source » sans erreur ; 185 rejouée remet « calcul » partout. Aucun droit n'a changé en chemin.
\ir ../migrations/108_repartition_rangee.sql
\ir ../migrations/138_factures_controles.sql
\ir ../migrations/185_etiquette_calcul.sql
do $$
begin
  perform pg_temp.egal(pg_temp.etiquettes('espace-b'), 'affectations_reparties,carnets_hausses,carnets_hausses_lignes,factures_controles', 'CA-5 : étiquettes revenues');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() where objet = 'registre_tables' and champ = 'calcule_depuis' and archive_le is null and modifiable = 'non'), 1, 'CA-5 : mode d''emploi de la colonne');
end $$;
select pg_temp.egal(pg_temp.droits_185(), droits, 'CA-5 : aucun droit changé') from avant_185;
