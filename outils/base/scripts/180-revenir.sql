-- 180 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- N'EFFACE AUCUNE LIGNE : la table achats_bl_ecritures_main et ses textes restent, lisibles par le propriétaire. Il retire la vue (l'écran ne montre plus rien d'écrit à la main), remet
-- noms_chantiers_lus_retenir de 158, reprend les droits et ARCHIVE le registre et le mode d'emploi. Les chantiers déjà choisis restent.
-- À jouer AVANT 157-revenir.sql, 139-revenir.sql, 158-revenir.sql et 136-revenir.sql. Rejouer 180 remet tout. Rejouable.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
create or replace function public.noms_chantiers_lus_retenir() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_texte text; v_cle text; v_fournisseur uuid;
begin
  select b.chantier_lu into v_texte from public.bons_chantiers_lus(new.facture_id) b where b.numero = new.bon_numero;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or public.nom_chantier_est_depot(v_cle) then
    return null;
  end if;
  v_fournisseur := public.fournisseur_facture_ia(new.facture_id);
  if v_fournisseur is null then   -- 158 : fournisseur inconnu : rien n'est retenu, et le choix du chantier réussit
    return null;
  end if;
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur DE CE FOURNISSEUR, 158) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.fournisseur_id = v_fournisseur and n.archive_le is null) then
    return null;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id, fournisseur_id) values (left(v_texte, 200), v_cle, new.chantier_id, v_fournisseur)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;
drop view if exists public.v_bl_ecritures_main;
do $$ begin
  if to_regclass('public.achats_bl_ecritures_main') is not null then
    revoke all on public.achats_bl_ecritures_main from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
    revoke insert (bl_recu_id, rang, texte, sur, ligne_reference, ligne_designation, lecture_ref) on public.achats_bl_ecritures_main from robot_lecture;
  end if;
end $$;
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'achats_bl_ecritures_main' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'achats_bl_ecritures_main' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'achats_bl_ecritures_main' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
