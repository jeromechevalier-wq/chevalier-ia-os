-- AF3a : LA RÉPARTITION RANGÉE (migration 108, PR AF3a). Données INVENTÉES seulement (espaces espace-a et espace-b, personne-a@exemple.test et personne-b@exemple.test,
-- « Fournisseur A », « Chantier A… »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (AF3a.1 à AF3a.17 ; AF3a.14 est le test Node
-- tests/achats-repartition-rangee.test.js, AF3a.15 le script scripts/108-volume.sql, AF3a.16 outils/base/tester-repartition.mjs). Ces tests ne font PAS partie de la coche
-- GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
-- « Écarts vides » = v_affectations_reparties_ecarts rend zéro rangée (lue sous le rôle porte, espace par espace).
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- ------------------------------------------------------------------ Aides (modèle AF2)
create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, case p_espace when 'espace-a' then 'personne-a@exemple.test' else 'personne-b@exemple.test' end));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p108 (nom text primary key, id uuid);
grant select, insert, update on p108 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p108 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p108 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7108001' else '7108002' end)
$$;
-- Une ligne de facture (quantité ou montant vides permis).
create or replace function pg_temp.lg(p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, lignes, en-tête, type, bons) : une facture pas encore décidée, lue par le robot de n8n, puis ses lignes.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_entete numeric, p_type text default 'facture', p_bons jsonb default null) returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, p_entete, 0, p_entete, p_type,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace()))
          || case when p_bons is null then '{}'::jsonb
                  else jsonb_build_object('bons', p_bons, 'lignes_lues', (select coalesce(jsonb_agg(x -> 'montant_ht' order by o), '[]') from jsonb_array_elements(p_lignes) with ordinality y(x, o))) end)
  returning id into v_f;
  if p_lignes is not null then perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n'); end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- Un nouveau scan de la même facture, par n8n (montant d'en-tête, type de document).
create or replace function pg_temp.rescan(p_f uuid, p_ht numeric, p_type text default 'facture') returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, fichier_path, extraction)
  select p_f, 'Fournisseur A', i.numero_normalise, current_date - 3, p_ht, 0, p_ht, p_type, 'f/' || gen_random_uuid() || '.pdf',
         jsonb_build_object('numero', i.numero_normalise, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace()))
    from public.factures_identite i where i.id = p_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- Remplacer les lignes par n8n.
create or replace function pg_temp.lignes(p_f uuid, p_lignes jsonb) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(p_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
create or replace function pg_temp.accepter(p_f uuid, p_chantier uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), p_chantier, null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
create or replace function pg_temp.ordre(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_q and e.niveau = p_niveau
     and e.bon_numero is not distinct from p_bon and e.ligne_id is not distinct from p_ligne
$$;
-- aff(...) : affecter comme l'écran (ordre_vu et chantier_id_vu lus juste avant), au nom de la personne de la session.
create or replace function pg_temp.aff(p_f uuid, p_q text, p_niveau text, p_ligne uuid, p_reponse text,
                                       p_ch uuid default null, p_cat text default null, p_parts jsonb default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, p_q, p_niveau, null, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, p_parts,
                                 pg_temp.ordre(p_f, p_q, p_niveau, null, p_ligne), (select i.chantier_id from public.factures_identite i where i.id = p_f),
                                 current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.aff_bon(p_f uuid, p_bon text, p_reponse text, p_ch uuid default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, 'ou', 'bon', p_bon, null, null, p_reponse, p_ch, null, null,
                                 pg_temp.ordre(p_f, 'ou', 'bon', p_bon, null), (select i.chantier_id from public.factures_identite i where i.id = p_f),
                                 current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.bon(p_num text, p_de int, p_a int) returns jsonb language sql as $$
  select jsonb_build_object('numero', p_num, 'premiere_ligne', p_de, 'derniere_ligne', p_a)
$$;
create or replace function pg_temp.part(p_ou text, p_ch uuid, p_q numeric) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('ou', p_ou, 'chantier_id', p_ch, 'quantite', p_q))
$$;
-- vide(quoi) : les écarts de l'espace en cours sont vides (lus sous le rôle porte, puis retour au rôle d'avant).
create or replace function pg_temp.vide(p_quoi text) returns void language plpgsql as $$
declare v_role text := current_user; v_n int; v_detail text;
begin
  reset role;
  set role porte;
  select count(*), string_agg(e.sens || ':' || e.rangee || ':' || e.ou || ':' || coalesce(e.part_montant_ht::text, '-'), ', ') into v_n, v_detail
    from public.v_affectations_reparties_ecarts e;
  reset role;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  if v_n <> 0 then raise exception '% : écarts non vides (% rangée(s) : %)', p_quoi, v_n, v_detail; end if;
end $$;
-- compte(f) : « en vigueur/archivées » de la facture dans affectations_reparties (lu sous porte).
create or replace function pg_temp.compte(p_f uuid) returns text language plpgsql as $$
declare v_role text := current_user; v text;
begin
  reset role;
  set role porte;
  select count(*) filter (where archive_le is null) || '/' || count(*) filter (where archive_le is not null) into v from public.affectations_reparties where facture_id = p_f;
  reset role;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  return v;
end $$;
-- verrous() : verrous consultatifs tenus par cette connexion (le rangement en prend un par facture, jusqu'à la fin de la transaction).
create or replace function pg_temp.verrous() returns int language sql as $$
  select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()
$$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return 'passe';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return coalesce(v_detail, '') || '|' || sqlstate;
end $$;
-- Les huit vues de chiffres comparées avant / après 108 (AF3a.7).
create temp table huit (vue text primary key);
insert into huit values ('v_factures_destinations'), ('v_td_factures_chantiers'), ('v_depense_article_chantier'), ('v_budget_chantiers'), ('v_td_chantiers'),
  ('v_td_depenses_mois_chantier'), ('v_td_pareto_chantiers'), ('v_td_sans_chantier');
grant select on huit to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Retour à « avant 108 » (108-revenir.sql) ; colonnes des deux vues gardées
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/108-revenir.sql
create temp table types_avant as
  select c.relname::text as vue, a.attnum, a.attname::text as colonne, format_type(a.atttypid, a.atttypmod) as type
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace and c.relname in ('v_factures_destinations', 'v_depense_article_chantier');
create temp table defs_revenir as
  select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('v_factures_destinations', 'v_depense_article_chantier');
grant select on types_avant, defs_revenir to public;
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.repartition_rangee()') is null and to_regprocedure('public.ranger_repartition_facture(uuid)') is null
                       and to_regclass('public.v_affectations_reparties_ecarts') is null, true, 'AF3a.12 : 108-revenir.sql retire le repère, le rangement et la vue de contrôle');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgname like 'zz_repartition_%'), 0, 'AF3a.12 : 108-revenir.sql retire les sept déclencheurs');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.v_affectation_lignes', 'select') or has_table_privilege('robot_lecture', 'public.v_factures_affectees', 'select')
                       or has_table_privilege('robot_lecture', 'public.factures', 'select'), false, 'AF3a.12 : 108-revenir.sql reprend à la lecture IA les droits donnés par 108');
  perform pg_temp.egal(to_regclass('public.affectations_reparties') is not null, true, 'AF3a.12 : 108-revenir.sql laisse la table (rien n''est effacé)');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgname = 'ba_affectations_reparties_garde'), 1, 'AF3a.12 : 108-revenir.sql laisse le cadenas qui protège la table');
  -- Le texte de 103, mot pour mot : 108-revenir remet exactement ce que 103 installe (rejeu de 103 ici, définitions comparées).
end $$;
\ir ../migrations/103_chiffres_par_parts.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_revenir a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                       where c.relnamespace = 'public'::regnamespace) b using (vue) where a.def = b.def), 2,
                       'AF3a.12 : 108-revenir.sql remet v_factures_destinations et v_depense_article_chantier au texte de 103, mot pour mot');
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, agence, chantiers, factures ; réponses posées AVANT 108
set role porte;
do $$
declare e text; v_s text; x record; c text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    v_s := pg_temp.siren_espace();
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('AG', x.agence_id);
    foreach c in array array['A', 'B', 'C', 'D'] loop
      perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c || ' ' || e, null, 'Client ' || c, 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
  end loop;
end $$;
-- Les factures (chaque espace) : K1 deux lignes ; K2 trois lignes et deux bons ; K3 sans ligne ; K4 reste non réparti (en-tête 100, lignes 80) ; K5 avoir lu en négatif ;
-- K6 une ligne partagée en trois (100 € : 58 € A, 18 € B, 24 € Stock) ; K7 une ligne sans quantité ; K8 jamais affectée ; K9 « À choisir » ; K10 « aucun » et une catégorie.
do $$
declare e text; v uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    perform pg_temp.accepter(pg_temp.fa('K1', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K2', jsonb_build_array(pg_temp.lg('Ciment', 1, 50), pg_temp.lg('Sable', 1, 30), pg_temp.lg('Gravier', 1, 20)), 100, 'facture',
                                        jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 3))), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K3', null, 100), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K4', jsonb_build_array(pg_temp.lg('Ciment', 1, 50), pg_temp.lg('Sable', 1, 30)), 100), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K5', jsonb_build_array(pg_temp.lg('Ciment', 1, -60), pg_temp.lg('Sable', 1, -40)), 100, 'avoir'), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K6', jsonb_build_array(pg_temp.lg('Ciment', 100, 100)), 100), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K7', jsonb_build_array(pg_temp.lg('Palette', null, 100)), 100), pg_temp.id('A'));
    perform pg_temp.accepter(pg_temp.fa('K8', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100), pg_temp.id('A'));
    perform pg_temp.fa('K9', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.accepter(pg_temp.fa('K10', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 100), pg_temp.id('B'));
    -- Les réponses posées AVANT 108 (comme celles posées depuis 104).
    perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'facture', null, 'chantier', pg_temp.id('B'));
    perform pg_temp.aff_bon(pg_temp.id('K2'), 'BL-2', 'chantier', pg_temp.id('C'));
    perform pg_temp.aff(pg_temp.id('K3'), 'ou', 'facture', null, 'chantier', pg_temp.id('B'));
    perform pg_temp.aff(pg_temp.id('K4'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K4'), 1), 'stock');
    perform pg_temp.aff(pg_temp.id('K5'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K5'), 2), 'chantier', pg_temp.id('C'));
    v := pg_temp.id('K6');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 58), pg_temp.part('chantier', pg_temp.id('B'), 18), pg_temp.part('stock', null, 24)));
    perform pg_temp.aff(pg_temp.id('K7'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K7'), 1), 'chantier', pg_temp.id('B'));
    perform pg_temp.aff(pg_temp.id('K9'), 'ou', 'facture', null, 'a_choisir');
    perform pg_temp.aff(pg_temp.id('K10'), 'ou', 'facture', null, 'aucun');
    perform pg_temp.aff(pg_temp.id('K10'), 'quoi', 'facture', null, 'categorie', null, 'materiaux');
  end loop;
end $$;
-- Photo des huit vues de chiffres AVANT 108 (texte de 103), espace par espace, sous porte : photo_<vue>_<a|b>.
reset role;
do $$
declare r record; e text;
begin
  for r in select vue from huit loop
    foreach e in array array['a', 'b'] loop
      execute format('create temp table %I as select v.* from public.%I v with no data', 'photo_' || r.vue || '_' || e, r.vue);
      execute format('grant all on %I to public', 'photo_' || r.vue || '_' || e);
    end loop;
  end loop;
end $$;
-- photographier() : refait la photo de l'espace en cours ; memes_que_photo(quoi) : les huit vues rendent exactement la photo (except all dans les deux sens).
create or replace function pg_temp.photographier() returns void language plpgsql as $$
declare r record; v_t text;
begin
  for r in select vue from huit loop
    v_t := 'photo_' || r.vue || '_' || right(current_setting('app.espace_id'), 1);
    execute format('delete from pg_temp.%I', v_t);
    execute format('insert into pg_temp.%I select v.* from public.%I v', v_t, r.vue);
  end loop;
end $$;
create or replace function pg_temp.memes_que_photo(p_quoi text) returns bigint language plpgsql as $$
declare r record; v_t text; v_trop bigint; v_moins bigint; v_n bigint; v_total bigint := 0;
begin
  for r in select vue from huit order by vue loop
    v_t := 'photo_' || r.vue || '_' || right(current_setting('app.espace_id'), 1);
    execute format('select count(*) from (select * from public.%I except all select * from pg_temp.%I) x', r.vue, v_t) into v_trop;
    execute format('select count(*) from (select * from pg_temp.%I except all select * from public.%I) x', v_t, r.vue) into v_moins;
    execute format('select count(*) from pg_temp.%I', v_t) into v_n;
    if v_trop <> 0 or v_moins <> 0 then
      raise exception '% : % diffère (en trop %, en moins %)', p_quoi, r.vue, v_trop, v_moins;
    end if;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;
grant execute on function pg_temp.photographier() to public;
grant execute on function pg_temp.memes_que_photo(text) to public;
set role porte;
do $$
declare e text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    perform pg_temp.photographier();
  end loop;
  perform pg_temp.egal((select count(*)::int from photo_v_factures_destinations_a where not entiere) > 10, true, 'AF3a.7 : le jeu a des parts (pas un jeu vide)');
end $$;

-- ------------------------------------------------------------------ AF3a.1 : installation sur un jeu DÉJÀ affecté (108-avant, 108, 108-apres) ; AF3a.7 : mêmes chiffres
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/108-avant.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/108-avant.sql
\ir ../migrations/108_repartition_rangee.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/108-apres.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/108-apres.sql
-- 206 : un retour à 108 a retiré la fonction de rangement ; on rejoue 206 après 108 (procédure écrite en tête de 206) pour son déclencheur D8.
reset role;
\ir ../migrations/206_supprimer_avec_trace.sql
do $$
begin
  -- La table : les sept colonnes de données attendues (plus le socle), aux types de la vue.
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attname)
                          from pg_attribute a where a.attrelid = 'public.affectations_reparties'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname in ('facture_id', 'rangee', 'ligne_id', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht')),
                       (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attname)
                          from pg_attribute a where a.attrelid = 'public.v_affectation_lignes'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname in ('facture_id', 'rangee', 'ligne_id', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht')),
                       'AF3a.1 : les sept colonnes de la table ont les noms et les types de la vue');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attname) from pg_attribute a
                         where a.attrelid = 'public.affectations_reparties'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname not in (select s.attname from pg_attribute s where s.attrelid = 'public.affectations_achats'::regclass and s.attnum > 0 and not s.attisdropped)),
                       'ou,part_montant_ht,part_quantite,rangee',
                       'AF3a.1 : en plus du socle et des colonnes communes, la table n''a QUE les colonnes de la part (sept informations par part, décision du 16/12/2026)');
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.affectations_reparties'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname in ('facture_id', 'rangee', 'ligne_id', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht')), 7, 'AF3a.1 : sept colonnes de données');
  -- AF3a.7 : colonnes, ordre et types des deux vues réécrites inchangés.
  perform pg_temp.egal((select count(*)::int from (select * from types_avant except all
                          select c.relname::text, a.attnum, a.attname::text, format_type(a.atttypid, a.atttypmod)
                            from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                           where c.relnamespace = 'public'::regnamespace and c.relname in ('v_factures_destinations', 'v_depense_article_chantier')) x)
                       + (select count(*)::int from (select c.relname::text, a.attnum, a.attname::text, format_type(a.atttypid, a.atttypmod)
                            from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                           where c.relnamespace = 'public'::regnamespace and c.relname in ('v_factures_destinations', 'v_depense_article_chantier')
                          except all select * from types_avant) y), 0,
                       'AF3a.7 : nom, ordre et type de chaque colonne de v_factures_destinations et v_depense_article_chantier inchangés');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('v_factures_destinations', 'v_affectations_reparties_ecarts')
                           and 'security_invoker=true' = any (c.reloptions)), 2, 'AF3a.6 : les vues sont security_invoker');
  perform pg_temp.egal(pg_get_viewdef('public.v_factures_destinations'::regclass) ~* ' over \(', false, 'AF3a.7 : aucune fonction fenêtre (critère AF2.12)');
end $$;
set role porte;
do $$
declare e text; v_n bigint;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    perform pg_temp.vide('AF3a.1 (' || e || ')');
    perform pg_temp.egal(pg_temp.compte(pg_temp.id('K8')), '0/0', 'AF3a.1 : une facture jamais affectée n''a aucune rangée (' || e || ')');
    perform pg_temp.egal((select count(*)::int from public.affectations_reparties where archive_le is null) > 15, true, 'AF3a.1 : le remplissage initial a rangé (' || e || ')');
    perform pg_temp.egal((select count(distinct facture_id)::int from public.affectations_reparties where archive_le is null), (select count(*)::int from public.v_factures_affectees),
                         'AF3a.1 : chaque facture affectée est rangée, et rien d''autre (' || e || ')');
    perform pg_temp.egal(public.ranger_repartition_facture(pg_temp.id('K1')), 'inchange', 'AF3a.8 : ranger deux fois : inchange (' || e || ')');
    perform pg_temp.egal(public.ranger_repartition_facture(pg_temp.id('K8')), 'non_affectee', 'AF3a.1 : facture jamais affectée : non_affectee (' || e || ')');
    v_n := pg_temp.memes_que_photo('AF3a.7 (' || e || ', rôle porte)');
    perform pg_temp.egal(v_n > 30, true, 'AF3a.7 : le jeu n''est pas vide (' || e || ', ' || v_n || ' rangées)');
    -- Les exemples du brief, au centime : la ligne partagée en trois (58 A, 18 B, 24 Stock) et le reste non réparti.
    perform pg_temp.egal((select string_agg(ou || ':' || coalesce(part_montant_ht::text, '-'), ' ' order by ou, part_montant_ht) from public.affectations_reparties
                           where facture_id = pg_temp.id('K6') and archive_le is null), 'chantier:18.00 chantier:58.00 stock:24.00', 'AF3a.1 : 100 € partagés en 58, 18 et 24 (' || e || ')');
    perform pg_temp.egal((select string_agg(rangee || ':' || ou || ':' || coalesce(part_montant_ht::text, '-'), ' ' order by rangee, ou) from public.affectations_reparties
                           where facture_id = pg_temp.id('K4') and archive_le is null), 'ligne:chantier:30.00 ligne:stock:50.00 reste:chantier:20.00', 'AF3a.1 : le reste non réparti est rangé (' || e || ')');
  end loop;
end $$;

-- ------------------------------------------------------------------ AF3a.11 (début) : photo des rangées de l'espace B ; tous les gestes qui suivent ont lieu dans l'espace A
reset role;
create temp table rangees_b (id uuid, archive_le timestamptz);
grant all on rangees_b to public;
set role porte;
select pg_temp.devant('espace-b');
insert into rangees_b select id, archive_le from public.affectations_reparties;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ AF3a.2 (D1) : après CHAQUE geste d'affectation, écarts vides (dans la même transaction)
do $$
declare v uuid; v_n int; v_t int;
begin
  perform pg_temp.devant('espace-a');
  v := pg_temp.fa('N1', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 100);
  perform pg_temp.accepter(v, pg_temp.id('A'));
  perform pg_temp.aff(v, 'ou', 'facture', null, 'chantier', pg_temp.id('B'));
  perform pg_temp.vide('AF3a.2 : toute la facture');
  perform pg_temp.egal(pg_temp.compte(v), '2/0', 'AF3a.2 : toute la facture : une rangée par ligne');
  perform pg_temp.aff_bon(pg_temp.id('K2'), 'BL-1', 'chantier', pg_temp.id('D'));
  perform pg_temp.vide('AF3a.2 : un bon');
  perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K1'), 2), 'stock');
  perform pg_temp.vide('AF3a.2 : une ligne');
  perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K1'), 1), 'partage', null, null,
                      jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 5), pg_temp.part('chantier', pg_temp.id('C'), 5)));
  perform pg_temp.vide('AF3a.2 : un partage');
  perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K1'), 1), 'comme_au_dessus');
  perform pg_temp.vide('AF3a.2 : « Comme au-dessus »');
  perform pg_temp.aff(v, 'ou', 'facture', null, 'a_choisir');
  perform pg_temp.vide('AF3a.2 : « À choisir »');
  -- Une réponse « Quoi » : rien n'est écrit ni archivé.
  select count(*), count(*) filter (where archive_le is null) into v_t, v_n from public.affectations_reparties;
  perform pg_temp.aff(pg_temp.id('K1'), 'quoi', 'facture', null, 'categorie', null, 'materiaux');
  perform pg_temp.aff(pg_temp.id('K1'), 'quoi', 'ligne', pg_temp.lig(pg_temp.id('K1'), 2), 'categorie', null, 'outils');
  perform pg_temp.vide('AF3a.2 : une catégorie');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties), v_t, 'AF3a.2 : une réponse « Quoi » n''écrit aucune rangée');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where archive_le is null), v_n, 'AF3a.2 : une réponse « Quoi » n''archive rien');
  -- Une ligne remise sur la même destination que la facture (« aucun »), puis « Comme au-dessus » : rien n'est écrit (les sept informations ne changent pas).
  perform pg_temp.aff(pg_temp.id('K10'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K10'), 1), 'aucun');
  perform pg_temp.aff(pg_temp.id('K10'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('K10'), 1), 'comme_au_dessus');
  perform pg_temp.vide('AF3a.2 : ligne remise comme au-dessus');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties), v_t, 'AF3a.2 : ligne remise sur la même destination : aucune rangée écrite ni archivée');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where archive_le is null), v_n, 'AF3a.2 : ligne remise sur la même destination : rien d''archivé');
  perform pg_temp.egal(pg_temp.compte(pg_temp.id('K10')), '2/0', 'AF3a.2 : K10 garde ses deux rangées d''origine');
  -- Par valider_cases_ia (104) : la case « chantier » validée à « aucun ».
  v := pg_temp.fa('N2', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
  perform public.assurer_cases_facture(v, 'arrivee');
  perform public.valider_cases_ia(v, jsonb_build_array((select jsonb_build_object('case_code', x.case_code, 'valeur', 'aucun', 'valeur_affichee', x.valeur_courante,
                                                                                  'proposition_attendue', x.valeur_proposee, 'pause_attendue', x.pause_raison)
                                                         from public.factures_cases_ia x where x.facture_id = v and x.case_code = 'chantier')));
  perform pg_temp.vide('AF3a.2 : par valider_cases_ia (104)');
  perform pg_temp.egal(pg_temp.compte(v), '1/0', 'AF3a.2 : valider_cases_ia range la facture');
end $$;

-- ------------------------------------------------------------------ AF3a.3 (D2) : le chantier du cadre change (décision, Relier, Changer de chantier, Rouvrir)
do $$
declare v uuid;
begin
  -- Avec réponse de niveau facture (K3 : facture sur B, cadre A avant 167) : le chantier de la facture a suivi la réponse (167), puis Changer de chantier.
  perform pg_temp.egal((select i.chantier_id from public.factures_identite i where i.id = pg_temp.id('K3')), pg_temp.id('B'), 'AF3a.3 : le chantier de la facture suit la réponse (167)');
  perform public.changer_chantier_facture(pg_temp.id('K3'), pg_temp.id('B'), pg_temp.id('C'), current_setting('app.utilisateur'));
  perform pg_temp.vide('AF3a.3 : Changer de chantier (avec réponse de niveau facture)');
  -- Sans réponse de niveau facture (K4 : le reste suit le cadre) : Changer de chantier, puis Rouvrir et décider sur un autre chantier.
  perform public.changer_chantier_facture(pg_temp.id('K4'), pg_temp.id('A'), pg_temp.id('D'), current_setting('app.utilisateur'));
  perform pg_temp.vide('AF3a.3 : Changer de chantier (sans réponse de niveau facture)');
  perform public.rouvrir_facture(pg_temp.id('K4'), 'Erreur de saisie inventée', current_setting('app.utilisateur'));
  perform pg_temp.vide('AF3a.3 : Rouvrir');
  perform pg_temp.accepter(pg_temp.id('K4'), pg_temp.id('C'));
  perform pg_temp.vide('AF3a.3 : décision sur un autre chantier');
  perform pg_temp.egal((select string_agg(rangee || ':' || ou, ' ' order by rangee, ou) from public.affectations_reparties
                         where facture_id = pg_temp.id('K4') and archive_le is null and chantier_id = pg_temp.id('C')), 'ligne:chantier reste:chantier',
                       'AF3a.3 : le reste et la ligne sans réponse suivent le chantier du cadre');
  -- Relier : une facture acceptée sans chantier, avec une ligne sur le stock.
  v := pg_temp.fa('N3', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 100);
  perform pg_temp.accepter(v, null);
  perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'stock');
  perform public.relier_facture_chantier(v, pg_temp.id('A'), current_setting('app.utilisateur'));
  perform pg_temp.vide('AF3a.3 : Relier (la ligne miroir est prise en compte)');
end $$;
-- Une mise à jour de factures_identite qui ne change pas chantier_id n'appelle pas le rangement (aucun verrou consultatif) ; un changement en prend un.
reset role;
set role robot_lecture;
select set_config('app.utilisateur', 'robot:lecture', false);
do $$
begin
  update public.factures_identite set fournisseur_siren = fournisseur_siren where id = pg_temp.id('K3');
  perform pg_temp.egal(pg_temp.verrous(), 0, 'AF3a.3 : une mise à jour sans changement de chantier ne prend aucun verrou de rangement');
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform public.changer_chantier_facture(pg_temp.id('K3'), pg_temp.id('C'), pg_temp.id('A'), current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.verrous() >= 1, true, 'AF3a.3 : un changement de chantier passe par le rangement');
  perform pg_temp.vide('AF3a.3 : retour sur A');
end $$;

-- ------------------------------------------------------------------ AF3a.4 (D3, D4) : lignes remplacées, corrigées, vidées, remises à la valeur lue
do $$
declare v_l uuid; r jsonb;
begin
  -- N6 (pas encore décidée, sans ligne) n'a qu'une réponse « toute la facture » : ses lignes arrivent puis se remplacent (n8n).
  perform pg_temp.aff(pg_temp.fa('N6', null, 100), 'ou', 'facture', null, 'chantier', pg_temp.id('B'));
  perform pg_temp.lignes(pg_temp.id('N6'), jsonb_build_array(pg_temp.lg('Ciment', 1, 50)));
  perform pg_temp.vide('AF3a.4 : lignes arrivées');
  perform pg_temp.lignes(pg_temp.id('N6'), jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)));
  perform pg_temp.vide('AF3a.4 : lignes remplacées');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where facture_id = pg_temp.id('N6') and archive_le is null and rangee = 'ligne'), 2,
                       'AF3a.4 : les nouvelles lignes sont rangées');
  v_l := pg_temp.lig(pg_temp.id('K1'), 2);
  r := public.corriger_ligne(v_l, 'ligne_montant_ht', '50');
  perform pg_temp.vide('AF3a.4 : montant corrigé');
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K6'), 1), 'ligne_quantite', '50');
  perform pg_temp.vide('AF3a.4 : quantité corrigée (le partage devient « à revoir »)');
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K4'), 2), 'ligne_designation', ' ');
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K4'), 2), 'ligne_quantite', '');
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K4'), 2), 'ligne_montant_ht', '');
  perform pg_temp.vide('AF3a.4 : ligne vidée');
  r := public.revenir_valeur_lue(pg_temp.id('K1'), v_l, 'ligne_montant_ht', null);
  perform pg_temp.vide('AF3a.4 : retour à la valeur lue');
end $$;

-- ------------------------------------------------------------------ AF3a.5 (D5, D6, D7) : nouveau scan, décision qui change le scan affiché, correction d'en-tête
do $$
declare v_avant text; r jsonb; v uuid;
begin
  -- Un nouveau scan d'une facture pas encore décidée (le scan affiché suit le dernier arrivé) : le reste change.
  v := pg_temp.fa('N4', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 100);
  perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'stock');
  perform pg_temp.rescan(v, 120);
  perform pg_temp.vide('AF3a.5 : nouveau scan (montant d''en-tête)');
  perform pg_temp.egal((select part_montant_ht from public.affectations_reparties where facture_id = v and archive_le is null and rangee = 'reste'), 20.00::numeric,
                       'AF3a.5 : le nouveau montant d''en-tête fait un reste de 20');
  perform pg_temp.rescan(v, 120, 'avoir');
  perform pg_temp.vide('AF3a.5 : nouveau scan (type de document)');
  -- Une facture décidée : un nouveau scan n'est pas affiché ; la décision suivante l'affiche.
  v_avant := pg_temp.compte(pg_temp.id('K7'));
  perform pg_temp.rescan(pg_temp.id('K7'), 150);
  perform pg_temp.vide('AF3a.5 : scan arrivé après la décision');
  perform public.rouvrir_facture(pg_temp.id('K7'), 'Nouveau scan inventé', current_setting('app.utilisateur'));
  perform pg_temp.accepter(pg_temp.id('K7'), pg_temp.id('A'));
  perform pg_temp.vide('AF3a.5 : décision qui change le scan affiché');
  perform pg_temp.egal(pg_temp.compte(pg_temp.id('K7')) <> v_avant, true, 'AF3a.5 : la décision a changé le rangé (le reste du nouvel en-tête)');
  -- Corrections d'en-tête (montant HT, type de document).
  r := public.corriger_champ(pg_temp.id('N4'), 'montant_ht', '110');
  perform pg_temp.vide('AF3a.5 : correction du montant d''en-tête');
  perform pg_temp.egal((select part_montant_ht from public.affectations_reparties where facture_id = pg_temp.id('N4') and archive_le is null and rangee = 'reste'), 10.00::numeric,
                       'AF3a.5 : l''en-tête corrigé à 110 (lignes de 100) fait un reste de 10');
  r := public.corriger_champ(pg_temp.id('N4'), 'type_document', 'facture');
  perform pg_temp.vide('AF3a.5 : correction du type de document');
  -- K3 sans ligne au départ (toute_la_facture), puis lignes : déjà vu en AF3a.4 ; une facture sans ligne avec un nouveau scan.
  v := pg_temp.fa('N5', null, 100);
  perform pg_temp.aff(v, 'ou', 'facture', null, 'stock');
  perform pg_temp.egal((select rangee || ':' || part_montant_ht from public.affectations_reparties where facture_id = v and archive_le is null), 'toute_la_facture:100.00',
                       'AF3a.5 : une facture sans ligne : une rangée toute_la_facture');
  perform pg_temp.rescan(v, 80);
  perform pg_temp.vide('AF3a.5 : nouveau scan d''une facture sans ligne');
end $$;

-- ------------------------------------------------------------------ AF3a.8 : rien n'est écrit quand rien ne change ; un bon, une ligne : seulement leurs rangées
do $$
declare v uuid := pg_temp.id('K2'); v_actives int; v_archivees int; v_ap int; v_ar int; r jsonb;
begin
  perform pg_temp.egal(public.ranger_repartition_facture(v), 'inchange', 'AF3a.8 : deuxième rangement : inchange');
  select count(*) filter (where archive_le is null), count(*) filter (where archive_le is not null) into v_actives, v_archivees from public.affectations_reparties where facture_id = v;
  -- Le bon BL-1 (lignes 1 et 2) change : deux rangées archivées, deux créées.
  perform pg_temp.aff_bon(v, 'BL-1', 'chantier', pg_temp.id('B'));
  select count(*) filter (where archive_le is null), count(*) filter (where archive_le is not null) into v_ap, v_ar from public.affectations_reparties where facture_id = v;
  perform pg_temp.egal((v_ar - v_archivees) || '/' || (v_ap - v_actives), '2/0', 'AF3a.8 : un bon de deux lignes : deux rangées archivées, deux créées');
  perform pg_temp.vide('AF3a.8 : un bon');
  -- Un montant corrigé sur la ligne 3 : sa rangée seulement, et le reste qui bouge.
  select count(*) filter (where archive_le is null), count(*) filter (where archive_le is not null) into v_actives, v_archivees from public.affectations_reparties where facture_id = v;
  r := public.corriger_ligne(pg_temp.lig(v, 3), 'ligne_montant_ht', '15');
  perform pg_temp.vide('AF3a.8 : une ligne');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where facture_id = v and archive_le is not null) - v_archivees
                       <= (case when exists (select 1 from public.affectations_reparties where facture_id = v and archive_le is null and rangee = 'reste') then 2 else 1 end), true,
                       'AF3a.8 : un montant corrigé n''archive que la rangée de la ligne (et le reste)');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where facture_id = v and archive_le is not null and ligne_id in (pg_temp.lig(v, 1), pg_temp.lig(v, 2))
                          and archive_le = now()), 2, 'AF3a.8 : les rangées du bon BL-1 ne sont archivées qu''une fois (par le geste du bon)');
end $$;

-- ------------------------------------------------------------------ AF3a.6 : la liste des déclencheurs est complète (catalogue : vues ET fonctions, tables ET événements)
reset role;
do $$
declare v_tables text; v_couvert text; v_manque text; v_trop text;
begin
  -- Les tables de base dont dépend v_affectation_lignes : en descendant dans les vues, puis dans les fonctions dont dépend une des vues (nom de table cherché dans le code).
  create temp table dependances on commit drop as
  with recursive vues(oid) as (
    select 'public.v_affectation_lignes'::regclass::oid
    union
    select d.refobjid from vues v join pg_rewrite rw on rw.ev_class = v.oid
      join pg_depend d on d.objid = rw.oid and d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
      join pg_class c on c.oid = d.refobjid and c.relkind in ('v', 'm') and c.oid <> v.oid),
  fonctions as (select distinct p.oid, p.prosrc from vues v join pg_rewrite rw on rw.ev_class = v.oid
      join pg_depend d on d.objid = rw.oid and d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_proc'::regclass
      join pg_proc p on p.oid = d.refobjid and p.pronamespace = 'public'::regnamespace)
  select distinct c.relname::text as nom from vues v join pg_rewrite rw on rw.ev_class = v.oid
      join pg_depend d on d.objid = rw.oid and d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
      join pg_class c on c.oid = d.refobjid and c.relkind in ('r', 'p') and c.relnamespace = 'public'::regnamespace
  union
  select c.relname::text from fonctions f join pg_class c on c.relkind in ('r', 'p') and c.relnamespace = 'public'::regnamespace and f.prosrc ~ ('\m' || c.relname || '\M');
  select string_agg(nom, ',' order by nom) into v_tables from dependances;
  perform pg_temp.egal(v_tables, 'achats_suppressions,affectations_achats,factures_corrections,factures_decisions,factures_identite,factures_scans,lignes_facture_articles,lignes_facture_corrigees,lignes_facture_lues',
                       'AF3a.6 : les tables dont dépend v_affectation_lignes (vues et fonctions) sont celles que 108 connaît');
  -- Les événements couverts par un déclencheur de rangement (APRÈS, PAR INSTRUCTION).
  create temp table couverts on commit drop as
  select c.relname::text || ':' || e.ev as cle
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
    cross join lateral (values (4, 'insert'), (16, 'update'), (8, 'delete')) e(bit, ev)
   where p.proname in ('repartition_apres_ajout', 'repartition_apres_modification', 'repartition_apres_identite') and (t.tgtype & e.bit) <> 0;
  perform pg_temp.egal((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                         where p.proname in ('repartition_apres_ajout', 'repartition_apres_modification', 'repartition_apres_identite')
                           and ((t.tgtype & 1) <> 0 or (t.tgtype & 2) <> 0 or (t.tgtype & 64) <> 0)), 0, 'AF3a.6 : tous les déclencheurs de rangement sont APRÈS, PAR INSTRUCTION');
  select string_agg(cle, ',' order by cle) into v_couvert from couverts;
  perform pg_temp.egal(v_couvert, 'achats_suppressions:insert,affectations_achats:insert,factures_corrections:insert,factures_decisions:insert,factures_identite:update,factures_scans:insert,'
                       || 'lignes_facture_corrigees:insert,lignes_facture_corrigees:update,lignes_facture_lues:insert,lignes_facture_lues:update',
                       'AF3a.6 : D1 à D7 et D8 (206), un déclencheur par table et par événement');
  -- Chaque table trouvée : un déclencheur de rangement, ou une exception écrite ici avec sa raison.
  --   lignes_facture_articles : jointure seule (aucune colonne reprise), au plus un lien en cours par ligne (index unique lignes_facture_articles_un_en_cours, 004).
  select string_agg(nom, ',') into v_manque from dependances d
   where not exists (select 1 from couverts c where split_part(c.cle, ':', 1) = d.nom) and d.nom not in ('lignes_facture_articles');
  perform pg_temp.egal(v_manque, null::text, 'AF3a.6 : une table de la vue n''a ni déclencheur de rangement ni exception écrite');
  perform pg_temp.egal((select count(*)::int from pg_index i join pg_class x on x.oid = i.indexrelid
                         where x.relname = 'lignes_facture_articles_un_en_cours' and i.indrelid = 'public.lignes_facture_articles'::regclass and i.indisunique
                           and pg_get_indexdef(i.indexrelid) ~ '\(espace_id, ligne_id\)' and pg_get_expr(i.indpred, i.indrelid) ~ 'archive_le IS NULL'), 1,
                       'AF3a.6 : l''exception lignes_facture_articles est juste (au plus un lien en cours par ligne)');
  -- Tables en ajout seul (D5, D6, D7 : insertion seulement) : le déclencheur ajout_seul() (004) les protège (relecture Fable : pas n'importe quel déclencheur).
  perform pg_temp.egal((select count(distinct c.relname)::int from pg_trigger t join pg_class c on c.oid = t.tgrelid
                         where c.relname in ('factures_scans', 'factures_decisions', 'factures_corrections') and c.relnamespace = 'public'::regnamespace
                           and t.tgfoid = 'public.ajout_seul()'::regprocedure and (t.tgtype & 2) <> 0 and (t.tgtype & 16) <> 0 and not t.tgisinternal), 3,
                       'AF3a.6 : scans, décisions et corrections ont le déclencheur ajout_seul() AVANT mise à jour (ajout seul : l''insertion suffit)');
  -- D1 : insertion seulement ; une réponse posée ne se modifie jamais (cadenas de 100).
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.affectations_achats set cree_par = cree_par where facture_id = %L', pg_temp.id('K1'))),
                       'affectation_hors_fonction|P0001', 'AF3a.6 : affectations_achats refuse toute mise à jour (l''insertion suffit pour D1)');
  -- L'insertion dans factures_identite n'a pas de déclencheur (une facture neuve n'est jamais affectée) : écrit, voulu.
  perform pg_temp.egal(exists (select 1 from couverts where cle = 'factures_identite:insert'), false, 'AF3a.6 : pas de déclencheur à l''insertion d''une facture (exception écrite)');
end $$;

-- ------------------------------------------------------------------ AF3a.9 : le cadenas (chaque rôle, propriétaire compris) ; aucun DELETE dans les fonctions de 108
reset role;
select pg_temp.devant('espace-a');
do $$
declare v_role text; v_id uuid; v_f uuid := pg_temp.id('K1'); v_r text;
begin
  select id into v_id from public.affectations_reparties where facture_id = v_f and archive_le is null limit 1;
  -- Le propriétaire (le compte de la séance).
  perform pg_temp.doit_echouer(format('insert into public.affectations_reparties (facture_id, rangee, ou) values (%L, %L, %L)', v_f, 'ligne', 'stock'), 'repartition_hors_fonction');
  perform pg_temp.doit_echouer(format('update public.affectations_reparties set archive_le = now() where id = %L', v_id), 'repartition_hors_fonction');
  perform pg_temp.doit_echouer(format('update public.affectations_reparties set part_montant_ht = 1 where id = %L', v_id), 'repartition_hors_fonction');
  perform pg_temp.doit_echouer(format('delete from public.affectations_reparties where id = %L', v_id), null);
  -- Même sous le drapeau du rangement : une part ne se modifie pas (seul le tampon d'archive se pose).
  perform set_config('app.affectation_rangement', '1', true);
  perform pg_temp.doit_echouer(format('update public.affectations_reparties set part_montant_ht = 1 where id = %L', v_id), 'repartition_hors_fonction');
  perform set_config('app.affectation_rangement', '', true);
  -- Chaque rôle : insertion, mise à jour, suppression refusées (cadenas, droits ou socle).
  foreach v_role in array array['porte', 'robot_reflets', 'robot_lecture', 'indicateurs', 'robot_courrier'] loop
    execute format('set local role %I', v_role);
    v_r := pg_temp.detail_de(format('insert into public.affectations_reparties (facture_id, rangee, ou) values (%L, %L, %L)', v_f, 'ligne', 'stock'));
    if v_r not in ('repartition_hors_fonction|P0001', '|42501') then raise exception 'AF3a.9 : % : insertion directe non refusée (%)', v_role, v_r; end if;
    v_r := pg_temp.detail_de(format('update public.affectations_reparties set archive_le = now() where id = %L', v_id));
    if v_r not in ('repartition_hors_fonction|P0001', '|42501') then raise exception 'AF3a.9 : % : mise à jour directe non refusée (%)', v_role, v_r; end if;
    v_r := pg_temp.detail_de(format('delete from public.affectations_reparties where id = %L', v_id));
    if v_r = 'passe' then raise exception 'AF3a.9 : % : suppression non refusée', v_role; end if;
    reset role;
  end loop;
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where id = v_id and archive_le is null), 1, 'AF3a.9 : la rangée est intacte');
  -- Aucun DELETE dans les fonctions de 108.
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
                          and p.proname in ('ranger_repartition_facture', 'ranger_repartitions', 'affectations_reparties_garde', 'repartition_apres_ajout',
                                            'repartition_apres_modification', 'repartition_apres_identite', 'repartition_rangee')
                          and p.prosrc ~* '\mdelete\M'), 0, 'AF3a.9 : aucun DELETE dans les fonctions de 108');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                          and p.proname in ('ranger_repartition_facture', 'ranger_repartitions', 'affectations_reparties_garde', 'repartition_apres_ajout',
                                            'repartition_apres_modification', 'repartition_apres_identite', 'repartition_rangee')), 0, 'AF3a.9 : aucune fonction « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'ranger_repartition_facture'
                          and p.prosrc ~* 'for\s+update'), 0, 'AF3a.9 : aucun « for update » dans le rangement');
end $$;

-- ------------------------------------------------------------------ AF3a.10 : chaque rôle qui écrit une table des déclencheurs peut ranger
do $$
declare v_ecrivains text; v_role text;
begin
  select string_agg(distinct r.rolname, ',' order by r.rolname) into v_ecrivains
    from (select r0.rolname from pg_roles r0   -- relecture Fable : TOUS les rôles, pas une liste fixe (hors superutilisateurs, rôles système et propriétaires)
           where not r0.rolsuper and r0.rolname !~ '^pg_' and r0.rolname !~ '^cloudsql'
             and not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = 'factures_identite' and pg_has_role(r0.oid, c.relowner, 'USAGE'))) r
    cross join (values ('affectations_achats'), ('factures_identite'), ('lignes_facture_lues'), ('lignes_facture_corrigees'), ('factures_scans'), ('factures_decisions'),
                       ('factures_corrections')) t(nom)
   where has_table_privilege(r.rolname, 'public.' || t.nom, 'insert') or has_table_privilege(r.rolname, 'public.' || t.nom, 'update')
      or has_any_column_privilege(r.rolname, 'public.' || t.nom, 'insert') or has_any_column_privilege(r.rolname, 'public.' || t.nom, 'update');
  perform pg_temp.egal(v_ecrivains, 'porte,robot_lecture,robot_reflets', 'AF3a.10 : les rôles qui écrivent une table des déclencheurs (catalogue)');
  foreach v_role in array array['porte', 'robot_reflets', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.ranger_repartition_facture(uuid)', 'execute'), true, 'AF3a.10 : ' || v_role || ' peut ranger');
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_affectation_lignes', 'select') and has_table_privilege(v_role, 'public.v_factures_affectees', 'select'), true,
                         'AF3a.10 : ' || v_role || ' lit les vues de la répartition');
  end loop;
  foreach v_role in array array['indicateurs', 'robot_courrier'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.affectations_reparties', 'insert') or has_table_privilege(v_role, 'public.affectations_reparties', 'update')
                         or has_any_column_privilege(v_role, 'public.affectations_reparties', 'update'), false, 'AF3a.10 : ' || v_role || ' n''écrit pas la répartition');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.ranger_repartition_facture(uuid)', 'execute'), false, 'AF3a.10 : ' || v_role || ' ne range pas');
  end loop;
  perform pg_temp.egal(has_table_privilege('robot_courrier', 'public.affectations_reparties', 'select'), false, 'AF3a.10 : robot_courrier ne lit pas la répartition');
  foreach v_role in array array['public', 'porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.ranger_repartitions()', 'execute'), false, 'AF3a.10 : ranger_repartitions() refusée à ' || v_role);
  end loop;
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_affectations_reparties_ecarts', 'select'), false, 'AF3a.10 : la vue de contrôle est refusée à ' || v_role);
  end loop;
  -- La lecture IA : les fonctions que traverse la vue, déjà à elle (rien de redonné à l'aveugle).
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.corrections_entete_dernieres(uuid)', 'execute')
                       and has_function_privilege('robot_lecture', 'public.ligne_facture_est_vide(text, numeric, numeric)', 'execute')
                       and has_function_privilege('robot_lecture', 'public.designation_est_vide(text)', 'execute')
                       and has_function_privilege('robot_lecture', 'public.espace_courant()', 'execute'), true, 'AF3a.10 : la lecture IA exécute déjà les fonctions de la vue');
end $$;
-- porte : (a) une écriture sur une facture NEUVE (non affectée) passe.
set role porte;
select pg_temp.devant('espace-a');
do $$
declare r jsonb;
begin
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K8'), 1), 'ligne_montant_ht', '90');
  perform pg_temp.egal(pg_temp.compte(pg_temp.id('K8')), '0/0', 'AF3a.10 : porte, facture non affectée : rien de rangé');
  -- (b) facture affectée : déjà vu (AF3a.2 à AF3a.5).
  perform pg_temp.vide('AF3a.10 : porte');
end $$;
-- robot_reflets (n8n) : (a) une facture neuve arrive ; (b) un nouveau scan et des lignes sur une facture affectée (N6 : toute la facture seulement).
do $$
declare v uuid;
begin
  v := pg_temp.fa('N7', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
  perform pg_temp.egal(pg_temp.compte(v), '0/0', 'AF3a.10 : n8n, facture neuve : rien de rangé');
  perform pg_temp.rescan(pg_temp.id('N6'), 100);
  perform pg_temp.lignes(pg_temp.id('N6'), jsonb_build_array(pg_temp.lg('Ciment', 1, 70), pg_temp.lg('Sable', 1, 30)));
  perform pg_temp.vide('AF3a.10 : n8n, facture affectée');
end $$;
-- robot_lecture (lecture IA) : (a) un scan de facture NEUVE ; (b) sur une facture affectée (toute la facture seulement, lignes qui ne font pas le HT) :
-- un scan de relecture puis relecture_remplacer_lignes.
do $$
declare v uuid;
begin
  v := pg_temp.fa('N8', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 30)), 100);
  perform pg_temp.aff(v, 'ou', 'facture', null, 'chantier', pg_temp.id('C'));
  perform pg_temp.vide('AF3a.10 : N8 affectée');
  -- Le scan du tri (courrier), rangé par la porte : la lecture IA le lira (facture NEUVE).
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  select 'courriel:courrier', x.r, 'courrier/' || x.r, x.r, 'lecture non branchée' from (select gen_random_uuid() || '/' || gen_random_uuid() as r) x returning facture_id into v;
  perform pg_temp.garder('TRI', v);
end $$;
reset role;
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v uuid; v_nouvelle uuid; v_n int;
begin
  -- (a) Une facture neuve (scan sans facture : la base crée la fiche).
  v_nouvelle := (select id from p108 where nom = 'espace-a/TRI');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur A', 'FA-108', current_date - 3, 100, 20, 120, 'facture', '{"numero":"FA-108"}'::jsonb
    from public.factures_scans where facture_id = v_nouvelle;
  perform public.remplacer_lignes_facture(v_nouvelle, jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 'robot:lecture', null);
  perform pg_temp.egal(v_nouvelle is not null, true, 'AF3a.10 : la lecture IA, facture neuve : le scan et les lignes passent');
  -- (b) La facture affectée N8 : un scan de relecture (copie du scan affiché), puis les lignes remplacées.
  v := (select id from p108 where nom = 'espace-a/N8');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'relecture:facture', s.facture_id || '/' || s.id, s.facture_id, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc,
         s.type_document, s.extraction || jsonb_build_object('bons', '[]'::jsonb)
    from public.factures_scans s where s.facture_id = v order by s.rang desc limit 1;
  v_n := public.relecture_remplacer_lignes(v, jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 'robot:lecture');
  perform pg_temp.egal(v_n, 2, 'AF3a.10 : la lecture IA remplace les lignes d''une facture affectée');
  -- Une mise à jour de l'identité par la lecture IA (sans changement de chantier) passe aussi.
  update public.factures_identite set fournisseur_siren = fournisseur_siren where id = v;
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform pg_temp.vide('AF3a.10 : lecture IA, facture affectée');
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties where facture_id = pg_temp.id('N8') and archive_le is null and rangee = 'ligne'), 2,
                       'AF3a.10 : les lignes relues sont rangées');
end $$;

-- ------------------------------------------------------------------ AF3a.11 : isolement ; aucune rangée de l'espace B n'a changé ; un rangement en B ne touche pas A
do $$
declare v_a text;
begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal((select count(*)::int from (select id, archive_le from public.affectations_reparties except all select id, archive_le from rangees_b) x)
                       + (select count(*)::int from (select id, archive_le from rangees_b except all select id, archive_le from public.affectations_reparties) y), 0,
                       'AF3a.11 : les gestes de l''espace A n''ont changé aucune rangée de l''espace B');
  perform pg_temp.devant('espace-a');
  select string_agg(id::text || coalesce(archive_le::text, '-'), ',' order by id) into v_a from public.affectations_reparties;
  perform pg_temp.devant('espace-b');
  perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'facture', null, 'chantier', pg_temp.id('C'));
  perform pg_temp.vide('AF3a.11 : un geste dans l''espace B');
  perform pg_temp.egal(public.ranger_repartition_facture((select id from p108 where nom = 'espace-a/K1')), 'non_affectee',
                       'AF3a.11 : une facture de l''autre espace est invisible au rangement');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select string_agg(id::text || coalesce(archive_le::text, '-'), ',' order by id) from public.affectations_reparties), v_a,
                       'AF3a.11 : un rangement dans l''espace B ne change aucune rangée de l''espace A');
  perform pg_temp.vide('AF3a.11 : espace A');
end $$;

-- ------------------------------------------------------------------ AF3a.17 : panne du rangement : l'écriture qui l'a déclenché est annulée
reset role;
revoke insert on public.affectations_reparties from porte;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare v_n int; v_r text; v_msg text; v uuid;
begin
  select count(*) into v_n from public.affectations_achats where facture_id = pg_temp.id('K1');
  v_r := pg_temp.detail_de(format('select pg_temp.aff(%L, %L, %L, null, %L, %L)', pg_temp.id('K1'), 'ou', 'facture', 'chantier', pg_temp.id('D')));
  perform pg_temp.egal(v_r, 'repartition_non_rangee|P0001', 'AF3a.17 : une panne du rangement refuse le geste (detail repartition_non_rangee)');
  perform pg_temp.egal((select count(*)::int from public.affectations_achats where facture_id = pg_temp.id('K1')), v_n, 'AF3a.17 : la réponse n''est pas écrite');
  begin
    perform pg_temp.aff(pg_temp.id('K1'), 'ou', 'facture', null, 'chantier', pg_temp.id('D'));
  exception when others then
    get stacked diagnostics v_msg = message_text;
  end;
  perform pg_temp.egal(strpos(v_msg, 'affectations_reparties') > 0, true, 'AF3a.17 : le message dit la cause (' || coalesce(v_msg, '-') || ')');
  -- La même sorte d'écriture sur une facture NON affectée passe.
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lig(pg_temp.id('K8'), 1), 'ligne_montant_ht', '80')), 'passe',
                       'AF3a.17 : une facture non affectée se corrige pendant la panne');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.fa(%L, null, 100)', 'N9')), 'passe', 'AF3a.17 : une facture neuve arrive pendant la panne');
  -- Par « Relier » (miroir) : l'erreur remonte aussi.
  v := (select id from p108 where nom = 'espace-a/N3');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v, pg_temp.id('A'), pg_temp.id('B'), current_setting('app.utilisateur'))),
                       'repartition_non_rangee|P0001', 'AF3a.17 : Changer de chantier sur une facture répartie : refusé pendant la panne');
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = v), pg_temp.id('A'), 'AF3a.17 : le chantier n''a pas changé');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare v uuid;
begin
  -- Relier une facture acceptée sans chantier dont une ligne est sur le stock.
  v := pg_temp.fa('N10', jsonb_build_array(pg_temp.lg('Ciment', 1, 60), pg_temp.lg('Sable', 1, 40)), 100);
end $$;
grant insert on public.affectations_reparties to porte;
set role porte;
do $$
declare v uuid := pg_temp.id('N10');
begin
  perform pg_temp.accepter(v, null);
  perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'stock');
end $$;
reset role;
revoke insert on public.affectations_reparties from porte;
set role porte;
do $$
declare v uuid := pg_temp.id('N10');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.relier_facture_chantier(%L, %L, %L)', v, pg_temp.id('A'), current_setting('app.utilisateur'))),
                       'repartition_non_rangee|P0001', 'AF3a.17 : Relier (miroir) sur une facture répartie : l''erreur remonte');
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = v), null::uuid, 'AF3a.17 : Relier annulé');
end $$;
reset role;
grant insert on public.affectations_reparties to porte;
set role porte;
do $$
begin
  perform public.relier_facture_chantier(pg_temp.id('N10'), pg_temp.id('A'), current_setting('app.utilisateur'));
  perform pg_temp.vide('AF3a.17 : après réparation, Relier passe');
end $$;

-- ------------------------------------------------------------------ AF3a.12 : rejeux
-- (a) La migration jouée une deuxième fois ne change rien.
reset role;
create temp table rangees_avant_rejeu as select id, archive_le from public.affectations_reparties;
grant select on rangees_avant_rejeu to public;
\ir ../migrations/108_repartition_rangee.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from (select id, archive_le from public.affectations_reparties except all select * from rangees_avant_rejeu) x)
                       + (select count(*)::int from (select * from rangees_avant_rejeu except all select id, archive_le from public.affectations_reparties) y), 0,
                       'AF3a.12 (a) : la migration rejouée n''écrit ni n''archive rien');
end $$;
-- (c) 108-revenir.sql, des gestes (le rangé vieillit), puis 108 : écarts vides.
\ir ../scripts/108-revenir.sql
set role porte;
select pg_temp.devant('espace-a');
do $$
declare r jsonb;
begin
  perform pg_temp.aff(pg_temp.id('K2'), 'ou', 'facture', null, 'chantier', pg_temp.id('C'));
  r := public.corriger_ligne(pg_temp.lig(pg_temp.id('K6'), 1), 'ligne_quantite', '100');
  perform pg_temp.aff(pg_temp.id('K8'), 'ou', 'facture', null, 'stock');
end $$;
reset role;
\ir ../migrations/108_repartition_rangee.sql
set role porte;
do $$
declare e text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    perform pg_temp.vide('AF3a.12 (c) : 108-revenir, des gestes, puis 108 (' || e || ')');
  end loop;
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(split_part(pg_temp.compte(pg_temp.id('K8')), '/', 1)::int > 0, true, 'AF3a.12 (c) : la facture affectée pendant le retour arrière est rangée au rejeu');
end $$;
-- (d) 103-revenir.sql et 100-revenir.sql passent avec 108 installée (dans une transaction annulée).
reset role;
select pg_temp.entrer('espace-a', 'migration');
begin;
\ir ../scripts/103-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.repartition_rangee()') is null and to_regclass('public.v_factures_destinations') is null, true,
                       'AF3a.12 (d) : 103-revenir.sql joue 108-revenir.sql d''abord, puis retire ses vues');
end $$;
rollback;
begin;
\ir ../scripts/100-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.repartition_rangee()') is null and to_regprocedure('public.affectation_achats()') is null, true,
                       'AF3a.12 (d) : 100-revenir.sql joue 108-revenir.sql et 103-revenir.sql d''abord');
end $$;
rollback;
do $$ begin perform pg_temp.egal(to_regprocedure('public.repartition_rangee()') is not null, true, 'AF3a.12 (d) : transactions annulées, 108 est toujours là'); end $$;
-- (e) Les avertissements de l'en-tête sont vrais.
-- Après un rejeu de 103 SEULE : la lecture IA ne lit plus v_factures_affectees ; même une facture NEUVE est refusée. Après 108 : elle passe.
begin;
\ir ../migrations/103_chiffres_par_parts.sql
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v uuid := (select id from p108 where nom = 'espace-a/TRI');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L::jsonb, %L, null)', v, jsonb_build_array(pg_temp.lg('Sable', 1, 100)), 'robot:lecture')),
                       'repartition_non_rangee|P0001', 'AF3a.12 (e) : après un rejeu de 103 seule, la lecture IA est refusée (facture neuve comprise)');
end $$;
reset role;
\ir ../migrations/108_repartition_rangee.sql
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v uuid := (select id from p108 where nom = 'espace-a/TRI');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L::jsonb, %L, null)', v, jsonb_build_array(pg_temp.lg('Sable', 1, 100)), 'robot:lecture')),
                       'passe', 'AF3a.12 (e) : après le rejeu de 108, la lecture IA passe');
end $$;
reset role;
rollback;
-- Après un rejeu de 007 : ranger_repartitions() et la vue de contrôle sont redonnées à trois rôles ; 108 les reprend.
select pg_temp.entrer('espace-a', 'migration');
begin;
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.ranger_repartitions()', 'execute') and has_function_privilege('robot_reflets', 'public.ranger_repartitions()', 'execute')
                       and has_function_privilege('indicateurs', 'public.ranger_repartitions()', 'execute'), true,
                       'AF3a.12 (e) : un rejeu de 007 redonne ranger_repartitions() à trois rôles (l''avertissement est vrai)');
end $$;
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/108_repartition_rangee.sql
do $$
declare v_role text;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.ranger_repartitions()', 'execute'), false, 'AF3a.12 (e) : 007, 100, 103 puis 108 : ranger_repartitions() refusée à ' || v_role);
  end loop;
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_affectations_reparties_ecarts', 'select') or has_table_privilege('indicateurs', 'public.v_affectations_reparties_ecarts', 'select'),
                       false, 'AF3a.12 (e) : la vue de contrôle reprise');
end $$;
rollback;

-- ------------------------------------------------------------------ Cas vide : une base sans aucune facture affectée (la table reste vide, les vues rendent l'ancien calcul)
set role porte;
select pg_temp.devant('espace-c');
do $$
declare v uuid;
begin
  v := pg_temp.fa('V1', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
  perform pg_temp.egal((select count(*)::int from public.affectations_reparties), 0, 'Cas vide : aucune rangée');
  perform pg_temp.vide('Cas vide');
  perform pg_temp.egal((select count(*)::int from public.v_factures_destinations where not entiere), 0, 'Cas vide : aucune part, une rangée entière par facture');
end $$;
reset role;
select 'AF3a : tous les critères SQL sont verts' as resultat;
