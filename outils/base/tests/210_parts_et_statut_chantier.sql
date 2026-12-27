-- 210 : LES PARTS DE FACTURES D'UN CHANTIER (la part et le total) ET LE STATUT EN VIGUEUR (celui du logiciel de chantier en mode relié). Critères A-1 à A-8, A-10 à A-13, A-16.
-- Données INVENTÉES seulement, montants à partir de 100 €. Aides des factures : celles du test 187.
\ir aides.inc
reset role;
\ir interrupteur-eteint.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p210 (nom text primary key, id uuid);
grant select, insert, update on p210 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p210 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p210 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- La voie d'une personne (écran) et celle de n8n.
create or replace function pg_temp.voie(p_role text, p_espace text default 'espace-a') returns void language plpgsql as $$
begin
  execute format('set role %I', p_role);
  if p_role = 'porte' then perform pg_temp.devant(p_espace, 'alice@exemple.test', 'ecran'); else perform pg_temp.devant(p_espace, 'n8n', 'n8n'); end if;
end $$;
create or replace function pg_temp.changer(p_ch text, p_champs text) returns text language sql as $$
  select pg_temp.detail_de(format('select public.modifier_chantier(%L, %L::jsonb, ''alice@exemple.test'')', pg_temp.id(p_ch), p_champs))
$$;
create or replace function pg_temp.statut(p_ch text) returns text language sql as $$
  select s.statut || '|' || s.statut_fr || '|' || s.vient_de || '|' || s.archive_la_bas from public.v_chantiers_statut s where s.chantier_id = pg_temp.id(p_ch)
$$;
-- A-13 : le même statut que la vue de rentabilité, pour chaque chantier de l'espace courant.
create or replace function pg_temp.a13(p_quoi text) returns void language plpgsql as $$
begin
  perform pg_temp.egal((select count(*) from public.v_chantiers_statut s), (select count(*) from public.chantiers), p_quoi || ' : une rangée par chantier');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_statut s join public.v_rentabilite_chantiers r using (chantier_id)
                         where (s.statut, s.statut_fr) is distinct from (r.statut, r.statut_fr)), 0, 'A-13 ' || p_quoi);
  perform pg_temp.egal((select count(*) from public.v_chantiers_statut s join public.v_rentabilite_chantiers r using (chantier_id)), (select count(*) from public.chantiers), 'A-13 ' || p_quoi || ' : toutes comparées');
end $$;
-- A-5 : les dix premières colonnes, rangée par rangée et dans le même ordre, sont celles de rentabilite_factures_chantier.
create or replace function pg_temp.a5() returns void language plpgsql as $$
declare c record;
begin
  for c in select id, nom from public.chantiers loop
    perform pg_temp.egal(
      (select coalesce(string_agg((to_jsonb(p) - 'montant_facture_ht' - 'partagee')::text, E'\n' order by p.ordinality), '') from public.rentabilite_parts_chantier(c.id) with ordinality p),
      (select coalesce(string_agg(to_jsonb(p)::text, E'\n' order by p.ordinality), '') from public.rentabilite_factures_chantier(c.id) with ordinality p),
      'A-5 : ' || c.nom);
  end loop;
end $$;
create or replace function pg_temp.parts(p_ch text) returns text language sql as $$
  select string_agg(concat_ws('|', p.numero, coalesce(p.montant_ht::numeric(12,2)::text, '-'), coalesce(p.montant_facture_ht::numeric(12,2)::text, '-'), p.partagee, p.compte), ' ' order by p.numero)
    from public.rentabilite_parts_chantier(pg_temp.id(p_ch)) p
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
select pg_temp.voie('porte');
do $$
declare x record; c text; v_s text := pg_temp.siren('7100031');
begin
  -- Cas vides.
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_statut), 0, 'cas vide : un espace sans chantier');
  select y.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test') y;
  perform pg_temp.garder('AG', x.agence_id);
  foreach c in array array['A', 'B', 'ARCHIVE', 'INCONNU', 'SEUL', 'DELIE', 'RETIRE', 'SUSPENDU', 'VIDE'] loop
    perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c, null, 'Client ' || c, 'Adresse', 5000, 'en_cours', null, null, 'alice@exemple.test'));
  end loop;
  perform public.modifier_chantier(pg_temp.id('SUSPENDU'), '{"statut": "suspendu"}'::jsonb, 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ A-1 à A-4 : la part et le total
do $$
declare v uuid;
begin
  -- 32 sacs à 100 € : 11 sur A (1 100 €), 21 sur B (2 100 €).
  v := pg_temp.fa('F-1-PARTAGE', jsonb_build_array(pg_temp.lg('Ciment', 32, 3200)), 3200);
  perform pg_temp.aff(v, 'ou', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 11), pg_temp.part('chantier', pg_temp.id('B'), 21)));
  perform pg_temp.accepter(v, pg_temp.id('A'));
  perform pg_temp.accepter(pg_temp.fa('F-2-ENTIERE', jsonb_build_array(pg_temp.lg('Sable', 1, 400)), 400), pg_temp.id('A'));
  v := pg_temp.fa('F-3-AVOIR', jsonb_build_array(pg_temp.lg('Ciment', 10, 500)), 500, 'avoir');
  perform pg_temp.aff(v, 'ou', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 4), pg_temp.part('chantier', pg_temp.id('B'), 6)));
  perform pg_temp.accepter(v, pg_temp.id('A'));
  v := pg_temp.fa('F-4-SANS-TOTAL', jsonb_build_array(pg_temp.lg('Gravier', 1, 100)), null);
  perform pg_temp.aff(v, 'ou', null, 'chantier', pg_temp.id('A'));
  perform pg_temp.egal(pg_temp.parts('A'), 'F-1-PARTAGE|1100.00|3200.00|t|t F-2-ENTIERE|400.00|400.00|f|t F-3-AVOIR|-200.00|-500.00|t|t F-4-SANS-TOTAL|-|-|f|f', 'A-1 à A-4 : chantier A');
  perform pg_temp.egal(pg_temp.parts('B'), 'F-1-PARTAGE|2100.00|3200.00|t|t F-3-AVOIR|-300.00|-500.00|t|t', 'A-1, A-3 : chantier B');
  -- Cas vide et cas d'erreur : aucune rangée, pas d'erreur.
  perform pg_temp.egal((select count(*)::int from public.rentabilite_parts_chantier(pg_temp.id('VIDE'))), 0, 'chantier sans facture');
  perform pg_temp.egal((select count(*)::int from public.rentabilite_parts_chantier(gen_random_uuid())), 0, 'identifiant inconnu');
  perform pg_temp.a5();
  -- A-6 : les parts qui comptent = les Achats de la rentabilité = ceux de l'écran Chantiers.
  perform pg_temp.egal((select sum(p.montant_ht) from public.rentabilite_parts_chantier(pg_temp.id('A')) p where p.compte), 1300.00, 'A-6 : somme des parts');
  perform pg_temp.egal((select r.achats_ht from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id('A')), 1300.00, 'A-6 : rentabilité');
  perform pg_temp.egal((select t.accepte_ht from public.v_td_chantiers t where t.chantier_id = pg_temp.id('A')), 1300.00, 'A-6 : écran Chantiers');
end $$;
-- A-9 (côté base) : un autre espace ne voit rien.
create temp table ch_a as select pg_temp.id('A') as id;
grant select on ch_a to public;
select pg_temp.devant('espace-b', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from ch_a, public.rentabilite_parts_chantier(ch_a.id)), 0, 'A-9 : autre espace, parts');
select pg_temp.egal((select count(*)::int from public.v_chantiers_statut), 0, 'A-9 : autre espace, statuts');
reset role;

-- ------------------------------------------------------------------ A-7 : les droits
create or replace function pg_temp.a7(p_quoi text) returns void language plpgsql as $$
declare r text;
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.rentabilite_parts_chantier(uuid)', 'execute') and has_table_privilege('porte', 'public.v_chantiers_statut', 'select'), true, p_quoi || ' : porte');
  foreach r in array array['public', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.rentabilite_parts_chantier(uuid)', 'execute') or has_function_privilege(r, 'public.chantier_statut_relie_refus()', 'execute')
      or has_table_privilege(r, 'public.v_chantiers_statut', 'select'), false, p_quoi || ' : ' || r || ' : rien');
  end loop;
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.chantiers_tiers', 'select') or has_table_privilege('robot_reflets', 'public.chantiers_correspondances', 'select')
    or has_column_privilege('robot_reflets', 'public.chantiers_tiers', 'client', 'select') or has_column_privilege('robot_reflets', 'public.chantiers_tiers', 'vendu_ht', 'select')
    or has_column_privilege('robot_reflets', 'public.chantiers_correspondances', 'qui', 'select'), false, p_quoi || ' : n8n n''a que ses colonnes');
  perform pg_temp.egal(has_column_privilege('robot_reflets', 'public.chantiers_tiers', 'statut', 'select') and has_column_privilege('robot_reflets', 'public.chantiers_correspondances', 'chantier_id', 'select'),
                       true, p_quoi || ' : colonnes de n8n');
end $$;
select pg_temp.a7('A-7');

-- ------------------------------------------------------------------ A-10 : mode autonome
select pg_temp.voie('porte');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_statut where vient_de <> 'ici' or archive_la_bas), 0, 'A-10 : tout vient d''ici');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_statut s join public.chantiers c on c.id = s.chantier_id where s.statut <> c.statut::text), 0, 'A-10 : notre statut');
  perform pg_temp.egal((select count(distinct chantier_id) from public.v_chantiers_statut), (select count(*) from public.v_chantiers_statut), 'A-10 : une seule rangée par chantier');
  perform pg_temp.a13('mode autonome');
  perform pg_temp.egal(pg_temp.changer('A', '{"statut": "termine"}'), 'ok', 'A-12 : mode autonome : le statut se change');
  perform pg_temp.egal(pg_temp.changer('A', '{"statut": "en_cours"}'), 'ok', 'A-12 : et revient');
end $$;
reset role;

-- ------------------------------------------------------------------ Le mode relié : la copie, puis les liens
set role robot_tiers;
select pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
do $$
declare v_lot uuid;
begin
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"a","statut":"termine"},{"ref":"b","statut":"en_preparation"},{"ref":"ar","statut":"archive"},{"ref":"in","statut":"inconnu"},{"ref":"de","statut":"termine"},{"ref":"re","statut":"termine"}]'::jsonb, true);
  perform public.tiers_finir_echange(v_lot, 'reussi');
  -- Une deuxième copie complète sans « re » : retiré là-bas.
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"a","statut":"termine"},{"ref":"b","statut":"en_preparation"},{"ref":"ar","statut":"archive"},{"ref":"in","statut":"inconnu"},{"ref":"de","statut":"termine"}]'::jsonb, false);
  perform public.tiers_finir_echange(v_lot, 'reussi');
end $$;
reset role;
select pg_temp.voie('porte');
do $$
declare x record;
begin
  for x in select * from (values ('a', 'A'), ('b', 'B'), ('ar', 'ARCHIVE'), ('in', 'INCONNU'), ('de', 'DELIE'), ('re', 'RETIRE')) v(ref, ch) loop
    perform public.relier_chantier_tiers(x.ref, pg_temp.id(x.ch)::text, 'alice@exemple.test');
  end loop;
  perform public.delier_chantier_tiers('de', 'alice@exemple.test');
end $$;
reset role;
set role robot_tiers;
select pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
do $$
declare v_lot uuid;
begin
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"a","statut":"termine"},{"ref":"b","statut":"en_preparation"},{"ref":"ar","statut":"archive"},{"ref":"in","statut":"inconnu"},{"ref":"de","statut":"termine"}]'::jsonb, true);
  perform public.tiers_finir_echange(v_lot, 'reussi');
end $$;
reset role;
select pg_temp.voie('porte');
select public.regler_mode_rentabilite('relie', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
reset role;
create temp table chantiers_avant as select string_agg(c::text, E'\n' order by c.id) as e from public.chantiers c;
grant select on chantiers_avant to public;
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal((select string_agg(c::text, E'\n' order by c.id) from public.chantiers c), (select e from chantiers_avant), 'A-12 : la migration ne modifie aucune ligne de chantiers');

-- ------------------------------------------------------------------ A-11, A-13 : le statut en vigueur
select pg_temp.voie('porte');
do $$
begin
  perform pg_temp.egal(pg_temp.statut('A'), 'termine|Terminé|logiciel|false', 'A-11 : « en cours » ici, « terminé » là-bas');
  perform pg_temp.egal(pg_temp.statut('B'), 'en_preparation|En préparation|logiciel|false', 'A-11 : en préparation là-bas');
  perform pg_temp.egal(pg_temp.statut('ARCHIVE'), 'termine|Terminé|logiciel|true', 'A-11 : archivé là-bas');
  perform pg_temp.egal((select archive from public.chantiers where id = pg_temp.id('ARCHIVE')), false, 'A-11 : notre archive ne change pas');
  perform pg_temp.egal(pg_temp.statut('INCONNU'), 'en_cours|En cours|ici|false', 'A-11 : inconnu là-bas');
  perform pg_temp.egal(pg_temp.statut('SEUL'), 'en_cours|En cours|ici|false', 'A-11 : non relié');
  perform pg_temp.egal(pg_temp.statut('DELIE'), 'en_cours|En cours|ici|false', 'A-11 : délié');
  perform pg_temp.egal(pg_temp.statut('RETIRE'), 'termine|Terminé|logiciel|false', 'A-11 : retiré là-bas : le dernier statut reçu');
  perform pg_temp.egal(pg_temp.statut('SUSPENDU'), 'suspendu|Suspendu|ici|false', 'A-11 : suspendu ici');
  perform pg_temp.a13('mode relié');
end $$;
reset role;

-- ------------------------------------------------------------------ A-12, A-16 : le refus, et jamais de blocage, sous porte et sous n8n
do $$
declare v_role text; v_ch text; v_champs text; v_code text;
begin
  foreach v_role in array array['porte', 'robot_reflets'] loop
    perform pg_temp.voie(v_role);
    foreach v_ch in array array['A', 'B', 'ARCHIVE', 'RETIRE'] loop
      perform pg_temp.egal(pg_temp.changer(v_ch, '{"statut": "suspendu"}'), 'chantier_statut_relie', 'A-12 : ' || v_role || ' : ' || v_ch);
      perform pg_temp.egal(pg_temp.detail_de(format('update public.chantiers set statut = ''suspendu'' where id = %L', pg_temp.id(v_ch))), 'chantier_statut_relie', 'A-12 : update direct ' || v_role || ' : ' || v_ch);
    end loop;
    -- Le même statut que le nôtre, renvoyé par un écran qui envoie tous les champs : accepté.
    perform pg_temp.egal(pg_temp.changer('A', '{"statut": "en_cours", "nom": "Chantier A"}'), 'ok', 'A-12 : même statut : ' || v_role);
    foreach v_champs in array array['{"nom": "Chantier A bis"}', '{"client": "Client Z"}', '{"adresse": "Autre adresse"}', '{"budget_ht": 6000}', '{"date_debut": "2026-01-05"}',
                                    '{"date_fin_prevue": "2026-06-30"}', '{"date_fin_reelle": null}', '{"archive": true}', '{"archive": false}'] loop
      -- 223 (miroir) : client et dates d'un chantier relié et copié ne se changent plus ici, même vides là-bas ; l'adresse, jamais lue ici, reste la nôtre.
      perform pg_temp.egal(pg_temp.changer('A', v_champs), case when v_champs::jsonb ?| array['client', 'date_debut', 'date_fin_prevue'] then 'chantier_infos_relie' else 'ok' end,
                           'A-16 : ' || v_role || ' : ' || v_champs);
    end loop;
    -- Le code est figé par 025 : son refus reste le sien, pas celui de 210.
    select code into v_code from public.chantiers where id = pg_temp.id('A');
    perform pg_temp.egal(pg_temp.detail_de(format('update public.chantiers set code = %L where id = %L', v_code, pg_temp.id('A'))), 'ok', 'A-16 : le même code : ' || v_role);
    foreach v_ch in array array['SEUL', 'INCONNU', 'DELIE'] loop
      perform pg_temp.egal(pg_temp.changer(v_ch, '{"statut": "termine"}'), 'ok', 'A-12 : modifiable : ' || v_role || ' : ' || v_ch);
      perform pg_temp.egal(pg_temp.changer(v_ch, '{"statut": "en_cours"}'), 'ok', 'A-12 : et revient : ' || v_role || ' : ' || v_ch);
    end loop;
    reset role;
  end loop;
end $$;
-- A-16 : « Créer ici » passe en mode relié.
set role robot_tiers;
select pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
do $$
declare v_lot uuid;
begin
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"neuf","nom":"Là-bas neuf","statut":"en_cours"}]'::jsonb, false);
  perform public.tiers_finir_echange(v_lot, 'reussi');
end $$;
reset role;
select pg_temp.voie('porte');
select pg_temp.garder('NEUF', public.relier_chantier_tiers('neuf', 'creer', 'alice@exemple.test')::uuid);
select pg_temp.egal(pg_temp.statut('NEUF'), 'en_cours|En cours|logiciel|false', 'A-16 : créé ici');
reset role;
-- A-16 : un rôle sans le droit de lire la copie : aucune erreur technique, la modification passe.
revoke select (espace_id, ordre, chantier_ref, chantier_id, geste) on public.chantiers_correspondances from robot_reflets;
select pg_temp.voie('robot_reflets');
select pg_temp.egal(pg_temp.changer('B', '{"statut": "termine"}'), 'ok', 'A-16 : sans droit : laisse passer');
select pg_temp.egal(pg_temp.changer('B', '{"statut": "en_cours"}'), 'ok', 'A-16 : et revient');
reset role;
-- A-16 : une migration change le statut sans refus.
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.detail_de(format('update public.chantiers set statut = ''termine'' where id = %L', pg_temp.id('B'))), 'ok', 'A-16 : migration');
select pg_temp.egal(pg_temp.detail_de(format('update public.chantiers set statut = ''en_cours'' where id = %L', pg_temp.id('B'))), 'ok', 'A-16 : migration, retour');

-- ------------------------------------------------------------------ A-8 : rejeux et retours arrière
create or replace function pg_temp.schema_210() returns text language sql as $$
  select string_agg(x, E'\n' order by x) from (
    select format('rel|%s|%s', c.relname, md5(pg_get_viewdef(c.oid))) as x from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = 'v_chantiers_statut'
    union all select format('fn|%s|%s|%s', p.proname, md5(p.prosrc), p.proacl) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('rentabilite_parts_chantier', 'chantier_statut_relie_refus')
    union all select format('dec|%s', pg_get_triggerdef(g.oid)) from pg_trigger g where g.tgname = 'ad_chantier_statut_relie'
    union all select format('droit|%s|%s', c.relname, c.relacl) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = 'v_chantiers_statut'
    union all select format('droitcol|%s|%s|%s', c.relname, a.attname, (select array_agg(x::text order by x::text) from unnest(a.attacl) x)) from pg_attribute a join pg_class c on c.oid = a.attrelid
     where c.relname in ('chantiers_tiers', 'chantiers_correspondances') and a.attacl is not null) s
$$;
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
create temp table schema_avant as select pg_temp.schema_210() as s;
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_210(), (select s from schema_avant), 'A-8 : 210 deux fois : même base');
-- 187 puis 207 rejouées après 210 ; AVANT le rejeu de 210, aucune panne : accepté, ou refusé avec la phrase.
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
do $$
declare v_role text; v text;
begin
  foreach v_role in array array['porte', 'robot_reflets'] loop
    perform pg_temp.voie(v_role);
    perform pg_temp.egal(pg_temp.changer('A', '{"nom": "Chantier A"}'), 'ok', 'A-8 : entre les rejeux : nom : ' || v_role);
    v := pg_temp.changer('B', '{"statut": "suspendu"}');
    perform pg_temp.egal(v in ('ok', 'chantier_statut_relie'), true, 'A-8 : entre les rejeux : statut : ' || v_role || ' : ' || v);
    reset role;
  end loop;
end $$;
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_210(), (select s from schema_avant), 'A-8 : 187, 207 puis 210 : même base');
select pg_temp.voie('robot_reflets');
select pg_temp.egal(pg_temp.changer('A', '{"statut": "suspendu"}'), 'chantier_statut_relie', 'A-8 : le refus est revenu (n8n)');
reset role;
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.a7('A-7 après un rejeu de 007');
\ir ../scripts/210-revenir.sql
\ir ../scripts/210-revenir.sql
select pg_temp.egal(pg_temp.schema_210() is null, true, 'A-8 : 210-revenir retire tout');
select pg_temp.voie('porte');
select pg_temp.egal(pg_temp.changer('A', '{"statut": "suspendu"}'), 'ok', 'A-8 : sans 210, le statut se change de nouveau');
reset role;
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../scripts/207-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_statut') is null and to_regclass('public.v_chantiers_liens') is null, true, 'A-8 : 207-revenir joue 210-revenir');
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../scripts/187-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_statut') is null and to_regprocedure('public.rentabilite_parts_chantier(uuid)') is null, true, 'A-8 : 187-revenir, par la chaîne');
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../scripts/103-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_statut') is null and to_regclass('public.v_td_factures_chantiers') is null, true, 'A-8 : 103-revenir, par la chaîne');
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/108_repartition_rangee.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/210_parts_et_statut_chantier.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\echo 210 : A-1 à A-8, A-10 à A-13, A-16 : vert
