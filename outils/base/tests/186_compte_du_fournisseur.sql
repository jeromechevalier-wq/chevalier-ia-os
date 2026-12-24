-- 186 : LE COMPTE DU FOURNISSEUR (l'étoile de « Compte de la facture »). Données INVENTÉES seulement, exemples à 100 €. Critères CF-B1 à CF-B16. Aides reprises du test 181.
-- Chaque geste est un ordre séparé quand la date compte (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '186s';
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.etat_de(p_sql text) returns text language plpgsql as $$
begin
  begin execute p_sql; exception when others then return sqlstate; end;
  return 'ok';
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p186 (nom text primary key, id uuid);
grant select, insert, update on p186 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p186 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p186 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
create or replace function pg_temp.lg(p_des text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)
$$;
-- s(lettre) : le SIREN inventé du Fournisseur A ou B dans l'espace courant.
create or replace function pg_temp.s(p text) returns text language sql as $$
  select pg_temp.siren('74' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || case p when 'A' then '1' else '2' end)
$$;
-- hors(table, sql) : une écriture directe, gardes éteints le temps de l'ordre (préparer un état d'avant).
create or replace function pg_temp.hors(p_table text, p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('alter table public.%I disable trigger user', p_table);
  execute p_sql;
  execute format('alter table public.%I enable trigger user', p_table);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;

-- fa(nom, fournisseur, articles[, codes]) : une facture « à valider », une ligne à 100 € par article. Sans code : p_codes null.
create or replace function pg_temp.fa(p_nom text, p_f text, p_articles text[], p_codes text[] default null, p_type text default 'facture', p_ht numeric default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; n int := array_length(p_articles, 1);
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', p_codes[i], 'designation', p_articles[i], 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
    into v_l from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, '2026-12-10', coalesce(p_ht, 100 * n), 0, coalesce(p_ht, 100 * n), p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.lig(p_f text, p_pos int) returns uuid language sql as $$ select v.ligne_id from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" = p_pos $$;
-- co(facture, position) : « état numéro source|raison » ; position null : toute la facture.
create or replace function pg_temp.co(p_f text, p_pos int default null) returns text language sql as $$
  select concat_ws(' ', v.etat, k.numero, v.source, v.raison) from public.v_comptes_facture v left join public.v_comptes_comptables k on k.id = v.compte_id
   where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.cpt(p_numero text) returns uuid language sql as $$ select c.id from public.v_comptes_comptables c where c.numero = p_numero $$;
-- choisir(facture, position, numéro | comme | vide)
create or replace function pg_temp.choisir(p_f text, p_pos int, p_quoi text) returns text language sql as $$
  select public.affecter_compte(v.facture_id, case when v.ligne_id is null then 'facture' else 'ligne' end, v.ligne_id,
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'compte' end, pg_temp.cpt(p_quoi), v.ordre, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.cat(p_f text, p_pos int, p_cat text) returns void language sql as $$
  select public.affecter_facture(pg_temp.id(p_f), 'quoi', case when p_pos is null then 'facture' else 'ligne' end, null, case when p_pos is not null then pg_temp.lig(p_f, p_pos) end, null, 'categorie', null, p_cat, null,
    null, (select i.chantier_id from public.factures_identite i where i.id = pg_temp.id(p_f)), current_setting('app.utilisateur'))
$$;
-- carnet(désignation) : « numéro mode suite » du lien en vigueur chez A.
create or replace function pg_temp.carnet(p_d text) returns text language sql as $$
  select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite) from public.v_carnet_comptes v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA')
$$;

-- ------------------------------------------------------------------ Le décor : deux fournisseurs, des comptes inventés
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"601000","libelle":"Achats de matières","utile":true,"categories":["materiaux"]},{"numero":"606300","libelle":"Petit outillage","utile":true,"categories":["outils"]},
  {"numero":"613500","libelle":"Location de matériel","utile":true,"categories":["locations"]},{"numero":"613510","libelle":"Location courte","utile":true,"categories":["locations"]},
  {"numero":"606400","libelle":"Fournitures de bureau"},{"numero":"699999","libelle":"Ancien compte","utile":true,"categories":["autres"]}]'::jsonb);
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare v text; x record; f text; n int; begin
  foreach f in array array['A', 'B'] loop
    for n in 0..99 loop v := pg_temp.s(f) || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
    select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s(f), 'Fournisseur ' || f, 'Agence ' || f, 'Ville', 'alice@exemple.test');
    perform pg_temp.garder('F' || f, x.entreprise_id);
  end loop;
end $$;

-- regle([lettre]) : « numéro mode suite validés autres » du lien « toute la facture » en vigueur ; « rien » s'il n'y en a pas.
create or replace function pg_temp.regle(p text default 'A') returns text language sql as $$
  select coalesce((select concat_ws(' ', v.compte_numero, v.mode_ia, v.validations_de_suite, v.valides, v.autres) from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p)), 'rien')
$$;
create or replace function pg_temp.regle_id(p text default 'A') returns uuid language sql as $$ select v.id from public.v_carnet_comptes v where v.designation is null and v.fournisseur_id = pg_temp.id('F' || p) $$;
create or replace function pg_temp.regler(p_mode text, p text default 'A') returns uuid language sql as $$
  select public.regler_mode_compte(v.id, p_mode, v.mode_ia) from public.v_carnet_comptes v where v.id = pg_temp.regle_id(p)
$$;
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := public.valider_comptes_auto(100);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
reset role;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;

-- ------------------------------------------------------------------ CF-B1 : le premier choix fait naître le lien du fournisseur, aucun lien d'article ; il n'est pas compté validé
select pg_temp.fa('F1', 'A', array['Conseil', 'Courrier', 'Greffe'], array['C-1', 'K-1', 'G-1']);
select pg_temp.egal(pg_temp.co('F1') || ' ' || (select v.retenable::text || ' ' || coalesce(v.lien_id::text, 'sans lien') from public.v_comptes_facture v where v.facture_id = pg_temp.id('F1') and v.ligne_id is null), 'a_choisir aucun true sans lien', 'CF-B1 : fournisseur reconnu, rien de retenu');
select pg_temp.egal(pg_temp.choisir('F1', null, '606400'), 'ecrit', 'CF-B1 : choisir');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 0 0', 'CF-B1 : le lien est né, sans validation');
select pg_temp.egal((select count(*)::int from public.v_carnet_comptes), 1, 'CF-B1 : aucun lien d''article');
select pg_temp.egal((select v.verdict || ' ' || coalesce(v.ligne_id::text, 'sans ligne') from public.carnet_comptes_verdicts v), 'appris sans ligne', 'CF-B1 : le verdict');
select pg_temp.choisir('F1', 3, '613500');
select pg_temp.egal(pg_temp.carnet('Greffe') || ' / ' || pg_temp.regle(), '613500 manuel 0 / 606400 manuel 0 0 0', 'CF-B1 : un choix sur une ligne apprend l''article, pas la règle');
-- Vider puis reprendre le même compte sur la facture de naissance : toujours pas « validé ».
select pg_temp.choisir('F1', null, 'vide');
select pg_temp.egal(pg_temp.co('F1'), 'propose 606400 fournisseur', 'CF-B1 : vidée, la règle propose');
select pg_temp.choisir('F1', null, '606400');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 0 0', 'CF-B1 : le même choix ne compte pas deux fois');
-- Le premier choix reprend une proposition affichée (la catégorie) : il compte comme validé.
select pg_temp.fa('FB1', 'B', array['Conseil'], array['C-1']);
select pg_temp.cat('FB1', null, 'materiaux');
select pg_temp.egal(pg_temp.co('FB1'), 'propose 601000 habituel', 'CF-B1 : rien chez l''autre fournisseur, la catégorie propose');
select pg_temp.choisir('FB1', null, '601000');
select pg_temp.egal(pg_temp.regle('B'), '601000 manuel 1 1 0', 'CF-B1 : né d''une proposition validée');

-- ------------------------------------------------------------------ CF-B2 : la facture suivante : proposée ; une catégorie différente suit ; l'article qui a son lien garde son compte
select pg_temp.fa('F2', 'A', array['Conseil', 'Réunion', 'Greffe'], array['C-1', 'R-1', 'G-1']);
select pg_temp.cat('F2', null, 'materiaux'), pg_temp.cat('F2', 2, 'outils');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F2'), pg_temp.co('F2', 1), pg_temp.co('F2', 2), pg_temp.co('F2', 3)), 'propose 606400 fournisseur / herite 606400 / herite 606400 / propose 613500 carnet', 'CF-B2 : la règle passe devant la catégorie');
select pg_temp.egal((select string_agg(m."position" || ':' || m.compte_numero || ':' || m.etat_compte, ' ' order by m."position") from public.v_comptes_montants m where m.facture_id = pg_temp.id('F2')),
  '1:606400:propose 2:606400:propose 3:613500:propose', 'CF-B2 : le tableau : proposé, à valider');
-- Une personne choisit un autre compte pour la facture : les lignes sans compte à elles suivent CE choix.
select pg_temp.fa('F2b', 'A', array['Réunion', 'Conseil'], array['R-1', 'C-1']);
select pg_temp.cat('F2b', 1, 'outils');
-- La règle passe devant « tous les articles dans le même compte ».
select pg_temp.fa('F2c', 'A', array['Greffe', 'Réunion'], array['G-1', 'R-1']);
select pg_temp.egal(pg_temp.co('F2c'), 'propose 606400 fournisseur', 'CF-B2 : une ligne sans compte à elle : la règle');

-- ------------------------------------------------------------------ CF-B3 : valider compte des FACTURES de suite ; un lien d'article qui dit pareil est validé aussi
select pg_temp.choisir('F2', null, '606400');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 1 1 0', 'CF-B3 : une');
select pg_temp.fa('F3', 'A', array['Conseil'], array['C-1']), pg_temp.fa('F4', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('F3', null, '606400'), pg_temp.choisir('F4', null, '606400');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 3 3 0', 'CF-B3 : trois factures de suite');
select pg_temp.choisir('F4', null, 'vide');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 2 2 0', 'CF-B3 : vidée, elle ne compte plus');
select pg_temp.choisir('F4', null, '606400');
select public.regler_mode_compte(pg_temp.regle_id(), 'manuel', 'manuel');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 3 0', 'CF-B3 : « Non » : la suite repart à zéro');
-- L'article « Tampon » dit le même compte que la facture : validé avec elle, « aucun » quand la case est vidée.
select pg_temp.fa('F5', 'A', array['Tampon', 'Conseil'], array['T-1', 'C-1']), pg_temp.fa('F6', 'A', array['Tampon', 'Conseil'], array['T-1', 'C-1']);
select pg_temp.choisir('F5', 1, '606400');
select pg_temp.choisir('F6', null, '606400');
select pg_temp.egal(pg_temp.carnet('Tampon') || ' / ' || coalesce(pg_temp.carnet('Conseil'), 'rien'), '606400 manuel 1 / rien', 'CF-B3 : le lien d''article qui dit pareil est validé, aucun ne naît');
select pg_temp.choisir('F6', null, 'vide');
select pg_temp.egal(pg_temp.carnet('Tampon'), '606400 manuel 0', 'CF-B3 : vidée : l''article ne compte plus');
select pg_temp.choisir('F6', null, '606400');

-- ------------------------------------------------------------------ CF-B4 : un autre choix est compté, le lien ne change pas, la suite repart ; changer d'avis déplace la facture
select pg_temp.egal(pg_temp.regle(), '606400 manuel 1 4 0', 'CF-B4 : avant');
select pg_temp.choisir('F2b', null, '613500');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 4 1', 'CF-B4 : un autre choix : compté, le lien garde son compte');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F2b'), pg_temp.co('F2b', 1), pg_temp.co('F2b', 2)), 'valide 613500 / herite 613500 / herite 613500', 'CF-B4 : les lignes suivent la personne, même d''une autre catégorie');
select pg_temp.choisir('F2b', null, '613510');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 4 1', 'CF-B4 : la même facture ne compte qu''une fois');
select pg_temp.choisir('F3', null, '613500');
select pg_temp.egal(pg_temp.regle(), '606400 manuel 0 3 2', 'CF-B4 : une facture validée puis changée passe de « validé » à « autre choix »');
select pg_temp.choisir('F3', null, '606400');
select pg_temp.fa('F7', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.co('F7'), 'propose 606400 fournisseur', 'CF-B4 : la facture suivante propose toujours la règle');

-- ------------------------------------------------------------------ CF-B12 : chaque ligne a déjà son compte : « par_ligne », règle ou pas ; un reste hors des lignes : la règle
select pg_temp.fa('P1', 'A', array['Greffe', 'Tampon'], array['G-1', 'T-1']), pg_temp.fa('P2', 'A', array['Greffe'], array['G-1'], 'facture', 120);
select pg_temp.egal(concat_ws(' / ', pg_temp.co('P1'), pg_temp.co('P1', 1), pg_temp.co('P1', 2)), 'par_ligne / propose 613500 carnet / propose 606400 carnet', 'CF-B12 : chaque ligne a le sien');
select pg_temp.egal(pg_temp.co('P2'), 'propose 606400 fournisseur', 'CF-B12 : il reste un montant hors des lignes');

-- ------------------------------------------------------------------ CF-B10, CF-B11 : un avoir, une autre agence : la même règle
select pg_temp.fa('A1', 'A', array['Conseil'], array['C-1'], 'avoir');
select pg_temp.egal(pg_temp.co('A1'), 'propose 606400 fournisseur', 'CF-B10 : un avoir');
select pg_temp.egal((select m.compte_numero || ' ' || m.montant_ht || ' ' || m.etat_compte from public.v_comptes_montants m where m.facture_id = pg_temp.id('A1')), '606400 -100.00 propose', 'CF-B10 : en moins dans le tableau');
do $$ declare v text; x record; n int; k int := 0; begin
  for n in 0..99 loop
    v := pg_temp.s('A') || '001' || lpad(n::text, 2, '0');
    if public.luhn_valide(v) then exit; end if;
  end loop;
  select * into x from public.creer_agence_et_fournisseur(v, pg_temp.s('A'), 'Fournisseur A', 'Deuxième agence', 'Autre ville', 'alice@exemple.test');
  perform pg_temp.garder('agence2', x.agence_id), pg_temp.garder('FA2', x.entreprise_id);
end $$;
select pg_temp.egal(pg_temp.id('FA2') = pg_temp.id('FA'), true, 'CF-B11 : le même fournisseur, deux agences');
select pg_temp.fa('A2', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(public.fournisseur_lu_facture(pg_temp.id('A2')) = pg_temp.id('FA'), true, 'CF-B11 : avant l''agence');
select public.poser_agence_facture(pg_temp.id('A2'), null, pg_temp.id('agence2'), 'alice@exemple.test');
select pg_temp.egal((select i.etablissement_id = pg_temp.id('agence2') from public.factures_identite i where i.id = pg_temp.id('A2'))::text || ' ' || pg_temp.co('A2'), 'true propose 606400 fournisseur', 'CF-B11 : la deuxième agence choisie : la même règle');

-- ------------------------------------------------------------------ CF-B5, CF-B6, CF-B7 : L'AUTOMATIQUE
select pg_temp.fa('V0', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CF-B7 : aucune étoile automatique');
select pg_temp.regler('auto');
select pg_temp.fa('V1', 'A', array['Conseil', 'Greffe', 'Relevé'], array['C-1', 'G-1', 'L-1']);
select pg_temp.fa('V2', 'A', array['Conseil'], array['C-1']), pg_temp.fa('V3', 'A', array['Conseil'], array['C-1']), pg_temp.fa('V4', 'A', array['Conseil', 'Réunion'], array['C-1', 'R-1']);
select pg_temp.fa('V5', 'A', array['Greffe', 'Tampon'], array['G-1', 'T-1']);
select pg_temp.choisir('V2', null, '613500'), pg_temp.choisir('V3', null, '613500'), pg_temp.choisir('V4', 2, '606300');
select pg_temp.choisir('V3', null, 'vide');
create temp table avant as select (select count(*) from public.carnet_comptes) as n, (select count(*) from public.carnet_comptes_verdicts) as v;
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'CF-B5 : seule V1 reçoit le compte de la facture');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('V1'), pg_temp.co('V1', 1), pg_temp.co('V1', 2), pg_temp.co('V1', 3)), 'valide 606400 / herite 606400 / propose 613500 carnet / herite 606400', 'CF-B5 : la ligne dont l''étoile est en pointillés reste proposée, les autres suivent');
select pg_temp.egal((select v.origine || ' ' || v.choisi_par from public.v_comptes_facture v where v.facture_id = pg_temp.id('V1') and v.ligne_id is null), 'automatique robot:regles', 'CF-B5 : la trace');
select pg_temp.egal((select count(*)::int from public.comptes_factures c where c.facture_id = pg_temp.id('V1')), 1, 'CF-B5 : rien d''écrit pour les lignes');
select pg_temp.egal((select string_agg(m."position" || ':' || m.etat_compte, ' ' order by m."position") from public.v_comptes_montants m where m.facture_id = pg_temp.id('V1')), '1:valide 2:propose 3:valide', 'CF-B5 : le tableau : choisi');
select pg_temp.egal((select a.n = (select count(*) from public.carnet_comptes) and a.v = (select count(*) from public.carnet_comptes_verdicts) from avant a), true, 'CF-B5 : rien d''appris, rien de compté');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('V0'), pg_temp.co('F7')), 'propose 606400 fournisseur / propose 606400 fournisseur', 'CF-B7 : arrivées avant : proposées, jamais posées');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('V2'), pg_temp.co('V3'), pg_temp.co('V4')), 'valide 613500 / propose 606400 fournisseur / propose 606400 fournisseur', 'CF-B7 : une personne a répondu (compte, case vidée, ou une ligne) : laissée');
select pg_temp.egal((select count(*)::int from public.comptes_factures c where c.facture_id in (pg_temp.id('V2'), pg_temp.id('V3'), pg_temp.id('V4'), pg_temp.id('V5')) and c.origine = 'automatique'), 0, 'CF-B7 : rien de posé par le robot');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CF-B7 : une seule fois');
-- Le lien de l'article passe aussi en automatique ; une ligne dont l'article dit le même compte que la facture suit, sans rien écrire.
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) from public.v_carnet_comptes v where v.designation in ('Greffe', 'Tampon');
select pg_temp.fa('W1', 'A', array['Conseil', 'Greffe', 'Tampon'], array['C-1', 'G-1', 'T-1']);
select pg_temp.egal(pg_temp.passe(), '2/1/0', 'CF-B6 : la facture et la ligne dans le même passage');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('W1'), pg_temp.co('W1', 1), pg_temp.co('W1', 2), pg_temp.co('W1', 3)), 'valide 606400 / herite 606400 / valide 613500 / herite 606400', 'CF-B6 : posées');
-- Changé par une personne : « autre choix » ; le robot n'y revient pas.
select pg_temp.choisir('W1', null, '613500');
select pg_temp.egal(split_part(pg_temp.regle(), ' ', 5) || ' ' || pg_temp.passe() || ' ' || pg_temp.co('W1'), '3 0/0/0 valide 613500', 'CF-B7 : corrigée par une personne : comptée « autre choix », laissée');

-- ------------------------------------------------------------------ CF-B8 : l'étoile grise : rien pour la facture, les lignes comme sans règle, rien de compté
select pg_temp.regler('sans_ia');
create temp table gris as select pg_temp.regle() as r, (select count(*) from public.carnet_comptes_verdicts) as v;
select pg_temp.fa('X1', 'A', array['Conseil', 'Relevé', 'Greffe'], array['C-1', 'L-1', 'G-1']);
select pg_temp.cat('X1', null, 'materiaux'), pg_temp.cat('X1', 2, 'outils');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('X1'), pg_temp.co('X1', 1), pg_temp.co('X1', 2), pg_temp.co('X1', 3)), 'a_choisir sans_ia / herite / propose 606300 habituel / propose 613500 carnet', 'CF-B8 : comme sans règle');
select pg_temp.choisir('X1', null, '606400');
select pg_temp.choisir('X1', null, '613510');
select pg_temp.choisir('X1', null, 'vide');
select pg_temp.egal((select g.r = pg_temp.regle() and g.v = (select count(*) from public.carnet_comptes_verdicts) from gris g), true, 'CF-B8 : ni verdict, ni lien changé');
select pg_temp.regler('manuel');
select pg_temp.egal(pg_temp.co('X1'), 'propose 606400 fournisseur', 'CF-B8 : rallumée, elle propose');

-- ------------------------------------------------------------------ CF-B9 : « Supprimer » : archivé, les factures faites gardent leur compte, le choix suivant fait renaître un lien au départ
create temp table suppr as select pg_temp.regle_id() as id;
select public.supprimer_lien_compte(s.id) from suppr s;
select pg_temp.egal(concat_ws(' / ', pg_temp.regle(), pg_temp.co('F2'), pg_temp.co('V0')), 'rien / valide 606400 / a_choisir aucun', 'CF-B9 : la règle s''en va, le choix fait reste');
select pg_temp.egal((select n.archive_par || ' ' || (select count(*) > 0 from public.carnet_comptes_verdicts v where v.lien_id = n.id)::text from public.carnet_comptes n join suppr s on s.id = n.id), 'alice@exemple.test true', 'CF-B9 : archivé, rien d''effacé');
select pg_temp.choisir('V0', null, '613510');
select pg_temp.egal(pg_temp.regle(), '613510 manuel 0 0 0', 'CF-B9 : un lien neuf, au départ');

-- ------------------------------------------------------------------ CF-B13 : le compte du lien est retiré de la liste : la règle ne propose plus rien
select public.supprimer_lien_compte(pg_temp.regle_id());
select pg_temp.fa('Y1', 'A', array['Conseil'], array['C-1']), pg_temp.fa('Y2', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('Y1', null, '699999');
select pg_temp.egal(pg_temp.co('Y2'), 'propose 699999 fournisseur', 'CF-B13 : avant');
reset role;
select public.charger_comptes('[{"numero":"699999","libelle":"Ancien compte","archive":true}]'::jsonb);
set role porte;
select pg_temp.egal(pg_temp.co('Y2') || ' ' || (select v.compte_archive::text from public.v_carnet_comptes v where v.id = pg_temp.regle_id()), 'a_choisir aucun true', 'CF-B13 : plus de proposition, le carnet le dit');
select pg_temp.choisir('Y2', null, '601000');
select pg_temp.egal(pg_temp.regle(), '699999 manuel 0 0 0', 'CF-B13 : le lien ne change pas tout seul, rien n''est compté');
select public.supprimer_lien_compte(pg_temp.regle_id());

-- ------------------------------------------------------------------ CF-B14 : fournisseur non reconnu : rien n'est retenu ; facture rejetée : rien ne se change
select pg_temp.fa('Z1', null, array['Conseil'], array['C-1']);
select pg_temp.egal((select v.retenable from public.v_comptes_facture v where v.facture_id = pg_temp.id('Z1') and v.ligne_id is null), false, 'CF-B14 : pas retenable');
create temp table inconnu as select (select count(*) from public.carnet_comptes) as n;
grant select on inconnu to public;
do $$ begin perform pg_temp.choisir('Z1', null, '601000'); exception when others then null; end $$;   -- sans agence, la porte peut refuser : dans les deux cas rien n'est retenu
select pg_temp.egal((select i.n = (select count(*) from public.carnet_comptes) from inconnu i), true, 'CF-B14 : rien de retenu');
select pg_temp.fa('Z2', 'A', array['Conseil'], array['C-1']);
reset role;
select pg_temp.hors('factures_identite', format('update public.factures_identite set archive_le = now(), archive_par = %L where id = %L', 'alice@exemple.test', pg_temp.id('Z2')));
set role porte;
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', pg_temp.id('Z2'), 'facture', 'compte', pg_temp.cpt('601000'), 'alice@exemple.test')), 'facture_archivee', 'CF-B14 : une facture fermée ne se change pas');

-- ------------------------------------------------------------------ CF-B15 : les refus ; un seul lien par fournisseur
select pg_temp.fa('U1', 'A', array['Conseil'], array['C-1']);
select pg_temp.choisir('U1', null, '606400');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_compte(%L, %L, %L)', pg_temp.regle_id(), 'auto', 'sans_ia')), 'a_change', 'CF-B15 : ce réglage vient de changer');
select pg_temp.egal(pg_temp.detail_de(format('insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (%L, %L, %L, %L)', pg_temp.id('FB'), 'f:', 'Toute la facture', pg_temp.cpt('601000'))), 'compte_par_la_fiche', 'CF-B15 : écriture directe');
select pg_temp.egal(pg_temp.detail_de(format('select public.carnet_noter_facture(%L, %L, %L, %L, %L)', pg_temp.id('FA'), pg_temp.id('U1'), 'compte', pg_temp.cpt('613500'), 'valide')), 'compte_par_la_fiche', 'CF-B15 : la fonction interne ne contourne pas la porte');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_compte(%L, %L, %L)', pg_temp.regle_id(), 'auto', 'manuel')), 'voie_refusee', 'CF-B15 : jamais un robot');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');   -- l'assistant d'une personne : refusé par le serveur (CO-6), comme avec 181
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, null, 1, %L)', pg_temp.id('U1'), 'facture', 'a_choisir', 'alice@exemple.test')), 'voie_refusee', 'CF-B15 : jamais n8n');
select pg_temp.devant('espace-a', 'alice@exemple.test');
reset role;
select pg_temp.egal(pg_temp.etat_de(format('set app.comptes_porte = ''personne''; insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (%L, %L, %L, %L)', pg_temp.id('FA'), 'f:', 'Toute la facture', pg_temp.cpt('601000'))), '23505', 'CF-B15 : une seule règle en vigueur par fournisseur');
select pg_temp.egal(pg_temp.etat_de(format('set app.comptes_porte = ''personne''; insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (%L, %L, %L, %L)', pg_temp.id('FA'), 'f:autre', 'X', pg_temp.cpt('601000'))), '23514', 'CF-B15 : pas d''autre clé');
reset app.comptes_porte;
select pg_temp.egal(bool_or(has_function_privilege(r, 'public.carnet_noter_facture(uuid, uuid, text, uuid, text)', 'execute') or has_table_privilege(r, 'public.v_carnet_comptes', 'select')), false, 'CF-B15 : n8n et les robots : rien')
  from unnest(array['robot_reflets', 'robot_courrier', 'robot_lecture', 'indicateurs']) r;
select pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in ('carnet_noter_facture', 'cle_facture_compte', 'comptes_de_facture', 'affecter_compte', 'valider_comptes_auto')), 0, 'CF-B15 : droits de l''appelant');
select public.preparer_espaces();
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.mode_emploi_champs m where m.espace_id = 'espace-a' and m.objet = 'carnet_comptes' and m.phrase_cadenas like '%supprime le lien dans les Réglages%'), 6, 'CF-B15 : le mode d''emploi dit vrai');

-- ------------------------------------------------------------------ CF-B16 : retour arrière (deux fois), rejeu de 181, puis réinstallation : rien de perdu
create temp table reste as select (select count(*) from public.comptes_factures) as a, (select count(*) from public.carnet_comptes) as b, (select count(*) from public.carnet_comptes_verdicts) as c, pg_temp.regle() as r;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/186-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/186-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.fa('T1', 'A', array['Conseil'], array['C-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.co('T1'), pg_temp.regle(), (select v.retenable::text from public.v_comptes_facture v where v.facture_id = pg_temp.id('T1') and v.ligne_id is null)), 'a_choisir aucun / rien / false', 'CF-B16 : comme avec 181 seule');
select pg_temp.egal((select count(*)::int from public.v_carnet_comptes v where v.designation = 'Toute la facture'), 0, 'CF-B16 : le lien du fournisseur ne se montre plus');
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select r.a = (select count(*) from public.comptes_factures) and r.b = (select count(*) from public.carnet_comptes) and r.c = (select count(*) from public.carnet_comptes_verdicts) and r.r = pg_temp.regle() from reste r), true, 'CF-B16 : aucune ligne perdue, la règle revient');
select pg_temp.egal(pg_temp.co('T1'), 'propose 606400 fournisseur', 'CF-B16 : et propose');
select pg_temp.egal((select convalidated from pg_constraint where conname = 'carnet_comptes_cle_format'), true, 'CF-B16 : la contrainte élargie est validée');
