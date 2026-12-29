-- 106 : la VUE LÉGÈRE des négociations (migration 106, PERF1 · P3, 15/12/2026). Données INVENTÉES (espaces espace-a et espace-c ; e-mails @exemple.test ;
-- montants à partir de 100 €). Les factures sont datées PAR RAPPORT AU JOUR (table « jour ») : le test reste juste avec le temps.
-- Le cœur : v_negociations_etats rend EXACTEMENT les lignes de v_negociations sur ses douze colonnes (« except all » dans les deux sens = 0 ligne, même nombre, jamais à vide).
-- 106-1 : mêmes lignes sur un jeu de cas (espace-a), écrit par les VRAIES fonctions (decider_hausse, noter_contact_decision, noter_resultat_decision,
--         mettre_a_negocier_ligne) : ouverte, contactée, obtenue, refusée, obtenue puis remplacée, remplacée sans résultat, depuis une facture, article rapproché ou non.
-- 106-2 : mêmes lignes à volume (espace-c : 5 fournisseurs × 130 factures × 6 lignes, recette du test 41, plus au moins 40 décisions « à négocier »).
-- 106-3 : colonnes et types identiques à ceux de v_negociations.
-- 106-4 : la vue ne lit que trois tables (catalogue) ; son plan ne touche aucune facture ni ligne de facture (jeu à volume, rôle porte).
-- 106-5 : vitesse : moins de 100 ms ET au moins 5 fois plus rapide que v_negociations (jeu à volume, rôle porte, 2e exécution).
-- 106-6 : security_invoker, droits (SELECT seul pour porte, robot_reflets, indicateurs ; rien pour public, robot_courrier, robot_lecture), hors du registre,
--         chacun des trois rôles lit la vue dans son espace et voit les mêmes lignes.
-- 106-7 : isolement entre espaces ; sans espace posé, rien.
-- 106-8 : 106 rejouée ne change rien ; scripts/106-revenir.sql retire la vue et rien d'autre (rejouable) ; 106 rejouée : même texte, mêmes droits.
\ir aides.inc
select pg_temp.regler_periode(e, 12) from unnest(array['espace-a', 'espace-c']) e;
set lock_timeout = '20s';
set statement_timeout = '300s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p106 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p106 to public;

-- ------------------------------------------------------------------ Les aides (recopiées des tests 66 et 41)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture')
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
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'palette',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
create or replace function pg_temp.siret(p_siren text, p_debut text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || p_debut || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p106 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p106 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- achat(espace, fournisseur, numéro, date, lignes) : une facture écrite par le robot puis acceptée (agence et chantier), comme l'écran ; gardée sous « espace/numéro ».
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p106 where nom = p_espace || '/NOM_' || p_cle), (select txt from p106 where nom = p_espace || '/FO_' || p_cle), p_num, p_date, p_lignes);
  insert into p106 values (p_espace || '/' || p_num, f, null);
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(p_espace || '/AG_' || p_cle), chantier_id = pg_temp.id(p_espace || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p106 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p106 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                    current_setting('app.utilisateur')), null);
end $$;
-- deux(espace, fournisseur, référence, désignation) : 100 € à J-100 puis 110 € à J-20 (en hausse), quantité 10.
create or replace function pg_temp.deux(p_e text, p_cle text, p_ref text, p_des text) returns void language plpgsql as $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-1', v_j - 100, jsonb_build_array(pg_temp.ligne(p_ref, p_des, 10, 1000)));
  perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-2', v_j - 20, jsonb_build_array(pg_temp.ligne(p_ref, p_des, 10, 1100)));
  perform pg_temp.art(p_e, p_cle, p_ref);
end $$;
-- decider(article, décision) : decider_hausse avec le prix vu dans v_hausses_etat (comme l'écran) ; rend l'identifiant de la décision.
create or replace function pg_temp.decider_art(p_art uuid, p_decision text) returns uuid language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = p_art;
  return public.decider_hausse(p_art, p_decision, v_d, v_p, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.decider(p text, p_decision text) returns uuid language sql as $$ select pg_temp.decider_art(pg_temp.id(p), p_decision) $$;
create or replace function pg_temp.dec(p text) returns uuid language sql as $$
  select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id(p) and d.archive_le is null
$$;
-- Les douze colonnes comparées.
create or replace function pg_temp.c12() returns text language sql immutable as $$
  select 'decision_id, article_fournisseur_id, fournisseur_id, etat, depuis, decide_le, decision_archivee_le, terminee_sans_resultat, designation, reference_fournisseur, saisi_le, fin_le'
$$;
-- memes(quoi) : v_negociations_etats et v_negociations rendent les mêmes lignes sur les douze colonnes (except all dans les deux sens), pas à vide. Rend le nombre.
create or replace function pg_temp.memes(p_quoi text) returns bigint language plpgsql as $$
declare v_n bigint; v_m bigint; v_trop bigint; v_moins bigint;
begin
  select count(*) into v_n from public.v_negociations_etats;
  select count(*) into v_m from public.v_negociations;
  execute format('select count(*) from (select %s from public.v_negociations_etats except all select %s from public.v_negociations) x', pg_temp.c12(), pg_temp.c12()) into v_trop;
  execute format('select count(*) from (select %s from public.v_negociations except all select %s from public.v_negociations_etats) x', pg_temp.c12(), pg_temp.c12()) into v_moins;
  if v_trop <> 0 or v_moins <> 0 or v_n <> v_m then
    raise exception '% : résultat différent (% lignes, v_negociations %, en trop %, en moins %)', p_quoi, v_n, v_m, v_trop, v_moins;
  end if;
  if v_n = 0 then raise exception '% : 0 ligne, la preuve passerait à vide', p_quoi; end if;
  return v_n;
end $$;
-- noeuds(plan json) : tous les nœuds d'un plan « explain (format json) », sous-plans compris.
create or replace function pg_temp.noeuds(p_plan json) returns setof json language sql as $$
  with recursive n(x) as (select p_plan -> 0 -> 'Plan' union all select c from n cross join lateral json_array_elements(n.x -> 'Plans') c)
  select x from n
$$;
create or replace function pg_temp.plan(p_vue text) returns json language plpgsql as $$
declare v json;
begin
  execute format('explain (analyze, format json) select * from %s', p_vue) into v;
  return v;
end $$;
-- duree(vue) : durée d'une lecture complète, en millisecondes (la 2e exécution compte : la 1re chauffe le cache).
create or replace function pg_temp.duree(p_vue text) returns numeric language plpgsql as $$
declare t0 timestamptz; v numeric; i int; n bigint;
begin
  for i in 1..2 loop
    t0 := clock_timestamp();
    execute format('select count(*) from (select * from %s offset 0) x', p_vue) into n;
    v := extract(epoch from clock_timestamp() - t0) * 1000;
  end loop;
  return round(v, 1);
end $$;
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette du test 41, recopiée). ~50 articles par fournisseur (les petits numéros plus souvent),
-- 10 % de lignes sans référence, 5 % d'avoirs, 10 % de factures laissées à valider, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := 'achats-marqc@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQC', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74106' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc MARQC ' || s;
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
               'prix_unitaire_ht', 10, 'montant_ht', round((100 + random() * 400)::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l, case when random() < 0.05 then 'avoir' else 'facture' end);
    if random() < 0.9 then
      update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
    end if;
  end loop;
end $$;
-- forme(vue) : le texte, les droits et les options d'une vue (pour comparer avant / après un rejeu).
create or replace function pg_temp.forme(p_vue text) returns text language sql as $$
  select pg_get_viewdef(c.oid) || coalesce(c.relacl::text, '') || coalesce(c.reloptions::text, '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relname = p_vue
$$;
-- toutes_vues() : le texte, les droits et les options de TOUTES les vues de public sauf la vue légère (106-8 : le retour arrière ne touche qu'elle).
create or replace function pg_temp.toutes_vues() returns text language sql as $$
  select string_agg(c.relname || '=' || md5(pg_get_viewdef(c.oid) || coalesce(c.relacl::text, '') || coalesce(c.reloptions::text, '')), ',' order by c.relname)
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and c.relname <> 'v_negociations_etats'
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ 106-3 : colonnes et types identiques à v_negociations
do $$ begin
  perform pg_temp.egal(
    (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a
      where a.attrelid = 'public.v_negociations_etats'::regclass and a.attnum > 0 and not a.attisdropped),
    (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by array_position(string_to_array(replace(pg_temp.c12(), ' ', ''), ','), a.attname::text))
       from pg_attribute a
      where a.attrelid = 'public.v_negociations'::regclass and a.attnum > 0 and not a.attisdropped
        and a.attname::text = any (string_to_array(replace(pg_temp.c12(), ' ', ''), ','))),
    '106-3 : douze colonnes, mêmes noms et mêmes types que v_negociations');
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.v_negociations_etats'::regclass and a.attnum > 0 and not a.attisdropped), 12,
                       '106-3 : douze colonnes exactement');
end $$;

-- ------------------------------------------------------------------ 106-4 (a) : la vue ne dépend que de trois tables (catalogue)
do $$ begin
  perform pg_temp.egal(
    (select string_agg(distinct d.refobjid::regclass::text || ':' || c.relkind::text, ',' order by d.refobjid::regclass::text || ':' || c.relkind::text)
       from pg_rewrite w
       join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_class'::regclass and d.refobjid <> w.ev_class
       join pg_class c on c.oid = d.refobjid
      where w.ev_class = 'public.v_negociations_etats'::regclass),
    'articles_fournisseur:r,decisions_hausses:r,resultats_decisions:r',
    '106-4 a : la vue ne lit que les trois tables (aucune vue)');
end $$;

-- ------------------------------------------------------------------ 106-6 (début) : security_invoker, droits, registre
do $$
declare r text; d text; v text := '';
begin
  perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = 'v_negociations_etats'
                          and 'security_invoker=true' = any (reloptions)), 1, '106-6 : v_negociations_etats en security_invoker');
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() where nom_table = 'v_negociations_etats'), 0, '106-6 : hors du registre');
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege(r, 'public.v_negociations_etats', d) is distinct from (d = 'SELECT') then v := v || format(' %s/%s', r, d); end if;
    end loop;
  end loop;
  foreach r in array array['public', 'robot_courrier', 'robot_lecture'] loop
    foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege(r, 'public.v_negociations_etats', d) then v := v || format(' %s/%s', r, d); end if;
    end loop;
  end loop;
  if v <> '' then raise exception '106-6 : droits faux :%', v; end if;
end $$;

-- ------------------------------------------------------------------ 106-1 : le jeu de cas (espace-a), par les vraies fonctions
set role porte;
do $$
declare e text := 'espace-a'; c text; g uuid; f uuid; l uuid;
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur de test A', '7610611');
  perform pg_temp.four(e, 'B', 'Fournisseur de test B', '7610622');
  foreach c in array array['OUV', 'CONT', 'OBT', 'REF', 'OBT-REMPL', 'SANS-REMPL', 'RAPP', 'ACC-FACT', 'CONT-B', 'PAS-NEG'] loop
    perform pg_temp.deux(e, case when c = 'CONT-B' then 'B' else 'A' end, c, 'Article ' || c);
  end loop;
  -- RAPP : un article rapproché (groupe interne, coefficient 1) avant sa décision : la décision porte la référence.
  g := public.creer_article_reference('Groupe interne RAPP', 'palette', current_setting('app.utilisateur'));
  perform public.valider_rapprochement(pg_temp.id(e || '/RAPP'), g, 1, current_setting('app.utilisateur'));
  -- Négociation ouverte, contactée (deux fournisseurs), obtenue, refusée, rapprochée.
  foreach c in array array['OUV', 'CONT', 'OBT', 'REF', 'OBT-REMPL', 'SANS-REMPL', 'RAPP', 'CONT-B'] loop
    perform pg_temp.decider(e || '/' || c, 'a_negocier');
  end loop;
  perform public.noter_contact_decision(pg_temp.dec(e || '/CONT'), current_setting('app.utilisateur'));
  perform public.noter_contact_decision(pg_temp.dec(e || '/CONT-B'), current_setting('app.utilisateur'));
  perform public.noter_contact_decision(pg_temp.dec(e || '/OBT'), current_setting('app.utilisateur'));
  perform public.noter_resultat_decision(pg_temp.dec(e || '/OBT'), 'obtenu', 105, null, null, current_setting('app.utilisateur'));
  perform public.noter_resultat_decision(pg_temp.dec(e || '/REF'), 'refuse', null, null, null, current_setting('app.utilisateur'));
  perform public.noter_resultat_decision(pg_temp.dec(e || '/OBT-REMPL'), 'obtenu', 105, null, null, current_setting('app.utilisateur'));
  -- Remplacées par « Acceptée » (la décision « à négocier » est archivée) : l'une avec un résultat « obtenu », l'autre sans résultat.
  insert into p106 values (e || '/D_OBT-REMPL', pg_temp.dec(e || '/OBT-REMPL'), null), (e || '/D_SANS-REMPL', pg_temp.dec(e || '/SANS-REMPL'), null);
  perform pg_temp.decider(e || '/OBT-REMPL', 'acceptee');
  perform pg_temp.decider(e || '/SANS-REMPL', 'acceptee');
  -- ACC-FACT : prix accepté à 110 €, puis une facture à 120 € : « À négocier » depuis la ligne de la facture (mettre_a_negocier_ligne).
  perform pg_temp.decider(e || '/ACC-FACT', 'acceptee');
  f := pg_temp.achat(e, 'A', 'ACH-ACC-FACT-3', (select j from jour) - 2, jsonb_build_array(pg_temp.ligne('ACC-FACT', 'Article ACC-FACT', 10, 1200)));
  select x.ligne_id into l from public.v_lignes_prix_reference x where x.facture_id = f;
  if l is null then raise exception '106-1 : la ligne à 120 € de ACC-FACT devrait dépasser le prix de référence'; end if;
  perform public.mettre_a_negocier_ligne(l, 120, current_setting('app.utilisateur'));
  -- PAS-NEG : prix accepté, jamais négocié (ne doit apparaître dans aucune des deux vues).
  perform pg_temp.decider(e || '/PAS-NEG', 'acceptee');
end $$;
do $$
declare n bigint;
begin
  perform pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
  n := pg_temp.memes('106-1 : espace-a, jeu de cas');
  -- Le jeu couvre bien chaque état (sinon la preuve ne dirait rien de ce cas).
  perform pg_temp.egal((select string_agg(distinct etat, ',' order by etat) from public.v_negociations_etats), 'a_negocier,negociee,refusee,terminee',
                       '106-1 : les quatre états sont présents');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats where terminee_sans_resultat), 1, '106-1 : une remplacée sans résultat');
  perform pg_temp.egal((select etat from public.v_negociations_etats where decision_id = pg_temp.id('espace-a/D_OBT-REMPL')), 'terminee', '106-1 : obtenue puis remplacée = terminée');
  perform pg_temp.egal((select fin_le is not null from public.v_negociations_etats where decision_id = pg_temp.id('espace-a/D_OBT-REMPL')), true, '106-1 : terminée : fin_le posée');
  perform pg_temp.egal((select etat from public.v_negociations_etats where decision_id = pg_temp.dec('espace-a/OBT')), 'negociee', '106-1 : obtenue = négociée');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats where article_fournisseur_id = pg_temp.id('espace-a/ACC-FACT') and decision_archivee_le is null), 1,
                       '106-1 : la négociation ouverte depuis une facture');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats where article_fournisseur_id = pg_temp.id('espace-a/PAS-NEG')), 0, '106-1 : un prix accepté n''est pas une négociation');
  perform pg_temp.egal((select count(distinct fournisseur_id)::int from public.v_negociations_etats), 2, '106-1 : deux fournisseurs');
  raise notice '106-1 : % négociations, mêmes lignes dans les deux vues', n;
end $$;
reset role;

-- ------------------------------------------------------------------ 106-2 : à volume (espace-c, chargé par lots de 26 factures, « analyze » entre deux lots)
set role porte;
select pg_temp.entrer('espace-c', 'achats-marqc@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 5) s cross join generate_series(0, 4) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
-- Les décisions : « À négocier » sur 60 articles achetés sur la période ; puis, de façon répartie : contacts, résultats « obtenu » et « refuse »,
-- et des remplacements (« Acceptée » sur un article en hausse : la décision « à négocier » est archivée, avec ou sans résultat).
do $$
declare v_qui text := 'achats-marqc@exemple.test'; r record; i int := 0; v_d uuid;
begin
  -- Ordre FIXE (fournisseur, référence, désignation) : par identifiant (tiré au hasard), les 60 changeaient à chaque passage et « remplacée sans résultat » pouvait manquer.
  for r in select e.article_fournisseur_id as id, e.en_hausse from public.v_hausses_etat e
             join public.articles_fournisseur a on a.id = e.article_fournisseur_id join public.fournisseurs f on f.id = a.fournisseur_id
            order by f.nom, a.reference nulls last, a.designation limit 60 loop
    i := i + 1;
    v_d := pg_temp.decider_art(r.id, 'a_negocier');
    if i % 5 = 1 then perform public.noter_contact_decision(v_d, v_qui); end if;
    if i % 5 = 2 then perform public.noter_resultat_decision(v_d, 'obtenu', 100, null, null, v_qui); end if;
    if i % 5 = 3 then perform public.noter_resultat_decision(v_d, 'refuse', null, null, null, v_qui); end if;
    if r.en_hausse and i % 3 = 0 then perform pg_temp.decider_art(r.id, 'acceptee'); end if;
  end loop;
end $$;
reset role;
analyze;
set role porte;
select pg_temp.entrer('espace-c', 'achats-marqc@exemple.test');
do $$
declare n bigint;
begin
  perform pg_temp.egal((select count(*) >= 600 from public.factures), true, '106-2 départ : au moins 600 factures');
  perform pg_temp.egal((select count(*) >= 40 from public.v_negociations_etats), true, '106-2 départ : au moins 40 négociations');
  perform pg_temp.egal((select count(distinct etat)::int from public.v_negociations_etats), 4, '106-2 départ : les quatre états');
  perform pg_temp.egal((select count(*) > 0 from public.v_negociations_etats where terminee_sans_resultat), true, '106-2 départ : des remplacées sans résultat');
  n := pg_temp.memes('106-2 : espace-c, à volume');
  raise notice '106-2 : % négociations, mêmes lignes dans les deux vues', n;
end $$;

-- ------------------------------------------------------------------ 106-4 (b) : le plan ne touche aucune facture ni ligne de facture (rôle porte, jeu à volume)
do $$
declare v json := pg_temp.plan('public.v_negociations_etats');
begin
  perform pg_temp.egal((select string_agg(distinct x ->> 'Relation Name', ',') from pg_temp.noeuds(v) x
                         where x ->> 'Relation Name' like 'lignes_facture%' or x ->> 'Relation Name' like 'factures%'), null::text,
                       '106-4 b : aucune facture ni ligne de facture dans le plan');
  perform pg_temp.egal((select count(*) > 0 from pg_temp.noeuds(v) x where x ->> 'Relation Name' = 'decisions_hausses'), true, '106-4 b : le plan lit decisions_hausses');
end $$;

-- ------------------------------------------------------------------ 106-5 : vitesse (même jeu ; 2e exécution ; rôle porte)
do $$
declare d_n numeric; d_a numeric;
begin
  d_n := pg_temp.duree('public.v_negociations_etats');
  d_a := pg_temp.duree('public.v_negociations');
  raise notice '106-5 : v_negociations_etats en % ms (v_negociations : % ms)', d_n, d_a;
  if d_n >= 100 then raise exception '106-5 : v_negociations_etats trop lente : % ms (au moins 100 ms)', d_n; end if;
  if d_a < 5 * greatest(d_n, 0.1) then raise exception '106-5 : % ms contre % ms pour v_negociations (moins de 5 fois plus rapide)', d_n, d_a; end if;
end $$;
reset role;

-- ------------------------------------------------------------------ 106-7 : isolement entre espaces ; sans espace posé, rien
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
create temp table vu_a as select decision_id from public.v_negociations_etats;
grant select on vu_a to public;
select pg_temp.entrer('espace-c', 'achats-marqc@exemple.test');
create temp table vu_c as select decision_id from public.v_negociations_etats;
grant select on vu_c to public;
do $$ begin
  perform pg_temp.egal((select count(*)::int from vu_a a join vu_c c using (decision_id)), 0, '106-7 : aucune décision commune aux deux espaces');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats n join vu_a a using (decision_id)), 0, '106-7 : C ne voit aucune décision de A');
end $$;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats n join vu_c c using (decision_id)), 0, '106-7 : A ne voit aucune décision de C');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats), (select count(*)::int from vu_a), '106-7 : A voit les siennes');
end $$;
select pg_temp.entrer('', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_negociations_etats), 0, '106-7 : sans espace posé, rien');
end $$;
reset role;

-- ------------------------------------------------------------------ 106-6 (fin) : chacun des trois rôles lit la vue dans son espace, mêmes lignes
create temp table lus (role text, n bigint);
grant select, insert on lus to public;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
set role porte;
insert into lus select 'porte', count(*) from public.v_negociations_etats;
reset role;
set role robot_reflets;
insert into lus select 'robot_reflets', count(*) from public.v_negociations_etats;
reset role;
set role indicateurs;
insert into lus select 'indicateurs', count(*) from public.v_negociations_etats;
reset role;
do $$ begin
  perform pg_temp.egal((select count(*)::int from lus), 3, '106-6 : trois rôles');
  perform pg_temp.egal((select min(n) > 0 and min(n) = max(n) from lus), true, '106-6 : les trois rôles voient les mêmes lignes, pas à vide');
end $$;

-- ------------------------------------------------------------------ 106-8 : rejeu et retour arrière (compte propriétaire des vues, comme à l'installation)
select pg_temp.entrer('espace-a', 'migration');
create temp table avant as select pg_temp.forme('v_negociations_etats') as f, pg_temp.toutes_vues() as autres;
\ir ../migrations/106_vues_legeres.sql
\ir ../migrations/106_vues_legeres.sql
select pg_temp.egal(pg_temp.forme('v_negociations_etats'), (select f from avant), '106-8 : 106 rejouée : même texte, mêmes droits, mêmes options');
select pg_temp.egal(pg_temp.toutes_vues(), (select autres from avant), '106-8 : 106 rejouée : les autres vues ne changent pas');
\ir ../scripts/106-revenir.sql
select pg_temp.egal(to_regclass('public.v_negociations_etats') is null, true, '106-8 : 106-revenir retire la vue');
select pg_temp.egal(pg_temp.toutes_vues(), (select autres from avant), '106-8 : 106-revenir ne touche à aucune autre vue (texte et droits)');
\ir ../scripts/106-revenir.sql
select pg_temp.egal(to_regclass('public.v_negociations_etats') is null, true, '106-8 : 106-revenir rejoué : sans erreur, rien de plus');
\ir ../migrations/106_vues_legeres.sql
select pg_temp.egal(pg_temp.forme('v_negociations_etats'), (select f from avant), '106-8 : 106 rejouée après le retour arrière : même texte, mêmes droits');
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.memes('106-8 : après le retour arrière et le rejeu, espace-a');
reset role;
