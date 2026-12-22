-- 137-volume.sql : la MESURE DE VITESSE des carnets du coût des hausses sur un jeu de taille réaliste (pas une migration, pas dans la coche des tests). À jouer À LA MAIN sur une base JETABLE
-- où toutes les migrations sont installées, 137 comprise, par le compte propriétaire :
--   psql -X -v ON_ERROR_STOP=1 -d <base dont le nom commence par « plan » ou contient « essai »> -f outils/base/scripts/137-volume.sql
-- Il REFUSE toute autre base. Il charge, EN VRAI (rien n'est annulé : base jetable), l'espace « espace-volume » : le jeu de 132-volume.sql (15 fournisseurs, 500 factures chacun :
-- 7 500 factures, 45 000 lignes, environ 750 articles), plus un fournisseur « VIT » : 200 factures acceptées de 30 lignes sur les 30 MÊMES articles (30 articles de 200 achats chacun)
-- et une 201e facture de 30 lignes laissée « à valider ». Pour charger vite et mesurer la reprise comme sur une vraie base (des factures d'abord, la machine ensuite), il joue
-- d'abord 137-revenir.sql (plus de déclencheurs), charge, rejoue 137, puis mesure :
--   (c) la reprise entière : call public.carnets_reprendre() ;
--   (a) refaire les carnets d'UN article de 200 achats (moyenne de 20 appels, clock_timestamp, après analyze), et « explain (analyze) » de la lecture de ses achats ;
--   (b) l'acceptation d'une facture de 30 lignes sur 30 articles de 200 achats (objectif : 1 s) ;
--   (d) le renommage « TEST… » d'un fournisseur d'environ 50 articles (tous ses articles sont refaits : ses achats sortent), et le retour à son nom.
-- Les temps sortent en « NOTICE : MESURE … ». Données INVENTÉES seulement.
\set ON_ERROR_STOP on
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
end $$;
\ir ../tests/aides.inc
select pg_temp.regler_periode('espace-volume', 24);
set lock_timeout = '20s';
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
grant select on jour to public;

create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren), 'bourre', repeat('x', 3000)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- ligne(référence, désignation, quantité, montant, unité)
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- siret(siren, début du NIC) : un SIRET inventé dont la clé de contrôle est bonne.
create or replace function pg_temp.siret(p_siren text, p_debut text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || p_debut || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- memes(nouvelle, ancienne, quoi) : même résultat (except all dans les deux sens), et pas à vide. Rend le nombre de lignes.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := 'volume@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc VOL', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74200' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc VOL ' || s;
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
  else
    select e.id into v_ag from public.etablissements_fournisseur e where e.fournisseur_id = v_four limit 1;
  end if;
  for n in p_de..p_a loop
    v_l := '[]'::jsonb;
    for k in 1..6 loop
      a := 1 + floor(power(random(), 2) * 50)::int;
      v_l := v_l || jsonb_build_object('reference_fournisseur', case when random() < 0.1 then null else 'REF-' || s || '-' || a end,
               'designation', 'Produit ' || s || ' numero ' || a, 'quantite', 1 + floor(random() * 9), 'unite', 'sac',
               'prix_unitaire_ht', 10, 'montant_ht', round((5 + random() * 400)::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l, case when random() < 0.05 then 'avoir' else 'facture' end);
    if random() < 0.9 then
      update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
    end if;
  end loop;
end $$;
grant execute on function pg_temp.facture(text, text, text, date, jsonb, text), pg_temp.ligne(text, text, numeric, numeric, text), pg_temp.siret(text, text), pg_temp.lot(int, int, int, float8) to public;
-- La machine n'est pas là pendant le chargement (comme sur une vraie base, où les factures existent avant elle).
select (to_regprocedure('public.refaire_carnets_article(uuid)') is not null) as machine_installee \gset
\if :machine_installee
begin;
\ir 137-revenir.sql
commit;
\endif
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 15) s cross join generate_series(0, 19) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 25 * k + 1, 25 * k + 25, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
-- Le fournisseur « VIT » : une agence, puis des factures de 30 lignes sur 30 articles (VIT-01 à VIT-30).
create or replace function pg_temp.vit_agence() returns uuid language plpgsql as $$
declare v_s text := pg_temp.siren('7420099'); v_four uuid; v_ag uuid;
begin
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id into v_ag from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, 'Fournisseur banc VIT', 'Agence VIT', 'Ville', 'volume@exemple.test') x;
  else
    select e.id into v_ag from public.etablissements_fournisseur e where e.fournisseur_id = v_four limit 1;
  end if;
  return v_ag;
end $$;
create or replace function pg_temp.vit(p_de int, p_a int, p_accepter boolean) returns uuid language plpgsql as $$
declare v_qui text := 'volume@exemple.test'; v_j date := (select j from jour); v_ag uuid := pg_temp.vit_agence(); v_ch uuid; n int; v_f uuid; v_l jsonb;
begin
  select id into v_ch from public.chantiers limit 1;
  for n in p_de..p_a loop
    select jsonb_agg(pg_temp.ligne('VIT-' || lpad(a::text, 2, '0'), 'Produit VIT numero ' || a, 1, 10 + n * 0.01, 'sac') order by a) into v_l from generate_series(1, 30) a;
    v_f := pg_temp.facture('Fournisseur banc VIT', pg_temp.siren('7420099'), 'VIT-' || n, v_j - (201 - n), v_l, 'facture');
    if p_accepter then
      update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
    end if;
  end loop;
  return v_f;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select pg_temp.vit(1, 100, true) is not null as vit_1_a_100;
reset role;
analyze;
set role porte;
select pg_temp.vit(101, 200, true) is not null as vit_101_a_200;
select pg_temp.vit(201, 201, false) as facture_a_valider \gset
reset role;
analyze;
select (select count(*) from public.lignes_facture) as lignes_facture, (select count(*) from public.articles_fournisseur) as articles, (select count(*) from public.factures) as factures,
       (select count(*) from public.v_td_prix_lignes) as achats_qui_comptent;

-- ------------------------------------------------------------------ La machine arrive APRÈS les factures : 137, puis (c) la reprise entière, chronométrée.
select pg_temp.entrer('espace-volume', 'migration');
\ir ../migrations/137_carnets_hausses.sql
\ir ../tests/aides.inc
select pg_temp.entrer('espace-volume', 'migration');
select clock_timestamp() as debut_reprise \gset
call public.carnets_reprendre(200);
select round(extract(epoch from clock_timestamp() - :'debut_reprise'::timestamptz)::numeric, 1) as reprise_s \gset
analyze;
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select count(*) as carnets, (select count(*) from public.carnets_hausses_lignes) as lignes_de_carnet, count(distinct article_fournisseur_id) as articles_avec_carnet from public.carnets_hausses \gset
\echo MESURE (c) reprise entiere : :reprise_s s pour :articles_avec_carnet articles (:carnets carnets, :lignes_de_carnet lignes de carnet)
select clock_timestamp() as debut_controle \gset
select count(*) as ecarts from public.v_carnets_hausses_ecarts \gset
select round(extract(epoch from clock_timestamp() - :'debut_controle'::timestamptz)::numeric * 1000) as controle_ms \gset
\echo MESURE vue de controle : :ecarts ecart(s), lue en :controle_ms ms
select clock_timestamp() as debut_rejeu \gset
call public.carnets_reprendre(200);
select round(extract(epoch from clock_timestamp() - :'debut_rejeu'::timestamptz)::numeric, 1) as rejeu_s \gset
\echo MESURE (c bis) reprise rejouee (rien a ecrire) : :rejeu_s s
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select set_config('app.par_ou', 'ecran', false);

-- ------------------------------------------------------------------ (a) refaire UN article de 200 achats : 20 appels (rien n'a changé : lecture + calcul + comparaison), puis 20 lectures seules
set role porte;
select a.id as article_200 from public.articles_fournisseur a where a.reference = 'VIT-07' \gset
do $$
declare v_a uuid := (select a.id from public.articles_fournisseur a where a.reference = 'VIT-07'); t timestamptz; i int; v_n int; v_x jsonb; v_r text;
begin
  select max(c.nb_achats) into v_n from public.carnets_hausses c where c.article_fournisseur_id = v_a and c.archive_le is null;
  t := clock_timestamp();
  for i in 1..20 loop v_r := public.refaire_carnets_article(v_a); end loop;
  raise notice 'MESURE (a) refaire les carnets d''un article de % achats (rien n''a changé, résultat « % ») : % ms en moyenne sur 20 appels', v_n, v_r,
    round(extract(epoch from clock_timestamp() - t)::numeric * 1000 / 20, 1);
  t := clock_timestamp();
  for i in 1..20 loop v_x := public.carnets_achats_article(v_a); end loop;
  raise notice 'MESURE (a) dont la lecture seule des achats de l''article (% achats lus) : % ms en moyenne sur 20 appels', jsonb_array_length(v_x),
    round(extract(epoch from clock_timestamp() - t)::numeric * 1000 / 20, 1);
end $$;
-- POUR MÉMOIRE, la méthode d'abord imposée (v_td_prix_lignes filtrée par les factures de l'article) : elle parcourt TOUTES les fiches de factures (mesure du 22/12/2026 :
-- 176 à 215 ms pour 200 achats), d'où la lecture de repli de carnets_achats_article (137, point 4.1), dont le plan suit.
explain (analyze, costs off, timing off)
select v.ligne_id, v.facture_id, v.date_prix, i.cree_le, ll."position", v.quantite, v.montant_ht, v.unite_normalisee
  from public.v_td_prix_lignes v
  join public.factures_identite i on i.id = v.facture_id and i.espace_id = 'espace-volume'
  join public.lignes_facture_lues ll on ll.id = v.ligne_id and ll.espace_id = 'espace-volume'
 where v.facture_id = any ((select coalesce(array_agg(distinct l2.facture_id), '{}') from public.lignes_facture_articles la
                              join public.lignes_facture_lues l2 on l2.id = la.ligne_id and l2.archive_le is null
                             where la.article_fournisseur_id = :'article_200' and la.archive_le is null)::uuid[])
   and v.article_fournisseur_id = :'article_200';
-- La lecture de repli, telle que l'écrit carnets_achats_article (137) : aucun parcours complet de lignes_facture_lues attendu, et chaque morceau lu une seule fois.
select coalesce(array_agg(distinct l2.facture_id), '{}') as factures_200, coalesce(array_agg(l2.id), '{}') as lignes_200 from public.lignes_facture_articles la
  join public.lignes_facture_lues l2 on l2.id = la.ligne_id and l2.archive_le is null
 where la.article_fournisseur_id = :'article_200' and la.archive_le is null \gset
explain (analyze, costs off, timing off)
with f as materialized (
  select v.facture_id, v.date_ref from public.v_td_factures v
   where v.facture_id = any (:'factures_200'::uuid[]) and v.statut = 'acceptee' and v.type_document = 'facture' and not v.date_future
), l as materialized (
  select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee from public.lignes_facture l0
   where l0.id = any (:'lignes_200'::uuid[]) and l0.quantite > 0 and l0.montant_ht > 0 and l0.article_fournisseur_id = :'article_200'
), i as materialized (
  select i0.id, i0.cree_le from public.factures_identite i0 where i0.id = any (:'factures_200'::uuid[]) and i0.espace_id = 'espace-volume'
)
select l.id, f.facture_id, f.date_ref, i.cree_le, l."position", l.quantite, l.montant_ht, l.unite_normalisee
  from l join f on f.facture_id = l.facture_id join i on i.id = f.facture_id;

-- ------------------------------------------------------------------ (b) accepter une facture de 30 lignes sur 30 articles de 200 achats (objectif : 1 s)
do $$
declare v_f uuid := (select i.id from public.factures_identite i where i.id = (select f.id from public.factures f where f.numero = 'VIT-201')); v_ag uuid := pg_temp.vit_agence(); v_ch uuid := (select id from public.chantiers limit 1);
  t timestamptz := clock_timestamp(); v_ms numeric;
begin
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = 'volume@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  v_ms := round(extract(epoch from clock_timestamp() - t)::numeric * 1000);
  raise notice 'MESURE (b) acceptation d''une facture de 30 lignes sur 30 articles de 200 achats : % ms (objectif 1 000 ms) ; carnets passés à 201 achats : %', v_ms,
    (select count(*) from public.carnets_hausses c join public.articles_fournisseur a on a.id = c.article_fournisseur_id
      where a.reference like 'VIT-%' and c.archive_le is null and c.nb_achats = 201);
end $$;

-- ------------------------------------------------------------------ (d) renommer « TEST… » un fournisseur d'environ 50 articles (ses achats sortent tous), puis lui rendre son nom
do $$
declare v_four uuid; v_nom text; v_n int; t timestamptz; v_ms numeric; v_ms2 numeric;
begin
  select f.id, f.nom into v_four, v_nom from public.fournisseurs f where f.nom = 'Fournisseur banc VOL 3';
  select count(*) into v_n from public.articles_fournisseur a where a.fournisseur_id = v_four;
  t := clock_timestamp();
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom', 'TEST ' || v_nom), 'volume@exemple.test');
  v_ms := round(extract(epoch from clock_timestamp() - t)::numeric * 1000);
  t := clock_timestamp();
  perform public.modifier_fournisseur(v_four, jsonb_build_object('nom', v_nom), 'volume@exemple.test');
  v_ms2 := round(extract(epoch from clock_timestamp() - t)::numeric * 1000);
  raise notice 'MESURE (d) fournisseur de % articles renommé « TEST… » : % ms (soit % ms par article ; extrapolation ANNONCÉE à 750 articles : % s) ; retour à son nom : % ms', v_n, v_ms,
    round(v_ms / nullif(v_n, 0), 1), round(v_ms / nullif(v_n, 0) * 750 / 1000, 1), v_ms2;
end $$;
select count(*) as ecarts_a_la_fin from public.v_carnets_hausses_ecarts;
reset role;
