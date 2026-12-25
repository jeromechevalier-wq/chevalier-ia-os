-- 203 : LES FACTURES D'UNE LIGNE DU RAPPORT DES ACHATS, rapport_categories_factures(mois, ligne) (écran « Rapports », la liste ouverte par la ligne jaune).
-- PAS ENCORE INSTALLÉE ; après 036 et 100 (garde en tête : refuse sans v_affectation_lignes, v_td_factures et le rôle porte) ; lecture seule : aucune table, aucune colonne,
-- aucun index, aucune ligne écrite ni réécrite ; modifie des données existantes : NON ; rejouable ; APRÈS UN REJEU DE 007, 036 OU 100, REJOUER 203 ; aucun appel à une IA.
-- Installation : compte propriétaire, par son fichier, en une transaction (psql -1, lock_timeout=5s), sauvegarde avant, répétition à blanc.
-- Retour arrière : scripts/203-revenir.sql (retire la fonction, rien d'autre). Prouvée par tests/203_rapport_categories_factures.sql.
--
-- Ce que rend la fonction, pour le mois de p_mois (le jour est ignoré) : une rangée par FACTURE ayant au moins une part dans la ligne p_ligne (les codes de 195 ;
-- une ligne inconnue ne rend rien). montant_ht = le HT de la facture, montant_ligne = la somme de ses parts dans la ligne (avoirs en moins pour les deux) ;
-- montant_reste = ce qui, dans montant_ligne, vient de la rangée « reste » (vide s'il n'y en a pas) ; sans_ligne = la part vient de « toute_la_facture » (aucune ligne lue).
-- Les règles sont CELLES DE 195 (même tri des factures par v_td_factures, mêmes parts, même case de ligne, même signe, sans les factures sans HT d'en-tête) : la somme de
-- montant_ligne = montant_ht de rapport_categories_achat pour ce mois et cette ligne, au centime (le test R5b-B1 le verrouille : changer 195 oblige à changer 203).
-- Forme : v_affectation_lignes n'est lue QUE pour les factures du mois demandé, une par une (« offset 0 » : la sous-requête n'est pas aplatie).
-- Vitesse (scripts/203-volume.sql, factures de 20 lignes réparties sur 24 mois, lecture d'UN mois sous porte, meilleur de 5) : voir VITESSE ci-dessous.
-- VITESSE : 22 ms à 1 000 factures, 64 ms à 3 000, 145 ms à 10 000 (seuils 1 000, 3 000 et 8 000 ms), Mac, 25/12/2026. Aucune vraie base mesurée.

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or to_regclass('public.v_td_factures') is null or not exists (select 1 from pg_roles where rolname = 'porte') then
    raise exception '203 demande les migrations 036 (v_td_factures) et 100 (v_affectation_lignes) et le rôle porte';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

create or replace function public.rapport_categories_factures(p_mois date, p_ligne text)
returns table (facture_id uuid, numero text, fournisseur_affiche text, date_facture date, date_ref date, type_document text, statut text,
               montant_ht numeric, montant_ligne numeric, montant_reste numeric, sans_ligne boolean)
language sql stable security invoker
as $$
  with compte as materialized (
    select f.facture_id, f.numero, f.fournisseur_affiche, f.date_facture, f.date_ref, f.type_document, f.statut, f.mois, f.montant_ht
      from public.v_td_factures f
     where f.statut <> 'refusee' and f.date_future is false
  ), periode as (
    select c.* from compte c where c.mois = date_trunc('month', p_mois)::date and c.montant_ht is not null
  )
  select c.facture_id, c.numero::text, c.fournisseur_affiche::text, c.date_facture::date, c.date_ref::date, c.type_document::text, c.statut::text,
         c.montant_ht, p.montant_ligne, p.montant_reste, p.sans_ligne
    from periode c
   cross join lateral (
     select sum(q.montant) as montant_ligne, sum(q.montant) filter (where q.rangee = 'reste') as montant_reste, bool_or(q.rangee = 'toute_la_facture') as sans_ligne
       from (
         select case when coalesce(a.categorie, '') <> '' then a.categorie when a.categorie_utile is false then 'aucun_chantier' else 'a_choisir' end as ligne,
                case when a.type_document = 'avoir' then -a.part_montant_ht else a.part_montant_ht end as montant,
                a.rangee
           from public.v_affectation_lignes a
          where a.facture_id = c.facture_id and a.part_montant_ht is not null
         offset 0
       ) q
      where q.ligne = p_ligne
     having count(*) > 0
   ) p
   order by c.date_ref desc, c.fournisseur_affiche, c.numero, c.facture_id
$$;
comment on function public.rapport_categories_factures(date, text) is 'Les factures comptées dans une ligne du rapport des achats par catégorie (203) : une rangée par facture du mois de p_mois ayant une part dans la ligne p_ligne ; la somme de montant_ligne égale le montant de cette ligne dans rapport_categories_achat (195). Lecture seule.';

-- Les droits : porte seulement (l'écran), jamais n8n ni les robots.
revoke all on function public.rapport_categories_factures(date, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.rapport_categories_factures(date, text) to porte;
