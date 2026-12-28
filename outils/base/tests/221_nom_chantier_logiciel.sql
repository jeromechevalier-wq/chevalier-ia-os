-- 221 : LE NOM D'UN CHANTIER RELIÉ SUIT LE LOGICIEL DE CHANTIER. Critères 1 à 9 du brief. Données INVENTÉES seulement, montants à partir de 100 €. Aides : celles du test 219.
\ir aides.inc
reset role;
\ir interrupteur-eteint.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
create or replace function pg_temp.personne(p_espace text default 'espace-a') returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
-- La copie, par la voie du robot : un chantier de là-bas, avec ce nom.
create or replace function pg_temp.copie(p_nom text) returns void language plpgsql as $$
declare v_id uuid;
begin
  set role robot_tiers;
  perform pg_temp.entrer('espace-a', 'robot:tiers');
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform public.tiers_entrer_copie();
  v_id := public.tiers_commencer_echange('essai', 'verification', 'personne', 'alice@exemple.test');
  perform public.tiers_ranger_objets(v_id, 'chantiers', null, jsonb_build_array(jsonb_build_object('ref', 'ref-1', 'nom', p_nom, 'client', 'Client inventé', 'statut', 'en_cours', 'vendu_ht', 1500)), false);
  perform public.tiers_finir_echange(v_id, 'reussi');
  perform pg_temp.personne();
end $$;
create temp table g221 (nom text primary key, id uuid);
grant select, insert, update on g221 to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
create or replace function pg_temp.id() returns uuid language sql as $$ select id from g221 where nom = 'A' $$;
create or replace function pg_temp.montre() returns text language sql as $$
  select v.nom || '|' || c.nom from public.v_chantiers_en_vigueur v join public.chantiers c using (id) where c.id = pg_temp.id() $$;
grant execute on function pg_temp.id(), pg_temp.montre() to public;

do $$
declare v_code text;
begin
  perform pg_temp.personne();
  insert into g221 select 'A', public.creer_chantier('Atelier Sud', null, 'Client inventé', '1 rue des Exemples', 900, 'en_cours', null, null, 'alice@exemple.test');
  select code into v_code from public.chantiers where id = pg_temp.id();
  -- 4 : autonome ou non relié, notre nom, modifiable.
  perform public.modifier_chantier(pg_temp.id(), '{"nom":"Atelier Sud 1"}', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Atelier Sud 1|Atelier Sud 1', 'autonome : le nôtre');
  perform public.regler_mode_rentabilite('relie', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Atelier Sud 1|Atelier Sud 1', 'relié au logiciel, chantier non relié : le nôtre');
  -- 2 : lier montre leur nom tout de suite.
  perform pg_temp.copie('Maison des Pins');
  perform public.relier_chantier_tiers('ref-1', pg_temp.id()::text, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Maison des Pins|Atelier Sud 1', 'lié : leur nom, fiche non réécrite');
  -- 1 : renommé là-bas.
  perform pg_temp.copie('Maison des Chênes');
  perform pg_temp.egal(pg_temp.montre(), 'Maison des Chênes|Atelier Sud 1', 'renommé là-bas');
  perform pg_temp.egal((select to_jsonb(t)::text like '%Maison des Chênes%' from public.v_td_chantiers t where chantier_id = pg_temp.id()), true, 'tableau des chantiers');
  perform pg_temp.egal((select code from public.v_chantiers_en_vigueur where id = pg_temp.id()), v_code, 'numéro inchangé');
  -- 7 : le nom lu sur une facture reconnaît leur nom, plus l'ancien.
  perform pg_temp.egal((select chantier_id from public.proposition_chantier_lu('Maison des Chênes')), pg_temp.id(), 'nom lu sur facture : leur nom');
  perform pg_temp.egal((select raison from public.proposition_chantier_lu('Atelier Sud 1')), 'inconnu', 'nom lu sur facture : l''ancien');
  -- 3 : refus, sous la porte et sous n8n ; leur nom et les autres champs passent.
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"nom":"Autre"}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_nom_relie');
  perform pg_temp.doit_echouer(format('update public.chantiers set nom = ''Autre'' where id = %L', pg_temp.id()), 'chantier_nom_relie');
  update public.chantiers set budget_ht = 950 where id = pg_temp.id();
  set role robot_reflets;
  perform pg_temp.doit_echouer(format('update public.chantiers set nom = ''Autre'' where id = %L', pg_temp.id()), 'chantier_nom_relie');
  perform pg_temp.egal((select nom from public.v_chantiers_en_vigueur where id = pg_temp.id()), 'Maison des Chênes', 'n8n lit leur nom');
  -- 8 : les rôles qui lisaient une vue redéfinie la lisent encore ; un autre espace ne voit rien.
  set role indicateurs;
  perform pg_temp.egal((select count(*)::integer from public.v_td_chantiers where chantier_id = pg_temp.id()), 1, 'indicateurs');
  perform pg_temp.personne('espace-b');
  perform pg_temp.egal((select count(*)::integer from public.v_chantiers_nom_recu), 0, 'isolement');
  perform pg_temp.personne();
  -- 6 : nom vide là-bas : le nôtre, pas de refus.
  perform pg_temp.copie('  ');
  perform pg_temp.egal(pg_temp.montre(), 'Atelier Sud 1|Atelier Sud 1', 'nom vide');
  perform public.modifier_chantier(pg_temp.id(), '{"nom":"Atelier Sud 2"}', 'alice@exemple.test');
  perform pg_temp.copie('Maison des Saules');
  -- 5 : délier reprend le dernier nom.
  perform public.delier_chantier_tiers('ref-1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Maison des Saules|Maison des Saules', 'délié : repris');
  perform pg_temp.egal((select count(*) > 0 from public.journal_modifications where (avant::text like '%Atelier Sud 2%')), true, 'ancien nom journalisé');
  perform public.modifier_chantier(pg_temp.id(), '{"nom":"Après délier"}', 'alice@exemple.test');
  -- 5 : passer en autonome aussi.
  perform public.relier_chantier_tiers('ref-1', pg_temp.id()::text, 'alice@exemple.test');
  perform public.regler_mode_rentabilite('autonome', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Maison des Saules|Maison des Saules', 'autonome : repris');
  perform public.modifier_chantier(pg_temp.id(), '{"nom":"Après autonome"}', 'alice@exemple.test');
end $$;
reset role;
-- 7 : aucune vue ne lit le nom dans la table, hors la vue en vigueur.
create or replace function pg_temp.lectrices() returns text language sql as $$
  select coalesce(string_agg(distinct c.relname::text, ','), '') from pg_depend d join pg_rewrite w on w.oid = d.objid join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
   join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid and a.attname = 'nom'
   where d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.chantiers'::regclass and c.relname <> 'v_chantiers_en_vigueur' $$;
select pg_temp.egal(pg_temp.lectrices(), '', 'vues encore sur la table');
-- 9 : retour arrière, rejouable, puis réinstallation.
\ir ../scripts/221-revenir.sql
\ir ../scripts/221-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_en_vigueur') is null, true, 'retiré');
select pg_temp.egal(length(pg_temp.lectrices()) > 0, true, 'vues remises sur la table');
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.lectrices(), '', 'réinstallé');
