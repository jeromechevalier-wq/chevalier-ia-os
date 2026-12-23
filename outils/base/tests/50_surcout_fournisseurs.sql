-- 50 : le surcoût sur un an PAR FOURNISSEUR et MOIS PAR MOIS, en deux montants (migration 049, idée 33, dessins validés par Jérôme le 01/12/2026).
-- Données INVENTÉES (espaces espace-a, espace-b, espace-v ; e-mails @exemple.test ; aucun prénom). Factures datées PAR RAPPORT AU JOUR (table « jour ») ; les
-- chiffres ronds des dessins sont vérifiés tels quels quand le jour du mois est entre 1 et 28 (9 mois pile), sinon par la formule (jamais faux le 29, 30 ou 31).
-- Le numéro 49 est laissé à la migration 048 (négociation) : tester.js lit les fichiers dans l'ordre des noms, un trou ne gêne pas.
-- SF-1  : structure des deux vues (colonnes, ordre, types), security_invoker, droits des 3 rôles en lecture seule, jamais public.
-- SF-2  : l'exemple des dessins (espace-a, groupe « Bloc béton 20 », 9 mois couverts) : Bleu 50 u. (il y a 9 mois), 60 u. (il y a 6 mois), 40 u. (il y a
--         1 mois) à 100 € → mois 500 € / 300 €, 600 € / 360 €, 400 € / 240 € ; fournisseur 1 500 / 2 000 / 900 / 1 200 ; Rouge 840 / 360 ; Vert (le moins
--         cher, plus un article sans groupe) : ligne présente, montants vides, nb_plus_chers 0.
-- SF-3  : identité avec la base de Prix et hausses : pour chaque fournisseur, surcout_an = Σ v_hausses_calcul_surcout.surcout_an de ses articles où
--         ecart_unitaire existe ; idem (b) avec ecart_unitaire_moyen ; au centime ; mêmes comptes d'articles plus chers.
-- SF-3b : Σ surcout_mois d'un fournisseur = son surcout_periode ; Σ surcout_mois_moyen = surcout_periode_moyen (exact).
-- SF-3c : un article avec (a) sans (b) (cas CS-2e du test 48) : compte dans nb_plus_chers, pas dans nb_plus_chers_moyen ; ses mois ont surcout_mois_moyen vide.
--         Et l'inverse ((b) sans (a)).
-- SF-4  : un fournisseur dont aucun article n'est rapproché : nb_articles_groupe 0 ; un article SEUL dans son groupe : nb_articles_groupe 1 mais
--         nb_articles_compares 0 (relecture Fable B-5) ; un fournisseur sans achat dans la période : pas de ligne.
-- SF-5  : isolement par espace ; sans espace : rien.
-- SF-6  : 049 rejouée : identique (vues, droits, les autres vues).
-- SF-7  : retours arrière : avec 049, 047-revenir refuse (« la migration 049 est installée »), tout intact ; 049-revenir retire les deux vues, 047 intacte ;
--         rejoué : rien ; 049 rejouée : tout revient (mêmes chiffres).
-- SF-8  : vitesse, sur le jeu à volume du test 45 (espace-v, avec des groupes) : chaque vue, sans filtre et filtrée sur un fournisseur, en moins de 3 s (délai de
--         la porte : 10 s) ; les millisecondes sont écrites (raise notice « SF-8 : … ms ») ; la CTE couverture calculée à part, aucun sous-plan exécuté plus
--         d'une fois.
\ir aides.inc
-- 051 (prix de référence, 02/12/2026) a refait v_hausses_etat et v_negociations : on repart de la base d'AVANT 051 (ce test prouve les migrations
-- d'avant ; le comportement avec 051 est prouvé par le test 52). 043-revenir, 044-revenir et 048-revenir refusent tant que 051 est là.
-- 052 (« À négocier », 03/12/2026) refait ces vues et fonctions à son tour : 052-revenir d'abord, pour repartir de la base de 051 (le comportement avec 052 est prouvé par le test 53).
-- 053 (note de suivi, 03/12/2026) a refait la garde de decisions_hausses : 053-revenir d'abord (052-revenir refuse tant que 053 est là).
-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord, pour repartir de la base d'avant 060.
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
-- 065 (règle d'état des négociations) a refait v_hausses_etat : 065-revenir d'abord.
\ir ../scripts/066-revenir.sql
\ir ../scripts/065-revenir.sql
\ir ../scripts/063-revenir.sql
\ir ../scripts/060-revenir.sql
\ir ../scripts/053-revenir.sql
\ir ../scripts/052-revenir.sql
\ir ../scripts/051-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '120s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(day from (now() at time zone 'Europe/Paris')::date)::int as dj;
-- dN = dans le mois d'il y a N mois, le jour min(jour, 28) → N mois + (jour − min(jour, 28)) jours (même méthode que les tests 47 et 48, sans age()).
create temp table dates as
  select make_date(extract(year from j - interval '9 months')::int, extract(month from j - interval '9 months')::int, least(dj, 28)) as d9,
         9 + (dj - least(dj, 28)) / 30.0 as m9,
         make_date(extract(year from j - interval '6 months')::int, extract(month from j - interval '6 months')::int, least(dj, 28)) as d6,
         make_date(extract(year from j - interval '1 months')::int, extract(month from j - interval '1 months')::int, least(dj, 28)) as d1
    from jour;
create temp table p50 (nom text primary key, id uuid, txt text);
grant select on jour, dates to public;
grant select, insert, update on p50 to public;

-- ------------------------------------------------------------------ L'état de départ (049 installée), pour SF-1, SF-6 et SF-7
create temp table def_depart as
  select pg_get_viewdef('public.v_hausses_surcout_mois'::regclass) as mois,
         pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass) as fournisseurs,
         pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) as lignes,
         pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) as calcul,
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where oid in ('public.v_hausses_surcout_mois'::regclass, 'public.v_hausses_surcout_fournisseurs'::regclass)) as droits,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_hausses_surcout_mois', 'v_hausses_surcout_fournisseurs')) as autres_vues;
grant select on def_depart to public;

-- ------------------------------------------------------------------ Les aides (recopiées du test 48)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, 'facture', jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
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
create or replace function pg_temp.accepter(p_f uuid, p_ag uuid, p_ch uuid, p_qui text) returns void language sql as $$
  update public.factures set statut = 'acceptee', etablissement_id = p_ag, chantier_id = p_ch, decide_par = p_qui, decide_par_id = gen_random_uuid() where id = p_f
$$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p50 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p50 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p50 where nom = p_espace || '/NOM_' || p_cle), (select txt from p50 where nom = p_espace || '/FO_' || p_cle), p_num, p_date, p_lignes);
  perform pg_temp.accepter(f, pg_temp.id(p_espace || '/AG_' || p_cle), pg_temp.id(p_espace || '/CH'), current_setting('app.utilisateur'));
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p50 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p50 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- f(espace, clé du fournisseur, colonne) : un chiffre de v_hausses_surcout_fournisseurs ; ft(…) : un texte ; en jsonb (aucune fonction ne rend le type de la vue).
create or replace function pg_temp.f(p_espace text, p_cle text, p_col text) returns numeric language sql as $$
  select (to_jsonb(s) ->> p_col)::numeric from public.v_hausses_surcout_fournisseurs s where s.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle)
$$;
create or replace function pg_temp.ft(p_espace text, p_cle text, p_col text) returns text language sql as $$
  select to_jsonb(s) ->> p_col from public.v_hausses_surcout_fournisseurs s where s.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle)
$$;
-- mois_de(espace, référence) : « AAAA-MM-JJ:nb:quantité unité:surcoût:surcoût moyen » de chaque mois de l'article, dans l'ordre des mois.
create or replace function pg_temp.mois_de(p_espace text, p_ref text) returns text language sql as $$
  select string_agg(m.mois || ':' || m.nb_achats || ':' || m.quantite || ' ' || m.unite || ':' || coalesce(m.surcout_mois::text, '-') || ':' || coalesce(m.surcout_mois_moyen::text, '-'),
                    ' | ' order by m.mois)
    from public.v_hausses_surcout_mois m where m.article_fournisseur_id = pg_temp.id(p_espace || '/' || p_ref)
$$;
-- controles(quoi) : SF-3 et SF-3b dans l'espace courant (toutes les lignes, lues une fois).
create or replace function pg_temp.controles(p_quoi text) returns void language plpgsql as $$
declare v_n int;
begin
  -- SF-3 : les sommes de la base (v_hausses_calcul_surcout), avec la même règle que montantsSurcout, au centime ; les comptes ; aucun fournisseur en plus ni en moins.
  select count(*)::int into v_n
    from public.v_hausses_surcout_fournisseurs f
    full join (select s.fournisseur_id,
                      count(*) filter (where s.ecart_unitaire is not null) as nb_a, count(*) filter (where s.ecart_unitaire_moyen is not null) as nb_b,
                      sum(s.surcout_an) filter (where s.ecart_unitaire is not null) as an_a, sum(s.surcout_an_moyen) filter (where s.ecart_unitaire_moyen is not null) as an_b,
                      sum(s.surcout_periode) filter (where s.ecart_unitaire is not null) as per_a, sum(s.surcout_periode_moyen) filter (where s.ecart_unitaire_moyen is not null) as per_b
                 from public.v_hausses_calcul_surcout s group by s.fournisseur_id) s using (fournisseur_id)
   where f.fournisseur_id is null
      or f.surcout_an is distinct from s.an_a or f.surcout_an_moyen is distinct from s.an_b
      or f.surcout_periode is distinct from s.per_a or f.surcout_periode_moyen is distinct from s.per_b
      or f.nb_plus_chers <> coalesce(s.nb_a, 0) or f.nb_plus_chers_moyen <> coalesce(s.nb_b, 0);
  perform pg_temp.egal(v_n, 0, 'SF-3 ' || p_quoi || ' : par fournisseur, les sommes et les comptes de v_hausses_calcul_surcout, au centime');
  -- SF-3 : chaque fournisseur de la vue a au moins un article acheté sur la période (v_hausses_cartes), et chacun de ces fournisseurs est dans la vue.
  perform pg_temp.egal((select count(*)::int from (select distinct af.fournisseur_id from public.v_hausses_cartes c join public.articles_fournisseur af on af.id = c.article_fournisseur_id) x
                         full join public.v_hausses_surcout_fournisseurs f using (fournisseur_id) where x.fournisseur_id is null or f.fournisseur_id is null), 0,
                       'SF-3 ' || p_quoi || ' : une ligne par fournisseur qui a un article acheté sur la période');
  -- SF-3b : les mois retombent exactement sur les totaux de la période.
  select count(*)::int into v_n
    from public.v_hausses_surcout_fournisseurs f
    left join (select m.fournisseur_id, sum(m.surcout_mois) as a, sum(m.surcout_mois_moyen) as b, count(*) as n from public.v_hausses_surcout_mois m group by m.fournisseur_id) m
      using (fournisseur_id)
   where f.surcout_periode is distinct from m.a or f.surcout_periode_moyen is distinct from m.b;
  perform pg_temp.egal(v_n, 0, 'SF-3b ' || p_quoi || ' : Σ surcout_mois = surcout_periode et Σ surcout_mois_moyen = surcout_periode_moyen');
  perform pg_temp.egal((select coalesce(sum(nb_achats), 0)::int from public.v_hausses_surcout_mois), (select count(*)::int from public.v_hausses_surcout_lignes),
                       'SF-3b ' || p_quoi || ' : chaque achat de 047 dans un mois et un seul');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_mois where mois <> date_trunc('month', mois::timestamp)::date), 0, 'SF-3b ' || p_quoi || ' : mois = le 1er du mois');
  raise notice 'contrôles % : % fournisseur(s)', p_quoi, (select count(*) from public.v_hausses_surcout_fournisseurs);
end $$;
create or replace function pg_temp.duree(p_sql text) returns numeric language plpgsql as $$
declare t0 timestamptz; v numeric; i int; n bigint;
begin
  for i in 1..2 loop
    t0 := clock_timestamp();
    execute format('select count(*) from (%s offset 0) x', p_sql) into n;
    v := extract(epoch from clock_timestamp() - t0) * 1000;
  end loop;
  return round(v, 1);
end $$;
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette des tests 41, 45 et 48) : ~50 articles par fournisseur, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur'); v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQV', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('75000' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc MARQV ' || s;
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
  else
    select e.id into v_ag from public.etablissements_fournisseur e where e.fournisseur_id = v_four limit 1;
  end if;
  for n in p_de..p_a loop
    v_l := '[]'::jsonb;
    for k in 1..6 loop
      a := 1 + floor(power(random(), 2) * 50)::int;
      v_l := v_l || jsonb_build_object('reference_fournisseur', 'REF-' || s || '-' || a,
               'designation', 'Produit ' || s || ' numero ' || a, 'quantite', 1 + floor(random() * 9), 'unite', 'sac',
               'prix_unitaire_ht', 10, 'montant_ht', round((5 + random() * 400)::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l);
    update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
  end loop;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ SF-1 : structure et droits
do $$
declare v_vue text;
begin
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_surcout_mois'::regclass and attnum > 0),
    'fournisseur_id:uuid,fournisseur:text,article_fournisseur_id:uuid,article_reference_id:uuid,mois:date,nb_achats:integer,quantite:numeric,unite:text,'
    || 'ecart_unitaire:numeric,ecart_unitaire_moyen:numeric,surcout_mois:numeric,surcout_mois_moyen:numeric,periode_mois:integer,mois_couverts:numeric',
    'SF-1 : colonnes de v_hausses_surcout_mois');
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_surcout_fournisseurs'::regclass and attnum > 0),
    'fournisseur_id:uuid,fournisseur:text,nb_articles:integer,nb_articles_groupe:integer,nb_articles_compares:integer,nb_plus_chers:integer,nb_plus_chers_moyen:integer,'
    || 'surcout_periode:numeric,surcout_an:numeric,surcout_periode_moyen:numeric,surcout_an_moyen:numeric,periode_mois:integer,mois_couverts:numeric',
    'SF-1 : colonnes de v_hausses_surcout_fournisseurs');
  foreach v_vue in array array['v_hausses_surcout_mois', 'v_hausses_surcout_fournisseurs'] loop
    perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = v_vue and 'security_invoker=true' = any (reloptions)), 1,
                         'SF-1 : ' || v_vue || ' en security_invoker');
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || v_vue, 'SELECT') and has_table_privilege('robot_reflets', 'public.' || v_vue, 'SELECT')
                         and has_table_privilege('indicateurs', 'public.' || v_vue, 'SELECT'), true, 'SF-1 : ' || v_vue || ', les trois rôles lisent');
    perform pg_temp.egal(has_table_privilege('public', 'public.' || v_vue, 'SELECT') or has_table_privilege('porte', 'public.' || v_vue, 'INSERT')
                         or has_table_privilege('porte', 'public.' || v_vue, 'UPDATE') or has_table_privilege('porte', 'public.' || v_vue, 'DELETE')
                         or has_table_privilege('robot_reflets', 'public.' || v_vue, 'INSERT') or has_table_privilege('indicateurs', 'public.' || v_vue, 'INSERT'), false,
                         'SF-1 : ' || v_vue || ', ni public, ni écriture');
  end loop;
  -- Les gardes écrites dans les vues : « Fournisseur sans nom » (un nom vide est refusé par la table), les cartes lues une fois (materialized), colonnes nommées.
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass) ~ 'Fournisseur sans nom', true, 'SF-1 : la garde « Fournisseur sans nom »');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass) ~* 'as materialized', true, 'SF-1 : les cartes lues une fois (materialized)');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_mois'::regclass) ~ 'v_hausses_surcout_lignes'
                       and pg_get_viewdef('public.v_hausses_surcout_mois'::regclass) !~ 'v_hausses_cartes|v_td_prix_lignes|factures', true,
                       'SF-1 : v_hausses_surcout_mois ne lit que v_hausses_surcout_lignes');
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte)
set role porte;
-- espace-a : l'exemple des dessins (SF-2).
do $$
declare v_j date := (select j from jour); d dates; e text := 'espace-a'; q text := 'qui-marqa@exemple.test'; g uuid; r text;
begin
  select * into d from dates;
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'VERT', 'Fournisseur Vert', '7500011');
  perform pg_temp.four(e, 'BLEU', 'Fournisseur Bleu', '7500012');
  perform pg_temp.four(e, 'ROUGE', 'Fournisseur Rouge', '7500013');
  -- Groupe « Bloc béton 20 » (m², coefficient 1) : Vert 80 u. à 95 € (le plus ancien achat de l'espace : 9 mois) puis 20 u. à 90 € (dernier achat) ;
  -- Bleu 50 u. (il y a 9 mois), 60 u. (il y a 6 mois), 40 u. (il y a 1 mois) à 100 € ; Rouge 90 u. à 97 €. N (sans groupe) avec le premier achat de Vert.
  perform pg_temp.achat(e, 'VERT', 'V-1', d.d9, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 80, 7600), pg_temp.ligne('REF-N', 'Produit N', 1, 100)));
  perform pg_temp.achat(e, 'VERT', 'V-2', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 20, 1800)));
  perform pg_temp.achat(e, 'BLEU', 'B-1', d.d9, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 50, 5000)));
  perform pg_temp.achat(e, 'BLEU', 'B-2', d.d6, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 60, 6000)));
  perform pg_temp.achat(e, 'BLEU', 'B-3', d.d1, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 40, 4000)));
  perform pg_temp.achat(e, 'ROUGE', 'R-1', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-ROUGE', 'Bloc béton 20 Rouge', 90, 8730)));
  foreach r in array array['VERT:REF-VERT', 'VERT:REF-N', 'BLEU:REF-BLEU', 'ROUGE:REF-ROUGE'] loop
    perform pg_temp.art(e, split_part(r, ':', 1), split_part(r, ':', 2));
  end loop;
  g := public.creer_article_reference('Bloc béton 20', 'm2', q);
  insert into p50 values (e || '/G', g, null);
  foreach r in array array['REF-VERT', 'REF-BLEU', 'REF-ROUGE'] loop perform public.valider_rapprochement(pg_temp.id(e || '/' || r), g, 1, q); end loop;
end $$;
-- espace-b : SF-3c (le moins cher change entre (a) et (b), recette CS-2e du test 48) et SF-4 (sans groupe, seul dans son groupe, sans achat dans la période).
do $$
declare v_j date := (select j from jour); e text := 'espace-b'; q text := 'qui-marqb@exemple.test'; g uuid; r text;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'X', 'Fournisseur Xeres', '7500021');
  perform pg_temp.four(e, 'Y', 'Fournisseur Ypres', '7500022');
  perform pg_temp.four(e, 'Z', 'Fournisseur Zinc', '7500023');
  perform pg_temp.four(e, 'W', 'Fournisseur Wagon', '7500024');
  perform pg_temp.four(e, 'S', 'Fournisseur Solo', '7500025');
  perform pg_temp.four(e, 'O', 'Fournisseur Ancien', '7500026');
  -- D (X) 10 à 120 € puis 10 à 80 € (dernier prix le plus bas, moyenne 100 €) ; E (Y) 10 à 90 € puis 10 à 94 € (moyenne la plus basse, 92 €) ; F (Z) 10 à 100 €.
  perform pg_temp.achat(e, 'X', 'X-D1', v_j - 150, jsonb_build_array(pg_temp.ligne('REF-D', 'Produit D', 10, 1200)));
  perform pg_temp.achat(e, 'X', 'X-D2', v_j - 15, jsonb_build_array(pg_temp.ligne('REF-D', 'Produit D', 10, 800)));
  perform pg_temp.achat(e, 'Y', 'Y-E1', v_j - 150, jsonb_build_array(pg_temp.ligne('REF-E', 'Produit E', 10, 900)));
  perform pg_temp.achat(e, 'Y', 'Y-E2', v_j - 15, jsonb_build_array(pg_temp.ligne('REF-E', 'Produit E', 10, 940)));
  perform pg_temp.achat(e, 'Z', 'Z-F1', v_j - 60, jsonb_build_array(pg_temp.ligne('REF-F', 'Produit F', 10, 1000)));
  -- W : un article jamais rapproché ; S : un article rapproché SEUL dans son groupe ; O : acheté il y a 30 mois (hors de la période de 24 mois).
  perform pg_temp.achat(e, 'W', 'W-1', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-W', 'Produit W', 5, 500)));
  perform pg_temp.achat(e, 'S', 'S-1', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-S', 'Produit S', 5, 500)));
  perform pg_temp.achat(e, 'O', 'O-1', (v_j - interval '30 months')::date, jsonb_build_array(pg_temp.ligne('REF-O', 'Produit O', 1, 100)));
  foreach r in array array['X:REF-D', 'Y:REF-E', 'Z:REF-F', 'W:REF-W', 'S:REF-S', 'O:REF-O'] loop
    perform pg_temp.art(e, split_part(r, ':', 1), split_part(r, ':', 2));
  end loop;
  g := public.creer_article_reference('Groupe D E F', 'u', q);
  foreach r in array array['REF-D', 'REF-E', 'REF-F'] loop perform public.valider_rapprochement(pg_temp.id(e || '/' || r), g, 1, q); end loop;
  g := public.creer_article_reference('Groupe seul', 'u', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-S'), g, 1, q);
end $$;

-- ------------------------------------------------------------------ SF-2 : l'exemple des dessins (espace-a)
select pg_temp.entrer('espace-a', 'qui-marqa@exemple.test');
do $$
declare e text := 'espace-a'; d dates; m numeric; exact boolean := (select dj from jour) <= 28; mm numeric;
begin
  select * into d from dates;
  m := d.m9;
  mm := round(m, 2);
  -- Les mois de Bleu : un par achat, 500 € / 300 €, 600 € / 360 €, 400 € / 240 €.
  perform pg_temp.egal(pg_temp.mois_de(e, 'REF-BLEU'),
    date_trunc('month', d.d9::timestamp)::date || ':1:50.000000 m2:500.00:300.00 | ' || date_trunc('month', d.d6::timestamp)::date || ':1:60.000000 m2:600.00:360.00 | '
    || date_trunc('month', d.d1::timestamp)::date || ':1:40.000000 m2:400.00:240.00', 'SF-2 : Bleu mois par mois (500/300, 600/360, 400/240)');
  perform pg_temp.egal(pg_temp.mois_de(e, 'REF-ROUGE'), date_trunc('month', ((select j from jour) - 30)::timestamp)::date || ':1:90.000000 m2:630.00:270.00', 'SF-2 : Rouge, un mois');
  perform pg_temp.egal(pg_temp.mois_de(e, 'REF-VERT') is null and pg_temp.mois_de(e, 'REF-N') is null, true, 'SF-2 : Vert (le moins cher) et N (sans groupe) : aucun mois');
  perform pg_temp.egal((select bool_and(m2.fournisseur = 'Fournisseur Bleu' and m2.fournisseur_id = pg_temp.id(e || '/FO_BLEU') and m2.ecart_unitaire = 10 and m2.ecart_unitaire_moyen = 6
                                        and m2.periode_mois = 24 and m2.mois_couverts = mm and m2.article_reference_id = pg_temp.id(e || '/G'))
                          from public.v_hausses_surcout_mois m2 where m2.article_fournisseur_id = pg_temp.id(e || '/REF-BLEU')), true, 'SF-2 : Bleu, les chiffres par article sur chaque mois');
  -- Bleu : 1 500 / 2 000 / 900 / 1 200.
  perform pg_temp.egal(array[pg_temp.f(e, 'BLEU', 'nb_articles'), pg_temp.f(e, 'BLEU', 'nb_articles_groupe'), pg_temp.f(e, 'BLEU', 'nb_articles_compares'),
                             pg_temp.f(e, 'BLEU', 'nb_plus_chers'), pg_temp.f(e, 'BLEU', 'nb_plus_chers_moyen'), pg_temp.f(e, 'BLEU', 'surcout_periode'),
                             pg_temp.f(e, 'BLEU', 'surcout_periode_moyen'), pg_temp.f(e, 'BLEU', 'periode_mois'), pg_temp.f(e, 'BLEU', 'mois_couverts')],
                       array[1, 1, 1, 1, 1, 1500, 900, 24, mm]::numeric[], 'SF-2 : Bleu, comptes, 1 500 € et 900 € sur la période');
  perform pg_temp.egal(array[pg_temp.f(e, 'BLEU', 'surcout_an'), pg_temp.f(e, 'BLEU', 'surcout_an_moyen')], array[round(150 * 10 * 12 / m, 2), round(900 * 12 / mm, 2)]::numeric[],
                       'SF-2 : Bleu sur un an');
  perform pg_temp.egal(pg_temp.ft(e, 'BLEU', 'fournisseur'), 'Fournisseur Bleu', 'SF-2 : le nom du fournisseur');
  -- Rouge : 840 / 360.
  perform pg_temp.egal(array[pg_temp.f(e, 'ROUGE', 'surcout_periode'), pg_temp.f(e, 'ROUGE', 'surcout_an'), pg_temp.f(e, 'ROUGE', 'surcout_periode_moyen'), pg_temp.f(e, 'ROUGE', 'surcout_an_moyen')],
                       array[630, round(90 * 7 * 12 / m, 2), 270, round(270 * 12 / mm, 2)]::numeric[], 'SF-2 : Rouge');
  -- Vert : présent, 2 articles dont 1 rapproché (et comparé), rien de plus cher, montants vides.
  perform pg_temp.egal(array[pg_temp.f(e, 'VERT', 'nb_articles'), pg_temp.f(e, 'VERT', 'nb_articles_groupe'), pg_temp.f(e, 'VERT', 'nb_articles_compares'),
                             pg_temp.f(e, 'VERT', 'nb_plus_chers'), pg_temp.f(e, 'VERT', 'nb_plus_chers_moyen'), pg_temp.f(e, 'VERT', 'periode_mois')],
                       array[2, 1, 1, 0, 0, 24]::numeric[], 'SF-2 : Vert, ligne présente, 2 articles dont 1 rapproché, 0 plus cher');
  perform pg_temp.egal(array[pg_temp.f(e, 'VERT', 'surcout_periode'), pg_temp.f(e, 'VERT', 'surcout_an'), pg_temp.f(e, 'VERT', 'surcout_periode_moyen'),
                             pg_temp.f(e, 'VERT', 'surcout_an_moyen'), pg_temp.f(e, 'VERT', 'mois_couverts')], array[null, null, null, null, null]::numeric[], 'SF-2 : Vert, montants vides');
  if exact then
    perform pg_temp.egal(array[pg_temp.f(e, 'BLEU', 'surcout_an'), pg_temp.f(e, 'BLEU', 'surcout_an_moyen'), pg_temp.f(e, 'ROUGE', 'surcout_an'), pg_temp.f(e, 'ROUGE', 'surcout_an_moyen'),
                               pg_temp.f(e, 'BLEU', 'mois_couverts')], array[2000, 1200, 840, 360, 9]::numeric[], 'SF-2 : 2 000 €, 1 200 €, 840 €, 360 € et 9 mois (les dessins)');
  end if;
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs), 3, 'SF-2 : trois fournisseurs');
  perform pg_temp.controles('espace-a');
end $$;

-- ------------------------------------------------------------------ SF-3c et SF-4 : espace-b (24 mois couverts : l'achat de O est plus ancien que la période)
select pg_temp.entrer('espace-b', 'qui-marqb@exemple.test');
do $$
declare e text := 'espace-b'; v_j date := (select j from jour);
begin
  -- SF-3c : Y (E) a (a) sans (b) : 14 € × 20 = 280 € → × 12 ÷ 24 = 140 € ; X (D) a (b) sans (a) : 8 € × 20 = 160 € → 80 € ; Z (F) les deux : 200 € → 100 €, 80 € → 40 €.
  perform pg_temp.egal(array[pg_temp.f(e, 'Y', 'nb_plus_chers'), pg_temp.f(e, 'Y', 'nb_plus_chers_moyen'), pg_temp.f(e, 'Y', 'surcout_periode'), pg_temp.f(e, 'Y', 'surcout_an'),
                             pg_temp.f(e, 'Y', 'surcout_periode_moyen'), pg_temp.f(e, 'Y', 'surcout_an_moyen'), pg_temp.f(e, 'Y', 'mois_couverts')],
                       array[1, 0, 280, 140, null, null, 24]::numeric[], 'SF-3c : Y, (a) sans (b)');
  perform pg_temp.egal(pg_temp.mois_de(e, 'REF-E'),
    date_trunc('month', (v_j - 150)::timestamp)::date || ':1:10.000000 u:140.00:- | ' || date_trunc('month', (v_j - 15)::timestamp)::date || ':1:10.000000 u:140.00:-',
    'SF-3c : les mois de E ont surcout_mois_moyen vide');
  perform pg_temp.egal(array[pg_temp.f(e, 'X', 'nb_plus_chers'), pg_temp.f(e, 'X', 'nb_plus_chers_moyen'), pg_temp.f(e, 'X', 'surcout_periode'), pg_temp.f(e, 'X', 'surcout_an'),
                             pg_temp.f(e, 'X', 'surcout_periode_moyen'), pg_temp.f(e, 'X', 'surcout_an_moyen')],
                       array[0, 1, null, null, 160, 80]::numeric[], 'SF-3c : X, (b) sans (a)');
  perform pg_temp.egal(pg_temp.mois_de(e, 'REF-D'),
    date_trunc('month', (v_j - 150)::timestamp)::date || ':1:10.000000 u:-:80.00 | ' || date_trunc('month', (v_j - 15)::timestamp)::date || ':1:10.000000 u:-:80.00',
    'SF-3c : les mois de D ont surcout_mois vide');
  perform pg_temp.egal(array[pg_temp.f(e, 'Z', 'nb_plus_chers'), pg_temp.f(e, 'Z', 'nb_plus_chers_moyen'), pg_temp.f(e, 'Z', 'surcout_an'), pg_temp.f(e, 'Z', 'surcout_an_moyen')],
                       array[1, 1, 100, 40]::numeric[], 'SF-3c : Z, les deux');
  -- SF-4 : W sans groupe (rien à comparer), S seul dans son groupe (rapproché mais comparé à rien), O sans achat dans la période (pas de ligne).
  perform pg_temp.egal(array[pg_temp.f(e, 'W', 'nb_articles'), pg_temp.f(e, 'W', 'nb_articles_groupe'), pg_temp.f(e, 'W', 'nb_articles_compares'), pg_temp.f(e, 'W', 'nb_plus_chers'),
                             pg_temp.f(e, 'W', 'surcout_an'), pg_temp.f(e, 'W', 'surcout_an_moyen')], array[1, 0, 0, 0, null, null]::numeric[], 'SF-4 : W, aucun article rapproché');
  perform pg_temp.egal(array[pg_temp.f(e, 'S', 'nb_articles'), pg_temp.f(e, 'S', 'nb_articles_groupe'), pg_temp.f(e, 'S', 'nb_articles_compares'), pg_temp.f(e, 'S', 'nb_plus_chers'),
                             pg_temp.f(e, 'S', 'surcout_an')], array[1, 1, 0, 0, null]::numeric[], 'SF-4 : S, seul dans son groupe : rapproché mais comparé à rien');
  perform pg_temp.egal(array[pg_temp.f(e, 'X', 'nb_articles_compares'), pg_temp.f(e, 'Y', 'nb_articles_compares'), pg_temp.f(e, 'Z', 'nb_articles_compares')], array[1, 1, 1]::numeric[],
                       'SF-4 : X, Y, Z comparés (groupe de 3)');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs where fournisseur_id = pg_temp.id(e || '/FO_O')), 0, 'SF-4 : O, sans achat dans la période : pas de ligne');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where id = pg_temp.id(e || '/FO_O')), 1, 'SF-4 : O existe bien');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_mois where article_fournisseur_id in (pg_temp.id(e || '/REF-W'), pg_temp.id(e || '/REF-S'), pg_temp.id(e || '/REF-O'))), 0,
                       'SF-4 : W, S et O : aucun mois');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs), 5, 'SF-4 : cinq fournisseurs (X, Y, Z, W, S)');
  perform pg_temp.controles('espace-b');
end $$;

-- ------------------------------------------------------------------ SF-5 : isolement par espace
do $$ begin
  perform pg_temp.entrer('espace-a', 'qui-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs where fournisseur_id not in (select id from p50 where nom like 'espace-a/FO_%')), 0,
                       'SF-5 : espace-a ne voit que ses fournisseurs');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_mois where fournisseur_id not in (select id from p50 where nom like 'espace-a/FO_%')), 0,
                       'SF-5 : espace-a ne voit que ses mois');
  perform pg_temp.entrer('espace-b', 'qui-marqb@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs where fournisseur_id not in (select id from p50 where nom like 'espace-b/FO_%')), 0,
                       'SF-5 : espace-b ne voit que ses fournisseurs');
  perform pg_temp.entrer('', 'qui-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_fournisseurs) + (select count(*)::int from public.v_hausses_surcout_mois), 0, 'SF-5 : sans espace, rien');
end $$;
reset role;

-- Les chiffres de l'espace-a, à comparer après le retour arrière (SF-7).
create temp table chiffres_avant as select null::jsonb as fournisseurs, null::jsonb as mois;
grant select, insert, update on chiffres_avant to public;
set role porte;
select pg_temp.entrer('espace-a', 'qui-marqa@exemple.test');
update chiffres_avant set fournisseurs = (select jsonb_agg(to_jsonb(s) order by s.fournisseur_id) from public.v_hausses_surcout_fournisseurs s),
                          mois = (select jsonb_agg(to_jsonb(m) order by m.article_fournisseur_id, m.mois) from public.v_hausses_surcout_mois m);
reset role;

-- ------------------------------------------------------------------ SF-6 : 049 rejouée
\ir ../migrations/049_surcout_fournisseurs.sql
\ir ../migrations/049_surcout_fournisseurs.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_mois'::regclass), (select mois from def_depart), 'SF-6 : 049 rejouée, même vue des mois');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass), (select fournisseurs from def_depart), 'SF-6 : 049 rejouée, même vue des fournisseurs');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where oid in ('public.v_hausses_surcout_mois'::regclass, 'public.v_hausses_surcout_fournisseurs'::regclass)), (select droits from def_depart), 'SF-6 : mêmes droits');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname not in ('v_hausses_surcout_mois', 'v_hausses_surcout_fournisseurs')),
                       (select autres_vues from def_depart), 'SF-6 : les autres vues intactes');
end $$;

-- ------------------------------------------------------------------ SF-8 : vitesse (espace-v : 3 fournisseurs × 104 factures × 6 lignes, par lots, puis 50 groupes)
set role porte;
select pg_temp.entrer('espace-v', 'qui-marqv@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 3) s cross join generate_series(0, 3) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
-- Les groupes : l'article n° a de chaque fournisseur dans le groupe n° a (coefficient 1).
do $$
declare a int; s int; g uuid; v uuid; q text := 'qui-marqv@exemple.test';
begin
  for a in 1..50 loop
    g := public.creer_article_reference('Groupe banc ' || a, 'sac', q);
    for s in 1..3 loop
      select x.id into v from public.articles_fournisseur x where x.reference = 'REF-' || s || '-' || a;
      if v is not null then perform public.valider_rapprochement(v, g, 1, q); end if;
    end loop;
  end loop;
end $$;
reset role;
analyze;
set role porte;
do $$
declare v_ms numeric; v_plan jsonb; v_max numeric; v_id uuid; v_n int; v_vue text;
begin
  perform pg_temp.egal((select count(*) >= 300 from public.factures), true, 'SF-8 départ : au moins 300 factures');
  select count(*)::int into v_n from public.v_hausses_surcout_fournisseurs where nb_plus_chers > 0 or nb_plus_chers_moyen > 0;
  perform pg_temp.egal(v_n >= 2, true, 'SF-8 départ : au moins 2 fournisseurs avec un surcoût (trouvé ' || v_n || ')');
  select fournisseur_id into v_id from public.v_hausses_surcout_fournisseurs order by nb_plus_chers desc, fournisseur_id limit 1;
  foreach v_vue in array array['v_hausses_surcout_mois', 'v_hausses_surcout_fournisseurs'] loop
    v_ms := pg_temp.duree(format('select * from public.%I', v_vue));
    raise notice 'SF-8 : % sans filtre en % ms', v_vue, v_ms;
    if v_ms >= 3000 then raise exception 'SF-8 : % sans filtre trop lente (% ms, attendu < 3 000)', v_vue, v_ms; end if;
    v_ms := pg_temp.duree(format('select * from public.%I where fournisseur_id = %L', v_vue, v_id));
    raise notice 'SF-8 : % filtrée sur un fournisseur en % ms', v_vue, v_ms;
    if v_ms >= 3000 then raise exception 'SF-8 : % filtrée trop lente (% ms, attendu < 3 000)', v_vue, v_ms; end if;
    execute format('explain (analyze, format json) select * from public.%I', v_vue) into v_plan;
    perform pg_temp.egal(v_plan::text ~ '"Subplan Name": "CTE couverture"', true, 'SF-8 : ' || v_vue || ', la CTE couverture est calculée à part (materialized)');
    select max(x::numeric) into v_max from jsonb_path_query(v_plan, 'lax $.** ? (exists (@."Subplan Name"))."Actual Loops"') x;
    perform pg_temp.egal(v_max <= 1, true, 'SF-8 : ' || v_vue || ', aucun SubPlan ni InitPlan exécuté plus d''une fois (trouvé ' || v_max || ')');
  end loop;
  perform pg_temp.controles('espace-v (volume)');
end $$;
reset role;

-- ------------------------------------------------------------------ SF-7 : retours arrière (le refus dans begin … rollback)
-- 047-revenir REFUSE tant que 049 est installée.
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/047-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '047-revenir : la migration 049 est installée%') as revenir47_refuse \gset
\if :revenir47_refuse
\else
do $$ begin raise exception 'SF-7 : 047-revenir.sql aurait dû refuser (049 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_mois'::regclass) = (select mois from def_depart)
                       and pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass) = (select fournisseurs from def_depart)
                       and pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) = (select lignes from def_depart)
                       and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) = (select calcul from def_depart), true, 'SF-7 : après le refus, les quatre vues intactes');
end $$;
-- 049-revenir retire les deux vues ; 047 intacte ; rejoué : rien.
\ir ../scripts/049-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_surcout_mois') is null and to_regclass('public.v_hausses_surcout_fournisseurs') is null, true, 'SF-7 : 049-revenir retire les deux vues');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) = (select lignes from def_depart)
                       and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) = (select calcul from def_depart), true, 'SF-7 : les vues de 047 intactes');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')), (select autres_vues from def_depart), 'SF-7 : les autres vues intactes');
end $$;
\ir ../scripts/049-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_surcout_fournisseurs') is null and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) = (select calcul from def_depart), true,
                       'SF-7 : 049-revenir rejoué sans 049 : rien');
end $$;
-- Sans 049, 047-revenir passe de nouveau (essai annulé). Depuis 048 (négociation des hausses), sa garde suit celle de 049 : on retire d'abord 048 (même essai annulé).
begin;
\ir ../scripts/048-revenir.sql
\ir ../scripts/047-revenir.sql
do $$ begin perform pg_temp.egal(to_regclass('public.v_hausses_calcul_surcout') is null, true, 'SF-7 : sans 049, 047-revenir passe'); end $$;
rollback;
-- 049 rejouée : tout revient, mêmes chiffres.
\ir ../migrations/049_surcout_fournisseurs.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_mois'::regclass) = (select mois from def_depart)
                       and pg_get_viewdef('public.v_hausses_surcout_fournisseurs'::regclass) = (select fournisseurs from def_depart), true, 'SF-7 : 049 rejouée, les deux vues comme au départ');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where oid in ('public.v_hausses_surcout_mois'::regclass, 'public.v_hausses_surcout_fournisseurs'::regclass)), (select droits from def_depart), 'SF-7 : mêmes droits');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'qui-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select jsonb_agg(to_jsonb(s) order by s.fournisseur_id) from public.v_hausses_surcout_fournisseurs s), (select fournisseurs from chiffres_avant),
                       'SF-7 : espace-a, les mêmes fournisseurs qu''avant le retour arrière');
  perform pg_temp.egal((select jsonb_agg(to_jsonb(m) order by m.article_fournisseur_id, m.mois) from public.v_hausses_surcout_mois m), (select mois from chiffres_avant),
                       'SF-7 : espace-a, les mêmes mois qu''avant le retour arrière');
end $$;
reset role;
