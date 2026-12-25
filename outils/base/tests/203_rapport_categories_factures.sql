-- 203 : LES FACTURES D'UNE LIGNE DU RAPPORT DES ACHATS (rapport_categories_factures). Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test et
-- bob@exemple.test, « Fournisseur A », chantiers « Chantier X… »), montants à partir de 100 €. Hors de la coche GitHub « Tests » : « node outils/base/tester.js --seul 203 ».
-- R5b-B1 à R5b-B7. Aides et jeu de base recopiés du test 195. Le jour « d'aujourd'hui » est celui de la base ; la facture sans date lue tombe dans le mois de son arrivée
-- à Paris, lu ici de la même façon (le test passe aussi le 1er et le dernier jour du mois).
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

-- j(k) : le décalage de fa() pour dater au 15 du k-ième mois avant celui-ci ; m(k) : le 1er de ce mois ; arrivee() : le mois d'arrivée (Paris) d'une facture saisie maintenant.
create or replace function pg_temp.m(k int) returns date language sql as $$ select (date_trunc('month', current_date) - make_interval(months => k))::date $$;
create or replace function pg_temp.j(k int) returns int language sql as $$ select (pg_temp.m(k) + 14) - (current_date - 3) $$;
create or replace function pg_temp.arrivee() returns date language sql as $$ select date_trunc('month', (now() at time zone 'Europe/Paris'))::date $$;
-- v(mois, ligne) : les rangées en clair « numéro:HT:ligne:reste:sans_ligne » (vide = « - »), triées par numéro.
create or replace function pg_temp.v(p_mois date, p_ligne text) returns text language sql as $$
  select coalesce(string_agg(concat_ws(':', r.numero, r.montant_ht, r.montant_ligne, coalesce(r.montant_reste::text, '-'), r.sans_ligne::text), ' ' order by r.numero), '-')
    from public.rapport_categories_factures(p_mois, p_ligne) r
$$;
-- egalite() : pour chaque mois et chacune des dix lignes, les écarts entre 195 et 203 (montant au centime, nombre de factures). Rend « écarts:cases comparées ».
create or replace function pg_temp.egalite() returns text language sql as $$
  with mois as (select pg_temp.m(k) as mois from generate_series(0, 14) k),
  lignes as (select c.code from unnest(public.liste_categories_affectation()) c(code) union all values ('aucun_chantier'), ('a_choisir')),
  cases as (
    select (select concat_ws('/', r.montant_ht, r.factures) from public.rapport_categories_achat(m.mois, m.mois) r where r.ligne = l.code and r.mois = m.mois) as rapport,
           (select concat_ws('/', sum(f.montant_ligne), count(*)) from public.rapport_categories_factures(m.mois, l.code) f having count(*) > 0) as liste
      from mois m cross join lignes l)
  select count(*) filter (where rapport is distinct from liste) || ':' || count(*) filter (where rapport is not null) from cases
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


-- ------------------------------------------------------------------ Espace A : un cas par mois (le 15 du mois « k avant »)
do $$
declare v_x uuid; f uuid; f2 uuid;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  v_x := pg_temp.id('X');

  -- R5b-B2 : sans aucune ligne lue, sans catégorie.
  perform pg_temp.fa('B2', null, 300, p_jours => pg_temp.j(2));
  perform pg_temp.egal(pg_temp.v(pg_temp.m(2), 'a_choisir'), 'B2:300.00:300.00:-:true', 'R5b-B2 sans ligne');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(2) + 20, 'a_choisir'), 'B2:300.00:300.00:-:true', 'R5b-B2 le jour de p_mois est ignoré');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(2), 'inconnue'), '-', 'R5b-B2 ligne inconnue : rien');

  -- R5b-B3 : en-tête 500, lignes 450 toutes rangées, pas de catégorie de facture : présente pour les 50 du reste. Lignes sans montant : tout le HT dans le reste.
  f := pg_temp.fa('B3ecart', jsonb_build_array(pg_temp.lg('a', 1, 450)), 500, p_jours => pg_temp.j(3));
  perform pg_temp.aff(f, 'quoi', 'ligne', pg_temp.lig(f, 1), 'categorie', p_cat => 'materiaux');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(3), 'a_choisir'), 'B3ecart:500.00:50.00:50.00:false', 'R5b-B3 écart');
  f := pg_temp.fa('B3vide', jsonb_build_array(pg_temp.lg('a', 1, null)), 200, p_jours => pg_temp.j(4));
  perform pg_temp.aff(f, 'quoi', 'ligne', pg_temp.lig(f, 1), 'categorie', p_cat => 'materiaux');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(4), 'a_choisir'), 'B3vide:200.00:200.00:200.00:false', 'R5b-B3 lignes sans montant');

  -- R5b-B4 : sans date lue : dans le mois de son jour d'arrivée, date_facture vide.
  perform pg_temp.fa('B4sans', jsonb_build_array(pg_temp.lg('a', 1, 110)), 110, p_jours => null);
  perform pg_temp.egal((select concat_ws(':', r.numero, coalesce(r.date_facture::text, '-'), (date_trunc('month', r.date_ref)::date = pg_temp.arrivee())::text, r.montant_ligne)
                          from public.rapport_categories_factures(pg_temp.arrivee(), 'a_choisir') r), 'B4sans:-:true:110.00', 'R5b-B4 sans date');

  -- R5b-B5 : les absentes, toutes au même mois, à côté d'une seule présente.
  perform pg_temp.fa('B5garde', jsonb_build_array(pg_temp.lg('a', 1, 100)), 100, p_jours => pg_temp.j(5));
  f := pg_temp.fa('B5refusee', jsonb_build_array(pg_temp.lg('a', 1, 700)), 700, p_jours => pg_temp.j(5));
  perform pg_temp.refuser(f, v_x);
  f := pg_temp.fa('B5marquee', jsonb_build_array(pg_temp.lg('a', 1, 800)), 800, p_jours => pg_temp.j(5));
  perform public.marquer_test_facture(f, true, current_setting('app.utilisateur'), null);
  perform pg_temp.fa('B5nom', jsonb_build_array(pg_temp.lg('a', 1, 900)), 900, p_fournisseur => 'TEST Fournisseur', p_jours => pg_temp.j(5));
  perform pg_temp.fa('B5futur', jsonb_build_array(pg_temp.lg('a', 1, 999)), 999, p_jours => 3 + 40);
  perform pg_temp.fa('B5sansht', jsonb_build_array(pg_temp.lg('a', 1, 600)), null, p_jours => pg_temp.j(5));
  f := pg_temp.fa('B5rangee', jsonb_build_array(pg_temp.lg('a', 1, 400)), 400, p_jours => pg_temp.j(5));
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'outils');
  f := pg_temp.fa('B5aucun', jsonb_build_array(pg_temp.lg('a', 1, 250)), 250, p_jours => pg_temp.j(5));
  perform pg_temp.aff(f, 'ou', 'facture', null, 'aucun');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(5), 'a_choisir'), 'B5garde:100.00:100.00:-:false', 'R5b-B5 seule la facture à choisir');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(5), 'aucun_chantier'), 'B5aucun:250.00:250.00:-:false', 'R5b-B5 aucun chantier dans sa ligne');
  perform pg_temp.egal((select count(*) from generate_series(-3, -1) k, public.rapport_categories_factures(pg_temp.m(k), 'a_choisir') r), 0::bigint, 'R5b-B5 rien dans le futur');

  -- R5b-B6 : un avoir sans catégorie (montants négatifs) ; une facture à deux lignes dont une rangée ; une facture à deux lignes non rangées (une seule rangée).
  perform pg_temp.fa('B6avoir', jsonb_build_array(pg_temp.lg('r', 1, 100)), 100, p_type => 'avoir', p_jours => pg_temp.j(6));
  f := pg_temp.fa('B6partage', jsonb_build_array(pg_temp.lg('a', 1, 200), pg_temp.lg('b', 1, 100)), 300, p_jours => pg_temp.j(6));
  perform pg_temp.aff(f, 'quoi', 'ligne', pg_temp.lig(f, 1), 'categorie', p_cat => 'materiaux');
  perform pg_temp.fa('B6somme', jsonb_build_array(pg_temp.lg('a', 1, 120), pg_temp.lg('b', 1, 130)), 250, p_jours => pg_temp.j(6));
  perform pg_temp.egal(pg_temp.v(pg_temp.m(6), 'a_choisir'), 'B6avoir:-100.00:-100.00:-:false B6partage:300.00:100.00:-:false B6somme:250.00:250.00:-:false', 'R5b-B6');
  perform pg_temp.egal(pg_temp.v(pg_temp.m(6), 'materiaux'), 'B6partage:300.00:200.00:-:false', 'R5b-B6 la part rangée dans sa ligne');
  perform pg_temp.egal((select concat_ws(':', r.fournisseur_affiche, r.type_document, r.statut, r.date_facture = pg_temp.m(6) + 14, r.date_ref = r.date_facture)
                          from public.rapport_categories_factures(pg_temp.m(6), 'a_choisir') r where r.numero = 'B6avoir'), 'Fournisseur A:avoir:a_valider:t:t', 'R5b-B6 colonnes');

  -- Jeu varié en plus pour R5b-B1 : avoir rangé, facture acceptée, partage entre un chantier et « Aucun », Stock.
  f := pg_temp.fa('V1', jsonb_build_array(pg_temp.lg('a', 1, 300)), 300, p_jours => pg_temp.j(7));
  f2 := pg_temp.fa('V2', jsonb_build_array(pg_temp.lg('r', 1, 100)), 100, p_type => 'avoir', p_jours => pg_temp.j(7));
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'materiaux');
  perform pg_temp.aff(f2, 'quoi', 'facture', null, 'categorie', p_cat => 'materiaux');
  perform pg_temp.accepter(f, v_x);
  f := pg_temp.fa('V3', jsonb_build_array(pg_temp.lg('a', 10, 1000)), 1100, p_jours => pg_temp.j(8));
  perform pg_temp.aff(f, 'ou', 'ligne', pg_temp.lig(f, 1), 'partage', p_parts => jsonb_build_array(pg_temp.part('chantier', v_x, 6), pg_temp.part('aucun', null, 4)));
  f := pg_temp.fa('V4', jsonb_build_array(pg_temp.lg('a', 1, 250)), 250, p_jours => pg_temp.j(9));
  perform pg_temp.aff(f, 'ou', 'facture', null, 'stock');
  perform pg_temp.aff(f, 'quoi', 'facture', null, 'categorie', p_cat => 'fournitures');

  -- R5b-B1 : LE VERROU. Chaque mois, chacune des dix lignes : même montant au centime et même nombre de factures que le rapport 195.
  perform pg_temp.egal(split_part(pg_temp.egalite(), ':', 1), '0', 'R5b-B1 égalité avec le rapport');
  perform pg_temp.egal(split_part(pg_temp.egalite(), ':', 2)::int >= 10, true, 'R5b-B1 des cases ont bien été comparées');

  -- R5b-B7 : l'autre espace ne voit rien.
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*) from generate_series(0, 14) k, public.rapport_categories_factures(pg_temp.m(k), 'a_choisir') r), 0::bigint, 'R5b-B7 cloisonnement');
end $$;

-- R5b-B5, suite : le fournisseur coché « de test » : plus aucune de ses factures (ici toutes celles de l'espace A).
begin;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.modifier_fournisseur(f.id, '{"essai": true}', current_setting('app.utilisateur')) from public.fournisseurs f where f.nom = 'Fournisseur A';
select pg_temp.egal((select count(*) from generate_series(0, 14) k, public.rapport_categories_factures(pg_temp.m(k), 'a_choisir') r), 0::bigint, 'R5b-B5 fournisseur de test');
rollback;

-- R5b-B7 : droits (porte seulement), aucune élévation, lecture seule ; migration et retour arrière rejouables, rien d'autre ne bouge, 195 intacte.
reset role;
select pg_temp.egal(has_function_privilege('porte', 'public.rapport_categories_factures(date,text)', 'execute'), true, 'R5b-B7 porte');
select pg_temp.egal((select count(*) from pg_roles r where r.rolname in ('robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture') and has_function_privilege(r.rolname, 'public.rapport_categories_factures(date,text)', 'execute')), 0::bigint, 'R5b-B7 ni n8n ni robots');
select pg_temp.egal((select p.prosecdef::text || p.provolatile::text from pg_proc p where p.oid = 'public.rapport_categories_factures(date,text)'::regprocedure), 'falses', 'R5b-B7 droits de l''appelant, stable');
create temp table avant203 as select (select count(*) from public.factures_identite) as f, (select count(*) from public.affectations_achats) as a, (select count(*) from public.lignes_facture_lues) as l,
  pg_get_functiondef('public.rapport_categories_achat(date,date)'::regprocedure) as r195;
\ir ../migrations/203_rapport_categories_factures.sql
\ir ../migrations/203_rapport_categories_factures.sql
\ir ../scripts/203-revenir.sql
\ir ../scripts/203-revenir.sql
select pg_temp.egal(to_regprocedure('public.rapport_categories_factures(date,text)') is null, true, 'R5b-B7 retirée');
\ir ../migrations/203_rapport_categories_factures.sql
\ir ../migrations/203_rapport_categories_factures.sql
select pg_temp.egal(has_function_privilege('porte', 'public.rapport_categories_factures(date,text)', 'execute'), true, 'R5b-B7 réinstallée');
select pg_temp.egal((select (f, a, l) from avant203), (select ((select count(*) from public.factures_identite), (select count(*) from public.affectations_achats), (select count(*) from public.lignes_facture_lues))), 'R5b-B7 aucune ligne touchée');
select pg_temp.egal((select r195 from avant203), pg_get_functiondef('public.rapport_categories_achat(date,date)'::regprocedure), 'R5b-B7 195 intacte');
