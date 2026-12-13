-- 089 : la RELECTURE À FOND d'une facture « À valider » (14/12/2026).
-- INSTALLÉE en production (base du premier client) le 13/12/2026 (à 19:28 UTC ; sauvegarde faite avant, une seule transaction, accord du propriétaire). Une migration installée ne change plus : seuls les commentaires ont été mis à jour.
--
-- Ce que fait ce fichier (aucune table ni colonne nouvelle, aucune ligne existante modifiée, AUCUNE fonction « security definer ») :
--   1. le cadenas de factures_scans (corps de 074) reçoit UNE branche de plus : `robot_lecture` peut ajouter un scan « relecture:fond » (la référence est « <facture>/fond-<n> » : une facture n'est relue
--      qu'une fois par version). Contrairement à 070 (copie exacte), le scan peut changer le fournisseur, les identifiants (SIREN, TVA de l'UE), le destinataire, l'IBAN (complété) et les lignes lues ;
--      il ne change JAMAIS le numéro, la date, les montants, le type, l'expéditeur, le courriel ni le fichier du scan affiché ; le SIREN est le même ou complété (refus nommé « relecture_siren_different »),
--      l'IBAN est le même ou complété, la date d'échéance aussi. Jamais une facture décidée (même rouverte), archivée, corrigée à la main, ni dont la lecture normale n'est pas finie. Le SIREN de la fiche est recalé par le
--      déclencheur existant (004, 074), jamais par une écriture directe ;
--   2. `relecture_fond_remplacer_lignes(facture, lignes, qui)` : comme `relecture_remplacer_lignes` (074) mais sans la condition « les anciennes lignes ne font pas le HT » (une remise ou un prix change sans
--      changer le total), pour un dernier scan « relecture:fond », et une facture sans ligne en cours en reçoit. Les anciennes lignes sont ARCHIVÉES, jamais effacées ;
--   3. le repère `relecture_fond()` lu par le serveur : « cette base accepte la relecture à fond » ;
--   4. `grant select (workflow, cout_eur) on public.couts_ia to robot_lecture` : deux colonnes de montants, aucun contenu, pour que le serveur tienne le plafond d'argent de la reprise
--      (petit élargissement de 058, qui ne donnait que l'ajout ; une fonction « security definer » est interdite dans cette base).
-- Prérequis : 070, 072, 074 et 075.
-- REJEU : elle redéfinit `factures_scans_cadenas`, comme 057, 058, 069, 070, 074 et 077 (PR « Relire le nom et le SIRET », pas fusionnée au moment de l'écriture : sa branche « relecture:identite » devra y
-- être recopiée). APRÈS un rejeu de 057, 058, 069, 070, 074 ou 077, REJOUER 089. Rejouable.
-- Retour arrière : rejouer 074 (rend le cadenas d'avant), « drop function public.relecture_fond_remplacer_lignes(uuid, jsonb, text) », « drop function public.relecture_fond() »,
-- « revoke select (workflow, cout_eur) on public.couts_ia from robot_lecture » (outils/base/scripts/089-revenir.sql). Retour pour UNE facture : outils/base/scripts/089-revenir-facture.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.relecture_factures()') is null or to_regprocedure('public.relecture_remplacer_lignes(uuid, jsonb, text)') is null
     or to_regprocedure('public.facture_a_corrections_en_vigueur(uuid)') is null
     or to_regprocedure('public.correction_facture_lignes()') is null then
    raise exception '089 demande les migrations 070, 072, 074 et 075';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas (corps de 074 mot pour mot ; une branche de plus, et « relecture:fond » refusé aux autres rôles)
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_k record; v_i record; v_o record; v_nk record; v_base boolean; v_siren_ok boolean;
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
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture', 'relecture:fond') then
    raise exception 'factures_scans : un scan lecture:courrier, relecture:facture ou relecture:fond ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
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

-- ------------------------------------------------------------------ 2. Remplacer les lignes (corps de 074, trois différences : dernier scan « relecture:fond » ; plus de condition sur les anciennes lignes ; une facture sans ligne en reçoit)
create or replace function public.relecture_fond_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_somme_nouvelle numeric; v_nouvelles integer; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  if v_scan.source_nom is distinct from 'relecture:fond' or v_scan.montant_ht is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id)
     or public.facture_a_corrections_en_vigueur(p_facture_id) then
    raise exception 'Relecture à fond : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture à fond : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture à fond : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  if exists (
    select 1 from (select x.cle, count(*) as n, count(x.article) as liees, count(distinct x.article) as articles
                     from jsonb_to_recordset(v_avant) x(cle text, article uuid) group by x.cle) o
     where o.liees > 0 and (o.articles > 1 or o.liees < o.n or o.n > (
             select count(*) from public.lignes_facture_lues l
              where l.facture_id = p_facture_id and l.archive_le is null
                and jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                      trim_scale(l.quantite), trim_scale(l.montant_ht))::text = o.cle))) then
    raise exception 'Relecture à fond : une ligne associée à un article ne se retrouve pas à coup sûr' using errcode = 'P0001', detail = 'relecture_association';
  end if;
  insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
  select l.id, o.article
    from public.lignes_facture_lues l
    join (select distinct x.cle, x.article from jsonb_to_recordset(v_avant) x(cle text, article uuid) where x.article is not null) o
      on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                   trim_scale(l.quantite), trim_scale(l.montant_ht))::text
   where l.facture_id = p_facture_id and l.archive_le is null;
  get diagnostics v_reportees = row_count;
  if v_reportees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, jsonb_build_object('relecture', true, 'lignes_rattachees', v_reportees));
  end if;
  return v_nouvelles;
end $$;
-- 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu : retiré ici un par un (seul le rôle de lecture l'appelle ; leçon de 076).
revoke all on function public.relecture_fond_remplacer_lignes(uuid, jsonb, text) from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_fond_remplacer_lignes(uuid, jsonb, text) to robot_lecture;

-- ------------------------------------------------------------------ 3. Le repère lu par le serveur : « cette base accepte la relecture à fond »
create or replace function public.relecture_fond() returns boolean language sql immutable parallel safe as $$ select true $$;
revoke all on function public.relecture_fond() from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_fond() to robot_lecture;

-- ------------------------------------------------------------------ 4. Le plafond d'argent : lire deux colonnes de montants (jamais un contenu)
grant select (workflow, cout_eur) on public.couts_ia to robot_lecture;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
