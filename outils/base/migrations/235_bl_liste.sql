-- 235 : LA LISTE « BONS DE LIVRAISON » (écran du menu Achats, 27/12/2026). PLAN : PAS ENCORE INSTALLÉE. Rejouable. Modifie des données existantes : NON (une vue, aucune table,
-- aucune ligne). Aucune fonction « security definer ». Aucune IA. Le code marche sans elle (l'écran dit « pas encore installé »).
--
-- CE QU'ELLE AJOUTE : la fonction bl_liste() (ce que l'écran appelle : toute la liste en UN appel, le bon reçu le plus récemment d'abord) et la vue v_bl_liste, une ligne par bon de livraison VISIBLE (scanné ou saisi à la main, pas supprimé) avec ce que la liste montre :
--   fournisseur, numéro, date, agence, chantier et montants (ceux de la saisie à la main, 233 ; vides pour un bon scanné : la lecture ne les donne pas), et sa facture :
--   « liee » (le numéro de la facture), « a_valider » (le bon est proposé à une facture : quelqu'un doit dire oui ou non), « pas_arrivee » (aucune facture ne le cite encore).
--
-- LA RÈGLE N'EST ÉCRITE QU'À UN ENDROIT : « liée » et « à valider » sont ceux de v_bl_rapprochement (157, 179), lue UNE fois et regroupée par bon. Rien n'est recalculé ici :
--   la liste dit toujours la même chose que la fiche de la facture.
-- VITESSE (base jetable, 27/12/2026, 60 % des bons « à valider ») : 1 000 bons = 0,09 s ; 10 000 bons = 0,6 s, quel que soit le nombre de lignes demandées (le rapprochement est calculé
--   en entier à chaque lecture). L'écran appelle donc la FONCTION, une seule fois : lue page par page (1 000 lignes), la vue referait ce calcul à chaque page (11 fois pour 10 000 bons).
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 179 (rapprochement), 206 (bons supprimés), 221 (nom du chantier en vigueur) et 233 (bon saisi à la main). APRÈS UN REJEU DE 007 (droits) : REJOUER 235.
-- Retour arrière : scripts/235-revenir.sql (retire la fonction et la vue ; aucune ligne touchée). Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 235_bl_liste.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_rapprochement') is null or to_regclass('public.v_achats_supprimes') is null or to_regclass('public.achats_bl_saisies_main') is null
     or to_regclass('public.v_chantiers_en_vigueur') is null then
    raise exception '235 demande les migrations 179 (rapprochement des bons), 206 (suppression avec trace), 221 (nom du chantier en vigueur) et 233 (bon saisi à la main)';
  end if;
end $$;

create or replace view public.v_bl_liste with (security_invoker = true) as
with rap as materialized (   -- le rapprochement, lu une seule fois : par bon, sa facture liée (sinon celle qui le propose) et les deux comptes
  select x.bl_recu_id,
         count(distinct x.facture_id) filter (where x.sens = 'lie') as nb_liees,
         count(distinct x.facture_id) filter (where x.sens = 'propose') as nb_a_valider,
         (array_agg(x.facture_id order by case x.sens when 'lie' then 1 else 2 end, x.date_facture, x.facture_id))[1] as facture_id
    from public.v_bl_rapprochement x
   where x.bl_recu_id is not null and x.sens in ('lie', 'propose')
   group by x.bl_recu_id
)
select r.bl_recu_id, r.recu_le, r.numero, r.date_bon, r.numero_origine, r.etat as etat_lecture,
       (r.fichier_path is not null) as a_fichier, (s.id is not null) as saisi_main,
       coalesce(s.fournisseur_id, fl.id) as fournisseur_id,
       coalesce(nullif(btrim(fo.nom_court), ''), fo.nom, r.fournisseur) as fournisseur,
       s.etablissement_id as agence_id, coalesce(nullif(btrim(e.nom_agence), ''), e.ville) as agence,
       s.chantier_id, c.nom as chantier, s.montant_ht, s.montant_ttc,
       case when coalesce(p.nb_liees, 0) > 0 then 'liee' when coalesce(p.nb_a_valider, 0) > 0 then 'a_valider' else 'pas_arrivee' end as etat_facture,
       p.facture_id, f.numero as facture_numero, coalesce(p.nb_liees, 0)::int as nb_factures_liees, coalesce(p.nb_a_valider, 0)::int as nb_factures_a_valider
  from public.v_bl_recus r
  left join public.achats_bl_saisies_main s on s.bl_recu_id = r.bl_recu_id
  left join lateral (select x.id from public.fournisseurs x where s.id is null and r.siren is not null and x.siren = r.siren order by x.id limit 1) fl on true
  left join public.fournisseurs fo on fo.id = coalesce(s.fournisseur_id, fl.id)
  left join public.etablissements_fournisseur e on e.id = s.etablissement_id
  left join public.v_chantiers_en_vigueur c on c.id = s.chantier_id   -- 221 : le nom EN VIGUEUR (celui du logiciel de chantier pour un chantier relié)
  left join rap p on p.bl_recu_id = r.bl_recu_id
  left join public.factures f on f.id = p.facture_id;
comment on view public.v_bl_liste is
  'La liste « Bons de livraison » : une ligne par bon visible (scanné ou saisi), avec sa facture : liee, a_valider ou pas_arrivee (la règle est celle de v_bl_rapprochement, lue une fois).';

-- Toute la liste en un appel (l'écran) : le bon reçu le plus récemment d'abord. Sous les droits de qui appelle (aucun « security definer ») : son espace seulement.
create or replace function public.bl_liste() returns setof public.v_bl_liste
language sql stable
set search_path = public, pg_temp as $$
  select v.* from public.v_bl_liste v order by v.recu_le desc, v.bl_recu_id
$$;
comment on function public.bl_liste() is 'La liste « Bons de livraison » en un appel : les rangées de v_bl_liste, le bon reçu le plus récemment d''abord.';

-- Droits (007 redonne tout au rejeu : repris ici à CHAQUE passage) : lues par la porte seulement ; ni n8n, ni robots, ni indicateurs.
revoke all on public.v_bl_liste from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.v_bl_liste to porte;
revoke all on function public.bl_liste() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant execute on function public.bl_liste() to porte;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
