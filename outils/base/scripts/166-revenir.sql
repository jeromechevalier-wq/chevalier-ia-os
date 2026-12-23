-- 166 : RETOUR ARRIÈRE (pas une migration ; joué par le test 166). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les écritures retenues depuis « Toute la facture » restent (elles se suppriment dans
-- les Réglages) et sont encore proposées sur les bons.
--   Il débranche la mémoire de « Toute la facture », retire à `porte` la lecture de v_chantiers_lus_factures (l'écran et l'assistant ne proposent plus rien sur « Toute la facture », sans
--   erreur) et remet v_noms_chantiers_lus_fournisseurs de 158 mot pour mot. Les bons gardent leur mémoire et leurs propositions (136, 158).
--   ORDRE, pour retirer aussi 158 ou 136 : ce script d'ABORD. Un rejeu de 007 redonne la vue à `porte` : rejouer 136, 158, puis ce script.
--   Pour tout remettre : migrations/166_nom_chantier_toute_la_facture.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.nom_chantier_lu_facture(uuid)') is null then
    raise exception '166-revenir : la migration 166 n''est pas installée';
  end if;
end $$;
drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.affectations_achats;
drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.factures_identite;
revoke all on public.v_chantiers_lus_factures from public, porte, robot_reflets, indicateurs;
create or replace view public.v_noms_chantiers_lus_fournisseurs with (security_invoker = true) as
with retenues as (select distinct n0.fournisseur_id, n0.cle from public.noms_chantiers_lus n0 where n0.archive_le is null and n0.fournisseur_id is not null),
portes as (   -- comme 136 : aucune facture lue si aucune écriture n'est retenue ; et seuls les bons des fournisseurs qui en ont une sont lus
  select f.fournisseur_id, k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
   cross join lateral public.bons_chantiers_lus(i.id) b
   cross join lateral (select public.norme_nom_chantier(b.chantier_lu) as cle) k
   where exists (select 1 from retenues) and f.fournisseur_id in (select r.fournisseur_id from retenues r)
     and (f.fournisseur_id, k.cle) in (select r.fournisseur_id, r.cle from retenues r)
   group by 1, 2
)
select n.espace_id, n.id, n.ecrit, n.chantier_id, ch.nom as chantier_nom,
       (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) as chantier_ferme,
       n.cree_le as retenu_le, coalesce(p.nb, 0) as nb_proposes, n.fournisseur_id, fo.nom as fournisseur_nom
  from public.noms_chantiers_lus n
  join public.chantiers ch on ch.id = n.chantier_id
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join portes p on p.fournisseur_id = n.fournisseur_id and p.cle = n.cle
 where n.archive_le is null;
comment on view public.v_noms_chantiers_lus_fournisseurs is 'Réglages › Achats › « Noms de chantiers lus » : les écritures retenues en vigueur, leur fournisseur, leur chantier, et le nombre de bons de ce fournisseur qui portent cette écriture.';
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
