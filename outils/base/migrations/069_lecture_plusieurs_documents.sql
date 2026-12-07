-- 069 : plusieurs factures ou avoirs dans UN MÊME PDF (lecture des factures, 07/12/2026).
-- PLAN : pas encore appliquée. À installer APRÈS 068 et AVANT le déploiement des fonctions, avec l'accord de Jérôme. Sans elle, la lecture marche comme avant et la première fiche signale les documents restant à saisir.
--
-- Ce que fait ce fichier : le rôle `robot_lecture` peut ajouter, en plus du scan de la fiche qu'il lit, le scan d'un DOCUMENT SUIVANT du même fichier : sans fiche (la base la crée, ou
-- retrouve celle du même fournisseur et du même numéro), référence '<scan du tri>/<essai>/<rang du document, à partir de 2>', MÊME fichier que le scan du tri, aucun expéditeur.
-- Rien d'autre ne change ; aucune ligne existante n'est réécrite. Rejouable. Se rejoue APRÈS 058 (qui redéfinit le cadenas).
-- Retour arrière : rejouer 058 (cadenas d'avant), « revoke insert on public.factures_identite from robot_lecture », « drop function public.lecture_plusieurs_documents() ».

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '069 demande la migration 058 (rôle robot_lecture)';
  end if;
end $$;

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
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier' then
    raise exception 'factures_scans : un scan lecture:courrier ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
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

-- La fiche d'un document suivant est créée par le déclencheur du scan (factures_scans_avant), avec les droits de celui qui écrit : ces deux colonnes seulement.
grant insert (fournisseur_siren, numero_normalise) on public.factures_identite to robot_lecture;

-- Le repère lu par le serveur : « cette base accepte plusieurs documents par fichier ».
create or replace function public.lecture_plusieurs_documents() returns boolean language sql immutable parallel safe as $$ select true $$;
revoke all on function public.lecture_plusieurs_documents() from public;
grant execute on function public.lecture_plusieurs_documents() to robot_lecture;
