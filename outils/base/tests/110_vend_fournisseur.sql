-- 110 : « CE FOURNISSEUR VEND » compte tout de suite (migration 110, spec 13 « article / pas article », PR 13a). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- personne personne-a@exemple.test, exemples à 100 €). Chaque message d'erreur commence par le numéro du critère du brief (13a-1 à 13a-11). Ces tests ne font PAS partie de la coche
-- GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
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
-- Un article libre (sans choix, sans proposition), ajouté dans l'espace courant.
create or replace function pg_temp.article(p_fournisseur uuid, p_designation text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.articles_fournisseur (fournisseur_id, designation, unite) values (p_fournisseur, p_designation, 'u') returning id into v;
  return v;
end $$;
-- La nature en vigueur d'un article, en une ligne « nature|origine|raison » (vide pour null).
create or replace function pg_temp.nat(p uuid) returns text language sql as $$
  select n.nature || '|' || coalesce(n.origine, '') || '|' || coalesce(n.raison, '') from public.v_articles_nature n where n.article_fournisseur_id = p
$$;
create or replace function pg_temp.vend(p_four uuid, p_vend text) returns void language plpgsql as $$
begin
  perform public.modifier_fournisseur(p_four, jsonb_build_object('vend', p_vend), 'personne-a@exemple.test');
end $$;
-- Les colonnes et types de v_articles_nature, dans l'ordre (13a-9).
create or replace function pg_temp.colonnes_vue() returns text language sql as $$
  select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns
   where table_schema = 'public' and table_name = 'v_articles_nature'
$$;

create temp table g110 (nom text primary key, id uuid not null);
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
grant select, insert, update on g110 to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7110001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7110002');
grant select on ids_a, ids_b to public;
reset role;

-- Le jeu d'espace-a : le fournisseur de peupler (« Fournisseur MARQA ») et ses articles, un par cas.
select pg_temp.devant('espace-a', 'personne-a@exemple.test');
insert into g110 select 'four', (select fournisseur_id from ids_a);
insert into g110 select 'rapproche', (select article_id from ids_a);   -- rapprochement VALIDÉ par peupler
insert into g110 select 'libre', pg_temp.article((select fournisseur_id from ids_a), 'Plaque de plâtre 100');
insert into g110 select 'choisi', pg_temp.article((select fournisseur_id from ids_a), 'Enduit de lissage 100');
insert into g110 select 'livraison', pg_temp.article((select fournisseur_id from ids_a), 'Livraison chantier');
insert into g110 select 'ia', pg_temp.article((select fournisseur_id from ids_a), 'Ligne lue comme une charge');
insert into g110 select 'perimee', pg_temp.article((select fournisseur_id from ids_a), 'Rail métallique 100');
insert into g110 select 'suggere', pg_temp.article((select fournisseur_id from ids_a), 'Montant métallique 100');
insert into g110 select 'suggere2', pg_temp.article((select fournisseur_id from ids_a), 'Montant métallique 101');
set role porte;
do $$ begin
  perform public.choisir_nature_article((select id from g110 where nom = 'choisi'), 'article', 'personne-a@exemple.test');
  perform public.proposer_nature_article((select id from g110 where nom = 'livraison'), 'frais', 'regle', 'libellé de frais : « livraison »');
  perform public.proposer_nature_article((select id from g110 where nom = 'ia'), 'charge', 'ia', 'abonnement mensuel');
  -- La proposition périmée : écrite par l'ancien tri (règle (a), retirée du code par 110) quand le fournisseur était « services ».
  perform public.proposer_nature_article((select id from g110 where nom = 'perimee'), 'charge', 'regle', 'fournisseur de services seulement');
  -- Une simple SUGGESTION de l'IA (rapprochement en attente, pas validé).
  perform public.suggerer_groupe_rapprochement('Montant métallique de référence', 'u', jsonb_build_array(
    jsonb_build_object('article_fournisseur_id', (select id from g110 where nom = 'suggere'), 'coefficient', 1),
    jsonb_build_object('article_fournisseur_id', (select id from g110 where nom = 'suggere2'), 'coefficient', 1)), 'n8n');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-6 : fournisseur inconnu (null) : la vue = coalesce(choix, proposition, 'article') de 090, sauf la proposition périmée
set role porte;
do $$
declare r record;
begin
  perform pg_temp.egal((select vend from public.fournisseurs where id = (select id from g110 where nom = 'four')), null::text, '13a-6 : le fournisseur part non renseigné');
  for r in select g.nom, a.nature_choisie, a.nature_proposee, n.nature
             from g110 g join public.articles_fournisseur a on a.id = g.id join public.v_articles_nature n on n.article_fournisseur_id = a.id
            where g.nom <> 'four' and g.nom <> 'perimee' loop
    perform pg_temp.egal(r.nature, coalesce(r.nature_choisie, r.nature_proposee, 'article'), '13a-6 (null) : ' || r.nom);
  end loop;
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'perimee')), 'article||', '13a-5 (null) : la proposition périmée ne compte plus : article');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'livraison')), 'frais|regle|libellé de frais : « livraison »', '13a-5 (null) : une proposition valable garde SA raison');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'ia')), 'charge|ia|abonnement mensuel', '13a-5 (null) : une proposition de l''IA aussi');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'choisi')), 'article|personne|', '13a-4 (null) : le choix d''une personne');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'libre')), 'article||', '13a-6 (null) : un article libre');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-1 : modifier_fournisseur écrit « vend » (une personne) ; valeurs refusées ; n8n et robots refusés par le cadenas
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four'); n_journal int;
begin
  perform public.modifier_fournisseur(f, '{"vend": "services"}'::jsonb, 'personne-a@exemple.test');
  perform pg_temp.egal((select vend from public.fournisseurs where id = f), 'services', '13a-1 : « services » écrit');
  perform public.modifier_fournisseur(f, '{"vend": "materiaux"}'::jsonb, 'personne-a@exemple.test');
  perform pg_temp.egal((select vend from public.fournisseurs where id = f), 'materiaux', '13a-1 : « materiaux » écrit');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": "autre"}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'champs_invalides', '13a-1 : valeur hors liste refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": 3}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'champs_invalides', '13a-1 : un nombre est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": ""}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'champs_invalides', '13a-1 : le vide est refusé');
  select count(*)::int into n_journal from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = f;
  perform public.modifier_fournisseur(f, '{"vend": "materiaux"}'::jsonb, 'personne-a@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = f), n_journal, '13a-1 : rien de changé = rien d''écrit');
  perform pg_temp.vend(f, null);
  perform pg_temp.egal((select vend from public.fournisseurs where id = f), null::text, '13a-1 : null accepté (retour à « inconnu »)');
end $$;
reset role;
do $$
declare f uuid := (select id from g110 where nom = 'four');
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = f and action = 'modification' and avant ? 'vend'), 3, '13a-1 : trois passages au journal, avec « vend » avant');
  perform pg_temp.egal((select (avant ->> 'vend') || '>' || (apres ->> 'vend') from public.journal_modifications
                         where table_nom = 'fournisseurs' and enregistrement_id = f and action = 'modification' and apres ->> 'vend' = 'materiaux' order by id desc limit 1), 'services>materiaux', '13a-1 : le journal garde avant / après');
  perform pg_temp.egal((select qui || '|' || coalesce(par_ou, '') from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = f and action = 'modification' and avant ? 'vend' order by id desc limit 1),
                       'personne-a@exemple.test|ecran', '13a-1 : qui et par où');
end $$;
-- n8n par la porte : la base refuse (cadenas de 090).
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'n8n');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": "services"}'::jsonb, 'n8n')$q$, (select id from g110 where nom = 'four'))), 'personne_obligatoire', '13a-1 : n8n refusé par le cadenas');
end $$;
reset role;
-- C6 : robot_reflets (le robot qui recopie) exécute modifier_fournisseur : « vend » refusé ; le nom et l'e-mail passent comme avant.
select pg_temp.devant('espace-a', 'personne-a@exemple.test', '');
do $$
declare f uuid := (select id from g110 where nom = 'four');
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": "services"}'::jsonb, 'n8n')$q$, f)), 'personne_obligatoire', '13a-1 (C6) : robot_reflets refusé pour « vend »');
  perform public.modifier_fournisseur(f, '{"nom": "Fournisseur MARQA", "email": "compta-marqa@exemple.test"}'::jsonb, 'n8n');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select email || '|' || coalesce(vend, '-') from public.fournisseurs where id = (select id from g110 where nom = 'four')), 'compta-marqa@exemple.test|-', '13a-1 (C6) : nom et e-mail écrits par le robot, « vend » inchangé');
end $$;
-- Un assistant au nom d'une personne : le cadenas l'accepte (aucun outil de l'assistant ne l'expose ; la porte HTTP ne refuse que n8n).
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'assistant:claude');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four');
begin
  perform pg_temp.vend(f, 'les_deux');
  perform pg_temp.egal((select vend from public.fournisseurs where id = f), 'les_deux', '13a-1 : une personne par un assistant : accepté par le cadenas');
  perform pg_temp.vend(f, null);
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-2 : les champs d'avant marchent toujours (nom, e-mail, nom_court ; essai : écran seulement)
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four');
begin
  perform public.modifier_fournisseur(f, '{"nom": "Fournisseur MARQA bis", "nom_court": "MARQA"}'::jsonb, 'personne-a@exemple.test');
  perform pg_temp.egal((select nom || '|' || nom_court || '|' || coalesce(vend, '-') from public.fournisseurs where id = f), 'Fournisseur MARQA bis|MARQA|-', '13a-2 : nom et nom court écrits, « vend » non touché');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"siren": "123456782"}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'champ_non_modifiable', '13a-2 : un autre champ reste refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"email": "pas-une-adresse"}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'email_invalide', '13a-2 : e-mail contrôlé');
  perform public.modifier_fournisseur(f, '{"nom": "Fournisseur MARQA", "nom_court": null}'::jsonb, 'personne-a@exemple.test');
end $$;
reset role;
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'assistant:claude');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"essai": true}'::jsonb, 'personne-a@exemple.test')$q$, (select id from g110 where nom = 'four'))), 'essai_reserve', '13a-2 : « essai » reste réservé à l''écran');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-3, 13a-4, 13a-4 bis, 13a-5 : fournisseur réglé « services » (« Autre chose »)
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four'); s uuid := (select id from g110 where nom = 'suggere'); v_ref uuid;
begin
  perform pg_temp.vend(f, 'services');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'libre')), 'frais|regle|le fournisseur est réglé sur « Autre chose »', '13a-3 : un article libre devient « pas un article » par le réglage');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'perimee')), 'frais|regle|le fournisseur est réglé sur « Autre chose »', '13a-5 : proposition périmée chez « services » : la raison du réglage');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'choisi')), 'article|personne|', '13a-4 : le choix d''une personne gagne');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'livraison')), 'frais|regle|libellé de frais : « livraison »', '13a-5 (Q3) : une proposition valable passe avant le réglage');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'ia')), 'charge|ia|abonnement mensuel', '13a-5 (Q3) : une proposition de l''IA passe avant le réglage');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'rapproche')), 'article||', '13a-4 bis (Q4) : un article au rapprochement VALIDÉ garde l''étiquette');
  perform pg_temp.egal(pg_temp.nat(s), 'article||', '13a-4 bis (Q4) : un article en SUGGESTION de l''IA garde l''étiquette');
  -- Le rapprochement défait : l'article quitte la liste.
  perform public.dissocier_rapprochement((select id from g110 where nom = 'rapproche'), 'personne-a@exemple.test');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'rapproche')), 'frais|regle|le fournisseur est réglé sur « Autre chose »', '13a-4 bis : rapprochement défait : pas un article');
  perform public.refuser_suggestion(s, 'personne-a@exemple.test');
  perform pg_temp.egal(pg_temp.nat(s), 'frais|regle|le fournisseur est réglé sur « Autre chose »', '13a-4 bis : suggestion refusée : pas un article');
  -- On le range de nouveau dans un article interne : il revient.
  v_ref := public.creer_article_reference('Article interne 110', 'u', 'personne-a@exemple.test');
  perform public.valider_rapprochement((select id from g110 where nom = 'rapproche'), v_ref, 1, 'personne-a@exemple.test');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'rapproche')), 'article||', '13a-4 bis : rangé de nouveau : article');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-7 : articles_a_suggerer ne rend aucun article « pas un article » selon la vue
set role porte;
do $$
declare v_ids uuid[];
begin
  select array_agg(article_fournisseur_id) into v_ids from public.articles_a_suggerer();
  perform pg_temp.egal(coalesce(array_length(v_ids, 1), 0) > 0, true, '13a-7 : il reste des articles à regarder');
  perform pg_temp.egal((select count(*)::int from unnest(v_ids) i join public.v_articles_nature n on n.article_fournisseur_id = i where n.nature <> 'article'), 0, '13a-7 : aucun article « pas un article »');
  perform pg_temp.egal((select id from g110 where nom = 'libre') = any (v_ids), false, '13a-7 : l''article libre d''un fournisseur « services » n''y est plus');
  perform pg_temp.egal((select id from g110 where nom = 'choisi') = any (v_ids), true, '13a-7 : l''article choisi par une personne y reste');
  perform pg_temp.egal((select id from g110 where nom = 'suggere2') = any (v_ids), false, '13a-7 : un article en suggestion n''y est pas (comme avant)');
end $$;
reset role;

-- 13a-5 / 13a-6 : retour à « materiaux », puis « les_deux » : chaque article redevient ce que donnait 090, sauf la proposition périmée (article).
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four'); r record; v text;
begin
  foreach v in array array['materiaux', 'les_deux'] loop
    perform pg_temp.vend(f, v);
    for r in select g.nom, a.nature_choisie, a.nature_proposee, n.nature
               from g110 g join public.articles_fournisseur a on a.id = g.id join public.v_articles_nature n on n.article_fournisseur_id = a.id
              where g.nom not in ('four', 'perimee') loop
      perform pg_temp.egal(r.nature, coalesce(r.nature_choisie, r.nature_proposee, 'article'), '13a-6 (' || v || ') : ' || r.nom);
    end loop;
    perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'perimee')), 'article||', '13a-5 (' || v || ') : proposition périmée : article');
    perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'libre')), 'article||', '13a-6 (' || v || ') : article libre');
  end loop;
  perform pg_temp.vend(f, null);
end $$;
reset role;

-- 13a-7 (suite) : sans fournisseur « services », articles_a_suggerer rend les mêmes lignes, dans le même ordre, que le filtre de 090 écrit dans le test.
set role porte;
do $$
declare v_110 uuid[]; v_090 uuid[];
begin
  select array_agg(article_fournisseur_id order by ord) into v_110 from public.articles_a_suggerer() with ordinality as t(article_fournisseur_id, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, ord);
  select array_agg(x.article_fournisseur_id order by x.ord) into v_090
    from public.articles_a_suggerer() with ordinality as x(article_fournisseur_id, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, ord)
    join public.articles_fournisseur a on a.id = x.article_fournisseur_id
   where coalesce(a.nature_choisie, a.nature_proposee, 'article') = 'article';
  perform pg_temp.egal((select array_agg(i order by i) from unnest(v_110) i where i <> (select id from g110 where nom = 'perimee')),
                       (select array_agg(a.id order by a.id) from public.articles_fournisseur a
                         where coalesce(a.nature_choisie, a.nature_proposee, 'article') = 'article'
                           and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)),
                       '13a-7 : sans fournisseur « services », les mêmes articles libres que le filtre de 090');
  perform pg_temp.egal((select id from g110 where nom = 'perimee') = any (v_110), true, '13a-7 : la proposition périmée redevient un article à regarder (C5)');
  perform pg_temp.egal(v_110 is not null and array_length(v_110, 1) = array_length(v_090, 1) + 1, true, '13a-7 : seule la proposition périmée s''ajoute');
  perform pg_temp.egal((select array_agg(i order by o) from unnest(v_110) with ordinality u(i, o) where i <> (select id from g110 where nom = 'perimee')), v_090, '13a-7 : même ordre que 090 pour les autres');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-10 : v_fournisseurs_effet_vend, sur un fournisseur à part (jeu connu, 100 €)
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid; v_ref uuid; a uuid;
begin
  select e.entreprise_id into f from public.creer_agence_et_fournisseur(pg_temp.siren('7110003') || '00012', null, 'Fournisseur Effet', 'Agence Effet', 'Ville Effet', 'personne-a@exemple.test') e;
  insert into g110 values ('four_effet', f);
  perform pg_temp.article(f, 'Plaque 100 a');
  perform pg_temp.article(f, 'Plaque 100 b');
  a := pg_temp.article(f, 'Plaque 100 rangée');
  v_ref := public.creer_article_reference('Plaque interne 110', 'u', 'personne-a@exemple.test');
  perform public.valider_rapprochement(a, v_ref, 1, 'personne-a@exemple.test');
  a := pg_temp.article(f, 'Plaque 100 choisie');
  perform public.choisir_nature_article(a, 'article', 'personne-a@exemple.test');
  a := pg_temp.article(f, 'Port 100');
  perform public.proposer_nature_article(a, 'frais', 'regle', 'libellé de frais : « port »');
  select e.entreprise_id into f from public.creer_agence_et_fournisseur(pg_temp.siren('7110004') || '00012', null, 'Fournisseur Vide', 'Agence Vide', 'Ville Vide', 'personne-a@exemple.test') e;
  insert into g110 values ('four_vide', f);
end $$;
do $$
declare f uuid := (select id from g110 where nom = 'four_effet'); avant text; apres text;
begin
  perform pg_temp.vend(f, 'materiaux');
  avant := (select articles_listes || '|' || articles_ranges || '|' || articles_retires_par_reglage from public.v_fournisseurs_effet_vend where fournisseur_id = f);
  perform pg_temp.egal(avant, '2|1|0', '13a-10 : « Des articles » : 2 quitteraient la liste, 1 resterait (rangé), 0 retiré');
  perform pg_temp.vend(f, 'services');
  perform pg_temp.egal((select articles_listes || '|' || articles_ranges || '|' || articles_retires_par_reglage from public.v_fournisseurs_effet_vend where fournisseur_id = f), '0|1|2', '13a-10 : « Autre chose » : 2 retirés par le réglage, 1 resté');
  perform pg_temp.vend(f, 'materiaux');
  apres := (select articles_listes || '|' || articles_ranges || '|' || articles_retires_par_reglage from public.v_fournisseurs_effet_vend where fournisseur_id = f);
  perform pg_temp.egal(apres, avant, '13a-10 : ce qui a quitté la liste est ce qui revient');
  perform pg_temp.egal((select articles_listes || '|' || articles_ranges || '|' || articles_retires_par_reglage from public.v_fournisseurs_effet_vend where fournisseur_id = (select id from g110 where nom = 'four_vide')), '0|0|0', '13a-10 : une ligne par fournisseur, même à zéro');
  perform pg_temp.egal((select count(*)::int from public.v_fournisseurs_effet_vend), (select count(*)::int from public.fournisseurs), '13a-10 : une ligne par fournisseur visible');
end $$;
reset role;

-- ------------------------------------------------------------------ 13a-8 / D4 : la sécurité par ligne (deux espaces) ; aucun objet « security definer » ; aucun droit neuf pour les robots
select pg_temp.devant('espace-b', 'personne-b@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_articles_nature n where n.article_fournisseur_id in (select id from g110)), 0, '13a-8 (D4) : espace-b ne voit aucun article d''espace-a dans la vue');
  perform pg_temp.egal((select count(*)::int from public.v_fournisseurs_effet_vend v where v.fournisseur_id in (select id from g110)), 0, '13a-8 (D4) : espace-b ne voit aucun fournisseur d''espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_fournisseurs_effet_vend), 1, '13a-8 (D4) : espace-b voit son seul fournisseur');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": "services"}'::jsonb, 'personne-b@exemple.test')$q$, (select id from g110 where nom = 'four'))), 'fournisseur_introuvable', '13a-8 (D4) : un fournisseur d''un autre espace est introuvable');
end $$;
reset role;
do $$
declare r text;
begin
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in ('modifier_fournisseur', 'articles_a_suggerer')), 0, '13a-8 : aucune fonction security definer');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'nature_en_vigueur'), 0, '13a-8 (C1) : pas de fonction nature_en_vigueur');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'public'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_fournisseurs_effet_vend', 'select'), false, '13a-10 : ' || r || ' ne lit pas v_fournisseurs_effet_vend');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_articles_nature', 'select'), false, '13a-8 : ' || r || ' ne lit pas v_articles_nature');
    perform pg_temp.egal(has_function_privilege(r, 'public.articles_a_suggerer(integer, uuid)', 'execute'), false, '13a-8 : ' || r || ' n''exécute pas articles_a_suggerer');
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_fournisseurs_effet_vend', 'select') and has_table_privilege('porte', 'public.v_articles_nature', 'select'), true, '13a-8 : porte lit les deux vues');
  perform pg_temp.egal(has_function_privilege('porte', 'public.modifier_fournisseur(uuid, jsonb, text, uuid)', 'execute') and has_function_privilege('robot_reflets', 'public.modifier_fournisseur(uuid, jsonb, text, uuid)', 'execute'), true, '13a-8 : droits de modifier_fournisseur comme 062');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.modifier_fournisseur(uuid, jsonb, text, uuid)', 'execute'), false, '13a-8 : indicateurs n''exécute pas modifier_fournisseur');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('v_articles_nature', 'v_fournisseurs_effet_vend') and c.relnamespace = 'public'::regnamespace
                         and coalesce(array_to_string(c.reloptions, ','), '') like '%security_invoker=true%'), 2, '13a-8 : les deux vues en security_invoker');
  -- C7 : le mode d'emploi de « vend ».
  -- Lu dans l'espace modèle (sécurité par ligne forcée en « --comme-cloudsql ») ; l'espace courant est remis ensuite.
  perform set_config('app.espace_courant_110', current_setting('app.espace_id', true), false);
  perform set_config('app.espace_id', public.espace_modele(), false);
  perform pg_temp.egal((select modifiable || '|' || phrase_cadenas from public.mode_emploi_champs where objet = 'fournisseurs' and champ = 'vend' limit 1), 'oui|Seule une personne change ce réglage.', '13a (C7) : le mode d''emploi de « vend »');
  perform set_config('app.espace_id', current_setting('app.espace_courant_110'), false);
end $$;

-- ------------------------------------------------------------------ 13a-9 : mêmes colonnes et types ; retour arrière ; rejouable
do $$ begin
  perform set_config('app.colonnes_110', pg_temp.colonnes_vue(), false);
  perform pg_temp.egal(current_setting('app.colonnes_110'), 'article_fournisseur_id:uuid,nature:text,origine:text,raison:text,choisie_par_une_personne:boolean', '13a-9 : les 5 colonnes et leurs types');
  perform set_config('app.lignes_avant', (select count(*) from public.articles_fournisseur)::text || '|' || (select count(*) from public.fournisseurs)::text, false);
end $$;
\ir ../scripts/110-revenir.sql
\ir ../scripts/110-revenir.sql
do $$ begin
  perform pg_temp.egal(pg_temp.colonnes_vue(), current_setting('app.colonnes_110'), '13a-9 : retour arrière : mêmes colonnes et types');
  perform pg_temp.egal(to_regclass('public.v_fournisseurs_effet_vend'), null::regclass, '13a-9 : retour arrière : la vue de comptage est retirée');
  perform pg_temp.egal((select count(*)::text from public.articles_fournisseur) || '|' || (select count(*)::text from public.fournisseurs), current_setting('app.lignes_avant'), '13a-9 : retour arrière : aucune ligne effacée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_articles_nature', 'select'), true, '13a-9 : retour arrière : porte lit toujours la vue');
end $$;
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
declare f uuid := (select id from g110 where nom = 'four');
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_fournisseur(%L, '{"vend": "services"}'::jsonb, 'personne-a@exemple.test')$q$, f)), 'champ_non_modifiable', '13a-9 : retour arrière : « vend » redevient non modifiable (062)');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'perimee')), 'charge|regle|fournisseur de services seulement', '13a-9 : retour arrière : la vue de 090 (coalesce)');
end $$;
reset role;
\ir ../migrations/110_vend_fournisseur.sql
\ir ../migrations/110_vend_fournisseur.sql
do $$ begin
  perform pg_temp.egal(pg_temp.colonnes_vue(), current_setting('app.colonnes_110'), '13a-9 : rejouée deux fois : mêmes colonnes et types');
  perform pg_temp.egal(to_regclass('public.v_fournisseurs_effet_vend') is not null, true, '13a-9 : rejouée : la vue de comptage revient');
end $$;
select pg_temp.devant('espace-a', 'personne-a@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.vend((select id from g110 where nom = 'four'), 'services');
  perform pg_temp.egal(pg_temp.nat((select id from g110 where nom = 'perimee')), 'frais|regle|le fournisseur est réglé sur « Autre chose »', '13a-9 : rejouée : la règle de 110 revient');
end $$;
reset role;
