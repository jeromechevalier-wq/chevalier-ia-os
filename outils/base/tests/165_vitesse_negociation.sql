-- 165 : LA PROPOSITION ET L'ENJEU PAR AN PLUS RAPIDES, MÊMES RÉSULTATS (migration 165). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (VN-n). « node outils/base/tester.js --seul 165 », et avec --comme-cloudsql. La vitesse se mesure avec scripts/165-volume.sql.
-- VN-1 : mêmes propositions et mêmes vues, avant et après 165, au caractère près ; VN-2 : negociation_date_passage = v_hausses_passage et v_hausses_etat (132), pour chaque article ;
-- VN-3 : la quantité est calculée une seule fois, et jamais quand personne ne la demande ; VN-4 : droits et espaces ; VN-5 : rejeu, retour arrière, refus ; VN-6 : le texte de
-- negociation_achats_article n'est pas touché, seulement son réglage.
\ir aides.inc
-- 173 (prix de référence = prix négocié, sinon prix au 1er janvier) change la règle que ce fichier prouve : 173-revenir d'abord, comme 131 dans le test 45. La règle neuve est prouvée par le test 173.
\ir ../scripts/173-revenir.sql
\ir 165_banc.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
select set_config('app.par_ou', 'ecran', false);
select pg_temp.regler_periode('espace-a', 24);
-- fonctions() : texte, droits ET réglages de toutes les fonctions ; vues() : le texte des deux vues.
create or replace function pg_temp.fonctions() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || coalesce(p.proconfig::text, ''), '|' order by p.oid::regprocedure::text)
    from pg_proc p where p.pronamespace = 'public'::regnamespace
$$;
create or replace function pg_temp.vues() returns text language sql as $$
  select md5(pg_get_viewdef('public.v_carnets_hausses'::regclass)) || md5(pg_get_viewdef('public.v_carnets_negociations'::regclass))
      || (select string_agg(c.relname || c.relacl::text || coalesce(c.reloptions::text, ''), '|' order by c.relname) from pg_class c where c.oid in ('public.v_carnets_hausses'::regclass, 'public.v_carnets_negociations'::regclass))
$$;
-- photo() : tout ce que rendent les chemins que 165 accélère : la proposition sans facture, celle de CHAQUE facture de l'article (un refus rend son mot), et chaque ligne des deux vues.
create or replace function pg_temp.sugg(p_article uuid, p_facture uuid) returns text language plpgsql as $$
declare v_d text;
begin
  return public.suggerer_negociation(p_article, p_facture)::text;
exception when others then
  get stacked diagnostics v_d = pg_exception_detail;
  return 'refus:' || coalesce(nullif(v_d, ''), sqlstate || sqlerrm);
end $$;
create or replace function pg_temp.photo() returns table(quoi text, cle text, valeur text) language sql as $$
  select 'proposition', a.id::text, pg_temp.sugg(a.id, null) from public.articles_fournisseur a
  union all
  select 'proposition par facture', x.article_fournisseur_id || '/' || x.facture_id, pg_temp.sugg(x.article_fournisseur_id, x.facture_id)
    from (select distinct l.article_fournisseur_id, l.facture_id from public.lignes_facture l where l.article_fournisseur_id is not null) x
  union all
  select 'facture rejetée', a.id || '/' || f.id, pg_temp.sugg(a.id, f.id) from public.factures f cross join (select id from public.articles_fournisseur order by id limit 2) a where f.statut = 'refusee'
  union all
  select 'v_carnets_hausses', v.carnet_id::text, to_jsonb(v)::text from public.v_carnets_hausses v
  union all
  select 'v_carnets_negociations', v.decision_id::text, to_jsonb(v)::text from public.v_carnets_negociations v
$$;
-- ecarts_132() : les articles pour lesquels negociation_date_passage ne dit pas la même chose que les vues de 132.
create or replace function pg_temp.ecarts_132() returns integer language sql as $$
  select count(*)::int from public.articles_fournisseur a
    left join public.v_hausses_etat e on e.article_fournisseur_id = a.id
    left join public.v_hausses_passage p on p.article_fournisseur_id = a.id
   where public.negociation_date_passage(a.id) is distinct from case when e.en_hausse then p.date_passage end
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.lot(1, 60, 6, 20), pg_temp.lot(2, 40, 5, 12);
select pg_temp.lot(3, 15, 4, 6, 0, 'TEST fournisseur banc VN');   -- un fournisseur d'essai : rien ne compte
select pg_temp.rapprocher();
-- Des quantités corrigées à la main.
select count(public.corriger_ligne(x.id, 'ligne_quantite', '7')) as corrigees from (select l.id from public.lignes_facture_lues l join public.articles_fournisseur a on a.reference = 'REF-1-1'
  join public.lignes_facture_articles la on la.ligne_id = l.id and la.article_fournisseur_id = a.id and la.archive_le is null order by l.id limit 3) x;
reset role;
select public.relier_lignes_en_attente(5000) is not null;
set role porte;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.negocier(12) as ouvertes \gset
-- Trois négociations terminées : leur article a un plancher.
select count(public.noter_resultat_decision(x.id, 'refuse', null, null, null, current_setting('app.utilisateur'))) as terminees
  from (select v.decision_id as id from public.v_carnets_negociations v order by v.decision_id limit 3) x \gset
select pg_temp.egal(:ouvertes >= 6 and :terminees = 3, true, 'VN-1 (témoin) : des négociations ouvertes et trois terminées');

-- ------------------------------------------------------------------ VN-1 : avant et après, au caractère près
reset role;
create temp table textes as select md5(p.prosrc) as achats from pg_proc p where p.oid = 'public.negociation_achats_article(uuid, uuid)'::regprocedure;
\ir ../scripts/169-revenir.sql   -- 169 d'abord : elle réécrit une fonction de 163, que ce fichier rejoue et compare
\ir ../scripts/165-revenir.sql
create temp table retour165 as select pg_temp.fonctions() as f, pg_temp.vues() as v;
set role porte;
create temp table avant165 as select * from pg_temp.photo();
grant select on avant165 to public;
reset role;
\ir ../migrations/165_vitesse_negociation.sql
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table apres165 as select * from pg_temp.photo();
do $$
declare v_n int; v_t text;
begin
  select count(*), min(coalesce(a.quoi, b.quoi) || ' ' || coalesce(a.cle, b.cle) || E'\n avant : ' || coalesce(a.valeur, '-') || E'\n après : ' || coalesce(b.valeur, '-')) into v_n, v_t
    from avant165 a full join apres165 b on b.quoi = a.quoi and b.cle = a.cle where a.valeur is distinct from b.valeur;
  perform pg_temp.egal(v_n, 0, 'VN-1 : mêmes résultats avant et après 165 ; premier écart : ' || coalesce(v_t, ''));
  -- Témoins : la comparaison n'est pas faite à vide, et chaque cas est là.
  perform pg_temp.egal((select count(*) filter (where valeur like '%"cas": "proposition"%') >= 10 and count(*) filter (where valeur like '%"cas": "aucune_hausse"%') >= 10 from avant165 where quoi = 'proposition'), true, 'VN-1 (témoin) : des articles en hausse et d''autres non');
  perform pg_temp.egal((select count(*) filter (where valeur like '%"cas": "proposition"%') >= 100 and count(*) filter (where valeur = 'refus:facture_sans_cet_article') >= 5
                          from avant165 where quoi = 'proposition par facture'), true, 'VN-1 (témoin) : des factures choisies, des doublons ou avoirs refusés');
  perform pg_temp.egal((select count(*) >= 2 and bool_and(valeur = 'refus:facture_rejetee') from avant165 where quoi = 'facture rejetée'), true, 'VN-1 (témoin) : une facture rejetée est refusée avec son mot');
  perform pg_temp.egal((select count(*) filter (where (valeur::jsonb ->> 'enjeu_an')::numeric > 0) >= 10 and count(*) filter (where valeur::jsonb ->> 'enjeu_an' is null) >= 10 from avant165 where quoi = 'v_carnets_hausses'), true, 'VN-1 (témoin) : des enjeux calculés et des vides');
  perform pg_temp.egal((select count(*) filter (where (valeur::jsonb ->> 'enjeu_an')::numeric > 0) >= 3 and count(*) filter (where valeur::jsonb ->> 'date_arret' is not null) = 3 from avant165 where quoi = 'v_carnets_negociations'), true, 'VN-1 (témoin) : des négociations en cours et trois terminées');
  perform pg_temp.egal((select count(*) >= 1 from avant165 where quoi = 'proposition' and valeur::jsonb ->> 'date_plancher' is not null), true, 'VN-1 (témoin) : un plancher');
end $$;

-- ------------------------------------------------------------------ VN-2 : la règle recopiée de 132, article par article, pour les deux périodes
do $$
begin
  perform pg_temp.egal(pg_temp.ecarts_132(), 0, 'VN-2 : 24 mois : même jour de passage que v_hausses_passage et v_hausses_etat');
  perform pg_temp.egal((select count(*) >= 3 from public.v_hausses_etat e join public.rapprochements_articles r on r.article_fournisseur_id = e.article_fournisseur_id where e.en_hausse and r.coefficient <> 1), true, 'VN-2 (témoin) : des hausses avec un coefficient validé');
  perform pg_temp.egal((select count(*) >= 1 from public.v_td_prix_ponts p join public.v_hausses_etat e on e.article_fournisseur_id = p.article_source_id where p.applique and e.en_hausse and p.coefficient <> 1), true, 'VN-2 (témoin) : une hausse avec un coefficient venu d''un pont automatique');
end $$;
reset role;
select pg_temp.regler_periode('espace-a', 12);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.egal(pg_temp.ecarts_132(), 0, 'VN-2 : 12 mois : même jour de passage');
reset role;
select pg_temp.regler_periode('espace-a', 24);

-- ------------------------------------------------------------------ VN-3 : un seul calcul, et seulement s'il est demandé (lu dans le plan de la requête)
create or replace function pg_temp.plan_de(p_sql text) returns text language plpgsql as $$
declare v_l text; v_t text := '';
begin
  for v_l in execute 'explain (verbose, costs off) ' || p_sql loop v_t := v_t || v_l || E'\n'; end loop;
  return v_t;
end $$;
create or replace function pg_temp.fois(p_texte text, p_mot text) returns integer language sql as $$ select (length(p_texte) - length(replace(p_texte, p_mot, ''))) / length(p_mot) $$;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.fois(pg_temp.plan_de('select carnet_id, total_euros, dernier_prix from public.v_carnets_hausses'), 'achats_article'), 0, 'VN-3 : v_carnets_hausses sans ces colonnes : aucun achat relu');
  perform pg_temp.egal(pg_temp.fois(pg_temp.plan_de('select decision_id, total_euros, copie_le from public.v_carnets_negociations'), 'achats_article'), 0, 'VN-3 : v_carnets_negociations sans ces colonnes : aucun achat relu');
  -- Demandées : la quantité a son propre nœud « Result », calculé une fois par ligne ; les deux colonnes ne font que le relire. (Avant 165 : aucun nœud, deux calculs par ligne.)
  perform pg_temp.egal(pg_temp.fois(pg_temp.plan_de('select quantite_12_mois, enjeu_an from public.v_carnets_hausses'), '->  Result'), 1, 'VN-3 : v_carnets_hausses : les deux colonnes, un seul calcul');
  perform pg_temp.egal(pg_temp.fois(pg_temp.plan_de('select quantite_12_mois, enjeu_an from public.v_carnets_negociations'), '->  Result'), 1, 'VN-3 : v_carnets_negociations : les deux colonnes, un seul calcul');
end $$;

-- ------------------------------------------------------------------ VN-4 : droits et espaces
create temp table a165 as select (cle)::uuid as article from avant165 where quoi = 'proposition' and valeur like '%"cas": "proposition"%' order by cle limit 1;
grant select on a165 to public;
set role porte;
select pg_temp.egal(public.negociation_date_passage(article) is not null, true, 'VN-4 (témoin) : une hausse dans son espace') from a165;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal(public.negociation_date_passage(article), null::date, 'VN-4 : l''article d''un autre espace : rien') from a165;
reset role;
do $$
declare f text; r text;
begin
  foreach f in array array['public.negociation_date_passage(uuid)', 'public.negociation_repere_propose(uuid, jsonb, uuid, date)'] loop
    perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'VN-4 : la porte : ' || f);
    foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'VN-4 : ' || r || ' : ' || f);
    end loop;
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'VN-4 : jamais « security definer »');
  end loop;
end $$;

-- ------------------------------------------------------------------ VN-5 et VN-6 : rejeu, retour arrière, refus
create temp table pose165 as select pg_temp.fonctions() as f, pg_temp.vues() as v;
select pg_temp.egal((select md5(p.prosrc) from pg_proc p where p.oid = 'public.negociation_achats_article(uuid, uuid)'::regprocedure), (select achats from textes), 'VN-6 : le texte de negociation_achats_article n''est pas touché');
select pg_temp.egal(('plan_cache_mode=force_generic_plan' = any (p.proconfig)) and ('search_path=public, pg_temp' = any (p.proconfig)), true, 'VN-6 : son plan est gardé : ' || p.proname)
  from pg_proc p where p.oid in ('public.negociation_achats_article(uuid, uuid)'::regprocedure, 'public.carnets_achats_article(uuid)'::regprocedure);
\ir ../migrations/165_vitesse_negociation.sql
select pg_temp.egal(pg_temp.fonctions() || pg_temp.vues(), (select f || v from pose165), 'VN-5 : rejouée, rien ne change');
\ir ../scripts/165-revenir.sql
\ir ../scripts/165-revenir.sql
-- Le retour arrière = 162 et 163 rejouées, mot pour mot.
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
select pg_temp.egal(pg_temp.fonctions() || pg_temp.vues(), (select f || v from retour165), 'VN-5 : le retour arrière remet les textes, les réglages et les droits d''avant');
-- Une base sans 163 : refus en tête, rien n'est installé (l'erreur affichée ici est attendue).
\ir ../scripts/163-revenir.sql
create temp table sans163 as select pg_temp.fonctions() || pg_temp.vues() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/165_vitesse_negociation.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.fonctions() || pg_temp.vues(), (select f from sans163), 'VN-5 : base sans 163 : refus, rien n''est installé');
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/165_vitesse_negociation.sql
select pg_temp.egal(pg_temp.fonctions() || pg_temp.vues(), (select f || v from pose165), 'VN-5 : réinstallée, comme avant');
select set_config('app.par_ou', '', false);
