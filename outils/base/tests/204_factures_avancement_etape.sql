-- 204 : L'ÉTAPE « CHANTIER » DE CHAQUE FACTURE (migration 204, liste des factures). Données INVENTÉES seulement (espaces espace-a et espace-b, « Fournisseur A »). Exemples
-- à 100 €. Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js --seul 204 ».
-- Ce qu'il prouve : (A1-B1) les colonnes reprises de 135 sont égales à v_factures_avancement ; (A1-B2) les cinq colonnes, cas par cas (les MÊMES cas que
-- tests/achatsfactures-avancement.test.js, A1-1) ; (A1-B3) espaces, droits, security_invoker, rejeux et retour arrière. Aides recopiées du test 135.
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
  if p ->> 'resultat' is distinct from 'ecrit' then raise exception '204 préparation, % : geste non écrit : %', p_quoi, p; end if;
end $$;
-- et(facture) : « morceaux:reste:montants:total:fait » (vide = « - »).
create or replace function pg_temp.et(p_f uuid) returns text language sql as $$
  select concat_ws(':', v.etape_morceaux, v.etape_reste, v.etape_montants, coalesce(v.etape_total_ht::text, '-'), coalesce(v.etape_fait_ht::text, '-'))
    from public.v_factures_avancement_etape v where v.facture_id = p_f
$$;
-- ecarts() : rangées qui diffèrent entre les colonnes reprises de 135 et la vue 135 elle-même (dans les deux sens).
create or replace function pg_temp.ecarts() returns bigint language sql as $$
  with a as (select * from public.v_factures_avancement),
       b as (select espace_id, facture_id, rangees, chantiers_reste, chantiers_montants, chantiers_total_ht, chantiers_fait_ht, lignes, categories_morceaux,
                    categories_reste, categories_montants, categories_total_ht, categories_fait_ht from public.v_factures_avancement_etape)
  select (select count(*) from (select * from a except all select * from b) x) + (select count(*) from (select * from b except all select * from a) y)
$$;

-- ------------------------------------------------------------------ A1-B1 et A1-B2 : les cas
do $$
declare e text; v uuid; x uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    x := pg_temp.id('X');
    -- E1 : une ligne avec chantier ET catégorie (faite, 58) ; une ligne avec chantier SANS catégorie (pas faite, 42).
    v := pg_temp.fa('E1', jsonb_build_array(pg_temp.lg('Ciment', 1, 58), pg_temp.lg('Sable', 1, 42)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'E1 où 1');
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'E1 quoi 1');
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 2), 'chantier', x), 'E1 où 2');
    perform pg_temp.egal(pg_temp.et(v), '2:1:2:100.00:58.00', 'A1-B2 E1 : faite, et chantier sans catégorie');
    -- E2 : une ligne avec catégorie SANS chantier (pas faite).
    v := pg_temp.fa('E2', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'E2 quoi');
    perform pg_temp.egal(pg_temp.et(v), '1:1:1:100.00:-', 'A1-B2 E2 : catégorie sans chantier');
    -- E3 : « Aucun chantier » sur toute la facture : aucune catégorie demandée (faite).
    v := pg_temp.fa('E3', jsonb_build_array(pg_temp.lg('Ciment', 10, 60), pg_temp.lg('Sable', 2, 40)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'facture', null, 'aucun'), 'E3 où');
    perform pg_temp.egal(pg_temp.et(v), '2:0:2:100.00:100.00', 'A1-B2 E3 : aucun chantier');
    -- E4 : une ligne partagée dont une part est à choisir : pas faite, comptée UNE fois.
    v := pg_temp.fa('E4', jsonb_build_array(pg_temp.lg('Ciment', 10, 100)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', x, 3), pg_temp.part('stock', null, 7))), 'E4 où');
    -- La porte refuse une part « à choisir » à l'écriture : elle est posée en direct (propriétaire) pour prouver que la vue compte UN morceau, pas fait.
    reset role;
    alter table public.affectations_achats disable trigger user;
    update public.affectations_achats set parts = jsonb_set(parts, '{1,ou}', '"a_choisir"') where facture_id = v and reponse = 'partage';
    alter table public.affectations_achats enable trigger user;
    set role porte;
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'E4 quoi');
    perform pg_temp.egal(pg_temp.et(v), '1:1:1:100.00:-', 'A1-B2 E4 : partage, une part à choisir');
    -- E5 : le reste non réparti (10) : chantier seulement ; la ligne 1 faite (50), la ligne 2 rien (40).
    v := pg_temp.fa('E5', jsonb_build_array(pg_temp.lg('Ciment', 1, 50), pg_temp.lg('Sable', 1, 40)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'E5 où');
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'E5 quoi');
    perform pg_temp.egal(pg_temp.et(v), '3:2:3:100.00:50.00', 'A1-B2 E5 : reste non réparti');
    -- E6 : facture sans ligne, à choisir ; E6b : sans ligne, sur un chantier (aucune catégorie demandée).
    v := pg_temp.fa('E6', null, 100);
    perform pg_temp.egal(pg_temp.et(v), '1:1:1:100.00:-', 'A1-B2 E6 : facture sans ligne');
    v := pg_temp.fa('E6b', null, 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'facture', null, 'chantier', x), 'E6b où');
    perform pg_temp.egal(pg_temp.et(v), '1:0:1:100.00:100.00', 'A1-B2 E6b : sans ligne, chantier choisi');
    -- E7 : des lignes sans montant.
    v := pg_temp.fa('E7', jsonb_build_array(pg_temp.lg('Ciment', 1, null), pg_temp.lg('Sable', 1, null)), null);
    perform pg_temp.egal(pg_temp.et(v), '2:2:0:-:-', 'A1-B2 E7 : aucun montant');
    -- E8 : une ligne sans montant reste à faire, l'autre est faite.
    v := pg_temp.fa('E8', jsonb_build_array(pg_temp.lg('Ciment', 2, 100), pg_temp.lg('Palette', 1, null)), 100);
    perform pg_temp.ecrit(pg_temp.aff(v, 'ou', 'ligne', pg_temp.lig(v, 1), 'chantier', x), 'E8 où');
    perform pg_temp.ecrit(pg_temp.aff(v, 'quoi', 'ligne', pg_temp.lig(v, 1), 'categorie', null, 'materiaux'), 'E8 quoi');
    perform pg_temp.egal(pg_temp.et(v), '2:1:1:100.00:100.00', 'A1-B2 E8 : ligne sans montant à faire');
    -- E9 : une facture rejetée garde sa rangée.
    v := pg_temp.fa('E9', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)), 100);
    perform pg_temp.refuser(v, x);
    perform pg_temp.egal((select count(*)::int from public.v_factures_avancement_etape where facture_id = v), 1, 'A1-B2 E9 : une facture rejetée a sa rangée');

    perform pg_temp.egal(pg_temp.ecarts(), 0::bigint, 'A1-B1 : les colonnes de 135 sont égales dans ' || e);
    perform pg_temp.egal((select count(*)::int from public.v_factures_avancement_etape), 10, 'A1-B1 : une rangée par facture dans ' || e);
  end loop;
end $$;

-- ------------------------------------------------------------------ A1-B3 : un espace ne voit pas l'autre
do $$
begin
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_factures_avancement_etape v where v.facture_id in (select p.id from p103 p where p.nom like 'espace-a/E%')), 0,
                       'A1-B3 : espace-b ne voit aucune facture de espace-a');
  perform pg_temp.egal((select count(distinct v.espace_id)::int from public.v_factures_avancement_etape v), 1, 'A1-B3 : un seul espace visible');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-B3 : droits (porte seulement) ; security_invoker
do $$
declare r text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement_etape', 'select'), true, 'A1-B3 : porte lit la vue');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_avancement_etape', 'select'), false, 'A1-B3 : ' || r || ' ne lit pas la vue');
    end if;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement_etape', 'insert') or has_table_privilege('porte', 'public.v_factures_avancement_etape', 'update'), false,
                       'A1-B3 : personne n''écrit dans la vue');
  perform pg_temp.egal((select 'security_invoker=true' = any (c.reloptions) from pg_class c where c.oid = 'public.v_factures_avancement_etape'::regclass), true, 'A1-B3 : security_invoker');
end $$;

-- ------------------------------------------------------------------ A1-B3 : jouée deux fois, retour arrière deux fois, réinstallée : comptages inchangés ; 135 intacte et rejouable APRÈS 204
create temp table comptes204 as select (select count(*) from public.factures_identite) as f, (select count(*) from public.affectations_achats) as a,
  (select count(*) from public.lignes_facture_lues) as l, (select count(*) from public.v_factures_avancement) as v135;
\ir ../migrations/204_factures_avancement_etape.sql
\ir ../migrations/204_factures_avancement_etape.sql
\ir ../scripts/204-revenir.sql
\ir ../scripts/204-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_factures_avancement_etape') is null, true, 'A1-B3 : le retour arrière retire la vue');
  perform pg_temp.egal(to_regclass('public.v_factures_avancement') is not null, true, 'A1-B3 : 135 reste');
end $$;
\ir ../migrations/204_factures_avancement_etape.sql
\ir ../migrations/135_factures_avancement.sql
do $$
begin
  perform pg_temp.egal((select row(c.f, c.a, c.l, c.v135) from comptes204 c),
                       row((select count(*) from public.factures_identite), (select count(*) from public.affectations_achats),
                           (select count(*) from public.lignes_facture_lues), (select count(*) from public.v_factures_avancement)), 'A1-B3 : comptages inchangés');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_avancement_etape', 'select'), true, 'A1-B3 : la migration rejouée redonne la lecture à porte');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_factures_avancement_etape', 'select'), false, 'A1-B3 : et à personne d''autre');
end $$;
