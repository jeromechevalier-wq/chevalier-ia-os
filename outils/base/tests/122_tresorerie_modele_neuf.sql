-- 122 : la BASE de la Trésorerie « nouveau modèle » (migration 122, brief T1). Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test dans la liste des deux, bob@exemple.test
-- dans la maison mais NON listé, « Société A », « Personne A », « Fournisseur A », montants ronds). Chaque message d'erreur commence par le numéro du critère (T1-3…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date, jamais en dur) : le test passe quel que soit le jour où on le lance.
-- Ce que ce fichier ne prouve PAS (il vit dans tester-tresorerie-rejeu.mjs, qui rejoue la base avec la 082 d'origine) : le rejeu complet avec des données dedans (T1-1), la base d'avant (T1-2), la lecture
-- avant / après des lignes d'avant (T1-9), les colonnes de la vue avant / après (T1-12), le retour arrière (T1-17), les comptages (T1-18) et les droits avant / après (T1-7, dernier point).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : ils se lancent avec « node outils/base/tester.js » puis avec « --comme-cloudsql ».
\ir aides.inc

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.a_avertissement(p jsonb, p_code text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(p -> 'avertissements') a where a ->> 'code' = p_code) $$;
create or replace function pg_temp.nb_avertissements(p jsonb) returns integer language sql as $$ select jsonb_array_length(p -> 'avertissements') $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
-- Une écriture directe dans la table, comme le ferait un compte qui pose lui-même la marque du cadenas : seules les règles de la table (clés, contraintes) sont mises à l'épreuve.
create or replace function pg_temp.direct(p_sql text) returns void language plpgsql as $$
begin
  perform set_config('app.tresorerie_porte', '1', false);
  execute p_sql;
  perform set_config('app.tresorerie_porte', '', false);
end $$;
create or replace function pg_temp.facture_achats(p_nom text, p_num text, p_ttc numeric, p_type text) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, date '2026-11-02', p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
create or replace function pg_temp.essai_robot(p_role text, p_sql text) returns text language plpgsql as $$
declare v_avant text := current_user; v_n bigint; v_detail text;
begin
  execute format('set role %I', p_role);
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    execute format('set role %I', v_avant);
    return 'erreur:' || sqlstate || ':' || coalesce(v_detail, '');
  end;
  execute format('set role %I', v_avant);
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- Les ids du test.
create temp table t122 (cle text primary key, id uuid);
grant select, insert, update on t122 to public;
create or replace function pg_temp.k(p_cle text) returns uuid language sql as $$ select id from t122 where cle = p_cle $$;
-- Un mouvement du nouveau modèle, par la vraie fonction, vers une personne qui porte les étiquettes données ; rend l'identifiant de la ligne.
create or replace function pg_temp.mouvement_personne(p_nom text, p_codes text[], p_sens text default 'fournisseur') returns uuid language plpgsql as $$
declare v_p uuid; v_e uuid[];
begin
  select coalesce(array_agg(e.id), '{}') into v_e from public.crmsql_etiquettes e where e.code = any (p_codes);
  v_p := public.crmsql_creer_personne(p_nom, null, null, null, null, null, null, null, v_e, false, 'alice@exemple.test');
  insert into t122 values ('p:' || p_nom, v_p);
  return pg_temp.id_de(public.tresorerie_ajouter_mouvement(p_sens, null, v_p, null, 10, pg_temp.aujourdhui() + 3));
end $$;
create or replace function pg_temp.mouvement_organisation(p_nom text, p_codes text[], p_sens text default 'fournisseur') returns uuid language plpgsql as $$
declare v_o uuid; v_e uuid[];
begin
  select coalesce(array_agg(e.id), '{}') into v_e from public.crmsql_etiquettes e where e.code = any (p_codes);
  v_o := public.crmsql_creer_organisation(p_nom, null, null, null, null, null, null, null, null, v_e, false, 'alice@exemple.test');
  insert into t122 values ('o:' || p_nom, v_o);
  return pg_temp.id_de(public.tresorerie_ajouter_mouvement(p_sens, null, null, v_o, 10, pg_temp.aujourdhui() + 3));
end $$;
create or replace function pg_temp.vue(p_ligne uuid, p_colonne text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from public.tresorerie_v_echeances where ligne_id = $1', p_colonne) into v using p_ligne;
  return v;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : alice listée dans les deux espaces, bob jamais ; deux fournisseurs des Achats (un par espace)
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
with n as (insert into public.fournisseurs (nom) values ('Fournisseur A') returning id) insert into t122 select 'fournisseur_a', id from n;
insert into t122 values ('facture_1', pg_temp.facture_achats('Fournisseur A', 'FA-1', null, 'facture'));
insert into t122 values ('facture_2', pg_temp.facture_achats('Fournisseur A', 'FA-2', null, 'facture'));
insert into t122 values ('facture_77', pg_temp.facture_achats('Fournisseur A', 'FA-77', 90, 'facture'));
select pg_temp.entrer('espace-b', 'migration');
with n as (insert into public.fournisseurs (nom) values ('Fournisseur B') returning id) insert into t122 select 'fournisseur_b', id from n;

set role porte;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.devant('espace-b', 'alice@exemple.test');
insert into t122 values ('personne_b', public.crmsql_creer_personne('Personne B', null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
insert into t122 values ('organisation_b', public.crmsql_creer_organisation('Société B', null, null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
insert into t122 select 'mouvement_b', pg_temp.id_de(public.tresorerie_ajouter_mouvement('client', null, pg_temp.k('personne_b'), null, 70, pg_temp.aujourdhui() + 2));
select pg_temp.devant('espace-a', 'alice@exemple.test');
insert into t122 values ('personne_a', public.crmsql_creer_personne('Personne A', null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
insert into t122 values ('organisation_a', public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
insert into t122 values ('personne_archivee', public.crmsql_creer_personne('Personne Archivée', null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
insert into t122 values ('organisation_archivee', public.crmsql_creer_organisation('Société Archivée', null, null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test'));
select public.crmsql_archiver_personne(pg_temp.k('personne_archivee'), 'alice@exemple.test');
select public.crmsql_archiver_organisation(pg_temp.k('organisation_archivee'), 'alice@exemple.test');
reset role;

-- ------------------------------------------------------------------ T1-6 : la fonction neuve crée UNE ligne, UNE échéance, UNE ligne d'historique ; les sept refus ; rien n'est écrit après un refus
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; v_l uuid; v_n_l int; v_n_e int; v_n_h int; v_f uuid := pg_temp.k('fournisseur_a'); v_pa uuid := pg_temp.k('personne_a'); v_oa uuid := pg_temp.k('organisation_a');
begin
  perform pg_temp.egal((select p.prosecdef from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tresorerie_ajouter_mouvement'), false, 'T1-6 : la fonction n''est pas security definer');
  v := public.tresorerie_ajouter_mouvement('fournisseur', null, v_pa, null, 100, pg_temp.aujourdhui() + 5);
  v_l := pg_temp.id_de(v);
  insert into t122 values ('mouvement_a', v_l);
  perform pg_temp.egal((v ->> 'ok')::boolean, true, 'T1-6 : { ok }');
  perform pg_temp.egal(pg_temp.nb_avertissements(v), 0, 'T1-6 : aucun avertissement pour une échéance à venir');
  perform pg_temp.egal((select l.sens || '|' || l.personne_id::text || '|' || l.montant_ttc::text || '|' || l.origine || '|' || l.avoir::text from public.tresorerie_lignes l where l.id = v_l),
                       'fournisseur|' || v_pa::text || '|100.00|saisie|false', 'T1-6 : la ligne : sens, personne, montant, origine saisie, avoir faux');
  perform pg_temp.egal((select (l.numero is null and l.date_piece is null and l.societe_id is null and l.facture_id is null and l.fournisseur_id is null and l.organisation_id is null)
                          from public.tresorerie_lignes l where l.id = v_l), true, 'T1-6 : ni numéro, ni date de pièce, ni société, ni facture, ni autre clé');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances e where e.ligne_id = v_l), 1, 'T1-6 : une seule échéance');
  perform pg_temp.egal((select e.rang || '|' || e.date_saisie::text || '|' || coalesce(e.moyen, '-') || '|' || (e.date_lue is null)::text from public.tresorerie_echeances e where e.ligne_id = v_l),
                       '1|' || (pg_temp.aujourdhui() + 5)::text || '|-|true', 'T1-6 : rang 1, date donnée = date saisie, sans moyen, sans date lue');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.ligne_id = v_l), 1, 'T1-6 : une ligne d''historique');
  perform pg_temp.egal((select h.action || '|' || h.qui || '|' || (h.apres ->> 'sens') || '|' || (h.apres ->> 'personne_id') || '|' || (h.apres ->> 'montant_ttc') || '|' || (h.apres ->> 'date_echeance')
                          from public.tresorerie_historique h where h.ligne_id = v_l),
                       'creer_ligne|alice@exemple.test|fournisseur|' || v_pa::text || '|100.00|' || (pg_temp.aujourdhui() + 5)::text, 'T1-6 : l''historique dit qui, quoi, combien, quand');
  -- Les trois sortes de clé, les deux sens.
  v := public.tresorerie_ajouter_mouvement('client', v_f, null, null, 12.5, pg_temp.aujourdhui() + 1);
  insert into t122 values ('mouvement_fournisseur', pg_temp.id_de(v));
  v := public.tresorerie_ajouter_mouvement('client', null, null, v_oa, 250, pg_temp.aujourdhui() + 1);
  insert into t122 values ('mouvement_organisation', pg_temp.id_de(v));
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.sens is not null), 3, 'T1-6 : trois mouvements du nouveau modèle dans l''espace');
  -- Avertit sans bloquer : échéance déjà passée.
  v := public.tresorerie_ajouter_mouvement('fournisseur', null, v_pa, null, 5, pg_temp.aujourdhui() - 3);
  insert into t122 values ('mouvement_passe', pg_temp.id_de(v));
  perform pg_temp.egal(pg_temp.a_avertissement(v, 'date_passee'), true, 'T1-6 : une échéance passée avertit (date_passee) sans bloquer');
  -- Les sept refus (et rien n'est écrit après chacun).
  select count(*)::int into v_n_l from public.tresorerie_lignes;
  select count(*)::int into v_n_e from public.tresorerie_echeances;
  select count(*)::int into v_n_h from public.tresorerie_historique;
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''autre'', null, %L, null, 10, %L)', v_pa, pg_temp.aujourdhui()), 'sens_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(null, null, %L, null, 10, %L)', v_pa, pg_temp.aujourdhui()), 'sens_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, null, null, 10, %L)', pg_temp.aujourdhui()), 'avec_qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', %L, %L, null, 10, %L)', v_f, v_pa, pg_temp.aujourdhui()), 'avec_qui_unique');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, %L, 10, %L)', v_pa, v_oa, pg_temp.aujourdhui()), 'avec_qui_unique');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', %L, %L, %L, 10, %L)', v_f, v_pa, v_oa, pg_temp.aujourdhui()), 'avec_qui_unique');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)', gen_random_uuid(), pg_temp.aujourdhui()), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, null, %L, 10, %L)', gen_random_uuid(), pg_temp.aujourdhui()), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', %L, null, null, 10, %L)', gen_random_uuid(), pg_temp.aujourdhui()), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)', pg_temp.k('personne_archivee'), pg_temp.aujourdhui()), 'fiche_archivee');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, null, %L, 10, %L)', pg_temp.k('organisation_archivee'), pg_temp.aujourdhui()), 'fiche_archivee');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 0, %L)', v_pa, pg_temp.aujourdhui()), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, -5, %L)', v_pa, pg_temp.aujourdhui()), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, null, %L)', v_pa, pg_temp.aujourdhui()), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10.005, %L)', v_pa, pg_temp.aujourdhui()), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10000000000, %L)', v_pa, pg_temp.aujourdhui()), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, null)', v_pa), 'date_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), v_n_l, 'T1-6 : aucune ligne écrite après un refus');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances), v_n_e, 'T1-6 : aucune échéance écrite après un refus');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), v_n_h, 'T1-6 : aucune ligne d''historique après un refus');
end $$;
reset role;

-- ------------------------------------------------------------------ T1-3, T1-5 : « au plus un » et le sens, tenus par la BASE (écriture directe qui contourne la fonction)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_pa text := pg_temp.k('personne_a')::text; v_oa text := pg_temp.k('organisation_a')::text; v_f text := pg_temp.k('fournisseur_a')::text; v_fa uuid; v_s uuid; v_n int;
        v_ent text := 'insert into public.tresorerie_lignes (sens, fournisseur_id, personne_id, organisation_id, societe_id, facture_id, montant_ttc, avoir) values ';
begin
  select count(*)::int into v_n from public.tresorerie_lignes;
  v_s := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  -- Refusés : deux clés (toutes les paires), zéro clé avec un sens, une clé sans sens, société ou facture avec une clé, ni société, ni facture, ni sens.
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', %L, %L, null, null, null, 10, false)', v_f, v_pa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, %L, null, null, 10, false)', v_pa, v_oa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', %L, null, %L, null, null, 10, false)', v_f, v_oa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', %L, %L, %L, null, null, 10, false)', v_f, v_pa, v_oa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || '(''client'', null, null, null, null, null, 10, false)'), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(null, null, %L, null, null, null, 10, false)', v_pa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(null, %L, null, null, null, null, 10, false)', v_f)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, null, %L, null, 10, false)', v_pa, v_s)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(null, null, %L, null, %L, null, 10, false)', v_pa, v_s)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || '(null, null, null, null, null, null, 10, false)'), 'MESSAGE:tresorerie_lignes_modele_neuf');
  -- Ni société, ni facture, ni sens : refusé (l'ancienne garantie « une société ou une facture » est gardée pour l'ancien modèle).
  perform pg_temp.doit_echouer('select pg_temp.direct(''insert into public.tresorerie_lignes (montant_ttc) values (10)'')', 'MESSAGE:tresorerie_lignes_modele_neuf');
  -- Une facture des Achats et une clé neuve : refusé.
  v_fa := pg_temp.k('facture_1');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, null, null, %L, null, false)', v_pa, v_fa)), 'MESSAGE:tresorerie_lignes_modele_neuf');
  -- La liste fermée du sens : « client » et « fournisseur », rien d'autre ; l'avoir est interdit sur le nouveau modèle.
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''autre'', null, %L, null, null, null, 10, false)', v_pa)), 'MESSAGE:tresorerie_lignes_sens_liste');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, null, null, null, 10, true)', v_pa)), 'MESSAGE:tresorerie_lignes_avoir_neuf');
  -- Acceptés : le nouveau modèle bien formé (les trois clés, les deux sens) ; l'ancien modèle (une société, ou une facture, ou LES DEUX : la vieille règle disait « OU » sans l'interdire).
  perform pg_temp.direct(v_ent || format('(''client'', %L, null, null, null, null, 10, false)', v_f));
  perform pg_temp.direct(v_ent || format('(''fournisseur'', null, %L, null, null, null, 10, false)', v_pa));
  perform pg_temp.direct(v_ent || format('(''fournisseur'', null, null, %L, null, null, 10, false)', v_oa));
  perform pg_temp.direct(v_ent || format('(null, null, null, null, %L, null, 10, true)', v_s));
  perform pg_temp.direct(v_ent || format('(null, null, null, null, %L, %L, null, false)', v_s, v_fa));
  perform pg_temp.direct(v_ent || format('(null, null, null, null, null, %L, null, false)', pg_temp.k('facture_2')));
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), v_n + 6, 'T1-3 : six lignes acceptées, aucune des refusées n''est écrite');
  -- Catalogue : les règles existent, validées ; la vieille règle n'existe plus.
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid = 'public.tresorerie_lignes'::regclass and k.conname = 'tresorerie_lignes_societe_ou_facture'), 0,
                       'T1-3 : la vieille règle « société OU facture » est retirée');
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid = 'public.tresorerie_lignes'::regclass
                         and k.conname in ('tresorerie_lignes_un_seul_lien_neuf', 'tresorerie_lignes_modele_neuf', 'tresorerie_lignes_sens_liste', 'tresorerie_lignes_avoir_neuf') and k.convalidated), 4,
                       'T1-3 : les quatre règles neuves existent et sont validées');
  perform pg_temp.egal((select pg_get_constraintdef(k.oid) from pg_constraint k where k.conrelid = 'public.tresorerie_lignes'::regclass and k.conname = 'tresorerie_lignes_un_seul_lien_neuf'),
                       'CHECK ((num_nonnulls(fournisseur_id, personne_id, organisation_id) <= 1))', 'T1-3 : « au plus un » ne porte que sur les trois colonnes neuves');
end $$;
reset role;
-- Le compte propriétaire (superutilisateur dans le mode normal, sinon la sécurité par ligne forcée le laisse sans ligne) : mêmes refus quand il écrit lui-même.
select pg_temp.devant('espace-a', 'migration');
do $$
declare v_pa text := pg_temp.k('personne_a')::text; v_f text := pg_temp.k('fournisseur_a')::text;
begin
  if (select r.rolsuper from pg_roles r where r.rolname = current_user) then
    perform set_config('app.tresorerie_porte', '1', false);
    perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (sens, fournisseur_id, personne_id, montant_ttc) values (''client'', %L, %L, 10)', v_f, v_pa), 'MESSAGE:tresorerie_lignes_modele_neuf');
    perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (fournisseur_id, montant_ttc) values (%L, 10)', v_f), 'MESSAGE:tresorerie_lignes_modele_neuf');
    perform pg_temp.doit_echouer('insert into public.tresorerie_lignes (montant_ttc) values (10)', 'MESSAGE:tresorerie_lignes_modele_neuf');
    perform set_config('app.tresorerie_porte', '', false);
  else
    raise notice 'T1-3 : le compte propriétaire n''est pas superutilisateur : la sécurité par ligne forcée l''empêche d''écrire, cas sauté (vrai avec --comme-cloudsql)';
  end if;
end $$;
-- Les lignes écrites à la main ci-dessus ne servent plus : elles restent (rien ne s'efface) mais les essais suivants comptent par identifiant.

-- ------------------------------------------------------------------ T1-4 : une clé vers un autre espace, ou vers une fiche inexistante, est refusée ; une fiche archivée aussi
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_pb text := pg_temp.k('personne_b')::text; v_ob text := pg_temp.k('organisation_b')::text; v_fb text := pg_temp.k('fournisseur_b')::text;
        v_ent text := 'insert into public.tresorerie_lignes (sens, fournisseur_id, personne_id, organisation_id, montant_ttc) values ';
begin
  -- Par la base (écriture directe) : la clé étrangère passe par (espace_id, id).
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, null, 10)', v_pb)), 'MESSAGE:tresorerie_lignes_personne_fk');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, null, %L, 10)', v_ob)), 'MESSAGE:tresorerie_lignes_organisation_fk');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', %L, null, null, 10)', v_fb)), 'MESSAGE:tresorerie_lignes_fournisseur_fk');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, %L, null, 10)', gen_random_uuid())), 'MESSAGE:tresorerie_lignes_personne_fk');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', null, null, %L, 10)', gen_random_uuid())), 'MESSAGE:tresorerie_lignes_organisation_fk');
  perform pg_temp.doit_echouer(format('select pg_temp.direct(%L)', v_ent || format('(''client'', %L, null, null, 10)', gen_random_uuid())), 'MESSAGE:tresorerie_lignes_fournisseur_fk');
  -- Par la fonction : la fiche d'un autre espace est introuvable (la sécurité par ligne la cache).
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)', v_pb, pg_temp.aujourdhui()), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, null, %L, 10, %L)', v_ob, pg_temp.aujourdhui()), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', %L, null, null, 10, %L)', v_fb, pg_temp.aujourdhui()), 'fiche_introuvable');
  -- Fiche archivée du répertoire : refusée (fiche_archivee, essayé aussi en T1-6) ; une fiche archivée n'empêche pas de LIRE ses mouvements d'avant (T1-10).
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)', pg_temp.k('personne_archivee'), pg_temp.aujourdhui()), 'fiche_archivee');
end $$;
reset role;

-- ------------------------------------------------------------------ T1-7 : le cadenas et les droits
-- État 1 (installation neuve) : l'écriture directe passe toujours par le cadenas ; porte exécute la fonction neuve, aucun robot ni public ; personne n'efface ni ne vide.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_pa uuid := pg_temp.k('personne_a'); v_r text; v_f text := 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)';
begin
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (sens, personne_id, montant_ttc) values (''client'', %L, 10)', v_pa), 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set urgent = true', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_echeances (ligne_id, rang) values (%L, 9)', pg_temp.k('mouvement_a')), 'tresorerie_par_fonction');
  perform pg_temp.egal(has_function_privilege('porte', v_f, 'execute'), true, 'T1-7 : porte exécute la fonction neuve');
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), false, 'T1-7 (1) : ' || v_r || ' n''exécute pas la fonction neuve');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = v_f::regprocedure and a.grantee = 0), 0, 'T1-7 : public n''exécute pas la fonction neuve');
  foreach v_r in array array['public', 'porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if v_r = 'public' or exists (select 1 from pg_roles where rolname = v_r) then
      perform pg_temp.egal((select count(*)::int from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                             where c.relnamespace = 'public'::regnamespace and c.relname like 'tresorerie\_%' and c.relkind = 'r' and a.privilege_type in ('DELETE', 'TRUNCATE')
                               and a.grantee = coalesce((select r.oid from pg_roles r where r.rolname = v_r), 0)), 0, 'T1-7 : ' || v_r || ' n''a ni delete ni truncate sur les tables du module');
    end if;
  end loop;
end $$;
reset role;
-- États 2 et 3 (dans une transaction annulée) : après un rejeu de 007 (qui redonne à robot_reflets et indicateurs le droit d'exécuter toute fonction), puis après un rejeu de 122.
begin;
\ir ../migrations/007_droits_et_registre.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_pa uuid := pg_temp.k('personne_a'); v_r text; v_sql text;
begin
  v_sql := format('select count(*) from (select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)) x', v_pa, pg_temp.aujourdhui());
  foreach v_r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(pg_temp.essai_robot(v_r, v_sql), 'erreur:P0001:acces_refuse', 'T1-7 (2) : juste après 007, ' || v_r || ' est refusé PAR LA FONCTION (acces_refuse), pas par les droits');
  end loop;
  foreach v_r in array array['robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_r, 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)', 'execute'), false, 'T1-7 (2) : ' || v_r || ' n''exécute toujours pas la fonction neuve');
  end loop;
end $$;
\ir ../migrations/122_tresorerie_modele_neuf.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_r text; v_f text := 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)';
begin
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), false, 'T1-7 (3) : après un rejeu de 122, ' || v_r || ' n''exécute pas la fonction neuve');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', v_f, 'execute'), true, 'T1-7 (3) : après un rejeu de 122, porte l''exécute');
end $$;
rollback;

-- ------------------------------------------------------------------ T1-8 : la sécurité par ligne : un mouvement de espace-a est invisible depuis espace-b et pour qui n'est pas dans la liste
set role porte;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.id = pg_temp.k('mouvement_a')), 0, 'T1-8 : espace-b ne voit pas le mouvement de espace-a');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances v where v.ligne_id = pg_temp.k('mouvement_a')), 0, 'T1-8 : espace-b ne le voit pas dans la vue non plus');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.sens is not null), 1, 'T1-8 : espace-b ne voit que son propre mouvement');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances v where v.ligne_id = pg_temp.k('mouvement_b')), 1, 'T1-8 : espace-b lit son mouvement dans la vue');
  perform pg_temp.egal((select v.nom from public.tresorerie_v_echeances v where v.ligne_id = pg_temp.k('mouvement_b')), 'Personne B', 'T1-8 : le nom lu est celui de SA fiche');
end $$;
select pg_temp.devant('espace-a', 'bob@exemple.test');
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T1-8 : bob n''est pas dans la liste : accès fermé');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 0, 'T1-8 : bob ne lit aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances), 0, 'T1-8 : la vue rend 0 ligne hors accès');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_mouvement(''client'', null, %L, null, 10, %L)', pg_temp.k('personne_a'), pg_temp.aujourdhui()), 'acces_refuse');
end $$;
reset role;

-- ------------------------------------------------------------------ T1-10 : la vue lit le sens, le signe et le nom du nouveau modèle ; renommer la fiche change le nom ; une fiche archivée garde son nom
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_pa uuid := pg_temp.k('personne_a'); v_l uuid; v_ligne_oa uuid := pg_temp.k('mouvement_organisation'); v_ligne_f uuid := pg_temp.k('mouvement_fournisseur');
begin
  v_l := pg_temp.k('mouvement_a');
  perform pg_temp.egal(pg_temp.vue(v_l, 'sens'), 'fournisseur', 'T1-10 : le sens vient de la ligne');
  perform pg_temp.egal(pg_temp.vue(v_l, 'montant_signe'), '-100.00', 'T1-10 : un décaissement (sens fournisseur) sort en négatif');
  perform pg_temp.egal(pg_temp.vue(v_l, 'a_payer'), 'true', 'T1-10 : un décaissement est « à payer »');
  perform pg_temp.egal(pg_temp.vue(v_l, 'nom'), 'Personne A', 'T1-10 : le nom est lu sur la fiche de la personne');
  perform pg_temp.egal(pg_temp.vue(v_ligne_oa, 'montant_signe'), '250.00', 'T1-10 : un encaissement (sens client) entre en positif');
  perform pg_temp.egal(pg_temp.vue(v_ligne_oa, 'nom'), 'Société A', 'T1-10 : le nom est lu sur la fiche de l''organisation');
  perform pg_temp.egal(pg_temp.vue(v_ligne_f, 'nom'), 'Fournisseur A', 'T1-10 : le nom est lu sur le fournisseur des Achats');
  perform pg_temp.egal(pg_temp.vue(v_ligne_f, 'montant_signe'), '12.50', 'T1-10 : encaissement vers un fournisseur des Achats : positif');
  perform pg_temp.egal(pg_temp.vue(v_l, 'avoir'), 'false', 'T1-10 : jamais d''avoir sur le nouveau modèle');
  perform pg_temp.egal(pg_temp.vue(v_l, 'societe_id'), null, 'T1-10 : pas de société');
  perform pg_temp.egal(pg_temp.vue(v_l, 'origine'), 'saisie', 'T1-10 : origine saisie');
  perform pg_temp.egal(pg_temp.vue(v_l, 'sans_montant'), 'false', 'T1-10 : le montant est lu');
  -- Renommer la fiche : le nom affiché sur le mouvement change (décision 58 : le nom d'aujourd'hui).
  perform public.crmsql_modifier_personne(v_pa, jsonb_build_object('nom', 'Personne A renommée'), null, false, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.vue(v_l, 'nom'), 'Personne A renommée', 'T1-10 : renommer la fiche change le nom affiché sur le mouvement');
  -- Archiver la fiche : le mouvement garde son nom.
  perform public.crmsql_archiver_personne(v_pa, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.vue(v_l, 'nom'), 'Personne A renommée', 'T1-10 : une fiche archivée garde son nom lu');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances v where v.ligne_id = v_l), 1, 'T1-10 : la ligne est toujours là');
  perform public.crmsql_remettre_personne(v_pa, false, 'alice@exemple.test');
  -- Un nom qui manque ne fait jamais disparaître la ligne (fiche invisible : aucune jointure interne).
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances v where v.sens is not null and v.nom is null), 0, 'T1-10 : aucun mouvement sans nom ici');
end $$;
reset role;
-- Un nom qui manque : la ligne reste, nom vide. Fabriqué par le propriétaire (la fiche est cachée à porte par une étiquette de ligne d'un autre espace : impossible) ; on prouve le « left join »
-- dans le texte de la vue.
do $$
begin
  perform pg_temp.egal((select count(*)::int from regexp_matches(pg_get_viewdef('public.tresorerie_v_echeances'::regclass), 'JOIN (public\.)?(fournisseurs|crmsql_personnes|crmsql_organisations) ', 'g')), 3,
                       'T1-10 : trois jointures neuves (fournisseurs, personnes, organisations)');
  perform pg_temp.egal((select count(*)::int from regexp_matches(pg_get_viewdef('public.tresorerie_v_echeances'::regclass), 'LEFT JOIN (public\.)?(fournisseurs|crmsql_personnes|crmsql_organisations) ', 'g')), 3,
                       'T1-10 : toutes les trois sont des jointures EXTERNES (une ligne ne disparaît jamais parce qu''un nom manque)');
end $$;

-- ------------------------------------------------------------------ T1-11 : famille et salaires du nouveau modèle, lus sur les étiquettes ACTIVES de la fiche
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid; v_p uuid; v_cot uuid; v_tva uuid; v_sal uuid; v_s uuid; v_ls uuid;
begin
  select e.id into v_cot from public.crmsql_etiquettes e where e.code = 'cotisations';
  select e.id into v_tva from public.crmsql_etiquettes e where e.code = 'tva';
  select e.id into v_sal from public.crmsql_etiquettes e where e.code = 'salarie';
  v_l := pg_temp.mouvement_personne('Personne Cot', array['cotisations']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'cotisations|false', 'T1-11 : étiquette cotisations : famille cotisations');
  v_l := pg_temp.mouvement_personne('Personne Tva', array['tva']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'tva|false', 'T1-11 : étiquette tva : famille tva');
  v_l := pg_temp.mouvement_personne('Personne Les Deux', array['cotisations', 'tva']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille'), 'cotisations', 'T1-11 : cotisations ET tva : cotisations l''emporte');
  v_l := pg_temp.mouvement_personne('Personne Salariée', array['salarie']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'normal|true', 'T1-11 : étiquette salarie : salaires vrai, famille normale');
  v_l := pg_temp.mouvement_personne('Personne Salariée Tva', array['salarie', 'tva']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'tva|true', 'T1-11 : salarie est indépendante de la famille');
  v_l := pg_temp.mouvement_personne('Personne Sans Étiquette', array[]::text[]);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'normal|false', 'T1-11 : sans étiquette : normal, salaires faux');
  v_l := pg_temp.mouvement_personne('Personne Client', array['client', 'tiers']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'normal|false', 'T1-11 : d''autres étiquettes protégées ne changent rien');
  -- Une étiquette RETIRÉE (actif faux) ne compte plus.
  v_l := pg_temp.mouvement_personne('Personne Retirée', array['cotisations', 'salarie']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'cotisations|true', 'T1-11 : avant le retrait');
  perform public.crmsql_poser_etiquettes_personne(pg_temp.k('p:Personne Retirée'), '{}'::uuid[], 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes pe where pe.personne_id = pg_temp.k('p:Personne Retirée') and not pe.actif), 2, 'T1-11 : les deux liens sont retirés (actif faux), pas effacés');
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'normal|false', 'T1-11 : une étiquette retirée ne compte plus');
  -- Une organisation : mêmes règles.
  v_l := pg_temp.mouvement_organisation('Société Tva', array['tva']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'tva|false', 'T1-11 : organisation tva');
  v_l := pg_temp.mouvement_organisation('Société Salariale', array['salarie', 'cotisations', 'tva']);
  perform pg_temp.egal(pg_temp.vue(v_l, 'famille') || '|' || pg_temp.vue(v_l, 'salaires'), 'cotisations|true', 'T1-11 : organisation cotisations + tva + salarie');
  -- Un mouvement vers un FOURNISSEUR DES ACHATS : pas d'étiquette à lire, famille normale, salaires faux.
  perform pg_temp.egal(pg_temp.vue(pg_temp.k('mouvement_fournisseur'), 'famille') || '|' || pg_temp.vue(pg_temp.k('mouvement_fournisseur'), 'salaires'), 'normal|false',
                       'T1-11 : fournisseur des Achats : normal, salaires faux');
  -- Le vieux modèle ne bouge pas : la société lit sa famille et ses salaires, comme avant ; une ligne d'Achats est « fournisseur, normal, salaires faux ».
  v_s := pg_temp.id_de(public.tresorerie_creer_societe('Société Cotisations', 'fournisseur', 'cotisations', true));
  v_ls := pg_temp.id_de(public.tresorerie_ajouter_ligne(v_s, 'F-9', pg_temp.aujourdhui(), 80, false, pg_temp.aujourdhui() + 4, null, false));
  perform pg_temp.egal(pg_temp.vue(v_ls, 'famille') || '|' || pg_temp.vue(v_ls, 'salaires') || '|' || pg_temp.vue(v_ls, 'sens') || '|' || pg_temp.vue(v_ls, 'montant_signe') || '|' || pg_temp.vue(v_ls, 'nom'),
                       'cotisations|true|fournisseur|-80.00|Société Cotisations', 'T1-11 : une ligne du vieux modèle se lit comme avant');
  v_s := pg_temp.id_de(public.tresorerie_creer_societe('Société Cliente', 'client'));
  v_ls := pg_temp.id_de(public.tresorerie_ajouter_ligne(v_s, 'F-10', pg_temp.aujourdhui(), 30, true, pg_temp.aujourdhui() + 4, null, false));
  perform pg_temp.egal(pg_temp.vue(v_ls, 'sens') || '|' || pg_temp.vue(v_ls, 'montant_signe') || '|' || pg_temp.vue(v_ls, 'avoir'), 'client|-30.00|true', 'T1-11 : un avoir client sort en négatif, comme avant');
end $$;
reset role;

-- ------------------------------------------------------------------ T1-13 : la reprise du classeur (087) et « c'est la même » (101) ne voient pas un mouvement du nouveau modèle, sans erreur
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; v_lot jsonb; v_fa uuid; v_la uuid; v_ls uuid; v_s uuid; v_n_avant int; v_vue_avant text;
begin
  select count(*)::int into v_n_avant from public.tresorerie_lignes where sens is not null;
  select md5(string_agg(x::text, ',' order by x::text)) into v_vue_avant from (select l.id, l.sens, l.personne_id, l.montant_ttc from public.tresorerie_lignes l where l.sens is not null) x;
  -- « C'est la même » : une ligne d'Achats d'un fournisseur et une ligne saisie de la société de même nom (vrai) ; le mouvement du nouveau modèle vers ce fournisseur (faux, sans erreur).
  v_fa := pg_temp.k('facture_77');
  v_la := pg_temp.id_de(public.tresorerie_ajouter_ligne_facture(v_fa));
  v_s := pg_temp.id_de(public.tresorerie_creer_societe('Fournisseur A', 'fournisseur'));
  v_ls := pg_temp.id_de(public.tresorerie_ajouter_ligne(v_s, 'F-77', pg_temp.aujourdhui(), 90, false, pg_temp.aujourdhui() + 4, null, false));
  perform pg_temp.egal(public.tresorerie_meme_societe(v_la, v_ls), true, 'T1-13 : témoin : une ligne saisie de la société de même nom est « la même société »');
  perform pg_temp.egal(public.tresorerie_meme_societe(v_la, pg_temp.k('mouvement_fournisseur')), false, 'T1-13 : un mouvement du nouveau modèle n''est jamais « la même société » (et ne fait pas d''erreur)');
  perform pg_temp.egal(public.tresorerie_meme_societe(v_la, pg_temp.k('mouvement_a')), false, 'T1-13 : un mouvement vers une personne : idem');
  -- La reprise : appliquée pour de bon avec un mouvement du nouveau modèle dans l'espace ; elle ne le touche pas et ne le compte pas.
  v_lot := jsonb_build_object('version', 1, 'cree_le', pg_temp.aujourdhui(), 'empreinte', repeat('ab', 32),
    'totaux', jsonb_build_object('nb', 2, 'nb_payees', 0, 'nb_non_payees', 2, 'a_payer', 10000, 'a_recevoir', 5000, 'delegation', 0),
    'lignes', jsonb_build_array(
      jsonb_build_object('cle', repeat('a1', 16), 'societe', 'Société Reprise A', 'sens', 'fournisseur', 'numero', 'FA-1', 'date_piece', null, 'montant', 10000, 'avoir', false,
                         'echeance', pg_temp.aujourdhui() + 7, 'moyen', 'virement', 'etat', 'a_payer', 'regle_le', null, 'source', '2026-01'),
      jsonb_build_object('cle', repeat('b1', 16), 'societe', 'Société Reprise B', 'sens', 'client', 'numero', 'FC-1', 'date_piece', null, 'montant', 5000, 'avoir', false,
                         'echeance', pg_temp.aujourdhui() + 7, 'moyen', null, 'etat', 'a_payer', 'regle_le', null, 'source', '2026-01')));
  v := public.tresorerie_reprise_appliquer(v_lot, true);
  perform pg_temp.egal((v ->> 'nouvelles')::int, 2, 'T1-13 : à blanc : deux lignes seraient reprises, le mouvement du nouveau modèle n''en fait pas partie');
  v := public.tresorerie_reprise_appliquer(v_lot, false, 'REPRENDRE 2 LIGNES');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 2, 'T1-13 : appliquée : deux lignes reprises');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.origine = 'reprise'), 2, 'T1-13 : deux lignes d''origine « reprise »');
  v := public.tresorerie_reprise_appliquer(v_lot, false, 'REPRENDRE 0 LIGNES');
  perform pg_temp.egal((v ->> 'deja')::int, 2, 'T1-13 : rejouée : les deux sont « déjà reprises » (le mouvement du nouveau modèle n''est ni reprise ni « déjà reprise »)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where sens is not null), v_n_avant, 'T1-13 : les mouvements du nouveau modèle sont intacts (nombre)');
  perform pg_temp.egal((select md5(string_agg(x::text, ',' order by x::text)) from (select l.id, l.sens, l.personne_id, l.montant_ttc from public.tresorerie_lignes l where l.sens is not null) x), v_vue_avant,
                       'T1-13 : les mouvements du nouveau modèle sont intacts (contenu)');
end $$;
reset role;

-- ------------------------------------------------------------------ T1-15 : registre, mode d'emploi, commentaire « À SUPPRIMER »
do $$
declare v_c text; v_n int;
begin
  foreach v_c in array array['personne_id', 'sens', 'fournisseur_id', 'organisation_id'] loop
    perform pg_temp.egal((select m.modifiable from pg_temp.mode_champs() m where m.objet = 'tresorerie_lignes' and m.champ = v_c), 'non', 'T1-15 : la colonne ' || v_c || ' est décrite dans le mode d''emploi, non modifiable à la main');
  end loop;
  select count(*)::int into v_n from pg_attribute a
   where a.attrelid = 'public.tresorerie_lignes'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_temp.mode_champs() m where m.objet = 'tresorerie_lignes' and m.champ = a.attname);
  perform pg_temp.egal(v_n, 0, 'T1-15 : chaque colonne de tresorerie_lignes a sa ligne de mode d''emploi');
  perform pg_temp.egal(obj_description('public.tresorerie_societes'::regclass, 'pg_class') like 'À SUPPRIMER pour les mouvements%', true, 'T1-15 : le commentaire de la table des sociétés dit « À SUPPRIMER »');
  perform pg_temp.egal((select r.explication like 'À SUPPRIMER pour les mouvements%' from pg_temp.registre() r where r.nom_table = 'tresorerie_societes'), true, 'T1-15 : le registre dit « À SUPPRIMER »');
  perform pg_temp.egal((select m.phrase_sans_creer like '%À SUPPRIMER pour les mouvements%' from pg_temp.mode_objets() m where m.objet = 'tresorerie_societes'), true, 'T1-15 : le mode d''emploi dit « À SUPPRIMER »');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets() m where m.objet like 'tresorerie\_%' and m.creer), 0, 'T1-15 : rien de la trésorerie ne se crée dans un tableau');
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() r where r.nom_table like 'tresorerie\_%'), (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'tresorerie\_%'),
                       'T1-15 : aucune table tresorerie_ neuve (autant de tables que de lignes de registre)');
  -- Le nom exact de chaque règle neuve est dans la liste des « listes fermées » validées (le surveillant les contrôle).
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid = 'public.tresorerie_lignes'::regclass and not k.convalidated), 0, 'T1-15 : aucune règle non validée sur tresorerie_lignes');
end $$;

-- Fin : rien n'est resté d'ouvert (la marque du cadenas est vide, aucun rôle changé).
do $$
begin
  perform pg_temp.egal(coalesce(current_setting('app.tresorerie_porte', true), ''), '', 'T1-6 : la marque du cadenas est retirée à la fin');
end $$;
