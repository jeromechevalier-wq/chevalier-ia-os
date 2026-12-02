-- 049 : le surcoût sur un an PAR FOURNISSEUR et MOIS PAR MOIS, en deux montants (idée 33, dessins validés par Jérôme le 01/12/2026). Installée dans l'espace pilote le 01/12/2026.
-- À installer APRÈS 047 (elle lit v_hausses_surcout_lignes et v_hausses_calcul_surcout de 047 ; refus sinon). Elle ne demande pas 048 (et 048 ne la demande pas).
--
-- Le besoin : la liste des Fournisseurs aura une colonne « Surcoût sur un an » (deux montants : au dernier prix, puis au prix moyen sur N mois), la fiche du
-- fournisseur un bloc « Payé en trop, mois par mois », et l'assistant répondra à « combien je paie en trop chez ce fournisseur ? ». Le calcul existe déjà dans la
-- base (047, article par article et achat par achat) : ici on ne fait que l'ADDITIONNER par fournisseur et par mois.
--
-- Ce que fait ce fichier : DEUX « create or replace view », et RIEN d'autre (aucune table, colonne, index, fonction ni donnée ; aucune modification de 044, 046
-- ni 047) :
--   1. public.v_hausses_surcout_mois : une ligne par fournisseur × article × mois (le 1er du mois de l'achat), lue SEULEMENT sur v_hausses_surcout_lignes (047) :
--      nombre d'achats, quantité, et les deux surcoûts du mois (sommes des surcoûts des lignes de 047 : surcout_ligne, surcout_ligne_moyen).
--   2. public.v_hausses_surcout_fournisseurs : une ligne par fournisseur qui a au moins un article acheté sur la période (v_hausses_cartes) : nombre d'articles,
--      d'articles rapprochés dans un groupe, d'articles COMPARÉS (leur groupe a au moins 2 articles achetés sur la période), d'articles plus chers pour chacun
--      des deux montants, et les sommes des montants de v_hausses_calcul_surcout (047) de ses articles plus chers.
--      Règle des sommes : un article compte dans le montant (a) seulement si ecart_unitaire existe, dans (b) seulement si ecart_unitaire_moyen existe : la même
--      règle que montantsSurcout (js/modules/achatscommun/calcul-surcout.js). Donc la somme par fournisseur = la somme des montants EXACTS de la base
--      (v_hausses_calcul_surcout) pour ses articles, au centime. Ce n'est PAS la somme des cartes affichées dans Prix et hausses (qui ne montre que les articles
--      en hausse, en montants arrondis).
--      nb_articles_compares (relecture Fable B-5) : un article seul dans son groupe n'est comparé à rien ; un fournisseur sans article comparé n'est donc pas
--      « le moins cher » (l'écran dit « pas de comparaison »). C'est un compte par groupe : calcul simple.
--      Elle ne lit dans v_hausses_cartes que des colonnes nommées de 044/046 (article_fournisseur_id, article_reference_id, periode_mois) : 048 y ajoutera une
--      colonne à la fin sans rien changer ici.
--
-- Règle « calculs simples » (01/12/2026) : seulement des sommes et des comptes regroupés, sur des chiffres que 047 calcule déjà. Aucun prix « de l'époque », aucune
-- fenêtre glissante, aucune fonction nouvelle.
-- Lenteur (annoncée dans la PR) : v_hausses_surcout_fournisseurs lit v_hausses_cartes ET v_hausses_calcul_surcout (qui relit v_hausses_cartes) : la base calcule les
-- cartes deux fois par lecture. La CTE « c » est « materialized » : les cartes ne sont lues qu'une fois à ce niveau. Test 50 (SF-8) : moins de 3 s sur le jeu à
-- volume du test 45 (délai de la porte : 10 s). Aucun écran n'attend cette lecture (la liste des Fournisseurs s'affiche d'abord).
--
-- Exemple (dessins du 01/12, 9 mois couverts, à partir de 100 €) : groupe « Bloc béton 20 » ; Vert le moins cher (dernier prix 90 €, prix moyen 94 €) ; Bleu 100 €,
-- 50 u. en mars, 60 u. en juin, 40 u. en novembre ; Rouge 97 €, 90 u.
--   v_hausses_surcout_mois de Bleu : mars 500 € / 300 €, juin 600 € / 360 €, novembre 400 € / 240 €.
--   v_hausses_surcout_fournisseurs : Bleu surcout_periode 1 500, surcout_an 2 000, surcout_periode_moyen 900, surcout_an_moyen 1 200 ; Rouge surcout_an 840,
--   surcout_an_moyen 360 ; Vert : une ligne, nb_plus_chers 0, montants vides (l'écran dit « 0 € (le moins cher) »).
-- Droits : les trois rôles lisent (porte, robot_reflets, indicateurs), jamais public. security_invoker : chaque espace ne voit que ses lignes.
--
-- Prouvé par le test 50_surcout_fournisseurs.sql. Retour arrière : scripts/049-revenir.sql, AVANT 047-revenir.sql (qui refuse tant que 049 est là).
-- Ordre complet des retours arrière : 049-revenir, puis 047-revenir, 046-revenir, 044-revenir, 043-revenir.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (lock_timeout=5s), après 047. Rejouable. AVANT de l'installer dans
-- l'espace pilote : mesurer la requête de la vue 2 sur cette base (047 y est installée) ; au-delà de 3 s, on n'installe pas et on en parle à Jérôme.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_surcout_lignes') is null or to_regclass('public.v_hausses_calcul_surcout') is null or to_regclass('public.v_hausses_cartes') is null then
    raise exception '049 demande la migration 047 (v_hausses_surcout_lignes, v_hausses_calcul_surcout)';
  end if;
end $$;

-- 1. Par fournisseur × article × mois : sommes sur les lignes de 047, rien d'autre.
create or replace view public.v_hausses_surcout_mois with (security_invoker = true) as
select s.fournisseur_id, s.fournisseur, s.article_fournisseur_id, s.article_reference_id,
       date_trunc('month', s.date_prix::timestamp)::date as mois,
       count(*)::integer as nb_achats, sum(s.quantite) as quantite, min(s.unite) as unite,
       s.ecart_unitaire, s.ecart_unitaire_moyen,
       sum(s.surcout_ligne) as surcout_mois, sum(s.surcout_ligne_moyen) as surcout_mois_moyen,
       s.periode_mois, s.mois_couverts
  from public.v_hausses_surcout_lignes s
 group by s.fournisseur_id, s.fournisseur, s.article_fournisseur_id, s.article_reference_id, date_trunc('month', s.date_prix::timestamp)::date,
          s.ecart_unitaire, s.ecart_unitaire_moyen, s.periode_mois, s.mois_couverts;

-- 2. Par fournisseur : comptes et sommes des montants exacts de 047 (même règle que montantsSurcout).
create or replace view public.v_hausses_surcout_fournisseurs with (security_invoker = true) as
with c as materialized (
  -- Les articles achetés sur la période (une seule lecture des cartes à ce niveau), colonnes de 044/046 seulement.
  select x.article_fournisseur_id, x.article_reference_id, x.periode_mois from public.v_hausses_cartes x
), g as (
  -- Les groupes qui ont au moins 2 articles achetés sur la période : seuls leurs articles sont comparés à un autre.
  select c.article_reference_id from c where c.article_reference_id is not null group by c.article_reference_id having count(*) >= 2
)
select af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur,
       count(*)::integer as nb_articles,
       count(c.article_reference_id)::integer as nb_articles_groupe,
       count(g.article_reference_id)::integer as nb_articles_compares,
       (count(*) filter (where s.ecart_unitaire is not null))::integer as nb_plus_chers,
       (count(*) filter (where s.ecart_unitaire_moyen is not null))::integer as nb_plus_chers_moyen,
       sum(s.surcout_periode) filter (where s.ecart_unitaire is not null) as surcout_periode,
       sum(s.surcout_an) filter (where s.ecart_unitaire is not null) as surcout_an,
       sum(s.surcout_periode_moyen) filter (where s.ecart_unitaire_moyen is not null) as surcout_periode_moyen,
       sum(s.surcout_an_moyen) filter (where s.ecart_unitaire_moyen is not null) as surcout_an_moyen,
       max(c.periode_mois) as periode_mois,
       max(s.mois_couverts) as mois_couverts
  from c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join g on g.article_reference_id = c.article_reference_id
  left join public.v_hausses_calcul_surcout s on s.article_fournisseur_id = c.article_fournisseur_id
 group by af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom');

-- Droits : les trois rôles lisent, jamais public (comme toutes les vues).
revoke all on public.v_hausses_surcout_mois, public.v_hausses_surcout_fournisseurs from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_surcout_mois, public.v_hausses_surcout_fournisseurs to porte, robot_reflets, indicateurs;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
