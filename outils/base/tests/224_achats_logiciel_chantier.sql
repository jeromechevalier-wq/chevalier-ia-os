-- 224 : LES ACHATS DU LOGICIEL DE CHANTIER, côté base (AL-4 à AL-8). Données INVENTÉES, montants à partir de 100 €.
\ir aides.inc
reset role;
-- Une facture à nous est rangée sur un chantier avant ses contrôles : permis sur une base éteinte (182), comme dans le test 187.
\ir interrupteur-eteint.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir ../migrations/224_achats_logiciel_chantier.sql
\ir ../migrations/224_achats_logiciel_chantier.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', p_par_ou, false);
end $$;
create or replace function pg_temp.auj() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create temp table p224 (nom text primary key, id uuid);
grant select, insert on p224 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p224 where nom = p $$;
-- achats | factures comptées | marge
create or replace function pg_temp.renta(p_ch text default 'UN') returns text language sql as $$
  select concat_ws('|', coalesce(r.achats_ht::text, '-'), r.nb_factures_comptees, coalesce(r.marge_ht::text, '-')) from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id(p_ch) $$;
-- Une copie du robot : un chantier là-bas, puis une tranche d'achats ; `p_complet` : la marque « achats lus en entier ».
create or replace function pg_temp.copie(p_lignes text, p_du date, p_au date, p_complet boolean default true, p_espace text default 'espace-224') returns text language plpgsql as $$
declare v_lot uuid; v_r jsonb;
begin
  set role robot_tiers;
  perform pg_temp.devant(p_espace, 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit', null);
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"c1","nom":"Leur chantier","statut":"en_cours","vendu_ht":1000}]'::jsonb, true);
  v_r := public.tiers_ranger_achats(v_lot, p_du, p_au, p_lignes::jsonb);
  perform public.tiers_finir_echange(v_lot, 'reussi', null, '{}'::jsonb, case when p_complet then '{"achats_complets": true}'::jsonb else '{}'::jsonb end);
  reset role;
  return concat_ws('/', v_r ->> 'lus', v_r ->> 'ajoutes', v_r ->> 'retires');
end $$;
create or replace function pg_temp.a(p_ref text, p_total numeric, p_cat text default 'Matériaux', p_jour date default date '2026-06-10', p_ch text default 'c1') returns text language sql as $$
  select jsonb_build_object('ref', p_ref, 'chantier_ref', p_ch, 'categorie', p_cat, 'designation', 'Article ' || p_ref, 'quantite', 1.5, 'prix_unitaire', -0.125, 'total_ht', p_total, 'date_achat', '', 'date_validation', p_jour)::text $$;
create or replace function pg_temp.l(variadic p text[]) returns text language sql as $$ select '[' || array_to_string(p, ',') || ']' $$;
-- Une de NOS factures, lue par le robot puis acceptée sur un chantier (mêmes gestes que le test 187).
create or replace function pg_temp.facture(p_ch uuid, p_agence uuid, p_montant numeric, p_date date default current_date - 3) returns void language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', 'F-224-' || p_montant, p_date, p_montant, 0, p_montant, 'facture', jsonb_build_object('numero', 'F-224-' || p_montant, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7100031'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-1', 'designation', 'Ciment', 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', p_montant, 'montant_ht', p_montant, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  update public.factures set statut = 'acceptee', etablissement_id = p_agence, chantier_id = p_ch,
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = v_f;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

create temp table agence224 (valeur uuid);
grant select, insert on agence224 to public;
set role porte;
do $$
begin
  perform pg_temp.devant('espace-224', 'alice@exemple.test');
  insert into p224 values ('UN', public.creer_chantier('Chantier UN', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  insert into p224 values ('SEUL', public.creer_chantier('Chantier SEUL', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  perform public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test');
end $$;
do $$
declare v_agence uuid; v_s text := pg_temp.siren('7100031'); v_siret text;
begin
  perform pg_temp.devant('espace-224', 'alice@exemple.test');
  select v_s || '000' || lpad(i::text, 2, '0') into v_siret from generate_series(0, 99) i where public.luhn_valide(v_s || '000' || lpad(i::text, 2, '0')) limit 1;
  select y.agence_id into v_agence from public.creer_agence_et_fournisseur(v_siret, null, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test') y;
  insert into agence224 values (v_agence);
  perform pg_temp.facture(pg_temp.id('UN'), v_agence, 150);
  perform pg_temp.egal(pg_temp.renta(), '150.00|1|850.00', 'B2 autonome : notre facture compte');
end $$;
reset role;

-- AL-7 : mode autonome, des achats déjà reçus ne changent rien.
do $$
declare v_avant text := pg_temp.renta();
begin
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('a1', 300), pg_temp.a('a2', 200, 'Sous-traitants'), pg_temp.a('a3', -100.005)), date '2026-06-01', date '2026-06-29', false), '3/3/0', 'AL-4 première lecture');
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), v_avant, 'AL-7 autonome : inchangé');
  perform pg_temp.egal((select count(*)::integer from public.v_achats_chantier_en_vigueur), 0, 'AL-7 aucune source tiers');
  perform public.regler_mode_rentabilite('relie', pg_temp.auj() - 20, 'alice@exemple.test');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  -- AL-5 : relié, mais aucune lecture complète : nos factures.
  perform pg_temp.egal((select count(*)::integer from public.v_achats_chantier_en_vigueur), 0, 'AL-5 pas de copie complète');
  perform pg_temp.egal(pg_temp.renta(), '150.00|1|850.00', 'B2 relié sans lecture complète : notre facture');
  reset role;
end $$;

do $$
begin
  -- AL-4 identique = rien ; AL-5 la lecture complète fait basculer la source.
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('a1', 300), pg_temp.a('a2', 200, 'Sous-traitants'), pg_temp.a('a3', -100.005)), date '2026-06-01', date '2026-06-29'), '3/0/0', 'AL-4 identique');
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal((select concat_ws('|', source, achats_ht, nb_achats, sous_traitance_ht) from public.v_achats_chantier_en_vigueur where chantier_id = pg_temp.id('UN')), 'tiers|400.00|3|200.00', 'AL-5 source tiers');
  -- AL-6 : leurs achats seuls.
  perform pg_temp.egal(pg_temp.renta(), '400.00|0|600.00', 'AL-6 / B2 relié lu en entier : leurs achats seuls');
  perform pg_temp.egal((select count(*)::integer from public.v_achats_chantier_en_vigueur where chantier_id = pg_temp.id('SEUL')), 0, 'AL-7 chantier non relié');
  perform pg_temp.egal((select total_ht from public.v_achats_tiers_chantier where achat_ref = 'a3'), -100.005, 'AL-4 négatif et décimales gardés');
  reset role;
  -- AL-4 : absent d'une tranche lue en entier = retiré ; hors tranche : gardé ; revu = présent.
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('a1', 350)), date '2026-06-01', date '2026-06-29'), '1/1/2', 'AL-4 changé et retirés');
  perform pg_temp.egal(pg_temp.copie('[]', date '2026-07-01', date '2026-07-29'), '0/0/0', 'AL-4 autre tranche');
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '350.00|0|650.00', 'AL-4 après retrait');
  reset role;
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('a1', 350), pg_temp.a('a2', 200)), date '2026-06-01', date '2026-06-29'), '2/1/0', 'AL-4 revu');
  -- B2 : délier (mode relié) rend notre facture, comme le vendu et les heures ; relier de nouveau rend les leurs.
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '550.00|0|450.00', 'B2 relié : les leurs');
  perform public.delier_chantier_tiers('c1', 'alice@exemple.test');
  -- En mode relié, un chantier délié n'a pas de vendu (212, comme pour le vendu et les heures) : donc pas de marge.
  perform pg_temp.egal(pg_temp.renta(), '150.00|1|-', 'B2 délié en mode relié : notre facture, pas de vendu');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
end $$;
-- Un achat daté du JOUR DU RETOUR : compté tant que relié, plus après (le jour du retour est autonome, comme pour les heures).
do $$
begin
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('jr', 111, 'Matériaux', pg_temp.auj())), pg_temp.auj(), pg_temp.auj()), '1/1/0', 'achat du jour reçu');
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '661.00|0|339.00', 'relié : l''achat du jour compte');
  reset role;
end $$;
-- Le geste « autonome » dans SA transaction, comme à l'écran : le moment du retour est l'heure du début de la transaction, les copies d'avant doivent la précéder.
do $$
begin
  perform pg_temp.devant('espace-224', 'alice@exemple.test');
  -- Retour en autonome : les achats reçus restent ; notre facture d'avant le retour est couverte par eux.
  perform public.regler_mode_rentabilite('autonome', pg_temp.auj(), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '550.00|0|450.00', 'B2 retour autonome : les achats reçus restent');
  reset role;
  -- Une copie après le retour ne change plus rien ; une de nos factures datée du retour ou après s'ajoute.
  perform pg_temp.egal(pg_temp.copie(pg_temp.l(pg_temp.a('a1', 900)), date '2026-06-01', date '2026-06-29'), '1/1/1', 'copie après le retour');
  set role porte; perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '550.00|0|450.00', 'figé au moment du retour');
  perform pg_temp.facture(pg_temp.id('UN'), (select valeur from agence224), 120, pg_temp.auj());
  perform pg_temp.egal(pg_temp.renta(), '670.00|1|330.00', 'B2 facture d''après le retour : elle s''ajoute, sans double compte');
  perform pg_temp.egal((select concat_ws('|', achats_ht, nb_achats, nos_factures_ht, nos_factures_nb) from public.v_achats_chantier_en_vigueur where chantier_id = pg_temp.id('UN')), '550.00|2|120.00|1', 'la source dit les deux parts');
  -- Délié après le retour : nos factures seules (comme le vendu et les heures).
  perform public.delier_chantier_tiers('c1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '270.00|2|730.00', 'B2 délié après retour : nos factures');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  -- AL-4 : écriture par le robot seul ; AL-8 isolement.
  perform pg_temp.doit_echouer('select public.tiers_ranger_achats(gen_random_uuid(), current_date, current_date, ''[]''::jsonb)', 'MESSAGE:permission denied');
  perform pg_temp.devant('espace-224b', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::integer from public.achats_tiers), 0, 'isolement');
  reset role;
end $$;

-- AL-8 : droits (la lecture par n8n, l'assistant et les robots).
do $$
declare v_role text; v_objet text;
begin
  foreach v_objet in array array['achats_tiers', 'v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur'] loop
    foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_objet, 'select'), false, 'AL-8 ' || v_role || ' ' || v_objet);
    end loop;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.achats_tiers', 'insert'), false, 'AL-4 la porte n''écrit pas');
end $$;

-- Retour arrière : rejouable, ne retire aucune ligne ; la marge de 212 revient ; 224 se réinstalle.
\ir ../scripts/224-revenir.sql
\ir ../scripts/224-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_achats_tiers_chantier')::text, null::text, 'vue retirée');
  -- L'espace d'abord : sans lui, la sécurité par ligne ne rend rien à un compte qui n'est pas superutilisateur (comme sur Cloud SQL).
  perform pg_temp.devant('espace-224', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::integer > 0 from public.achats_tiers), true, 'lignes gardées');
  perform pg_temp.egal(pg_temp.renta(), '270.00|2|730.00', 'B2 après 224-revenir : nos factures et leur marge');
end $$;
\ir ../migrations/224_achats_logiciel_chantier.sql

-- Le piège que le test 01 surveille : 212 rejouée SANS 224 remet une marge qui ne lit plus les achats en vigueur, alors qu'achats_tiers existe. Rejouer 224 répare.
\ir ../migrations/212_marge_retour_autonome.sql
do $$ begin
  perform pg_temp.egal(position('v_achats_chantier_en_vigueur' in pg_get_viewdef('public.v_rentabilite_chantiers'::regclass)), 0, '212 seule : la marge ne lit plus les achats en vigueur');
end $$;
\ir ../migrations/224_achats_logiciel_chantier.sql
do $$ begin
  perform pg_temp.egal(position('v_achats_chantier_en_vigueur' in pg_get_viewdef('public.v_rentabilite_chantiers'::regclass)) > 0, true, '224 rejouée');
end $$;
