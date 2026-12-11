-- 077 : « Relire le nom et le SIRET » d'une facture déjà importée sans SIREN (11/12/2026).
-- PAS ENCORE INSTALLÉE.
--
-- Ce que fait ce fichier : le rôle `robot_lecture` peut ajouter un scan « relecture:identite », copie du dernier scan d'une facture « À valider », non archivée, sans aucune
-- correction à la main et sans SIREN, où seuls le SIREN (clé de contrôle juste), le SIRET de la même entreprise et, s'il manquait, le nom du fournisseur sont remplis.
-- Le déclencheur existant des scans (004) recale ensuite la référence SIREN de la fiche (sauf si une autre facture porte déjà ce SIREN + numéro : doublon possible, dit à l'écran).
-- Aucune ligne existante n'est modifiée ni supprimée ; aucune table ni colonne nouvelle. Rejouable.
-- Demande 070 et 074. APRÈS un rejeu de 057, 058, 069, 070 ou 074 (qui redéfinissent le cadenas), REJOUER 077 ENSUITE.
-- Installation : avec l'accord du propriétaire et une sauvegarde avant.
-- Retour arrière : rejouer le cadenas de 074 (section « factures_scans_cadenas »), puis « drop function public.relecture_identite() ».

do $$ begin
  if to_regprocedure('public.relecture_factures()') is null or to_regprocedure('public.correction_facture_entete()') is null then
    raise exception '077 demande les migrations 070 et 074';
  end if;
end $$;

-- Le corps de 074, mot pour mot, plus la branche « relecture:identite ».
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_k record;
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
    -- 077 : « Relire le nom et le SIRET » : la copie du scan affiché d'une facture « À valider » qui n'a NI SIREN NI SIRET ; seuls le SIREN, le SIRET
    -- (et le nom du fournisseur s'il manquait) sont remplis. Rien de ce qui a été lu ne change ; une facture corrigée à la main n'est jamais relue.
    if tg_op = 'INSERT' and new.source_nom = 'relecture:identite' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      if new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         and left(new.source_ref, 36) = new.facture_id::text
         and public.statut_de_facture(new.facture_id) = 'a_valider'
         and exists (select 1 from public.factures_identite i where i.id = new.facture_id and i.archive_le is null and i.fournisseur_siren is null)
         and not exists (select 1 from public.factures_corrections c where c.facture_id = new.facture_id and c.archive_le is null)
         and jsonb_typeof(new.extraction -> 'fournisseur') = 'object'
         and coalesce(new.extraction -> 'fournisseur' ->> 'siren', '') ~ '^[0-9]{9}$'
         and public.luhn_valide(new.extraction -> 'fournisseur' ->> 'siren')
         and (new.extraction -> 'fournisseur' ->> 'siret' is null
              or (new.extraction -> 'fournisseur' ->> 'siret' ~ '^[0-9]{14}$' and left(new.extraction -> 'fournisseur' ->> 'siret', 9) = new.extraction -> 'fournisseur' ->> 'siren'))
         and exists (select 1 from public.factures_scans o
                      where o.id = right(new.source_ref, 36)::uuid and o.facture_id = new.facture_id
                        and o.rang = (select max(m.rang) from public.factures_scans m where m.facture_id = new.facture_id)
                        and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.numero, new.date_facture,
                             new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
                            is not distinct from
                            (o.courriel_id, o.email_message_id, o.email_expediteur, o.piece_jointe, o.fichier_path, o.numero, o.date_facture,
                             o.montant_ht, o.montant_tva, o.montant_ttc, o.type_document, o.extraction_erreur)
                        -- Le nom : jamais remplacé ; rempli seulement s'il manquait.
                        and (nullif(btrim(coalesce(o.fournisseur, '')), '') is null or new.fournisseur is not distinct from o.fournisseur)
                        and (nullif(btrim(coalesce(o.extraction -> 'fournisseur' ->> 'nom', '')), '') is null
                             or new.extraction -> 'fournisseur' ->> 'nom' = o.extraction -> 'fournisseur' ->> 'nom'
                             or new.extraction -> 'fournisseur' ->> 'nom' = o.fournisseur)
                        and coalesce(o.extraction -> 'fournisseur' ->> 'siren', '') !~ '[0-9]'
                        and coalesce(o.extraction -> 'fournisseur' ->> 'siret', '') !~ '[0-9]'
                        and jsonb_typeof(o.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
                        and (new.extraction - array['fournisseur', 'annuaire', 'relecture_identite'])
                          = (o.extraction - array['fournisseur', 'annuaire', 'relecture_identite'])
                        and ((new.extraction -> 'fournisseur') - array['nom', 'siren', 'siret'])
                          = (case when jsonb_typeof(o.extraction -> 'fournisseur') = 'object' then (o.extraction -> 'fournisseur') - array['nom', 'siren', 'siret'] else '{}'::jsonb end)) then
        return new;
      end if;
      raise exception 'factures_scans : relire l''identité ne fait que remplir le SIREN qui manque sur une facture « À valider » jamais corrigée' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture', 'relecture:identite') then
    raise exception 'factures_scans : un scan lecture:courrier, relecture:facture ou relecture:identite ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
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

-- Le repère lu par le serveur : « cette base accepte de remplir un SIREN qui manque ».
create or replace function public.relecture_identite() returns boolean language sql immutable parallel safe as $$ select true $$;
revoke all on function public.relecture_identite() from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_identite() to robot_lecture;
