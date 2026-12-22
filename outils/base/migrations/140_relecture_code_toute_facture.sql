-- 140 : RELIRE PAR LE CODE TOUTE FACTURE (brief B6b, module Achats ; base seule : aucun écran).
-- PLAN : PAS ENCORE INSTALLÉE. À installer dans chaque espace qui a les Achats : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (règle du 15/12).
-- AJOUT SEUL : aucune ligne existante n'est écrite ni modifiée ; aucune table neuve ; aucune fonction « security definer » ; RIEN ne se lance à l'installation (aucune relecture,
-- aucun appel à une IA). Rejouable.
--
-- Ce que fait ce fichier :
--   1. factures_scans_cadenas : le corps de 128 MOT POUR MOT, sauf la branche « relecture:facture » (bornée par « 140 : début » / « 140 : fin ») : la relecture par le code entre sur
--      TOUTE facture (à traiter, dont l'agence est choisie, rejetée, archivée, corrigée) ; le scan copié doit être le scan AFFICHÉ ; l'en-tête reste identique, sauf le type quand la
--      lecture le dit et qu'il n'a jamais été corrigé (même annulé) ; douze clés d'analyse libres (dont totaux_imprimes, prix_nets_imprimes et mentions_imprimees) ; le scan relu reprend le copie_le du scan copié (sa vraie heure est cree_le).
--   2. lignes_facture_lues_verrou : le corps de 004 MOT POUR MOT, plus UNE exception : la marque app.relecture_code posée par la fonction 3 pour CETTE facture, sous le rôle de lecture.
--   3. relecture_code_remplacer_lignes(facture, lignes, qui) : rôle de lecture seul ; remplace les lignes LUES d'une facture (même décidée) par celles du scan relu ; refuse
--      (rien d'écrit) une facture rejetée, saisie à la main, ou dont une ligne porte un geste (bloc « 140 : gestes ») ; archive (jamais d'effacement), reporte les liens, journalise.
--   4. relier_lignes_relues(facture) : porte seule (voie routine) : relie à un article les lignes sans lien (mêmes fonctions que l'arrivée et l'acceptation) ; idempotente.
--   5. v_relectures_code et v_relectures_code_a_reprendre : l'HISTORIQUE (les fiches d'enquête « relue par le code » du journal), lues par la porte seule.
--   6. relecture_code_toute_facture() : le repère qui dit au serveur que 140 est installée.
-- Hors périmètre : le « choix B » (garder la seule ligne touchée et remplacer les autres) est la PR suivante (B6c, migration 141).
--
-- Refus : errcode P0001 et un code dans « detail » : relecture_refusee, appel_refuse, qui_obligatoire, facture_introuvable, rejetee, saisie_a_la_main, geste_sur_ligne,
-- lecture_pas_juste, lignes_invalides. relecture_refusee couvre aussi un second remplacement sur le même scan relu (une seule fois par scan).
-- Le nom version_regles (fiche d'enquête) n'est PAS la VERSION_REGLE de 138 (version des contrôles) : c'est l'empreinte des fichiers de règles de lecture (version-regles-lecture.js),
-- qui ne couvre pas relecture-facture.js lui-même.
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 004, 058, 070, 072, 074, 075, 100, 108, 113, 114, 121 et 128.
--   (2) LE CADENAS : APRÈS un rejeu de 057, 058, 069, 070, 074, 089, 111 ou 128 (elles redéfinissent le cadenas des scans SANS la branche de 140) : REJOUER 140.
--   (3) LE VERROU DES LIGNES : APRÈS un rejeu de 004 (il remet le verrou sans l'exception) : REJOUER 140.
--   (4) LES DROITS : après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 140 (ses « revoke » reprennent ce que 007 redonne). Après un rejeu de 121
--       (qui retire tout droit sur factures_a_la_main au rôle de lecture) : rejouer 140 (le droit de LIRE la marque).
--   Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--   (5) Retour arrière : scripts/140-revenir.sql (remet les corps de 128 et de 004, retire les deux fonctions, le repère et les deux vues ; les fiches d'enquête restent dans le journal).
--   (6) Comptage avant de lancer un lot réel : scripts/140-comptage.sql (lecture seule).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures_scans') is null or to_regclass('public.lignes_facture_lues') is null
     or to_regclass('public.lignes_facture_corrigees') is null or to_regclass('public.lignes_facture_detail') is null or to_regclass('public.affectations_achats') is null
     or to_regclass('public.contestations') is null or to_regclass('public.decisions_hausses') is null or to_regclass('public.factures_a_la_main') is null
     or to_regprocedure('public.factures_scans_cadenas()') is null or to_regprocedure('public.factures_confirmer_meme(uuid, uuid)') is null
     or to_regprocedure('public.facture_a_lignes_affectees(uuid)') is null or to_regprocedure('public.scan_affiche_facture(uuid)') is null
     or to_regprocedure('public.relier_lignes_arrivee(uuid, text)') is null or to_regprocedure('public.article_pour_ligne(uuid, text, text, text, text, text, text, uuid)') is null
     or to_regprocedure('public.lier_ligne_article(uuid, uuid)') is null or to_regprocedure('public.ranger_repartition_facture(uuid)') is null then
    raise exception '140 demande les migrations 004, 058, 072, 074, 075, 100, 108, 113, 114, 121 et 128';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas des scans : le corps de 128 MOT POUR MOT, sauf la branche « relecture:facture » (entre « 140 : début » et « 140 : fin »)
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

-- ------------------------------------------------------------------ 2. Le verrou des lignes lues : le corps de 004 MOT POUR MOT, plus UNE exception (la marque de la fonction 3, pour CETTE facture)
create or replace function public.lignes_facture_lues_verrou() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.facture_id <> old.facture_id then
    raise exception 'Une ligne ne change pas de facture';
  end if;
  -- 140 : la relecture par le code (relecture_code_remplacer_lignes) pose app.relecture_code = cette facture, le temps de remplacer ses lignes (local à la transaction).
  if public.statut_de_facture(new.facture_id) <> 'a_valider'
     and (nullif(current_setting('app.relecture_code', true), '') is distinct from new.facture_id::text or current_user <> 'robot_lecture') then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer (% refusé)', tg_op using errcode = 'P0001', detail = 'facture_decidee_figee';
  end if;
  -- designation_normalisee et unite_normalisee sont des colonnes calculées : encore vides dans NEW à ce moment (déclencheur « before »),
  -- elles ne comptent pas dans la comparaison.
  if tg_op = 'UPDATE' and (new.archive_le is not distinct from old.archive_le
       or (to_jsonb(new) - '{archive_le,archive_par,modifie_le,modifie_par,designation_normalisee,unite_normalisee}'::text[]) <> (to_jsonb(old) - '{archive_le,archive_par,modifie_le,modifie_par,designation_normalisee,unite_normalisee}'::text[])) then
    raise exception 'Une ligne lue ne se modifie pas : on remplace les lignes (remplacer_lignes_facture)' using errcode = 'P0001', detail = 'ajout_seul';
  end if;
  if tg_op = 'INSERT' then
    new.source_nom := coalesce(nullif(btrim(coalesce(new.source_nom, '')), ''), 'lecture');
    new.source_ref := coalesce(nullif(btrim(coalesce(new.source_ref, '')), ''), coalesce(new.scan_id, new.facture_id)::text || '#' || new."position"::text);
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 3. relecture_code_remplacer_lignes : les lignes LUES d'une facture (même décidée) remplacées par celles du scan relu
-- Rôle de lecture seul (voie robot:lecture). N'appelle NI remplacer_lignes_facture NI relecture_remplacer_lignes (non redéfinies : elles restent fermées aux factures décidées).
-- Ne refuse PAS parce que les anciennes lignes font le total, ni parce qu'il n'y en a aucune. Les liens d'article sont reportés par la clé (référence, désignation normalisée,
-- unité normalisée) quand TOUTES les anciennes lignes de la clé portaient le même article ; les autres lignes sont reliées ensuite par relier_lignes_relues (sous la porte).
create or replace function public.relecture_code_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_dec record; v_scan record; v_statut public.statut_facture; v_main boolean := false;
        v_nouvelles integer; v_somme numeric; v_avant jsonb; v_cles jsonb;
        v_archivees integer := 0; v_posees integer := 0; v_reportes integer := 0; v_sans integer := 0;
begin
  if current_user <> 'robot_lecture' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:lecture' then
    raise exception 'Relecture par le code : seulement par le rôle de lecture' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Relecture par le code : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Relecture par le code : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Relecture par le code : une liste de lignes est attendue' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  -- Le scan affiché (même choix que scan_affiche_facture, 074) doit être le scan relu qui vient d'être écrit (le dernier par rang).
  select d0.decision, d0.decide_le into v_dec from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1;
  select s0.id, s0.source_nom, s0.montant_ht, s0.type_document, s0.rang into v_scan from public.factures_scans s0
   where s0.facture_id = p_facture_id
   order by (v_dec.decision is null or v_dec.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec.decide_le) desc, s0.rang desc
   limit 1;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null
     or v_scan.rang is distinct from (select max(m.rang) from public.factures_scans m where m.facture_id = p_facture_id)
     -- Une seule fois par scan relu (relecture Fable du 22/12) : des lignes posées depuis CE scan = déjà remplacées.
     or exists (select 1 from public.lignes_facture_lues l where l.scan_id = v_scan.id) then
    raise exception 'Relecture par le code : le scan affiché de cette facture n''est pas une relecture par le code' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    raise exception 'Relecture par le code : une facture rejetée garde ses lignes' using errcode = 'P0001', detail = 'rejetee';
  end if;
  -- Saisie à la main : 140 donne au rôle de lecture le droit de LIRE la marque : la base refuse elle-même (le serveur le vérifie aussi avant, sous la porte).
  if to_regclass('public.factures_a_la_main') is not null and has_table_privilege('public.factures_a_la_main', 'select') then
    execute 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1)' into v_main using p_facture_id;
    if v_main then
      raise exception 'Relecture par le code : une facture saisie à la main garde ses lignes' using errcode = 'P0001', detail = 'saisie_a_la_main';
    end if;
  end if;
  -- 140 : gestes, début
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0))
     or public.facture_a_lignes_affectees(p_facture_id)
     or exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture par le code : une ligne de cette facture porte un geste d''une personne : ses lignes sont gardées' using errcode = 'P0001', detail = 'geste_sur_ligne';
  end if;
  -- 140 : gestes, fin
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); end if;
  if v_somme is null or abs(v_somme - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture par le code : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'lecture_pas_juste';
  end if;

  perform set_config('app.relecture_code', p_facture_id::text, true);
  if v_statut = 'acceptee' then
    perform set_config('app.rattachement_interne', p_facture_id::text, true);   -- le lien d'une ligne d'une facture dont l'agence est choisie (verrou des liens, 004)
  end if;
  begin
    select coalesce(jsonb_agg(to_jsonb(l) order by l."position"), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;
    select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text,
                                                 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_cles
      from public.lignes_facture_lues l
      left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
     where l.facture_id = p_facture_id and l.archive_le is null;
    -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
    update public.lignes_facture_articles a set archive_le = now()
     where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
    update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
    get diagnostics v_archivees = row_count;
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
    get diagnostics v_posees = row_count;
    insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
    select l.id, o.article
      from public.lignes_facture_lues l
      join (select x.cle, min(x.article::text)::uuid as article from jsonb_to_recordset(v_cles) x(cle text, article uuid)
             group by x.cle having count(x.article) = count(*) and count(distinct x.article) = 1) o
        on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text
     where l.facture_id = p_facture_id and l.archive_le is null
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    get diagnostics v_reportes = row_count;
    select count(*)::int into v_sans from public.lignes_facture_lues l
     where l.facture_id = p_facture_id and l.archive_le is null
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, v_avant,
      jsonb_build_object('quoi', 'relue par le code', 'scan_id', v_scan.id, 'lignes', p_lignes, 'liens_reportes', v_reportes));
  exception when others then
    perform set_config('app.relecture_code', '', true);
    perform set_config('app.rattachement_interne', '', true);
    raise;
  end;
  perform set_config('app.relecture_code', '', true);
  perform set_config('app.rattachement_interne', '', true);
  return jsonb_build_object('archivees', v_archivees, 'posees', v_posees, 'liens_reportes', v_reportes, 'sans_article', v_sans);
end $$;
comment on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) is 'Relecture par le code (140) : remplace les lignes lues d''une facture, même décidée, par celles du scan relu. Rôle de lecture seul. Refuse une facture rejetée, saisie à la main, ou dont une ligne porte un geste.';

-- ------------------------------------------------------------------ 4. relier_lignes_relues : relier à un article les lignes sans lien, après une relecture par le code (porte, voie routine)
-- Facture à traiter : la règle de l'arrivée (relier_lignes_arrivee, 114, fournisseur reconnu par son SIREN). Facture dont l'agence est choisie : la règle du jour de la décision
-- (article_pour_ligne puis lier_ligne_article, avec le fournisseur de la fiche, même boucle et même verrou que rattacher_lignes_facture_interne). Facture rejetée : rien.
-- Puis, si la migration des carnets de hausses (137) est là et que l'agence est choisie, ses carnets sont refaits pour cette facture (requête dynamique), même sans ligne reliée ici.
-- Idempotente : un second appel ne relie rien de plus. La personne qui a lancé (app.utilisateur, posé par le serveur) est notée dans le journal (lance_par).
create or replace function public.relier_lignes_relues(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture; v_four uuid; v_siren text; v_l record; v_art uuid; v_r jsonb;
        v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');   -- la personne qui a lancé la relecture (le serveur l'y met)
        v_reliees integer := 0; v_avant integer := 0; v_apres integer := 0; v_carnets boolean := false;
begin
  if not pg_has_role(current_user, 'porte', 'member') or current_user in ('robot_lecture', 'robot_reflets', 'robot_courrier', 'indicateurs')
     or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine' then
    raise exception 'Relier les lignes relues : seulement par la porte, voie routine' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  select i.fournisseur_id, i.fournisseur_siren into v_four, v_siren from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Relier les lignes relues : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    return jsonb_build_object('reliees', 0, 'articles_crees', 0, 'carnets_refaits', false, 'raison', 'facture_rejetee');
  end if;
  select count(*)::int into v_avant from public.articles_fournisseur a
   where a.fournisseur_id = v_four or (v_four is null and v_siren is not null and a.fournisseur_id in (select f.id from public.fournisseurs f where f.siren = v_siren));
  -- Facture à traiter : relier_lignes_arrivee DIRECTEMENT (et non relier_lignes_arrivee_si_permis, qui avale les erreurs et ne rend pas le nombre de lignes reliées) : sous la porte
  -- le droit d'écrire un article est là ; une erreur remonte au serveur, qui la note « liens à refaire » sans annuler la relecture.
  if v_statut = 'a_valider' then
    perform set_config('app.liens_arrivee', p_facture_id::text, true);
    begin
      v_r := public.relier_lignes_arrivee(p_facture_id, v_qui);
    exception when others then
      perform set_config('app.liens_arrivee', '', true);
      raise;
    end;
    perform set_config('app.liens_arrivee', '', true);
    v_reliees := coalesce((v_r ->> 'reliees')::int, 0);
  elsif v_four is not null then
    perform pg_advisory_xact_lock(hashtextextended('articles:' || v_four::text, 0));
    perform set_config('app.rattachement_interne', p_facture_id::text, true);
    begin
      for v_l in select l.* from public.lignes_facture l
                  where l.facture_id = p_facture_id
                    and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null)
                  order by l.position loop
        if public.designation_est_vide(v_l.designation) then continue; end if;
        v_art := public.article_pour_ligne(v_four, v_l.reference_fournisseur, v_l.designation, v_l.unite, v_l.designation_normalisee, v_l.unite_normalisee, v_qui, null);
        if v_art is null then continue; end if;
        perform public.lier_ligne_article(v_l.id, v_art);
        v_reliees := v_reliees + 1;
      end loop;
    exception when others then
      perform set_config('app.rattachement_interne', '', true);
      raise;
    end;
    perform set_config('app.rattachement_interne', '', true);
  end if;
  select count(*)::int into v_apres from public.articles_fournisseur a
   where a.fournisseur_id = v_four or (v_four is null and v_siren is not null and a.fournisseur_id in (select f.id from public.fournisseurs f where f.siren = v_siren));
  if v_reliees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', v_qui, null, null,
      jsonb_build_object('quoi', 'rattachement apres relecture par le code', 'lance_par', v_qui, 'lignes_rattachees', v_reliees, 'articles_crees', greatest(v_apres - v_avant, 0)));
  end if;
  -- Les carnets des hausses (137) : refaits pour une facture dont l'agence est choisie, MÊME si aucune ligne n'est reliée ici (liens reportés par la clé, type seul changé :
  -- quantités, prix ou sens de l'achat ont pu changer ; relecture Fable du 22/12). « false » : rien pour une facture pas encore décidée (règle de 137).
  if v_statut = 'acceptee' and to_regprocedure('public.carnets_refaire_factures(uuid[], boolean)') is not null then
    execute 'select public.carnets_refaire_factures($1, $2)' using array[p_facture_id], false;
    v_carnets := true;
  end if;
  return jsonb_build_object('reliees', v_reliees, 'articles_crees', greatest(v_apres - v_avant, 0), 'carnets_refaits', v_carnets);
end $$;
comment on function public.relier_lignes_relues(uuid) is 'Relecture par le code (140) : relie à un article les lignes sans lien d''une facture relue (porte, voie routine). Idempotente.';

-- ------------------------------------------------------------------ 5. L'HISTORIQUE : les fiches d'enquête « relue par le code » (lecture seule, porte seule)
-- La fiche est écrite par le serveur (journaliser_modification('factures', <facture>, 'modification', ...)) dans la même transaction que la relecture. Le journal remplace « qui » par le
-- `qui` du journal (app.utilisateur posé par le serveur, même forme que la PR 1303) et dans apres.lance_par ; apres.demandee_par : forme d'un premier jet, lue par prudence.
create or replace view public.v_relectures_code with (security_invoker = true) as
select j.id as journal_id, j.enregistrement_id as facture_id, j.quand,
       coalesce(nullif(j.apres ->> 'lance_par', ''), nullif(j.apres ->> 'demandee_par', ''), j.qui) as qui,
       j.apres ->> 'demandee_par_ou' as par_ou,
       j.apres ->> 'version_regles' as version_regles,
       j.apres -> 'regle_fournisseur' as regle_fournisseur,
       j.apres ->> 'resultat' as resultat,
       coalesce(j.apres -> 'raisons', '[]'::jsonb) as raisons,
       j.avant ->> 'scan_id' as scan_avant,
       j.apres ->> 'scan_id' as scan_apres,
       j.avant -> 'entete' as entete_avant,
       j.apres -> 'entete' as entete_apres,
       j.avant -> 'lignes' as lignes_avant,
       j.apres -> 'lignes' as lignes_apres,
       j.apres -> 'lecture_du_jour' as lecture_du_jour,
       coalesce(j.apres -> 'lignes_gardees', '[]'::jsonb) as lignes_gardees,
       coalesce(j.apres -> 'signalements', '[]'::jsonb) as signalements,
       case when j.apres ->> 'negociations_ouvertes' ~ '^[0-9]{1,9}$' then (j.apres ->> 'negociations_ouvertes')::integer end as negociations_ouvertes,
       j.apres ->> 'lot' as lot,
       j.avant, j.apres
  from public.journal_modifications j
 where j.table_nom = 'factures' and j.action = 'modification' and j.apres ->> 'quoi' = 'relue par le code';

-- La dernière fiche de chaque facture, gardée seulement si ses signalements ne sont pas vides (« à reprendre »).
create or replace view public.v_relectures_code_a_reprendre with (security_invoker = true) as
select r.*
  from (select distinct on (v.facture_id) v.* from public.v_relectures_code v order by v.facture_id, v.quand desc, v.journal_id desc) r
 where jsonb_typeof(r.signalements) = 'array' and jsonb_array_length(r.signalements) > 0;

-- ------------------------------------------------------------------ 6. Le repère
create or replace function public.relecture_code_toute_facture() returns boolean
language sql immutable as $$ select true $$;

-- ------------------------------------------------------------------ 7. Droits (revoke puis grant, à chaque passage)
revoke all on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) to robot_lecture;
revoke all on function public.relier_lignes_relues(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.relier_lignes_relues(uuid) to porte;
revoke all on function public.relecture_code_toute_facture() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.relecture_code_toute_facture() to porte, robot_lecture;
revoke all on public.v_relectures_code, public.v_relectures_code_a_reprendre from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_relectures_code, public.v_relectures_code_a_reprendre to porte;
-- Décision de la session principale (22/12, relecture Fable) : le rôle de lecture LIT la marque « saisie à la main » (lecture seule, aucune écriture), pour que la base refuse
-- elle-même la relecture d'une facture saisie à la main (cadenas et fonction 3). Retiré par scripts/140-revenir.sql.
grant select on public.factures_a_la_main to robot_lecture;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
