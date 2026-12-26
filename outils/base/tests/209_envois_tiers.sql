-- 209 : L'ENVOI DES ACHATS, CÔTÉ BASE : les verrous B0 à B10, l'état calculé, ce qui peut partir, le numéro. Données INVENTÉES seulement, montants à partir de 100 €.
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
create or replace function pg_temp.voie_personne() returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
end $$;
-- La voie du robot : tiers_entrer_copie() vaut pour l'instruction (transaction) en cours.
create or replace function pg_temp.voie_robot() returns void language plpgsql as $$
begin
  set role robot_tiers;
  perform pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
end $$;
create or replace function pg_temp.ev(p_envoi uuid, p_type text) returns text language plpgsql as $$
declare v_d text;
begin
  perform pg_temp.voie_robot();
  begin
    perform public.envois_evenement(p_envoi, p_type);
    v_d := 'ok';
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
  end;
  perform pg_temp.voie_personne();
  return v_d;
end $$;
create temp table p209 (nom text primary key, id uuid);
grant select, insert, update on p209 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p209 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p209 values (p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- Une facture lue par le robot puis acceptée par une personne, sur un chantier, avec une catégorie.
create or replace function pg_temp.facture(p_nom text, p_montants numeric[], p_chantier uuid, p_categorie text default 'materiaux', p_accepter boolean default true, p_date date default current_date - 3)
returns uuid language plpgsql as $$
declare v_f uuid; v_l jsonb; v_t numeric;
begin
  select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R' || i, 'designation', 'Article ' || i, 'quantite', 1, 'unite', 'u', 'prix_unitaire_ht', m, 'montant_ht', m, 'taux_tva', 20) order by i), sum(m)
    into v_l, v_t from unnest(p_montants) with ordinality x(m, i);
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', '');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, p_date, v_t, 0, v_t, 'facture', jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7200031'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  if p_accepter then
    update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = p_chantier, decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  else
    update public.factures set chantier_id = p_chantier where id = v_f;
  end if;
  if p_categorie is not null then
    perform public.affecter_facture(v_f, 'quoi', 'facture', null, null, null, 'categorie', null, p_categorie, null, null,
      (select i.chantier_id from public.factures_identite i where i.id = v_f), 'alice@exemple.test');
  end if;
  return pg_temp.garder(p_nom, v_f);
end $$;
-- La charge d'un envoi, comme le serveur : les parts envoyables d'une facture, au numéro demandé.
create or replace function pg_temp.envoi(p_nom text, p_numero text default null, p_remplace uuid default null, p_max integer default 200) returns jsonb language sql as $$
  select jsonb_build_object('objet_id', a.objet_id, 'numero_origine', a.numero, 'numero_envoye', coalesce(p_numero, a.numero), 'fournisseur_id', a.fournisseur_id,
           'fournisseur_nom', a.fournisseur_nom, 'date_objet', a.date_objet, 'contenu', '{}'::jsonb, 'remplace_id', p_remplace,
           'parts', (select jsonb_agg(jsonb_build_object('cle', b.cle, 'ligne_id', b.ligne_id, 'cible_id', b.cible_id, 'cible_ref', b.cible_ref, 'categorie', b.categorie,
                        'designation', b.designation, 'quantite', b.quantite, 'montant_ht', b.montant_ht) order by b.rang_ligne)
                       from (select * from public.v_envois_a_envoyer b where b.objet_id = a.objet_id and b.raison is null order by b.rang_ligne limit p_max) b))
    from public.v_envois_a_envoyer a where a.objet_id = pg_temp.id(p_nom) and a.raison is null limit 1
$$;
create or replace function pg_temp.lancer(p_envois jsonb) returns uuid language sql as $$
  select public.envois_creer_lot('factice', 'empreinte', 'Oui, envoyer ces n lignes', p_envois, 'alice@exemple.test')
$$;
create or replace function pg_temp.envoi_de(p_lot uuid) returns uuid language sql as $$ select envoi_id from public.v_envois_tiers where lot_id = p_lot order by ordre limit 1 $$;
create or replace function pg_temp.etat(p_envoi uuid) returns text language sql as $$ select etat from public.v_envois_tiers where envoi_id = p_envoi $$;
create or replace function pg_temp.raisons(p_nom text) returns text language sql as $$
  select string_agg(coalesce(raison, 'ok') || ':' || montant_ht, ',' order by rang_ligne) from public.v_envois_a_envoyer where objet_id = pg_temp.id(p_nom)
$$;
-- vieillir(table, minutes) : base jetable seulement, le propriétaire recule l'heure des lignes.
create or replace function pg_temp.vieillir(p_table text, p_min integer) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('alter table public.%I disable trigger user', p_table);
  execute format('update public.%I set quand = quand - make_interval(mins => %s)', p_table, p_min);
  execute format('alter table public.%I enable trigger user', p_table);
  execute format('set role %I', v_role);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le décor : mode relié, date de départ, chantiers reliés, factures
set role porte;
do $$
declare v_ag uuid; v_siren text := pg_temp.siren('7200031');
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(v_siren || '00012', null, 'Fournisseur A', 'Agence A', 'Ville A', 'alice@exemple.test') a;
exception when others then
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(v_siren || '00020', null, 'Fournisseur A', 'Agence A', 'Ville A', 'alice@exemple.test') a;
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.garder('AG', (select id from public.etablissements_fournisseur order by cree_le limit 1));
set role porte;
do $$
declare v text;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  foreach v in array array['A', 'B', 'SEUL'] loop
    perform pg_temp.garder(v, public.creer_chantier('Chantier ' || v, null, 'Client ' || v, null, null, null, null, null, 'alice@exemple.test'));
  end loop;
end $$;
do $$
declare v_lot uuid;
begin
  set role robot_tiers;
  perform pg_temp.devant('espace-a', 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('factice', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"c-a","nom":"Là-bas A","statut":"en_cours"},{"ref":"c-b","nom":"Là-bas B","statut":"en_cours"}]', true);
  perform public.tiers_finir_echange(v_lot, 'reussi');
end $$;
reset role;
select pg_temp.voie_personne();
select public.relier_chantier_tiers('c-a', pg_temp.id('A')::text, 'alice@exemple.test');
select public.relier_chantier_tiers('c-b', pg_temp.id('B')::text, 'alice@exemple.test');
reset role;
select pg_temp.facture('F-1', array[100, 200, 300], pg_temp.id('A'));
reset role; select pg_temp.facture('F-2', array[150], pg_temp.id('B'));
reset role; select pg_temp.facture('F-3', array[120], pg_temp.id('SEUL'));
reset role; select pg_temp.facture('F-4', array[130], pg_temp.id('A'), null);
reset role; select pg_temp.facture('F-5', array[140], pg_temp.id('A'), 'materiaux', false);
reset role; select pg_temp.facture('F-VIEUX', array[160], pg_temp.id('A'), 'materiaux', true, current_date - 60);
reset role; select pg_temp.facture('F-6', array[170], pg_temp.id('A'));
reset role; select pg_temp.facture('F-7', array[180], pg_temp.id('A'));

-- ------------------------------------------------------------------ Sans date de départ, sans mode relié
select pg_temp.voie_personne();
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_envois_a_envoyer), 0, 'L5-01 : sans date de départ, rien n''est proposé');
  perform public.regler_date_envois(current_date - 30, 'alice@exemple.test');
  perform pg_temp.egal(public.regler_date_envois(current_date - 30, 'alice@exemple.test'), 'inchange', 'même date');
  perform pg_temp.egal((select count(*)::int from public.v_envois_a_envoyer where numero = 'F-VIEUX'), 0, 'L5-01 : avant la date de départ, jamais');
  -- B5 : en mode autonome, rien ne part.
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-1')))$q$), 'envoi_mode_autonome', 'B5 / L5-21');
  perform public.regler_mode_rentabilite('relie', current_date - 1, 'alice@exemple.test');
end $$;
do $$ begin
  perform pg_temp.egal(pg_temp.raisons('F-1'), 'ok:100.00,ok:200.00,ok:300.00', 'les trois parts');
  perform pg_temp.egal(pg_temp.raisons('F-3'), 'chantier_non_relie:120.00', 'chantier non relié');
  perform pg_temp.egal(pg_temp.raisons('F-4'), 'categorie:130.00', 'catégorie à choisir');
  perform pg_temp.egal((select raison from public.v_envois_a_envoyer where objet_id = pg_temp.id('F-5')), 'controles', 'contrôles à finir');
end $$;

-- ------------------------------------------------------------------ B0 : rien ne s'écrit sans les fonctions ; B7, B8 : qui peut quoi
do $$ begin
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.envois_lots (connecteur, empreinte, mots, voie, qui) values ('factice', 'x', 'x', 'clic', 'alice@exemple.test')$q$), 'envoi_par_fonction', 'B0');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.rentabilite_reglages (envois_depuis) values (current_date)$q$), 'envoi_par_fonction', 'B0 : réglages');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.envois_evenement(gen_random_uuid(), 'envoye_verifie')$q$), 'sqlstate:42501', 'B8 / B10 : la porte n''ajoute aucun résultat');
  -- B7 : pas une personne.
  perform pg_temp.devant('espace-a', 'n8n', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.envois_creer_lot('factice', 'e', 'm', '[{}]', 'alice@exemple.test')$q$), 'personne_obligatoire', 'B7 : n8n');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.envois_creer_lot('factice', 'e', 'm', '[{}]', 'alice@exemple.test')$q$), 'personne_obligatoire', 'B7 / L5-21 : assistant');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  set role robot_tiers;
  perform pg_temp.egal(pg_temp.detail_de($q$select public.envois_creer_lot('factice', 'e', 'm', '[{}]', 'alice@exemple.test')$q$), 'sqlstate:42501', 'B8 : le robot ne lance pas');
  perform pg_temp.egal(pg_temp.detail_de($q$insert into public.envois_tiers (lot_id) values (gen_random_uuid())$q$), 'sqlstate:42501', 'B8 : ni un envoi');
  reset role;
end $$;
do $$ declare v_role text; begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal((select string_agg(c.relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace
       and c.relname = any (array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages', 'v_envois_tiers', 'v_envois_a_envoyer'])
       and has_table_privilege(v_role, c.oid, 'select, insert, update, delete, truncate')), null::text, 'B8 : ' || v_role || ' : rien');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.envois_creer_lot(text, text, text, jsonb, text)', 'execute')
      or has_function_privilege(v_role, 'public.envois_evenement(uuid, text, jsonb)', 'execute'), false, 'B8 : ' || v_role || ' : aucune fonction');
  end loop;
end $$;

-- Les droits EXACTS du robot sur les objets de 209.
select pg_temp.egal((select string_agg(c.relname || ':' || p.p, ' ' order by c.relname, p.p) from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(p)
   where c.relnamespace = 'public'::regnamespace and (c.relname like '%envois%' or c.relname = 'rentabilite_reglages') and c.relkind in ('r', 'v') and has_table_privilege('robot_tiers', c.oid, p.p)),
  'envois_evenements:INSERT envois_evenements:SELECT envois_lots:SELECT envois_tiers:SELECT envois_tiers_parts:SELECT v_envois_tiers:SELECT', 'B8 : droits du robot');

-- ------------------------------------------------------------------ Le contenu change : refus (L5-03, L5-34)
select pg_temp.voie_personne();
do $$ declare v jsonb; begin
  v := pg_temp.envoi('F-1');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_set(v, '{parts,0,montant_ht}', '101')))), 'contenu_change', 'L5-03 : montant');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_set(v, '{parts,0,cible_ref}', '"c-b"')))), 'contenu_change', 'L5-34 : chantier');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_set(v, '{parts,0,categorie}', '"outils"')))), 'contenu_change', 'L5-34 : catégorie');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_set(v, '{numero_envoye}', '"AUTRE"')))), 'envoi_invalide', 'numéro étranger');
  perform pg_temp.egal((select count(*)::int from public.envois_lots), 0, 'rien n''est créé');
end $$;

-- ------------------------------------------------------------------ Un envoi partiel, B4, B6, B2, B3, puis vérifié : le suffixe (L5-10)
do $$ declare v_lot uuid; e uuid; begin
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-1', null, null, 1)));
  e := pg_temp.garder('E1', pg_temp.envoi_de(v_lot));
  perform pg_temp.egal(pg_temp.etat(e), 'prepare', 'préparé');
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-2')))$q$), 'lot_en_cours', 'B4 / L5-14');
  perform pg_temp.egal(pg_temp.raisons('F-1'), 'envoi_en_cours:100.00,envoi_en_cours:200.00,envoi_en_cours:300.00', 'B3 : la facture attend');
  perform pg_temp.egal(pg_temp.ev(e, 'envoye_verifie'), 'envoi_etat', 'B10 : pas vérifié sans appel');
  perform pg_temp.egal(pg_temp.ev(e, 'appel_lance'), 'ok', 'appel');
  perform pg_temp.egal(pg_temp.ev(e, 'appel_lance'), 'envoi_etat', 'B6 : un seul appel');
  perform pg_temp.egal(pg_temp.ev(e, 'remplace'), 'envoi_etat', 'B8 : le robot ne remplace pas');
  perform pg_temp.egal(pg_temp.ev(e, 'parti'), 'ok', 'parti');
  perform pg_temp.egal(pg_temp.etat(e), 'en_cours', 'en cours');
  perform pg_temp.egal(pg_temp.ev(e, 'envoye_verifie'), 'ok', 'vérifié');
  perform pg_temp.egal(pg_temp.etat(e), 'envoye_verifie', 'envoyée');
  perform pg_temp.egal(pg_temp.raisons('F-1'), 'ok:200.00,ok:300.00', 'L5-01 : ce qui est parti n''apparaît plus');
  perform pg_temp.egal((select max(nb_verifies) from public.v_envois_a_envoyer where objet_id = pg_temp.id('F-1')), 1, 'un envoi réussi : le suivant porte -2');
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-1')))$q$), 'numero_deja_servi', 'B1 : le numéro ne resert pas');
  -- B2 : la part partie, redemandée de force, est refusée.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_set(pg_temp.envoi('F-1', 'F-1-2'), '{parts}',
    (select jsonb_agg(to_jsonb(p)) from (select cle, ligne_id, cible_id, cible_ref, categorie, designation, quantite, montant_ht from public.envois_tiers_parts) p))))), 'deja_envoyee', 'B2');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-1', 'F-1-2', null, 1)));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'envoye_verifie');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-1', 'F-1-3')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'envoye_verifie');
  perform pg_temp.egal((select string_agg(numero_envoye, ',' order by ordre) from public.v_envois_tiers where objet_id = pg_temp.id('F-1')), 'F-1,F-1-2,F-1-3', 'L5-10');
  perform pg_temp.egal((select sum(montant_ht) from public.v_envois_tiers where objet_id = pg_temp.id('F-1')), 600.00, 'L5-10 : la somme');
  perform pg_temp.egal(pg_temp.raisons('F-1'), null::text, 'tout est parti');
end $$;

-- ------------------------------------------------------------------ Refusé : le même numéro revient (L5-11) ; coupures (L5-29, L5-30)
do $$ declare v_lot uuid; e uuid; e2 uuid; begin
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-2')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'refuse');
  perform pg_temp.egal(pg_temp.etat(e), 'refuse', 'refusé');
  perform pg_temp.egal(pg_temp.raisons('F-2'), 'ok:150.00', 'L5-06 : elle revient');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-2')));
  e2 := pg_temp.garder('E2', pg_temp.envoi_de(v_lot));
  perform pg_temp.egal((select numero_envoye || '/' || rang_essai from public.v_envois_tiers where envoi_id = e2), 'F-2/2', 'L5-11 : même numéro');
  -- L5-29 : coupé avant l'appel.
  perform pg_temp.vieillir('envois_lots', 11);
  perform pg_temp.egal(pg_temp.etat(e2), 'non_parti', 'L5-29 : pas parti');
  perform pg_temp.egal(pg_temp.ev(e2, 'appel_lance'), 'envoi_etat', 'L5-29 : il ne partira plus');
  perform pg_temp.egal(pg_temp.raisons('F-2'), 'ok:150.00', 'L5-29 : elle revient cochée');
  -- L5-30 : coupé entre l'appel et le résultat.
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-2')));
  e := pg_temp.garder('E3', pg_temp.envoi_de(v_lot));
  perform pg_temp.ev(e, 'appel_lance');
  perform pg_temp.vieillir('envois_evenements', 11);
  perform pg_temp.vieillir('envois_lots', 11);
  perform pg_temp.egal(pg_temp.etat(e), 'a_verifier', 'L5-30 / L5-20 : à vérifier, jamais « pas parti »');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(jsonb_build_object('objet_id', pg_temp.id('F-2'))))), 'envoi_invalide', 'envoi mal formé');
end $$;

-- ------------------------------------------------------------------ B9 : réessayer seulement après deux relectures qui ne retrouvent rien (L5-33)
create or replace function pg_temp.retenter(p_envoi uuid) returns jsonb language sql as $$
  select jsonb_build_object('objet_id', t.objet_id, 'numero_origine', t.numero_origine, 'numero_envoye', t.numero_envoye, 'fournisseur_id', t.fournisseur_id,
    'fournisseur_nom', t.fournisseur_nom, 'date_objet', t.date_objet, 'remplace_id', t.envoi_id,
    'parts', (select jsonb_agg(to_jsonb(p) - 'id' - 'envoi_id' - 'rang') from (select cle, ligne_id, cible_id, cible_ref, categorie, designation, quantite, montant_ht from public.envois_tiers_parts where envoi_id = t.envoi_id) p))
    from public.v_envois_tiers t where t.envoi_id = p_envoi
$$;
grant execute on function pg_temp.retenter(uuid) to public;
do $$ declare e uuid := pg_temp.id('E3'); v_lot uuid; begin
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'reessai_refuse', 'B9 : aucune relecture');
  perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.vieillir('envois_evenements', 6);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'reessai_refuse', 'B9 : une seule');
  perform pg_temp.ev(e, 'relu_introuvable');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.retenter(e)));
  perform pg_temp.egal(pg_temp.etat(e), 'remplace', 'B9 : l''ancien est clos');
  perform pg_temp.egal((select numero_envoye || '/' || rang_essai || '/' || nb_parts from public.v_envois_tiers where lot_id = v_lot), 'F-2/4/1', 'même numéro, mêmes parts');
  perform pg_temp.ev(pg_temp.envoi_de(v_lot), 'non_parti');
  perform pg_temp.egal(pg_temp.etat(pg_temp.envoi_de(v_lot)), 'non_parti', 'temps épuisé : dit tout de suite');
end $$;
-- Deux relectures trop rapprochées : refusé.
do $$ declare v_lot uuid; e uuid; begin
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-6')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'relu_introuvable'); perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'reessai_refuse', 'B9 : moins de 5 minutes');
  perform pg_temp.egal(pg_temp.ev(e, 'refuse'), 'envoi_etat', 'un refus ne vient pas après une relecture');
end $$;

-- ------------------------------------------------------------------ « Noter l'envoi » n'est jamais « vérifié » (L5-33)
do $$ declare e uuid; begin
  e := public.envois_noter('factice', pg_temp.envoi('F-7'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.etat(e), 'a_verifier', 'noté : à vérifier');
  perform pg_temp.egal(pg_temp.raisons('F-7'), 'a_verifier:180.00', 'L5-12');
  perform pg_temp.egal(pg_temp.ev(e, 'envoye_verifie'), 'ok', 'la relecture tranche');
  -- Aucun journal automatique sur les envois.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom like 'envois\_%'), 0, 'aucun montant au journal');
end $$;
reset role;

-- ------------------------------------------------------------------ B-1 (relecture) : une ligne envoyée qui change de destination ne repart jamais
reset role; select pg_temp.facture('F-8', array[100, 200, 300], pg_temp.id('A'));
select pg_temp.voie_personne();
create or replace function pg_temp.ligne(p_nom text, p_pos int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = pg_temp.id(p_nom) and l.position = p_pos and l.archive_le is null
$$;
create or replace function pg_temp.ranger(p_nom text, p_pos int, p_reponse text, p_chantier uuid default null) returns void language plpgsql as $$
declare v_f uuid := pg_temp.id(p_nom); v_l uuid := pg_temp.ligne(p_nom, p_pos);
begin
  perform public.affecter_facture(v_f, 'ou', 'ligne', null, v_l, p_pos, p_reponse, p_chantier, null, null,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = v_f and e.question = 'ou' and e.niveau = 'ligne' and e.bon_numero is null and e.ligne_id = v_l),
    (select i.chantier_id from public.factures_identite i where i.id = v_f), 'alice@exemple.test');
end $$;
grant execute on function pg_temp.ligne(text, int), pg_temp.ranger(text, int, text, uuid) to public;
do $$ declare v_lot uuid; e uuid; v jsonb; v_force jsonb; begin
  perform pg_temp.ranger('F-8', 3, 'aucun');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-8', null, null, 1)));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'envoye_verifie');
  perform pg_temp.egal(pg_temp.raisons('F-8'), 'ok:200.00', 'avant le changement');
  v := pg_temp.envoi('F-8', 'F-8-2');   -- le récapitulatif d'avant le changement
  perform pg_temp.ranger('F-8', 1, 'chantier', pg_temp.id('B'));
  perform pg_temp.egal(pg_temp.raisons('F-8'), 'modifiee:100.00,modifiee:200.00', 'B-1 / R-1 : la ligne déplacée ne repart pas, ni le reste de la facture');
  -- Forcée : par le chemin ordinaire, puis le contrôle par ligne lui-même.
  select jsonb_set(v, '{parts}', jsonb_build_array(to_jsonb(p))) into v_force from (select a.cle, a.ligne_id, a.cible_id, a.cible_ref, a.categorie, a.designation, a.quantite, a.montant_ht
    from public.v_envois_a_envoyer a where a.objet_id = pg_temp.id('F-8') and a.raison = 'modifiee' and a.montant_ht = 200) p;   -- la ligne restée intacte
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(v_force))), 'contenu_change', 'B-1 : refusée au clic');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.envois_noter(%L, %L, %L)', 'factice', v_force, 'alice@exemple.test')), 'contenu_change', 'B-1 : ni notée');
end $$;

-- ------------------------------------------------------------------ B9 : une relecture « trouvé » entre deux « introuvable » remet le compte à zéro ; B2 sur « remplace »
reset role; select pg_temp.facture('F-9', array[110], pg_temp.id('A'));
reset role; select pg_temp.facture('F-10', array[120, 130], pg_temp.id('A'));
select pg_temp.voie_personne();
do $$ declare v_lot uuid; e uuid; e2 uuid; begin
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-9')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.vieillir('envois_evenements', 6);
  perform pg_temp.voie_robot();
  perform public.envois_evenement(e, 'a_verifier', '{"ecart": "Montant."}');
  perform pg_temp.voie_personne();
  perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'reessai_refuse', 'B9 : un « trouvé » entre les deux');
  -- B2 : un envoi refusé, puis ses parts parties autrement (autre numéro) : le réessai de l'ancien est refusé.
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-10')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'refuse');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-10', 'F-10-9')));
  e2 := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e2, 'appel_lance'); perform pg_temp.ev(e2, 'envoye_verifie');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'deja_envoyee', 'B2 : sur « remplace »');
end $$;

-- ------------------------------------------------------------------ R-1 : le montant d'une part envoyée passe sur une autre clé (« reste ») ; la part « aucun chantier » masque le filet global
reset role; select pg_temp.facture('F-11', array[100, 200, 300], pg_temp.id('A'));
select pg_temp.voie_personne();
do $$ declare v_lot uuid; e uuid; begin
  perform pg_temp.ranger('F-11', 3, 'aucun');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-11', null, null, 1)));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'envoye_verifie');
  perform public.corriger_ligne(pg_temp.ligne('F-11', 1), 'ligne_montant_ht', '50', false, 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.raisons('F-11'), 'modifiee:200.00,modifiee:50.00', 'R-1 : rien ne repart, ni l''autre ligne ni le reste');
  perform pg_temp.egal(pg_temp.envoi('F-11', 'F-11-2'), null::jsonb, 'R-1 : rien à envoyer');
end $$;

-- ------------------------------------------------------------------ R-2 : un réessai (refusé ou introuvable) revérifie l'affectation du jour
reset role; select pg_temp.facture('F-12', array[140, 150], pg_temp.id('A'));
reset role; select pg_temp.facture('F-13', array[160, 170], pg_temp.id('A'));
select pg_temp.voie_personne();
do $$ declare v_lot uuid; e uuid; begin
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-12')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'refuse');
  perform pg_temp.ranger('F-12', 1, 'chantier', pg_temp.id('B'));
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'contenu_change', 'R-2 : refusé, ligne changée de chantier');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-13')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.vieillir('envois_evenements', 6);
  perform pg_temp.ev(e, 'relu_introuvable');
  perform pg_temp.ranger('F-13', 1, 'chantier', pg_temp.id('B'));
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.lancer(%L)', jsonb_build_array(pg_temp.retenter(e)))), 'contenu_change', 'R-2 : introuvable, ligne changée de chantier');
  perform pg_temp.egal(pg_temp.etat(e), 'a_verifier', 'R-2 : l''ancien n''est pas clos');
end $$;

-- ------------------------------------------------------------------ Les parts « Stock » partent aussi : sans chantier, avec une catégorie ; refusées, elles se réessaient
reset role; select pg_temp.facture('F-STOCK', array[110, 120], pg_temp.id('A'));
reset role; select pg_temp.facture('F-STSANS', array[130], pg_temp.id('A'), null);
select pg_temp.voie_personne();
do $$ declare v_lot uuid; e uuid; begin
  perform pg_temp.ranger('F-STOCK', 2, 'stock');
  perform pg_temp.ranger('F-STSANS', 1, 'stock');
  perform pg_temp.egal(pg_temp.raisons('F-STOCK'), 'ok:110.00,ok:120.00', 'Stock : envoyable');
  perform pg_temp.egal(pg_temp.raisons('F-STSANS'), 'categorie:130.00', 'Stock sans catégorie : elle attend');
  perform pg_temp.egal((select cible_nom || ':' || coalesce(cible_id::text, 'sans') || ':' || coalesce(cible_ref, 'sans') from public.v_envois_a_envoyer
    where objet_id = pg_temp.id('F-STOCK') and ou = 'stock'), 'Stock:sans:sans', 'Stock : aucun chantier');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.envoi('F-STOCK')));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'refuse');
  v_lot := pg_temp.lancer(jsonb_build_array(pg_temp.retenter(e)));
  e := pg_temp.envoi_de(v_lot);
  perform pg_temp.ev(e, 'appel_lance'); perform pg_temp.ev(e, 'envoye_verifie');
  perform pg_temp.egal(pg_temp.raisons('F-STOCK'), null::text, 'Stock : parti, il ne revient pas');
  perform pg_temp.egal((select count(*)::int from public.envois_tiers_parts where envoi_id = e and cible_id is null and cible_ref is null), 1, 'Stock : la part est rangée sans chantier');
end $$;

-- ------------------------------------------------------------------ La colonne « bon » : le numéro du bon qui couvre la ligne ; vide hors bon et pour le « reste »
reset role;
-- Comme pg_temp.facture, avec une lecture qui porte un bon (BL-700 : lignes 1 et 2) et un en-tête de 100 € de plus que les lignes.
do $$
declare v_f uuid; v_l jsonb;
begin
  select jsonb_agg(jsonb_build_object('reference_fournisseur', 'B' || i, 'designation', 'Article ' || i, 'quantite', 1, 'unite', 'u', 'prix_unitaire_ht', m, 'montant_ht', m, 'taux_tva', 20) order by i)
    into v_l from unnest(array[100, 200, 300]) with ordinality x(m, i);
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', '');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', 'F-BON', current_date - 3, 700, 0, 700, 'facture', jsonb_build_object('numero', 'F-BON', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7200031')),
    'lignes_lues', jsonb_build_array(100, 200, 300), 'bons', jsonb_build_array(jsonb_build_object('numero', 'BL-700', 'premiere_ligne', 1, 'derniere_ligne', 2))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = pg_temp.id('A'), decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  perform public.affecter_facture(v_f, 'quoi', 'facture', null, null, null, 'categorie', null, 'materiaux', null, null, pg_temp.id('A'), 'alice@exemple.test');
  perform pg_temp.garder('F-BON', v_f);
end $$;
select pg_temp.voie_personne();
do $$ begin
  perform pg_temp.egal((select string_agg(coalesce(bon, 'vide') || ':' || montant_ht, ',' order by rang_ligne) from public.v_envois_a_envoyer where objet_id = pg_temp.id('F-BON')),
    'BL-700:100.00,BL-700:200.00,vide:300.00,vide:100.00', 'bon : lignes couvertes, ligne hors bon, reste');
  perform pg_temp.egal((select count(*)::int from public.v_envois_a_envoyer where objet_id = pg_temp.id('F-BON') and ligne_id is null and bon is null), 1, 'bon : la dernière part est le « reste »');
  perform pg_temp.egal(has_function_privilege('porte', 'public.envois_bons(uuid)', 'execute'), true, 'bon : la porte exécute envois_bons');
  perform pg_temp.egal(has_function_privilege('robot_tiers', 'public.envois_bons(uuid)', 'execute'), false, 'bon : pas le robot');
end $$;

-- ------------------------------------------------------------------ L5-01 : jamais un avoir, une facture de test, rejetée ou sans numéro
reset role;
create or replace function pg_temp.autre(p_nom text, p_numero text, p_montant numeric, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid;
begin
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', '');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_numero, current_date - 3, p_montant, 0, p_montant, p_type, jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7200031'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'Z' || p_nom, 'designation', 'Article ' || p_nom, 'quantite', 1, 'unite', 'u',
    'prix_unitaire_ht', p_montant, 'montant_ht', p_montant, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  return pg_temp.garder(p_nom, v_f);
end $$;
grant execute on function pg_temp.autre(text, text, numeric, text) to public;
select pg_temp.autre('AVOIR', 'AV-1', 140, 'avoir');
reset role; select pg_temp.autre('SANSNUM', null, 150);
reset role; select pg_temp.autre('REJET', 'RJ-1', 160);
reset role; select pg_temp.facture('TEST-1', array[170], pg_temp.id('A'));
select pg_temp.voie_personne();
do $$ begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = pg_temp.id('A'), decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid()
   where id in (pg_temp.id('AVOIR'), pg_temp.id('SANSNUM'));
  perform public.rejeter_facture(pg_temp.id('REJET'), 'erreur', 'Pas pour nous', null, 'a_valider', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_envois_a_envoyer where objet_id = pg_temp.id('TEST-1')) > 0, true, 'témoin : avant la marque test');
  perform public.marquer_test_facture(pg_temp.id('TEST-1'), true, 'alice@exemple.test');
  perform pg_temp.egal((select string_agg(coalesce(numero, 'sans'), ',') from public.v_envois_a_envoyer
    where objet_id in (pg_temp.id('AVOIR'), pg_temp.id('SANSNUM'), pg_temp.id('REJET'), pg_temp.id('TEST-1'))), null::text, 'L5-01');
end $$;
reset role;

-- ------------------------------------------------------------------ Rejeu, retour arrière, remise en place
select pg_temp.devant('', 'migration', 'migration');
\ir ../migrations/209_envois_tiers.sql
\ir ../scripts/209-revenir.sql
\ir ../scripts/209-revenir.sql
\ir ../migrations/209_envois_tiers.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/209_envois_tiers.sql
do $$ begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.envois_tiers', 'update') or has_table_privilege('robot_reflets', 'public.envois_tiers', 'select')
    or has_table_privilege('indicateurs', 'public.envois_evenements', 'select') or has_table_privilege('robot_tiers', 'public.envois_lots', 'insert'), false, 'droits après rejeu');
end $$;
