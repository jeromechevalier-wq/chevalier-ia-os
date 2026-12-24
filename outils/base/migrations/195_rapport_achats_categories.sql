-- 195 : LE RAPPORT DES ACHATS PAR CATÉGORIE, rapport_categories_achat(du, au) (écran « Rapports » des Achats et outil de l'assistant).
-- PAS ENCORE INSTALLÉE ; après 036 et 100 (garde en tête : refuse sans v_affectation_lignes, v_td_factures et le rôle porte) ; lecture seule : aucune table, aucune colonne,
-- aucun index, aucune ligne écrite ni réécrite ; modifie des données existantes : NON ; rejouable ; APRÈS UN REJEU DE 007, 036 OU 100, REJOUER 195 ; aucun appel à une IA.
-- Installation : compte propriétaire, par son fichier, en une transaction (psql -1, lock_timeout=5s), sauvegarde avant, répétition à blanc.
-- Retour arrière : scripts/195-revenir.sql (retire la fonction, rien d'autre). Prouvée par tests/195_rapport_achats_categories.sql.
--
-- Ce que rend la fonction, pour les mois de p_du à p_au (le jour du mois est ignoré) : une rangée par mois et par ligne du tableau qui a au moins une part :
--   ligne = le code de la catégorie (les huit de liste_categories_affectation), sinon « aucun_chantier » (la catégorie n'est pas demandée), sinon « a_choisir » ;
--   montant_ht = le HT, les avoirs en moins ; a_controler_ht = la part encore « à contrôler » (vide s'il n'y en a pas) ; factures = le nombre de factures de la ligne.
-- Plus deux rangées techniques : « sans_montant » (par mois : factures non rejetées sans HT, comptées nulle part) et « premier_mois » (une seule, sans montant : le
-- mois de la plus ancienne facture comptée de l'espace, même hors des bornes, pour la liste des mois de l'écran).
-- Règles (aucune n'est recopiée) : quelle facture compte et dans quel mois vient de v_td_factures (036 : sans les essais ; ici sans les rejetées ni les dates futures) ;
-- la part et sa catégorie viennent de v_affectation_lignes (100). La somme des rangées d'un mois = la somme de v_td_factures.montant_ht de ses factures, au centime.
-- Forme : une fonction et non une vue, pour que v_affectation_lignes ne soit lue QUE pour les factures des mois demandés (une par une, par son index).
-- Vitesse (scripts/195-volume.sql, factures de 20 lignes réparties sur 24 mois, lecture de 13 mois sous porte, meilleur de 5, Mac, 24/12/2026) : voir VITESSE ci-dessous.
-- VITESSE : 147 ms à 1 000 factures, 329 ms à 3 000, 835 ms à 10 000 (seuils 1 000, 3 000 et 8 000 ms) ; la forme « vue regroupée » filtrée sur les mêmes mois,
-- essayée aussi, donnait 311, 1 351 et 1 818 ms. Aucune vraie base mesurée.

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or to_regclass('public.v_td_factures') is null or not exists (select 1 from pg_roles where rolname = 'porte') then
    raise exception '195 demande les migrations 036 (v_td_factures) et 100 (v_affectation_lignes) et le rôle porte';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

create or replace function public.rapport_categories_achat(p_du date, p_au date)
returns table (mois date, ligne text, montant_ht numeric, a_controler_ht numeric, factures integer)
language sql stable security invoker
as $$
  with compte as materialized (
    select f.facture_id, f.mois, f.montant_ht, (f.statut = 'a_valider') as a_controler
      from public.v_td_factures f
     where f.statut <> 'refusee' and f.date_future is false
  ), periode as (
    select c.* from compte c where c.mois >= date_trunc('month', p_du)::date and c.mois <= date_trunc('month', p_au)::date
  ), parts as (
    select c.mois, c.facture_id, c.a_controler, p.ligne, p.montant
      from periode c
     cross join lateral (
       select case when coalesce(a.categorie, '') <> '' then a.categorie when a.categorie_utile is false then 'aucun_chantier' else 'a_choisir' end as ligne,
              case when a.type_document = 'avoir' then -a.part_montant_ht else a.part_montant_ht end as montant
         from public.v_affectation_lignes a
        where a.facture_id = c.facture_id and a.part_montant_ht is not null
     ) p
     where c.montant_ht is not null   -- une facture sans HT d'en-tête a des parts par ses lignes : elle ne compte pas (le tableau de bord la compte pour 0)
  )
  select q.mois, q.ligne, sum(q.montant), sum(q.montant) filter (where q.a_controler), count(distinct q.facture_id)::integer
    from parts q group by q.mois, q.ligne
  union all
  select c.mois, 'sans_montant', null, null, count(*)::integer from periode c where c.montant_ht is null group by c.mois
  union all
  select min(c.mois), 'premier_mois', null, null, null from compte c where c.montant_ht is not null having count(*) > 0
$$;
comment on function public.rapport_categories_achat(date, date) is 'Le rapport des achats par catégorie (195) : par mois (de p_du à p_au) et par ligne (les huit catégories, aucun_chantier, a_choisir), le HT (avoirs en moins), la part « à contrôler » et le nombre de factures ; plus « sans_montant » (factures sans HT, non comptées) et « premier_mois » (plus ancien mois compté de l''espace). La somme des lignes d''un mois égale le total « Achats HT » de ce mois. Lecture seule.';

-- Les droits : porte seulement (l'écran et l'assistant), jamais n8n ni les robots.
revoke all on function public.rapport_categories_achat(date, date) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.rapport_categories_achat(date, date) to porte;
