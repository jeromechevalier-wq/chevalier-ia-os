-- 167 : RETOUR ARRIÈRE (pas une migration ; joué par le test 167). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 160-revenir.sql, 113-revenir.sql et 100-revenir.sql. Remettre d'abord l'écran d'avant (sinon plus aucun geste
-- ne remplit la colonne « Chantier »). Aucune ligne écrite : les chantiers déjà posés sur les factures restent.
drop trigger if exists zy_chantier_suit_reponse on public.affectations_achats;
drop trigger if exists ab_chantier_garde_reponse on public.factures_identite;
drop function if exists public.chantier_suit_affectation();
drop function if exists public.chantier_garde_reponse();
-- Le garde-fou : corps de 160 mot pour mot.
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
        v_correction boolean;   -- 143
        v_cle_rendue boolean;   -- 160
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  -- 143 : début. La correction d'une facture dont l'agence est validée (marque posée par recaler_numero_facture_validee et changer_agence_facture, pour CETTE facture et
  -- cette transaction) : la clé du numéro, l'agence, le fournisseur et le SIREN de la fiche peuvent changer. Jamais le chantier par cette marque.
  v_correction := v_statut = 'acceptee' and coalesce(nullif(current_setting('app.correction_validee', true), ''), '') = old.id::text;
  -- 143 : fin.
  -- 160 : début. La clé du numéro d'une facture REJETÉE passe à la fiche gardée qui la réclame (marque posée par rendre_cle_facture_rejetee, pour CETTE facture et cette
  -- transaction) : UNE seule chose est permise, numero_normalise qui passe d'une valeur à vide ; ni SIREN, ni fournisseur, ni agence, ni chantier.
  v_cle_rendue := v_statut = 'refusee' and coalesce(nullif(current_setting('app.cle_rendue', true), ''), '') = old.id::text
                  and old.numero_normalise is not null and new.numero_normalise is null
                  and (new.fournisseur_siren, new.fournisseur_id, new.etablissement_id) is not distinct from (old.fournisseur_siren, old.fournisseur_id, old.etablissement_id);
  -- 160 : fin.
  if v_statut <> 'a_valider' then
    if ((new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
        is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id) and not v_correction and not v_cle_rendue)   -- 143 : « and not v_correction » ; 160 : « and not v_cle_rendue »
       or (new.chantier_id is distinct from old.chantier_id and not v_lien) then
      raise exception 'Facture déjà décidée : son identité (fournisseur, numéro, agence, chantier) ne change plus (la réouverture passe par rouvrir_facture)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif new.archive_le is distinct from old.archive_le then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  return new;
end $$;
-- Le miroir : corps de 100 mot pour mot.
create or replace function public.affectation_miroir_chantier() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_cur record;
begin
  if v_robot or not public.est_personne_valide(v_qui) then return null; end if;
  begin
    if not exists (select 1 from public.affectations_achats a where a.facture_id = new.id and a.question = 'ou' and a.niveau = 'facture' and a.origine = 'personne') then
      return null;
    end if;
    select a.reponse, a.chantier_id, a.origine into v_cur from public.affectations_achats a
     where a.facture_id = new.id and a.question = 'ou' and a.niveau = 'facture' order by a.ordre desc limit 1;
    if v_cur.origine = 'cadre_chantier' and v_cur.chantier_id = new.chantier_id then return null; end if;
    perform set_config('app.affectation_miroir', 'oui', true);
    insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, origine)
    values (new.id, 'ou', 'facture', 'chantier', new.chantier_id, 'cadre_chantier');
    perform set_config('app.affectation_miroir', '', true);
  exception when others then
    perform set_config('app.affectation_miroir', '', true);
    raise warning 'Affectation : la copie du cadre « Chantier » n''a pas pu être écrite (%)', sqlstate;
  end;
  return null;
end $$;
-- La validation de l'agence : corps de 113 mot pour mot.
create or replace function public.factures_decisions_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture; v_ag uuid; v_actif boolean; v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean;
begin
  perform 1 from public.factures_identite where id = new.facture_id for update;
  v_statut := public.statut_de_facture(new.facture_id);
  if new.decision in ('accepter', 'refuser') then
    if v_statut <> 'a_valider'
       -- 113 : le rejet d'une facture dont l'agence est choisie, seulement par rejeter_facture (marque de transaction = cette facture).
       and not (new.decision = 'refuser' and v_statut = 'acceptee'
                and coalesce(nullif(current_setting('app.rejet_interne', true), ''), '') = new.facture_id::text) then
      raise exception 'Facture déjà décidée : la réouverture passe par rouvrir_facture' using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
    if new.decide_par_id is null then
      raise exception 'Décision refusée : identifiant du décideur manquant' using errcode = 'P0001', detail = 'decideur_manquant';
    end if;
  elsif new.decision = 'rejet_annule' then
    -- 113 : on n'annule que le rejet d'une facture rejetée (jamais sur une facture dont l'agence est choisie, ni sur une « à valider »).
    if v_statut <> 'refusee' then
      raise exception 'Annulation refusée : la facture n''est pas rejetée' using errcode = 'P0001', detail = 'facture_non_rejetee';
    end if;
  elsif v_statut = 'a_valider' then
    raise exception 'Réouverture refusée : la facture n''est pas encore décidée' using errcode = 'P0001', detail = 'facture_non_decidee';
  end if;
  if new.decision = 'accepter' then
    select i.etablissement_id, i.chantier_id into v_ag, v_ch from public.factures_identite i where i.id = new.facture_id;
    if v_ch is not null then
      select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
      if v_ch_statut = 'termine' then
        raise exception 'Acceptation refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
      elsif v_ch_statut = 'suspendu' then
        raise exception 'Acceptation refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
      end if;
      if v_ch_archive then
        raise exception 'Acceptation refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
      end if;
    end if;
    if v_ag is null then
      raise exception 'Acceptation refusée : choisissez l''agence du fournisseur (agence obligatoire)' using errcode = 'P0001', detail = 'agence_obligatoire';
    end if;
    select e.actif into v_actif from public.etablissements_fournisseur e where e.id = v_ag;
    if v_actif is not true then
      raise exception 'Acceptation refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
  end if;
  return new;
end $$;

drop function if exists public.chantier_suit_reponse(uuid, uuid);
