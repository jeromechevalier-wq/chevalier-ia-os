-- Décor INVENTÉ du test du service d'envoi (outils/base/tester-envois.mjs). Base jetable seulement. Copie du début de tests/209_envois_tiers.sql.
-- 209 : L'ENVOI DES ACHATS, CÔTÉ BASE : les verrous B0 à B10, l'état calculé, ce qui peut partir, le numéro. Données INVENTÉES seulement, montants à partir de 100 €.
\ir ../tests/aides.inc
reset role;
\ir ../tests/interrupteur-eteint.inc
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

