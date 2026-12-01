-- 046 : le surcoût « sur un an » est ramené à un an selon les mois VRAIMENT couverts par les achats de l'espace (30/11/2026, bug vu dans l'espace
-- pilote). PLAN : pas encore appliquée. À installer APRÈS 045 (ordre des numéros ; elle ne demande que 044).
--
-- Le bug (044) : surcout_an = quantité de la période × (dernier prix − prix du moins cher) × 12 ÷ période. Quand l'espace pilote est passé de 12 à
-- 24 mois, le total des surcoûts a été divisé par deux (3 421,66 € → 1 710,80 €) alors qu'aucun achat n'avait plus de 12 mois : la quantité était
-- la même, mais on la divisait par 24 mois au lieu des mois réellement couverts. Le chiffre n'était plus « sur un an ».
-- La décision de Jérôme (Q3) : « toujours ramené à un an ». Le chiffre doit donc être un vrai chiffre annuel, quelle que soit la période choisie.
--
-- La correction : surcout_an = quantité de la période × écart × 12 ÷ mois_couverts, avec
--   mois_couverts = la période (12 ou 24) si l'espace a un achat PLUS ANCIEN que le début de la période ;
--                   sinon le nombre de mois entre le PLUS ANCIEN ACHAT DE L'ESPACE (forcément dans la période) et aujourd'hui (3 au moins, la période au plus).
--   Un achat : une ligne de v_td_prix_lignes avec un article (les mêmes lignes que celles des cartes : facture acceptée, pas de test, pas datée dans le
--   futur). Les achats d'avant la période comptent pour savoir si la période est couverte : un espace qui a 30 mois d'historique couvre toute la
--   période de 24 mois, même si aucun achat ne tombe le premier jour de la fenêtre.
--   Les mois se comptent avec age() : mois entiers + jours ÷ 30 (6 mois pile → 6 ; 6 mois et 15 jours → 6,5).
--   3 mois AU MOINS (décision prise seul la nuit du 30/11/2026) : un espace tout neuf (10 jours d'achats) n'est pas multiplié par 36 ; au plus × 4.
--   Vitesse : « existe-t-il un achat avant la période ? » s'arrête au premier trouvé, et le plus ancien achat de la période se lit dans les lignes déjà
--   lues (l) ; la CTE couverture est « materialized » (un seul calcul par lecture, quel que soit le nombre de cartes) ; un min() sur toute l'histoire de v_td_prix_lignes prenait 1,3 s au lieu de 45 ms (jeu à volume du test 45).
-- Exemples (à partir de 100 €) : 50 unités sur 6 mois, 110 € contre 100 € → 50 × 10 × 12 ÷ 6 = 1 000 € par an, en 12 mois comme en 24 mois.
--   Avec 30 mois d'historique et la période de 24 mois : 50 × 10 × 12 ÷ 24 = 250 € (comme 044). Période de 12 mois avec 12 mois ou plus
--   d'historique : comme 044.
-- Pourquoi par ESPACE et pas par article : un article acheté pour la première fois le mois dernier serait sinon « ramené à un an » sur un seul mois
-- (une commande ponctuelle × 12), ce qui gonflerait les nouveaux articles. Par espace, la base de calcul est la même pour toutes les cartes, et elle
-- est stable (elle ne bouge qu'avec le temps qui passe, jusqu'à atteindre la période).
--
-- Ce que fait ce fichier : UN « create or replace view » de v_hausses_cartes, et RIEN d'autre (aucune table, colonne, index, fonction, droit ni
-- donnée). Le texte est celui de 044, mot pour mot, sauf : la date (date_prix) gardée dans l, une CTE ajoutée (couverture) et la division par
-- c.mois_couverts au lieu de p.mois. MÊMES colonnes, même ordre, mêmes types (periode_mois reste la période réglée) : aucune autre vue
-- n'est recréée. Droits et propriétaire survivent à « create or replace view » ; security_invoker est redonné explicitement.
--
-- Prouvé par le test 47_surcout_mois_couverts.sql. Retour arrière : scripts/046-revenir.sql (AVANT 044-revenir.sql, qui refuse sinon).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (lock_timeout=5s), après 045. Rejouable.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE : rejouer 044 seule remettrait la division par la période (sans erreur).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_cartes') is null or to_regprocedure('public.periode_mois()') is null then
    raise exception '046 demande la migration 044 (v_hausses_cartes, periode_mois)';
  end if;
end $$;

-- Le tri français : la collation ICU « fr-x-icu » si la base l'a, sinon « C » (comme 044).
do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_cartes with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.montant_ht, x.date_prix,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then x.quantite / x.coefficient else x.quantite end as quantite
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), volumes as (
  select l.article_fournisseur_id, sum(l.quantite) as quantite_periode, sum(l.montant_ht) as montant_periode, count(*)::integer as nb_achats_periode
    from l group by l.article_fournisseur_id
), etat as (
  select e.article_fournisseur_id, e.date_dernier, e.prix_dernier,
         case when e.article_reference_id is not null and e.coefficient is not null then e.article_reference_id end as groupe_id,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur
    from public.v_hausses_etat e
    join public.articles_fournisseur af on af.id = e.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
), moins_cher as (
  select distinct on (t.groupe_id) t.groupe_id, t.article_fournisseur_id, t.fournisseur_id, t.fournisseur, t.prix_dernier, t.date_dernier
    from etat t
   where t.groupe_id is not null and t.prix_dernier > 0
   order by t.groupe_id, t.prix_dernier, t.fournisseur collate %1$s, t.article_fournisseur_id
), periode as (
  select public.periode_mois() as mois
), couverture as materialized (
  -- 046 : les mois vraiment couverts par les achats de l'espace, entre 3 et la période (mois entiers + jours ÷ 30). « materialized » : calculé UNE
  -- fois par lecture (sinon PostgreSQL recopie la CTE dans la requête et refait le « exists » pour CHAQUE carte avec surcoût).
  select case when exists (select 1 from public.v_td_prix_lignes x
                            where x.article_fournisseur_id is not null
                              and x.date_prix < (((now() at time zone 'Europe/Paris')::date - make_interval(months => p.mois))::date))
              then p.mois::numeric
              else least(p.mois::numeric, greatest(3::numeric, coalesce(
                     (select extract(year from a.age) * 12 + extract(month from a.age) + extract(day from a.age) / 30.0
                        from (select age((now() at time zone 'Europe/Paris')::date, min(l.date_prix)) as age from l) a), p.mois::numeric)))
         end as mois_couverts
    from periode p
)
select e.article_fournisseur_id, p.mois as periode_mois, e.groupe_id as article_reference_id, e.prix_dernier, e.date_dernier,
       coalesce(v.quantite_periode, 0)::numeric as quantite_periode, coalesce(v.montant_periode, 0)::numeric as montant_periode,
       coalesce(v.nb_achats_periode, 0) as nb_achats_periode,
       m.article_fournisseur_id as article_moins_cher_id, m.fournisseur_id as fournisseur_moins_cher_id, m.fournisseur as fournisseur_moins_cher,
       m.prix_dernier as prix_moins_cher, m.date_dernier as date_moins_cher,
       case when m.article_fournisseur_id is not null then round(100 * (e.prix_dernier - m.prix_dernier) / m.prix_dernier, 2) end as ecart_moins_cher_pct,
       case when m.article_fournisseur_id is not null then round(coalesce(v.quantite_periode, 0) * (e.prix_dernier - m.prix_dernier) * 12 / c.mois_couverts, 2) end as surcout_an
  from etat e
  cross join periode p
  cross join couverture c
  left join volumes v on v.article_fournisseur_id = e.article_fournisseur_id
  left join moins_cher m on m.groupe_id = e.groupe_id and m.article_fournisseur_id <> e.article_fournisseur_id and e.prix_dernier > m.prix_dernier
$sql$, v_coll);
end $vue$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
