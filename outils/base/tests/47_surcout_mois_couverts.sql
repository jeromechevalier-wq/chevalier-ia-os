-- 47 : le surcoût « sur un an » ramené à un an selon les mois VRAIMENT couverts par les achats de l'espace (migration 046, 30/11/2026).
-- Données INVENTÉES (espaces espace-a … espace-e ; e-mails @exemple.test). Factures datées PAR RAPPORT AU JOUR (table « jour ») et choisies pour que
-- les chiffres attendus soient EXACTS quel que soit le jour du mois. Exemples à partir de 100 €.
-- Dans chaque espace : A (fournisseur ALPHA, groupe G) acheté 25 à 100 € (premier achat) puis 25 à 110 € (dernier) ; B (BETA, groupe G) 10 à 100 €.
-- A est plus cher que B de 10 € : surcoût = 50 × 10 × 12 ÷ mois couverts. Mois couverts : entre 3 et la période.
-- SC-0 : MÊMES colonnes (noms, ordre, types) que la vue de 044, mêmes droits, security_invoker.
-- SC-1 : espace-a, achats sur 6 mois : 24 mois → 50 × 10 × 12 ÷ 6 = 1 000 € (044 donnait 250 €) ; 12 mois → le même chiffre (le bug de l'espace
--        pilote : passer de 12 à 24 mois ne divise plus le total par deux). Plusieurs cartes avec surcoût (A, M1 … M4).
-- SC-2 : espace-b, achats sur 30 mois : 24 mois → ÷ 24 = 250 € ; 12 mois → ÷ 12 = 500 € (comme 044).
-- SC-3 : espace-c, fraction de mois (jours ÷ 30) ; espace-d, achats sur 10 jours : 3 mois au moins (÷ 3) ; espace-e, un achat LE PREMIER JOUR de la
--        fenêtre de 24 mois : il compte (÷ 24) ; en 12 mois il est plus ancien que la fenêtre (÷ 12).
-- SC-4 : ne comptent PAS : une facture refusée, une facture de test, une ligne à 0 € (toutes trois d'il y a 30 mois : si l'une comptait, espace-a
--        serait divisé par 24) ; une facture datée dans le futur (ni quantité ni prix). Pas de surcoût pour le moins cher ni pour un article sans groupe.
--        (Une ligne SANS article n'existe pas dans une facture acceptée : l'acceptation rattache chaque ligne ou refuse ; v_td_prix_lignes l'écarte aussi.)
-- SC-7 : vitesse : le calcul des mois couverts est fait UNE fois par lecture (CTE « materialized ») : dans le plan, aucun SubPlan ni InitPlan n'est
--        exécuté plus d'une fois, même avec plusieurs cartes à surcoût et aucun achat avant la fenêtre.
-- SC-5 : 046 rejouée ne change rien.
-- SC-6 : retours arrière dans l'ordre : 044-revenir et 043-revenir REFUSENT tant que 046 est là ; 046-revenir remet le texte de 044 (mêmes colonnes et
--        droits, les autres vues et fonctions intactes ; espace-b sur 12 et 24 mois : cartes identiques à 046 ; espace-a sur 24 mois : 250 € de nouveau) ;
--        044-revenir passe ; 046-revenir refuse sans 044 ; puis 044 et 046 rejouées : tout revient (même texte qu'au départ).
\ir aides.inc
-- 226 (surcoût plus rapide, 26/12/2026) a refait v_hausses_cartes et v_hausses_surcout_lignes : 226-revenir d'abord (ce test prouve les textes d'avant ; 226 est prouvée par le test 226).
\ir ../scripts/226-revenir.sql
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
\ir ../scripts/049-revenir.sql
\ir ../scripts/048-revenir.sql
\ir ../scripts/047-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '120s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(day from (now() at time zone 'Europe/Paris')::date)::int as dj;
-- Les dates du jeu, et les mois couverts attendus, calculés SANS age() :
--   d6   : dans le mois d'il y a 6 mois, le jour min(jour, 28) → 6 mois + (jour − min(jour, 28)) jours ;
--   d6_1 : le 1er du mois d'il y a 6 mois                  → 6 mois + (jour − 1) jours ;
--   debut24 : le premier jour de la fenêtre de 24 mois (même calcul que la vue).
create temp table dates as
  select make_date(extract(year from j - interval '6 months')::int, extract(month from j - interval '6 months')::int, least(dj, 28)) as d6,
         6 + (dj - least(dj, 28)) / 30.0 as m6,
         make_date(extract(year from j - interval '6 months')::int, extract(month from j - interval '6 months')::int, 1) as d6_1,
         6 + (dj - 1) / 30.0 as m6_1,
         (j - make_interval(months => 24))::date as debut24
    from jour;
create temp table p47 (nom text primary key, id uuid);
grant select on jour, dates to public;
grant select, insert, update on p47 to public;

-- ------------------------------------------------------------------ L'état de départ (046 installée), pour SC-0, SC-5 et SC-6
create temp table def_depart as
  select pg_get_viewdef('public.v_hausses_cartes'::regclass) as cartes,
         (select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
           where attrelid = 'public.v_hausses_cartes'::regclass and attnum > 0) as colonnes,
         (select relacl::text from pg_class where oid = 'public.v_hausses_cartes'::regclass) as droits,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_hausses_cartes') as autres_vues,
         (select md5(string_agg(p.oid::regprocedure::text || ':' || pg_get_functiondef(p.oid), '|' order by p.oid::regprocedure::text)) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prokind = 'f') as fonctions;
grant select on def_depart to public;

-- ------------------------------------------------------------------ Les aides (comme le test 46)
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p47 where nom = p $$;
create or replace function pg_temp.surcout(p_espace text, p text) returns numeric language sql as $$
  select surcout_an from public.v_hausses_cartes where article_fournisseur_id = pg_temp.id(p_espace || '/' || p)
$$;
create or replace function pg_temp.total(p_espace text) returns numeric language sql as $$
  select sum(surcout_an) from public.v_hausses_cartes where article_fournisseur_id in (select id from p47 where nom like p_espace || '/%')
$$;
-- Le jeu d'un espace : A le jour p_premier (25 à 100 €) puis il y a p_jours_a2 jours (25 à 110 €) ; B il y a p_jours_b jours (10 à 100 €) ; N (sans
-- groupe) avec chaque achat de A ; V (sans groupe), acheté seul le jour p_vieux (rien si p_vieux est vide).
create or replace function pg_temp.jeu(p_espace text, p_qui text, p_siren text, p_premier date, p_jours_a2 integer, p_jours_b integer, p_vieux date)
returns void language plpgsql as $$
declare
  v_j date := (select j from jour); v_sa text := pg_temp.siren(p_siren || '1'); v_sb text := pg_temp.siren(p_siren || '2');
  v_a text := 'Fournisseur ALPHA ' || p_espace; v_b text := 'Fournisseur BETA ' || p_espace; v_ag_a uuid; v_ag_b uuid; v_fa uuid; v_fb uuid; f uuid;
  v_ch uuid; v_g uuid; r text;
begin
  perform pg_temp.entrer(p_espace, p_qui);
  select x.agence_id, x.entreprise_id into v_ag_a, v_fa from public.creer_agence_et_fournisseur(pg_temp.siret(v_sa), null, v_a, 'Agence A', 'Ville', p_qui) x;
  select x.agence_id, x.entreprise_id into v_ag_b, v_fb from public.creer_agence_et_fournisseur(pg_temp.siret(v_sb), null, v_b, 'Agence B', 'Ville', p_qui) x;
  v_ch := public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null, p_qui);
  insert into p47 values (p_espace || '/AG_A', v_ag_a), (p_espace || '/CH', v_ch), (p_espace || '/FA', v_fa);
  f := pg_temp.facture(v_a, v_sa, 'A-1', p_premier, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A', 25, 2500), pg_temp.ligne('REF-N', 'Produit N', 1, 100)));
  perform pg_temp.accepter(f, v_ag_a, v_ch, p_qui);
  f := pg_temp.facture(v_a, v_sa, 'A-2', v_j - p_jours_a2, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A', 25, 2750), pg_temp.ligne('REF-N', 'Produit N', 1, 130)));
  perform pg_temp.accepter(f, v_ag_a, v_ch, p_qui);
  f := pg_temp.facture(v_b, v_sb, 'B-1', v_j - p_jours_b, jsonb_build_array(pg_temp.ligne('REF-B', 'Produit B', 10, 1000)));
  perform pg_temp.accepter(f, v_ag_b, v_ch, p_qui);
  if p_vieux is not null then
    f := pg_temp.facture(v_a, v_sa, 'A-VIEUX', p_vieux, jsonb_build_array(pg_temp.ligne('REF-V', 'Produit V', 1, 100)));
    perform pg_temp.accepter(f, v_ag_a, v_ch, p_qui);
  end if;
  foreach r in array array['A', 'N', 'V'] loop
    insert into p47 select p_espace || '/' || r, a.id from public.articles_fournisseur a where a.fournisseur_id = v_fa and a.reference = 'REF-' || r;
  end loop;
  insert into p47 select p_espace || '/B', a.id from public.articles_fournisseur a where a.fournisseur_id = v_fb and a.reference = 'REF-B';
  v_g := public.creer_article_reference('Groupe G ' || p_espace, 'sac', p_qui);
  insert into p47 values (p_espace || '/G', v_g);
  perform public.valider_rapprochement(pg_temp.id(p_espace || '/A'), v_g, 1, p_qui);
  perform public.valider_rapprochement(pg_temp.id(p_espace || '/B'), v_g, 1, p_qui);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ SC-0 : structure (046 installée)
do $$ begin
  perform pg_temp.egal((select colonnes from def_depart),
    'article_fournisseur_id:uuid,periode_mois:integer,article_reference_id:uuid,prix_dernier:numeric,date_dernier:date,quantite_periode:numeric,'
    || 'montant_periode:numeric,nb_achats_periode:integer,article_moins_cher_id:uuid,fournisseur_moins_cher_id:uuid,fournisseur_moins_cher:text,'
    || 'prix_moins_cher:numeric,date_moins_cher:date,ecart_moins_cher_pct:numeric,surcout_an:numeric', 'SC-0 : colonnes de v_hausses_cartes (comme 044)');
  perform pg_temp.egal((select count(*)::int from pg_class where oid = 'public.v_hausses_cartes'::regclass and 'security_invoker=true' = any (reloptions)), 1,
                       'SC-0 : security_invoker');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass) ~ 'couverture', true, 'SC-0 : la vue de 046 est posée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_hausses_cartes', 'SELECT') and has_table_privilege('robot_reflets', 'public.v_hausses_cartes', 'SELECT')
                       and has_table_privilege('indicateurs', 'public.v_hausses_cartes', 'SELECT'), true, 'SC-0 : les trois rôles lisent');
  perform pg_temp.egal(has_table_privilege('public', 'public.v_hausses_cartes', 'SELECT') or has_table_privilege('porte', 'public.v_hausses_cartes', 'INSERT'),
                       false, 'SC-0 : ni public, ni écriture');
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte)
set role porte;
do $$
declare v_j date := (select j from jour); d dates; v_qui text := 'alice-marqa@exemple.test'; v_sa text := pg_temp.siren('7470011'); f uuid; i int;
  v_ag uuid; v_ch uuid;
begin
  select * into d from dates;
  -- espace-a : premier achat il y a 6 mois (aucun achat de plus de 12 mois qui compte, comme l'espace pilote).
  perform pg_temp.jeu('espace-a', v_qui, '747001', d.d6, 30, 60, null);
  v_ag := pg_temp.id('espace-a/AG_A'); v_ch := pg_temp.id('espace-a/CH');
  -- SC-1 : plusieurs cartes à surcoût : M1 … M4 (ALPHA, groupe G), 1 à 120 € chacun il y a 30 jours.
  f := pg_temp.facture('Fournisseur ALPHA espace-a', v_sa, 'A-M', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-M1', 'Produit M1', 1, 120),
         pg_temp.ligne('REF-M2', 'Produit M2', 1, 120), pg_temp.ligne('REF-M3', 'Produit M3', 1, 120), pg_temp.ligne('REF-M4', 'Produit M4', 1, 120)));
  perform pg_temp.accepter(f, v_ag, v_ch, v_qui);
  for i in 1..4 loop
    insert into p47 select 'espace-a/M' || i, a.id from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('espace-a/FA') and a.reference = 'REF-M' || i;
    perform public.valider_rapprochement(pg_temp.id('espace-a/M' || i), pg_temp.id('espace-a/G'), 1, v_qui);
  end loop;
  -- SC-4 : ce qui ne doit PAS compter, il y a 30 mois : une facture refusée, une facture de test (acceptée puis marquée), une ligne à 0 €.
  f := pg_temp.facture('Fournisseur ALPHA espace-a', v_sa, 'A-REFUS', (v_j - interval '30 months')::date, jsonb_build_array(pg_temp.ligne('REF-R', 'Produit R', 1, 100)));
  insert into p47 values ('espace-a/F_REFUS', f);
  update public.factures set statut = 'refusee', motif_refus = 'Refus 047', decide_par = v_qui, decide_par_id = gen_random_uuid() where id = f;
  f := pg_temp.facture('Fournisseur ALPHA espace-a', v_sa, 'A-TEST', (v_j - interval '30 months')::date, jsonb_build_array(pg_temp.ligne('REF-T', 'Produit T', 1, 100)));
  insert into p47 values ('espace-a/F_TEST', f);
  perform pg_temp.accepter(f, v_ag, v_ch, v_qui);
  perform public.marquer_test_facture(f, true, v_qui);
  f := pg_temp.facture('Fournisseur ALPHA espace-a', v_sa, 'A-ZERO', (v_j - interval '30 months')::date, jsonb_build_array(pg_temp.ligne('REF-Z', 'Produit Z', 1, 0)));
  insert into p47 values ('espace-a/F_ZERO', f);
  perform pg_temp.accepter(f, v_ag, v_ch, v_qui);
  -- SC-4 : une facture datée dans 10 jours : A, 25 à 90 € (si elle comptait, A aurait 75 unités et un dernier prix de 90 €).
  f := pg_temp.facture('Fournisseur ALPHA espace-a', v_sa, 'A-FUTUR', v_j + 10, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A', 25, 2250)));
  insert into p47 values ('espace-a/F_FUTUR', f);
  perform pg_temp.accepter(f, v_ag, v_ch, v_qui);
  -- espace-b : A sur 200 jours, mais un achat (V) d'il y a 30 mois : l'espace couvre toute la période.
  perform pg_temp.jeu('espace-b', 'bob-marqb@exemple.test', '747002', v_j - 200, 30, 60, (v_j - interval '30 months')::date);
  -- espace-c : premier achat le 1er du mois d'il y a 6 mois (6 mois + (jour − 1) jours).
  perform pg_temp.jeu('espace-c', 'carl-marqc@exemple.test', '747003', d.d6_1, 30, 60, null);
  -- espace-d : tout sur 10 jours.
  perform pg_temp.jeu('espace-d', 'dina-marqd@exemple.test', '747004', v_j - 10, 5, 8, null);
  -- espace-e : V acheté LE PREMIER JOUR de la fenêtre de 24 mois ; A comme espace-b.
  perform pg_temp.jeu('espace-e', 'emma-marqe@exemple.test', '747005', v_j - 200, 30, 60, d.debut24);
end $$;

-- ------------------------------------------------------------------ SC-1 et SC-4 : espace-a, 6 mois de données
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_m numeric := (select m6 from dates); i int;
begin
  -- SC-4 : les trois factures d'il y a 30 mois sont bien là, et écartées.
  perform pg_temp.egal((select statut from public.factures where id = pg_temp.id('espace-a/F_REFUS')), 'refusee', 'SC-4 : la facture refusée');
  perform pg_temp.egal((select count(*)::int from public.v_factures_test where facture_id = pg_temp.id('espace-a/F_TEST')), 1, 'SC-4 : la facture de test');
  perform pg_temp.egal((select statut from public.factures where id = pg_temp.id('espace-a/F_ZERO')), 'acceptee', 'SC-4 : la facture à 0 € acceptée');
  perform pg_temp.egal((select statut from public.factures where id = pg_temp.id('espace-a/F_FUTUR')), 'acceptee', 'SC-4 : la facture du futur acceptée');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where facture_id in (pg_temp.id('espace-a/F_REFUS'), pg_temp.id('espace-a/F_TEST'),
                         pg_temp.id('espace-a/F_ZERO'), pg_temp.id('espace-a/F_FUTUR'))), 0, 'SC-4 : aucune de leurs lignes dans les prix');
  perform pg_temp.egal(public.periode_mois(), 24, 'SC-1 : 24 mois sans réglage');
  perform pg_temp.egal((select round(quantite_periode, 2) || '/' || round(prix_dernier, 2) from public.v_hausses_cartes where article_fournisseur_id = pg_temp.id('espace-a/A')),
                       '50.00/110.00', 'SC-4 : A, 50 unités, dernier prix 110 € (la facture du futur ne compte pas)');
  -- SC-1 : ÷ 6 mois (exact : 6 + (jour − min(jour, 28)) ÷ 30 ; 6 pile du 1er au 28).
  perform pg_temp.egal(pg_temp.surcout('espace-a', 'A'), round(50 * 10 * 12 / v_m, 2), 'SC-1 : A, 24 mois : 50 × 10 × 12 ÷ 6 (≈ 1 000 €, et non 250 €)');
  if (select dj from jour) <= 28 then perform pg_temp.egal(pg_temp.surcout('espace-a', 'A'), 1000.00, 'SC-1 : A, 1 000 € pile'); end if;
  for i in 1..4 loop
    perform pg_temp.egal(pg_temp.surcout('espace-a', 'M' || i), round(1 * 20 * 12 / v_m, 2), 'SC-1 : M' || i || ', 1 × 20 × 12 ÷ 6');
  end loop;
  perform pg_temp.egal((select count(surcout_an)::int from public.v_hausses_cartes), 5, 'SC-1 : cinq cartes à surcoût');
  perform public.regler_periode_achats(12, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select min(periode_mois) from public.v_hausses_cartes), 12, 'SC-1 : les cartes disent 12');
  perform pg_temp.egal(pg_temp.surcout('espace-a', 'A'), round(50 * 10 * 12 / v_m, 2), 'SC-1 : A, 12 mois : le même chiffre');
  perform pg_temp.egal(pg_temp.total('espace-a'), round(50 * 10 * 12 / v_m, 2) + 4 * round(1 * 20 * 12 / v_m, 2), 'SC-1 : total en 12 mois');
  perform public.regler_periode_achats(24, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.total('espace-a'), round(50 * 10 * 12 / v_m, 2) + 4 * round(1 * 20 * 12 / v_m, 2), 'SC-1 : passer de 12 à 24 mois ne change pas le total');
  -- SC-4 : B (le moins cher), N (sans groupe) : pas de surcoût.
  perform pg_temp.egal(pg_temp.surcout('espace-a', 'B') is null and pg_temp.surcout('espace-a', 'N') is null, true, 'SC-4 : B et N sans surcoût');
end $$;

-- ------------------------------------------------------------------ SC-7 : un seul calcul des mois couverts par lecture (espace-a : 5 cartes à surcoût,
-- aucun achat qui compte avant la fenêtre : le « exists » parcourt tout sans rien trouver, le cas le plus cher)
do $$
declare v_plan jsonb; v_max numeric;
begin
  execute 'explain (analyze, format json) select * from public.v_hausses_cartes' into v_plan;
  perform pg_temp.egal(v_plan::text ~ '"Subplan Name": "CTE couverture"', true, 'SC-7 : la CTE couverture est calculée à part (materialized)');
  select max(x::numeric) into v_max from jsonb_path_query(v_plan, 'lax $.** ? (exists (@."Subplan Name"))."Actual Loops"') x;
  perform pg_temp.egal(v_max <= 1, true, 'SC-7 : aucun SubPlan ni InitPlan exécuté plus d''une fois (trouvé ' || v_max || ')');
end $$;

-- ------------------------------------------------------------------ SC-2 : espace-b, 30 mois d'historique
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.surcout('espace-b', 'A'), 250.00, 'SC-2 : 24 mois, 30 mois de données : 50 × 10 × 12 ÷ 24 = 250 €');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes where article_fournisseur_id = pg_temp.id('espace-b/V')), 0,
                       'SC-2 : V (30 mois) hors de la période, pas de carte');
  perform public.regler_periode_achats(12, 'bob-marqb@exemple.test');
  perform pg_temp.egal(pg_temp.surcout('espace-b', 'A'), 500.00, 'SC-2 : 12 mois : 50 × 10 × 12 ÷ 12 = 500 € (comme 044)');
  perform pg_temp.egal((select bool_and(surcout_an = round(quantite_periode * (prix_dernier - prix_moins_cher) * 12 / 12, 2)) from public.v_hausses_cartes
                         where surcout_an is not null), true, 'SC-2 : 12 mois, la formule de 044 sur toutes les cartes');
  perform public.regler_periode_achats(24, 'bob-marqb@exemple.test');
end $$;

-- ------------------------------------------------------------------ SC-3 : fraction de mois ; moins de 3 mois ; premier jour de la fenêtre
select pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
do $$
declare v_m numeric := (select m6_1 from dates);
begin
  perform pg_temp.egal(pg_temp.surcout('espace-c', 'A'), round(50 * 10 * 12 / v_m, 2), 'SC-3 : espace-c, ÷ (6 + (jour − 1) ÷ 30)');
  if (select dj from jour) = 16 then perform pg_temp.egal(pg_temp.surcout('espace-c', 'A'), 923.08, 'SC-3 : le 16 : 6 000 ÷ 6,5 = 923,08 €'); end if;
end $$;
select pg_temp.entrer('espace-d', 'dina-marqd@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.surcout('espace-d', 'A'), 2000.00, 'SC-3 : espace-d, 10 jours : 3 mois au moins (50 × 10 × 12 ÷ 3)');
end $$;
select pg_temp.entrer('espace-e', 'emma-marqe@exemple.test');
do $$ begin
  perform pg_temp.egal((select quantite_periode from public.v_hausses_cartes where article_fournisseur_id = pg_temp.id('espace-e/V')), 1::numeric,
                       'SC-3 : espace-e, l''achat du premier jour est dans la fenêtre');
  perform pg_temp.egal(pg_temp.surcout('espace-e', 'A'), 250.00, 'SC-3 : espace-e, 24 mois couverts : ÷ 24');
  perform public.regler_periode_achats(12, 'emma-marqe@exemple.test');
  perform pg_temp.egal(pg_temp.surcout('espace-e', 'A'), 500.00, 'SC-3 : espace-e, 12 mois : V est plus ancien que la fenêtre, ÷ 12');
  perform public.regler_periode_achats(24, 'emma-marqe@exemple.test');
end $$;
-- Sans espace : aucune carte.
select pg_temp.entrer('', 'alice-marqa@exemple.test');
do $$ begin perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes), 0, 'SC-3 : sans espace, aucune carte'); end $$;
reset role;

-- Les cartes de 046 à comparer après le retour arrière (espace-a sur 24 mois ; espace-b sur 24 et sur 12 mois).
create temp table cartes_046 (cas text, ligne jsonb);
grant select, insert on cartes_046 to public;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
insert into cartes_046 select 'a24', to_jsonb(c) from public.v_hausses_cartes c;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
insert into cartes_046 select 'b24', to_jsonb(c) from public.v_hausses_cartes c;
select public.regler_periode_achats(12, 'bob-marqb@exemple.test');
insert into cartes_046 select 'b12', to_jsonb(c) from public.v_hausses_cartes c;
select public.regler_periode_achats(24, 'bob-marqb@exemple.test');
reset role;

-- ------------------------------------------------------------------ SC-5 : 046 rejouée
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/046_surcout_mois_couverts.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass), (select cartes from def_depart), 'SC-5 : 046 rejouée, même vue');
  perform pg_temp.egal((select relacl::text from pg_class where oid = 'public.v_hausses_cartes'::regclass), (select droits from def_depart), 'SC-5 : mêmes droits');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_hausses_cartes'),
                       (select autres_vues from def_depart), 'SC-5 : les autres vues intactes');
end $$;

-- ------------------------------------------------------------------ SC-6 : retours arrière
-- 044-revenir REFUSE tant que 046 est installée ; rien n'est changé.
\set ON_ERROR_STOP 0
\ir ../scripts/044-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '044-revenir : la migration 046 est installée%') as revenir44_refuse \gset
\if :revenir44_refuse
\else
do $$ begin raise exception 'SC-6 : 044-revenir.sql aurait dû refuser (046 installée)'; end $$;
\endif
-- 043-revenir REFUSE aussi tant que 046 est installée.
\set ON_ERROR_STOP 0
\ir ../scripts/043-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '043-revenir : la migration 046 est installée%') as revenir43_refuse \gset
\if :revenir43_refuse
\else
do $$ begin raise exception 'SC-6 : 043-revenir.sql aurait dû refuser (046 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass), (select cartes from def_depart), 'SC-6 : 044-revenir refusé, la vue de 046 reste');
  perform pg_temp.egal(to_regprocedure('public.regler_periode_achats(integer, text, uuid)') is not null and to_regclass('public.v_reglages_achats') is not null
                       and to_regclass('public.v_hausses_etat') is not null and to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is not null, true,
                       'SC-6 : 044-revenir et 043-revenir refusés, rien de 044 ni de 043 retiré');
end $$;
-- 046-revenir remet le texte de 044 : mêmes colonnes et droits ; seule cette vue change.
\ir ../scripts/046-revenir.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'couverture' and pg_get_viewdef('public.v_hausses_cartes'::regclass) ~ 'periode_mois', true,
                       'SC-6 : 046-revenir remet la vue de 044');
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_cartes'::regclass and attnum > 0), (select colonnes from def_depart), 'SC-0 / SC-6 : mêmes colonnes que 044');
  perform pg_temp.egal((select relacl::text from pg_class where oid = 'public.v_hausses_cartes'::regclass), (select droits from def_depart), 'SC-6 : mêmes droits');
  perform pg_temp.egal((select count(*)::int from pg_class where oid = 'public.v_hausses_cartes'::regclass and 'security_invoker=true' = any (reloptions)), 1,
                       'SC-6 : security_invoker');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_hausses_cartes'),
                       (select autres_vues from def_depart), 'SC-6 : les autres vues intactes');
  perform pg_temp.egal((select md5(string_agg(p.oid::regprocedure::text || ':' || pg_get_functiondef(p.oid), '|' order by p.oid::regprocedure::text)) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'), (select fonctions from def_depart), 'SC-6 : les fonctions intactes');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.surcout('espace-a', 'A'), 250.00, 'SC-6 : espace-a, 044 de nouveau : 50 × 10 × 12 ÷ 24 = 250 € (le bug)');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select jsonb_agg(to_jsonb(c) order by c.article_fournisseur_id) from public.v_hausses_cartes c),
                       (select jsonb_agg(ligne order by ligne ->> 'article_fournisseur_id') from cartes_046 where cas = 'b24'), 'SC-2 / SC-6 : espace-b, 24 mois : 046 = 044');
  perform public.regler_periode_achats(12, 'bob-marqb@exemple.test');
  perform pg_temp.egal((select jsonb_agg(to_jsonb(c) order by c.article_fournisseur_id) from public.v_hausses_cartes c),
                       (select jsonb_agg(ligne order by ligne ->> 'article_fournisseur_id') from cartes_046 where cas = 'b12'), 'SC-2 / SC-6 : espace-b, 12 mois : 046 = 044');
  perform public.regler_periode_achats(24, 'bob-marqb@exemple.test');
end $$;
reset role;
-- 044-revenir passe maintenant ; 046-revenir refuse sans 044 (v_hausses_cartes absente).
\ir ../scripts/044-revenir.sql
do $$ begin perform pg_temp.egal(to_regclass('public.v_hausses_cartes') is null, true, 'SC-6 : 044-revenir passe après 046-revenir'); end $$;
\set ON_ERROR_STOP 0
\ir ../scripts/046-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '046-revenir : la migration 044 n''est pas installée%') as revenir46_refuse \gset
\if :revenir46_refuse
\else
do $$ begin raise exception 'SC-6 : 046-revenir.sql aurait dû refuser (044 absente)'; end $$;
\endif
do $$ begin perform pg_temp.egal(to_regclass('public.v_hausses_cartes') is null, true, 'SC-6 : 046-revenir refusé, rien de posé'); end $$;
-- 044 puis 046 rejouées : tout revient.
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/046_surcout_mois_couverts.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass), (select cartes from def_depart), 'SC-6 : 044 et 046 rejouées, même vue qu''au départ');
  perform pg_temp.egal((select relacl::text from pg_class where oid = 'public.v_hausses_cartes'::regclass), (select droits from def_depart), 'SC-6 : mêmes droits');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_hausses_cartes'),
                       (select autres_vues from def_depart), 'SC-6 : les autres vues comme au départ');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select jsonb_agg(to_jsonb(c) order by c.article_fournisseur_id) from public.v_hausses_cartes c),
                       (select jsonb_agg(ligne order by ligne ->> 'article_fournisseur_id') from cartes_046 where cas = 'a24'), 'SC-6 : espace-a, les cartes de 046 reviennent');
end $$;
reset role;
