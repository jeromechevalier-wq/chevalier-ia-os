-- 111 : la RELECTURE D'IDENTITÉ d'une facture « À valider » sans SIREN (16/12/2026).
-- PAS ENCORE INSTALLÉE. Installation seule, par son fichier, avec l'accord de Jérôme : sauvegarde avant, répétition à blanc, une transaction, chaque espace qui a 089.
--
-- Pourquoi : des factures lues avant la lecture du SIREN écrit seul (PR 1122, 1178) n'ont ni SIREN ni SIRET. Les relire « à fond » (089) remplacerait leurs lignes ; on ne veut ajouter
-- QUE l'identifiant du fournisseur (consigne de Jérôme du 16/12/2026 : « seuls SIREN/SIRET mis à jour, jamais une correction humaine écrasée, journal, annulable »).
--
-- Ce que fait ce fichier (aucune table ni colonne nouvelle, aucune ligne existante modifiée, AUCUNE fonction « security definer ») :
--   1. le cadenas de factures_scans = le corps de 089 MOT POUR MOT, plus : deux variables (v_nf, v_of), UNE branche `robot_lecture` « relecture:identite » (placée avant le refus final du rôle de
--      lecture), et « relecture:identite » ajouté à la liste refusée aux autres rôles. Le scan « relecture:identite » est la copie EXACTE du scan affiché (référence
--      « <facture>/<scan affiché> ») ; dans son analyse, seuls `fournisseur.siren`, `fournisseur.siret`, `fournisseur.tva` (complété seulement), `origine_identifiant` et `relecture_identite`
--      peuvent changer ; jamais le nom, l'adresse, ni un n° de TVA d'un autre pays de l'UE. SIREN de 9 chiffres à la clé de Luhn juste, SIRET de la même entreprise ou vide. Refusé : facture
--      décidée (même rouverte), archivée, corrigée (en vigueur), dont le SIREN ou le numéro a été corrigé un jour (même annulé), avec un fournisseur déjà choisi (`fournisseur_id`), déjà avec un SIREN
--      (fiche ou scan), lecture normale pas finie ou en erreur, scan affiché qui doute du fournisseur (`inversion`, `fournisseur_ecarte`, `fournisseur_doute`). Doublon (une autre fiche a ce SIREN
--      + numéro) : refus nommé `facture_doublon`, rien n'est écrit, aucune fusion. Le SIREN de la fiche est recalé par le déclencheur existant (004, 074), jamais par une écriture directe ;
--   2. le repère `relecture_identite()` lu par le serveur : « cette base accepte la relecture d'identité » (rôle de lecture seulement).
-- Le retour pour UNE facture (scan « reprise:relecture-identite ») passe par la branche des membres de robot_reflets, comme 089 : aucune branche à ajouter (scripts/111-revenir-facture.sql).
-- Prérequis : 070, 074 et 089 (sinon : erreur claire, rien ne change).
--   3. si 105 est installée (repère `historique_facture()`), la vue `v_historique_facture` est refaite (`create or replace view`, MÊMES colonnes ; 105, installée, ne change plus) : un scan
--      « relecture:identite » y est une « relecture du SIREN » (genre `relecture_identite`, résultat `lue`), jamais une lecture complète ; un appel payé sans scan du workflow
--      `relecture-identite` y est `essai_sans_resultat` / `sans_resultat_identite`. Les droits de la vue (105) sont gardés par « create or replace ».
-- REJEU : elle redéfinit `factures_scans_cadenas`, comme 057, 058, 069, 070, 074 et 089. APRÈS un rejeu de 057, 058, 069, 070, 074, 089 ou 105, REJOUER 111. Rejouable (deux fois de suite sans erreur).
-- Retour arrière : outils/base/scripts/111-revenir.sql (« drop function public.relecture_identite() », puis rejouer 089 pour le cadenas sans la branche et 105 pour la vue d'avant). Les scans déjà écrits restent (ajout seul).
-- Retour pour UNE facture : outils/base/scripts/111-revenir-facture.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.relecture_factures()') is null or to_regprocedure('public.facture_a_corrections_en_vigueur(uuid)') is null
     or to_regprocedure('public.correction_facture_entete()') is null or to_regprocedure('public.relecture_fond()') is null then
    raise exception '111 demande les migrations 070, 074 et 089';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas (corps de 089 mot pour mot ; deux variables et une branche de plus ; « relecture:identite » refusé aux autres rôles)
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_k record; v_i record; v_o record; v_nk record; v_base boolean; v_siren_ok boolean;
        v_nf jsonb; v_of jsonb;   -- 111 : le fournisseur du nouveau scan et celui du scan affiché
begin
  if current_user = 'robot_lecture' then
    if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier'
       and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]$'
       and new.facture_id is not null and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
       and exists (select 1 from public.factures_scans o
                    where o.id = left(new.source_ref, 36)::uuid and o.source_nom = 'courriel:courrier' and o.facture_id = new.facture_id) then
      return new;
    end if;
    -- 069 : le document suivant du même fichier.
    if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier'
       and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]/([2-9]|[1-9][0-9])$'
       and new.facture_id is null and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
       and exists (select 1 from public.factures_scans o
                    where o.id = left(new.source_ref, 36)::uuid and o.source_nom = 'courriel:courrier' and o.fichier_path = new.fichier_path) then
      -- Jamais un scan de plus sur une fiche EXISTANTE (même SIREN + numéro) : le déclencheur suivant l'y rattacherait. Même verrou que lui.
      select * into v_k from public.cles_facture(new.extraction, new.numero);
      if v_k.siren is not null and v_k.numero_normalise is not null then
        perform pg_advisory_xact_lock(hashtextextended('facture:' || public.espace_obligatoire() || ':' || v_k.siren || ':' || v_k.numero_normalise, 0));
        if exists (select 1 from public.factures_identite i where i.fournisseur_siren = v_k.siren and i.numero_normalise = v_k.numero_normalise) then
          raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
        end if;
      end if;
      return new;
    end if;
    -- 070 : la relecture d'une facture « À valider » : la copie exacte du scan affiché, son analyse complétée des seuls relevés (BL, prix imprimés).
    if tg_op = 'INSERT' and new.source_nom = 'relecture:facture' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      if new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         and left(new.source_ref, 36) = new.facture_id::text
         and public.statut_de_facture(new.facture_id) = 'a_valider'
         and exists (select 1 from public.factures_identite i where i.id = new.facture_id and i.archive_le is null)
         and not public.facture_a_corrections_en_vigueur(new.facture_id)   -- 074 : une correction annulée (retour à la valeur lue) ne bloque plus
         and exists (select 1 from public.factures_scans o
                      where o.id = right(new.source_ref, 36)::uuid and o.facture_id = new.facture_id
                        and o.rang = (select max(m.rang) from public.factures_scans m where m.facture_id = new.facture_id)
                        and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
                             new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
                            is not distinct from
                            (o.courriel_id, o.email_message_id, o.email_expediteur, o.piece_jointe, o.fichier_path, o.fournisseur, o.numero, o.date_facture,
                             o.montant_ht, o.montant_tva, o.montant_ttc, o.type_document, o.extraction_erreur)
                        and jsonb_typeof(o.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
                        and (new.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture'])
                          = (o.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture'])) then
        return new;
      end if;
      raise exception 'factures_scans : une relecture ne fait que compléter le scan affiché d''une facture « À valider »' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    -- 089 : la relecture à fond d'une facture « À valider » : un scan COMPLET refait avec le moteur d'aujourd'hui (fournisseur, identifiants, destinataire, IBAN, lignes lues...).
    -- Ne changent JAMAIS : le numéro, la date, les montants, le type, l'expéditeur, le courriel, le fichier. Le SIREN est le même ou complété (jamais un autre, jamais perdu) ; l'IBAN est le même ou
    -- complété. Jamais une facture décidée (même rouverte : V1), archivée, corrigée à la main, ni dont la lecture n'est pas finie ou a échoué. Conditions écrites « à l'endroit » : une valeur vide refuse.
    if tg_op = 'INSERT' and new.source_nom = 'relecture:fond' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      select * into v_i from public.factures_identite i where i.id = new.facture_id;
      select * into v_o from public.factures_scans s where s.facture_id = new.facture_id order by s.rang desc limit 1;
      select * into v_nk from public.cles_facture(new.extraction, new.numero);
      v_base := coalesce(
            new.facture_id is not null and v_i.id is not null and v_o.id is not null
        and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/fond-[0-9]{1,3}$'
        and left(new.source_ref, 36) = new.facture_id::text
        and public.statut_de_facture(new.facture_id) = 'a_valider'
        and v_i.archive_le is null
        and not public.facture_a_corrections_en_vigueur(new.facture_id)
        and not exists (select 1 from public.factures_decisions d where d.facture_id = new.facture_id)
        and jsonb_typeof(v_o.extraction) = 'object' and v_o.extraction_erreur is null
        and jsonb_typeof(new.extraction) = 'object' and new.extraction_erreur is null
        -- jamais pendant qu'une lecture normale attend encore (le scan affiché ne serait pas la vraie lecture)
        and not exists (select 1 from public.factures_scans c
                         where c.facture_id = new.facture_id and c.source_nom = 'courriel:courrier'
                           and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = c.id::text))
        and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.type_document, new.date_facture,
             new.montant_ht, new.montant_tva, new.montant_ttc)
            is not distinct from
            (v_o.courriel_id, v_o.email_message_id, v_o.email_expediteur, v_o.piece_jointe, v_o.fichier_path, v_o.type_document, v_o.date_facture,
             v_o.montant_ht, v_o.montant_tva, v_o.montant_ttc)
        and v_nk.numero_normalise is not distinct from v_i.numero_normalise
        and (v_o.extraction ->> 'echeance' is null or new.extraction ->> 'echeance' is not distinct from v_o.extraction ->> 'echeance')   -- la date d'échéance (lue par la Trésorerie) : la même, ou complétée si elle manquait
        and (v_o.iban_normalise is null or v_nk.iban is not distinct from v_o.iban_normalise), false);
      v_siren_ok := (v_o.fournisseur_siren is null or v_nk.siren is not distinct from v_o.fournisseur_siren)
                and (v_i.fournisseur_siren is null or v_nk.siren is not distinct from v_i.fournisseur_siren);
      if v_base and not v_siren_ok then
        raise exception 'factures_scans : une relecture à fond ne change jamais le SIREN du fournisseur (elle peut seulement le compléter)' using errcode = 'P0001', detail = 'relecture_siren_different';
      end if;
      if v_base and v_siren_ok then
        -- Jamais deux fiches avec les mêmes clés : le déclencheur de recalage ne fusionne pas (il laisserait la fiche avec de fausses clés). La fiche elle-même est exclue.
        if v_nk.siren is not null and v_nk.numero_normalise is not null then
          perform pg_advisory_xact_lock(hashtextextended('facture:' || public.espace_obligatoire() || ':' || v_nk.siren || ':' || v_nk.numero_normalise, 0));
          if exists (select 1 from public.factures_identite i where i.id <> new.facture_id and i.fournisseur_siren = v_nk.siren and i.numero_normalise = v_nk.numero_normalise) then
            raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
          end if;
        end if;
        if v_i.fournisseur_id is not null and v_nk.numero_normalise is not null
           and exists (select 1 from public.factures_identite i where i.id <> new.facture_id and i.fournisseur_id = v_i.fournisseur_id and i.numero_normalise = v_nk.numero_normalise) then
          raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
        end if;
        return new;
      end if;
      raise exception 'factures_scans : une relecture à fond ne s''écrit que sur une facture « À valider » lue, sans correction, et ne change ni le numéro, ni la date, ni les montants, ni l''IBAN' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    -- 111 : la RELECTURE D'IDENTITÉ d'une facture « À valider » sans SIREN : la copie EXACTE du scan affiché, où seuls le SIREN, le SIRET et le n° de TVA (complété seulement) du fournisseur
    -- sont ajoutés, avec l'origine de l'identifiant et le repère « relecture_identite ». Le nom, l'adresse et toute autre clé ne changent jamais ; jamais de n° de TVA d'un autre pays de l'UE.
    -- Jamais une facture décidée (même rouverte), archivée, corrigée, dont le SIREN ou le numéro a été corrigé un jour (même annulé), dont le fournisseur est déjà choisi, dont la lecture
    -- normale n'est pas finie ou a échoué, ni dont la lecture affichée doute du fournisseur. Conditions écrites « à l'endroit » : une valeur vide refuse. Doublon : refusé, sans fusion.
    if tg_op = 'INSERT' and new.source_nom = 'relecture:identite' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      select * into v_i from public.factures_identite i where i.id = new.facture_id;
      select * into v_o from public.factures_scans s where s.facture_id = new.facture_id order by s.rang desc limit 1;
      select * into v_nk from public.cles_facture(new.extraction, new.numero);
      v_nf := case when jsonb_typeof(new.extraction -> 'fournisseur') = 'object' then new.extraction -> 'fournisseur' end;
      v_of := case when jsonb_typeof(v_o.extraction -> 'fournisseur') = 'object' then v_o.extraction -> 'fournisseur' else '{}'::jsonb end;
      v_base := coalesce(
            new.facture_id is not null and v_i.id is not null and v_o.id is not null and v_nf is not null
        and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and left(new.source_ref, 36) = new.facture_id::text
        and right(new.source_ref, 36) = v_o.id::text
        and public.statut_de_facture(new.facture_id) = 'a_valider'
        and v_i.archive_le is null
        and v_i.fournisseur_siren is null
        and v_i.fournisseur_id is null
        and not public.facture_a_corrections_en_vigueur(new.facture_id)
        and not exists (select 1 from public.factures_corrections c where c.facture_id = new.facture_id and c.champ in ('siren', 'numero'))
        and not exists (select 1 from public.factures_decisions d where d.facture_id = new.facture_id)
        and not exists (select 1 from public.factures_scans c
                         where c.facture_id = new.facture_id and c.source_nom = 'courriel:courrier'
                           and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = c.id::text))
        and jsonb_typeof(v_o.extraction) = 'object' and v_o.extraction_erreur is null
        and jsonb_typeof(new.extraction) = 'object'
        and coalesce(jsonb_typeof(v_o.extraction -> 'inversion'), 'null') = 'null'
        and coalesce(jsonb_typeof(v_o.extraction -> 'fournisseur_ecarte'), 'null') = 'null'
        and coalesce(jsonb_typeof(v_o.extraction -> 'fournisseur_doute'), 'null') = 'null'
        and coalesce(v_of ->> 'siren', '') !~ '[0-9]' and coalesce(v_of ->> 'siret', '') !~ '[0-9]'
        and coalesce(v_of ->> 'tva_ue', '') = '' and coalesce(v_nf ->> 'tva_ue', '') = ''
        and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
             new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
            is not distinct from
            (v_o.courriel_id, v_o.email_message_id, v_o.email_expediteur, v_o.piece_jointe, v_o.fichier_path, v_o.fournisseur, v_o.numero, v_o.date_facture,
             v_o.montant_ht, v_o.montant_tva, v_o.montant_ttc, v_o.type_document, v_o.extraction_erreur)
        and (new.extraction - array['fournisseur', 'origine_identifiant', 'relecture_identite']) = (v_o.extraction - array['fournisseur', 'origine_identifiant', 'relecture_identite'])
        and (v_nf - array['siren', 'siret', 'tva']) = (v_of - array['siren', 'siret', 'tva'])
        and (nullif(btrim(coalesce(v_of ->> 'tva', '')), '') is null or v_nf ->> 'tva' = v_of ->> 'tva')
        and coalesce(v_nf ->> 'siren', '') ~ '^[0-9]{9}$' and public.luhn_valide(v_nf ->> 'siren')
        and (v_nf ->> 'siret' is null or (v_nf ->> 'siret' ~ '^[0-9]{14}$' and left(v_nf ->> 'siret', 9) = v_nf ->> 'siren'))
        and v_nk.siren = v_nf ->> 'siren'
        and v_nk.numero_normalise = v_i.numero_normalise, false);
      if v_base then
        -- Jamais deux fiches avec les mêmes clés : le recalage de la fiche (074) se tairait et la laisserait sans SIREN. Même verrou que 069 et 089 ; la fiche elle-même est exclue.
        perform pg_advisory_xact_lock(hashtextextended('facture:' || public.espace_obligatoire() || ':' || v_nk.siren || ':' || v_nk.numero_normalise, 0));
        if exists (select 1 from public.factures_identite i where i.id <> new.facture_id and i.fournisseur_siren = v_nk.siren and i.numero_normalise = v_nk.numero_normalise) then
          raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
        end if;
        if v_i.fournisseur_id is not null
           and exists (select 1 from public.factures_identite i where i.id <> new.facture_id and i.fournisseur_id = v_i.fournisseur_id and i.numero_normalise = v_nk.numero_normalise) then
          raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
        end if;
        return new;
      end if;
      raise exception 'factures_scans : une relecture d''identité n''ajoute que le SIREN, le SIRET et le n° de TVA d''une facture « À valider » sans SIREN, sans correction ni fournisseur choisi' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture', 'relecture:fond', 'relecture:identite') then
    raise exception 'factures_scans : un scan lecture:courrier, relecture:facture, relecture:fond ou relecture:identite ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if pg_has_role(current_user, 'robot_reflets', 'member') then
    return new;
  end if;
  if tg_op = 'INSERT' and pg_has_role(current_user, 'porte', 'member') and new.source_nom = 'courriel:courrier'
     and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
     and new.facture_id is null and new.extraction is null and new.fournisseur is null and new.numero is null and new.date_facture is null
     and new.montant_ht is null and new.montant_tva is null and new.montant_ttc is null and new.type_document = 'facture'
     and new.fichier_path = 'courrier/' || new.source_ref then
    return new;
  end if;
  raise exception 'factures_scans est un reflet : seul le robot qui recopie peut l''écrire (rôle %), ou la porte pour un scan venu de Courrier (insertion seule)', current_user
    using errcode = 'P0001', detail = 'reflet_robot_seulement';
end $$;
revoke all on function public.factures_scans_cadenas() from public;
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;


-- ------------------------------------------------------------------ 2. Le repère lu par le serveur : « cette base accepte la relecture d'identité »
create or replace function public.relecture_identite() returns boolean language sql immutable parallel safe as $$ select true $$;
revoke all on function public.relecture_identite() from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_identite() to robot_lecture;

-- ------------------------------------------------------------------ 3. La vue d'historique (105) : la relecture d'identité y a son genre (seulement si 105 est installée)
do $do$ begin
  if to_regprocedure('public.historique_facture()') is null then return; end if;
  execute $vue$
create or replace view public.v_historique_facture with (security_invoker = true) as
select e.espace_id, e.facture_id, e.quand, e.genre, e.chemin, e.modeles, e.resultat, e.raison, e.cout_eur, e.nb_appels, e.nb_appels_sans_cout, e.cout_relie, e.document_suivant,
       row_number() over (partition by e.espace_id, e.facture_id order by e.quand, case when e.genre = 'arrivee' then 0 else 1 end, e.cle)::integer as rang
  from (
  -- Branche 1 : l'arrivée, une par facture.
  select i.espace_id, i.id as facture_id, coalesce(a.cree_le, i.cree_le) as quand, 'arrivee'::text as genre,
         case when a.source_ref like '00000000-0000-0000-0000-000000000000/%' then 'depot'
              when a.id is not null or m.message is not null then 'courriel' end::text as chemin,
         null::text[] as modeles, null::text as resultat, null::text as raison, null::numeric as cout_eur, 0::integer as nb_appels, 0::integer as nb_appels_sans_cout,
         true as cout_relie, false as document_suivant, i.id::text as cle
    from public.factures_identite i
    left join lateral (
      select s.id, s.cree_le, s.source_ref from public.factures_scans s
       where s.espace_id = i.espace_id and s.facture_id = i.id and s.source_nom = 'courriel:courrier' order by s.rang limit 1) a on true
    left join lateral (
      select s.email_message_id as message from public.factures_scans s
       where s.espace_id = i.espace_id and s.facture_id = i.id and nullif(btrim(coalesce(s.email_message_id, '')), '') is not null order by s.rang desc limit 1) m on true
  union all
  -- Branche 2 : les lectures (tout scan de la facture qui n'est pas l'arrivée ; les échecs comptent).
  select s.espace_id, s.facture_id, s.cree_le,
         case s.source_nom when 'relecture:fond' then 'relecture_fond' when 'relecture:facture' then 'relecture_code' when 'relecture:identite' then 'relecture_identite' else 'lecture' end,
         null::text,
         c.modeles,
         case when s.source_nom = 'relecture:facture' then 'par_code'
              when s.source_nom in ('relecture:fond', 'relecture:identite') then 'lue'
              when s.extraction_erreur is not null then 'echec'
              when s.extraction ->> 'lecture' in ('code', 'xml') and c.nb = 0 then 'par_code'
              when s.extraction ->> 'lecture' in ('code', 'xml') then 'code_et_ia'
              else 'lue' end,
         case when s.source_nom in ('relecture:fond', 'relecture:facture', 'relecture:identite') then null else s.extraction_erreur end,
         case when s.source_nom = 'relecture:facture' then 0::numeric
              when c.nb > 0 then c.somme
              when s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts then 0::numeric end,
         c.nb, c.nb_sans,
         coalesce(s.source_nom = 'relecture:facture' or c.nb > 0
          or (s.source_nom is distinct from 'relecture:fond' and s.source_nom is distinct from 'relecture:facture' and s.source_nom is distinct from 'relecture:identite' and s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts), false),
         coalesce(s.source_ref ~ '^[0-9a-f-]{36}/[0-9]+/[0-9]+$', false),
         s.id::text
    from public.factures_scans s
    cross join lateral (
      select coalesce(count(*), 0)::integer as nb, coalesce(count(*) filter (where x.cout_eur is null), 0)::integer as nb_sans, sum(x.cout_eur) as somme,
             array_agg(x.modele order by x.copie_le, x.cree_le, x.id) filter (where x.modele is not null) as modeles
        from public.couts_ia x
       where x.espace_id = s.espace_id and x.cle_fiche = s.facture_id::text and x.lecture_ref = s.source_ref) c
    cross join lateral (
      select exists (select 1 from public.couts_ia y where y.espace_id = s.espace_id and y.cle_fiche = s.facture_id::text) as a_des_couts) f
   where s.facture_id is not null and s.source_nom is distinct from 'courriel:courrier'
  union all
  -- Branche 3 : les appels payés dont la lecture n'a laissé aucun scan (lecture interrompue puis refaite, relecture à fond refusée) : une ligne par lien. L'argent dépensé ne disparaît jamais.
  select i.espace_id, i.id, min(x.cree_le), 'essai_sans_resultat',
         null::text,
         array_agg(x.modele order by x.copie_le, x.cree_le, x.id) filter (where x.modele is not null),
         case when bool_or(x.workflow = 'relecture-fond') then 'sans_resultat_fond' when bool_or(x.workflow = 'relecture-identite') then 'sans_resultat_identite' else 'sans_resultat' end,
         null::text,
         sum(x.cout_eur), count(*)::integer, (count(*) filter (where x.cout_eur is null))::integer,
         true, false, x.lecture_ref
    from public.couts_ia x
    join public.factures_identite i on i.espace_id = x.espace_id and i.id::text = x.cle_fiche
   where x.lecture_ref is not null
     and not exists (select 1 from public.factures_scans s where s.espace_id = x.espace_id and s.facture_id = i.id and s.source_ref = x.lecture_ref)
   group by i.espace_id, i.id, x.lecture_ref
  ) e
$vue$;
end $do$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
