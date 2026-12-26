-- 220 : RETOUR ARRIÈRE (pas une migration ; joué par le test 220). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Les liens « personne » sont ARCHIVÉS (jamais supprimés) ; les deux colonnes et la contrainte élargie restent (les lignes archivées les portent) ; le
-- cadenas de 177 est remis ici mot pour mot. v_choix_ia_retenus reste telle quelle (elle écarte les lignes « personne », ce qui ne change rien après le retour).
do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

drop trigger if exists zzzz_personne_choix_pose on public.affectations_achats;
drop trigger if exists zzzz_personne_choix_pose on public.factures_identite;

do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'noms_chantiers_lus' and column_name = 'personne_ref') then
    foreach v_e in array public.espaces_connus() loop
      perform set_config('app.espace_id', v_e, true);
      perform set_config('app.noms_chantiers_lus_porte', '1', true);
      update public.noms_chantiers_lus set archive_le = now(), archive_par = 'migration' where espace_id = v_e and case_code = 'personne' and archive_le is null;
      perform set_config('app.noms_chantiers_lus_porte', '', true);
    end loop;
    perform set_config('app.espace_id', v_avant, true);
  end if;
end $$;

create or replace function public.noms_chantiers_lus_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_porte boolean := coalesce(current_setting('app.noms_chantiers_lus_porte', true), '') = '1' and not v_robot;
begin
  if not v_porte then
    raise exception 'Une écriture de chantier se retient en choisissant le chantier d''un bon de livraison, et se supprime dans les Réglages' using errcode = 'P0001', detail = 'nom_par_bouton';
  end if;
  if tg_op = 'INSERT' then
    new.cle := public.norme_nom_chantier(new.ecrit);
    if new.cle is null or (new.case_code = 'chantier' and public.nom_chantier_est_depot(new.cle)) then   -- 177 : « Dépôt … » est justement ce que l'on lit pour une agence
      raise exception '« Dépôt » ou un texte vide ne se retient pas' using errcode = 'P0001', detail = 'nom_depot';
    end if;
    if new.case_code = 'agence' then new.cle := 'agence:' || new.cle; end if;   -- 177
    if new.fournisseur_id is null then
      raise exception 'Une écriture se retient pour un fournisseur : celui de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
    end if;
    return new;
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or new.case_code is distinct from old.case_code or new.agence_id is distinct from old.agence_id   -- 177
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;

drop view if exists public.v_personnes_lues_retenues, public.v_personnes_lues_bons, public.v_personnes_lues_factures;
drop function if exists public.personne_choix_pose();
drop function if exists public.personne_compter(uuid, text);
drop function if exists public.dire_personne_lue(uuid, text, text, text, uuid);
drop function if exists public.personnes_lues_de_facture(uuid);
drop function if exists public.date_de_bon(text);
drop function if exists public.personne_chantiers_du_jour(text, text, date);
drop view if exists public.v_personnes_heures;
drop function if exists public.personne_correspond(text, text);
drop function if exists public.personnes_heures_existent();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
