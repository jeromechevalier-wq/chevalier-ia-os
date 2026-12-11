-- 078 : RETOUR ARRIÈRE. Retire le déclencheur posé sur fournisseurs (D10 bis), la vue v_contacts_fournisseur et les droits de la porte sur la table et les fonctions
-- des contacts. Ce n'est PAS une migration (joué par le test 78).
-- GARDÉ exprès : la table contacts_fournisseur, son cadenas et TOUTES ses lignes (rien n'est effacé), et la colonne fournisseurs.email (jamais touchée par 078).
-- Pour réinstaller : migrations/078_contacts_fournisseur.sql (sa reprise ne double rien : un fournisseur qui a déjà un contact n'en reçoit pas).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

drop trigger if exists zc_fournisseurs_contact_email on public.fournisseurs;
drop view if exists public.v_contacts_fournisseur;
do $$
declare f text;
begin
  if to_regclass('public.contacts_fournisseur') is not null then
    revoke all on public.contacts_fournisseur from porte;
  end if;
  foreach f in array array['ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'modifier_contact_fournisseur(uuid, jsonb, text, uuid)',
                           'retirer_contact_fournisseur(uuid, text, uuid)', 'remettre_contact_fournisseur(uuid, text, uuid)'] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke all on function public.%s from porte', f);
    end if;
  end loop;
end $$;
