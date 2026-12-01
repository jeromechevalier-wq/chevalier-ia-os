-- 047 : « voir le calcul » du surcoût sur un an, en DEUX montants (C12, décisions de Jérôme du 01/12/2026). Installée dans l'espace pilote le 01/12/2026 à 18 h 23.
-- À installer APRÈS 046 (elle lit v_hausses_cartes de 046 ; refus sinon).
--
-- Le besoin : partout où s'affiche le surcoût sur un an (carte de Prix et hausses, fenêtre du groupe des Articles, assistant), on montre DEUX montants
-- et on permet de VÉRIFIER le calcul, achat par achat :
--   (a) « au dernier prix » = le calcul de 046, INCHANGÉ : (dernier prix − dernier prix du moins cher du groupe) × quantité de la période × 12 ÷ mois couverts ;
--   (b) « au prix moyen sur N mois » = (prix moyen − prix moyen du moins cher du groupe AU PRIX MOYEN) × quantité × 12 ÷ mois couverts.
--       Prix moyen = total HT payé ÷ quantité, sur les MÊMES lignes et la MÊME période que (a), quantités en unité de référence comme 046.
--       Chaque montant a SON moins cher : au prix moyen, ce peut être un autre article qu'au dernier prix.
-- Rien n'est rangé d'avance (pas de colonnes « 12 » et « 24 ») : la base calcule à la lecture, sur v_td_prix_lignes, avec la période de l'espace.
--
-- Ce que fait ce fichier : DEUX « create or replace view », et RIEN d'autre (aucune table, colonne, index, fonction ni donnée ; aucune
-- modification de v_hausses_cartes, de 044, de 046 ni de v_td_prix_lignes) :
--   1. public.v_hausses_surcout_lignes : une ligne par ACHAT (ligne de facture de la période) des articles qui ont (a) OU (b). TOUT le calcul est ici.
--      Colonnes obligatoires (l'idée 33, colonne « Surcoût sur un an » des Fournisseurs et « Payé en trop, mois par mois », les additionnera par
--      fournisseur et par mois : ne rien retirer) : article_fournisseur_id … article_moins_cher_moyen_id ; puis les chiffres PAR ARTICLE répétés sur
--      chaque ligne (période, mois couverts, prix, moins chers), que la vue 2 regroupe.
--   2. public.v_hausses_calcul_surcout : une ligne par ARTICLE, les chiffres des deux blocs d'étapes de la bulle « ⓘ voir le calcul ». Ce n'est
--      qu'un « group by » sur la vue 1 (sommes) : les lignes retombent EXACTEMENT sur les totaux, par définition.
--
-- Les arrondis, une seule fois, à un seul endroit :
--   - quantités : JAMAIS arrondies dans le calcul (une boîte de 3 000 vis, coefficient 3 000, donnerait sinon 0 par achat) ; arrondies à 6 décimales
--     seulement pour l'affichage (colonnes quantite, quantite_periode, quantite_periode_moins_cher_moyen) ;
--   - (a) : ecart_unitaire = round(prix_dernier, 4) − round(prix_moins_cher, 4) (la bulle affiche ces mêmes prix arrondis) ;
--   - (b) : prix_moyen = round(Σ HT ÷ Σ quantités, 4) par article (somme nulle → null → pas de (b)) ; ecart_unitaire_moyen = différence de deux prix arrondis ;
--   - par ligne : surcout_ligne = round(quantité × ecart_unitaire, 2) ; surcout_ligne_moyen = round(quantité × ecart_unitaire_moyen, 2) ;
--   - période : surcout_periode = Σ surcout_ligne ; surcout_periode_moyen = Σ surcout_ligne_moyen ;
--   - mois couverts : round(mois de la CTE couverture, 2) ;
--   - un an : (a) surcout_an REPRIS TEL QUEL de v_hausses_cartes (même chiffre qu'aujourd'hui) ; (b) surcout_an_moyen = round(surcout_periode_moyen × 12
--     ÷ mois_couverts, 2) (calculé avec les chiffres affichés : vérifiable au centime).
-- Honnêteté : refaite à la main, l'étape « 150 × 6 € = 900 € » peut différer de quelques centimes de la somme des lignes arrondies (un demi-centime
-- par achat au plus) ; pour (a), « surcout_periode × 12 ÷ mois_couverts » peut aussi différer de quelques centimes du surcout_an de 046, qui calcule
-- avec les prix et les mois non arrondis. Le test 48 (CS-2c) borne cet écart.
--
-- Le moins cher au prix moyen (b) : dans chaque groupe (le même que (a) : v_hausses_cartes.article_reference_id), parmi les articles qui ont au moins
-- une ligne dans la période, le plus petit prix_moyen ; à égalité, le nom du fournisseur en tri français, puis l'identifiant (même règle que le moins
-- cher de 046). Un article n'a un (b) que si son prix moyen est STRICTEMENT plus grand ; il n'a un (a) que si son écart arrondi à 4 décimales est
-- strictement positif. Un article peut avoir (a) sans (b), (b) sans (a), ou les deux. article_moins_cher_moyen_id est rendu même quand c'est l'article
-- lui-même (l'écran dit alors « 0 € (le moins cher) ») ; article_moins_cher_id vient de v_hausses_cartes (vide pour le moins cher au dernier prix).
--
-- PARTIE NON SIMPLE (annoncée à Jérôme dans la PR) : v_hausses_cartes n'expose pas les mois couverts. La CTE « couverture » de 046 est donc RECOPIÉE
-- mot pour mot, UNE seule fois, dans la vue 1. SI UNE FUTURE MIGRATION CHANGE « couverture » DANS v_hausses_cartes, ELLE CHANGE AUSSI 047.
-- Le test 48 (CS-2d) vérifie que les mois recopiés redonnent surcout_an au centime pour chaque carte. La CTE l est celle de 046 (même filtre, même
-- forme), SANS restriction aux articles qui ont un surcoût : sinon un espace dont l'achat le plus ancien est un article sans groupe aurait de faux mois.
-- Règle « calculs simples » (01/12/2026) : sommes, moyennes (somme ÷ quantité), écarts, une multiplication par une quantité, le plus petit d'un groupe.
-- Aucune fenêtre glissante, aucune fonction nouvelle.
--
-- Exemple (dessins du 01/12, à partir de 100 €) : groupe « Bloc béton 20 », 9 mois couverts. Vert : 80 u. à 95 € puis 20 u. à 90 € (dernier achat) :
--   9 400 € pour 100 u., prix moyen 94 € ; Bleu : 150 u. à 100 € (15 000 €) ; Rouge : 90 u. à 97 € (8 730 €).
--   (a) Bleu : (100 − 90) × 150 × 12 ÷ 9 = 2 000 € ; Rouge : (97 − 90) × 90 × 12 ÷ 9 = 840 €.
--   (b) Bleu : (100 − 94) × 150 × 12 ÷ 9 = 1 200 € ; Rouge : (97 − 94) × 90 × 12 ÷ 9 = 360 €.
-- Vitesse : CTE « materialized » ; la porte filtre ensuite sur article_fournisseur_id (le filtre ne descend pas dans une CTE « materialized » : le calcul
-- est fait une fois par lecture). Test 48 (CS-7) : moins de 2 s sur le jeu à volume du test 45 (délai de la porte : 10 s).
-- Droits : les trois rôles lisent (porte, robot_reflets, indicateurs), jamais public. security_invoker : chaque espace ne voit que ses lignes.
--
-- Prouvé par le test 48_calcul_surcout.sql. Retour arrière : scripts/047-revenir.sql, AVANT 046-revenir.sql (qui refuse tant que 047 est là).
-- Ordre complet des retours arrière : 047-revenir, puis 046-revenir, puis 044-revenir, puis 043-revenir.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (lock_timeout=5s), après 046. Rejouable.
-- Idée 33 (dessin validé, PAS de code maintenant) : la colonne des Fournisseurs et « Payé en trop, mois par mois » liront v_hausses_surcout_lignes.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_cartes') is null or to_regprocedure('public.periode_mois()') is null
     or pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'couverture' then
    raise exception '047 demande la migration 046 (v_hausses_cartes avec les mois couverts)';
  end if;
end $$;

-- Le tri français : la collation ICU « fr-x-icu » si la base l'a, sinon « C » (comme 044 et 046).
do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_surcout_lignes with (security_invoker = true) as
with l as materialized (
  -- 1. Les lignes de la période : le filtre et la forme de la CTE l de 046, avec en plus la facture, son numéro et l'unité. Quantité NON arrondie.
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.facture_id, x.numero, x.montant_ht, x.date_prix,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then x.quantite / x.coefficient else x.quantite end as quantite,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then coalesce(nullif(btrim(x.unite_reference), ''), x.unite) else x.unite end as unite
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), periode as (
  select public.periode_mois() as mois
), couverture as materialized (
  -- 2. RECOPIE MOT POUR MOT de la CTE couverture de 046 (v_hausses_cartes), lue sur la CTE l NON restreinte. Si 046 change, 047 change aussi.
  select case when exists (select 1 from public.v_td_prix_lignes x
                            where x.article_fournisseur_id is not null
                              and x.date_prix < (((now() at time zone 'Europe/Paris')::date - make_interval(months => p.mois))::date))
              then p.mois::numeric
              else least(p.mois::numeric, greatest(3::numeric, coalesce(
                     (select extract(year from a.age) * 12 + extract(month from a.age) + extract(day from a.age) / 30.0
                        from (select age((now() at time zone 'Europe/Paris')::date, min(l.date_prix)) as age from l) a), p.mois::numeric)))
         end as mois_couverts
    from periode p
), moyennes as (
  -- 3. Par article : quantités (non arrondies) et dépense de la période ; prix moyen = total ÷ quantité, arrondi à 4 décimales (somme nulle : vide).
  select l.article_fournisseur_id, sum(l.quantite) as quantite_periode, sum(l.montant_ht) as montant_periode,
         round(sum(l.montant_ht) / nullif(sum(l.quantite), 0), 4) as prix_moyen
    from l group by l.article_fournisseur_id
), cartes as (
  -- 4. Le calcul (a) de 046 : le groupe, le moins cher au dernier prix et surcout_an, tels quels.
  select c.article_fournisseur_id, c.periode_mois, c.article_reference_id, c.prix_dernier, c.date_dernier, c.article_moins_cher_id,
         c.fournisseur_moins_cher, c.prix_moins_cher, c.date_moins_cher, c.surcout_an
    from public.v_hausses_cartes c
), noms as (
  select af.id as article_fournisseur_id, af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur
    from public.articles_fournisseur af
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
), moins_cher_moyen as (
  -- 5. Le moins cher AU PRIX MOYEN de chaque groupe : le plus petit prix moyen ; à égalité, le nom du fournisseur (tri français), puis l'identifiant.
  select distinct on (c.article_reference_id) c.article_reference_id as groupe_id, m.article_fournisseur_id, n.fournisseur,
         m.montant_periode, m.quantite_periode, m.prix_moyen
    from moyennes m
    join cartes c on c.article_fournisseur_id = m.article_fournisseur_id
    join noms n on n.article_fournisseur_id = m.article_fournisseur_id
   where c.article_reference_id is not null and m.prix_moyen > 0
   order by c.article_reference_id, m.prix_moyen, n.fournisseur collate %1$s, m.article_fournisseur_id
), articles as (
  -- 6. Par article : les deux écarts par unité (null si pas strictement positifs après arrondi).
  select c.article_fournisseur_id, c.periode_mois, c.article_reference_id, n.fournisseur_id, n.fournisseur, m.quantite_periode,
         c.article_moins_cher_id, c.fournisseur_moins_cher, round(c.prix_dernier, 4) as prix_dernier, c.date_dernier,
         round(c.prix_moins_cher, 4) as prix_moins_cher, c.date_moins_cher, c.surcout_an,
         case when c.article_moins_cher_id is not null and round(c.prix_dernier, 4) - round(c.prix_moins_cher, 4) > 0
              then round(c.prix_dernier, 4) - round(c.prix_moins_cher, 4) end as ecart_unitaire,
         m.prix_moyen, mm.article_fournisseur_id as article_moins_cher_moyen_id, mm.fournisseur as fournisseur_moins_cher_moyen,
         mm.montant_periode as montant_periode_moins_cher_moyen, mm.quantite_periode as quantite_periode_moins_cher_moyen, mm.prix_moyen as prix_moyen_moins_cher,
         case when c.article_reference_id is not null and mm.article_fournisseur_id <> m.article_fournisseur_id and m.prix_moyen - mm.prix_moyen > 0
              then m.prix_moyen - mm.prix_moyen end as ecart_unitaire_moyen
    from moyennes m
    join cartes c on c.article_fournisseur_id = m.article_fournisseur_id
    join noms n on n.article_fournisseur_id = m.article_fournisseur_id
    left join moins_cher_moyen mm on mm.groupe_id = c.article_reference_id
)
-- Ensuite seulement : les articles qui ont (a) OU (b), une ligne par achat.
select a.article_fournisseur_id, a.article_reference_id, a.fournisseur_id, a.fournisseur, l.ligne_id, l.facture_id, l.numero, l.date_prix,
       round(l.quantite, 6) as quantite, l.montant_ht, l.unite,
       a.ecart_unitaire, case when a.ecart_unitaire is not null then round(l.quantite * a.ecart_unitaire, 2) end as surcout_ligne,
       a.ecart_unitaire_moyen, case when a.ecart_unitaire_moyen is not null then round(l.quantite * a.ecart_unitaire_moyen, 2) end as surcout_ligne_moyen,
       a.article_moins_cher_id, a.article_moins_cher_moyen_id,
       -- Chiffres PAR ARTICLE, répétés sur chaque ligne (la vue v_hausses_calcul_surcout les regroupe).
       a.periode_mois, round(cv.mois_couverts, 2) as mois_couverts, round(a.quantite_periode, 6) as quantite_periode,
       a.fournisseur_moins_cher, a.prix_dernier, a.date_dernier, a.prix_moins_cher, a.date_moins_cher, a.surcout_an,
       a.prix_moyen, a.fournisseur_moins_cher_moyen, a.montant_periode_moins_cher_moyen,
       round(a.quantite_periode_moins_cher_moyen, 6) as quantite_periode_moins_cher_moyen, a.prix_moyen_moins_cher
  from l
  join articles a on a.article_fournisseur_id = l.article_fournisseur_id
  cross join couverture cv
 where a.ecart_unitaire is not null or a.ecart_unitaire_moyen is not null
$sql$, v_coll);
end $vue$;

-- La vue des chiffres par article : un « group by » sur les lignes (sommes), rien d'autre.
create or replace view public.v_hausses_calcul_surcout with (security_invoker = true) as
select s.article_fournisseur_id, s.article_reference_id, s.fournisseur_id, s.fournisseur, s.quantite_periode, sum(s.montant_ht) as montant_periode,
       count(*)::integer as nb_achats_periode, s.periode_mois, s.mois_couverts,
       s.article_moins_cher_id, s.fournisseur_moins_cher, s.prix_dernier, s.date_dernier, s.prix_moins_cher, s.date_moins_cher,
       s.ecart_unitaire, sum(s.surcout_ligne) as surcout_periode, s.surcout_an,
       s.prix_moyen, s.article_moins_cher_moyen_id, s.fournisseur_moins_cher_moyen, s.montant_periode_moins_cher_moyen, s.quantite_periode_moins_cher_moyen,
       s.prix_moyen_moins_cher, s.ecart_unitaire_moyen, sum(s.surcout_ligne_moyen) as surcout_periode_moyen,
       round(sum(s.surcout_ligne_moyen) * 12 / s.mois_couverts, 2) as surcout_an_moyen,
       -- L'unité des quantités du calcul (l'unité de référence quand le prix est ramené : « 0,333333 kg »), pour que l'écran et l'assistant disent la bonne.
       min(s.unite) as unite
  from public.v_hausses_surcout_lignes s
 group by s.article_fournisseur_id, s.article_reference_id, s.fournisseur_id, s.fournisseur, s.quantite_periode, s.periode_mois, s.mois_couverts,
          s.article_moins_cher_id, s.fournisseur_moins_cher, s.prix_dernier, s.date_dernier, s.prix_moins_cher, s.date_moins_cher,
          s.ecart_unitaire, s.surcout_an, s.prix_moyen, s.article_moins_cher_moyen_id, s.fournisseur_moins_cher_moyen, s.montant_periode_moins_cher_moyen,
          s.quantite_periode_moins_cher_moyen, s.prix_moyen_moins_cher, s.ecart_unitaire_moyen;

-- Droits : les trois rôles lisent, jamais public (comme toutes les vues).
revoke all on public.v_hausses_surcout_lignes, public.v_hausses_calcul_surcout from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_surcout_lignes, public.v_hausses_calcul_surcout to porte, robot_reflets, indicateurs;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
