-- AF2 : LES CHIFFRES PAR CHANTIER LISENT LES PARTS (migration 103, PR AF2). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes alice@exemple.test et
-- bob@exemple.test, « Fournisseur A », chantiers « Chantier X… »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (AF2.1 à AF2.17 ;
-- AF2.18 à AF2.20 sont les tests Node et e2e). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
-- Les vues de RÉFÉRENCE (le texte d'avant 103) ne sont pas recopiées à la main : 103-revenir.sql est joué au début, la définition de chacune des six vues est gardée
-- (defs_avant) et recopiée en vue temporaire (pg_temp.ancien_<vue>) ; AF2.14 prouve ensuite que ce texte est EXACTEMENT celui que 006 et 036 installent (rejeu de 006 et 036,
-- définitions comparées). Décision prise seul (brief AF2 §7, critère 1) : même garantie que des vues recopiées mot pour mot, sans risque de faute de copie.
\ir aides.inc
-- AF2 vérifie 103 seule ; 108 a son propre test (AF3a_repartition_rangee.sql) : son retour arrière est joué d'abord.
\ir ../scripts/108-revenir.sql
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p103 (nom text primary key, id uuid);
grant select, insert, update on p103 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p103 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p103 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- Une ligne de facture (quantité ou montant vides permis).
create or replace function pg_temp.lg(p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, lignes, en-tête, type, fournisseur, décalage en jours) : une facture « à valider » lue par le robot, puis ses lignes. En-tête : p_entete (la somme des lignes si
-- p_entete_somme). Fournisseur : « Fournisseur A » par défaut. Date : aujourd'hui − 3 jours + p_jours.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_entete numeric, p_type text default 'facture', p_fournisseur text default 'Fournisseur A',
                                      p_jours int default 0, p_bons jsonb default null) returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_fournisseur, p_nom, current_date - 3 + p_jours, p_entete, 0, p_entete, p_type,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7100031' else '7100032' end)))
          || case when p_bons is null then '{}'::jsonb  -- bons : avec les montants lus des lignes, comme le robot (AF1)
                  else jsonb_build_object('bons', p_bons, 'lignes_lues', (select coalesce(jsonb_agg(x -> 'montant_ht' order by o), '[]') from jsonb_array_elements(p_lignes) with ordinality y(x, o))) end)
  returning id into v_f;
  if p_lignes is not null then perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n'); end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_facture uuid, p_chantier uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = p_chantier,
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.refuser(p_facture uuid, p_chantier uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'refusee', motif_refus = 'Doublon', chantier_id = p_chantier,
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
create or replace function pg_temp.ordre(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_q and e.niveau = p_niveau
     and e.bon_numero is not distinct from p_bon and e.ligne_id is not distinct from p_ligne
$$;
-- aff(...) : affecter comme l'écran (ordre_vu et chantier_id_vu lus juste avant), au nom de la personne de la session (migration 100).
create or replace function pg_temp.aff(p_f uuid, p_q text, p_niveau text, p_ligne uuid, p_reponse text,
                                       p_ch uuid default null, p_cat text default null, p_parts jsonb default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, p_q, p_niveau, null, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, p_parts,
                                 pg_temp.ordre(p_f, p_q, p_niveau, null, p_ligne), (select i.chantier_id from public.factures_identite i where i.id = p_f),
                                 current_setting('app.utilisateur'))
$$;
-- aff_bon(...) : affecter un bon de livraison comme l'écran.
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
-- hors(sql) : une requête DE PRÉPARATION jouée par le propriétaire, déclencheurs des tables de chantiers coupés (terminer, archiver un chantier). Base jetable seulement.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  alter table public.chantiers disable trigger user;
  execute p_sql;
  alter table public.chantiers enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
-- La part d'une facture sur un endroit, lue dans v_td_factures_chantiers : « chantier:montant » par rangée (chantier = le nom de test : A, B…, ou le mot).
create or replace function pg_temp.parts(p_f uuid) returns text language sql as $$
  select string_agg(coalesce((select split_part(p.nom, '/', 2) from p103 p where p.id = v.chantier_id), v.chantier) || ':' || coalesce(v.montant_ht::text, '-'), ' '
                    order by coalesce((select split_part(p.nom, '/', 2) from p103 p where p.id = v.chantier_id), v.chantier))
    from public.v_td_factures_chantiers v where v.facture_id = p_f
$$;
-- memes(nouvelle, ancienne, quoi) : même résultat (except all dans les deux sens). Rend le nombre de lignes de la nouvelle.
create or replace function pg_temp.memes(p_nouvelle text, p_ancienne text, p_quoi text) returns bigint language plpgsql as $$
declare v_trop bigint; v_moins bigint; v_n bigint;
begin
  execute format('select count(*) from (select * from %s except all select * from %s) x', p_nouvelle, p_ancienne) into v_trop;
  execute format('select count(*) from (select * from %s except all select * from %s) x', p_ancienne, p_nouvelle) into v_moins;
  execute format('select count(*) from %s', p_nouvelle) into v_n;
  if v_trop <> 0 or v_moins <> 0 then
    raise exception '% : % et % diffèrent (en trop %, en moins %)', p_quoi, p_nouvelle, p_ancienne, v_trop, v_moins;
  end if;
  return v_n;
end $$;
-- Les six vues remplacées, et leur copie d'avant 103.
create temp table six (vue text primary key, ancienne text);
insert into six values ('v_budget_chantiers', 'pg_temp.ancien_budget'), ('v_depense_article_chantier', 'pg_temp.ancien_depense_article'),
  ('v_td_chantiers', 'pg_temp.ancien_chantiers'), ('v_td_depenses_mois_chantier', 'pg_temp.ancien_depenses_mois'), ('v_td_pareto_chantiers', 'pg_temp.ancien_pareto'),
  ('v_td_sans_chantier', 'pg_temp.ancien_sans_chantier');
grant select on six to public;
-- six_memes(quoi) : les six vues rendent exactement les mêmes rangées que leur copie d'avant 103 ; rend le nombre total de rangées comparées.
create or replace function pg_temp.six_memes(p_quoi text) returns bigint language plpgsql as $$
declare r record; v_n bigint := 0;
begin
  for r in select * from six order by vue loop
    v_n := v_n + pg_temp.memes('public.' || r.vue, r.ancienne, p_quoi || ', ' || r.vue);
  end loop;
  return v_n;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les vues d'avant 103 (103-revenir.sql), gardées et recopiées ; puis 103 réinstallée
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- 221 redéfinit ces vues après 103 : la comparaison « mot pour mot » porte sur les définitions de 103. On retire 221, puis 103 les réécrit telles quelles.
\ir ../scripts/221-revenir.sql
\ir ../migrations/103_chiffres_par_parts.sql
create temp table defs_103 as
  select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in (select vue from six);
create temp table types_103 as
  select c.relname::text as vue, a.attnum, a.attname::text as colonne, format_type(a.atttypid, a.atttypmod) as type
    from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where n.nspname = 'public' and c.relname in (select vue from six);
create temp table prix_103 as select pg_get_viewdef('public.v_td_prix_lignes'::regclass) as lignes, pg_get_viewdef('public.v_prix_articles'::regclass) as articles;
\ir ../scripts/103-revenir.sql
create temp table defs_avant as
  select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in (select vue from six);
create temp table types_avant as
  select c.relname::text as vue, a.attnum, a.attname::text as colonne, format_type(a.atttypid, a.atttypmod) as type
    from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where n.nspname = 'public' and c.relname in (select vue from six);
grant select on defs_103, types_103, prix_103, defs_avant, types_avant to public;
do $$
declare r record;
begin
  perform pg_temp.egal((select count(*)::int from defs_avant), 6, 'AF2.15 : 103-revenir.sql remet les six vues');
  perform pg_temp.egal(to_regclass('public.v_td_factures_chantiers') is null and to_regclass('public.v_factures_destinations') is null
                       and to_regclass('public.v_factures_affectees') is null, true, 'AF2.15 : 103-revenir.sql retire les trois vues neuves');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_affectation_lignes', 'select') or has_table_privilege('indicateurs', 'public.v_affectation_lignes', 'select'),
                       false, 'AF2.15 : 103-revenir.sql reprend à n8n et aux indicateurs la lecture de v_affectation_lignes');
  perform pg_temp.egal((select count(*)::int from defs_avant a join defs_103 n using (vue) where a.def = n.def), 0, 'AF2.15 : les six vues d''avant 103 diffèrent bien de celles de 103');
  -- Les copies d'avant 103 (vues temporaires, droits de l'appelant).
  for r in select s.vue, s.ancienne, d.def from six s join defs_avant d using (vue) loop
    execute format('create view %s with (security_invoker = true) as %s', r.ancienne, r.def);
    execute format('grant select on %s to public', r.ancienne);
  end loop;
end $$;
\ir ../migrations/103_chiffres_par_parts.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_103 a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                    join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public') b using (vue) where a.def = b.def), 6,
                       'AF2.14 : 103 rejouée après son retour arrière : les six vues reviennent mot pour mot');
end $$;

-- ------------------------------------------------------------------ AF2.12 : colonnes et types identiques (précision comprise) ; vues de prix intactes
do $$
begin
  perform pg_temp.egal((select count(*)::int from (select * from types_avant except all select c.relname::text, a.attnum, a.attname::text, format_type(a.atttypid, a.atttypmod)
                                                     from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                                                    where n.nspname = 'public' and c.relname in (select vue from six)) x), 0,
                       'AF2.12 : nom, ordre et type de chaque colonne des six vues identiques avant et après 103');
  perform pg_temp.egal((select count(*)::int from types_avant), (select count(*)::int from types_103), 'AF2.12 : autant de colonnes avant et après 103');
  perform pg_temp.egal((select lignes = pg_get_viewdef('public.v_td_prix_lignes'::regclass) and articles = pg_get_viewdef('public.v_prix_articles'::regclass) from prix_103), true,
                       'AF2.10 : v_td_prix_lignes et v_prix_articles : définition inchangée par 103');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('v_factures_affectees', 'v_factures_destinations', 'v_td_factures_chantiers')
                          and c.relnamespace = 'public'::regnamespace and 'security_invoker=true' = any (c.reloptions)), 3, 'AF2.12 : les trois vues neuves sont security_invoker');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_td_factures_chantiers'::regclass and a.attnum > 0),
                       'facture_id,numero,fournisseur,fournisseur_affiche,statut,statut_fr,type_document,date_facture,date_ref,mois,created_at,date_decision,archivee_le,jours_attente,date_future,ou,chantier_id,chantier,sans_chantier,client,montant_ht,montant_facture_ht,partagee,affectee',
                       'AF2.12 : colonnes de v_td_factures_chantiers');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_factures_destinations'::regclass and a.attnum > 0),
                       'facture_id,ou,chantier_id,part_montant_ht,entiere,nb_destinations', 'AF2.12 : colonnes de v_factures_destinations');
  -- Aucune fonction dans la migration (tout est en vues) ; aucune fonction fenêtre dans les vues neuves.
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('v_factures_affectees', 'v_factures_destinations', 'v_td_factures_chantiers')
                          and c.relnamespace = 'public'::regnamespace and pg_get_viewdef(c.oid) ~* ' over \('), 0, 'AF2.12 : aucune fonction fenêtre dans les vues neuves');
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, fournisseurs, agence, chantiers
set role porte;
do $$
declare e text; v_s text; x record; c text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7100031' else '7100032' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('AG', x.agence_id);
    perform pg_temp.garder('FO', x.entreprise_id);
    foreach c in array array['X', 'Y', 'T', 'R', 'A', 'C', 'Q', 'V', 'W'] loop
      perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c || ' ' || e, null, 'Client ' || c, 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    -- B : budget de 20 € (18 € de parts = 90 % : « à surveiller », AF2.11).
    perform pg_temp.garder('B', public.creer_chantier('Chantier B ' || e, null, 'Client B2', 'Adresse', 20, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;

-- AF2.1 : le jeu SANS affectation (dans chaque espace) : avec chantier, sans chantier, avoir à lignes négatives et positives, facture de test (marquée et fournisseur
-- « TEST »), refusée, à valider, archivée, en-tête vide, en-tête différent de la somme des lignes, ligne vide, ligne sans montant, chantier terminé et archivé, date future.
do $$
declare e text; v uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    perform pg_temp.accepter(pg_temp.fa('J1', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100), pg_temp.id('X'));
    perform pg_temp.fa('J2', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);                                                    -- à valider, sans chantier
    perform pg_temp.accepter(pg_temp.fa('J3', jsonb_build_array(pg_temp.lg('Ciment', 1, -60), pg_temp.lg('Sable', 1, -40)), 100, 'avoir'), pg_temp.id('X'));
    perform pg_temp.accepter(pg_temp.fa('J4', jsonb_build_array(pg_temp.lg('Ciment', 1, 30)), 30, 'avoir'), pg_temp.id('Y'));
    v := pg_temp.fa('J5', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.accepter(v, pg_temp.id('X'));
    perform public.marquer_test_facture(v, true, current_setting('app.utilisateur'));
    perform pg_temp.accepter(pg_temp.fa('J6', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100, 'facture', 'TEST fournisseur'), pg_temp.id('X'));
    perform pg_temp.refuser(pg_temp.fa('J7', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100), pg_temp.id('X'));
    v := pg_temp.fa('J8', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.refuser(v, null);
    perform pg_temp.accepter(pg_temp.fa('J9', jsonb_build_array(pg_temp.lg('Ciment', 1, 70), pg_temp.lg('Sable', 1, 30)), null), pg_temp.id('Y'));     -- en-tête vide
    perform pg_temp.accepter(pg_temp.fa('J10', jsonb_build_array(pg_temp.lg('Ciment', 1, 50), pg_temp.lg('Sable', 1, 40)), 100), pg_temp.id('Y'));     -- en-tête ≠ lignes
    perform pg_temp.accepter(pg_temp.fa('J11', jsonb_build_array(pg_temp.lg('Ciment', 2, 100), pg_temp.lg('Palette', 1, null), pg_temp.lg('-', null, null)), 100), pg_temp.id('X'));
    perform pg_temp.accepter(pg_temp.fa('J12', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100), pg_temp.id('T'));
    perform pg_temp.accepter(pg_temp.fa('J13', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100), pg_temp.id('R'));
    perform pg_temp.accepter(pg_temp.fa('J14', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100, 'facture', 'Fournisseur A', 40), pg_temp.id('X'));  -- date future
    perform pg_temp.fa('J15', null, 100);                                                                                                -- sans ligne, à valider
    perform pg_temp.accepter(pg_temp.fa('J16', null, 80), null);                                                                         -- acceptée sans chantier ni ligne
  end loop;
end $$;
-- Le chantier T est terminé, R archivé, espace par espace (comme sur Cloud SQL, la sécurité par ligne de chantiers ne montre que l'espace en cours au propriétaire).
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.hors(format('update public.chantiers set statut = ''termine'' where id = %L', pg_temp.id('T')));
select pg_temp.hors(format('update public.chantiers set archive = true where id = %L', pg_temp.id('R')));
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.hors(format('update public.chantiers set statut = ''termine'' where id = %L', pg_temp.id('T')));
select pg_temp.hors(format('update public.chantiers set archive = true where id = %L', pg_temp.id('R')));
-- Un article rapproché (pour la quantité en unité de référence de v_depense_article_chantier).
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare e text; v_art uuid; v_ref uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    select a.id into v_art from public.articles_fournisseur a where a.designation = 'Ciment' and a.fournisseur_id = pg_temp.id('FO');
    perform pg_temp.egal(v_art is not null, true, 'préparation : l''article Ciment existe (' || e || ')');
    v_ref := public.creer_article_reference('Ciment de référence', 'sac', current_setting('app.utilisateur'));
    perform public.valider_rapprochement(v_art, v_ref, 1, current_setting('app.utilisateur'));
  end loop;
end $$;

-- ------------------------------------------------------------------ AF2.1 : égalité avant / après, jeu sans affectation (chaque espace, puis vue d'ensemble)
reset role;
do $$
declare e text; v_n bigint;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, 'migration');
    v_n := pg_temp.six_memes('AF2.1 (' || e || ')');
    perform pg_temp.egal(v_n > 30, true, 'AF2.1 : le jeu n''est pas vide (' || e || ', ' || v_n || ' rangées)');
  end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.six_memes('AF2.1 (rôle porte, espace-a)');
  -- Sans affectation : une seule rangée par facture, mêmes chantier, montant, sans_chantier et client que v_td_factures.
  perform pg_temp.egal((select count(*)::int from (
      select facture_id, chantier_id, chantier, sans_chantier, client, montant_ht from public.v_td_factures
      except all select facture_id, chantier_id, chantier, sans_chantier, client, montant_ht from public.v_td_factures_chantiers) x)
    + (select count(*)::int from (
      select facture_id, chantier_id, chantier, sans_chantier, client, montant_ht from public.v_td_factures_chantiers
      except all select facture_id, chantier_id, chantier, sans_chantier, client, montant_ht from public.v_td_factures) x), 0,
    'AF2.1 : sans affectation, v_td_factures_chantiers = v_td_factures (une rangée par facture)');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers where partagee or affectee or montant_ht is distinct from montant_facture_ht), 0,
                       'AF2.1 : sans affectation, ni partagée ni affectée, montant = montant de la facture');
end $$;

-- ------------------------------------------------------------------ AF2.16 : installation (103-avant, 103, 103-apres) sur le jeu sans partage : aucun écart
reset role;
\ir ../scripts/103-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/103-avant.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/103-avant.sql
\ir ../migrations/103_chiffres_par_parts.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/103-apres.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/103-apres.sql

-- ------------------------------------------------------------------ AF2.2 : des réponses qui ne changent pas le « où » : mêmes chiffres
set role porte;
do $$
declare e text; v uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    -- Catégories seulement (question « quoi ») : la facture reste sur le raccourci.
    perform pg_temp.aff(pg_temp.id('J1'), 'quoi', 'facture', null, 'categorie', null, 'materiaux');
    perform pg_temp.aff(pg_temp.id('J1'), 'quoi', 'ligne', pg_temp.lig(pg_temp.id('J1'), 1), 'categorie', null, 'outils');
    -- Une réponse de toute la facture posée par une personne, égale au chantier du cadre (chemin long) : J10 (en-tête ≠ lignes), J3 (avoir à lignes négatives).
    perform pg_temp.aff(pg_temp.id('J10'), 'ou', 'facture', null, 'chantier', pg_temp.id('Y'));
    perform pg_temp.aff(pg_temp.id('J3'), 'ou', 'facture', null, 'chantier', pg_temp.id('X'));
    -- (Une réponse de ligne égale à la valeur reprise n'est pas écrite : « même valeur qu'au-dessus = pas d'exception », 100.)
    -- J11 (ligne vide et ligne sans montant) et J9 (en-tête vide) : toute la facture sur son chantier.
    perform pg_temp.aff(pg_temp.id('J11'), 'ou', 'facture', null, 'chantier', pg_temp.id('X'));
    perform pg_temp.aff(pg_temp.id('J9'), 'ou', 'facture', null, 'chantier', pg_temp.id('Y'));
    -- J4 (avoir à lignes positives) : la ligne posée sur Stock, puis remise sur « Comme au-dessus » (la facture reste affectée : chemin long).
    perform pg_temp.aff(pg_temp.id('J4'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('J4'), 1), 'stock');
    perform pg_temp.aff(pg_temp.id('J4'), 'ou', 'ligne', pg_temp.lig(pg_temp.id('J4'), 1), 'comme_au_dessus');
    -- J16 (acceptée, sans chantier ni ligne) : « à choisir » posé par une personne.
    perform pg_temp.aff(pg_temp.id('J16'), 'ou', 'facture', null, 'a_choisir');
    -- Miroir du cadre (origine = cadre_chantier) : J2 (à valider) reçoit une réponse d'une personne sur X, puis passe sur Y par le cadre « Chantier » : le miroir écrit sa copie.
    perform pg_temp.aff(pg_temp.id('J2'), 'ou', 'facture', null, 'chantier', pg_temp.id('X'));
    update public.factures set chantier_id = pg_temp.id('Y') where id = pg_temp.id('J2');
  end loop;
end $$;
reset role;
do $$
declare e text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, 'migration');
    perform pg_temp.egal((select count(*)::int from public.affectations_achats a where a.espace_id = e and a.origine = 'cadre_chantier' and a.facture_id = pg_temp.id('J2')), 1,
                         'AF2.2 : (préparation : le miroir du cadre a écrit sa copie, ' || e || ')');
    perform pg_temp.egal((select count(*)::int from public.v_factures_affectees m join public.factures_identite i on i.id = m.facture_id where i.espace_id = e), 7, 'AF2.2 : (préparation : sept factures affectées à la main, ' || e || ')');
    perform pg_temp.six_memes('AF2.2 (' || e || ')');
  end loop;
end $$;

-- ------------------------------------------------------------------ AF2.3 : les deux chemins donnent le même total (chemin long forcé sur TOUTES les factures)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  -- Pour chaque facture dont l'en-tête est lu : somme des parts de v_affectation_lignes = montant de l'en-tête, au centime, même chantier que le raccourci.
  perform pg_temp.egal((select string_agg(f.numero, ', ') from public.factures f
                         where f.montant_ht is not null
                           and ((select sum(v.part_montant_ht) from public.v_affectation_lignes v where v.facture_id = f.id) is distinct from f.montant_ht
                                or exists (select 1 from public.v_affectation_lignes v where v.facture_id = f.id and v.chantier_id is distinct from f.chantier_id))),
                       null::text, 'AF2.3 : chemin long = raccourci (montant et chantier), factures');
  -- En-tête vide (J9, affectée à la main) : v_affectation_lignes rend la somme des lignes, mais les chiffres rendent un montant VIDE (non compté), comme le raccourci.
  perform pg_temp.egal((select sum(v.part_montant_ht) from public.v_affectation_lignes v where v.facture_id = pg_temp.id('J9')), 100.00, 'AF2.3 : J9, somme des lignes');
  perform pg_temp.egal((select string_agg(coalesce(v.montant_ht::text, '-') || ':' || v.affectee::text, ' ') from public.v_td_factures_chantiers v where v.facture_id = pg_temp.id('J9')),
                       '-:true', 'AF2.3 / AF2.21 : en-tête vide, facture affectée : montant vide (jamais 0)');
  perform pg_temp.egal((select v.montant_ht from public.v_td_factures v where v.facture_id = pg_temp.id('J9')), null::numeric, 'AF2.3 : en-tête vide, raccourci : vide');
end $$;

-- ------------------------------------------------------------------ Les cas partagés (chaque espace) ; photos « avant partage » des vues qui suivent
reset role;
-- (Photos prises sous le rôle porte, espace-a : le propriétaire, superutilisateur en mode normal, verrait les deux espaces.)
create temp table sans_avant as select * from public.v_td_sans_chantier with no data;
grant select, insert on sans_avant to public;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
insert into sans_avant select * from public.v_td_sans_chantier;
do $$
declare e text; v uuid; l1 uuid; a uuid; b uuid; c uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    a := pg_temp.id('A'); b := pg_temp.id('B'); c := pg_temp.id('C');
    -- P4 (AF2.4) : 100 € HT, chantier A sur toute la facture ; ligne 1 = 10 sacs, 60 €, partagée A 3 / B 3 / Stock 4 ; ligne 2 = 40 € (reprend A).
    v := pg_temp.fa('P4', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 3), pg_temp.part('chantier', b, 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.accepter(v, a);
    -- P5 (AF2.5, reste D-AF-7) : en-tête 100 €, lignes 90 € (ligne 1 de 50 € sur C, ligne 2 de 40 € reprend Q).
    v := pg_temp.fa('P5', jsonb_build_array(pg_temp.lg('Gravier', 1, 50), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', c);
    perform pg_temp.accepter(v, pg_temp.id('Q'));
    -- P6 (AF2.6, arrondi) : une ligne de 100 € pour 3 unités partagée 1 / 1 / 1 sur A, C, Q (facture à valider, chantier Q).
    v := pg_temp.fa('P6', jsonb_build_array(pg_temp.lg('Gravier', 3, 100)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 1), pg_temp.part('chantier', c, 1), pg_temp.part('chantier', pg_temp.id('Q'), 1)));
    -- P7 et P7N (AF2.7) : avoirs de 100 € partagés comme P4, lignes lues en positif (P7) et en négatif (P7N), sur les chantiers V (cadre) et W.
    v := pg_temp.fa('P7', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100, 'avoir');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', pg_temp.id('V'), 3), pg_temp.part('chantier', pg_temp.id('W'), 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.accepter(v, pg_temp.id('V'));
    v := pg_temp.fa('P7N', jsonb_build_array(pg_temp.lg('Ciment', 10, -60), pg_temp.lg('Sable', 1, -40)), 100, 'avoir');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', pg_temp.id('V'), 3), pg_temp.part('chantier', pg_temp.id('W'), 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.accepter(v, pg_temp.id('V'));
    -- P8 (AF2.8) : 140 €, sans chantier, acceptée : ligne 1 (10 €) Aucun chantier, ligne 2 (60 €) Stock, ligne 3 rien (à choisir), ligne 4 partagée puis quantité corrigée (partage à revoir).
    v := pg_temp.fa('P8', jsonb_build_array(pg_temp.lg('Ciment', 1, 10), pg_temp.lg('Sable', 1, 60), pg_temp.lg('Gravier', 1, 30), pg_temp.lg('Palette', 4, 40)), 140);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'aucun');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 2), 'stock');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 4), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 2), pg_temp.part('chantier', c, 2)));
    perform public.corriger_ligne(pg_temp.lig(v, 4), 'ligne_quantite', '3', false, 'erreur_de_lecture', current_setting('app.utilisateur'));
    perform pg_temp.accepter(v, null);
    -- P9 (AF2.9) : la même facture partagée (A 3 / B 3 / Stock 4) : à valider (P9V), refusée (P9R), de test marquée (P9T), d'un fournisseur « TEST » (P9F).
    v := pg_temp.fa('P9V', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 3), pg_temp.part('chantier', b, 3), pg_temp.part('stock', null, 4)));
    update public.factures set chantier_id = c where id = v;
    v := pg_temp.fa('P9R', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 3), pg_temp.part('chantier', b, 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.refuser(v, a);
    v := pg_temp.fa('P9T', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 3), pg_temp.part('chantier', b, 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.accepter(v, a);
    perform public.marquer_test_facture(v, true, current_setting('app.utilisateur'));
    v := pg_temp.fa('P9F', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 1, 40)), 100, 'facture', 'TEST fournisseur');
    perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null,
                        jsonb_build_array(pg_temp.part('chantier', a, 3), pg_temp.part('chantier', b, 3), pg_temp.part('stock', null, 4)));
    perform pg_temp.accepter(v, a);
  end loop;
end $$;

-- ------------------------------------------------------------------ AF2.4 à AF2.9 (espace-a, rôle porte)
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v uuid := pg_temp.id('P4'); a uuid := pg_temp.id('A'); b uuid := pg_temp.id('B'); v_mois date;
begin
  select mois into v_mois from public.v_td_factures where facture_id = v;
  -- AF2.4 : 58 / 18 / 24.
  perform pg_temp.egal(pg_temp.parts(v), 'A:58.00 B:18.00 Stock:24.00', 'AF2.4 : parts de P4 dans v_td_factures_chantiers');
  perform pg_temp.egal((select sum(montant_ht) from public.v_td_factures_chantiers where facture_id = v), 100.00, 'AF2.4 : la somme des rangées = 100');
  perform pg_temp.egal((select montant_ht from public.v_td_factures where facture_id = v), 100.00, 'AF2.4 : v_td_factures inchangée (100)');
  perform pg_temp.egal((select bool_and(partagee) and bool_and(affectee) and bool_and(montant_facture_ht = 100) from public.v_td_factures_chantiers where facture_id = v), true,
                       'AF2.4 : partagee, affectee, montant de la facture');
  perform pg_temp.egal((select accepte_ht from public.v_td_chantiers where chantier_id = a), 58.00, 'AF2.4 : v_td_chantiers A accepte_ht');
  perform pg_temp.egal((select accepte_ht from public.v_td_chantiers where chantier_id = b), 18.00, 'AF2.4 : v_td_chantiers B accepte_ht');
  -- v_budget_chantiers lit « factures » sans le filtre des fournisseurs « TEST… » (comme avant 103) : P9F (fournisseur TEST, même partage) y compte aussi.
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = a), 58.00 + 58.00, 'AF2.4 : v_budget_chantiers A engage_ht (P4 58 + P9F 58)');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = b), 18.00 + 18.00, 'AF2.4 : v_budget_chantiers B engage_ht (P4 18 + P9F 18)');
  perform pg_temp.egal((select string_agg(chantier || ':' || total_ht || ':' || nb_factures, ' ' order by chantier) from public.v_td_depenses_mois_chantier
                         where mois = v_mois and (chantier_id in (a, b) or chantier = 'Stock')),
                       'Chantier A espace-a:58.00:1 Chantier B espace-a:18.00:1 Stock:36.00:4', 'AF2.4 : v_td_depenses_mois_chantier (Stock : P4 24, avoirs P7 et P7N −24 chacun, P8 60)');
  perform pg_temp.egal((select string_agg(nom || ':' || montant_ht, ' ' order by rang) from public.v_td_pareto_chantiers where chantier_id in (a, b) or nom = 'Stock'),
                       'Chantier A espace-a:58.00 Stock:36.00 Chantier B espace-a:18.00', 'AF2.4 : v_td_pareto_chantiers (A, Stock, B)');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers where facture_id = v and sans_chantier), 0,
                       'AF2.4 : P4 ne compte pas dans « Sans chantier » (Stock est une réponse donnée ; v_td_sans_chantier : AF2.8)');
  -- AF2.5 : reste.
  perform pg_temp.egal(pg_temp.parts(pg_temp.id('P5')), 'C:50.00 Q:50.00', 'AF2.5 : en-tête 100, lignes 90 : C = 50, Q = 40 + 10');
  -- AF2.6 : arrondi.
  perform pg_temp.egal(pg_temp.parts(pg_temp.id('P6')), 'A:33.33 C:33.33 Q:33.34', 'AF2.6 : 33,33 / 33,33 / 33,34');
end $$;
do $$
declare a uuid := pg_temp.id('A'); b uuid := pg_temp.id('B'); c uuid := pg_temp.id('C'); q uuid := pg_temp.id('Q'); v_p8 uuid := pg_temp.id('P8');
begin
  -- AF2.7 : avoirs partagés, lignes lues en positif et en négatif : −58 / −18 / −24.
  perform pg_temp.egal(pg_temp.parts(pg_temp.id('P7')), 'Stock:-24.00 V:-58.00 W:-18.00', 'AF2.7 : avoir partagé (lignes positives)');
  perform pg_temp.egal(pg_temp.parts(pg_temp.id('P7N')), 'Stock:-24.00 V:-58.00 W:-18.00', 'AF2.7 : avoir partagé (lignes lues en négatif)');
  perform pg_temp.egal((select sum(montant_ht) from public.v_td_factures_chantiers where facture_id = pg_temp.id('P7N')),
                       (select montant_ht from public.v_td_factures where facture_id = pg_temp.id('P7N')), 'AF2.7 : somme des parts = −100 (v_td_factures)');
  -- AF2.8 : seules les parts « à choisir » sont « sans chantier » ; Stock et Aucun chantier à leur nom ; partage à revoir → Sans chantier.
  perform pg_temp.egal(pg_temp.parts(v_p8), 'Aucun chantier:10.00 Sans chantier:70.00 Stock:60.00', 'AF2.8 : P8 (Aucun chantier 10, Stock 60, à choisir 30 + partage à revoir 40)');
  perform pg_temp.egal((select string_agg(ou || ':' || sans_chantier::text, ' ' order by ou) from public.v_td_factures_chantiers where facture_id = v_p8),
                       'a_choisir:true aucun:false stock:false', 'AF2.8 : sans_chantier seulement pour « à choisir »');
  perform pg_temp.egal((select nb_factures from public.v_td_sans_chantier) - (select nb_factures from sans_avant), 1, 'AF2.8 : v_td_sans_chantier : une facture de plus (P8)');
  perform pg_temp.egal((select montant_accepte_ht from public.v_td_sans_chantier) - (select montant_accepte_ht from sans_avant), 70.00, 'AF2.8 : v_td_sans_chantier : 70 € acceptés de plus');
  perform pg_temp.egal((select sum(montant_ht) from public.v_td_factures_chantiers where facture_id = v_p8), 140.00, 'AF2.8 : l''argent ne disparaît pas (140)');
  -- AF2.9 : à valider → en attente sur le bon chantier ; refusée et facture de test : nulle part.
  perform pg_temp.egal((select en_attente_ht from public.v_td_chantiers where chantier_id = a), 33.33 + 18.00, 'AF2.9 : en attente A (P6 33,33 + P9V 18)');
  perform pg_temp.egal((select en_attente_ht from public.v_td_chantiers where chantier_id = b), 18.00, 'AF2.9 : en attente B (P9V 18)');
  perform pg_temp.egal((select en_attente_ht from public.v_td_chantiers where chantier_id = c), 33.33 + 40.00, 'AF2.9 : en attente C (P6 33,33 + P9V 40, le cadre)');
  perform pg_temp.egal((select en_attente_ht from public.v_budget_chantiers where chantier_id = b), 18.00, 'AF2.9 : v_budget_chantiers en attente B');
  perform pg_temp.egal((select en_attente_ht from public.v_td_chantiers where chantier_id = q), 33.34, 'AF2.9 : en attente Q (P6 33,34)');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers where facture_id in (pg_temp.id('P9T'), pg_temp.id('P9F'))), 0,
                       'AF2.9 : factures de test (marquée, fournisseur TEST) : absentes de v_td_factures_chantiers');
  perform pg_temp.egal((select accepte_ht from public.v_td_chantiers where chantier_id = a), 58.00, 'AF2.9 : refusée et factures de test ne comptent pas pour A');
  perform pg_temp.egal((select string_agg(statut, ',') from (select distinct statut from public.v_td_factures_chantiers where facture_id = pg_temp.id('P9R')) x), 'refusee',
                       'AF2.9 : la refusée a ses rangées « refusee » (comptée nulle part)');
  -- AF2.10 : la vue par ligne. P4, ligne 1 (Ciment, rapprochée, coefficient 1) : A 18 € / 3 sacs, B 18 € / 3 sacs, Stock (chantier vide) 24 € / 4 sacs. v_depense_article_chantier
  -- lit « factures » sans le filtre des fournisseurs « TEST… » (comme avant 103) : P9F (même partage) y compte aussi, d'où le double.
  perform pg_temp.egal((select string_agg(d.chantier || ':' || d.depense_ht || ':' || round(d.quantite_unite_reference, 2) || ':' || d.nb_lignes, ' ' order by d.chantier)
                          from public.v_depense_article_chantier d where d.article_reference = 'Ciment de référence' and d.chantier_id in (a, b)),
                       'Chantier A espace-a:36.00:6.00:2 Chantier B espace-a:36.00:6.00:2', 'AF2.10 : v_depense_article_chantier, ligne 1 de P4 et P9F sur A et B (18 € / 3 sacs chacune)');
  -- Avoirs partagés : P7 (lignes positives) et P7N (lignes lues en négatif) : −18 € chacun sur W (la part, au signe de l'avoir, jamais remultipliée par le signe des lignes).
  perform pg_temp.egal((select d.depense_ht || ':' || d.nb_lignes from public.v_depense_article_chantier d where d.article_reference = 'Ciment de référence' and d.chantier_id = pg_temp.id('W')),
                       '-36.00:2', 'AF2.10 : avoirs partagés sur W : −18 € chacun');
  -- La rangée « chantier vide » du Ciment (Stock, Aucun chantier, À choisir y sont ensemble, comme « sans chantier » avant 103), part par part :
  -- P4 Stock + 24 € / 4 sacs ; P9F (même partage) + 24 € / 4 sacs ; P8 Aucun chantier + 10 € / 1 sac ; avoirs P7 − 24 € / − 4 sacs et P7N − 24 € / + 4 sacs (la quantité
  -- d'un avoir à lignes négatives garde la formule de 036) ; P9T (facture de test) absente. Total : 10 € / 9 sacs / 5 lignes.
  perform pg_temp.egal((select d.depense_ht || ':' || round(d.quantite_unite_reference, 2) || ':' || d.nb_lignes from public.v_depense_article_chantier d
                         where d.article_reference = 'Ciment de référence' and d.chantier_id is null),
                       '10.00:9.00:5', 'AF2.10 : rangée « chantier vide » du Ciment : P4 Stock 24 € / 4 sacs, P9F 24 / 4, P8 Aucun 10 / 1, avoirs P7 − 24 / − 4 et P7N − 24 / + 4');
  -- Rien ne se perd : toute la vue par ligne = l'ancien calcul des factures NON affectées + les parts des lignes (rangées « ligne » de v_affectation_lignes) des factures
  -- affectées, acceptées, hors factures de test (au signe de l'en-tête : « − part » pour un avoir).
  perform pg_temp.egal((select sum(d.depense_ht) from public.v_depense_article_chantier d),
                       (select coalesce(sum(case when f.type_document = 'avoir' then - l.montant_ht * coalesce(nullif(sign(f.lignes_somme_ht), 0), 1) else l.montant_ht end), 0)
                          from public.lignes_facture l join public.factures f on f.id = l.facture_id
                         where f.statut = 'acceptee' and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
                           and not exists (select 1 from public.v_factures_affectees m where m.facture_id = f.id))
                       + (select coalesce(sum(case when f.type_document = 'avoir' then - p.part_montant_ht else p.part_montant_ht end), 0)
                            from public.v_affectation_lignes p join public.factures f on f.id = p.facture_id
                           where p.rangee = 'ligne' and f.statut = 'acceptee' and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
                             and exists (select 1 from public.v_factures_affectees m where m.facture_id = f.id)
                             and exists (select 1 from public.lignes_facture l where l.id = p.ligne_id)),
                       'AF2.10 : la vue par ligne = ancien calcul (non affectées) + parts « ligne » de v_affectation_lignes (affectées) : rien ne se perd');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes p join public.factures f on f.id = p.facture_id
                         where p.rangee = 'ligne' and f.statut = 'acceptee' and exists (select 1 from public.v_factures_affectees m where m.facture_id = f.id)) > 0, true,
                       'AF2.10 : (des parts « ligne » sont bien comparées)');
end $$;

-- ------------------------------------------------------------------ AF2.21 : une part au montant vide reste vide (jamais 0) ; rien ne disparaît
do $$
declare v uuid;
begin
  v := pg_temp.fa('N1', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Palette', 1, null)), 100);
  perform pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 2), 'stock');
  perform pg_temp.accepter(v, pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.parts(v), 'Stock:- X:100.00', 'AF2.21 : la part Stock d''une ligne sans montant reste vide, jamais 0');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers where facture_id = v), 2, 'AF2.21 : la rangée au montant vide reste');
end $$;

-- ------------------------------------------------------------------ AF2.11 : les vues qui suivent (v_td_chantiers_en_cours, _a_surveiller, v_td_resume_jour, v_td_pareto_resume)
do $$
declare a uuid := pg_temp.id('A'); b uuid := pg_temp.id('B');
begin
  perform pg_temp.egal((select accepte_ht || ':' || niveau from public.v_td_chantiers_en_cours where chantier_id = a), '58.00:ok', 'AF2.11 : v_td_chantiers_en_cours suit (A 58)');
  perform pg_temp.egal((select accepte_ht || ':' || pct_budget_consomme || ':' || niveau from public.v_td_chantiers_en_cours where chantier_id = b), '18.00:90.0:a_surveiller',
                       'AF2.11 : B (budget 20 €) : 18 € = 90 %, à surveiller');
  perform pg_temp.egal((select noms like '%Chantier B espace-a%' from public.v_td_chantiers_a_surveiller), true, 'AF2.11 : v_td_chantiers_a_surveiller nomme B');
  perform pg_temp.egal((select phrase_chantiers like '%Chantier B espace-a%' from public.v_td_resume_jour), true, 'AF2.11 : v_td_resume_jour (phrase des chantiers à 90 %) nomme B');
  perform pg_temp.egal((select n from public.v_td_pareto_resume where axe = 'chantiers'), (select count(*)::int from public.v_td_pareto_chantiers),
                       'AF2.11 : v_td_pareto_resume suit v_td_pareto_chantiers (Stock compris)');
  perform pg_temp.egal((select count(*)::int from public.v_td_pareto_chantiers where nom = 'Stock'), 1, 'AF2.11 : (Stock a son rang)');
end $$;

-- ------------------------------------------------------------------ AF2.13 : droits et isolement (vraie lecture sous chaque rôle, une facture partagée dans chaque espace)
reset role;
do $$
declare r text; v text;
begin
  foreach r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_affectation_lignes', 'select'), true, 'AF2.13 : ' || r || ' lit v_affectation_lignes (la chaîne l''exige)');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_affectation_lignes', 'insert') or has_table_privilege(r, 'public.v_affectation_lignes', 'update')
                         or has_table_privilege(r, 'public.v_affectation_lignes', 'delete'), false, 'AF2.13 : ' || r || ' : lecture SEULE de v_affectation_lignes');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_affectation_endroits', 'select'), false, 'AF2.13 : ' || r || ' ne lit pas v_affectation_endroits');
    perform pg_temp.egal(has_function_privilege(r, 'public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)', 'execute'), false,
                         'AF2.13 : ' || r || ' n''appelle pas affecter_facture');
  end loop;
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_affectation_lignes', 'select'), false, 'AF2.13 : ' || r || ' ne lit pas v_affectation_lignes');
  end loop;
  foreach v in array array['v_factures_affectees', 'v_factures_destinations', 'v_td_factures_chantiers', 'v_affectation_lignes'] loop
    perform pg_temp.egal((select count(*)::int from pg_class c, aclexplode(c.relacl) x where c.oid = ('public.' || v)::regclass and x.grantee = 0), 0, 'AF2.13 : public n''a rien sur ' || v);
  end loop;
end $$;
create or replace function pg_temp.tout_lire(p_role text, p_espace text) returns text language plpgsql as $$
declare v text; v_n bigint; v_dit text := '';
begin
  execute format('set role %I', p_role);
  perform pg_temp.entrer(p_espace, case p_role when 'robot_reflets' then 'n8n' else 'lecture@exemple.test' end);
  foreach v in array array['v_budget_chantiers', 'v_depense_article_chantier', 'v_td_chantiers', 'v_td_depenses_mois_chantier', 'v_td_pareto_chantiers', 'v_td_sans_chantier',
                           'v_td_chantiers_en_cours', 'v_td_chantiers_a_surveiller', 'v_td_resume_jour', 'v_td_pareto_resume',
                           'v_factures_affectees', 'v_factures_destinations', 'v_td_factures_chantiers'] loop
    execute format('select count(*) from public.%I', v) into v_n;
    if v_n = 0 then v_dit := v_dit || ' ' || v || ' vide'; end if;
  end loop;
  reset role;
  return nullif(btrim(v_dit), '');
end $$;
grant execute on function pg_temp.tout_lire(text, text) to public;
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(pg_temp.tout_lire(r, 'espace-a'), null::text, 'AF2.13 : ' || r || ' lit les treize vues (espace-a)');
    perform pg_temp.egal(pg_temp.tout_lire(r, 'espace-b'), null::text, 'AF2.13 : ' || r || ' lit les treize vues (espace-b)');
  end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers v join p103 p on p.id = v.facture_id where p.nom like 'espace-b/%'), 0,
                       'AF2.13 : espace-a ne voit aucune part de espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_factures_destinations v join p103 p on p.id = v.facture_id where p.nom like 'espace-b/%'), 0,
                       'AF2.13 : espace-a ne voit aucune destination de espace-b');
end $$;
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.parts(pg_temp.id('P4')), 'A:58.00 B:18.00 Stock:24.00', 'AF2.13 : espace-b a ses propres parts');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers v join p103 p on p.id = v.facture_id where p.nom like 'espace-a/%'), 0,
                       'AF2.13 : espace-b ne voit aucune part de espace-a');
end $$;
reset role;
select pg_temp.entrer('', '');
do $$
begin
  set role porte;
  perform pg_temp.egal((select count(*)::int from public.v_td_factures_chantiers) + (select count(*)::int from public.v_factures_destinations), 0, 'AF2.13 : sans espace posé, rien');
  reset role;
end $$;

-- ------------------------------------------------------------------ AF2.16 (écart) et AF2.10 (prix) : avec des factures partagées, 103-apres voit l'écart ; les vues de prix ne bougent pas
create temp table prix_lignes_103 (like public.v_td_prix_lignes);
create temp table prix_articles_103 (like public.v_prix_articles);
grant select, insert on prix_lignes_103, prix_articles_103 to public;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
insert into prix_lignes_103 select * from public.v_td_prix_lignes;
insert into prix_articles_103 select * from public.v_prix_articles;
reset role;
\ir ../scripts/103-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.memes('public.v_td_prix_lignes', 'prix_lignes_103', 'AF2.10 : v_td_prix_lignes avec et sans 103') > 0, true, 'AF2.10 : (v_td_prix_lignes non vide)');
  perform pg_temp.egal(pg_temp.memes('public.v_prix_articles', 'prix_articles_103', 'AF2.10 : v_prix_articles avec et sans 103') > 0, true, 'AF2.10 : (v_prix_articles non vide)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/103-avant.sql
\ir ../migrations/103_chiffres_par_parts.sql
select pg_temp.entrer('espace-a', 'migration');
\set ON_ERROR_STOP 0
\ir ../scripts/103-apres.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '103 : résultat différent, espace espace-a :%v_td_chantiers (en trop %') as ecart_refuse \gset
\if :ecart_refuse
\else
do $$ begin raise exception 'AF2.16 : avec des factures partagées, 103-apres.sql aurait dû s''arrêter sur « 103 : résultat différent »'; end $$;
\endif

-- ------------------------------------------------------------------ AF2.14 : rejeux (103 deux fois ; 100 puis 103 ; 006 et 036 puis 103)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/103_chiffres_par_parts.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_103 a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                    where c.relnamespace = 'public'::regnamespace) b using (vue) where a.def = b.def), 6, 'AF2.14 : 103 jouée deux fois : mêmes vues');
end $$;
\ir ../migrations/100_affectations_achats.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_affectation_lignes', 'select'), false,
                       'AF2.14 : (un rejeu de 100 reprend à n8n la lecture de v_affectation_lignes : d''où « rejouer 103 ensuite »)');
end $$;
\ir ../migrations/103_chiffres_par_parts.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_affectation_lignes', 'select') and has_table_privilege('indicateurs', 'public.v_affectation_lignes', 'select'), true,
                       'AF2.14 : 100 puis 103 : les droits reviennent');
  perform pg_temp.egal(pg_temp.tout_lire('robot_reflets', 'espace-a'), null::text, 'AF2.14 : 100 puis 103 : n8n lit les vues de chiffres');
end $$;
-- 006 puis 036 rejouées : les six vues redeviennent EXACTEMENT celles que 103-revenir.sql remet (preuve du « mot pour mot ») ; puis 103 les remplace de nouveau.
\ir ../migrations/006_vues.sql
\ir ../migrations/036_facture_test.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_avant a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                      where c.relnamespace = 'public'::regnamespace) b using (vue) where a.def = b.def), 6,
                       'AF2.14 / AF2.15 : 103-revenir.sql remet mot pour mot les six vues de 006 et 036');
end $$;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/103_chiffres_par_parts.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_103 a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                    where c.relnamespace = 'public'::regnamespace) b using (vue) where a.def = b.def), 6,
                       'AF2.14 : 006 et 036 puis 103 : les six vues de 103 reviennent');
  perform pg_temp.egal(pg_temp.tout_lire('indicateurs', 'espace-a'), null::text, 'AF2.14 : 006 et 036 puis 103 : les indicateurs lisent les vues');
end $$;

-- ------------------------------------------------------------------ AF2.15 : retour arrière ; 100-revenir avec 103 installée retire 103 d'abord ; tout se réinstalle
reset role;
\ir ../scripts/103-revenir.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from defs_avant a join (select c.relname::text as vue, pg_get_viewdef(c.oid) as def from pg_class c
                                                                      where c.relnamespace = 'public'::regnamespace) b using (vue) where a.def = b.def), 6,
                       'AF2.15 : 103-revenir.sql redonne les vues d''avant');
  perform pg_temp.egal(to_regclass('public.v_td_factures_chantiers') is null and to_regclass('public.v_factures_destinations') is null
                       and to_regclass('public.v_factures_affectees') is null, true, 'AF2.15 : les trois vues neuves sont retirées');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_affectation_lignes', 'select'), false, 'AF2.15 : le droit ajouté est repris');
end $$;
\ir ../scripts/103-revenir.sql
\ir ../migrations/103_chiffres_par_parts.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/100-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regclass('public.v_factures_destinations') is null, true, 'AF2.15 : 100-revenir.sql, 103 installée : 103-revenir joué d''abord');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_affectation_lignes', 'select'), false, 'AF2.15 : 100-revenir.sql a fait son travail');
end $$;

-- ------------------------------------------------------------------ AF2.8 (suite) : les bons de livraison. BL3 (acceptée, cadre BA) : son bon BL-1 sur le chantier BB.
-- BL2 (à valider : une facture décidée ne se relit plus) : son bon BL-1 sur BB, puis ce bon rendu ORPHELIN (lignes relues pendant un retour arrière de 100 : seule voie
-- depuis D-AF-10, voir AF1) ; BL2 est ensuite acceptée sur BA : le bon orphelin ne s'applique plus à aucune ligne.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/103_chiffres_par_parts.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v uuid; ba uuid; bb uuid;
begin
  ba := pg_temp.garder('BA', public.creer_chantier('Chantier BA espace-a', null, 'Client BA', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  bb := pg_temp.garder('BB', public.creer_chantier('Chantier BB espace-a', null, 'Client BB', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  -- BL3 : acceptée sur BA, BL-1 (Tuile 30 + Brique 20) sur BB.
  v := pg_temp.fa('BL3', jsonb_build_array(pg_temp.lg('Tuile BL3', 1, 30), pg_temp.lg('Brique BL3', 1, 20), pg_temp.lg('Gravier BL3', 1, 30), pg_temp.lg('Planche BL3', 1, 20)), 100,
                  'facture', 'Fournisseur A', 0, jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 4)));
  perform pg_temp.accepter(v, ba);
  perform pg_temp.egal(pg_temp.aff_bon(v, 'BL-1', 'chantier', bb) ->> 'resultat', 'ecrit', 'AF2.8 bons : (BL3, BL-1 sur le chantier BB)');
  perform pg_temp.egal(pg_temp.parts(v), 'BA:50.00 BB:50.00', 'AF2.8 bons : v_td_factures_chantiers : BL-1 (50 €) sur BB, BL-2 (50 €) hérite du cadre BA');
  perform pg_temp.egal((select bool_and(partagee and affectee) from public.v_td_factures_chantiers where facture_id = v), true, 'AF2.8 bons : partagée et affectée');
  perform pg_temp.egal((select string_agg(split_part(d.chantier, ' ', 2) || ':' || d.designation_fournisseur || ':' || d.depense_ht, ' ' order by d.chantier, d.designation_fournisseur)
                          from public.v_depense_article_chantier d where d.designation_fournisseur like '% BL3'),
                       'BA:Gravier BL3:30.00 BA:Planche BL3:20.00 BB:Brique BL3:20.00 BB:Tuile BL3:30.00', 'AF2.8 bons : v_depense_article_chantier : les lignes de BL-1 sur BB');
  perform pg_temp.egal((select accepte_ht from public.v_td_chantiers where chantier_id = bb), 50.00, 'AF2.8 bons : accepté BB 50 €');
  -- BL2 : à valider, sans cadre, BL-1 sur BB.
  v := pg_temp.fa('BL2', jsonb_build_array(pg_temp.lg('Tuile BL', 1, 30), pg_temp.lg('Brique BL', 1, 20), pg_temp.lg('Gravier BL', 1, 30), pg_temp.lg('Planche BL', 1, 20)), 100,
                  'facture', 'Fournisseur A', 0, jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 4)));
  perform pg_temp.egal(pg_temp.aff_bon(v, 'BL-1', 'chantier', bb) ->> 'resultat', 'ecrit', 'AF2.8 bons : (BL2, BL-1 sur le chantier BB)');
  perform pg_temp.egal(pg_temp.parts(v), 'BB:50.00 Sans chantier:50.00', 'AF2.8 bons : BL2 à valider : BL-1 sur BB, BL-2 à choisir');
  perform pg_temp.egal((select en_attente_ht from public.v_td_chantiers where chantier_id = bb), 50.00, 'AF2.8 bons : en attente BB 50 € (BL2)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/100-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(pg_temp.id('BL2'), jsonb_build_array(pg_temp.lg('Tuile BL', 1, 30), pg_temp.lg('Brique BL', 1, 20), pg_temp.lg('Gravier BL', 1, 30),
                                                                               pg_temp.lg('Planche BL', 1, 20)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/103_chiffres_par_parts.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v uuid := pg_temp.id('BL2'); ba uuid := pg_temp.id('BA'); bb uuid := pg_temp.id('BB');
begin
  perform pg_temp.egal((select e.endroit_existe::text || ':' || e.reponse from public.v_affectation_endroits e where e.facture_id = v and e.niveau = 'bon' and e.bon_numero = 'BL-1'),
                       'false:chantier', 'AF2.8 bon orphelin : la réponse reste, « n''existe plus »');
  perform pg_temp.egal(pg_temp.parts(v), 'Sans chantier:100.00', 'AF2.8 bon orphelin : BL2 à valider : plus rien sur BB, toute la facture à choisir');
  perform pg_temp.accepter(v, ba);
  perform pg_temp.egal(pg_temp.parts(v), 'BA:100.00', 'AF2.8 bon orphelin : BL2 acceptée sur BA : v_td_factures_chantiers, toute la facture sur BA');
  perform pg_temp.egal((select (not partagee)::text || ':' || affectee::text from public.v_td_factures_chantiers where facture_id = v), 'true:true',
                       'AF2.8 bon orphelin : une seule rangée, toujours « affectée » (réponse d''une personne)');
  perform pg_temp.egal((select string_agg(split_part(d.chantier, ' ', 2) || ':' || d.designation_fournisseur || ':' || d.depense_ht, ' ' order by d.chantier, d.designation_fournisseur)
                          from public.v_depense_article_chantier d where d.designation_fournisseur like '% BL'),
                       'BA:Brique BL:20.00 BA:Gravier BL:30.00 BA:Planche BL:20.00 BA:Tuile BL:30.00', 'AF2.8 bon orphelin : v_depense_article_chantier : tout sur BA');
  perform pg_temp.egal((select accepte_ht || ':' || en_attente_ht from public.v_td_chantiers where chantier_id = bb), '50.00:0', 'AF2.8 bon orphelin : BB garde BL3 seulement');
end $$;
reset role;
