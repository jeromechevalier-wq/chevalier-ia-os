-- 195 : LE RAPPORT DES ACHATS PAR CATÉGORIE (rapport_categories_achat). Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test et bob@exemple.test,
-- « Fournisseur A », chantiers « Chantier X… »), montants à partir de 100 €. Hors de la coche GitHub « Tests » : « node outils/base/tester.js --seul 195 ».
-- Les noms R5-B1 à R5-B13 reprennent les critères C1 à C13 du brief. Aides recopiées du test 135 (fa, lg, aff, accepter, refuser).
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

create or replace function pg_temp.part(p_ou text, p_ch uuid, p_q numeric) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('ou', p_ou, 'chantier_id', p_ch, 'quantite', p_q))
$$;

-- j(k) : le décalage de fa() pour dater au 15 du k-ième mois avant celui-ci ; m(k) : le 1er de ce mois.
create or replace function pg_temp.m(k int) returns date language sql as $$ select (date_trunc('month', current_date) - make_interval(months => k))::date $$;
create or replace function pg_temp.j(k int) returns int language sql as $$ select (pg_temp.m(k) + 14) - (current_date - 3) $$;
-- l(k, ligne) : « montant:à contrôler:nombre » de la case (vide = « - »).
create or replace function pg_temp.l(k int, p_ligne text) returns text language sql as $$
  select coalesce((select concat_ws(':', r.montant_ht, coalesce(r.a_controler_ht::text, '-'), r.factures) from public.rapport_categories_achat(pg_temp.m(k), pg_temp.m(k)) r where r.ligne = p_ligne and r.mois = pg_temp.m(k)), '-')
$$;
create or replace function pg_temp.total(k int) returns numeric language sql as $$
  select sum(r.montant_ht) from public.rapport_categories_achat(pg_temp.m(k), pg_temp.m(k)) r where r.ligne not in ('sans_montant', 'premier_mois')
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


-- ------------------------------------------------------------------ Espace A : un cas par mois (le 15 du mois « k avant »), pour lire chaque case seule
do $$
declare v_x uuid; f uuid; f2 uuid;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  v_x := pg_temp.id('X');

  -- R5-B2 (C2) : une facture de 300 partagée entre deux catégories par ses lignes : 200 Matériaux, 100 Outils.
  f := pg_temp.fa('B2', jsonb_build_array(pg_temp.lg('a', 2, 200), pg_temp.lg('b', 1, 100)), 300, p_jours => pg_temp.j(2));
  perform pg_temp.aff(f, 'quoi', 'ligne', pg_temp.lig(f, 1), 'categorie', p_cat => 'materiaux');
  perform pg_temp.aff(f, 'quoi', 'ligne', pg_temp.lig(f, 2), 'categorie', p_cat => 'outils');
  perform pg_temp.egal(pg_temp.l(2, 'materiaux'), '200.00:200.00:1', 'R5-B2 matériaux');
  perform pg_temp.egal(pg_temp.l(2, 'outils'), '100.00:100.00:1', 'R5-B2 outils');

  -- R5-B3 (C3) : un avoir de 100 et une facture de 300 → 200 ; un avoir seul → −100. R5-B5 (C5) : « à contrôler » comptée et dite ; une fois acceptée, plus dite.
  f := pg_temp.fa('B3f', jsonb_build_array(pg_temp.lg('a', 1, 300)), 300, p_jours => pg_temp.j(3));
  f2 := pg_temp.fa('B3a', jsonb_build_array(pg_temp.lg('r', 1, 100)), 100, p_type => 'avoir', p_jours => pg_temp.j(3));
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'materiaux');
  perform pg_temp.aff(f2, 'quoi', 'facture', null, 'categorie', p_cat => 'materiaux');
  perform pg_temp.egal(pg_temp.total(3), 200.00::numeric, 'R5-B3 facture moins avoir');
  perform pg_temp.egal(pg_temp.l(3, 'materiaux'), '200.00:200.00:2', 'R5-B3 case');
  perform pg_temp.accepter(f, v_x);
  perform pg_temp.egal(pg_temp.l(3, 'materiaux'), '200.00:-100.00:2', 'R5-B5 seule la part encore à contrôler est dite');
  f2 := pg_temp.fa('B3seul', jsonb_build_array(pg_temp.lg('r', 1, 100)), 100, p_type => 'avoir', p_jours => pg_temp.j(4));
  perform pg_temp.egal(pg_temp.total(4), -100.00::numeric, 'R5-B3 avoir seul');

  -- R5-B5 (C5) : une facture rejetée n'est comptée nulle part.
  f := pg_temp.fa('B5', jsonb_build_array(pg_temp.lg('a', 1, 700)), 700, p_jours => pg_temp.j(5));
  f2 := pg_temp.fa('B5garde', jsonb_build_array(pg_temp.lg('a', 1, 100)), 100, p_jours => pg_temp.j(5));
  perform pg_temp.refuser(f, v_x);
  perform pg_temp.egal(pg_temp.total(5), 100.00::numeric, 'R5-B5 rejetée absente');

  -- R5-B4 (C4) : factures d'essai absentes : marquée « test », fournisseur « TEST », (fournisseur de test : plus bas).
  f := pg_temp.fa('B4marquee', jsonb_build_array(pg_temp.lg('a', 1, 800)), 800, p_jours => pg_temp.j(5));
  perform public.marquer_test_facture(f, true, current_setting('app.utilisateur'), null);
  perform pg_temp.fa('B4nom', jsonb_build_array(pg_temp.lg('a', 1, 900)), 900, p_fournisseur => 'TEST Fournisseur', p_jours => pg_temp.j(5));
  perform pg_temp.egal(pg_temp.total(5), 100.00::numeric, 'R5-B4 essais absents');

  -- R5-B6 (C6) : en-tête 500, lignes 450 : les 50 du reste suivent la catégorie de la facture ; sans catégorie : « à choisir » ; « Aucun chantier » : ligne grise.
  f := pg_temp.fa('B6cat', jsonb_build_array(pg_temp.lg('a', 1, 450)), 500, p_jours => pg_temp.j(6));
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'engins');
  perform pg_temp.egal(pg_temp.l(6, 'engins'), '500.00:500.00:1', 'R5-B6 le reste suit la catégorie de la facture');
  f := pg_temp.fa('B6sans', jsonb_build_array(pg_temp.lg('a', 1, 450)), 500, p_jours => pg_temp.j(7));
  perform pg_temp.egal(pg_temp.l(7, 'a_choisir'), '500.00:500.00:1', 'R5-B6 sans catégorie');
  f := pg_temp.fa('B6aucun', jsonb_build_array(pg_temp.lg('a', 1, 450)), 500, p_jours => pg_temp.j(8));
  perform pg_temp.aff(f, 'ou', 'facture', null, 'aucun');
  perform pg_temp.egal(pg_temp.total(8), 500.00::numeric, 'R5-B6 aucun chantier, total');
  perform pg_temp.egal(pg_temp.l(8, 'aucun_chantier'), '500.00:500.00:1', 'R5-B6 aucun chantier');

  -- R5-B7 (C7) : une facture sans ligne : tout dans la catégorie de la facture.
  f := pg_temp.fa('B7', null, 400, p_jours => pg_temp.j(9));
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'locations');
  perform pg_temp.egal(pg_temp.l(9, 'locations'), '400.00:400.00:1', 'R5-B7');

  -- R5-B8 (C8) : « Aucun chantier » avec une catégorie : dans la catégorie ; partage entre un chantier et « Aucun » sans catégorie : « à choisir ».
  f := pg_temp.fa('B8cat', jsonb_build_array(pg_temp.lg('a', 1, 100)), 100, p_jours => pg_temp.j(10));
  perform pg_temp.aff(f, 'ou', 'facture', null, 'aucun');
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'autres');
  perform pg_temp.egal(pg_temp.l(10, 'autres'), '100.00:100.00:1', 'R5-B8 avec catégorie');
  f := pg_temp.fa('B8partage', jsonb_build_array(pg_temp.lg('a', 10, 1000)), 1000, p_jours => pg_temp.j(11));
  perform pg_temp.aff(f, 'ou', 'ligne', pg_temp.lig(f, 1), 'partage', p_parts => jsonb_build_array(pg_temp.part('chantier', v_x, 6), pg_temp.part('aucun', null, 4)));
  perform pg_temp.egal(pg_temp.total(11), 1000.00::numeric, 'R5-B8 partage, total');
  perform pg_temp.egal(pg_temp.l(11, 'a_choisir'), '1000.00:1000.00:1', 'R5-B8 partage chantier et aucun, sans catégorie');

  -- R5-B11 (C11) : en Stock, avec une catégorie : compté dans la catégorie.
  f := pg_temp.fa('B11', jsonb_build_array(pg_temp.lg('a', 1, 250)), 250, p_jours => pg_temp.j(12));
  perform pg_temp.aff(f, 'ou', 'facture', null, 'stock');
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'fournitures');
  perform pg_temp.egal(pg_temp.l(12, 'fournitures'), '250.00:250.00:1', 'R5-B11 stock');

  -- R5-B9 (C9) : pas de HT d'en-tête (mais des lignes) : nulle part dans les montants, comptée dans « sans_montant ».
  perform pg_temp.fa('B9', jsonb_build_array(pg_temp.lg('a', 1, 600)), null, p_jours => pg_temp.j(13));
  perform pg_temp.egal(pg_temp.total(13), null::numeric, 'R5-B9 aucun montant');
  perform pg_temp.egal((select r.factures from public.rapport_categories_achat(pg_temp.m(13), pg_temp.m(13)) r where r.ligne = 'sans_montant'), 1, 'R5-B9 comptée à part');

  -- R5-B10 (C10) : sans date : le mois d'arrivée (ce mois-ci, à Paris) ; date future : absente.
  perform pg_temp.fa('B10sans', jsonb_build_array(pg_temp.lg('a', 1, 110)), 110, p_jours => null);
  perform pg_temp.fa('B10futur', jsonb_build_array(pg_temp.lg('a', 1, 999)), 999, p_jours => 3 + 40);
  perform pg_temp.egal((select sum(r.montant_ht) from public.rapport_categories_achat(date_trunc('month', (now() at time zone 'Europe/Paris'))::date, date_trunc('month', (now() at time zone 'Europe/Paris'))::date) r
                         where r.ligne not in ('sans_montant', 'premier_mois')), 110.00::numeric, 'R5-B10 sans date : mois d''arrivée ; futur absent');
  perform pg_temp.egal((select count(*) from public.rapport_categories_achat(pg_temp.m(-3), pg_temp.m(-1)) r where r.ligne <> 'premier_mois'), 0::bigint, 'R5-B10 rien dans le futur');

  -- R5-B1 (C1) : mois par mois, la somme des lignes = la somme des factures non rejetées du tableau de bord (v_td_factures), au centime.
  perform pg_temp.egal((
    with a as (select r.mois, sum(r.montant_ht) as s from public.rapport_categories_achat(pg_temp.m(24), pg_temp.m(0)) r where r.ligne not in ('sans_montant', 'premier_mois') group by r.mois),
         b as (select f.mois, sum(f.montant_ht) as s from public.v_td_factures f where f.statut <> 'refusee' and f.date_future is false and f.montant_ht is not null and f.mois >= pg_temp.m(24) group by f.mois)
    select count(*) from a full join b using (mois) where a.s is distinct from b.s), 0::bigint, 'R5-B1 égalité mois par mois');
  perform pg_temp.egal((select r.mois from public.rapport_categories_achat(pg_temp.m(0), pg_temp.m(0)) r where r.ligne = 'premier_mois'), pg_temp.m(12), 'premier mois compté, hors des bornes');

  -- R5-B12 (C12) : l'autre espace ne voit rien.
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*) from public.rapport_categories_achat(pg_temp.m(24), pg_temp.m(0))), 0::bigint, 'R5-B12 cloisonnement');
end $$;

-- R5-B4 (C4), suite : le fournisseur coché « de test » : plus aucune de ses factures (ici toutes celles de l'espace A).
begin;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.modifier_fournisseur(f.id, '{"essai": true}', current_setting('app.utilisateur')) from public.fournisseurs f where f.nom = 'Fournisseur A';
select pg_temp.egal((select sum(r.montant_ht) from public.rapport_categories_achat(pg_temp.m(12), pg_temp.m(0)) r where r.ligne not in ('sans_montant', 'premier_mois')), null::numeric, 'R5-B4 fournisseur de test');
rollback;

-- R5-B13 (C13) : droits (porte seulement), aucune élévation, lecture seule ; migration et retour arrière rejouables, rien d'autre ne bouge.
reset role;
select pg_temp.egal(has_function_privilege('porte', 'public.rapport_categories_achat(date,date)', 'execute'), true, 'R5-B13 porte');
select pg_temp.egal((select count(*) from pg_roles r where r.rolname in ('robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture') and has_function_privilege(r.rolname, 'public.rapport_categories_achat(date,date)', 'execute')), 0::bigint, 'R5-B13 ni n8n ni robots');
select pg_temp.egal((select p.prosecdef::text || p.provolatile::text from pg_proc p where p.oid = 'public.rapport_categories_achat(date,date)'::regprocedure), 'falses', 'R5-B13 droits de l''appelant, stable');
create temp table avant195 as select (select count(*) from public.factures_identite) as f, (select count(*) from public.affectations_achats) as a, (select count(*) from public.lignes_facture_lues) as l;
\ir ../migrations/195_rapport_achats_categories.sql
\ir ../migrations/195_rapport_achats_categories.sql
\ir ../scripts/195-revenir.sql
\ir ../scripts/195-revenir.sql
select pg_temp.egal(to_regprocedure('public.rapport_categories_achat(date,date)') is null, true, 'R5-B13 retirée');
\ir ../migrations/195_rapport_achats_categories.sql
\ir ../migrations/195_rapport_achats_categories.sql
select pg_temp.egal(has_function_privilege('porte', 'public.rapport_categories_achat(date,date)', 'execute'), true, 'R5-B13 réinstallée');
select pg_temp.egal((select (f, a, l) from avant195), (select ((select count(*) from public.factures_identite), (select count(*) from public.affectations_achats), (select count(*) from public.lignes_facture_lues))), 'R5-B13 aucune ligne touchée');
