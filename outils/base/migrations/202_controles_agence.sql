-- 202 : le statut des contrôles des factures (138) est aussi redemandé quand une AGENCE change (statut des contrôles, PR A1b, 24/12/2026).
-- PAS ENCORE INSTALLÉE. Après 138, dans chaque espace qui l'a : sauvegarde, répétition à blanc, une transaction. Aucune donnée touchée : une fonction et deux déclencheurs.
-- POURQUOI : depuis le contrôle « Agence du fournisseur » (règle en version 6), une agence créée, désactivée, fusionnée ou renommée peut changer la pastille d'une facture
-- (agence proposée d'après le SIRET ou la ville, libellé de l'agence choisie). 138 ne demande un recalcul que si une agence change d'ENTREPRISE.
-- Une demande « toutes » : le serveur recalcule toute la liste de toute façon et ne range que les factures dont la pastille change.
-- Fonction et déclencheurs À PART de ceux de 138 (un rejeu de 138 ne les retire pas). APRÈS TOUT REJEU DE 007 : rien à rejouer ici (aucun droit posé).
-- Retour arrière : scripts/202-revenir.sql (et scripts/138-revenir.sql les retire aussi). Prouvée par le test 202.

do $$ begin
  if to_regclass('public.factures_controles_a_refaire') is null then
    raise exception '202 demande la migration 138 (statut des contrôles des factures)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

create or replace function public.factures_controles_apres_agence() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.factures_controles_a_refaire (portee, raison) select 'toutes', 'fournisseur' where exists (select 1 from nouvelles);
    return null;
  end if;
  -- Les seules colonnes que lit la liste (le changement d'entreprise a déjà sa demande, posée par 138).
  insert into public.factures_controles_a_refaire (portee, raison)
  select 'toutes', 'fournisseur'
   where exists (select 1 from nouvelles n join anciennes o on o.id = n.id
                  where (n.siret, n.ville, n.nom_agence, n.actif, n.fusionne_dans, n.archive_le)
                        is distinct from (o.siret, o.ville, o.nom_agence, o.actif, o.fusionne_dans, o.archive_le));
  return null;
end $$;
revoke all on function public.factures_controles_apres_agence() from public;

drop trigger if exists zy_controles_agence_ajout on public.etablissements_fournisseur;
create trigger zy_controles_agence_ajout after insert on public.etablissements_fournisseur referencing new table as nouvelles
  for each statement execute function public.factures_controles_apres_agence();
drop trigger if exists zy_controles_agence on public.etablissements_fournisseur;
create trigger zy_controles_agence after update on public.etablissements_fournisseur referencing old table as anciennes new table as nouvelles
  for each statement execute function public.factures_controles_apres_agence();
