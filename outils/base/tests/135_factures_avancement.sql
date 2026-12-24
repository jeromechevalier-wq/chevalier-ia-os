-- 135 : L'AVANCEMENT DE CHAQUE FACTURE (migration 135, liste des factures). Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test et bob@exemple.test,
-- « Fournisseur A », chantiers « Chantier X… »). Exemples à 100 €. Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js ».
-- Ce qu'il prouve : (1) pour CHAQUE facture, chaque colonne de la vue égale un calcul écrit autrement sur v_affectation_lignes ; (2) les sommes attendues de dix cas
-- (les MÊMES cas et les mêmes pourcentages que tests/achatsfactures-avancement.test.js, qui joue la règle d'arrondi de l'écran) ; (3) un espace ne voit pas l'autre ;
-- (4) droits : porte seulement ; (5) le retour arrière puis la migration rejouée. Aides recopiées du test AF2 (fa, lg, aff, accepter, refuser).
\ir aides.inc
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
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;


-- ------------------------------------------------------------------ Le jeu : deux espaces, un fournisseur, une agence, un chantier
set role porte;
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7100031' else '7100032' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('AG', x.agence_id);
    perform pg_temp.garder('X', public.creer_chantier('Chantier X ' || e, null, 'Client X', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;

-- ecrit(réponse de affecter_facture, quoi) : le geste a bien été écrit (sinon le cas ne prouverait rien).
create or replace function pg_temp.ecrit(p jsonb, p_quoi text) returns void language plpgsql as $$
begin
  if p ->> 'resultat' is distinct from 'ecrit' then raise exception '135 préparation, % : geste non écrit : %', p_quoi, p; end if;
end $$;
-- ch(facture) : « rangées:reste:montants:total:fait » ; cat(facture) : « lignes:morceaux:reste:montants:total:fait » (vide = « - »).
create or replace function pg_temp.ch(p_f uuid) returns text language sql as $$
  select concat_ws(':', v.rangees, v.chantiers_reste, v.chantiers_montants, coalesce(v.chantiers_total_ht::text, '-'), coalesce(v.chantiers_fait_ht::text, '-'))
    from public.v_factures_avancement v where v.facture_id = p_f
$$;
create or replace function pg_temp.cat(p_f uuid) returns text language sql as $$
  select concat_ws(':', v.lignes, v.categories_morceaux, v.categories_reste, v.categories_montants, coalesce(v.categories_total_ht::text, '-'), coalesce(v.categories_fait_ht::text, '-'))
    from public.v_factures_avancement v where v.facture_id = p_f
$$;
-- ecarts() : nombre de factures de l'espace dont une colonne de la vue diffère d'un calcul écrit AUTREMENT (sous-requêtes par facture, morceaux par clé de texte).
create or replace function pg_temp.ecarts() returns bigint language sql as $$
  with rg as (select * from public.v_affectation_lignes),
       mor as (select r.facture_id, coalesce(r.ligne_id::text, 'facture') as cle, (r.rangee = 'ligne') as est_ligne, sum(r.part_montant_ht) as mt,
                      bool_or(coalesce(r.categorie, '') <> '' or r.categorie_utile is false) as faite
                 from rg r where r.rangee <> 'reste' group by 1, 2, 3),
       ref as (select f.facture_id,
                      (select count(*) from rg where rg.facture_id = f.facture_id)::integer as rangees,
                      (select count(*) from rg where rg.facture_id = f.facture_id and rg.ou = 'a_choisir')::integer as chantiers_reste,
                      (select count(*) from rg where rg.facture_id = f.facture_id and rg.part_montant_ht is not null)::integer as chantiers_montants,
                      (select sum(rg.part_montant_ht) from rg where rg.facture_id = f.facture_id) as chantiers_total_ht,
                      (select sum(rg.part_montant_ht) from rg where rg.facture_id = f.facture_id and rg.ou <> 'a_choisir') as chantiers_fait_ht,
                      (select count(*) from mor where mor.facture_id = f.facture_id and mor.est_ligne)::integer as lignes,
                      (select count(*) from mor where mor.facture_id = f.facture_id)::integer as categories_morceaux,
                      (select count(*) from mor where mor.facture_id = f.facture_id and not mor.faite)::integer as categories_reste,
                      (select count(*) from mor where mor.facture_id = f.facture_id and mor.mt is not null)::integer as categories_montants,
                      (select sum(mor.mt) from mor where mor.facture_id = f.facture_id) as categories_total_ht,
                      (select sum(mor.mt) from mor where mor.facture_id = f.facture_id and mor.faite) as categories_fait_ht
                 from (select i.id as facture_id from public.factures_identite i) f)
  select count(*) from ref full join (select v.facture_id, v.rangees, v.chantiers_reste, v.chantiers_montants, v.chantiers_total_ht, v.chantiers_fait_ht, v.lignes,
                                             v.categories_morceaux, v.categories_reste, v.categories_montants, v.categories_total_ht, v.categories_fait_ht
                                        from public.v_factures_avancement v) vue using (facture_id)
   where ref is distinct from vue
$$;

-- ------------------------------------------------------------------ 135.1 et 135.2 : les dix cas (mêmes cas que tests/achatsfactures-avancement.test.js)
do $$
declare e text; v uuid; x uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    x := pg_temp.id('X');
    -- K1 : rien de choisi (Chantiers 0 %, Catégories 0 %).
    v := pg_temp.fa('K1', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100);
    perform pg_temp.egal(pg_temp.ch(v), '2:2:2:100.00:-', '135.2 K1 chantiers : rien de choisi');
    perform pg_temp.egal(pg_temp.cat(v), '2:2:2:2:100.00:-', '135.2 K1 catégories : rien de choisi');
    -- K2 : 58 € sur un chantier, 42 € catégorisés (Chantiers 58 %, Catégories 42 %).
    v := pg_temp.fa('K2', jsonb_build_array(pg_temp.lg('Ciment', 1, 58), pg_temp.lg('Sable', 1, 42)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'K2 où');
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 2), 'categorie', null, 'materiaux'), 'K2 quoi');
    perform pg_temp.egal(pg_temp.ch(v), '2:1:2:100.00:58.00', '135.2 K2 chantiers : 58 sur 100');
    perform pg_temp.egal(pg_temp.cat(v), '2:2:1:2:100.00:42.00', '135.2 K2 catégories : 42 sur 100');
    -- K3 : le cadre « Chantier » hérité par toute la facture (Chantiers 100 %, Catégories 0 %).
    v := pg_temp.fa('K3', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100);
    perform pg_temp.accepter(v, x);
    perform pg_temp.egal(pg_temp.ch(v), '2:0:2:100.00:100.00', '135.2 K3 chantiers : cadre Chantier hérité');
    perform pg_temp.egal(pg_temp.cat(v), '2:2:2:2:100.00:-', '135.2 K3 catégories : rien');
    -- K4 : un avoir lu en négatif (montants au signe de l'en-tête : Chantiers 100 %).
    v := pg_temp.fa('K4', jsonb_build_array(pg_temp.lg('Ciment', 1, -60), pg_temp.lg('Sable', 1, -40)), 100, 'avoir');
    perform pg_temp.accepter(v, x);
    perform pg_temp.egal(pg_temp.ch(v), '2:0:2:100.00:100.00', '135.2 K4 chantiers : avoir');
    -- K5 : sans ligne (Chantiers 0 %, Catégories « – » : aucune ligne) ; K5b : sans ligne, « Aucun chantier » (Chantiers 100 %).
    v := pg_temp.fa('K5', null, 100);
    perform pg_temp.egal(pg_temp.ch(v), '1:1:1:100.00:-', '135.2 K5 chantiers : sans ligne, à choisir');
    perform pg_temp.egal(pg_temp.cat(v), '0:1:1:1:100.00:-', '135.2 K5 catégories : aucune ligne');
    v := pg_temp.fa('K5b', null, 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'facture', null, 'aucun'), 'K5b où');
    perform pg_temp.egal(pg_temp.ch(v), '1:0:1:100.00:100.00', '135.2 K5b chantiers : aucun chantier');
    perform pg_temp.egal(pg_temp.cat(v), '0:1:0:1:100.00:100.00', '135.2 K5b catégories : pas de catégorie utile');
    -- K6 : une ligne sans montant reste à choisir (Chantiers 99 % : il reste quelque chose).
    v := pg_temp.fa('K6', jsonb_build_array(pg_temp.lg('Ciment', 2, 100), pg_temp.lg('Palette', 1, null)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'K6 où');
    perform pg_temp.egal(pg_temp.ch(v), '2:1:1:100.00:100.00', '135.2 K6 chantiers : ligne sans montant à choisir');
    -- K7 : l'en-tête (100) dépasse les lignes (50 + 40) : reste non réparti de 10 (Chantiers 50 %, Catégories 55 % : 50 sur 90).
    v := pg_temp.fa('K7', jsonb_build_array(pg_temp.lg('Ciment', 1, 50), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'K7 où');
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'K7 quoi');
    perform pg_temp.egal(pg_temp.ch(v), '3:2:3:100.00:50.00', '135.2 K7 chantiers : reste non réparti');
    perform pg_temp.egal(pg_temp.cat(v), '2:2:1:2:90.00:50.00', '135.2 K7 catégories : le reste n''est pas un morceau');
    -- K8 : une ligne partagée en quantités (3 sur le chantier, 7 au stock : Chantiers 100 %, deux parts, UN morceau).
    v := pg_temp.fa('K8', jsonb_build_array(pg_temp.lg('Ciment', 10, 100)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', x, 3), pg_temp.part('stock', null, 7))), 'K8 où');
    perform pg_temp.egal(pg_temp.ch(v), '2:0:2:100.00:100.00', '135.2 K8 chantiers : partage');
    perform pg_temp.egal(pg_temp.cat(v), '1:1:1:1:100.00:-', '135.2 K8 catégories : deux parts, un morceau');
    -- K9 : une facture rejetée garde sa rangée (la liste montre des tirets ; la base ne décide pas de l'affichage).
    v := pg_temp.fa('K9', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.refuser(v, x);
    perform pg_temp.egal((select count(*)::int from public.v_factures_avancement where facture_id = v), 1, '135.2 K9 : une facture rejetée a sa rangée');
    -- K10 : toute la facture sur « Aucun chantier » : aucune catégorie utile (Chantiers 100 %, Catégories 100 %).
    v := pg_temp.fa('K10', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'facture', null, 'aucun'), 'K10 où');
    perform pg_temp.egal(pg_temp.ch(v), '2:0:2:100.00:100.00', '135.2 K10 chantiers : aucun chantier');
    perform pg_temp.egal(pg_temp.cat(v), '2:2:0:2:100.00:100.00', '135.2 K10 catégories : pas de catégorie utile');
    -- 135.1 : chaque colonne, pour CHAQUE facture de l'espace, égale le calcul écrit autrement ; une rangée par facture.
    perform pg_temp.egal(pg_temp.ecarts(), 0::bigint, '135.1 : la vue égale le calcul de référence pour chaque facture de ' || e);
    perform pg_temp.egal((select count(*)::int from public.v_factures_avancement), (select count(*)::int from public.factures_identite), '135.1 : une rangée par facture dans ' || e);
    perform pg_temp.egal((select count(*)::int from public.v_factures_avancement), 11, '135.1 : les onze factures du jeu dans ' || e);
  end loop;
end $$;

-- ------------------------------------------------------------------ 135.3 : un espace ne voit pas l'autre
do $$
begin
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_factures_avancement v where v.facture_id in (select p.id from p103 p where p.nom like 'espace-a/K%')), 0,
                       '135.3 : espace-b ne voit aucune facture de espace-a');
  perform pg_temp.egal((select count(distinct v.espace_id)::int from public.v_factures_avancement v), 1, '135.3 : un seul espace visible');
end $$;
reset role;

-- ------------------------------------------------------------------ 135.4 : les droits (porte seulement) ; vue security_invoker
do $$
declare r text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement', 'select'), true, '135.4 : porte lit la vue');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_avancement', 'select'), false, '135.4 : ' || r || ' ne lit pas la vue');
    end if;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement', 'insert') or has_table_privilege('porte', 'public.v_factures_avancement', 'update'), false,
                       '135.4 : personne n''écrit dans la vue');
  perform pg_temp.egal((select 'security_invoker=true' = any (c.reloptions) from pg_class c where c.oid = 'public.v_factures_avancement'::regclass), true, '135.4 : security_invoker');
end $$;

-- ------------------------------------------------------------------ 135.5 : le retour arrière, puis la migration rejouée (deux fois)
\ir ../scripts/135-revenir.sql
\ir ../scripts/135-revenir.sql
do $$ begin perform pg_temp.egal(to_regclass('public.v_factures_avancement') is null, true, '135.5 : le retour arrière retire la vue'); end $$;
\ir ../migrations/135_factures_avancement.sql
\ir ../migrations/135_factures_avancement.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement', 'select'), true, '135.5 : la migration rejouée redonne la lecture à porte');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_factures_avancement', 'select'), false, '135.5 : et à personne d''autre');
end $$;
