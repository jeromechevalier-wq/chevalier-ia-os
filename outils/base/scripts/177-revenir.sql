-- 177 : RETOUR ARRIÈRE (pas une migration ; joué par le test 177). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les liens (agences et noms exacts compris), leur étoile et leurs verdicts restent.
--   Il débranche les compteurs et la mémoire de l'agence, remet mot pour mot le cadenas et la proposition de 158, et ferme à `porte` les deux vues, l'étoile et l'écriture « proposée » :
--   l'écran se replie seul (la table d'avant, l'agence proposée comme avant). Les liens de chantiers restent proposés, étoile éteinte comprise (158 ne la connaît pas).
--   ORDRE : AVANT 175-revenir, 166-revenir, 158-revenir et 136-revenir. Un rejeu de 007 redonne les vues à `porte` : rejouer ce script. Pour tout remettre : migrations/177_memoire_choix_ia.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.choix_ia_verdicts') is null then raise exception '177-revenir : la migration 177 n''est pas installée'; end if;
end $$;
drop trigger if exists zz_choix_ia_agence_posee on public.factures_identite;
drop trigger if exists zzz_choix_ia_chantier_pose on public.factures_identite;
drop trigger if exists zzz_choix_ia_chantier_pose on public.affectations_achats;
revoke all on public.v_agences_lues_factures, public.v_choix_ia_retenus from public, porte, robot_reflets, indicateurs;
revoke insert on public.choix_ia_verdicts from porte;
revoke update (mode_ia) on public.noms_chantiers_lus from porte;
revoke all on function public.poser_agence_facture_proposee(uuid, uuid, uuid, text, text, uuid), public.regler_mode_choix_ia(uuid, text, text) from public, porte;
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
    if new.cle is null or public.nom_chantier_est_depot(new.cle) then
      raise exception '« Dépôt » ou un texte vide ne se retient pas' using errcode = 'P0001', detail = 'nom_depot';
    end if;
    if new.fournisseur_id is null then   -- 158
      raise exception 'Une écriture se retient pour un fournisseur : celui de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
    end if;
    return new;
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)   -- 158 : figé, sauf de vide à rempli (rattrapage)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;
create or replace function public.proposition_chantier_lu(p_texte text, p_fournisseur_id uuid)
returns table(cle text, chantier_id uuid, source text, raison text)
language sql   -- volatile (défaut), comme 136 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with c as (select public.norme_nom_chantier(p_texte) as cle),
  candidats as (
    select ch.id, 'nom'::text as source, (ch.statut::text not in ('en_preparation', 'en_cours')) as ferme
      from c join public.chantiers ch on public.norme_nom_chantier(ch.nom) = c.cle
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle) and not ch.archive
    union all
    select ch.id, 'ecriture'::text, (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours'))
      from c join public.noms_chantiers_lus n on n.cle = c.cle and n.archive_le is null and n.fournisseur_id = p_fournisseur_id
      join public.chantiers ch on ch.id = n.chantier_id
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle)
  ), bilan as (
    select count(distinct k.id) as nb, min(k.id::text)::uuid as id, bool_or(k.ferme) as ferme from candidats k
  )
  select c.cle,
         case when b.nb = 1 and not b.ferme then b.id end,
         case when b.nb = 1 and not b.ferme then case when exists (select 1 from candidats k where k.source = 'nom') then 'nom' else 'ecriture' end end,
         case when c.cle is null or public.nom_chantier_est_depot(c.cle) then 'depot'
              when b.nb = 0 then 'inconnu' when b.nb > 1 then 'ambigu' when b.ferme then 'ferme' end
    from c cross join bilan b
$$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
