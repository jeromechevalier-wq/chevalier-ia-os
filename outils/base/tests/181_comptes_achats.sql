-- 181 : L'ÉTAPE « COMPTES » ET LE CARNET À UN SEUL ÉTAGE. Données INVENTÉES seulement, exemples à 100 €. Critères CO-B1 à CO-B14. Aides reprises des tests 177 et 178.
-- Depuis 186 (24/12/2026) : un compte choisi pour TOUTE LA FACTURE ne retient plus l'article, il fait naître le lien du fournisseur (prouvé par le test 186). Ici on prouve les liens d'ARTICLES :
-- choisir() retire donc aussitôt le lien du fournisseur, et les articles s'apprennent sur les lignes.
-- Chaque geste est un ordre séparé quand la date compte (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '181s';
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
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
create temp table p181 (nom text primary key, id uuid);
grant select, insert, update on p181 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p181 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p181 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
create or replace function pg_temp.choisir_seul(p_f text, p_pos int, p_quoi text) returns text language sql as $$
  select public.affecter_compte(v.facture_id, case when v.ligne_id is null then 'facture' else 'ligne' end, v.ligne_id,
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'compte' end, pg_temp.cpt(p_quoi), v.ordre, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_comptes_facture v where v.facture_id = pg_temp.id(p_f) and v."position" is not distinct from p_pos and (p_pos is not null or v.ligne_id is null)
$$;
create or replace function pg_temp.choisir(p_f text, p_pos int, p_quoi text) returns text language plpgsql as $$
declare v text := pg_temp.choisir_seul(p_f, p_pos, p_quoi);
begin
  if p_pos is null then perform public.supprimer_lien_compte(n.id) from public.carnet_comptes n where n.cle = 'f:' and n.archive_le is null; end if;
  return v;
end $$;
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

-- ------------------------------------------------------------------ CO-B1 : rien au carnet : la catégorie préremplit la toute première fois, si UN SEUL compte utile va avec
select pg_temp.fa('F1', 'A', array['Ciment', 'Disque', 'Mini-pelle', 'Sable'], array['C-1', 'D-1', 'P-1', 'S-1']);
select pg_temp.egal(pg_temp.co('F1'), 'a_choisir aucun', 'CO-B1 : sans catégorie, à choisir');
select pg_temp.egal(pg_temp.co('F1', 1), 'herite', 'CO-B1 : une ligne suit la facture');
select pg_temp.cat('F1', null, 'materiaux'), pg_temp.cat('F1', 2, 'outils'), pg_temp.cat('F1', 3, 'locations');
select pg_temp.egal(pg_temp.co('F1'), 'propose 601000 habituel', 'CO-B1 : la facture');
select pg_temp.egal(pg_temp.co('F1', 1), 'herite 601000', 'CO-B1 : même catégorie');
select pg_temp.egal(pg_temp.co('F1', 2), 'propose 606300 habituel', 'CO-B1 : autre catégorie, un seul compte');
select pg_temp.egal(pg_temp.co('F1', 3), 'a_choisir plusieurs', 'CO-B1 : deux comptes possibles');
select pg_temp.egal((select count(*)::int from public.comptes_factures) + (select count(*)::int from public.carnet_comptes), 0, 'CO-B1 : regarder n''écrit rien');

-- ------------------------------------------------------------------ CO-B2 : choisir ; le carnet apprend l'article, à un seul étage
select pg_temp.egal(pg_temp.choisir('F1', 2, '606300'), 'ecrit', 'CO-B2 : valider la proposition de la ligne');
select pg_temp.egal(pg_temp.carnet('Disque'), '606300 manuel 1', 'CO-B2 : né d''une proposition validée');
select pg_temp.egal(pg_temp.choisir('F1', null, '601000'), 'ecrit', 'CO-B2 : la facture');
select pg_temp.egal(concat_ws(' / ', coalesce(pg_temp.carnet('Ciment'), 'rien'), coalesce(pg_temp.carnet('Sable'), 'rien'), coalesce(pg_temp.carnet('Mini-pelle'), 'rien'), pg_temp.carnet('Disque')), 'rien / rien / rien / 606300 manuel 1', 'CO-B2 : choisir pour la facture ne retient aucun article (186)');
select pg_temp.egal(pg_temp.choisir('F1', null, '601000'), 'deja_pose', 'CO-B2 : deux clics, une ligne');
select pg_temp.egal(pg_temp.co('F1', 1), 'herite 601000', 'CO-B2 : la ligne suit toujours');

-- ------------------------------------------------------------------ CO-B3 : changer le compte de la facture ne change pas une ligne qui a son propre compte
select pg_temp.choisir('F1', null, '606400');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F1', 1), pg_temp.co('F1', 2)), 'herite 606400 / valide 606300', 'CO-B3 : la ligne suivie bouge, celle qui a son compte reste');
select pg_temp.egal(concat_ws(' / ', coalesce(pg_temp.carnet('Ciment'), 'rien'), pg_temp.carnet('Disque')), 'rien / 606300 manuel 1', 'CO-B3 : le carnet des articles ne bouge pas');
select pg_temp.choisir('F1', null, '601000');
-- Les articles s'apprennent sur leur ligne.
select pg_temp.fa('F1b', 'A', array['Ciment', 'Sable'], array['C-1', 'S-1']);
select pg_temp.choisir('F1b', 1, '601000'), pg_temp.choisir('F1b', 2, '601000');
select pg_temp.egal(concat_ws(' / ', pg_temp.carnet('Ciment'), pg_temp.carnet('Sable')), '601000 manuel 0 / 601000 manuel 0', 'CO-B3 : appris sur les lignes');

-- ------------------------------------------------------------------ CO-B4 : l'article prime sur la facture ; un article inconnu suit ; le code compte, pas la désignation à rallonge
select pg_temp.fa('F2', 'A', array['CIMENT gris 35 kg palette n° 12', 'Disque à tronçonner', 'Gravier'], array['c-1', 'D 1', 'G-1']);
select pg_temp.egal(pg_temp.co('F2'), 'a_choisir aucun', 'CO-B4 : un article inconnu : rien pour toute la facture');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F2', 1), pg_temp.co('F2', 2), pg_temp.co('F2', 3)), 'propose 601000 carnet / propose 606300 carnet / herite', 'CO-B4 : le même code, autrement écrit');
select pg_temp.choisir('F2', null, '601000');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F2', 1), pg_temp.co('F2', 2), pg_temp.co('F2', 3)), 'herite 601000 / propose 606300 carnet / herite 601000', 'CO-B4 : le disque garde sa proposition');
select pg_temp.egal(pg_temp.carnet('Ciment'), '601000 manuel 1', 'CO-B4 : suivre la facture compte une validation');
select pg_temp.egal(pg_temp.choisir('F2', 2, '606300'), 'ecrit', 'CO-B4 : valider');
select pg_temp.egal(pg_temp.carnet('Disque'), '606300 manuel 2', 'CO-B4 : deux factures de suite');
select pg_temp.fa('F3', 'A', array['Vis à rallonge 4x40'], null), pg_temp.fa('F4', 'A', array['VIS A RALLONGE 4x40'], null);
select pg_temp.choisir('F3', 1, '606400');
select pg_temp.egal(pg_temp.co('F4'), 'propose 606400 carnet', 'CO-B4 : sans code, la désignation ; seule ligne : proposé pour toute la facture');
select pg_temp.egal(pg_temp.co('F4', 1), 'herite 606400', 'CO-B4 : la ligne suit');
-- Un autre fournisseur ne profite pas du carnet (pas de page commune).
select pg_temp.fa('B1', 'B', array['Disque'], array['D-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.co('B1'), pg_temp.co('B1', 1)), 'a_choisir aucun / herite', 'CO-B4 : rien chez l''autre fournisseur');

-- ------------------------------------------------------------------ CO-B5 : le dernier choix remplace le lien ; « comme toute la facture » s'apprend ; vider n'apprend rien
select pg_temp.fa('F5', 'A', array['Disque', 'Ciment'], array['D-1', 'C-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F5'), pg_temp.co('F5', 1), pg_temp.co('F5', 2)), 'par_ligne / propose 606300 carnet / propose 601000 carnet', 'CO-B5 : chaque ligne a le sien');
select pg_temp.choisir('F5', 1, '606400');
select pg_temp.egal(pg_temp.carnet('Disque'), '606400 manuel 0', 'CO-B5 : le dernier choix, l''étoile repart au départ');
select pg_temp.egal(pg_temp.co('F1', 2), 'valide 606300', 'CO-B5 : les factures déjà faites ne bougent pas');
select pg_temp.choisir('F5', 1, 'vide');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F5', 1), pg_temp.carnet('Disque')), 'propose 606400 carnet / 606400 manuel 0', 'CO-B5 : vidée, la proposition revient');
select pg_temp.choisir('F5', null, '601000'), pg_temp.choisir('F5', 1, 'comme');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F5', 1), pg_temp.carnet('Disque')), 'herite 601000 / 601000 manuel 0', 'CO-B5 : « comme toute la facture »');
select pg_temp.fa('F6', 'A', array['Disque'], array['D-1']);
select pg_temp.choisir('F6', 1, '606300');

-- ------------------------------------------------------------------ CO-B6 : l'étoile ; sans IA ; retirer un lien
select pg_temp.fa('F7', 'A', array['Ciment'], array['C-1']);
select public.regler_mode_compte(v.id, 'sans_ia', 'manuel') from public.v_carnet_comptes v where v.designation = 'Ciment';
select pg_temp.egal(concat_ws(' / ', pg_temp.co('F7'), pg_temp.co('F7', 1)), 'a_choisir aucun / a_choisir sans_ia', 'CO-B6 : plus rien de proposé');
select pg_temp.choisir('F7', 1, '606400');
select pg_temp.egal(split_part(pg_temp.carnet('Ciment'), ' ', 1) || ' ' || split_part(pg_temp.carnet('Ciment'), ' ', 2), '601000 sans_ia', 'CO-B6 : un lien « sans IA » ne bouge pas');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_compte(%L, %L, %L)', (select v.id from public.v_carnet_comptes v where v.designation = 'Ciment'), 'auto', 'manuel')), 'a_change', 'CO-B6 : changé entre-temps');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_compte(%L, %L, %L)', (select v.id from public.v_carnet_comptes v where v.designation = 'Ciment'), 'x', 'sans_ia')), 'mode_invalide', 'CO-B6 : inconnu');
select public.supprimer_lien_compte(v.id) from public.v_carnet_comptes v where v.designation = 'Ciment';
select pg_temp.egal(coalesce(pg_temp.carnet('Ciment'), 'rien') || ' / ' || pg_temp.co('F1', 1), 'rien / herite 601000', 'CO-B6 : retiré du carnet, la facture ne bouge pas');
select pg_temp.egal(pg_temp.detail_de(format('select public.supprimer_lien_compte(%L)', gen_random_uuid())), 'nom_introuvable', 'CO-B6 : inconnu');

-- ------------------------------------------------------------------ CO-B7 : les refus, chacun par son nom
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, 1, %L)', pg_temp.id('F7'), 'facture', 'compte', pg_temp.cpt('601000'), 'alice@exemple.test')), 'a_change', 'CO-B7 : changé entre-temps');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', pg_temp.id('F7'), 'facture', 'compte', gen_random_uuid(), 'alice@exemple.test')), 'compte_inconnu', 'CO-B7 : compte');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, null, null, %L)', pg_temp.id('F7'), 'facture', 'comme_au_dessus', 'alice@exemple.test')), 'reponse_interdite', 'CO-B7 : réponse');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, %L, %L, %L, null, %L)', pg_temp.id('F7'), 'ligne', pg_temp.lig('F6', 1), 'compte', pg_temp.cpt('601000'), 'alice@exemple.test')), 'ligne_inconnue', 'CO-B7 : la ligne d''une autre facture');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', gen_random_uuid(), 'facture', 'compte', pg_temp.cpt('601000'), 'alice@exemple.test')), 'facture_introuvable', 'CO-B7 : facture');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', pg_temp.id('F7'), 'facture', 'compte', pg_temp.cpt('601000'), 'bob@exemple.test')), 'personne_obligatoire', 'CO-B7 : au nom d''un autre');
select pg_temp.egal(pg_temp.detail_de('insert into public.comptes_factures (facture_id, niveau, reponse) values (''' || pg_temp.id('F7') || ''', ''facture'', ''a_choisir'')'), 'compte_par_la_fiche', 'CO-B7 : écriture directe');
select pg_temp.egal(pg_temp.detail_de('update public.carnet_comptes set mode_ia = ''auto'''), 'compte_par_la_fiche', 'CO-B7 : étoile directe');
select pg_temp.egal(pg_temp.detail_de('select public.charger_comptes(''[]'')'), 'sqlstate:42501', 'CO-B7 : la liste des comptes n''est pas à l''écran');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de(format('select public.affecter_compte(%L, %L, null, %L, %L, null, %L)', pg_temp.id('F7'), 'facture', 'compte', pg_temp.cpt('601000'), 'robot:regles')), 'voie_refusee', 'CO-B7 : jamais un robot');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.detail_de('select public.valider_comptes_auto(10)'), 'voie_refusee', 'CO-B7 : l''automatique, jamais une personne');

-- ------------------------------------------------------------------ CO-B8 : L'AUTOMATIQUE
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := public.valider_comptes_auto(100);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CO-B8 : aucune étoile automatique');
select pg_temp.fa('G0', 'A', array['Disque'], array['D-1']);
select public.regler_mode_compte(v.id, 'auto', 'manuel') from public.v_carnet_comptes v where v.designation in ('Disque', 'Sable');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CO-B8 : les factures d''avant ne bougent pas');
select pg_temp.fa('G1', 'A', array['Disque', 'Gravier', 'Sable'], array['D-1', 'G-1', 'S-1']);
select pg_temp.fa('G2', 'A', array['Disque', 'Disque'], array['D-1', 'D-1']);
select pg_temp.fa('G3', 'A', array['Disque'], array['D-1']);
select pg_temp.choisir('G3', 1, '601000');
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) from public.v_carnet_comptes v where v.designation = 'Disque';
create temp table avant as select (select count(*) from public.carnet_comptes) as n, (select count(*) from public.carnet_comptes_verdicts) as v;
select pg_temp.egal(pg_temp.co('G2'), 'propose 601000 carnet', 'CO-B8 : le même compte partout');
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'CO-B8 : le lien du disque vient de renaître et d''être remis en automatique : seul le sable de G1');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('G1', 1), pg_temp.co('G1', 2), pg_temp.co('G1', 3)), 'propose 601000 carnet / herite / valide 601000', 'CO-B8 : ligne par ligne');
select pg_temp.fa('G4', 'A', array['Disque', 'Disque'], array['D-1', 'D-1']);
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'CO-B8 : toute la facture d''un coup');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('G4'), pg_temp.co('G4', 1)), 'valide 601000 / herite 601000', 'CO-B8 : posé');
select pg_temp.egal((select v.origine || ' ' || v.choisi_par from public.v_comptes_facture v where v.facture_id = pg_temp.id('G4') and v.ligne_id is null), 'automatique robot:regles', 'CO-B8 : la trace');
select pg_temp.egal((select a.n = (select count(*) from public.carnet_comptes) and a.v = (select count(*) from public.carnet_comptes_verdicts) from avant a), true, 'CO-B8 : rien d''appris, rien de compté');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CO-B8 : une seule fois');
select pg_temp.choisir('G4', null, 'vide');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CO-B8 : vidé par une personne : laissé');
select pg_temp.fa('G5', 'A', array['Sable'], array['S-1']);
select pg_temp.passe();
select pg_temp.choisir('G5', 1, '606300');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('G5', 1), pg_temp.carnet('Sable')), 'valide 606300 / 606300 manuel 0', 'CO-B8 : corrigé : le carnet suit la personne, l''étoile repart');

-- ------------------------------------------------------------------ CO-B9 : le tableau ; l'avoir en moins ; le reste non réparti ; la relecture
select pg_temp.fa('V1', 'A', array['Gravier'], array['G-1'], 'avoir');
select pg_temp.fa('V2', 'A', array['Tuile'], array['T-1'], 'facture', 120);
select pg_temp.egal((select sum(m.montant_ht)::text || ' ' || min(m.mois)::text from public.v_comptes_montants m where m.facture_id = pg_temp.id('V1')), '-100.00 2026-12-01', 'CO-B9 : un avoir compte en moins, au mois de sa date');
select pg_temp.egal((select sum(m.montant_ht) from public.v_comptes_montants m where m.facture_id = pg_temp.id('F2')), 300.00, 'CO-B9 : la somme est celle de la facture');
select pg_temp.choisir('V2', 1, '601000');
select pg_temp.egal(pg_temp.co('V2') || ' ' || (select string_agg(m.rangee || ':' || m.montant_ht || ':' || m.etat_compte, ' ' order by m.montant_ht) from public.v_comptes_montants m where m.facture_id = pg_temp.id('V2')),
  'propose 601000 carnet reste:20.00:propose ligne:100.00:valide', 'CO-B9 : ce qui n''est sur aucune ligne a le compte de la facture');
select pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('V2')) and not public.facture_a_lignes_affectees(pg_temp.id('V1')), true, 'CO-B9 : la relecture ne perd pas un compte choisi');

-- ------------------------------------------------------------------ CO-B10 : un compte retiré n'est plus proposé ni choisi, mais se lit encore
select pg_temp.choisir('V1', 1, '699999');
reset role;
select public.charger_comptes('[{"numero":"699999","libelle":"Ancien compte","archive":true}]'::jsonb);
set role porte;
select pg_temp.fa('V3', 'A', array['Gravier'], array['G-1']);
select pg_temp.egal(concat_ws(' / ', pg_temp.co('V1', 1), pg_temp.co('V3')), 'valide 699999 / a_choisir aucun', 'CO-B10');
select pg_temp.egal(pg_temp.choisir('V3', 1, '601000') || ' ' || pg_temp.carnet('Gravier'), 'ecrit 601000 manuel 0', 'CO-B10 : le lien se remplace');

-- ------------------------------------------------------------------ CO-B13 : L'AUTOMATIQUE NE REVIENT JAMAIS sur ce qu'une personne a répondu pour « Toute la facture »
select pg_temp.fa('N0', 'A', array['Parpaing', 'Treillis'], array['PA-1', 'TR-1']);
select pg_temp.choisir('N0', 1, '601000'), pg_temp.choisir('N0', 2, '606300');
select public.regler_mode_compte(v.id, 'auto', 'manuel') from public.v_carnet_comptes v where v.designation in ('Parpaing', 'Treillis');
select pg_temp.fa('N1', 'A', array['Parpaing', 'Treillis'], array['PA-1', 'TR-1']);
select pg_temp.fa('N2', 'A', array['Parpaing', 'Parpaing'], array['PA-1', 'PA-1']);
select pg_temp.fa('N3', 'A', array['Parpaing', 'Treillis'], array['PA-1', 'TR-1']);
select pg_temp.choisir('N1', null, '606400'), pg_temp.choisir('N2', null, '606400');
select pg_temp.egal(pg_temp.passe(), '2/1/0', 'CO-B13 : seule N3, où personne n''a répondu, reçoit ses comptes');
select pg_temp.egal((select count(*)::int from public.comptes_factures c where c.facture_id in (pg_temp.id('N1'), pg_temp.id('N2')) and c.origine = 'automatique'), 0, 'CO-B13 : rien de posé par-dessus la personne');
select pg_temp.egal(concat_ws(' / ', pg_temp.co('N1'), pg_temp.co('N2')), 'valide 606400 / valide 606400', 'CO-B13 : son compte reste');
-- Une personne corrige le compte que l'automatique avait posé sur toute la facture : même protection.
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) from public.v_carnet_comptes v where v.designation = 'Parpaing' and v.mode_ia <> 'auto';
select pg_temp.fa('N4', 'A', array['Parpaing', 'Parpaing'], array['PA-1', 'PA-1']);
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'CO-B13 : posé sur toute la facture');
select pg_temp.choisir('N4', null, '613500');
select public.regler_mode_compte(v.id, 'auto', v.mode_ia) from public.v_carnet_comptes v where v.designation = 'Parpaing' and v.mode_ia <> 'auto';
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.co('N4'), '0/0/0 valide 613500', 'CO-B13 : corrigé par une personne : laissé');

-- ------------------------------------------------------------------ CO-B14 : LA RELECTURE PAR LE CODE (141) garde la ligne dont une personne a choisi (ou vidé) le compte
-- relire(facture) : le scan relu puis relecture_code_remplacer_lignes, sous le rôle de lecture ; chaque ligne relue « 2 à 50 € » (même montant). Rend « archivées position:raison… ».
create or replace function pg_temp.relire(p_f text) returns text language plpgsql as $$
declare v_f uuid := pg_temp.id(p_f); s record; v_l jsonb; r jsonb; v_role text := current_user; v_d text;
begin
  select * into s from public.scan_affiche_facture(v_f);
  select jsonb_agg(jsonb_build_object('reference_fournisseur', l.reference_fournisseur, 'designation', l.designation, 'quantite', 2, 'unite', 'sac', 'prix_unitaire_ht', 50, 'montant_ht', 100, 'taux_tva', 20) order by l."position")
    into v_l from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null;
  perform pg_temp.devant('espace-a', 'robot:lecture', 'robot:lecture');
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('relecture:facture', v_f || '/' || s.id, v_f, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction);
    r := public.relecture_code_remplacer_lignes(v_f, v_l, 'robot:lecture');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := 'refus ' || coalesce(nullif(v_d, ''), sqlstate || ' ' || sqlerrm);
  end;
  execute format('set role %I', v_role);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return coalesce(v_d, concat_ws(' ', r ->> 'archivees', (select string_agg((g ->> 'position') || ':' || (g ->> 'raison'), ' ' order by g ->> 'position') from jsonb_array_elements(r -> 'gardees') g)));
end $$;
reset role;
grant execute on function pg_temp.relire(text) to public;
set role porte;
select pg_temp.fa('R1', 'A', array['Brique', 'Tuyau', 'Colle'], array['BR-1', 'TU-1', 'CO-1']);
select pg_temp.choisir('R1', 2, '606300');
create temp table ligne_r1 as select pg_temp.lig('R1', 2) as id;
select pg_temp.egal(pg_temp.relire('R1'), '2 2:compte', 'CO-B14 : les lignes 1 et 3 sont remplacées, la 2 est gardée');
select pg_temp.egal((select r.id = pg_temp.lig('R1', 2) from ligne_r1 r)::text || ' ' || pg_temp.co('R1', 2), 'true valide 606300', 'CO-B14 : la même ligne, avec son compte');
select pg_temp.fa('R2', 'A', array['Brique', 'Tuyau', 'Colle'], array['BR-1', 'TU-1', 'CO-1']);
select pg_temp.choisir('R2', 1, '606400'), pg_temp.choisir('R2', 3, '606400');
select pg_temp.choisir('R2', 1, 'vide'), pg_temp.choisir('R2', 3, 'comme');
select pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('R2')), true, 'CO-B14 : une ligne vidée par une personne retient aussi la relecture ordinaire');
select pg_temp.egal(pg_temp.relire('R2'), '2 1:compte', 'CO-B14 : vidée : gardée ; « comme toute la facture » : ne retient rien');
-- Un compte posé par l'automatique ne retient pas la ligne : il se reposera tout seul.
select pg_temp.egal(pg_temp.relire('N3'), '2', 'CO-B14 : posé par l''automatique : les deux lignes sont remplacées');

-- ------------------------------------------------------------------ CO-B11 : l'autre espace ne voit rien ; n8n et les robots n'ont rien
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_comptes_comptables) + (select count(*)::int from public.v_carnet_comptes) + (select count(*)::int from public.v_comptes_montants m where m.compte_id is not null), 0, 'CO-B11');
select pg_temp.devant('espace-a', 'alice@exemple.test');
reset role;
select pg_temp.egal(bool_or(has_table_privilege(r, 'public.' || t, 'select')), false, 'CO-B11 : n8n ne lit rien')
  from unnest(array['robot_reflets', 'robot_courrier']) r, unnest(array['carnet_comptes', 'v_carnet_comptes', 'v_comptes_montants', 'v_comptes_facture', 'v_comptes_comptables']) t;

-- ------------------------------------------------------------------ CO-B12 : retour arrière (deux fois), puis réinstallation : rien de perdu
create temp table reste as select (select count(*) from public.comptes_factures) as a, (select count(*) from public.carnet_comptes) as b;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/222-revenir.sql   -- 222 protège les choix « BL » : son retour arrière se joue avant
\ir ../scripts/186-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/181-revenir.sql
\ir ../scripts/181-revenir.sql
select pg_temp.egal(strpos(pg_get_functiondef('public.ligne_lue_touchee(uuid)'::regprocedure), 'comptes_factures') + strpos(pg_get_functiondef('public.facture_a_lignes_affectees(uuid)'::regprocedure), 'comptes_factures'), 0, 'CO-B12 : les deux gardes de la relecture au texte d''avant');
select pg_temp.egal(has_table_privilege('porte', 'public.v_comptes_facture', 'select') or has_function_privilege('porte', 'public.valider_comptes_auto(integer)', 'execute'), false, 'CO-B12 : fermé');
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/186_compte_du_fournisseur.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select r.a = (select count(*) from public.comptes_factures) and r.b = (select count(*) from public.carnet_comptes) from reste r), true, 'CO-B12 : aucune ligne perdue');
