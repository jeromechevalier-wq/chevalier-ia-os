-- 167 : LE CHANTIER DE LA FACTURE SUIT LA LISTE « TOUTE LA FACTURE » (décision du propriétaire, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE. À installer AVANT l'écran de la même PR (qui retire les boutons « Relier à un chantier » et « Changer de chantier »).
-- Avant : la liste « Toute la facture » (affecter_facture, 100) rangeait une réponse, jamais factures_identite.chantier_id. Or la colonne « Chantier » de la liste des factures,
-- son tri, sa recherche, l'export et le filtre de l'assistant lisent chantier_id : ils ne suivaient que les deux boutons.
-- Après : chaque réponse « Où » de TOUTE la facture posée par une personne (écran ou assistant : la même porte, affecter_facture, dont le corps ne change pas) écrit aussi chantier_id :
-- le chantier choisi ; VIDE pour Stock, Aucun chantier et « À choisir ». Facture à traiter comprise. Un choix sur un bon ou une ligne n'y touche pas.
--
-- Ce que fait ce fichier :
--   1. chantier_suit_reponse(facture, chantier), neuve : vrai si ce chantier est EXACTEMENT ce que dit la réponse « Où » de toute la facture en vigueur, posée par une personne.
--   2. factures_identite_garde (corps de 160 mot pour mot, un bloc « 167 ») : sur une facture dont l'agence est validée, chantier_id peut prendre CETTE valeur, vide comprise.
--      Relier (005) et changer (026, 034) gardent leurs règles. Une facture rejetée reste figée.
--   3. affectation_miroir_chantier (corps de 100 mot pour mot, une ligne « 167 ») : pas de réponse en double quand le chantier de la facture vient de la réponse elle-même.
--   4. Deux déclencheurs neufs : zy_chantier_suit_reponse (après une réponse, écrit chantier_id) et ab_chantier_garde_reponse (valider l'agence, ou rouvrir, remettait chantier_id
--      à vide : il garde le chantier de la réponse en vigueur). 
--   5. factures_decisions_garde (corps de 113 mot pour mot, une condition « 167 ») : comme avant 167, un chantier choisi dans la liste puis fermé n'empêche pas de valider l'agence.
--      Limite : annuler le rejet d'une telle facture la remet « à traiter » (règle de 113 pour un chantier fermé).
-- AUCUNE LIGNE EXISTANTE N'EST MODIFIÉE. Les réponses posées AVANT 167 ne remontent pas toutes seules : scripts/167-comptage.sql les compte, scripts/167-rattrapage.sql les fait suivre
-- (éteint : seulement avec l'accord du propriétaire).
-- NE CHANGENT PAS : budgets, dépenses et chiffres par chantier d'une facture affectée (ils lisent les réponses, 103 et 108).
-- DROITS : aucun droit de table de plus, aucun « security definer » ; la fonction neuve est exécutable par les rôles qui passent par le garde-fou.
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 100, 113 et 160. Rejouable. PIÈGE DU REJEU : après un rejeu de 004, 026, 143 ou 160 (garde-fou), de 100 (miroir), de 113 (validation) ou de 007 (droits) : REJOUER 167.
-- Retour arrière : scripts/167-revenir.sql, à jouer AVANT 160-revenir.sql, 113-revenir.sql et 100-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.affectation_miroir_chantier()') is null then
    raise exception '167 demande la migration 100 (affecter une facture)';
  end if;
  if to_regprocedure('public.annuler_rejet_facture(uuid, text, text, uuid)') is null then
    raise exception '167 demande la migration 113 (rejeter une facture)';
  end if;
  if to_regprocedure('public.rendre_cle_facture_rejetee(uuid, text, uuid)') is null then
    raise exception '167 demande la migration 160 (une copie rejetée ne compte plus)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Ce que dit la réponse en vigueur
create or replace function public.chantier_suit_reponse(p_facture_id uuid, p_chantier_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select a.origine = 'personne' and (case when a.reponse = 'chantier' then a.chantier_id end) is not distinct from p_chantier_id
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'facture' order by a.ordre desc limit 1), false)
$$;
comment on function public.chantier_suit_reponse(uuid, uuid) is '167 : vrai si ce chantier (ou vide) est exactement ce que dit la réponse « Où » de toute la facture en vigueur, posée par une personne.';

-- ------------------------------------------------------------------ 2. Le garde-fou de l'identité (corps de 160 mot pour mot ; seul le bloc « 167 » change)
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
  -- 167 : début. Le chantier de la facture suit la réponse « Où » de toute la facture : permis seulement vers la valeur EXACTE de la réponse en vigueur posée par une personne
  -- (vide pour Stock, Aucun chantier et « À choisir »). Aucune marque de session : c'est la réponse rangée qui fait foi.
  if not v_lien and v_statut = 'acceptee' and new.chantier_id is distinct from old.chantier_id then
    v_lien := public.chantier_suit_reponse(old.id, new.chantier_id);
  end if;
  -- 167 : fin.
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

-- ------------------------------------------------------------------ 3. Le miroir du cadre (corps de 100 mot pour mot ; seule la ligne « 167 » change)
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
    if v_cur.origine = 'personne' and v_cur.reponse = 'chantier' and v_cur.chantier_id = new.chantier_id then return null; end if;   -- 167 : la réponse dit déjà ce chantier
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

-- ------------------------------------------------------------------ 4. Le chantier suit la réponse
-- « zy » : avant le journal du socle (zz) et avant le rangement de la répartition (108, par instruction).
create or replace function public.chantier_suit_affectation() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_ch uuid := case when new.reponse = 'chantier' then new.chantier_id end;
begin
  update public.factures_identite set chantier_id = v_ch where id = new.facture_id and chantier_id is distinct from v_ch;
  return null;
end $$;
drop trigger if exists zy_chantier_suit_reponse on public.affectations_achats;
create trigger zy_chantier_suit_reponse after insert on public.affectations_achats for each row
  when (new.question = 'ou' and new.niveau = 'facture' and new.origine = 'personne') execute function public.chantier_suit_affectation();

-- « ab » : avant le garde-fou (ac_identite_garde), qui voit donc un chantier inchangé.
create or replace function public.chantier_garde_reponse() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.chantier_suit_reponse(old.id, old.chantier_id) then new.chantier_id := old.chantier_id; end if;
  return new;
end $$;
drop trigger if exists ab_chantier_garde_reponse on public.factures_identite;
create trigger ab_chantier_garde_reponse before update of chantier_id on public.factures_identite for each row
  when (old.chantier_id is not null and new.chantier_id is null) execute function public.chantier_garde_reponse();

-- ------------------------------------------------------------------ 5. Valider l'agence (corps de 113 mot pour mot ; seule la condition « 167 » change)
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
    if v_ch is not null and not public.chantier_suit_reponse(new.facture_id, v_ch) then   -- 167 : un chantier choisi dans la liste a été vérifié à ce moment-là ; fermé depuis, il ne bloque pas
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

-- ------------------------------------------------------------------ 6. Droits (refaits à chaque passage : 007 redonne tout)
do $$
declare f text;
begin
  foreach f in array array['chantier_suit_reponse(uuid, uuid)', 'chantier_suit_affectation()', 'chantier_garde_reponse()'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte, robot_reflets', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
