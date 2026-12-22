-- 150 : la RELECTURE « DÉPÔT SEULEMENT » des factures déjà lues (brief « agence remplie toute seule, par le dépôt », PR AD1b, 22/12/2026 ; critère AD-25).
-- PAS ENCORE INSTALLÉE. Installation seule, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (scripts/150-comptage.sql),
-- dans chaque espace qui a le module Achats. 105, 111 et 140 DOIVENT Y ÊTRE INSTALLÉES D'ABORD (garde ci-dessous : erreur claire, rien n'est changé).
-- Le code marche SANS elle (le serveur répond « pas_installee » sans rien lire ni payer : repère relecture_depot()) : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
-- Le numéro 150 était réservé à « compter par règle » (AD5 de l'ancien brief) ; AD5 a été réécrite le 22/12 (10 h 05) et n'a plus de migration attitrée : 150 est pris ici.
--
-- Pourquoi : la lecture d'aujourd'hui range le dépôt à part (`extraction.depot`, PR AD1) ; les factures lues AVANT n'ont pas cette clé. Le serveur (functions/src/base/relecture-depot.js,
-- lanceur outils/base/relire-depot-lot.mjs) relit le dépôt (par le code, sans IA ; ou par l'IA, un appel court, factures à traiter) et écrit un scan « relecture:depot ».
--
-- Ce que fait ce fichier (AJOUT SEUL : aucune ligne existante n'est écrite ; aucune table, colonne ni vue nouvelle ; aucune fonction « security definer » ; aucun droit neuf sur une table) :
--   1. factures_scans_cadenas : le corps de 140 MOT POUR MOT, plus DEUX blocs bornés par « 150 : début » / « 150 : fin » :
--      (a) dans la partie du rôle de lecture, la branche « relecture:depot » : voie robot:lecture ; référence « <facture>/<scan affiché> » ; le scan copié est le scan AFFICHÉ (même
--          choix que 140) ; toutes les colonnes identiques ; l'analyse = celle du scan affiché + la SEULE clé `depot`, absente avant ; `depot` null ou un objet de quatre clés exactement
--          (adresse 1 à 300 caractères, code_postal de 5 chiffres, ville 1 à 100 caractères, source code / xml / ia) ; facture non rejetée, non archivée, lecture normale finie et
--          réussie ; copie_le hérité du scan copié ; sinon refus `relecture_refusee` ;
--      (b) pour tous les autres rôles : un scan « relecture:depot » est refusé (`reflet_robot_seulement`), AVANT la porte d'entrée des robots qui recopient.
--   2. Le repère `relecture_depot()` (rôle de lecture seulement) : « cette base accepte la relecture du dépôt ».
--   3. Si 105 est installée : la vue `v_historique_facture` = celle de 111 mot pour mot, plus le genre `relecture_depot` (résultat `par_code`, coût 0, quand aucun appel payé n'est
--      relié ; sinon `lue` avec son coût) et le résultat `sans_resultat_depot` (appel payé du workflow `relecture-depot` sans scan). `create or replace view` : mêmes colonnes, droits gardés.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 105, 111 et 140. LE CADENAS : APRÈS un rejeu de 057, 058, 069, 070, 074, 089, 111, 128 ou 140 (elles redéfinissent le cadenas SANS la branche de 150) : REJOUER 150.
--       LA VUE : APRÈS un rejeu de 105 ou de 111 : rejouer 150. Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--   (2) Retour arrière : scripts/150-revenir.sql (remet le cadenas de 140 et la vue de 111 mot pour mot, retire le repère ; les scans déjà écrits restent : ajout seul).
--       140-revenir.sql et 128-revenir.sql s'arrêtent si 150 est installée : jouer D'ABORD 150-revenir.sql.
--   (3) Rien ne se lance à l'installation : aucune relecture, aucun appel à une IA.
-- Rejouable (create or replace, droits recalculés). Prouvée par le test 150_relecture_depot.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_scans') is null or to_regclass('public.factures_identite') is null or to_regclass('public.factures_decisions') is null
     or to_regprocedure('public.factures_scans_cadenas()') is null or to_regprocedure('public.statut_de_facture(uuid)') is null
     or to_regprocedure('public.relecture_identite()') is null or to_regprocedure('public.relecture_code_toute_facture()') is null then
    raise exception '150 demande les migrations 111 et 140';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas des scans : le corps de 140 MOT POUR MOT, plus les deux blocs « 150 »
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
    -- 150 : début
    -- 150 : la RELECTURE « DÉPÔT SEULEMENT » (PR AD1b) : la copie EXACTE du scan AFFICHÉ (même choix que 140 et scan_affiche_facture), où seule la clé `depot` de l'analyse est AJOUTÉE
    -- (absente avant ; null ou { adresse, code_postal, ville, source }). Rien d'autre ne change : ni une colonne, ni une autre clé de l'analyse (nom, SIRET, SIREN, lignes, montants).
    -- Toute facture non rejetée, non archivée, dont la lecture normale est finie et réussie ; le serveur ne relit par l'IA que les factures à traiter (règle du serveur). Le scan relu
    -- reprend le copie_le du scan copié (comme 140) : il devient le scan affiché, facture décidée comprise.
    if tg_op = 'INSERT' and new.source_nom = 'relecture:depot' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      declare v_dec150 record; v_aff150 record; v_d150 jsonb; v_ok150 boolean;
      begin
        select d0.decision, d0.decide_le into v_dec150 from public.factures_decisions d0 where d0.facture_id = new.facture_id order by d0.rang desc limit 1;
        select s0.* into v_aff150 from public.factures_scans s0
         where s0.facture_id = new.facture_id
         order by (v_dec150.decision is null or v_dec150.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec150.decide_le) desc, s0.rang desc
         limit 1;
        select * into v_i from public.factures_identite i where i.id = new.facture_id;
        v_d150 := case when jsonb_typeof(new.extraction) = 'object' then new.extraction -> 'depot' end;
        v_ok150 := coalesce(
              v_aff150.id is not null and v_i.id is not null
          and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture'
          and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and left(new.source_ref, 36) = new.facture_id::text
          and right(new.source_ref, 36) = v_aff150.id::text
          and v_i.archive_le is null
          and public.statut_de_facture(new.facture_id) <> 'refusee'
          and not exists (select 1 from public.factures_scans c
                           where c.facture_id = new.facture_id and c.source_nom = 'courriel:courrier'
                             and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = c.id::text))
          and v_aff150.extraction_erreur is null
          and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
               new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
              is not distinct from
              (v_aff150.courriel_id, v_aff150.email_message_id, v_aff150.email_expediteur, v_aff150.piece_jointe, v_aff150.fichier_path, v_aff150.fournisseur, v_aff150.numero,
               v_aff150.date_facture, v_aff150.montant_ht, v_aff150.montant_tva, v_aff150.montant_ttc, v_aff150.type_document, v_aff150.extraction_erreur)
          and jsonb_typeof(v_aff150.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
          and not (v_aff150.extraction ? 'depot')
          and new.extraction ? 'depot'
          and (new.extraction - 'depot') = v_aff150.extraction
          and (jsonb_typeof(v_d150) = 'null'
               or (jsonb_typeof(v_d150) = 'object'
                   and (select array_agg(k order by k) from jsonb_object_keys(v_d150) k) = array['adresse', 'code_postal', 'source', 'ville']
                   and jsonb_typeof(v_d150 -> 'code_postal') = 'string' and v_d150 ->> 'code_postal' ~ '^[0-9]{5}$'
                   and jsonb_typeof(v_d150 -> 'ville') = 'string' and nullif(btrim(v_d150 ->> 'ville'), '') is not null and char_length(v_d150 ->> 'ville') <= 100
                   and jsonb_typeof(v_d150 -> 'adresse') = 'string' and nullif(btrim(v_d150 ->> 'adresse'), '') is not null and char_length(v_d150 ->> 'adresse') <= 300
                   and v_d150 ->> 'source' in ('code', 'xml', 'ia'))), false);
        if v_ok150 then
          new.copie_le := v_aff150.copie_le;
          return new;
        end if;
      end;
      raise exception 'factures_scans : une relecture du dépôt ne fait qu''ajouter la clé « depot » à la copie exacte du scan affiché d''une facture non rejetée' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    -- 150 : fin
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture', 'relecture:fond', 'relecture:identite') then
    raise exception 'factures_scans : un scan lecture:courrier, relecture:facture, relecture:fond ou relecture:identite ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  -- 150 : début (refus aux autres rôles)
  if tg_op = 'INSERT' and new.source_nom = 'relecture:depot' then
    raise exception 'factures_scans : un scan relecture:depot ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  -- 150 : fin (refus aux autres rôles)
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
  raise exception 'factures_scans est un reflet : seul le robot qui recopie peut l''écrire (rôle %), ou la porte pour un scan venu de Courrier (insertion seule)', current_user
    using errcode = 'P0001', detail = 'reflet_robot_seulement';
end $$;
revoke all on function public.factures_scans_cadenas() from public;
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. Le repère lu par le serveur : « cette base accepte la relecture du dépôt »
create or replace function public.relecture_depot() returns boolean language sql immutable parallel safe as $$ select true $$;
revoke all on function public.relecture_depot() from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_depot() to robot_lecture;

-- ------------------------------------------------------------------ 3. La vue d'historique (105) : celle de 111 mot pour mot, plus la relecture du dépôt (seulement si 105 est installée)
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
         case s.source_nom when 'relecture:fond' then 'relecture_fond' when 'relecture:facture' then 'relecture_code' when 'relecture:identite' then 'relecture_identite' when 'relecture:depot' then 'relecture_depot' else 'lecture' end,
         null::text,
         c.modeles,
         case when s.source_nom = 'relecture:facture' then 'par_code'
              when s.source_nom = 'relecture:depot' and c.nb = 0 then 'par_code'   -- 150 : relue par le code, sans IA
              when s.source_nom = 'relecture:depot' then 'lue'
              when s.source_nom in ('relecture:fond', 'relecture:identite') then 'lue'
              when s.extraction_erreur is not null then 'echec'
              when s.extraction ->> 'lecture' in ('code', 'xml') and c.nb = 0 then 'par_code'
              when s.extraction ->> 'lecture' in ('code', 'xml') then 'code_et_ia'
              else 'lue' end,
         case when s.source_nom in ('relecture:fond', 'relecture:facture', 'relecture:identite', 'relecture:depot') then null else s.extraction_erreur end,
         case when s.source_nom = 'relecture:facture' then 0::numeric
              when s.source_nom = 'relecture:depot' and c.nb = 0 then 0::numeric
              when c.nb > 0 then c.somme
              when s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts then 0::numeric end,
         c.nb, c.nb_sans,
         coalesce(s.source_nom = 'relecture:facture' or (s.source_nom = 'relecture:depot' and c.nb = 0) or c.nb > 0
          or (s.source_nom is distinct from 'relecture:fond' and s.source_nom is distinct from 'relecture:facture' and s.source_nom is distinct from 'relecture:identite' and s.source_nom is distinct from 'relecture:depot' and s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts), false),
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
         case when bool_or(x.workflow = 'relecture-fond') then 'sans_resultat_fond' when bool_or(x.workflow = 'relecture-identite') then 'sans_resultat_identite' when bool_or(x.workflow = 'relecture-depot') then 'sans_resultat_depot' else 'sans_resultat' end,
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
