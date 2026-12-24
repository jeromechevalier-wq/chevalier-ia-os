-- 194 : « JOINDRE LE PDF » À UNE FACTURE SAISIE À LA MAIN (spec facture-sans-pdf, brief A2 « Joindre le PDF » ; décisions 14, 20, 21 et 36).
-- PAS ENCORE INSTALLÉE. S'installe après 121, 128, 151, 189 et 191 (gardes ci-dessous) : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après.
-- MODIFIE DES DONNÉES EXISTANTES : NON (une table neuve, vide). Le code du serveur marche sans elle (« Joindre le PDF » répond « pas encore installé »).
-- Son numéro est plus petit que des migrations déjà fusionnées (195 à 201) : aucune d'elles ne touche les fonctions redéfinies ici, l'ordre entre elles est indifférent.
--
-- Ce qu'elle fait :
--   1. factures_pdf_joints (SOURCE, ajout seul) : quelle saisie a reçu quel scan par « Joindre le PDF » (qui, quand, par où : le socle). Une ligne par facture.
--   2. factures_joindre_pdf_refus(facture) : LA liste des refus, lue par le serveur avant de ranger le fichier et par la fonction ci-dessous.
--   3. factures_joindre_pdf(facture, référence, nom du fichier) : le type est verrouillé « facture », le scan neuf est inséré (lecture par la routine), la trace est écrite.
--   4. factures_scans_cadenas : le corps de 151 mot pour mot, plus UNE branche bornée « 194 » (ce seul scan, sous la marque app.joindre_pdf_porte).
--   5. scans_rattaches_aux_saisies() : « le scan rattaché à une saisie (par le Oui ou joint) », à un seul endroit ; scan_du_oui_a_lire, saisie_main_poser_lignes et
--      relier_lignes_saisies_main (191, corps mot pour mot, mêmes noms) la lisent. Le serveur de lecture n'a rien à changer.
-- Aucune écriture de Trésorerie, aucune redéfinition de scan_affiche_facture, factures_compter ou factures_confirmer_meme.
--
-- REJEUX : après un rejeu de 057, 058, 069, 070, 074, 089, 111, 128, 140 ou 151 (cadenas des scans) : rejouer 194. Après un rejeu de 191, ou de 007 (droits) : rejouer 194.
-- Retour arrière : scripts/194-revenir.sql, à jouer AVANT 191-revenir.sql, 151-revenir.sql et 128-revenir.sql.
-- Rejouable. Absent chez les clients de la plateforme. Prouvée par le test 194_joindre_pdf_facture_main.sql et par tester-lecture.mjs (la vraie routine).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.scan_du_oui_a_lire(uuid)') is null or to_regprocedure('public.facture_meme_verrou(uuid[])') is null then
    raise exception '194 demande les migrations 189 et 191 : les installer d''abord';
  end if;
  if to_regprocedure('public.facture_main_garde()') is null then
    raise exception '194 demande la migration 121 : l''installer d''abord';
  end if;
  if position('relecture:depot' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.factures_scans_cadenas()'))) = 0 then
    raise exception '194 demande la migration 151 (cadenas des scans) : l''installer d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La trace (ajout seul, jamais d'effacement)
create table if not exists public.factures_pdf_joints (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null,
  scan_id uuid not null
);
select public.poser_socle('factures_pdf_joints');
alter table public.factures_pdf_joints drop constraint if exists factures_pdf_joints_facture_fk;
alter table public.factures_pdf_joints add constraint factures_pdf_joints_facture_fk
  foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.factures_pdf_joints drop constraint if exists factures_pdf_joints_scan_fk;
alter table public.factures_pdf_joints add constraint factures_pdf_joints_scan_fk
  foreign key (espace_id, scan_id) references public.factures_scans (espace_id, id);
create unique index if not exists factures_pdf_joints_une_par_facture on public.factures_pdf_joints (espace_id, facture_id);
drop trigger if exists factures_pdf_joints_ajout_seul on public.factures_pdf_joints;
create trigger factures_pdf_joints_ajout_seul before update on public.factures_pdf_joints for each row execute function public.ajout_seul();
drop trigger if exists ab_factures_pdf_joints_garde on public.factures_pdf_joints;
create trigger ab_factures_pdf_joints_garde before insert on public.factures_pdf_joints for each row execute function public.facture_main_garde();

-- ------------------------------------------------------------------ 2. Les refus, à un seul endroit (null : le PDF peut être joint)
create or replace function public.factures_joindre_pdf_refus(p_facture_id uuid) returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_qui text := public.utilisateur_courant(); v_archive timestamptz;
begin
  if not public.facture_main_voie_permise() then return 'voie_refusee'; end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then return 'qui_obligatoire'; end if;
  if public.moteur_lecture_factures() is distinct from 'notre_code' then return 'lecture_n8n'; end if;
  select i.archive_le into v_archive from public.factures_identite i where i.id = p_facture_id;
  if not found or not exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id) then return 'facture_introuvable'; end if;
  if public.statut_de_facture(p_facture_id) not in ('a_valider', 'acceptee') then return 'saisie_decidee'; end if;
  if v_archive is not null then return 'facture_archivee'; end if;
  -- « À réclamer » est CALCULÉ : jamais lu dans la trace ni dans les « Oui » (un « Oui » annulé rend la saisie à réclamer).
  if not public.facture_est_a_reclamer(p_facture_id) then return 'deja_rattachee'; end if;
  if public.facture_meme_a_trancher(p_facture_id) then return 'meme_facture_a_trancher'; end if;
  return null;
end $$;

-- ------------------------------------------------------------------ 3. Joindre (une transaction ; un refus annule tout)
create or replace function public.factures_joindre_pdf(p_facture_id uuid, p_reference text, p_piece_jointe text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_refus text; v_scan uuid;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if found then
    perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_facture_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_facture_id)]);
  end if;
  v_refus := public.factures_joindre_pdf_refus(p_facture_id);
  if v_refus is not null then
    raise exception 'Le PDF ne peut pas être joint à cette facture' using errcode = 'P0001', detail = v_refus;
  end if;
  if coalesce(p_reference, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or left(p_reference, 36) <> p_facture_id::text then
    raise exception 'Référence de fichier refusée' using errcode = 'P0001', detail = 'demande_invalide';
  end if;
  -- Le type de la saisie est verrouillé « facture » : une lecture qui dirait « avoir » ne change ni son type ni le signe de sa ligne de Trésorerie.
  perform public.corriger_champ(p_facture_id, 'type_document', 'facture', 'information_du_fournisseur');
  begin
    perform set_config('app.joindre_pdf_porte', p_facture_id::text, true);
    insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur)
    values ('courriel:courrier', p_reference, p_facture_id, 'courrier/' || p_reference, p_piece_jointe, 'lecture non branchée')
    returning id into v_scan;
    perform set_config('app.joindre_pdf_porte', '', true);
    perform set_config('app.facture_main_porte', '1', true);
    insert into public.factures_pdf_joints (facture_id, scan_id) values (p_facture_id, v_scan);
    perform set_config('app.facture_main_porte', '', true);
  exception when unique_violation then
    raise exception 'Cette facture a déjà son PDF' using errcode = 'P0001', detail = 'deja_rattachee';
  end;
  return jsonb_build_object('ok', true, 'facture_id', p_facture_id, 'lecture', 'en_attente', 'compte', public.statut_de_facture(p_facture_id) = 'acceptee');
end $$;
comment on function public.factures_joindre_pdf(uuid, text, text) is 'Rattache un PDF neuf à une facture saisie à la main et encore à réclamer (194). La saisie garde ses valeurs ; la lecture se fait ensuite par la routine.';

-- ------------------------------------------------------------------ 4. Le cadenas des scans : 151 mot pour mot, plus la branche « 194 »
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
      -- 194 : début (heure de la lecture d'une saisie)
      -- La lecture du PDF rattaché à une saisie à la main (« Oui » ou PDF joint) prend l'heure du scan lu (comme 140 et 151) : une décision prise entre le rattachement et la lecture
      -- (rejet puis annulation, comptage) ne laisse pas le scan vide affiché devant la lecture (scan_affiche_facture : le dernier reçu avant la décision).
      new.copie_le := coalesce((select o.copie_le from public.factures_scans o join public.scans_rattaches_aux_saisies() c on c.scan_id = o.id and c.facture_id = o.facture_id
                                  where o.id = left(new.source_ref, 36)::uuid), new.copie_le);
      -- 194 : fin (heure de la lecture d'une saisie)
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
    -- 140 : début
    -- 140 : la relecture PAR LE CODE de TOUTE facture (à traiter, dont l'agence est choisie, rejetée, archivée, corrigée) : la copie exacte du scan AFFICHÉ, son analyse complétée des seuls
    -- relevés. Plus de condition sur le statut, l'archive ni les corrections (une correction en vigueur gagne toujours à l'affichage : la valeur lue ne l'écrase jamais). Le TYPE peut
    -- changer seulement si la lecture le dit (extraction.relecture.type_change = true), si le type n'a JAMAIS été corrigé (même annulé) et si la facture n'est pas saisie à la main.
    -- Le scan relu reprend le copie_le du scan copié : il devient le scan affiché (vue factures, scan_affiche_facture) sans changer le choix « avant la décision » ni l'ordre avec les corrections.
    -- Aucune fonction ni table de la Trésorerie ici (le contrôle « paiement engagé » est fait par le serveur, sous la porte).
    if tg_op = 'INSERT' and new.source_nom = 'relecture:facture' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      declare v_dec record; v_aff record; v_type_ok boolean := false; v_main boolean := false;
      begin
        select d0.decision, d0.decide_le into v_dec from public.factures_decisions d0 where d0.facture_id = new.facture_id order by d0.rang desc limit 1;
        -- Le scan affiché : même choix que scan_affiche_facture (074), écrit ici avec les seules tables que le rôle de lecture lit déjà (aucun droit neuf).
        select s0.* into v_aff from public.factures_scans s0
         where s0.facture_id = new.facture_id
         order by (v_dec.decision is null or v_dec.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec.decide_le) desc, s0.rang desc
         limit 1;
        if new.type_document is distinct from v_aff.type_document then
          -- Saisie à la main : 140 donne au rôle de lecture le droit de LIRE la marque (lecture seule) : la base refuse elle-même ; le serveur le vérifie aussi avant, sous la porte.
          if to_regclass('public.factures_a_la_main') is not null and has_table_privilege('public.factures_a_la_main', 'select') then
            execute 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1)' into v_main using new.facture_id;
          end if;
          v_type_ok := coalesce(new.type_document in ('facture', 'avoir')
                         and jsonb_typeof(new.extraction -> 'relecture') = 'object'
                         and (new.extraction -> 'relecture' ->> 'type_change') = 'true'
                         and not exists (select 1 from public.factures_corrections c where c.facture_id = new.facture_id and c.champ = 'type_document')
                         and not v_main, false);
        end if;
        if v_aff.id is not null
           and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture'
           and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           and left(new.source_ref, 36) = new.facture_id::text
           and right(new.source_ref, 36) = v_aff.id::text
           and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
                new.montant_ht, new.montant_tva, new.montant_ttc, new.extraction_erreur)
               is not distinct from
               (v_aff.courriel_id, v_aff.email_message_id, v_aff.email_expediteur, v_aff.piece_jointe, v_aff.fichier_path, v_aff.fournisseur, v_aff.numero, v_aff.date_facture,
                v_aff.montant_ht, v_aff.montant_tva, v_aff.montant_ttc, v_aff.extraction_erreur)
           and (new.type_document is not distinct from v_aff.type_document or v_type_ok)
           and jsonb_typeof(v_aff.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
           and (new.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture', 'contact_fournisseur', 'remises_par_unite', 'frais_imprimes', 'totaux_imprimes', 'prix_nets_imprimes', 'mentions_imprimees'])
             = (v_aff.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture', 'contact_fournisseur', 'remises_par_unite', 'frais_imprimes', 'totaux_imprimes', 'prix_nets_imprimes', 'mentions_imprimees']) then
          -- Toujours l'heure du scan copié : le scan relu devient le scan affiché, facture décidée comprise, et une correction faite après la lecture d'origine
          -- (ancien chemin : « plus récente que le scan affiché », 011 / 075) garde la main. La vraie heure d'écriture est cree_le.
          new.copie_le := v_aff.copie_le;
          return new;
        end if;
      end;
      raise exception 'factures_scans : une relecture par le code ne fait que compléter le scan affiché d''une facture (le type seulement s''il n''a jamais été corrigé)' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    -- 140 : fin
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
    -- 151 : début
    -- 151 : la RELECTURE « DÉPÔT SEULEMENT » (PR AD1b) : la copie EXACTE du scan AFFICHÉ (même choix que 140 et scan_affiche_facture), où seule la clé `depot` de l'analyse est AJOUTÉE
    -- (absente avant ; null ou { adresse, code_postal, ville, source }). Rien d'autre ne change : ni une colonne, ni une autre clé de l'analyse (nom, SIRET, SIREN, lignes, montants).
    -- Toute facture non rejetée, non archivée, dont la lecture normale est finie et réussie ; le serveur ne relit par l'IA que les factures à traiter (règle du serveur). Le scan relu
    -- reprend le copie_le du scan copié (comme 140) : il devient le scan affiché, facture décidée comprise.
    if tg_op = 'INSERT' and new.source_nom = 'relecture:depot' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      declare v_dec151 record; v_aff151 record; v_d151 jsonb; v_ok151 boolean;
      begin
        select d0.decision, d0.decide_le into v_dec151 from public.factures_decisions d0 where d0.facture_id = new.facture_id order by d0.rang desc limit 1;
        select s0.* into v_aff151 from public.factures_scans s0
         where s0.facture_id = new.facture_id
         order by (v_dec151.decision is null or v_dec151.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec151.decide_le) desc, s0.rang desc
         limit 1;
        select * into v_i from public.factures_identite i where i.id = new.facture_id;
        v_d151 := case when jsonb_typeof(new.extraction) = 'object' then new.extraction -> 'depot' end;
        v_ok151 := coalesce(
              v_aff151.id is not null and v_i.id is not null
          and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture'
          and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and left(new.source_ref, 36) = new.facture_id::text
          and right(new.source_ref, 36) = v_aff151.id::text
          and v_i.archive_le is null
          and public.statut_de_facture(new.facture_id) <> 'refusee'
          and not exists (select 1 from public.factures_scans c
                           where c.facture_id = new.facture_id and c.source_nom = 'courriel:courrier'
                             and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = c.id::text))
          and v_aff151.extraction_erreur is null
          and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
               new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
              is not distinct from
              (v_aff151.courriel_id, v_aff151.email_message_id, v_aff151.email_expediteur, v_aff151.piece_jointe, v_aff151.fichier_path, v_aff151.fournisseur, v_aff151.numero,
               v_aff151.date_facture, v_aff151.montant_ht, v_aff151.montant_tva, v_aff151.montant_ttc, v_aff151.type_document, v_aff151.extraction_erreur)
          and jsonb_typeof(v_aff151.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
          and not (v_aff151.extraction ? 'depot')
          and new.extraction ? 'depot'
          and (new.extraction - 'depot') = v_aff151.extraction
          and (jsonb_typeof(v_d151) = 'null'
               or (jsonb_typeof(v_d151) = 'object'
                   and (select array_agg(k order by k) from jsonb_object_keys(v_d151) k) = array['adresse', 'code_postal', 'source', 'ville']
                   and jsonb_typeof(v_d151 -> 'code_postal') = 'string' and v_d151 ->> 'code_postal' ~ '^[0-9]{5}$'
                   and jsonb_typeof(v_d151 -> 'ville') = 'string' and nullif(btrim(v_d151 ->> 'ville'), '') is not null and char_length(v_d151 ->> 'ville') <= 100
                   and jsonb_typeof(v_d151 -> 'adresse') = 'string' and nullif(btrim(v_d151 ->> 'adresse'), '') is not null and char_length(v_d151 ->> 'adresse') <= 300
                   and v_d151 ->> 'source' in ('code', 'xml', 'ia'))), false);
        if v_ok151 then
          new.copie_le := v_aff151.copie_le;
          return new;
        end if;
      end;
      raise exception 'factures_scans : une relecture du dépôt ne fait qu''ajouter la clé « depot » à la copie exacte du scan affiché d''une facture non rejetée' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    -- 151 : fin
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture', 'relecture:fond', 'relecture:identite') then
    raise exception 'factures_scans : un scan lecture:courrier, relecture:facture, relecture:fond ou relecture:identite ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  -- 151 : début (refus aux autres rôles)
  if tg_op = 'INSERT' and new.source_nom = 'relecture:depot' then
    raise exception 'factures_scans : un scan relecture:depot ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  -- 151 : fin (refus aux autres rôles)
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
  -- 128 : début de la branche
  -- Voie G : le scan NEUF d'une facture saisie à la main (« Oui, c'est la même facture »). Écrit par la porte, SOUS la marque posée par factures_confirmer_meme pour CETTE facture.
  if tg_op = 'INSERT' and pg_has_role(current_user, 'porte', 'member') and new.source_nom = 'courriel:courrier' and new.facture_id is not null
     and current_setting('app.meme_facture_porte', true) = new.facture_id::text then
    declare v_g record;
    begin
      select o.id, o.facture_id into v_g from public.factures_scans o
       where o.id = (case when new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                     then right(new.source_ref, 36)::uuid end)
         and o.source_nom = 'courriel:courrier' and o.facture_id <> new.facture_id
         and nullif(btrim(coalesce(new.fichier_path, '')), '') is not null and o.fichier_path = new.fichier_path;
      if found
         and left(new.source_ref, 36) = new.facture_id::text
         and public.facture_main_voie_permise()
         and exists (select 1 from public.factures_a_la_main h where h.facture_id = new.facture_id)
         and public.facture_est_a_reclamer(new.facture_id)
         and not exists (select 1 from public.factures_a_la_main h2 where h2.facture_id = v_g.facture_id)
         and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
         and new.extraction is null and new.fournisseur is null and new.numero is null and new.date_facture is null
         and new.montant_ht is null and new.montant_tva is null and new.montant_ttc is null and new.type_document = 'facture' then
        return new;
      end if;
    end;
  end if;
  -- 128 : fin de la branche
  -- 194 : début de la branche
  -- Le PDF joint à une saisie à la main (« Joindre le PDF ») : un fichier NEUF, écrit par la porte SOUS la marque posée par factures_joindre_pdf pour CETTE facture. Chemin jamais libre.
  if tg_op = 'INSERT' and pg_has_role(current_user, 'porte', 'member') and new.source_nom = 'courriel:courrier' and new.facture_id is not null
     and current_setting('app.joindre_pdf_porte', true) = new.facture_id::text
     and public.facture_main_voie_permise()
     and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and left(new.source_ref, 36) = new.facture_id::text
     and new.fichier_path = 'courrier/' || new.source_ref
     and exists (select 1 from public.factures_a_la_main h where h.facture_id = new.facture_id)
     and public.facture_est_a_reclamer(new.facture_id)
     and not exists (select 1 from public.factures_scans o where o.fichier_path = new.fichier_path)
     and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
     and new.extraction is null and new.fournisseur is null and new.numero is null and new.date_facture is null
     and new.montant_ht is null and new.montant_tva is null and new.montant_ttc is null and new.type_document = 'facture' then
    return new;
  end if;
  -- 194 : fin de la branche
  raise exception 'factures_scans est un reflet : seul le robot qui recopie peut l''écrire (rôle %), ou la porte pour un scan venu de Courrier (insertion seule)', current_user
    using errcode = 'P0001', detail = 'reflet_robot_seulement';
end $$;
revoke all on function public.factures_scans_cadenas() from public;
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 5. La lecture du PDF d'une saisie qui compte : « Oui » ou PDF joint, à un seul endroit
create or replace function public.scans_rattaches_aux_saisies() returns table (facture_id uuid, scan_id uuid)
language sql stable
set search_path = public, pg_temp as $$
  select c.manuelle_id, c.scan_id from public.factures_meme_confirmes c
  union all
  select j.facture_id, j.scan_id from public.factures_pdf_joints j
$$;
comment on function public.scans_rattaches_aux_saisies() is 'Les scans rattachés à une facture saisie à la main, par « Oui, c''est la même facture » (128) ou par « Joindre le PDF » (194).';

create or replace function public.scan_du_oui_a_lire(p_scan_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  -- 194 : début de la branche (le scan d'un « Oui » OU d'un PDF joint : scans_rattaches_aux_saisies)
  select exists (select 1 from public.scans_rattaches_aux_saisies() c
                  where c.scan_id = p_scan_id
                    and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.facture_id)
                    and public.statut_de_facture(c.facture_id) = 'acceptee')
  -- 194 : fin de la branche
     and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = p_scan_id::text)
$$;
comment on function public.scan_du_oui_a_lire(uuid) is 'Vrai pour le scan rattaché (par « Oui » ou joint) à une saisie à la main qui compte, tant qu''il n''est pas lu : la seule lecture permise sur une facture décidée (191, 194).';

create or replace function public.saisie_main_poser_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_n integer;
begin
  if current_user <> 'robot_lecture' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:lecture' then
    raise exception 'Lignes d''une saisie à la main : seulement par le rôle de lecture' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes d''une saisie à la main : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Lignes d''une saisie à la main : une liste de lignes est attendue' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found or not exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id) then
    raise exception 'Lignes d''une saisie à la main : cette facture n''en est pas une' using errcode = 'P0001', detail = 'pas_une_saisie';
  end if;
  if public.statut_de_facture(p_facture_id) <> 'acceptee' then
    raise exception 'Lignes d''une saisie à la main : elle ne compte pas' using errcode = 'P0001', detail = 'ne_compte_pas';
  end if;
  if exists (select 1 from public.lignes_facture_lues l where l.facture_id = p_facture_id)
     or exists (select 1 from public.factures_corrections c where c.facture_id = p_facture_id and c.genre = 'ajout_ligne' and c.archive_le is null) then
    raise exception 'Lignes d''une saisie à la main : elle a déjà des lignes' using errcode = 'P0001', detail = 'lignes_deja_la';
  end if;
  -- Le scan affiché (scan_affiche_facture, 074) est la lecture du scan du « Oui », sans erreur.
  select s.id, s.source_nom, s.source_ref, s.extraction_erreur into v_scan from public.scan_affiche_facture(p_facture_id) s;
  if v_scan.source_nom is distinct from 'lecture:courrier' or v_scan.extraction_erreur is not null
     -- 194 : début de la branche
     or not exists (select 1 from public.scans_rattaches_aux_saisies() c where c.facture_id = p_facture_id and c.scan_id::text = left(v_scan.source_ref, 36)) then
     -- 194 : fin de la branche
    raise exception 'Lignes d''une saisie à la main : le PDF affiché n''est pas celui du « Oui »' using errcode = 'P0001', detail = 'scan_refuse';
  end if;
  perform set_config('app.relecture_code', p_facture_id::text, true);   -- la marque du verrou des lignes d'une facture décidée (140), pour cette seule écriture
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan.id, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
    from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, '[]'::jsonb,
    jsonb_build_object('quoi', 'lignes du pdf rattache', 'scan_id', v_scan.id, 'lignes', p_lignes));
  perform set_config('app.relecture_code', '', true);
  return v_n;
end $$;

create or replace function public.relier_lignes_saisies_main(p_limite integer default 50) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_r jsonb; v_non integer; v_factures integer := 0; v_erreurs integer := 0; v_etat text;
  v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');
begin
  if not pg_has_role(current_user, 'porte', 'member') or current_user in ('robot_lecture', 'robot_reflets', 'robot_courrier', 'indicateurs')
     or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine' then
    raise exception 'Relier les lignes des saisies à la main : seulement par la porte, voie routine' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  for v_id in
    -- 194 : début de la branche (les saisies au PDF rattaché par « Oui » OU joint)
    select c.manuelle_id from (select distinct r.facture_id as manuelle_id, h.cree_le
                                 from public.scans_rattaches_aux_saisies() r join public.factures_a_la_main h on h.facture_id = r.facture_id) c
    -- 194 : fin de la branche
     where exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = c.manuelle_id and l.archive_le is null and not public.designation_est_vide(l.designation)
                      and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null))
       and public.statut_de_facture(c.manuelle_id) = 'acceptee'
       and not exists (select 1 from (select public.liens_arrivee_dernier(c.manuelle_id) as d) y
                        where y.d ->> 'raison' in ('article_introuvable', 'lien_en_erreur') and (y.d ->> 'quand')::timestamptz > now() - interval '1 day')
     order by c.cree_le, c.manuelle_id
     limit greatest(1, least(coalesce(p_limite, 50), 200))
  loop
    begin
      v_r := public.relier_lignes_relues(v_id);
      if coalesce((v_r ->> 'reliees')::int, 0) > 0 then v_factures := v_factures + 1; end if;
      select count(*)::int into v_non from public.lignes_facture_lues l
       where l.facture_id = v_id and l.archive_le is null and not public.designation_est_vide(l.designation)
         and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
      if v_non > 0 then
        perform public.journaliser_modification('lignes_facture', v_id, 'modification', v_qui, null, null,
          jsonb_build_object('quoi', 'rattachement a l''arrivee', 'reliees', 0, 'non_reliees', v_non, 'raison', 'article_introuvable'));
      end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
      v_erreurs := v_erreurs + 1;
      select count(*)::int into v_non from public.lignes_facture_lues l
       where l.facture_id = v_id and l.archive_le is null and not public.designation_est_vide(l.designation)
         and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
      perform public.journaliser_modification('lignes_facture', v_id, 'modification', v_qui, null, null,
        jsonb_build_object('quoi', 'rattachement a l''arrivee', 'reliees', 0, 'non_reliees', v_non, 'raison', 'lien_en_erreur'));
    end;
  end loop;
  return jsonb_build_object('factures', v_factures, 'erreurs', v_erreurs);
end $$;

-- ------------------------------------------------------------------ 6. Droits (007 redonne tout à chaque rejeu : repris à CHAQUE passage)
revoke all on public.factures_pdf_joints from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.factures_pdf_joints to porte;   -- écrite par la fonction (droits de l'appelant) ; le cadenas refuse le reste
grant select on public.factures_pdf_joints to robot_reflets, indicateurs;
grant select (espace_id, facture_id, scan_id) on public.factures_pdf_joints to robot_lecture;
do $$
declare f text;
begin
  foreach f in array array['factures_joindre_pdf_refus(uuid)', 'factures_joindre_pdf(uuid, text, text)', 'scans_rattaches_aux_saisies()', 'scan_du_oui_a_lire(uuid)',
                           'saisie_main_poser_lignes(uuid, jsonb, text)', 'relier_lignes_saisies_main(integer)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    if f not like 'saisie_main_poser_lignes%' then execute format('grant execute on function public.%s to porte', f); end if;
  end loop;
end $$;
grant execute on function public.scans_rattaches_aux_saisies(), public.scan_du_oui_a_lire(uuid), public.saisie_main_poser_lignes(uuid, jsonb, text) to robot_lecture;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_pdf_joints', 'source', null, null, false,
   'La trace de « Joindre le PDF » : la facture saisie à la main a reçu directement son PDF (qui, quand, par où, et le scan créé).',
   'Une ligne par facture saisie à la main (la clé est cette facture) ; écrite seulement par la fonction qui joint le PDF, en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('factures_pdf_joints');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_pdf_joints');
select public.poser_id_fige('factures_pdf_joints');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le PDF se joint depuis la fiche de la facture saisie à la main.'
 where objet = 'factures_pdf_joints';
create or replace function pg_temp.cas_194(p_champ text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values ('factures_pdf_joints', p_champ, 'saisi', 'non', 'La trace d''un PDF joint ne se modifie pas : elle est gardée telle quelle.', true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_194(c) from unnest(array['facture_id', 'scan_id', 'archive_le']) c;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
