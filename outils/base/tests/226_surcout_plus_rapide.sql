-- 226 : le surcoût sur un an se calcule plus vite, MÊME RÉSULTAT. Données INVENTÉES (espaces espace-a … espace-i, espace-t, espace-v ; e-mails @exemple.test),
-- aides et jeux recopiés du test 48.
-- P-1 : v_hausses_cartes et v_hausses_surcout_lignes gardent colonnes, types, security_invoker et droits.
-- P-2 : espace par espace, sous le rôle porte, chaque ligne (toutes colonnes) des vues de 226 = chaque ligne des textes de 046 et 047 (scripts/226-revenir.sql),
--       en nombre d'exemplaires compris, pour les deux vues refaites et celles qui les lisent. Période 24 puis 12 mois.
-- P-3 : à égalité de prix moyen (espace-t), le même « moins cher » qu'avant ; un article sans groupe et un groupe d'un seul article.
-- P-4 : sans espace : rien. P-5 : 226 rejouée : identique.
\ir aides.inc
-- 229 d abord : elle reecrit les vues de surcout que ce fichier compare.
\ir ../scripts/229-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '300s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(day from (now() at time zone 'Europe/Paris')::date)::int as dj;
-- Les dates du jeu, et les mois couverts attendus, calculés SANS age() (comme le test 47) : dN = dans le mois d'il y a N mois, le jour min(jour, 28)
-- → N mois + (jour − min(jour, 28)) jours ; d6_1 = le 1er du mois d'il y a 6 mois → 6 mois + (jour − 1) jours ; debut24 = premier jour de la fenêtre de 24 mois.
create temp table dates as
  select make_date(extract(year from j - interval '9 months')::int, extract(month from j - interval '9 months')::int, least(dj, 28)) as d9,
         9 + (dj - least(dj, 28)) / 30.0 as m9,
         make_date(extract(year from j - interval '6 months')::int, extract(month from j - interval '6 months')::int, least(dj, 28)) as d6,
         6 + (dj - least(dj, 28)) / 30.0 as m6,
         make_date(extract(year from j - interval '6 months')::int, extract(month from j - interval '6 months')::int, 1) as d6_1,
         6 + (dj - 1) / 30.0 as m6_1,
         make_date(extract(year from j - interval '18 months')::int, extract(month from j - interval '18 months')::int, least(dj, 28)) as d18,
         18 + (dj - least(dj, 28)) / 30.0 as m18,
         (j - make_interval(months => 24))::date as debut24
    from jour;
create temp table p48 (nom text primary key, id uuid, txt text);
grant select on jour, dates to public;
grant select, insert, update on p48 to public;

-- ------------------------------------------------------------------ Les aides (facture, ligne, siret, accepter et jeu recopiés du test 47)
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p48 where nom = p $$;
-- four(espace, clé, nom, début de SIREN) : un fournisseur et son agence ; achat(espace, clé, numéro, date, lignes) : une facture acceptée de ce fournisseur ;
-- art(espace, clé, référence) : l'article de ce fournisseur, noté « espace/référence ».
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p48 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p48 where nom = p_espace || '/NOM_' || p_cle), (select txt from p48 where nom = p_espace || '/FO_' || p_cle), p_num, p_date, p_lignes);
  perform pg_temp.accepter(f, pg_temp.id(p_espace || '/AG_' || p_cle), pg_temp.id(p_espace || '/CH'), current_setting('app.utilisateur'));
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p48 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p48 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- c(espace, référence, colonne) : un chiffre de v_hausses_calcul_surcout ; t(…) : un texte. En jsonb : aucune fonction ne rend le type de la vue (CS-6).
create or replace function pg_temp.c(p_espace text, p_ref text, p_col text) returns numeric language sql as $$
  select (to_jsonb(s) ->> p_col)::numeric from public.v_hausses_calcul_surcout s where s.article_fournisseur_id = pg_temp.id(p_espace || '/' || p_ref)
$$;
create or replace function pg_temp.t(p_espace text, p_ref text, p_col text) returns text language sql as $$
  select to_jsonb(s) ->> p_col from public.v_hausses_calcul_surcout s where s.article_fournisseur_id = pg_temp.id(p_espace || '/' || p_ref)
$$;
-- Le jeu du test 47, pour CS-2d : A (ALPHA, groupe G) 25 à 100 € le jour p_premier, puis 25 à 110 € il y a p_jours_a2 jours ; B (BETA, groupe G) 10 à
-- 100 € il y a p_jours_b jours ; N (sans groupe) avec chaque achat de A ; V (sans groupe), acheté seul le jour p_vieux (rien si p_vieux est vide).
-- (a) A : 50 × 10 × 12 ÷ mois ; (b) A : prix moyen 105 € contre 100 € → 50 × 5 × 12 ÷ mois.
create or replace function pg_temp.jeu(p_espace text, p_qui text, p_siren text, p_premier date, p_jours_a2 integer, p_jours_b integer, p_vieux date)
returns void language plpgsql as $$
declare v_j date := (select j from jour); v_g uuid;
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform pg_temp.chantier(p_espace);
  perform pg_temp.four(p_espace, 'ALPHA', 'Fournisseur ALPHA ' || p_espace, p_siren || '1');
  perform pg_temp.four(p_espace, 'BETA', 'Fournisseur BETA ' || p_espace, p_siren || '2');
  perform pg_temp.achat(p_espace, 'ALPHA', 'A-1', p_premier, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A', 25, 2500), pg_temp.ligne('REF-N', 'Produit N', 1, 100)));
  perform pg_temp.achat(p_espace, 'ALPHA', 'A-2', v_j - p_jours_a2, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A', 25, 2750), pg_temp.ligne('REF-N', 'Produit N', 1, 130)));
  perform pg_temp.achat(p_espace, 'BETA', 'B-1', v_j - p_jours_b, jsonb_build_array(pg_temp.ligne('REF-B', 'Produit B', 10, 1000)));
  if p_vieux is not null then
    perform pg_temp.achat(p_espace, 'ALPHA', 'A-VIEUX', p_vieux, jsonb_build_array(pg_temp.ligne('REF-V', 'Produit V', 1, 100)));
  end if;
  perform pg_temp.art(p_espace, 'ALPHA', 'REF-A');
  perform pg_temp.art(p_espace, 'ALPHA', 'REF-N');
  perform pg_temp.art(p_espace, 'BETA', 'REF-B');
  v_g := public.creer_article_reference('Groupe G ' || p_espace, 'sac', p_qui);
  perform public.valider_rapprochement(pg_temp.id(p_espace || '/REF-A'), v_g, 1, p_qui);
  perform public.valider_rapprochement(pg_temp.id(p_espace || '/REF-B'), v_g, 1, p_qui);
end $$;
-- Contrôles communs à chaque espace (CS-2c, CS-3) : appelés dans l'espace courant.
create or replace function pg_temp.controles(p_quoi text) returns void language plpgsql as $$
declare r record; v_n int := 0; v_ecart numeric; v_borne numeric;
begin
  -- Les lignes lues UNE fois (et non une fois par article : le jeu à volume en a des centaines).
  for r in with lg as (
             select l.article_fournisseur_id, count(*)::int as n_lignes, sum(l.surcout_ligne) as somme_a, sum(l.surcout_ligne_moyen) as somme_b,
                    sum(l.montant_ht) as somme_ht, sum(l.quantite) as somme_q,
                    count(distinct (l.mois_couverts, l.periode_mois, l.prix_moyen, l.surcout_an, l.ecart_unitaire, l.ecart_unitaire_moyen)) as n_versions
               from public.v_hausses_surcout_lignes l group by l.article_fournisseur_id)
           select s.*, lg.n_lignes, lg.somme_a, lg.somme_b, lg.somme_ht, lg.somme_q, lg.n_versions
             from public.v_hausses_calcul_surcout s left join lg using (article_fournisseur_id) loop
    v_n := v_n + 1;
    -- CS-3 : les lignes retombent exactement sur les totaux.
    perform pg_temp.egal(r.somme_a, r.surcout_periode, 'CS-3 ' || p_quoi || ' : Σ surcout_ligne = surcout_periode');
    perform pg_temp.egal(r.somme_b, r.surcout_periode_moyen, 'CS-3 ' || p_quoi || ' : Σ surcout_ligne_moyen = surcout_periode_moyen');
    perform pg_temp.egal(r.somme_ht, r.montant_periode, 'CS-3 ' || p_quoi || ' : Σ montant_ht = montant_periode');
    perform pg_temp.egal(r.n_lignes, r.nb_achats_periode, 'CS-3 ' || p_quoi || ' : une ligne par achat');
    perform pg_temp.egal(abs(r.somme_q - r.quantite_periode) <= 0.000001 * r.n_lignes, true,
                         'CS-3 ' || p_quoi || ' : Σ quantités affichées ≈ quantite_periode (' || r.somme_q || ' / ' || r.quantite_periode || ')');
    perform pg_temp.egal(r.n_versions, 1::bigint, 'CS-3 ' || p_quoi || ' : les chiffres par article sont les mêmes sur chaque ligne');
    perform pg_temp.egal(r.ecart_unitaire is not null or r.ecart_unitaire_moyen is not null, true, 'CS-3b ' || p_quoi || ' : seulement les articles qui ont (a) ou (b)');
    perform pg_temp.egal((r.ecart_unitaire is null) = (r.surcout_periode is null) and (r.ecart_unitaire_moyen is null) = (r.surcout_periode_moyen is null)
                         and (r.ecart_unitaire_moyen is null) = (r.surcout_an_moyen is null), true, 'CS-3 ' || p_quoi || ' : un montant absent est vide partout');
    -- CS-2c : (a) honnête, borne absolue ; (b) exact.
    if r.ecart_unitaire is not null then
      perform pg_temp.egal(r.ecart_unitaire > 0 and r.surcout_an is not null, true, 'CS-2c ' || p_quoi || ' : (a) a un écart positif et un surcoût de 046');
      v_ecart := abs(r.surcout_periode * 12 / r.mois_couverts - r.surcout_an);
      v_borne := (r.quantite_periode * 0.0001 + r.nb_achats_periode * 0.005) * 12 / r.mois_couverts + 0.002 * abs(r.surcout_an) + 0.01;
      perform pg_temp.egal(v_ecart <= v_borne, true, 'CS-2c ' || p_quoi || ' : (a) étape 3 refaite à la main ≈ surcout_an (écart ' || v_ecart || ', borne ' || v_borne || ')');
    end if;
    if r.ecart_unitaire_moyen is not null then
      perform pg_temp.egal(r.surcout_an_moyen, round(r.surcout_periode_moyen * 12 / r.mois_couverts, 2), 'CS-2c ' || p_quoi || ' : (b) exact au centime');
      perform pg_temp.egal(r.ecart_unitaire_moyen, r.prix_moyen - r.prix_moyen_moins_cher, 'CS-2c ' || p_quoi || ' : (b) écart = différence des prix moyens arrondis');
      -- Prix moyen du moins cher = total ÷ quantité, refait avec la quantité AFFICHÉE (6 décimales) : écart borné par l'arrondi de la quantité
      -- (une boîte de 3 000 vis : 0,000333 affiché pour 1/3 000).
      perform pg_temp.egal(abs(r.prix_moyen_moins_cher - r.montant_periode_moins_cher_moyen / greatest(r.quantite_periode_moins_cher_moyen, 0.000001))
                             <= 0.00005 + r.prix_moyen_moins_cher * 0.000000505 / greatest(r.quantite_periode_moins_cher_moyen, 0.000001), true,
                           'CS-2c ' || p_quoi || ' : prix moyen du moins cher = total ÷ quantité (à l''arrondi de la quantité près)');
    end if;
    perform pg_temp.egal(r.mois_couverts >= 3 and r.mois_couverts <= r.periode_mois, true, 'CS-2d ' || p_quoi || ' : mois couverts entre 3 et la période');
  end loop;
  -- CS-3 : la somme par fournisseur et par mois (requête de l'idée 33) retombe sur les deux totaux.
  perform pg_temp.egal((select sum(a) from (select l.fournisseur_id, date_trunc('month', l.date_prix), sum(l.surcout_ligne) as a
                                              from public.v_hausses_surcout_lignes l group by 1, 2) x),
                       (select sum(surcout_periode) from public.v_hausses_calcul_surcout), 'CS-3 ' || p_quoi || ' : idée 33, (a) par fournisseur et par mois');
  perform pg_temp.egal((select sum(b) from (select l.fournisseur_id, date_trunc('month', l.date_prix), sum(l.surcout_ligne_moyen) as b
                                              from public.v_hausses_surcout_lignes l group by 1, 2) x),
                       (select sum(surcout_periode_moyen) from public.v_hausses_calcul_surcout), 'CS-3 ' || p_quoi || ' : idée 33, (b) par fournisseur et par mois');
  -- CS-2d : chaque carte de v_hausses_cartes avec (a) a sa ligne ici, et le même surcout_an.
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes c
                          left join public.v_hausses_calcul_surcout s on s.article_fournisseur_id = c.article_fournisseur_id
                         where round(c.prix_dernier, 4) - round(c.prix_moins_cher, 4) > 0 and s.surcout_an is distinct from c.surcout_an), 0,
                       'CS-2d ' || p_quoi || ' : surcout_an repris tel quel de v_hausses_cartes');
  raise notice 'contrôles % : % article(s)', p_quoi, v_n;
end $$;
-- mois(espace, attendu) : CS-2d, les mois recopiés de 046 : arrondis à 2 décimales, et la formule de 046 refaite avec les mois attendus redonne
-- surcout_an au centime pour CHAQUE carte de l'espace.
create or replace function pg_temp.mois(p_quoi text, p_attendu numeric) returns void language plpgsql as $$
begin
  perform pg_temp.egal((select array_agg(distinct mois_couverts) from public.v_hausses_surcout_lignes), array[round(p_attendu, 2)], 'CS-2d ' || p_quoi || ' : mois couverts');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_calcul_surcout s join public.v_hausses_cartes c using (article_fournisseur_id)
                         where s.surcout_an is distinct from round(c.quantite_periode * (c.prix_dernier - c.prix_moins_cher) * 12 / p_attendu, 2)), 0,
                       'CS-2d ' || p_quoi || ' : la formule de 046 avec ces mois redonne surcout_an');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_calcul_surcout), (select count(*)::int from public.v_hausses_calcul_surcout where surcout_an is not null),
                       'CS-2d ' || p_quoi || ' : chaque ligne a son surcoût (a)');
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
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette des tests 41 et 45) : ~50 articles par fournisseur, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur'); v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQV', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74800' || lpad(s::text, 2, '0'));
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

-- ------------------------------------------------------------------ Les jeux (par la porte)
set role porte;
-- espace-a : l'exemple des dessins (CS-2, CS-2f), le moins cher qui change (CS-2e), les lignes écartées (CS-3b).
do $$
declare v_j date := (select j from jour); d dates; e text := 'espace-a'; q text := 'alice-marqa@exemple.test'; f uuid; g uuid; r text;
begin
  select * into d from dates;
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'VERT', 'Fournisseur Vert', '7480011');
  perform pg_temp.four(e, 'BLEU', 'Fournisseur Bleu', '7480012');
  perform pg_temp.four(e, 'ROUGE', 'Fournisseur Rouge', '7480013');
  -- Groupe « Bloc béton 20 » (m², coefficient 1) : Vert 80 u. à 95 € (le plus ancien achat de l'espace : 9 mois) puis 20 u. à 90 € ; Bleu 3 × 50 u. à 100 € ;
  -- Rouge 90 u. à 97 €. N (sans groupe) avec le premier achat de Vert.
  perform pg_temp.achat(e, 'VERT', 'V-1', d.d9, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 80, 7600), pg_temp.ligne('REF-N', 'Produit N', 1, 100)));
  perform pg_temp.achat(e, 'VERT', 'V-2', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 20, 1800)));
  perform pg_temp.achat(e, 'BLEU', 'B-1', v_j - 200, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 50, 5000)));
  perform pg_temp.achat(e, 'BLEU', 'B-2', v_j - 100, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 50, 5000)));
  perform pg_temp.achat(e, 'BLEU', 'B-3', v_j - 20, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 50, 5000)));
  perform pg_temp.achat(e, 'ROUGE', 'R-1', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-ROUGE', 'Bloc béton 20 Rouge', 90, 8730)));
  -- CS-2e, groupe « D E F » : D (Vert) 10 à 120 € puis 10 à 80 € (dernier prix le plus bas, moyenne 100 €) ; E (Bleu) 10 à 90 € puis 10 à 94 € (moyenne
  -- la plus basse, 92 €) ; F (Rouge) 10 à 100 €.
  perform pg_temp.achat(e, 'VERT', 'V-D1', v_j - 150, jsonb_build_array(pg_temp.ligne('REF-D', 'Produit D', 10, 1200)));
  perform pg_temp.achat(e, 'VERT', 'V-D2', v_j - 15, jsonb_build_array(pg_temp.ligne('REF-D', 'Produit D', 10, 800)));
  perform pg_temp.achat(e, 'BLEU', 'B-E1', v_j - 150, jsonb_build_array(pg_temp.ligne('REF-E', 'Produit E', 10, 900)));
  perform pg_temp.achat(e, 'BLEU', 'B-E2', v_j - 15, jsonb_build_array(pg_temp.ligne('REF-E', 'Produit E', 10, 940)));
  perform pg_temp.achat(e, 'ROUGE', 'R-F1', v_j - 60, jsonb_build_array(pg_temp.ligne('REF-F', 'Produit F', 10, 1000)));
  foreach r in array array['VERT:REF-VERT', 'VERT:REF-N', 'VERT:REF-D', 'BLEU:REF-BLEU', 'BLEU:REF-E', 'ROUGE:REF-ROUGE', 'ROUGE:REF-F'] loop
    perform pg_temp.art(e, split_part(r, ':', 1), split_part(r, ':', 2));
  end loop;
  g := public.creer_article_reference('Bloc béton 20', 'm2', q);
  insert into p48 values (e || '/G', g, null);
  foreach r in array array['REF-VERT', 'REF-BLEU', 'REF-ROUGE'] loop perform public.valider_rapprochement(pg_temp.id(e || '/' || r), g, 1, q); end loop;
  g := public.creer_article_reference('Groupe D E F', 'u', q);
  insert into p48 values (e || '/G2', g, null);
  foreach r in array array['REF-D', 'REF-E', 'REF-F'] loop perform public.valider_rapprochement(pg_temp.id(e || '/' || r), g, 1, q); end loop;
  -- CS-3b : ne comptent PAS (s'ils comptaient, les chiffres de Vert, Bleu ou Rouge changeraient) : une facture refusée (Vert, 10 u. à 1 €), une facture
  -- de test (Bleu, 100 u. à 1 €), une ligne à 0 € (Rouge), une facture datée dans 10 jours (Vert, 20 u. à 20 €).
  f := pg_temp.facture('Fournisseur Vert', (select txt from p48 where nom = e || '/FO_VERT'), 'V-REFUS', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 10, 10)));
  insert into p48 values (e || '/F_REFUS', f, null);
  update public.factures set statut = 'refusee', motif_refus = 'Refus 048', decide_par = q, decide_par_id = gen_random_uuid() where id = f;
  f := pg_temp.achat(e, 'BLEU', 'B-TEST', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-BLEU', 'Bloc béton 20 Bleu', 100, 100)));
  insert into p48 values (e || '/F_TEST', f, null);
  perform public.marquer_test_facture(f, true, q);
  f := pg_temp.achat(e, 'ROUGE', 'R-ZERO', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-ROUGE', 'Bloc béton 20 Rouge', 1, 0)));
  insert into p48 values (e || '/F_ZERO', f, null);
  f := pg_temp.achat(e, 'VERT', 'V-FUTUR', v_j + 10, jsonb_build_array(pg_temp.ligne('REF-VERT', 'Bloc béton 20 Vert', 20, 400)));
  insert into p48 values (e || '/F_FUTUR', f, null);
end $$;
-- espace-b : CS-2b (moyennes, coefficients 3 et 3 000) et la vis à 0,0123 € (CS-2c). Tout sur moins de 3 mois : 3 mois couverts.
do $$
declare v_j date := (select j from jour); e text := 'espace-b'; q text := 'bob-marqb@exemple.test'; g uuid; r text; i int;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'X', 'Fournisseur Xeres', '7480021');
  perform pg_temp.four(e, 'Y', 'Fournisseur Ypres', '7480022');
  -- Q : 3 achats d'une unité, 33,33 + 33,33 + 33,34 = 100 € → prix moyen 100/3 = 33,3333 ; R : 1 u. à 30 €.
  perform pg_temp.achat(e, 'X', 'X-Q1', v_j - 80, jsonb_build_array(pg_temp.ligne('REF-Q', 'Produit Q', 1, 33.33)));
  perform pg_temp.achat(e, 'X', 'X-Q2', v_j - 60, jsonb_build_array(pg_temp.ligne('REF-Q', 'Produit Q', 1, 33.33)));
  perform pg_temp.achat(e, 'X', 'X-Q3', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-Q', 'Produit Q', 1, 33.34)));
  perform pg_temp.achat(e, 'Y', 'Y-R1', v_j - 45, jsonb_build_array(pg_temp.ligne('REF-R', 'Produit R', 1, 30)));
  -- P et P2, coefficient 3 : 1 unité achetée = 1/3 d'unité de référence ; P 20 000 € (60 000 € l'unité de référence), P2 10 000 € (30 000 €).
  perform pg_temp.achat(e, 'X', 'X-P1', v_j - 50, jsonb_build_array(pg_temp.ligne('REF-P', 'Produit P', 1, 20000)));
  perform pg_temp.achat(e, 'Y', 'Y-P1', v_j - 50, jsonb_build_array(pg_temp.ligne('REF-P2', 'Produit P2', 1, 10000)));
  -- VIS et VIS2, coefficient 3 000 (une boîte de 3 000 vis) : 1 boîte à 10 € et 1 boîte à 9 €.
  perform pg_temp.achat(e, 'X', 'X-S1', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-VIS', 'Boîte de vis', 1, 10)));
  perform pg_temp.achat(e, 'Y', 'Y-S1', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-VIS2', 'Boîte de vis', 1, 9)));
  -- VT : vis à 0,0123 € (5 achats de 1 000 vis à 12,30 €) ; VT2 : 0,01 € (1 000 vis à 10 €).
  for i in 1..5 loop
    perform pg_temp.achat(e, 'X', 'X-T' || i, v_j - 70 + 10 * i, jsonb_build_array(pg_temp.ligne('REF-VT', 'Vis', 1000, 12.30)));
  end loop;
  perform pg_temp.achat(e, 'Y', 'Y-T1', v_j - 65, jsonb_build_array(pg_temp.ligne('REF-VT2', 'Vis', 1000, 10)));
  foreach r in array array['X:REF-Q', 'Y:REF-R', 'X:REF-P', 'Y:REF-P2', 'X:REF-VIS', 'Y:REF-VIS2', 'X:REF-VT', 'Y:REF-VT2'] loop
    perform pg_temp.art(e, split_part(r, ':', 1), split_part(r, ':', 2));
  end loop;
  g := public.creer_article_reference('Groupe H', 'u', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-Q'), g, 1, q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-R'), g, 1, q);
  g := public.creer_article_reference('Groupe K', 'kg', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-P'), g, 3, q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-P2'), g, 3, q);
  g := public.creer_article_reference('Vis à l''unité', 'u', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-VIS'), g, 3000, q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-VIS2'), g, 3000, q);
  g := public.creer_article_reference('Vis T', 'u', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-VT'), g, 1, q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-VT2'), g, 1, q);
end $$;
-- CS-2d : les espaces du test 47 (mêmes dates), plus un espace dont l'achat le plus ancien est un article SANS groupe ; CS-2g : un espace sur 18 mois.
do $$
declare v_j date := (select j from jour); d dates;
begin
  select * into d from dates;
  perform pg_temp.jeu('espace-c', 'carl-marqc@exemple.test', '748003', d.d6, 30, 60, null);                              -- 6 mois
  perform pg_temp.jeu('espace-d', 'dina-marqd@exemple.test', '748004', v_j - 200, 30, 60, (v_j - interval '30 months')::date); -- 30 mois → 24
  perform pg_temp.jeu('espace-e', 'emma-marqe@exemple.test', '748005', d.d6_1, 30, 60, null);                            -- fraction de mois
  perform pg_temp.jeu('espace-f', 'fred-marqf@exemple.test', '748006', v_j - 10, 5, 8, null);                            -- 10 jours → 3
  perform pg_temp.jeu('espace-g', 'gina-marqg@exemple.test', '748007', v_j - 200, 30, 60, d.debut24);                    -- 1er jour de la fenêtre
  perform pg_temp.jeu('espace-h', 'hugo-marqh@exemple.test', '748008', v_j - 100, 30, 60, d.d6);                         -- V (sans groupe) le plus ancien
  perform pg_temp.jeu('espace-i', 'ines-marqi@exemple.test', '748009', d.d18, 30, 60, null);                             -- 18 mois (CS-2g)
end $$;

-- P-3 : espace-t : trois fournisseurs au MÊME prix moyen dans un groupe (départage par le nom en tri français puis l'identifiant), un plus cher, un article seul
-- dans son groupe, un article sans groupe.
do $$
declare v_j date := (select j from jour); e text := 'espace-t'; q text := 'tina-marqt@exemple.test'; g uuid; r text;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'E', 'Éclair', '7480091');
  perform pg_temp.four(e, 'F', 'Falaise', '7480092');
  perform pg_temp.four(e, 'D', 'Dune', '7480093');
  perform pg_temp.four(e, 'Z', 'Zinc', '7480094');
  foreach r in array array['E', 'F', 'D'] loop
    perform pg_temp.achat(e, r, r || '-1', v_j - 100, jsonb_build_array(pg_temp.ligne('REF-' || r, 'Produit ' || r, 10, 900)));
    perform pg_temp.achat(e, r, r || '-2', v_j - 20, jsonb_build_array(pg_temp.ligne('REF-' || r, 'Produit ' || r, 10, 1100)));
  end loop;
  perform pg_temp.achat(e, 'Z', 'Z-1', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-Z', 'Produit Z', 10, 2000), pg_temp.ligne('REF-SEUL', 'Produit seul', 2, 300),
                                                                   pg_temp.ligne('REF-SANS', 'Produit sans groupe', 2, 300)));
  perform pg_temp.art(e, 'E', 'REF-E'); perform pg_temp.art(e, 'F', 'REF-F'); perform pg_temp.art(e, 'D', 'REF-D');
  perform pg_temp.art(e, 'Z', 'REF-Z'); perform pg_temp.art(e, 'Z', 'REF-SEUL');
  g := public.creer_article_reference('Groupe T', 'u', q);
  foreach r in array array['REF-E', 'REF-F', 'REF-D', 'REF-Z'] loop perform public.valider_rapprochement(pg_temp.id(e || '/' || r), g, 1, q); end loop;
  g := public.creer_article_reference('Groupe seul', 'u', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-SEUL'), g, 1, q);
end $$;

-- ------------------------------------------------------------------ CS-7 : vitesse (espace-v : 3 fournisseurs × 104 factures × 6 lignes, par lots, puis 50 groupes)
set role porte;
select pg_temp.entrer('espace-v', 'vera-marqv@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 3) s cross join generate_series(0, 3) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
-- Les groupes : l'article n° a de chaque fournisseur dans le groupe n° a (coefficient 1).
do $$
declare a int; s int; g uuid; v uuid; q text := 'vera-marqv@exemple.test';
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
-- ------------------------------------------------------------------ La photo : chaque ligne des vues, espace par espace, sous le rôle porte
create temp table photo (quand text, vue text, espace text, ligne text);
grant select, insert on photo to public;
create or replace function pg_temp.photographier(p_quand text) returns void language plpgsql as $$
declare e text; v text;
begin
  foreach e in array array['espace-a', 'espace-b', 'espace-c', 'espace-d', 'espace-e', 'espace-f', 'espace-g', 'espace-h', 'espace-i', 'espace-t', 'espace-v'] loop
    perform pg_temp.entrer(e, 'photo@exemple.test');
    foreach v in array array['v_hausses_cartes', 'v_hausses_surcout_lignes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_fournisseurs',
                             'v_hausses_surcout_mois', 'v_negociations', 'v_negociations_totaux'] loop
      execute format('insert into photo select %L, %L, %L, to_jsonb(x)::text from public.%I x', p_quand, v, e, v);
    end loop;
  end loop;
end $$;
create temp table def_226 as
  select c.relname, pg_get_viewdef(c.oid) as texte, c.reloptions::text as options, c.relacl::text as droits,
         (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attcollation, ',' order by a.attnum) from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0) as colonnes
    from pg_class c where c.oid in ('public.v_hausses_cartes'::regclass, 'public.v_hausses_surcout_lignes'::regclass);
grant select on def_226 to public;
create or replace function pg_temp.comparer(p_quoi text) returns void language plpgsql as $$
declare v_ecarts int;
begin
  select count(*) into v_ecarts from (
    select vue, espace, ligne from photo group by vue, espace, ligne
    having count(*) filter (where quand = 'avant') <> count(*) filter (where quand = 'apres')) x;
  perform pg_temp.egal(v_ecarts, 0, 'P-2 ' || p_quoi || ' : mêmes lignes, mêmes valeurs');
end $$;
grant execute on function pg_temp.photographier(text), pg_temp.comparer(text) to public;

set role porte;
select pg_temp.photographier('apres');
reset role;
\ir ../scripts/226-revenir.sql
set role porte;
select pg_temp.photographier('avant');
reset role;
do $$
begin
  -- P-1
  perform pg_temp.egal((select count(*)::int from def_226 d join pg_class c on c.relname = d.relname and c.relnamespace = 'public'::regnamespace
                         where d.options = c.reloptions::text and d.droits = c.relacl::text
                           and d.colonnes = (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attcollation, ',' order by a.attnum)
                                               from pg_attribute a where a.attrelid = c.oid and a.attnum > 0)), 2, 'P-1 : colonnes, types, options et droits inchangés');
  -- Le jeu n'est pas vide : sans lignes, l'égalité ne prouverait rien.
  perform pg_temp.egal((select count(*) > 500 from photo where quand = 'avant' and vue = 'v_hausses_surcout_lignes'), true, 'P-2 : assez de lignes de calcul');
  perform pg_temp.egal((select count(*) > 100 from photo where quand = 'avant' and vue = 'v_hausses_cartes'), true, 'P-2 : assez de cartes');
  perform pg_temp.egal((select count(*) > 0 from photo where quand = 'avant' and espace = 'espace-t' and vue = 'v_hausses_surcout_lignes'), true, 'P-3 : espace-t a un surcoût');
end $$;
select pg_temp.comparer('24 mois');

-- ------------------------------------------------------------------ Période de 12 mois
delete from photo;
set role porte;
do $$
declare e text;
begin
  foreach e in array array['espace-a', 'espace-d', 'espace-g', 'espace-i', 'espace-t', 'espace-v'] loop
    perform pg_temp.entrer(e, 'photo@exemple.test');
    perform public.regler_periode_achats(12, 'photo@exemple.test');
  end loop;
end $$;
reset role;
set role porte;
select pg_temp.photographier('avant');
reset role;
\ir ../migrations/226_surcout_plus_rapide.sql
set role porte;
select pg_temp.photographier('apres');
-- P-4
select pg_temp.entrer('', '');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes) + (select count(*)::int from public.v_hausses_cartes), 0, 'P-4 : sans espace, rien');
end $$;
reset role;
select pg_temp.comparer('12 mois');
-- P-5
\ir ../migrations/226_surcout_plus_rapide.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from def_226 where texte = pg_get_viewdef(('public.' || relname)::regclass)), 2, 'P-5 : 226 rejouée, mêmes textes');
end $$;
