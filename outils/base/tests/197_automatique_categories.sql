-- 197 : L'AUTOMATIQUE DES CATÉGORIES. Données INVENTÉES seulement, 100 € la ligne. Critères CA-B1 à CA-B13 et CA-B9b. Aides reprises du test 190.
-- Chaque geste est un ordre séparé. Ces tests ne font PAS partie de la coche GitHub « Tests ».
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
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/197_automatique_categories.sql
\ir ../migrations/197_automatique_categories.sql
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
create temp table p197 (nom text primary key, id uuid);
grant select, insert, update on p197 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p197 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p197 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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


-- fa(nom, fournisseur, articles, codes[, bons, chantier, type]) : une facture « à valider », une ligne à 100 € par article. bons : la taille de chaque bon « BL-i », dans l'ordre (null : aucun).
-- chantier : toute la facture va sur le chantier de test (faux : rien n'est choisi). p_f null : aucun SIREN lu, fournisseur non reconnu.
create or replace function pg_temp.fa(p_nom text, p_f text, p_articles text[], p_codes text[] default null, p_bons int[] default null, p_chantier boolean default true, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_articles, 1);
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', p_codes[i], 'designation', p_articles[i], 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
    into v_l from generate_series(1, n) i;
  select jsonb_agg(jsonb_build_object('numero', 'BL-' || x.i, 'premiere_ligne', x.fin - x.t + 1, 'derniere_ligne', x.fin) order by x.i)
    into v_b from (select t.i, t.t, sum(t.t) over (order by t.i) as fin from unnest(p_bons) with ordinality t(t, i)) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'inconnu'), p_nom, '2026-12-10', 100 * n, 0, 100 * n, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  perform pg_temp.garder(p_nom, v_f);
  if p_chantier then perform pg_temp.ou(p_nom, 'chantier'); end if;
  return v_f;
end $$;
-- ou(facture, réponse[, position]) : la question « Où ? », pour toute la facture ou pour une ligne.
create or replace function pg_temp.ou(p_f text, p_reponse text, p_pos int default null) returns text language sql as $$
  select public.affecter_facture(i.id, 'ou', case when p_pos is null then 'facture' else 'ligne' end, null, l.id, null, p_reponse, case when p_reponse = 'chantier' then pg_temp.id('CH') end, null, null,
           (select e.ordre from public.v_affectation_endroits e where e.facture_id = i.id and e.question = 'ou' and e.niveau = case when p_pos is null then 'facture' else 'ligne' end and e.ligne_id is not distinct from l.id),
           i.chantier_id, current_setting('app.utilisateur')) ->> 'resultat'
    from public.factures_identite i left join public.lignes_facture_detail l on l.facture_id = i.id and l."position" = p_pos where i.id = pg_temp.id(p_f)
$$;
-- L'endroit s'écrit « F » (toute la facture), « B1 » (le bon BL-1), « L2 » (la ligne 2).
create or replace function pg_temp.est(p_e text, p_endroit text, p_bon text, p_pos int) returns boolean language sql as $$
  select case left(p_e, 1) when 'F' then p_endroit = 'facture' when 'B' then p_endroit = 'bon:BL-' || substr(p_e, 2) else p_endroit like 'ligne:%' and p_pos = substr(p_e, 2)::int end
$$;
-- vu : « état catégorie(sans clic)|raison ».
create or replace function pg_temp.vu(p_f text, p_e text) returns text language sql as $$
  select concat_ws(' ', v.etat, v.categorie) || case when v.categorie_sans_clic is distinct from v.categorie then '(' || coalesce(v.categorie_sans_clic, '-') || ')' else '' end || coalesce('|' || v.raison, '')
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
-- cat(facture, endroit, catégorie | comme | vide) : le geste de la personne, comme l'écran ; rend le résultat de la porte.
create or replace function pg_temp.cat(p_f text, p_e text, p_quoi text) returns text language sql as $$
  select public.affecter_facture(v.facture_id, 'quoi', split_part(v.endroit, ':', 1), case when left(p_e, 1) = 'B' then v.bon_numero end, v.ligne_id, v."position",
           case p_quoi when 'comme' then 'comme_au_dessus' when 'vide' then 'a_choisir' else 'categorie' end, null, case when p_quoi not in ('comme', 'vide') then p_quoi end, null, v.ordre, null, current_setting('app.utilisateur')) ->> 'resultat'
    from public.v_categories_facture v where v.facture_id = pg_temp.id(p_f) and pg_temp.est(p_e, v.endroit, v.bon_numero, v."position")
$$;
-- lien(désignation) : « catégorie mode suite valides/autres » du lien en vigueur chez A ; « rien ».
create or replace function pg_temp.lien(p_d text) returns text language sql as $$
  select coalesce((select concat_ws(' ', v.categorie, v.mode_ia, v.validations_de_suite, v.valides || '/' || v.autres) from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA')), 'rien')
$$;
create or replace function pg_temp.lid(p_d text) returns uuid language sql as $$ select v.id from public.v_carnet_categories v where v.designation = p_d and v.fournisseur_id = pg_temp.id('FA') $$;
create or replace function pg_temp.compte(p_f text, p_pos int) returns text language sql as $$ select coalesce(min(a.categorie), '-') from public.v_affectation_lignes a where a.facture_id = pg_temp.id(p_f) and a."position" = p_pos $$;
create or replace function pg_temp.nb() returns bigint language sql as $$ select count(*) from public.affectations_achats $$;
create or replace function pg_temp.verdicts() returns bigint language sql as $$ select count(*) from public.carnet_categories_verdicts $$;

-- ------------------------------------------------------------------ Le décor : deux fournisseurs, un chantier, deux comptes inventés
select pg_temp.devant('espace-a', 'alice@exemple.test');
select public.charger_comptes('[{"numero":"601000","libelle":"Achats de matières","utile":true,"categories":["materiaux"]},{"numero":"606300","libelle":"Petit outillage","utile":true,"categories":["outils"]}]'::jsonb);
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
  perform pg_temp.garder('CH', public.creer_chantier('Essai197', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
end $$;


-- passe() : « cases/factures/erreurs » d'un passage du robot des règles ; la personne revient ensuite.
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare v_e text := current_setting('app.espace_id'); r jsonb;
begin
  perform pg_temp.devant(v_e, 'robot:regles', 'robot:regles');
  r := public.valider_categories_auto(100);
  perform pg_temp.devant(v_e, 'alice@exemple.test');
  return concat_ws('/', r ->> 'cases', r ->> 'factures', r ->> 'erreurs');
end $$;
create or replace function pg_temp.dix() returns text language sql as $$ select string_agg(distinct pg_temp.passe(), ' ') from generate_series(1, 10) $$;
-- rep(facture) : les réponses « Quoi ? » courantes, « endroit:catégorie(r) » ; r : posée par le robot.
create or replace function pg_temp.rep(p_f text) returns text language sql as $$
  select coalesce(string_agg(x.e || ':' || coalesce(x.categorie, x.reponse) || case when x.cree_par = 'robot:regles' then '(r)' else '' end, ' ' order by x.e), '-')
    from (select distinct on (e) case a.niveau when 'facture' then 'F' when 'bon' then 'B' || right(a.bon_numero, 1) else 'L' || a.ligne_position end as e, a.categorie, a.reponse, a.cree_par
            from public.affectations_achats a where a.facture_id = pg_temp.id(p_f) and a.question = 'quoi' order by e, a.ordre desc) x
$$;
-- auto(désignation) : l'habitude passe en automatique.
create or replace function pg_temp.auto(p_d text) returns uuid language sql as $$ select public.regler_mode_categorie(pg_temp.lid(p_d), 'auto', (select v.mode_ia from public.v_carnet_categories v where v.id = pg_temp.lid(p_d))) $$;
-- habitude(désignation, catégorie) : apprise sur une facture à part, puis (p_auto) l'étoile pleine.
create or replace function pg_temp.habitude(p_d text, p_cat text, p_auto boolean default true) returns void language plpgsql as $$
begin
  perform pg_temp.fa('H-' || p_d, 'A', array[p_d], null, null, false);
  perform pg_temp.cat('H-' || p_d, 'L1', p_cat);
  if p_auto then perform pg_temp.auto(p_d); end if;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ CA-B3 (avant tout réglage) et le cas vide
select pg_temp.fa('AV', 'A', array['Ciment'], null);
select pg_temp.habitude('Ciment', 'materiaux', false);
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'cas vide : aucune étoile automatique');
select pg_temp.auto('Ciment');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('AV') || ' ' || pg_temp.vu('AV', 'F'), '0/0/0 - propose materiaux(-)', 'CA-B3 : arrivée avant le réglage : suggérée, jamais posée');

-- ------------------------------------------------------------------ CA-B1, CA-B2 : posée au plus haut ; le chantier d'abord
select pg_temp.fa('B1', 'A', array['Ciment'], null, null, false);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('B1'), '0/0/0 -', 'CA-B2 : pas de chantier : rien');
select pg_temp.ou('B1', 'chantier');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('B1') || ' ' || pg_temp.compte('B1', 1), '1/1/0 F:materiaux(r) materiaux', 'CA-B1, CA-B2 : chantier choisi : posée sur toute la facture');
select pg_temp.egal((select concat_ws(' ', a.origine, a.cree_par, a.par_ou) from public.affectations_achats a where a.facture_id = pg_temp.id('B1') and a.question = 'quoi'), 'personne robot:regles robot:regles', 'R1');
select pg_temp.egal((select concat_ws(' ', j.qui, j.apres ->> 'automatique', j.apres ->> 'niveau', j.apres ->> 'categorie', (j.apres ->> 'lien_id')::uuid = pg_temp.lid('Ciment')) from public.journal_modifications j
   where j.enregistrement_id = pg_temp.id('B1') and j.apres ->> 'question' = 'quoi'), 'robot:regles true facture materiaux t', 'R7 : le journal de la facture');
-- ------------------------------------------------------------------ CA-B10 : rien d'appris ; un second passage n'écrit rien
create temp table r10 as select pg_temp.verdicts() as v, (select md5(string_agg(n::text, '|' order by n.id)) from public.carnet_categories n) as l, pg_temp.nb() as a;
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CA-B10 : second passage');
select pg_temp.egal((select r.v = pg_temp.verdicts() and r.a = pg_temp.nb() and r.l = (select md5(string_agg(n::text, '|' order by n.id)) from public.carnet_categories n) from r10 r), true, 'CA-B10 : ni verdict, ni lien changé');

-- ------------------------------------------------------------------ CA-B4 : une personne a répondu : jamais touché
select pg_temp.habitude('Disque', 'outils');
-- forcer(désignation, catégorie) : le lien en automatique depuis hier, pour juger une facture déjà arrivée.
reset role;
create or replace function pg_temp.forcer(p_d text, p_cat text) returns void language sql as $$
  select pg_temp.hors('carnet_categories', format('update public.carnet_categories set categorie = %L, mode_ia = ''auto'', auto_depuis = now() - interval ''1 day'' where id = %L', p_cat, pg_temp.lid(p_d)))
$$;
grant execute on function pg_temp.forcer(text, text) to public;
set role porte;
select pg_temp.fa('B4', 'A', array['Ciment', 'Disque', 'Disque'], null, array[2, 1]);
select pg_temp.cat('B4', 'B1', 'fournitures');
select pg_temp.cat('B4', 'L1', 'locations');
select pg_temp.cat('B4', 'L1', 'comme');
select pg_temp.cat('B4', 'L2', 'locations');
select pg_temp.forcer('Ciment', 'materiaux'), pg_temp.forcer('Disque', 'outils');
select pg_temp.dix();
select pg_temp.egal(pg_temp.rep('B4'), 'B1:fournitures F:outils(r) L1:comme_au_dessus L2:locations', 'CA-B4 : dix passages : « Comme le bon » ou un choix, jamais touché ; l''article sans réponse est posé, au plus haut');

-- ------------------------------------------------------------------ CA-B5 : sous un bon choisi par une personne
select pg_temp.auto('Ciment');
select pg_temp.fa('B5', 'A', array['Ciment', 'Gravier'], null, array[2]);
select pg_temp.cat('B5', 'B1', 'fournitures');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('B5') || ' ' || pg_temp.compte('B5', 1) || ' ' || pg_temp.compte('B5', 2), '1/1/0 B1:fournitures L1:materiaux(r) materiaux fournitures', 'CA-B5 : une exception de ligne');

-- ------------------------------------------------------------------ CA-B6 : le bon ; une ligne « je valide moi-même »
select pg_temp.habitude('Parpaing', 'materiaux');
select pg_temp.habitude('Treillis', 'materiaux');
select pg_temp.habitude('Sable', 'materiaux', false);
select pg_temp.fa('B6', 'A', array['Parpaing', 'Treillis', 'Inconnu'], null, array[2, 1]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('B6'), '1/1/0 B1:materiaux(r)', 'CA-B6 : une réponse, sur le bon');
select pg_temp.egal((select array_length(a.lignes_du_bon, 1) from public.affectations_achats a where a.facture_id = pg_temp.id('B6') and a.niveau = 'bon' and a.question = 'quoi'), 2, 'R4 : les lignes du bon');
select pg_temp.fa('B6b', 'A', array['Parpaing', 'Sable'], null, array[2]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('B6b'), '1/1/0 L1:materiaux(r)', 'CA-B6 : la ligne en automatique seulement');
select pg_temp.egal(split_part(pg_temp.vu('B6b', 'F'), ' ', 1) || ' ' || pg_temp.compte('B6b', 2), 'propose -', 'CA-B6 : l''autre reste suggérée (au plus haut)');

-- ------------------------------------------------------------------ CA-B7 : l'habitude déjà reçue : rien d'écrit
select pg_temp.fa('B7', 'A', array['Parpaing', 'Gravier'], null, array[2]);
select pg_temp.cat('B7', 'B1', 'materiaux');
create temp table r7 as select pg_temp.nb() as a;
select pg_temp.egal(pg_temp.passe() || ' ' || (select r.a = pg_temp.nb() from r7 r), '0/0/0 true', 'CA-B7');

-- ------------------------------------------------------------------ CA-B8 : « Aucun chantier », sans IA, lien archivé, rejetée, archivée, contrôles pas passés, fournisseur d'un autre lien
select pg_temp.fa('N1', 'A', array['Parpaing', 'Inconnu']);
select pg_temp.ou('N1', 'aucun', 1);
select pg_temp.habitude('Muet', 'outils');
select public.regler_mode_categorie(pg_temp.lid('Muet'), 'sans_ia', 'auto');
select pg_temp.habitude('Parti', 'outils');
select public.supprimer_lien_categorie(pg_temp.lid('Parti'));
select pg_temp.fa('N2', 'A', array['Muet', 'Parti']);
select pg_temp.fa('N3', 'A', array['Parpaing']), pg_temp.fa('N4', 'A', array['Parpaing']), pg_temp.fa('N5', 'B', array['Parpaing']);
select public.rejeter_facture(pg_temp.id('N3'), 'erreur', 'Pièce de travers', null, 'a_valider', 'alice@exemple.test');
select pg_temp.hors('factures_identite', format('update public.factures_identite set archive_le = now(), archive_par = ''alice@exemple.test'' where id = %L', pg_temp.id('N4')));
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'CA-B8');
select pg_temp.fa('N6', 'A', array['Parpaing']);   -- son chantier est posé AVANT l'interrupteur : seuls les contrôles la retiennent
reset role;
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
set role porte;
select pg_temp.egal(public.assignations_ouvertes(pg_temp.id('N6')), false, 'CA-B8 : contrôles pas passés (le chantier, lui, est là)');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('N6'), '0/0/0 -', 'CA-B8 : contrôles pas passés');
reset role;
\ir interrupteur-eteint.inc
set role porte;
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('N6'), '1/1/0 F:materiaux(r)', 'CA-B8 : contrôles ouverts : la même facture est posée');

-- ------------------------------------------------------------------ CA-B9 : la personne change la catégorie du robot sur une LIGNE
select pg_temp.fa('P1', 'A', array['Parpaing', 'Inconnu']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('P1'), '1/1/0 L1:materiaux(r)', 'CA-B9 : départ');
select pg_temp.cat('P1', 'L1', 'outils');
select pg_temp.dix();
select pg_temp.egal(pg_temp.rep('P1') || ' | ' || pg_temp.lien('Parpaing'), 'L1:outils | outils manuel 0 0/1', 'CA-B9 : son choix reste, « Autre choix », l''habitude suit');

-- ------------------------------------------------------------------ CA-B9b : la personne change un BON posé par le robot (trois lignes)
select pg_temp.habitude('Brique', 'materiaux');
select pg_temp.habitude('Chaux', 'materiaux');
select pg_temp.habitude('Plâtre', 'materiaux');
select pg_temp.fa('P2', 'A', array['Brique', 'Chaux', 'Plâtre', 'Inconnu'], null, array[3, 1]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('P2'), '1/1/0 B1:materiaux(r)', 'CA-B9b : départ');
select pg_temp.cat('P2', 'B1', 'fournitures');
select pg_temp.dix();
select pg_temp.egal(pg_temp.rep('P2'), 'B1:fournitures', 'CA-B9b : aucune ligne reposée en Matériaux');
select pg_temp.egal(concat_ws(' | ', pg_temp.lien('Brique'), pg_temp.lien('Chaux'), pg_temp.lien('Plâtre')), 'fournitures manuel 0 0/1 | fournitures manuel 0 0/1 | fournitures manuel 0 0/1', 'CA-B9b : le dernier choix gagne');

-- Toute la facture posée par le robot, changée par une personne.
select pg_temp.habitude('Tuile', 'materiaux');
select pg_temp.fa('P3', 'A', array['Tuile']);
select pg_temp.passe();
select pg_temp.cat('P3', 'F', 'outils');
select pg_temp.dix();
select pg_temp.egal(pg_temp.rep('P3') || ' | ' || pg_temp.lien('Tuile'), 'F:outils | outils manuel 0 0/1', 'CA-B9b : pareil sur toute la facture');

-- Défaire sans choisir : « Comme la facture » sur le bon du robot, « À choisir » sur la facture du robot : il ne repose rien, ni plus bas.
select pg_temp.habitude('Lame', 'outils');
select pg_temp.habitude('Foret', 'outils');
select pg_temp.fa('P4', 'A', array['Lame', 'Foret', 'Inconnu'], null, array[2, 1]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('P4'), '1/1/0 B1:outils(r)', 'R8 : départ');
select pg_temp.cat('P4', 'B1', 'comme');
select pg_temp.egal(pg_temp.dix() || ' ' || pg_temp.rep('P4'), '0/0/0 B1:comme_au_dessus', 'R8, CA-B13 : défait : le robot ne repose rien');
select pg_temp.fa('P5', 'A', array['Lame']);
select pg_temp.passe();
select pg_temp.cat('P5', 'F', 'vide');
select pg_temp.egal(pg_temp.dix() || ' ' || pg_temp.rep('P5'), '0/0/0 F:a_choisir', 'R8 : « À choisir » après le robot : rien plus bas');

-- R5 (décision du 24/12/2026) : un bon choisi APRÈS que le robot a rempli toute la facture : ses lignes reçoivent l'habitude en automatique de leur article. Une ligne retirée par la personne ne revient pas.
select pg_temp.fa('P6', 'A', array['Lame', 'Foret'], null, array[2]);
reset role;
select pg_temp.hors('affectations_achats', format($i$insert into public.affectations_achats (facture_id, question, niveau, reponse, categorie, origine) values (%L, 'quoi', 'facture', 'categorie', 'outils', 'personne')$i$, pg_temp.id('P6')));
select pg_temp.hors('affectations_achats', format('update public.affectations_achats set cree_par = ''robot:regles'' where facture_id = %L and question = ''quoi''', pg_temp.id('P6')));
set role porte;
select pg_temp.cat('P6', 'B1', 'fournitures');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('P6'), '2/1/0 B1:fournitures F:outils(r) L1:outils(r) L2:outils(r)', 'R5 : le bon changé sous la facture du robot : chaque article reçoit son habitude');
select pg_temp.cat('P6', 'L1', 'comme');
select pg_temp.egal(pg_temp.dix() || ' ' || pg_temp.rep('P6'), '0/0/0 B1:fournitures F:outils(r) L1:comme_au_dessus L2:outils(r)', 'R5, R8 : retirée sur la ligne par une personne : jamais reposée');

-- ------------------------------------------------------------------ CA-B13 : facture rouverte ; relecture
select pg_temp.habitude('Toile', 'materiaux');
select pg_temp.fa('Q1', 'A', array['Toile']);
select pg_temp.hors('factures_decisions', format('insert into public.factures_decisions (espace_id, facture_id, decision, decide_par, motif) values (current_setting(''app.espace_id''), %L, ''rouverte'', ''alice@exemple.test'', ''Pièce à revoir'')', pg_temp.id('Q1')));
select pg_temp.fa('Q1b', 'A', array['Inconnu']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('Q1'), '0/0/0 -', 'CA-B13 : rouverte : rien');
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

reset role;
-- Le droit que 108 donne au rôle de lecture (le rejeu de 100, ci-dessus, le retire).
grant select on public.v_affectation_lignes to robot_lecture, robot_reflets;
grant execute on function pg_temp.relire(text) to public;
set role porte;
select pg_temp.habitude('Enduit', 'materiaux');
select pg_temp.fa('Q2', 'A', array['Enduit', 'Inconnu'], null, null, false);
select pg_temp.ou('Q2', 'stock');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('Q2'), '1/1/0 L1:materiaux(r)', 'CA-B13 : départ');
-- Les deux remplacements de lignes : l'ordinaire refuse ; la relecture par le code (141, 181) garde la ligne répondue et remplace les autres.
create or replace function pg_temp.remplacer(p_f text) returns text language plpgsql as $$
declare v_role text := current_user; v_d text;
begin
  perform pg_temp.robot('n8n');
  begin
    perform public.remplacer_lignes_facture(pg_temp.id(p_f), '[{"designation":"Enduit","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20},{"designation":"Inconnu","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20}]'::jsonb, 'n8n');
    v_d := 'ok';
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
  end;
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return v_d;
end $$;
select pg_temp.egal(pg_temp.remplacer('Q2'), 'lignes_affectees_a_la_main', 'CA-B13, R9 : la relecture est bloquée, le refus le dit');
select pg_temp.egal(pg_temp.relire('Q2'), '1 1:reponse_ligne', 'CA-B13 : relue par le code, la ligne posée par le robot est gardée');
select pg_temp.cat('Q2', 'L1', 'comme');
select pg_temp.egal(pg_temp.remplacer('Q2'), 'ok', 'CA-B13 : « Comme au-dessus » : la relecture passe');
select pg_temp.egal(pg_temp.dix(), '0/0/0', 'CA-B13 : et le robot ne repose rien');

-- ------------------------------------------------------------------ CA-B11 : les refus
select pg_temp.egal(pg_temp.detail_de('select public.valider_categories_auto(100)'), 'voie_refusee', 'CA-B11 : une personne');
select pg_temp.egal(pg_temp.detail_de(format('select public.valider_categories_auto_facture(%L)', pg_temp.id('Q2'))), 'voie_refusee', 'CA-B11 : une facture, une personne');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
select pg_temp.egal(pg_temp.detail_de('select public.valider_categories_auto(100)'), 'voie_refusee', 'CA-B11 : n8n');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select set_config('app.choix_auto', '1', false);
create or replace function pg_temp.pose(p_sql text) returns text language plpgsql as $$
begin return pg_temp.detail_de(format('insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, categorie, parts, origine) select %L, %s from public.lignes_facture_lues l where l.facture_id = %L limit 1', pg_temp.id('Q2'), p_sql, pg_temp.id('Q2'))); end $$;
select pg_temp.egal(pg_temp.pose($s$'ou', 'ligne', l.id, 1, 'stock', null, null, 'personne'$s$), 'affectation_hors_fonction', 'CA-B11 : « Stock » sur une ligne');
select pg_temp.egal(pg_temp.pose($s$'ou', 'ligne', l.id, 1, 'partage', null, '[]'::jsonb, 'personne'$s$), 'affectation_hors_fonction', 'CA-B11 : un partage');
select pg_temp.egal(pg_temp.pose($s$'quoi', 'ligne', l.id, 1, 'comme_au_dessus', null, null, 'personne'$s$), 'affectation_hors_fonction', 'CA-B11 : autre chose qu''une catégorie');
select pg_temp.egal(pg_temp.pose($s$'quoi', 'ligne', l.id, 1, 'categorie', 'outils', null, 'cadre_chantier'$s$), 'affectation_hors_fonction', 'CA-B11 : autre origine');
select set_config('app.choix_auto', '', false);
select pg_temp.egal(pg_temp.pose($s$'quoi', 'ligne', l.id, 1, 'categorie', 'outils', null, 'personne'$s$), 'affectation_hors_fonction', 'CA-B11 : sans la marque');
select pg_temp.devant('espace-a', 'alice@exemple.test');
reset role;
select pg_temp.egal(bool_or(has_function_privilege(r, f, 'execute')), false, 'CA-B11 : aucun robot de lecture ni n8n')
  from unnest(array['robot_reflets', 'robot_courrier', 'robot_lecture', 'indicateurs']) r, unnest(array['public.valider_categories_auto(integer)', 'public.valider_categories_auto_facture(uuid)', 'public.categorie_auto_defaite(uuid, text, text, text)']) f;
select pg_temp.egal(bool_or(p.prosecdef), false, 'aucune fonction « security definer »') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'valider_categories%';

-- ------------------------------------------------------------------ CA-B12 : retour arrière deux fois, puis réinstallation
create temp table reste as select (select count(*) from public.affectations_achats) as a, (select count(*) from public.carnet_categories) as b, (select installee from public.v_categories_auto) as v;
select pg_temp.egal((select v from reste), true, 'S3 : le repère de l''écran');
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/197-revenir.sql
\ir ../scripts/197-revenir.sql
select pg_temp.egal(to_regprocedure('public.valider_categories_auto(integer)') is null and to_regclass('public.v_categories_auto') is null and pg_get_functiondef('public.affectations_achats_garde'::regproc) not like '%197%'
  and pg_get_functiondef('public.affectations_achats_garde'::regproc) like '%un chantier, sur un bon ou sur toute la facture%', true, 'CA-B12 : le cadenas de 178 est revenu');
\ir ../migrations/197_automatique_categories.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select r.a = (select count(*) from public.affectations_achats) and r.b = (select count(*) from public.carnet_categories) from reste r), true, 'CA-B12 : rien de perdu');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.fa('Z9', 'A', array['Enduit']);
select pg_temp.passe();
select pg_temp.egal(pg_temp.rep('Z9'), 'F:materiaux(r)', 'CA-B12 : la passe tourne de nouveau');
reset role;

-- ------------------------------------------------------------------ R4 : deux bons ; la suggestion est portée « au-dessus » mais la facture n'est pas posée (une ligne « je valide moi-même »)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.dix();
select pg_temp.habitude('Gond', 'materiaux');
select pg_temp.habitude('Penture', 'materiaux');
select pg_temp.habitude('Loquet', 'materiaux', false);
select pg_temp.fa('D1', 'A', array['Gond', 'Penture', 'Loquet'], null, array[2, 1]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('D1'), '1/1/0 B1:materiaux(r)', 'R4 : le bon dont toutes les lignes sont permises est posé d''une réponse');

-- ------------------------------------------------------------------ R8 : le robot, puis une personne, puis une personne : la règle du robot ne joue qu'une fois
select pg_temp.habitude('Écrou', 'materiaux');
select pg_temp.fa('D2', 'A', array['Écrou']);
select pg_temp.passe();
select pg_temp.cat('D2', 'F', 'outils');
select pg_temp.egal(split_part(pg_temp.lien('Écrou'), ' ', 1), 'outils', 'R8 : la personne change ce que le robot avait posé : le dernier choix gagne');
select pg_temp.fa('D3', 'A', array['Écrou']);
select pg_temp.cat('D3', 'L1', 'materiaux');
select pg_temp.cat('D2', 'F', 'fournitures');
select pg_temp.egal(split_part(pg_temp.lien('Écrou'), ' ', 1), 'materiaux', 'R8 : elle change SON choix : la règle ordinaire, une autre habitude reste');

-- ------------------------------------------------------------------ R8 : « retirer puis choisir » là où le robot avait posé vaut « changer »
select pg_temp.habitude('Scie', 'materiaux');
select pg_temp.fa('D5', 'A', array['Scie']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('D5'), '1/1/0 F:materiaux(r)', 'retirer puis choisir, facture : départ');
select pg_temp.cat('D5', 'F', 'vide');
select pg_temp.cat('D5', 'F', 'outils');
select pg_temp.egal(pg_temp.dix() || ' ' || pg_temp.rep('D5') || ' | ' || pg_temp.lien('Scie'), '0/0/0 F:outils | outils manuel 0 0/1', '« À choisir » puis outils : rien de reposé, l''habitude suit');
select pg_temp.habitude('Lime', 'materiaux');
select pg_temp.fa('D6', 'A', array['Lime', 'Inconnu'], null, array[1, 1]);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('D6'), '1/1/0 B1:materiaux(r)', 'retirer puis choisir, bon : départ');
select pg_temp.cat('D6', 'B1', 'comme');
select pg_temp.cat('D6', 'B1', 'outils');
select pg_temp.egal(pg_temp.dix() || ' ' || pg_temp.rep('D6') || ' | ' || pg_temp.lien('Lime'), '0/0/0 B1:outils | outils manuel 0 0/1', '« Comme au-dessus » puis outils : rien de reposé, l''habitude suit');

-- ------------------------------------------------------------------ défaite puis relue : la ligne est reconnue par son article, même déplacée
select pg_temp.habitude('Clou', 'materiaux');
select pg_temp.habitude('Vrille', 'materiaux');
select pg_temp.fa('D4', 'A', array['Clou', 'Inconnu']);
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('D4'), '1/1/0 L1:materiaux(r)', 'défaite puis relue : départ');
select pg_temp.cat('D4', 'L1', 'comme');
create or replace function pg_temp.permuter(p_f text) returns text language plpgsql as $$
declare v_role text := current_user; v_d text := 'ok';
begin
  perform pg_temp.robot('n8n');
  begin
    perform public.remplacer_lignes_facture(pg_temp.id(p_f), '[{"designation":"Inconnu","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20},{"designation":"Clou","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20},{"designation":"Vrille","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20}]'::jsonb, 'n8n');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
  end;
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return v_d;
end $$;
select pg_temp.egal(pg_temp.permuter('D4'), 'ok', 'défaite puis relue : les lignes changent de place');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('D4'), '1/1/0 L1:comme_au_dessus L3:materiaux(r)', 'défaite puis relue : la ligne neuve est posée (témoin), l''article défait non');
select pg_temp.egal(pg_temp.dix(), '0/0/0', 'défaite puis relue : et rien de plus');

-- ------------------------------------------------------------------ p_max ; une facture que les gardes refusent ne prend pas la place
create or replace function pg_temp.passe_max(p_max integer) returns text language plpgsql as $$
declare v_e text := current_setting('app.espace_id'); r jsonb;
begin
  perform pg_temp.devant(v_e, 'robot:regles', 'robot:regles');
  r := public.valider_categories_auto(p_max);
  perform pg_temp.devant(v_e, 'alice@exemple.test');
  return concat_ws('/', r ->> 'cases', r ->> 'factures', r ->> 'erreurs');
end $$;
select pg_temp.habitude('Rivet', 'materiaux');
select pg_temp.fa('M1', 'A', array['Rivet']), pg_temp.fa('M2', 'A', array['Rivet']);
select pg_temp.egal(pg_temp.passe_max(1) || ' ' || pg_temp.passe_max(1) || ' ' || pg_temp.passe_max(1), '1/1/0 1/1/0 0/0/0', 'p_max : une facture par passe');
select pg_temp.habitude('Agrafe', 'materiaux');
select pg_temp.fa('G8', 'A', array['Agrafe'], null, null, false);
select pg_temp.fa('G9', 'A', array['Agrafe']);
select pg_temp.passe();
select pg_temp.cat('G9', 'F', 'vide');
select pg_temp.ou('G8', 'chantier');
select pg_temp.egal(pg_temp.passe_max(1) || ' ' || pg_temp.rep('G8'), '1/1/0 F:materiaux(r)', 'p_max : la plus récente, défaite, ne bouche pas la plus ancienne');

-- ------------------------------------------------------------------ 60 jours
select pg_temp.habitude('Piton', 'materiaux');
select pg_temp.fa('J1', 'A', array['Piton']);
select pg_temp.hors('carnet_categories', format('update public.carnet_categories set auto_depuis = now() - interval ''90 days'' where id = %L', pg_temp.lid('Piton')));
select pg_temp.hors('factures_identite', format('update public.factures_identite set cree_le = now() - interval ''61 days'' where id = %L', pg_temp.id('J1')));
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('J1'), '0/0/0 -', '60 jours : arrivée il y a 61 jours : rien');
select pg_temp.hors('factures_identite', format('update public.factures_identite set cree_le = now() - interval ''59 days'' where id = %L', pg_temp.id('J1')));
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('J1'), '1/1/0 F:materiaux(r)', '60 jours : arrivée il y a 59 jours : posée');

-- ------------------------------------------------------------------ facture acceptée
select pg_temp.habitude('Crochet', 'materiaux');
select pg_temp.fa('A1', 'A', array['Crochet']);
select pg_temp.hors('factures_decisions', format('insert into public.factures_decisions (espace_id, facture_id, decision, decide_par) values (current_setting(''app.espace_id''), %L, ''accepter'', ''alice@exemple.test'')', pg_temp.id('A1')));
select pg_temp.egal(public.statut_de_facture(pg_temp.id('A1'))::text, 'acceptee', 'acceptée : départ');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.rep('A1'), '1/1/0 F:materiaux(r)', 'facture acceptée : posée');

-- ------------------------------------------------------------------ le cas d'erreur : une facture qui casse n'arrête pas les autres
select pg_temp.habitude('Cheville', 'materiaux');
select pg_temp.fa('R1', 'A', array['Cheville']);
select pg_temp.fa('R2', 'A', array['Cheville']);
reset role;
create or replace function pg_temp.casse() returns trigger language plpgsql as $$
begin
  if new.facture_id::text = current_setting('test.casse', true) then raise exception 'panne inventée'; end if;
  return new;
end $$;
grant execute on function pg_temp.casse(), pg_temp.passe_max(integer), pg_temp.permuter(text) to public;
create trigger zz_test_casse before insert on public.affectations_achats for each row execute function pg_temp.casse();
set role porte;
select set_config('test.casse', pg_temp.id('R1')::text, false);
select pg_temp.egal(pg_temp.passe(), '1/1/1', 'cas d''erreur : 1 case, 1 facture, 1 erreur');
select pg_temp.egal(pg_temp.rep('R1') || ' ' || pg_temp.rep('R2'), '- F:materiaux(r)', 'cas d''erreur : l''autre est posée');
reset role;
drop trigger zz_test_casse on public.affectations_achats;
set role porte;

-- ------------------------------------------------------------------ M5, MC-B6 de 190, rejoués avec 197 (l'apprentissage est redéfini)
-- Une erreur de clic sur le bon, corrigée au même endroit : le lien né sur cette facture suit la correction, tant qu'aucune autre facture n'en a rien dit.
select pg_temp.fa('E1', 'A', array['Équerre', 'Cornière'], array['EQ-1', 'CO-1'], array[2]);
select pg_temp.cat('E1', 'B1', 'outils');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Cornière'), 'outils manuel 0 0/0 | outils manuel 0 0/0', 'MC-B6 : nés avec l''erreur');
select pg_temp.cat('E1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.vu('E1', 'L1'), 'materiaux manuel 0 0/1 | herite materiaux', 'MC-B6 : la correction sur le bon remplace le lien né ici');
select pg_temp.fa('E2', 'A', array['Équerre', 'Rondelle'], array['EQ-1', 'RO-1']);
select pg_temp.cat('E2', 'F', 'outils');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Rondelle'), 'materiaux manuel 0 0/1 | outils manuel 0 0/0', 'MC-B6 : né sur une autre facture : le lien ne bouge pas');
select pg_temp.cat('E2', 'F', 'materiaux');
select pg_temp.egal(pg_temp.lien('Équerre') || ' | ' || pg_temp.lien('Rondelle'), 'materiaux manuel 1 1/1 | materiaux manuel 0 0/1', 'MC-B6 : la correction sur toute la facture ; l''équerre est validée par une autre facture');
select pg_temp.cat('E1', 'B1', 'locations');
select pg_temp.egal(concat_ws(' | ', pg_temp.lien('Équerre'), pg_temp.vu('E1', 'L1'), pg_temp.lien('Cornière')), 'materiaux manuel 1 1/1 | propose materiaux(locations) | locations manuel 0 0/1', 'MC-B6 : une autre facture l''a validé : il ne bouge plus ; la cornière, si');

-- Une ligne qui n'a plus de catégorie ne compte plus, au bon et à la ligne ; celle qui garde la sienne reste comptée.
select pg_temp.fa('K0', 'A', array['Goujon', 'Cale'], array['GO-1', 'CA-1']);
select pg_temp.cat('K0', 'F', 'materiaux');
select pg_temp.fa('K1', 'A', array['Goujon', 'Cale'], array['GO-1', 'CA-1'], array[2]);
select pg_temp.cat('K1', 'L2', 'materiaux');
select pg_temp.cat('K1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Goujon') || ' | ' || pg_temp.lien('Cale'), 'materiaux manuel 1 1/0 | materiaux manuel 1 1/0', 'M5 : les deux validées');
select pg_temp.cat('K1', 'B1', 'comme');
select pg_temp.egal(concat_ws(' | ', pg_temp.compte('K1', 1), pg_temp.lien('Goujon'), pg_temp.lien('Cale')), '- | materiaux manuel 0 0/0 | materiaux manuel 1 1/0', 'M5 : le bon n''a plus de catégorie : sa ligne ne compte plus, celle qui a la sienne reste');
select pg_temp.cat('K1', 'L2', 'comme');
select pg_temp.egal(pg_temp.compte('K1', 2) || ' | ' || pg_temp.lien('Cale'), '- | materiaux manuel 0 0/0', 'M5 : pareil pour une ligne');
select pg_temp.cat('K1', 'B1', 'materiaux');
select pg_temp.egal(pg_temp.lien('Goujon') || ' | ' || pg_temp.lien('Cale'), 'materiaux manuel 1 1/0 | materiaux manuel 1 1/0', 'M5 : rechoisie, elle compte de nouveau');

reset role;
