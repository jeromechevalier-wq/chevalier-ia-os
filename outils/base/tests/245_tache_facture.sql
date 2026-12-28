-- 245 : LA TÂCHE D'UNE FACTURE (troisième réponse, à côté du chantier et de la catégorie). Données INVENTÉES seulement, 100 € la ligne.
-- Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir interrupteur-eteint.inc
reset role;

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.voie_robot(p_espace text) returns void language plpgsql as $$
begin
  set role robot_tiers;
  perform pg_temp.devant(p_espace, 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
end $$;
create or replace function pg_temp.personne() returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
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
create temp table p245 (nom text primary key, id uuid);
grant select, insert, update on p245 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p245 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p245 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
-- Une facture « à valider » : trois lignes à 100 €, deux bons (BL-1 : lignes 1 et 2 ; BL-2 : ligne 3).
create or replace function pg_temp.fa(p_nom text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb;
begin
  select jsonb_agg(jsonb_build_object('designation', 'Article ' || i, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20) order by i) into v_l from generate_series(1, 3) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur essai', p_nom, '2026-12-10', 300, 0, 300, 'facture',
          jsonb_build_object('numero', p_nom, 'lignes_lues', '[100,100,100]'::jsonb,
            'bons', '[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":3,"derniere_ligne":3}]'::jsonb))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  perform pg_temp.garder(p_nom, v_f);
  return v_f;
end $$;
create or replace function pg_temp.lid(p_f text, p_pos int) returns uuid language sql as $$ select id from public.lignes_facture_detail where facture_id = pg_temp.id(p_f) and "position" = p_pos $$;
-- L'endroit : « F » (toute la facture), « B1 » (le bon BL-1), « L2 » (la ligne 2).
create or replace function pg_temp.niv(p_e text) returns text language sql as $$ select case left(p_e, 1) when 'F' then 'facture' when 'B' then 'bon' else 'ligne' end $$;
-- ou(facture, endroit, chantier | partage | comme) : le geste « Chantier », comme l'écran.
create or replace function pg_temp.ou(p_f text, p_e text, p_ch text) returns text language sql as $$
  select public.affecter_facture(pg_temp.id(p_f), 'ou', pg_temp.niv(p_e), case when left(p_e, 1) = 'B' then 'BL-' || substr(p_e, 2) end,
           case when left(p_e, 1) = 'L' then pg_temp.lid(p_f, substr(p_e, 2)::int) end, case when left(p_e, 1) = 'L' then substr(p_e, 2)::int end,
           case p_ch when 'partage' then 'partage' when 'comme' then 'comme_au_dessus' when 'aucun' then 'aucun' when 'stock' then 'stock' else 'chantier' end,
           case when p_ch in ('UN', 'DEUX', 'SEUL') then pg_temp.id(p_ch) end, null, null,
           (select a.ordre from public.affectations_achats a where a.facture_id = pg_temp.id(p_f) and a.question = 'ou' and a.niveau = pg_temp.niv(p_e)
               and a.bon_numero is not distinct from (case when left(p_e, 1) = 'B' then 'BL-' || substr(p_e, 2) end)
               and a.ligne_id is not distinct from (case when left(p_e, 1) = 'L' then pg_temp.lid(p_f, substr(p_e, 2)::int) end) order by a.ordre desc limit 1),
           (select i.chantier_id from public.factures_identite i where i.id = pg_temp.id(p_f)), 'alice@exemple.test') ->> 'resultat'
$$;
create or replace function pg_temp.ordre(p_f text, p_e text) returns bigint language sql as $$
  select v.ordre from public.v_affectation_taches v where v.facture_id = pg_temp.id(p_f) and v.niveau = pg_temp.niv(p_e)
     and v.bon_numero is not distinct from (case when left(p_e, 1) = 'B' then 'BL-' || substr(p_e, 2) end)
     and v.ligne_id is not distinct from (case when left(p_e, 1) = 'L' then pg_temp.lid(p_f, substr(p_e, 2)::int) end)
$$;
-- tache(facture, endroit, tâche | sans | comme | vide) : le geste « Tâche », comme l'écran.
create or replace function pg_temp.tache(p_f text, p_e text, p_t text, p_ordre bigint default null) returns text language sql as $$
  select public.affecter_tache(pg_temp.id(p_f), pg_temp.niv(p_e), case when left(p_e, 1) = 'B' then 'BL-' || substr(p_e, 2) end,
           case when left(p_e, 1) = 'L' then pg_temp.lid(p_f, substr(p_e, 2)::int) end, case when left(p_e, 1) = 'L' then substr(p_e, 2)::int end,
           case p_t when 'sans' then 'sans_tache' when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'tache' end,
           case when p_t not in ('sans', 'comme', 'vide') then p_t end, coalesce(p_ordre, pg_temp.ordre(p_f, p_e)), 'alice@exemple.test') ->> 'resultat'
$$;
-- vu : « réponse:référence:nom » de l'endroit ; « rien ».
create or replace function pg_temp.vu(p_f text, p_e text) returns text language sql as $$
  select coalesce((select concat_ws(':', v.reponse, v.tache_ref, v.tache_nom) from public.v_affectation_taches v where v.facture_id = pg_temp.id(p_f) and v.niveau = pg_temp.niv(p_e)
     and v.bon_numero is not distinct from (case when left(p_e, 1) = 'B' then 'BL-' || substr(p_e, 2) end)
     and v.ligne_id is not distinct from (case when left(p_e, 1) = 'L' then pg_temp.lid(p_f, substr(p_e, 2)::int) end)), 'rien')
$$;
create or replace function pg_temp.categories(p_f text) returns text language sql as $$
  select string_agg(coalesce(a.categorie, '-'), ',' order by a."position") from public.v_affectation_lignes a where a.facture_id = pg_temp.id(p_f)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

-- ------------------------------------------------------------------ Le décor : trois chantiers, une facture, le logiciel de chantier relié à UN et DEUX
select pg_temp.personne();
do $$ declare v_n text; begin
  foreach v_n in array array['UN', 'DEUX', 'SEUL'] loop
    perform pg_temp.garder(v_n, public.creer_chantier('Chantier ' || v_n, null, 'Client ' || v_n, null, null, null, null, null, 'alice@exemple.test'));
  end loop;
end $$;
select pg_temp.fa('F1');
select pg_temp.personne();

-- En mode autonome : aucune tâche ne se choisit.
select pg_temp.egal(pg_temp.ou('F1', 'F', 'UN'), 'ecrit', '245 : le chantier');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 't1')$q$), 'tache_hors_mode_relie', '245 : mode autonome : refusé');
select pg_temp.egal(pg_temp.ou('F1', 'F', 'aucun'), 'ecrit', '245 : on repart sans chantier');

reset role;
do $$ declare v_lot uuid; begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"c1","nom":"Là-bas 1","statut_origine":"En cours","statut":"en_cours"},{"ref":"c2","nom":"Là-bas 2","statut_origine":"En cours","statut":"en_cours"}]'::jsonb, true);
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t1","chantier_ref":"c1","nom":"Pose","statut_origine":"En cours"},{"ref":"t2","chantier_ref":"c1","nom":"Finitions","statut_origine":"Terminée"}]'::jsonb, true);
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c2', '[{"ref":"t9","chantier_ref":"c2","nom":"Autre tâche"}]'::jsonb, true);
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{}'::jsonb);
end $$;
reset role;
select pg_temp.personne();
select public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
select public.relier_chantier_tiers('c2', pg_temp.id('DEUX')::text, 'alice@exemple.test');
select public.regler_mode_rentabilite('relie', date '2026-12-01', 'alice@exemple.test');

-- ------------------------------------------------------------------ Les refus
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 't1')$q$), 'tache_sans_chantier', '245 : d''abord le chantier');
select pg_temp.egal(pg_temp.ou('F1', 'F', 'UN'), 'ecrit', '245 : chantier UN');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 't9')$q$), 'tache_autre_chantier', '245 : la tâche d''un autre chantier');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 'inconnue')$q$), 'tache_autre_chantier', '245 : une tâche inconnue');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 'sans')$q$), 'reponse_interdite', '245 : « Sans tâche » n''a pas de sens pour toute la facture (c''est « vide »)');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'B1', 'vide')$q$), 'reponse_interdite', '245 : un bon ne se vide pas');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'B9', 't1')$q$), 'bon_inconnu', '245 : un bon qui n''est pas là');
reset role;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test', '');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'F', 't1')$q$), 'voie_refusee', '245 : sans « par où » : refusé');
select pg_temp.egal(pg_temp.detail_de($q$insert into public.affectations_achats (facture_id, question, niveau, reponse, origine) values (pg_temp.id('F1'), 'tache', 'facture', 'a_choisir', 'personne')$q$) <> 'ok', true,
                    '245 : aucune écriture directe');
reset role;
select pg_temp.egal(has_function_privilege('robot_reflets', 'public.affecter_tache(uuid, text, text, uuid, integer, text, text, bigint, text, uuid)', 'execute'), false, '245 : le robot n''affecte pas');
select pg_temp.egal(has_table_privilege('porte', 'public.v_affectation_taches', 'insert, update, delete'), false, '245 : la vue ne s''écrit pas');
select pg_temp.personne();

-- ------------------------------------------------------------------ Poser : toute la facture, un bon, une ligne ; la catégorie ne bouge pas
select pg_temp.egal(public.affecter_facture(pg_temp.id('F1'), 'quoi', 'facture', null, null, null, 'categorie', null, 'materiaux', null, null, (select chantier_id from public.factures_identite where id = pg_temp.id('F1')), 'alice@exemple.test') ->> 'resultat', 'ecrit', '245 : catégorie');
select pg_temp.egal(pg_temp.categories('F1'), 'materiaux,materiaux,materiaux', '245 : avant');
select pg_temp.egal(pg_temp.tache('F1', 'F', 't1'), 'ecrit', '245 : la tâche de la facture');
select pg_temp.egal(pg_temp.vu('F1', 'F'), 'tache:t1:Pose', '245 : référence et nom retenus');
select pg_temp.egal(pg_temp.tache('F1', 'F', 't1'), 'deja_pose', '245 : deux fois : rien de plus');
select pg_temp.egal(pg_temp.detail_de($q$select public.affecter_tache(pg_temp.id('F1'), 'facture', null, null, null, 'tache', 't2', 1, 'alice@exemple.test')$q$), 'a_change', '245 : ordre périmé');
select pg_temp.egal(pg_temp.tache('F1', 'B1', 'comme'), 'deja_pose', '245 : un bon suit déjà la facture');
select pg_temp.egal(pg_temp.tache('F1', 'B1', 't2'), 'ecrit', '245 : une tâche terminée reste choisissable, sur un bon');
select pg_temp.egal(pg_temp.tache('F1', 'L2', 'sans'), 'ecrit', '245 : une ligne sans tâche');
select pg_temp.egal(pg_temp.tache('F1', 'L3', 't1'), 'ecrit', '245 : une ligne avec sa tâche');
select pg_temp.egal(concat_ws(' ', pg_temp.vu('F1', 'B1'), pg_temp.vu('F1', 'L2'), pg_temp.vu('F1', 'L3')), 'tache:t2:Finitions sans_tache tache:t1:Pose', '245 : ce qui est posé');
select pg_temp.egal(pg_temp.categories('F1'), 'materiaux,materiaux,materiaux', '245 : la tâche ne change pas la catégorie');
select pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = pg_temp.id('F1') and j.apres ->> 'question' = 'tache'), 4, '245 : chaque geste au journal');
select pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('F1')), true, '245 : un choix de personne par ligne tient les lignes à la relecture');

-- ------------------------------------------------------------------ Changer le chantier retire la tâche, là et dessous ; la catégorie reste
select pg_temp.egal(pg_temp.ou('F1', 'L3', 'DEUX'), 'ecrit', '245 : la ligne 3 part sur DEUX');
select pg_temp.egal(pg_temp.vu('F1', 'L3'), 'comme_au_dessus', '245 : sa tâche (de UN) est retirée');
select pg_temp.egal(concat_ws(' ', pg_temp.vu('F1', 'F'), pg_temp.vu('F1', 'B1')), 'tache:t1:Pose tache:t2:Finitions', '245 : les autres endroits n''ont pas bougé');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'L3', 't1')$q$), 'tache_autre_chantier', '245 : la ligne n''accepte que les tâches de son chantier');
select pg_temp.egal(pg_temp.tache('F1', 'L3', 't9'), 'ecrit', '245 : celle de DEUX');
select pg_temp.egal(pg_temp.ou('F1', 'F', 'DEUX'), 'ecrit', '245 : toute la facture part sur DEUX');
select pg_temp.egal(concat_ws(' ', pg_temp.vu('F1', 'F'), pg_temp.vu('F1', 'B1'), pg_temp.vu('F1', 'L3')), 'a_choisir comme_au_dessus tache:t9:Autre tâche',
                    '245 : la facture et le bon qui la suivait perdent leur tâche ; la ligne déjà sur DEUX garde la sienne');
select pg_temp.egal(pg_temp.categories('F1'), 'materiaux,materiaux,materiaux', '245 : la catégorie reste');
select pg_temp.egal(pg_temp.ou('F1', 'L3', 'stock'), 'ecrit', '245 : ligne au stock');
select pg_temp.egal(pg_temp.vu('F1', 'L3'), 'comme_au_dessus', '245 : une ligne passée au stock perd sa tâche');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'L3', 't9')$q$), 'tache_sans_chantier', '245 : pas de tâche pour le stock');

-- Le cadre « Chantier » (relier_facture_chantier et ses suites écrivent le même champ).
select pg_temp.egal(pg_temp.tache('F1', 'F', 't9'), 'ecrit', '245 : tâche de DEUX');
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
update public.factures_identite set chantier_id = pg_temp.id('UN') where id = pg_temp.id('F1');
select pg_temp.personne();
select pg_temp.egal(pg_temp.vu('F1', 'F'), 'a_choisir', '245 : changer par le cadre retire aussi la tâche');

-- ------------------------------------------------------------------ La copie suivante du logiciel : le choix reste ; une tâche retirée reste lisible et n'est plus proposée
select pg_temp.egal(pg_temp.tache('F1', 'F', 't1'), 'ecrit', '245 : on repose t1');
reset role;
do $$ declare v_lot uuid; begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t1","chantier_ref":"c1","nom":"Pose revue","statut_origine":"En cours"},{"ref":"t2","chantier_ref":"c1","nom":"Finitions"}]'::jsonb, true);
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{}'::jsonb);
end $$;
reset role;
select pg_temp.personne();
select pg_temp.egal(pg_temp.vu('F1', 'F'), 'tache:t1:Pose', '245 : une nouvelle version de la tâche garde le choix');
select pg_temp.egal((select t.nom from public.v_taches_tiers t where t.chantier_id = pg_temp.id('UN') and t.tache_ref = 't1'), 'Pose revue', '245 : le nom du jour vient de la copie');
reset role;
do $$ declare v_lot uuid; begin
  perform pg_temp.voie_robot('espace-a');
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t2","chantier_ref":"c1","nom":"Finitions"}]'::jsonb, true);
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{}'::jsonb);
end $$;
reset role;
select pg_temp.personne();
select pg_temp.egal(pg_temp.vu('F1', 'F'), 'tache:t1:Pose', '245 : tâche retirée là-bas : le choix reste lisible');
select pg_temp.egal(pg_temp.detail_de($q$select pg_temp.tache('F1', 'B2', 't1')$q$), 'tache_autre_chantier', '245 : une tâche retirée ne se choisit plus');
select pg_temp.egal(pg_temp.tache('F1', 'F', 'vide'), 'ecrit', '245 : « Sans tâche » sur toute la facture');

-- ------------------------------------------------------------------ Rejeu et retour arrière : aucune ligne effacée
reset role;
create temp table avant_245 as select count(*)::int as n from public.affectations_achats;
grant select on avant_245 to public;
\ir ../scripts/245-revenir.sql
\ir ../scripts/245-revenir.sql
select pg_temp.egal(to_regclass('public.v_affectation_taches') is null, true, '245 : retour arrière : la vue n''est plus là');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.ou('F1', 'F', 'DEUX'), 'ecrit', '245 : retour arrière : « Chantier » marche toujours');
\ir ../migrations/245_tache_facture.sql
\ir ../migrations/245_tache_facture.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.affectations_achats) >= (select n from avant_245), true, '245 : rien n''est effacé');
select pg_temp.egal(to_regclass('public.v_affectation_taches') is not null, true, '245 : rejouée');
