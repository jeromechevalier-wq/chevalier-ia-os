-- 128 : LE « OUI, C'EST LA MÊME FACTURE » ET LA COMPARAISON DE LA SAISIE AVEC LE PDF (spec facture-sans-pdf, brief A1b ; base seule : aucun écran, l'écran est A2).
-- PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS décision de Jérôme sur le passage de la lecture des factures au code, dans chaque espace qui a les Achats : sauvegarde avant, répétition à blanc,
-- une transaction, comptages avant / après (règle du 15/12). Aucune ligne existante n'est écrite ; aucune fonction « security definer » ; AUCUNE fonction de la Trésorerie, de rejeter_facture,
-- de revenir_valeur_lue ou de corriger_champ n'est redéfinie. Le SEUL objet installé redéfini est le cadenas des scans (factures_scans_cadenas : le corps de 111 mot pour mot, plus UNE branche
-- bornée par deux commentaires « 128 : début de la branche » et « 128 : fin de la branche »). Rejouable.
--
-- Ce que fait ce fichier :
--   1. factures_meme_confirmes (SOURCE, ajout seul) : la trace « la facture saisie à la main M a reçu le PDF de la facture arrivée A » (qui, quand, par où ; le scan neuf de M). Une ligne par M.
--   2. factures_saisie_ecarts_gardes (SOURCE, ajout seul) : « Garder ma saisie » : l'écart (facture, champ, valeur lue) n'est plus montré tant que la valeur lue est la même.
--   3. factures_confirmer_meme(manuelle, autre) : « Oui, c'est la même facture ». UNE transaction : M reçoit un SCAN NEUF qui désigne le même fichier que celui de A (aucune copie de fichier),
--      le type de M est verrouillé « facture » (une correction de plus), A est rejetée « Doublon » (original = M, rejeter_facture de 113). La lecture du PDF pour M (lignes, prix, numéro) est faite
--      ensuite par la routine de lecture existante (décision 14 : le « Oui » ne l'attend jamais). Rien n'est écrit dans la Trésorerie : la ligne de M et son paiement ne bougent pas.
--      Refusé si la maison lit encore ses factures par n8n (lecture_n8n), si M est déjà décidée (saisie_decidee), si le document reçu est un avoir (autre_pas_facture).
--   4. factures_scans_cadenas : la branche « voie G » (§ 3.3 du brief) : la porte peut écrire ce scan neuf, SEULEMENT pour M (à la main, à réclamer), SOUS la marque que pose la fonction ci-dessus,
--      par la voie d'une personne (écran, assistant), avec le fichier d'un scan d'une AUTRE facture non saisie à la main. Tout le reste du cadenas est celui de 111.
--   5. v_factures_saisie_ecarts : une ligne par (facture saisie à la main, champ) où le PDF lu dit autre chose que la saisie (date, HT, TTC). Calcul à l'affichage ; rien n'est écrit.
--   6. factures_trancher_ecart_saisie(facture, champ, choix) : « garder » (écrit une ligne de gardes) ou « pdf » (revenir_valeur_lue ; pour un montant : HT, TVA et TTC ENSEMBLE).
--   7. Droits : porte seule appelle les fonctions et lit la vue ; les rôles de robot sont refusés PAR LES FONCTIONS (voie et rôle), même après un rejeu de 007.
-- Hors périmètre : l'écran (A2), la table de liens facture ↔ mouvement (T3), toute écriture de Trésorerie, toute modification de 083, 091, 113, 121.
--
-- Refus : errcode P0001 et un code dans « detail » : voie_refusee, qui_obligatoire, lecture_n8n, couple_inconnu, deja_rattachee, saisie_decidee, a_change, autre_pas_facture, pdf_introuvable ;
-- champ_invalide, choix_invalide, facture_introuvable, pas_d_ecart ; et ceux de 074 relayés tels quels (facture_archivee, facture_decidee_rouvrir) ; facture_main_hors_porte (écriture directe).
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 004, 050, 074, 111, 113 et 121. AVANT d'installer : lire « select public.moteur_lecture_factures() » dans l'espace : tant que c'est « n8n », le « Oui » y est refusé (lecture_n8n).
--   (2) APRÈS un rejeu de 057, 058, 069, 070, 074, 089, 105 ou 111 (elles redéfinissent le cadenas des scans SANS la branche de 128) : REJOUER 128. Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--   (3) Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 128 (ses « revoke » reprennent ce que 007 redonne).
--   (4) Retour arrière : scripts/128-revenir.sql, puis REJOUER 111 (le cadenas sans la branche). Ordre : 128 d'abord, ensuite seulement 121 ou 111.
--   (5) Le fichier d'une facture est partagé par deux scans (celui de A et celui de M) : aucun code ne supprime un fichier de « factures/ » tant qu'un scan le désigne.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures_scans') is null or to_regclass('public.factures_a_la_main') is null
     or to_regclass('public.v_factures_meme_possible') is null or to_regclass('public.factures_rejets') is null
     or to_regprocedure('public.factures_scans_cadenas()') is null or to_regprocedure('public.relecture_identite()') is null
     or to_regprocedure('public.facture_main_voie_permise()') is null or to_regprocedure('public.facture_main_garde()') is null
     or to_regprocedure('public.facture_est_a_reclamer(uuid)') is null or to_regprocedure('public.facture_main_appelant_robot()') is null
     or to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null
     or to_regprocedure('public.corriger_champ(uuid, text, text, text, text, uuid)') is null
     or to_regprocedure('public.revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)') is null
     or to_regprocedure('public.corrections_entete_en_vigueur(uuid)') is null or to_regprocedure('public.scan_affiche_facture(uuid)') is null
     or to_regprocedure('public.moteur_lecture_factures()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '128 demande les migrations 004, 050, 058, 074, 075, 111, 113 et 121';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables (ajout seul, jamais d'effacement)
create table if not exists public.factures_meme_confirmes (
  id uuid primary key default gen_random_uuid(),
  manuelle_id uuid not null,
  autre_id uuid not null,
  scan_id uuid not null
);
select public.poser_socle('factures_meme_confirmes');
alter table public.factures_meme_confirmes drop constraint if exists factures_meme_confirmes_manuelle_fk;
alter table public.factures_meme_confirmes add constraint factures_meme_confirmes_manuelle_fk
  foreign key (espace_id, manuelle_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_confirmes drop constraint if exists factures_meme_confirmes_autre_fk;
alter table public.factures_meme_confirmes add constraint factures_meme_confirmes_autre_fk
  foreign key (espace_id, autre_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_confirmes drop constraint if exists factures_meme_confirmes_scan_fk;
alter table public.factures_meme_confirmes add constraint factures_meme_confirmes_scan_fk
  foreign key (espace_id, scan_id) references public.factures_scans (espace_id, id);
alter table public.factures_meme_confirmes drop constraint if exists factures_meme_confirmes_deux;
alter table public.factures_meme_confirmes add constraint factures_meme_confirmes_deux check (manuelle_id <> autre_id);
create unique index if not exists factures_meme_confirmes_une_par_saisie on public.factures_meme_confirmes (espace_id, manuelle_id);
create index if not exists factures_meme_confirmes_autre_idx on public.factures_meme_confirmes (espace_id, autre_id);

create table if not exists public.factures_saisie_ecarts_gardes (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null,
  champ text not null,
  valeur_lue text not null
);
select public.poser_socle('factures_saisie_ecarts_gardes');
alter table public.factures_saisie_ecarts_gardes drop constraint if exists factures_saisie_ecarts_gardes_facture_fk;
alter table public.factures_saisie_ecarts_gardes add constraint factures_saisie_ecarts_gardes_facture_fk
  foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.factures_saisie_ecarts_gardes drop constraint if exists factures_saisie_ecarts_gardes_champ;
alter table public.factures_saisie_ecarts_gardes add constraint factures_saisie_ecarts_gardes_champ check (champ in ('date_facture', 'montant_ht', 'montant_ttc'));
create unique index if not exists factures_saisie_ecarts_gardes_un on public.factures_saisie_ecarts_gardes (espace_id, facture_id, champ, valeur_lue);

drop trigger if exists factures_meme_confirmes_ajout_seul on public.factures_meme_confirmes;
create trigger factures_meme_confirmes_ajout_seul before update on public.factures_meme_confirmes for each row execute function public.ajout_seul();
drop trigger if exists factures_saisie_ecarts_gardes_ajout_seul on public.factures_saisie_ecarts_gardes;
create trigger factures_saisie_ecarts_gardes_ajout_seul before update on public.factures_saisie_ecarts_gardes for each row execute function public.ajout_seul();

-- Le cadenas des deux tables est celui de 121 (facture_main_garde, réutilisé sans le redéfinir) : elles ne s'écrivent QUE par les fonctions ci-dessous (marque posée par elles, jamais par un robot).
drop trigger if exists ab_factures_meme_confirmes_garde on public.factures_meme_confirmes;
create trigger ab_factures_meme_confirmes_garde before insert on public.factures_meme_confirmes for each row execute function public.facture_main_garde();
drop trigger if exists ab_factures_saisie_ecarts_gardes_garde on public.factures_saisie_ecarts_gardes;
create trigger ab_factures_saisie_ecarts_gardes_garde before insert on public.factures_saisie_ecarts_gardes for each row execute function public.facture_main_garde();

-- ------------------------------------------------------------------ 2. « Oui, c'est la même facture » (une transaction ; un refus annule TOUT)
-- M = la facture saisie à la main (« Facture à réclamer »), A = la facture arrivée avec son PDF. Étapes dans l'ordre du brief A1b § 3.2.
create or replace function public.factures_confirmer_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_n integer; v_statut_a public.statut_facture; v_type text; v_scan public.factures_scans%rowtype; v_nouveau uuid; v_rejet jsonb;
begin
  -- 1. La voie (liste positive : écran, assistant ; jamais n8n, la routine, un robot) et une personne connue.
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- 1 bis. La maison lit ses factures elle-même : sinon le PDF joint à la saisie ne serait jamais lu (avant toute écriture).
  if public.moteur_lecture_factures() is distinct from 'notre_code' then
    raise exception 'Cette maison ne lit pas encore ses factures elle-même' using errcode = 'P0001', detail = 'lecture_n8n';
  end if;
  -- 2. Les verrous des deux identités, DANS L'ORDRE de leur identifiant (jamais deux appels croisés qui s'attendent). Une identité absente ou d'un autre espace (sécurité par ligne) : couple_inconnu.
  if p_manuelle_id is null or p_autre_id is null or p_manuelle_id = p_autre_id then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  perform 1 from public.factures_identite i where i.id in (p_manuelle_id, p_autre_id) order by i.id for update;
  get diagnostics v_n = row_count;
  if v_n <> 2 then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  -- 3. Déjà fait : M est une saisie à la main qui a déjà son fichier. (Une facture qui n'est pas une saisie à la main : couple inconnu.)
  if not exists (select 1 from public.factures_a_la_main h where h.facture_id = p_manuelle_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  if exists (select 1 from public.factures_meme_confirmes c where c.manuelle_id = p_manuelle_id) or not public.facture_est_a_reclamer(p_manuelle_id) then
    raise exception 'Cette facture a déjà son PDF' using errcode = 'P0001', detail = 'deja_rattachee';
  end if;
  -- 4 (statut de M). Une saisie déjà traitée (agence choisie, rejetée) : la routine ne lirait plus rien ; rouvrir d'abord.
  if public.statut_de_facture(p_manuelle_id) <> 'a_valider' then
    raise exception 'Cette facture a déjà été traitée' using errcode = 'P0001', detail = 'saisie_decidee';
  end if;
  -- 4. Le couple est toujours valable : la vue des couples garantit même fournisseur, même TTC au centime, M à réclamer, A avec fichier, non rejetée, pas d'essai, aucun refus mémorisé.
  if not exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_manuelle_id and p.autre_id = p_autre_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  -- 5 (statut et type de A), relus ICI sous les verrous.
  v_statut_a := public.statut_de_facture(p_autre_id);
  if v_statut_a not in ('a_valider', 'acceptee') then
    raise exception 'Cette facture vient d''être modifiée' using errcode = 'P0001', detail = 'a_change';
  end if;
  select f.type_document into v_type from public.factures f where f.id = p_autre_id;
  if coalesce(v_type, 'facture') <> 'facture' then
    raise exception 'Le document reçu n''est pas une facture' using errcode = 'P0001', detail = 'autre_pas_facture';
  end if;
  -- 6. Le scan à reprendre : le scan « courriel:courrier » de A qui a un fichier, le plus ancien. Un autre chemin (ancienne lecture par n8n) : le PDF ne peut pas être relu ici.
  select s.* into v_scan from public.factures_scans s
   where s.facture_id = p_autre_id and s.source_nom = 'courriel:courrier' and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null
   order by s.rang limit 1;
  if not found then
    raise exception 'Le PDF de la facture reçue ne peut pas être relu ici' using errcode = 'P0001', detail = 'pdf_introuvable';
  end if;
  -- 5 (type de M). Le type de la saisie est verrouillé « facture » : une relecture qui dirait « avoir » ne change ni son type ni le signe de sa ligne de Trésorerie.
  perform public.corriger_champ(p_manuelle_id, 'type_document', 'facture', 'information_du_fournisseur');
  -- 7. Le scan neuf de M : le même fichier que celui de A (aucune copie), rattaché à M. La marque dit au cadenas « c'est la fonction du Oui, pour CETTE facture » (jamais posable utilement par un robot :
  --    le cadenas exige aussi la voie d'une personne). Une violation d'unicité (même couple en même temps) : « déjà rattachée », jamais une erreur brute.
  begin
    perform set_config('app.meme_facture_porte', p_manuelle_id::text, true);
    insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur)
    values ('courriel:courrier', p_manuelle_id::text || '/' || v_scan.id::text, p_manuelle_id, v_scan.fichier_path, v_scan.piece_jointe, 'lecture non branchée')
    returning id into v_nouveau;
    perform set_config('app.meme_facture_porte', '', true);
    -- 8. La trace.
    perform set_config('app.facture_main_porte', '1', true);
    insert into public.factures_meme_confirmes (manuelle_id, autre_id, scan_id) values (p_manuelle_id, p_autre_id, v_nouveau);
    perform set_config('app.facture_main_porte', '', true);
  exception when unique_violation then
    raise exception 'Cette facture a déjà son PDF' using errcode = 'P0001', detail = 'deja_rattachee';
  end;
  -- 9. Le rejet de A : « Doublon », original = M. Aucune phrase de nom ni de montant (dépôt public).
  v_rejet := public.rejeter_facture(p_autre_id, 'doublon', 'Même facture que la saisie à la main, confirmé par une personne.', p_manuelle_id, v_statut_a::text, v_qui, null);
  -- 10. Retour (le serveur le filtre en liste blanche).
  return jsonb_build_object('ok', true, 'facture_id', p_manuelle_id, 'rejetee_id', p_autre_id, 'lecture', 'en_attente',
                            'autre_ancien_statut', v_rejet ->> 'ancien_statut',
                            'autre_suivis_en_cours', coalesce((v_rejet ->> 'suivis_en_cours')::integer, 0));
end $$;

-- ------------------------------------------------------------------ 3. Le cadenas des scans : le corps de 111 MOT POUR MOT, plus UNE branche « voie G » (entre les deux commentaires « 128 »)
-- La branche est écrite en DEUX ÉTAGES et n'ajoute AUCUNE variable au « declare » de 111. Étage 1 : que des fonctions de Postgres (aucune fonction de 121) : Postgres vérifie le droit d'exécuter
-- une fonction dès qu'il PRÉPARE la condition qui la contient ; en une seule condition, chaque scan inséré par « porte » (donc chaque facture qui arrive) appellerait des fonctions de 121 : le jour où
-- leurs droits sont retirés (scripts/121-revenir.sql), plus aucune facture n'entrerait (42501). Étage 2 : seulement si l'étage 1 est vrai.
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

-- ------------------------------------------------------------------ 4. La comparaison de la saisie avec le PDF (constat I4) : calculée à l'AFFICHAGE, rien n'est écrit tant que personne ne tranche
-- Une ligne par (facture saisie à la main, champ) où le PDF lu dit autre chose que la saisie. La saisie reste le chiffre qui compte partout. La lecture = le scan AFFICHÉ de la facture (celui que lit
-- aussi « prendre la valeur du PDF »), seulement s'il est une lecture « lecture:courrier » sans erreur ; la saisie = la correction en vigueur du champ. Pas d'écart si l'un des deux manque ou si
-- la personne a dit « Garder ma saisie » pour cette valeur lue. Le fournisseur n'est pas comparé (déjà contrôlé à la proposition du couple). On part des quelques saisies à la main, jamais de la vue lourde factures.
create or replace view public.v_factures_saisie_ecarts with (security_invoker = true) as
with m as materialized (
  select h.espace_id, h.facture_id
    from public.factures_a_la_main h
   where exists (select 1 from public.factures_scans s where s.espace_id = h.espace_id and s.facture_id = h.facture_id and s.source_nom = 'lecture:courrier')
), l as materialized (
  select m.espace_id, m.facture_id, s.cree_le as lue_le, s.date_facture, s.montant_ht, s.montant_ttc
    from m cross join lateral public.scan_affiche_facture(m.facture_id) s
   where s.source_nom = 'lecture:courrier' and s.extraction_erreur is null and jsonb_typeof(s.extraction) = 'object'
), c as materialized (
  select m.espace_id, m.facture_id, e.champ, e.valeur
    from m cross join lateral public.corrections_entete_en_vigueur(m.facture_id) e
   where e.champ in ('date_facture', 'montant_ht', 'montant_ttc') and e.valeur is not null
), x as (
  select c.espace_id, c.facture_id, c.champ, c.valeur as valeur_saisie,
         case c.champ when 'date_facture' then l.date_facture::text when 'montant_ht' then l.montant_ht::text else l.montant_ttc::text end as valeur_lue,
         l.lue_le,
         case c.champ when 'date_facture' then l.date_facture is not null and l.date_facture <> c.valeur::date
                      when 'montant_ht' then l.montant_ht is not null and l.montant_ht <> c.valeur::numeric
                      else l.montant_ttc is not null and l.montant_ttc <> c.valeur::numeric end as different
    from c join l on l.espace_id = c.espace_id and l.facture_id = c.facture_id
)
select x.espace_id, x.facture_id, x.champ, x.valeur_saisie, x.valeur_lue, x.lue_le
  from x
 where x.different
   and not exists (select 1 from public.factures_saisie_ecarts_gardes g
                    where g.espace_id = x.espace_id and g.facture_id = x.facture_id and g.champ = x.champ and g.valeur_lue = x.valeur_lue);

-- « Garder ma saisie » / « Prendre la valeur du PDF » : les deux gestes du ⓘ.
-- garder : une ligne de plus dans factures_saisie_ecarts_gardes ; la saisie reste ; l'écart n'est plus rendu (il revient si la valeur lue change). Double clic : « ok » aussi.
-- pdf : revenir_valeur_lue (075) dans la même transaction ; pour la DATE ce champ seul ; pour un MONTANT, HT, TVA et TTC ENSEMBLE (ceux qui ont une correction en vigueur), sinon la facture serait incohérente.
create or replace function public.factures_trancher_ecart_saisie(p_facture_id uuid, p_champ text, p_choix text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_lue text; v_c text; v_liste text[]; v_remis text[] := array[]::text[];
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champ is null or p_champ not in ('date_facture', 'montant_ht', 'montant_ttc') then
    raise exception 'Ce champ ne se compare pas avec le PDF' using errcode = 'P0001', detail = 'champ_invalide';
  end if;
  if p_choix is null or p_choix not in ('garder', 'pdf') then
    raise exception 'Choisis « Garder ma saisie » ou « Prendre la valeur du PDF »' using errcode = 'P0001', detail = 'choix_invalide';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  select e.valeur_lue into v_lue from public.v_factures_saisie_ecarts e where e.facture_id = p_facture_id and e.champ = p_champ;
  if not found then
    -- Double clic sur « Garder ma saisie » : la valeur lue d'aujourd'hui est déjà gardée : « ok » aussi.
    if p_choix = 'garder' and exists (select 1 from public.factures_saisie_ecarts_gardes g
                                       where g.facture_id = p_facture_id and g.champ = p_champ and g.valeur_lue = public.valeur_lue_entete(p_facture_id, p_champ)) then
      return jsonb_build_object('ok', true, 'champ', p_champ, 'choix', 'garder', 'champs_remis', '[]'::jsonb);
    end if;
    raise exception 'Il n''y a plus d''écart à trancher' using errcode = 'P0001', detail = 'pas_d_ecart';
  end if;
  if p_choix = 'garder' then
    perform set_config('app.facture_main_porte', '1', true);
    insert into public.factures_saisie_ecarts_gardes (facture_id, champ, valeur_lue) values (p_facture_id, p_champ, v_lue)
      on conflict (espace_id, facture_id, champ, valeur_lue) do nothing;
    perform set_config('app.facture_main_porte', '', true);
    return jsonb_build_object('ok', true, 'champ', p_champ, 'choix', 'garder', 'champs_remis', '[]'::jsonb);
  end if;
  v_liste := case p_champ when 'date_facture' then array['date_facture'] else array['montant_ht', 'montant_tva', 'montant_ttc'] end;
  foreach v_c in array v_liste loop
    -- Un champ frère que le PDF n'a pas lu (valeur lue vide) garde la saisie : on ne la remplace jamais par du vide.
    if exists (select 1 from public.corrections_entete_en_vigueur(p_facture_id) e where e.champ = v_c)
       and public.valeur_lue_entete(p_facture_id, v_c) is not null then
      perform public.revenir_valeur_lue(p_facture_id, null, v_c, null);
      v_remis := array_append(v_remis, v_c);
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'champ', p_champ, 'choix', 'pdf', 'champs_remis', to_jsonb(v_remis));
end $$;

-- ------------------------------------------------------------------ 5. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_meme_confirmes, public.factures_saisie_ecarts_gardes from public, porte, robot_reflets, indicateurs;
grant select, insert on public.factures_meme_confirmes, public.factures_saisie_ecarts_gardes to porte;   -- écrites par les fonctions (droits de l'appelant) ; le cadenas refuse le reste
grant select on public.factures_meme_confirmes, public.factures_saisie_ecarts_gardes to robot_reflets, indicateurs;
-- La porte n'avait le droit d'écrire que 5 colonnes de factures_scans (057) : la fonction du « Oui » écrit aussi facture_id (le type « facture » est la valeur par défaut). Le cadenas refuse toute autre forme.
grant insert (facture_id) on public.factures_scans to porte;
revoke all on public.v_factures_saisie_ecarts from public, porte, robot_reflets, indicateurs;
grant select on public.v_factures_saisie_ecarts to porte;   -- les robots n'ont pas les fonctions que cette vue appelle
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.factures_meme_confirmes, public.factures_saisie_ecarts_gardes, public.v_factures_saisie_ecarts from %I', r);
    end if;
  end loop;
  foreach f in array array['factures_confirmer_meme(uuid, uuid)', 'factures_trancher_ecart_saisie(uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_meme_confirmes', 'source', null, null, false,
   'La trace du « Oui, c''est la même facture » : la facture saisie à la main a reçu le PDF de la facture arrivée (qui, quand, par où), et la facture arrivée a été rejetée comme doublon.',
   'Une ligne par facture saisie à la main (la clé est cette facture) ; écrite seulement par la fonction du « Oui », en ajout seul.'),
  ('factures_saisie_ecarts_gardes', 'source', null, null, false,
   'Les écarts entre la saisie à la main et le PDF lu que la personne a choisi de ne pas suivre (« Garder ma saisie ») : l''écart n''est plus montré tant que la valeur lue est la même.',
   'Un couple (facture, champ, valeur lue), sans clé naturelle plus simple ; écrite seulement par la fonction du ⓘ, en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('factures_meme_confirmes');
select public.poser_listes_socle('factures_saisie_ecarts_gardes');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_meme_confirmes');
select public.poser_par_ou('factures_saisie_ecarts_gardes');
select public.poser_id_fige('factures_meme_confirmes');
select public.poser_id_fige('factures_saisie_ecarts_gardes');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Ce choix se fait dans la fenêtre « C''est la même facture ? » (ou par l''assistant).'
 where objet = 'factures_meme_confirmes';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Ce choix se fait sur la fiche de la facture, à côté de la valeur qui diffère (ou par l''assistant).'
 where objet = 'factures_saisie_ecarts_gardes';
create or replace function pg_temp.cas_128(p_objet text, p_champ text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, 'saisi', 'non', p_phrase, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_128('factures_meme_confirmes', c, 'Une confirmation « c''est la même facture » ne se modifie pas : elle est gardée telle quelle.') from unnest(array['manuelle_id', 'autre_id', 'scan_id', 'archive_le']) c;
select pg_temp.cas_128('factures_saisie_ecarts_gardes', c, 'Un écart gardé ne se modifie pas : il est gardé tel quel.') from unnest(array['facture_id', 'champ', 'valeur_lue', 'archive_le']) c;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
