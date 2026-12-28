-- 48 : « voir le calcul » du surcoût sur un an, en DEUX montants (migration 047, C12, décisions de Jérôme du 01/12/2026).
-- Données INVENTÉES (espaces espace-a … espace-i et espace-v ; e-mails @exemple.test). Factures datées PAR RAPPORT AU JOUR (table « jour ») ; les chiffres
-- ronds des dessins sont vérifiés tels quels quand le jour du mois est entre 1 et 28 (9 mois pile), sinon par la formule (jamais faux le 29, 30 ou 31).
-- (a) « au dernier prix » = v_hausses_cartes de 046, inchangé ; (b) « au prix moyen » = (prix moyen − prix moyen du moins cher au prix moyen) × quantité × 12 ÷ mois couverts.
-- CS-1  : structure des deux vues (colonnes, ordre, types), security_invoker, droits des 3 rôles (jamais public, jamais d'écriture) ; v_hausses_cartes = 046.
-- CS-2  : l'exemple des dessins (espace-a, groupe « Bloc béton 20 ») : Vert 80 u. à 95 € puis 20 u. à 90 € (dernier achat) ; Bleu 150 u. à 100 € ;
--         Rouge 90 u. à 97 € ; 9 mois couverts. (a) Bleu 10 € / 1 500 € / 2 000 €, Rouge 7 € / 630 € / 840 € ; (b) prix moyens Vert 94, Bleu 100,
--         Rouge 97 ; Bleu 6 € / 900 € / 1 200 €, Rouge 3 € / 270 € / 360 € ; groupe (a) 2 840 €, (b) 1 560 € ; Vert (le moins cher des deux) : aucune ligne.
-- CS-2b : moyennes non décimales finies (100/3 € → 33,3333 ; écart = différence des prix arrondis) ; coefficient 3 (quantité affichée 0,333333, calcul
--         sur 1/3) ; coefficient 3 000 (boîte de 3 000 vis : quantité non nulle dans le calcul, surcout_ligne non nul, Σ lignes = total) ; la somme de
--         quantités nulle n'existe pas dans v_td_prix_lignes (quantité > 0) : la garde « nullif » est vérifiée dans le texte de la vue.
-- CS-2c : (a) honnête, borne absolue (prix arrondis à 4 décimales, lignes arrondies au centime, mois à 2 décimales), avec un cas « vis à 0,0123 € » ;
--         (b) exact : surcout_an_moyen = round(surcout_periode_moyen × 12 ÷ mois_couverts, 2).
-- CS-2d : les mois recopiés de 046 redonnent surcout_an au centime pour chaque carte : 6 mois, 30 mois (÷ 24), fraction de mois, 10 jours (÷ 3), achat
--         du 1er jour de la fenêtre (÷ 24, puis ÷ 12 en 12 mois) et un espace dont l'achat le plus ancien est un article SANS groupe (il compte).
-- CS-2e : le moins cher change entre (a) et (b) : D a le dernier prix le plus bas, E le prix moyen le plus bas ; E a (a) sans (b), D a (b) sans (a).
-- CS-2f : promo (le dernier prix du moins cher plus bas que sa moyenne) : (a) > (b) pour Bleu et Rouge.
-- CS-2g : période réglée à 12 puis 24 mois : (b) suit la même fenêtre et les mêmes mois couverts que (a) (rien de rangé d'avance) ; une ligne hors période
--         n'est pas dans le détail.
-- CS-3  : pour chaque article : Σ surcout_ligne = surcout_periode, Σ surcout_ligne_moyen = surcout_periode_moyen, Σ montant_ht = montant_periode (exact) ;
--         Σ quantités affichées = quantite_periode à 0,000001 × nombre de lignes près ; la somme par fournisseur et par mois (idée 33) retombe sur les totaux.
-- CS-3b : lignes écartées comme dans les cartes : facture refusée, de test, à 0 €, datée dans le futur, hors période ; pas de ligne pour un article sans
--         (a) ni (b) ; la garde « Fournisseur sans nom » (un nom vide est refusé par la table : vérifiée dans le texte de la vue).
-- CS-4  : isolement par espace ; sans espace : rien.
-- CS-5  : 047 rejouée : identique (vues, droits, les autres vues).
-- CS-6  : retours arrière (chaque refus dans begin … rollback) : avec 047, 046-revenir refuse (« 047 est installée ») et 044-revenir refuse (« 046 est
--         installée ») ; tout reste intact. 047-revenir retire les deux vues, v_hausses_cartes intacte ; rejoué : rien ; 046-revenir passe ensuite ; 047 rejouée :
--         tout revient.
-- CS-7  : vitesse, sur le jeu à volume du test 45 (espace-v, avec des groupes) : chaque lecture, sans filtre et filtrée sur un article, en moins de 2 s
--         (délai de la porte : 10 s) ; la CTE couverture exécutée une fois par lecture.
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
-- 226 (surcoût plus rapide, 26/12/2026) a refait v_hausses_cartes et v_hausses_surcout_lignes : 226-revenir d'abord (ce test prouve les textes d'avant ; 226 est prouvée par le test 226).
\ir ../scripts/226-revenir.sql
-- 051 (prix de référence, 02/12/2026) a refait v_hausses_etat et v_negociations : on repart de la base d'AVANT 051 (ce test prouve les migrations
-- d'avant ; le comportement avec 051 est prouvé par le test 52). 043-revenir, 044-revenir et 048-revenir refusent tant que 051 est là.
-- 052 (« À négocier », 03/12/2026) refait ces vues et fonctions à son tour : 052-revenir d'abord, pour repartir de la base de 051 (le comportement avec 052 est prouvé par le test 53).
-- 053 (note de suivi, 03/12/2026) a refait la garde de decisions_hausses : 053-revenir d'abord (052-revenir refuse tant que 053 est là).
-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord, pour repartir de la base d'avant 060.
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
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
set lock_timeout = '20s';
set statement_timeout = '120s';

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

-- ------------------------------------------------------------------ L'état de départ (047 installée), pour CS-1, CS-5 et CS-6
create temp table def_depart as
  select pg_get_viewdef('public.v_hausses_cartes'::regclass) as cartes,
         pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) as lignes,
         pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) as calcul,
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where oid in ('public.v_hausses_surcout_lignes'::regclass, 'public.v_hausses_calcul_surcout'::regclass, 'public.v_hausses_cartes'::regclass)) as droits,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_hausses_surcout_lignes', 'v_hausses_calcul_surcout')) as autres_vues;
grant select on def_depart to public;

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

-- ------------------------------------------------------------------ CS-1 : structure et droits
do $$
declare v_vue text;
begin
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_surcout_lignes'::regclass and attnum > 0),
    'article_fournisseur_id:uuid,article_reference_id:uuid,fournisseur_id:uuid,fournisseur:text,ligne_id:uuid,facture_id:uuid,numero:text,date_prix:date,'
    || 'quantite:numeric,montant_ht:numeric,unite:text,ecart_unitaire:numeric,surcout_ligne:numeric,ecart_unitaire_moyen:numeric,surcout_ligne_moyen:numeric,'
    || 'article_moins_cher_id:uuid,article_moins_cher_moyen_id:uuid,periode_mois:integer,mois_couverts:numeric,quantite_periode:numeric,fournisseur_moins_cher:text,'
    || 'prix_dernier:numeric,date_dernier:date,prix_moins_cher:numeric,date_moins_cher:date,surcout_an:numeric,prix_moyen:numeric,fournisseur_moins_cher_moyen:text,'
    || 'montant_periode_moins_cher_moyen:numeric,quantite_periode_moins_cher_moyen:numeric,prix_moyen_moins_cher:numeric',
    'CS-1 : colonnes de v_hausses_surcout_lignes (les 17 de l''idée 33 d''abord, dans l''ordre)');
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_calcul_surcout'::regclass and attnum > 0),
    'article_fournisseur_id:uuid,article_reference_id:uuid,fournisseur_id:uuid,fournisseur:text,quantite_periode:numeric,montant_periode:numeric,'
    || 'nb_achats_periode:integer,periode_mois:integer,mois_couverts:numeric,article_moins_cher_id:uuid,fournisseur_moins_cher:text,prix_dernier:numeric,'
    || 'date_dernier:date,prix_moins_cher:numeric,date_moins_cher:date,ecart_unitaire:numeric,surcout_periode:numeric,surcout_an:numeric,prix_moyen:numeric,'
    || 'article_moins_cher_moyen_id:uuid,fournisseur_moins_cher_moyen:text,montant_periode_moins_cher_moyen:numeric,quantite_periode_moins_cher_moyen:numeric,'
    || 'prix_moyen_moins_cher:numeric,ecart_unitaire_moyen:numeric,surcout_periode_moyen:numeric,surcout_an_moyen:numeric,unite:text',
    'CS-1 : colonnes de v_hausses_calcul_surcout');
  foreach v_vue in array array['v_hausses_surcout_lignes', 'v_hausses_calcul_surcout'] loop
    perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = v_vue and 'security_invoker=true' = any (reloptions)), 1,
                         'CS-1 : ' || v_vue || ' en security_invoker');
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || v_vue, 'SELECT') and has_table_privilege('robot_reflets', 'public.' || v_vue, 'SELECT')
                         and has_table_privilege('indicateurs', 'public.' || v_vue, 'SELECT'), true, 'CS-1 : ' || v_vue || ', les trois rôles lisent');
    perform pg_temp.egal(has_table_privilege('public', 'public.' || v_vue, 'SELECT') or has_table_privilege('porte', 'public.' || v_vue, 'INSERT')
                         or has_table_privilege('porte', 'public.' || v_vue, 'UPDATE') or has_table_privilege('robot_reflets', 'public.' || v_vue, 'INSERT'), false,
                         'CS-1 : ' || v_vue || ', ni public, ni écriture');
  end loop;
  -- v_hausses_cartes : celle de 046, mêmes colonnes (047 n'y touche pas).
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass) ~ 'couverture', true, 'CS-1 : v_hausses_cartes est celle de 046');
  perform pg_temp.egal((select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
                         where attrelid = 'public.v_hausses_cartes'::regclass and attnum > 0),
    'article_fournisseur_id:uuid,periode_mois:integer,article_reference_id:uuid,prix_dernier:numeric,date_dernier:date,quantite_periode:numeric,'
    || 'montant_periode:numeric,nb_achats_periode:integer,article_moins_cher_id:uuid,fournisseur_moins_cher_id:uuid,fournisseur_moins_cher:text,'
    || 'prix_moins_cher:numeric,date_moins_cher:date,ecart_moins_cher_pct:numeric,surcout_an:numeric', 'CS-1 : v_hausses_cartes, colonnes de 044 et 046');
  -- CS-2b et CS-3b : les gardes écrites dans la vue (cas impossibles par les données : quantité ≤ 0 écartée par v_td_prix_lignes, nom vide refusé par la table).
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) ~* 'nullif\(sum\(([a-z_0-9]+\.)?quantite\)', true, 'CS-2b : prix moyen avec nullif (somme nulle → vide)');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) ~ 'Fournisseur sans nom', true, 'CS-3b : la garde « Fournisseur sans nom »');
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

-- ------------------------------------------------------------------ CS-2, CS-2e, CS-2f, CS-3b : espace-a
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare e text := 'espace-a'; m numeric := (select m9 from dates); exact boolean := (select dj from jour) <= 28;
begin
  perform pg_temp.egal(public.periode_mois(), 24, 'CS-2 : 24 mois sans réglage');
  -- CS-3b : les quatre factures écartées sont là, sans aucune ligne dans le détail ; Vert (le moins cher des deux montants) et N (sans groupe) : aucune ligne.
  perform pg_temp.egal((select count(*)::int from public.factures where id in (pg_temp.id(e || '/F_REFUS'), pg_temp.id(e || '/F_TEST'), pg_temp.id(e || '/F_ZERO'),
                         pg_temp.id(e || '/F_FUTUR'))), 4, 'CS-3b : les quatre factures existent');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes where facture_id in (pg_temp.id(e || '/F_REFUS'), pg_temp.id(e || '/F_TEST'),
                         pg_temp.id(e || '/F_ZERO'), pg_temp.id(e || '/F_FUTUR'))), 0, 'CS-3b : refusée, de test, à 0 €, du futur : aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes where article_fournisseur_id in (pg_temp.id(e || '/REF-VERT'), pg_temp.id(e || '/REF-N'))), 0,
                       'CS-3b : Vert (le moins cher) et N (sans groupe) : aucune ligne');
  -- CS-2 : les mois couverts (9).
  perform pg_temp.egal(pg_temp.c(e, 'REF-BLEU', 'mois_couverts'), round(m, 2), 'CS-2 : 9 mois couverts');
  if exact then perform pg_temp.egal(pg_temp.c(e, 'REF-BLEU', 'mois_couverts'), 9.00, 'CS-2 : 9 mois pile'); end if;
  -- CS-2 (a) Bleu : 100 € − 90 € = 10 € ; 150 × 10 = 1 500 € ; × 12 ÷ 9 = 2 000 €.
  perform pg_temp.egal(pg_temp.t(e, 'REF-BLEU', 'fournisseur') || ' / ' || pg_temp.t(e, 'REF-BLEU', 'fournisseur_moins_cher'), 'Fournisseur Bleu / Fournisseur Vert',
                       'CS-2 : Bleu comparé à Vert au dernier prix');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-BLEU', 'prix_dernier'), pg_temp.c(e, 'REF-BLEU', 'prix_moins_cher'), pg_temp.c(e, 'REF-BLEU', 'ecart_unitaire'),
                             pg_temp.c(e, 'REF-BLEU', 'quantite_periode'), pg_temp.c(e, 'REF-BLEU', 'montant_periode'), pg_temp.c(e, 'REF-BLEU', 'nb_achats_periode'),
                             pg_temp.c(e, 'REF-BLEU', 'surcout_periode')],
                       array[100, 90, 10, 150, 15000, 3, 1500]::numeric[], 'CS-2 : Bleu (a), prix, écart, quantité, dépense, achats, 1 500 €');
  perform pg_temp.egal(pg_temp.c(e, 'REF-BLEU', 'surcout_an'), round(150 * 10 * 12 / m, 2), 'CS-2 : Bleu (a) sur un an');
  -- CS-2 (b) Bleu : prix moyens 15 000 ÷ 150 = 100 € et 9 400 ÷ 100 = 94 € ; 6 € ; 900 € ; 1 200 €.
  perform pg_temp.egal(pg_temp.t(e, 'REF-BLEU', 'fournisseur_moins_cher_moyen') || ' / ' || pg_temp.t(e, 'REF-BLEU', 'article_moins_cher_moyen_id'),
                       'Fournisseur Vert / ' || pg_temp.id(e || '/REF-VERT'), 'CS-2 : Bleu comparé à Vert au prix moyen');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-BLEU', 'prix_moyen'), pg_temp.c(e, 'REF-BLEU', 'montant_periode_moins_cher_moyen'),
                             pg_temp.c(e, 'REF-BLEU', 'quantite_periode_moins_cher_moyen'), pg_temp.c(e, 'REF-BLEU', 'prix_moyen_moins_cher'),
                             pg_temp.c(e, 'REF-BLEU', 'ecart_unitaire_moyen'), pg_temp.c(e, 'REF-BLEU', 'surcout_periode_moyen')],
                       array[100, 9400, 100, 94, 6, 900]::numeric[], 'CS-2 : Bleu (b), 100 € contre 94 €, 6 €, 900 €');
  perform pg_temp.egal(pg_temp.c(e, 'REF-BLEU', 'surcout_an_moyen'), round(900 * 12 / round(m, 2), 2), 'CS-2 : Bleu (b) sur un an');
  -- CS-2 Rouge : (a) 97 − 90 = 7 € ; 630 € ; 840 € ; (b) 97 − 94 = 3 € ; 270 € ; 360 €.
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-ROUGE', 'ecart_unitaire'), pg_temp.c(e, 'REF-ROUGE', 'surcout_periode'), pg_temp.c(e, 'REF-ROUGE', 'prix_moyen'),
                             pg_temp.c(e, 'REF-ROUGE', 'ecart_unitaire_moyen'), pg_temp.c(e, 'REF-ROUGE', 'surcout_periode_moyen')],
                       array[7, 630, 97, 3, 270]::numeric[], 'CS-2 : Rouge, 7 € / 630 € et 3 € / 270 €');
  perform pg_temp.egal(pg_temp.c(e, 'REF-ROUGE', 'surcout_an'), round(90 * 7 * 12 / m, 2), 'CS-2 : Rouge (a) sur un an');
  perform pg_temp.egal(pg_temp.c(e, 'REF-ROUGE', 'surcout_an_moyen'), round(270 * 12 / round(m, 2), 2), 'CS-2 : Rouge (b) sur un an');
  -- CS-2 : le groupe (somme des montants de la base, jamais recalculée).
  perform pg_temp.egal((select sum(surcout_an) from public.v_hausses_calcul_surcout where article_reference_id = pg_temp.id(e || '/G')), round(1500 * 12 / m, 2) + round(630 * 12 / m, 2),
                       'CS-2 : groupe (a)');
  perform pg_temp.egal((select sum(surcout_an_moyen) from public.v_hausses_calcul_surcout where article_reference_id = pg_temp.id(e || '/G')),
                       round(900 * 12 / round(m, 2), 2) + round(270 * 12 / round(m, 2), 2), 'CS-2 : groupe (b)');
  if exact then
    perform pg_temp.egal(array[pg_temp.c(e, 'REF-BLEU', 'surcout_an'), pg_temp.c(e, 'REF-BLEU', 'surcout_an_moyen'), pg_temp.c(e, 'REF-ROUGE', 'surcout_an'),
                               pg_temp.c(e, 'REF-ROUGE', 'surcout_an_moyen')], array[2000, 1200, 840, 360]::numeric[], 'CS-2 : 2 000 €, 1 200 €, 840 €, 360 € (les dessins)');
    perform pg_temp.egal((select array[sum(surcout_an), sum(surcout_an_moyen)] from public.v_hausses_calcul_surcout where article_reference_id = pg_temp.id(e || '/G')),
                         array[2840, 1560]::numeric[], 'CS-2 : groupe 2 840 € et 1 560 € (les dessins)');
  end if;
  -- CS-2 : le détail de Bleu : 3 achats, unité de référence (m²), 50 × 10 = 500 € et 50 × 6 = 300 € par achat.
  perform pg_temp.egal((select string_agg(numero || ':' || quantite || ' ' || unite || ':' || surcout_ligne || ':' || surcout_ligne_moyen, ' | ' order by date_prix)
                          from public.v_hausses_surcout_lignes where article_fournisseur_id = pg_temp.id(e || '/REF-BLEU')),
                       'B-1:50.000000 m2:500.00:300.00 | B-2:50.000000 m2:500.00:300.00 | B-3:50.000000 m2:500.00:300.00', 'CS-2 : le détail de Bleu');
  perform pg_temp.egal((select bool_and(fournisseur = 'Fournisseur Bleu' and fournisseur_id = pg_temp.id(e || '/FO_BLEU') and article_moins_cher_id = pg_temp.id(e || '/REF-VERT')
                                        and article_moins_cher_moyen_id = pg_temp.id(e || '/REF-VERT'))
                          from public.v_hausses_surcout_lignes where article_fournisseur_id = pg_temp.id(e || '/REF-BLEU')), true, 'CS-2 : fournisseur de l''article et moins chers sur chaque ligne');
  -- CS-2f : promo chez Vert (dernier prix 90 € sous sa moyenne de 94 €) : (a) > (b).
  perform pg_temp.egal(pg_temp.c(e, 'REF-BLEU', 'surcout_an') > pg_temp.c(e, 'REF-BLEU', 'surcout_an_moyen')
                       and pg_temp.c(e, 'REF-ROUGE', 'surcout_an') > pg_temp.c(e, 'REF-ROUGE', 'surcout_an_moyen'), true, 'CS-2f : promo, (a) > (b)');
  -- CS-2e : D dernier prix 80 € (le moins cher en (a)), moyenne 100 € ; E dernier prix 94 €, moyenne 92 € (le moins cher en (b)) ; F 100 € et 100 €.
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-D', 'ecart_unitaire'), pg_temp.c(e, 'REF-D', 'surcout_periode'), pg_temp.c(e, 'REF-D', 'surcout_an')], array[null, null, null]::numeric[],
                       'CS-2e : D est le moins cher au dernier prix : pas de (a)');
  perform pg_temp.egal(pg_temp.t(e, 'REF-D', 'article_moins_cher_id'), null, 'CS-2e : D, aucun moins cher en (a)');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-D', 'prix_moyen'), pg_temp.c(e, 'REF-D', 'prix_moyen_moins_cher'), pg_temp.c(e, 'REF-D', 'ecart_unitaire_moyen'),
                             pg_temp.c(e, 'REF-D', 'surcout_periode_moyen')], array[100, 92, 8, 160]::numeric[], 'CS-2e : D a (b) sans (a), comparé à E');
  perform pg_temp.egal(pg_temp.t(e, 'REF-D', 'article_moins_cher_moyen_id'), pg_temp.id(e || '/REF-E')::text, 'CS-2e : D comparé à E au prix moyen');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-E', 'ecart_unitaire'), pg_temp.c(e, 'REF-E', 'surcout_periode')], array[14, 280]::numeric[], 'CS-2e : E a (a), comparé à D');
  perform pg_temp.egal(pg_temp.t(e, 'REF-E', 'article_moins_cher_id'), pg_temp.id(e || '/REF-D')::text, 'CS-2e : E comparé à D au dernier prix');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-E', 'ecart_unitaire_moyen'), pg_temp.c(e, 'REF-E', 'surcout_periode_moyen'), pg_temp.c(e, 'REF-E', 'surcout_an_moyen')],
                       array[null, null, null]::numeric[], 'CS-2e : E est le moins cher au prix moyen : pas de (b)');
  perform pg_temp.egal(pg_temp.t(e, 'REF-E', 'article_moins_cher_moyen_id'), pg_temp.id(e || '/REF-E')::text, 'CS-2e : E, son propre moins cher au prix moyen (« 0 € (le moins cher) »)');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-F', 'ecart_unitaire'), pg_temp.c(e, 'REF-F', 'surcout_periode'), pg_temp.c(e, 'REF-F', 'ecart_unitaire_moyen'),
                             pg_temp.c(e, 'REF-F', 'surcout_periode_moyen')], array[20, 200, 8, 80]::numeric[], 'CS-2e : F, (a) contre D, (b) contre E');
  perform pg_temp.controles('espace-a');
end $$;

-- ------------------------------------------------------------------ CS-2b, CS-2c : espace-b
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$
declare e text := 'espace-b';
begin
  perform pg_temp.egal(pg_temp.c(e, 'REF-Q', 'mois_couverts'), 3.00, 'CS-2b : tout sur moins de 3 mois : 3 mois couverts');
  -- Q : 100/3 → 33,3333 ; écart (b) = 33,3333 − 30 = 3,3333 ; chaque achat 1 × 3,3333 = 3,33 ; 9,99 € ; (a) 33,34 − 30 = 3,34 × 3 = 10,02 €.
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-Q', 'prix_moyen'), pg_temp.c(e, 'REF-Q', 'ecart_unitaire_moyen'), pg_temp.c(e, 'REF-Q', 'surcout_periode_moyen'),
                             pg_temp.c(e, 'REF-Q', 'surcout_an_moyen'), pg_temp.c(e, 'REF-Q', 'ecart_unitaire'), pg_temp.c(e, 'REF-Q', 'surcout_periode')],
                       array[33.3333, 3.3333, 9.99, 39.96, 3.34, 10.02]::numeric[], 'CS-2b : 100/3 € arrondi à 33,3333, écart des prix arrondis, lignes au centime');
  perform pg_temp.egal((select string_agg(surcout_ligne_moyen::text, ',' order by date_prix) from public.v_hausses_surcout_lignes where article_fournisseur_id = pg_temp.id(e || '/REF-Q')),
                       '3.33,3.33,3.33', 'CS-2b : Q, 3,33 € par achat');
  -- P, coefficient 3 : quantité affichée 0,333333, mais le calcul se fait sur 1/3 : 1/3 × 30 000 = 10 000,00 € (et non 0,333333 × 30 000 = 9 999,99 €).
  perform pg_temp.egal((select quantite || ' ' || unite || ':' || surcout_ligne || ':' || surcout_ligne_moyen from public.v_hausses_surcout_lignes
                         where article_fournisseur_id = pg_temp.id(e || '/REF-P')), '0.333333 kg:10000.00:10000.00', 'CS-2b : coefficient 3, calcul sur 1/3');
  perform pg_temp.egal(pg_temp.t(e, 'REF-P', 'unite') || ' / ' || pg_temp.t(e, 'REF-VIS', 'unite') || ' / ' || pg_temp.t(e, 'REF-Q', 'unite'), 'kg / u / u',
                       'CS-2b : l''unité du calcul (v_hausses_calcul_surcout) = l''unité de référence du groupe (kg pour P, u pour VIS et Q)');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-P', 'quantite_periode'), pg_temp.c(e, 'REF-P', 'prix_dernier'), pg_temp.c(e, 'REF-P', 'prix_moyen'),
                             pg_temp.c(e, 'REF-P', 'ecart_unitaire')], array[0.333333, 60000, 60000, 30000]::numeric[], 'CS-2b : coefficient 3, prix en unité de référence');
  -- VIS, coefficient 3 000 : 1 boîte = 1/3 000 de vis de référence : quantité non nulle dans le calcul, surcoût de la ligne 1/3 000 × 3 000 = 1,00 €.
  perform pg_temp.egal((select quantite || ' ' || unite || ':' || surcout_ligne || ':' || surcout_ligne_moyen from public.v_hausses_surcout_lignes
                         where article_fournisseur_id = pg_temp.id(e || '/REF-VIS')), '0.000333 u:1.00:1.00', 'CS-2b : coefficient 3 000, surcoût non nul');
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-VIS', 'surcout_periode'), pg_temp.c(e, 'REF-VIS', 'surcout_periode_moyen')], array[1, 1]::numeric[], 'CS-2b : coefficient 3 000, Σ lignes = total');
  -- La vis à 0,0123 € : écart 0,0023 € ; 1 000 × 0,0023 = 2,30 € par achat ; 11,50 € sur la période ; × 12 ÷ 3 = 46,00 €.
  perform pg_temp.egal(array[pg_temp.c(e, 'REF-VT', 'prix_dernier'), pg_temp.c(e, 'REF-VT', 'ecart_unitaire'), pg_temp.c(e, 'REF-VT', 'surcout_periode'), pg_temp.c(e, 'REF-VT', 'surcout_an'),
                             pg_temp.c(e, 'REF-VT', 'surcout_an_moyen')], array[0.0123, 0.0023, 11.50, 46.00, 46.00]::numeric[], 'CS-2c : la vis à 0,0123 €');
  perform pg_temp.controles('espace-b');
end $$;

-- ------------------------------------------------------------------ CS-2d : les mois recopiés de 046, espace par espace
do $$
declare d dates;
begin
  select * into d from dates;
  perform pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
  perform pg_temp.mois('espace-c (6 mois)', d.m6);
  perform pg_temp.egal(pg_temp.c('espace-c', 'REF-A', 'surcout_an_moyen'), round(50 * 5 * 12 / round(d.m6, 2), 2), 'CS-2d : espace-c, (b) de A');
  perform pg_temp.controles('espace-c');
  perform pg_temp.entrer('espace-d', 'dina-marqd@exemple.test');
  perform pg_temp.mois('espace-d (30 mois de données)', 24);
  perform pg_temp.egal(array[pg_temp.c('espace-d', 'REF-A', 'surcout_an'), pg_temp.c('espace-d', 'REF-A', 'surcout_an_moyen')], array[250, 125]::numeric[],
                       'CS-2d : espace-d, ÷ 24 : 250 € et 125 €');
  perform pg_temp.controles('espace-d');
  perform pg_temp.entrer('espace-e', 'emma-marqe@exemple.test');
  perform pg_temp.mois('espace-e (fraction de mois)', d.m6_1);
  perform pg_temp.controles('espace-e');
  perform pg_temp.entrer('espace-f', 'fred-marqf@exemple.test');
  perform pg_temp.mois('espace-f (10 jours)', 3);
  perform pg_temp.egal(array[pg_temp.c('espace-f', 'REF-A', 'surcout_an'), pg_temp.c('espace-f', 'REF-A', 'surcout_an_moyen')], array[2000, 1000]::numeric[],
                       'CS-2d : espace-f, 3 mois au moins : 2 000 € et 1 000 €');
  perform pg_temp.controles('espace-f');
  perform pg_temp.entrer('espace-g', 'gina-marqg@exemple.test');
  perform pg_temp.mois('espace-g (1er jour de la fenêtre)', 24);
  perform pg_temp.regler_periode('espace-g', 12);
  perform pg_temp.mois('espace-g en 12 mois', 12);
  perform pg_temp.controles('espace-g en 12 mois');
  perform pg_temp.regler_periode('espace-g', 24);
  perform pg_temp.entrer('espace-h', 'hugo-marqh@exemple.test');
  -- L'achat le plus ancien (V, il y a 6 mois) n'a pas de groupe : il compte quand même (comme dans 046) : 6 mois, et non les 100 jours de A.
  perform pg_temp.mois('espace-h (le plus ancien achat sans groupe)', d.m6);
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes where article_fournisseur_id = pg_temp.id('espace-h/REF-N')), 0, 'CS-2d : espace-h, N (sans groupe) sans ligne');
  perform pg_temp.controles('espace-h');
end $$;

-- ------------------------------------------------------------------ CS-2g : la période (12 ou 24 mois) : (b) suit (a), rien n'est rangé d'avance
select pg_temp.entrer('espace-i', 'ines-marqi@exemple.test');
do $$
declare m numeric := (select m18 from dates); v_debut12 date := ((select j from jour) - make_interval(months => 12))::date;
begin
  -- 24 mois : A acheté il y a 18 mois (25 à 100 €) et il y a 30 jours (25 à 110 €) : 18 mois couverts, prix moyen 105 €.
  perform pg_temp.mois('espace-i (24 mois)', m);
  perform pg_temp.egal(array[pg_temp.c('espace-i', 'REF-A', 'periode_mois'), pg_temp.c('espace-i', 'REF-A', 'nb_achats_periode'), pg_temp.c('espace-i', 'REF-A', 'prix_moyen'),
                             pg_temp.c('espace-i', 'REF-A', 'surcout_periode_moyen')], array[24, 2, 105, 250]::numeric[], 'CS-2g : 24 mois, 2 achats, prix moyen 105 €');
  perform pg_temp.egal(pg_temp.c('espace-i', 'REF-A', 'surcout_an_moyen'), round(250 * 12 / round(m, 2), 2), 'CS-2g : 24 mois, (b) ÷ 18 mois');
  perform pg_temp.controles('espace-i en 24 mois');
  -- 12 mois : l'achat d'il y a 18 mois sort de la fenêtre (et de la ligne de détail) ; la période est couverte : ÷ 12 ; prix moyen 110 €.
  perform pg_temp.regler_periode('espace-i', 12);
  perform pg_temp.mois('espace-i (12 mois)', 12);
  perform pg_temp.egal(array[pg_temp.c('espace-i', 'REF-A', 'periode_mois'), pg_temp.c('espace-i', 'REF-A', 'nb_achats_periode'), pg_temp.c('espace-i', 'REF-A', 'prix_moyen'),
                             pg_temp.c('espace-i', 'REF-A', 'surcout_an'), pg_temp.c('espace-i', 'REF-A', 'surcout_an_moyen')], array[12, 1, 110, 250, 250]::numeric[],
                       'CS-2g : 12 mois, 1 achat, prix moyen 110 €, 250 € et 250 €');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes where date_prix < v_debut12), 0, 'CS-3b : aucune ligne hors période');
  perform pg_temp.controles('espace-i en 12 mois');
  perform pg_temp.regler_periode('espace-i', 24);
  perform pg_temp.egal(pg_temp.c('espace-i', 'REF-A', 'nb_achats_periode'), 2::numeric, 'CS-2g : de retour à 24 mois, les 2 achats reviennent');
end $$;

-- ------------------------------------------------------------------ CS-4 : isolement par espace
do $$ begin
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes where article_fournisseur_id not in (select id from p48 where nom like 'espace-a/%' and id is not null)),
                       0, 'CS-4 : espace-a ne voit que ses lignes');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_calcul_surcout where article_fournisseur_id not in (select id from p48 where nom like 'espace-a/%' and id is not null)),
                       0, 'CS-4 : espace-a ne voit que ses articles');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_calcul_surcout), 5, 'CS-4 : espace-a, 5 articles (Bleu, Rouge, D, E, F)');
  perform pg_temp.entrer('', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_surcout_lignes) + (select count(*)::int from public.v_hausses_calcul_surcout), 0, 'CS-4 : sans espace, rien');
end $$;
reset role;

-- Les chiffres de l'espace-a, à comparer après le retour arrière (CS-6).
create temp table calcul_avant as select 'a'::text as cas, null::jsonb as lignes;
grant select, insert, update on calcul_avant to public;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
update calcul_avant set lignes = (select jsonb_agg(to_jsonb(s) order by s.article_fournisseur_id) from public.v_hausses_calcul_surcout s);
reset role;

-- ------------------------------------------------------------------ CS-5 : 047 rejouée
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/047_calcul_surcout.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass), (select lignes from def_depart), 'CS-5 : 047 rejouée, même vue des lignes');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass), (select calcul from def_depart), 'CS-5 : 047 rejouée, même vue des chiffres');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where oid in ('public.v_hausses_surcout_lignes'::regclass, 'public.v_hausses_calcul_surcout'::regclass, 'public.v_hausses_cartes'::regclass)),
                       (select droits from def_depart), 'CS-5 : mêmes droits');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname not in ('v_hausses_surcout_lignes', 'v_hausses_calcul_surcout')),
                       (select autres_vues from def_depart), 'CS-5 : les autres vues intactes');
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
set role porte;
do $$
declare v_ms numeric; v_plan jsonb; v_max numeric; v_id uuid; v_n int; v_vue text;
begin
  perform pg_temp.egal((select count(*) >= 300 from public.factures), true, 'CS-7 départ : au moins 300 factures');
  select count(*)::int into v_n from public.v_hausses_calcul_surcout;
  perform pg_temp.egal(v_n >= 30, true, 'CS-7 départ : au moins 30 articles avec un surcoût (trouvé ' || v_n || ')');
  select article_fournisseur_id into v_id from public.v_hausses_calcul_surcout order by nb_achats_periode desc, article_fournisseur_id limit 1;
  foreach v_vue in array array['v_hausses_surcout_lignes', 'v_hausses_calcul_surcout'] loop
    v_ms := pg_temp.duree(format('select * from public.%I', v_vue));
    raise notice 'CS-7 : % sans filtre en % ms', v_vue, v_ms;
    if v_ms >= 2000 then raise exception 'CS-7 : % sans filtre trop lente (% ms, attendu < 2 000)', v_vue, v_ms; end if;
    v_ms := pg_temp.duree(format('select * from public.%I where article_fournisseur_id = %L', v_vue, v_id));
    raise notice 'CS-7 : % filtrée sur un article en % ms', v_vue, v_ms;
    if v_ms >= 2000 then raise exception 'CS-7 : % filtrée trop lente (% ms, attendu < 2 000)', v_vue, v_ms; end if;
    execute format('explain (analyze, format json) select * from public.%I', v_vue) into v_plan;
    perform pg_temp.egal(v_plan::text ~ '"Subplan Name": "CTE couverture"', true, 'CS-7 : ' || v_vue || ', la CTE couverture est calculée à part (materialized)');
    select max(x::numeric) into v_max from jsonb_path_query(v_plan, 'lax $.** ? (exists (@."Subplan Name"))."Actual Loops"') x;
    perform pg_temp.egal(v_max <= 1, true, 'CS-7 : ' || v_vue || ', aucun SubPlan ni InitPlan exécuté plus d''une fois (trouvé ' || v_max || ')');
  end loop;
  perform pg_temp.controles('espace-v (volume)');
end $$;
reset role;

-- ------------------------------------------------------------------ CS-6 : retours arrière (chaque refus dans begin … rollback)
-- 046-revenir REFUSE tant que 047 est installée.
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/046-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '046-revenir : la migration 047 est installée%') as revenir46_refuse \gset
\if :revenir46_refuse
\else
do $$ begin raise exception 'CS-6 : 046-revenir.sql aurait dû refuser (047 installée)'; end $$;
\endif
-- 044-revenir REFUSE (046 est installée).
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/044-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '044-revenir : la migration 046 est installée%') as revenir44_refuse \gset
\if :revenir44_refuse
\else
do $$ begin raise exception 'CS-6 : 044-revenir.sql aurait dû refuser (046 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) = (select lignes from def_depart)
                       and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) = (select calcul from def_depart)
                       and pg_get_viewdef('public.v_hausses_cartes'::regclass) = (select cartes from def_depart), true, 'CS-6 : après les refus, les trois vues intactes');
end $$;
-- 047-revenir retire les deux vues ; v_hausses_cartes intacte ; rejoué : rien.
\ir ../scripts/047-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_surcout_lignes') is null and to_regclass('public.v_hausses_calcul_surcout') is null, true, 'CS-6 : 047-revenir retire les deux vues');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass), (select cartes from def_depart), 'CS-6 : v_hausses_cartes intacte (celle de 046)');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')), (select autres_vues from def_depart), 'CS-6 : les autres vues intactes');
end $$;
\ir ../scripts/047-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_surcout_lignes') is null and pg_get_viewdef('public.v_hausses_cartes'::regclass) = (select cartes from def_depart), true,
                       'CS-6 : 047-revenir rejoué sans 047 : rien');
end $$;
-- Sans 047, 046-revenir passe de nouveau (essai annulé).
begin;
\ir ../scripts/046-revenir.sql
do $$ begin perform pg_temp.egal(pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'couverture', true, 'CS-6 : sans 047, 046-revenir passe'); end $$;
rollback;
-- 047 rejouée : tout revient.
\ir ../migrations/047_calcul_surcout.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass) = (select lignes from def_depart)
                       and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) = (select calcul from def_depart)
                       and pg_get_viewdef('public.v_hausses_cartes'::regclass) = (select cartes from def_depart), true, 'CS-6 : 047 rejouée, les trois vues comme au départ');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where oid in ('public.v_hausses_surcout_lignes'::regclass, 'public.v_hausses_calcul_surcout'::regclass, 'public.v_hausses_cartes'::regclass)),
                       (select droits from def_depart), 'CS-6 : mêmes droits');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select jsonb_agg(to_jsonb(s) order by s.article_fournisseur_id) from public.v_hausses_calcul_surcout s), (select lignes from calcul_avant),
                       'CS-6 : espace-a, les mêmes chiffres qu''avant le retour arrière');
end $$;
reset role;
